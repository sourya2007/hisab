import { getDb } from '../db.js';
import type { CustomerRow, MessageRow, OrderRow, ShopRow } from '../types.js';
import { HttpError, nowIso, todayStr } from '../util.js';
import { getCustomerBalance } from './ledgerService.js';
import * as memory from './memoryService.js';
import { parseMessage, normalizeHint } from './messageParser.js';
import { createOrderDraft, getOrder, type OrderView } from './orderService.js';
import { listProducts, type ProductView } from './productService.js';

export interface MessageView extends MessageRow {
  customer_name: string;
  order_no: string | null;
}

export function listMessages(shopId: number, status?: string): MessageView[] {
  const db = getDb();
  const params: unknown[] = [shopId];
  let where = 'm.shop_id = ?';
  if (status === 'new' || status === 'processed') {
    where += ' AND m.status = ?';
    params.push(status);
  }
  return db.prepare(`
    SELECT m.*, c.name AS customer_name, o.order_no AS order_no
    FROM messages m
    JOIN customers c ON c.id = m.customer_id AND c.shop_id = m.shop_id
    LEFT JOIN orders o ON o.id = m.order_id AND o.shop_id = m.shop_id
    WHERE ${where}
    ORDER BY m.received_at DESC, m.id DESC
    LIMIT 200
  `).all(...params) as MessageView[];
}

export function createInboundMessage(shopId: number, customerId: number, body: string, receivedAt?: string): MessageView {
  const db = getDb();
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(customerId, shopId) as CustomerRow | undefined;
  if (!customer) throw new HttpError(404, 'Customer not found.', 'not_found');
  const text = body.trim();
  if (!text) throw new HttpError(400, 'Message text is required.', 'validation_error');
  const info = db.prepare(`INSERT INTO messages (shop_id, customer_id, body, received_at, status, created_at) VALUES (?, ?, ?, ?, 'new', ?)`)
    .run(shopId, customerId, text, receivedAt || nowIso(), nowIso());
  return db.prepare(`
    SELECT m.*, c.name AS customer_name, NULL AS order_no
    FROM messages m JOIN customers c ON c.id = m.customer_id
    WHERE m.id = ?
  `).get(Number(info.lastInsertRowid)) as MessageView;
}

function normalizedName(s: string): string {
  return normalizeHint(s).replace(/\s+/g, ' ');
}

/** Finds the active catalogue product matching a free-text hint by name or alias. Ambiguous hints return null. */
export function matchProduct(products: ProductView[], hint: string): ProductView | null {
  const h = normalizedName(hint);
  if (!h) return null;
  const exact = products.filter((p) => normalizedName(p.name) === h);
  if (exact.length === 1) return exact[0];
  const aliasExact = products.filter((p) => p.aliases_list.some((a) => normalizedName(a) === h));
  if (aliasExact.length === 1) return aliasExact[0];
  const contains = products.filter((p) => {
    const names = [normalizedName(p.name), ...p.aliases_list.map(normalizedName)];
    return names.some((n) => n.length >= 3 && (n.includes(h) || h.includes(n)));
  });
  const unique = [...new Map(contains.map((p) => [p.id, p])).values()];
  if (unique.length === 1) return unique[0];
  // If several match, prefer the one with the longest exact name contained in the hint.
  if (unique.length > 1) {
    const scored = unique
      .map((p) => ({ p, len: normalizedName(p.name).length }))
      .filter((x) => h.includes(normalizedName(x.p.name)))
      .sort((a, b) => b.len - a.len);
    if (scored.length > 1 && scored[0].len !== scored[1].len) return scored[0].p;
  }
  return null;
}

export interface DraftItemView {
  product_id: number | null;
  name: string;
  qty: number;
  unit: string;
  price_paise: number;
}

export type ProcessOutcome = 'draft_ready' | 'memory_unavailable' | 'manual_required' | 'needs_review';

export interface ProcessMessageResult {
  outcome: ProcessOutcome;
  reason?: string;
  detail: string;
  memory_enabled: boolean;
  memory?: {
    state: 'connected' | 'disabled' | 'unavailable';
    error?: string;
    request_id?: string;
    briefing?: string;
    previous_memory_id?: number;
    previous_order?: {
      order_id: number;
      order_no: string;
      order_date: string;
      total_paise: number;
      items: DraftItemView[];
    };
  };
  message: MessageView;
  draft?: OrderView;
  previous_balance_paise?: number;
  draft_total_paise?: number;
  parsed?: { isRepeat: boolean; changes: Array<{ op: string; qty: number; unit: string | null; hint: string }>; direct_items: Array<{ qty: number; unit: string | null; hint: string }> };
}

export interface ProcessMessageInput {
  message_id?: number;
  customer_id?: number;
  body?: string;
  received_at?: string;
}

/**
 * Processes an incoming customer message.
 *
 * For repeat-style messages, the Geniffy briefing() call is MANDATORY and happens before any draft is
 * prepared. If memory is off, unconfigured, or unavailable, this returns an honest memory_unavailable
 * result and NEVER falls back to SQLite order history for recall.
 */
export async function processMessage(shopId: number, input: ProcessMessageInput): Promise<ProcessMessageResult> {
  const db = getDb();
  let message: MessageView;
  if (input.message_id) {
    const row = db.prepare(`
      SELECT m.*, c.name AS customer_name, o.order_no AS order_no
      FROM messages m JOIN customers c ON c.id = m.customer_id LEFT JOIN orders o ON o.id = m.order_id
      WHERE m.id = ? AND m.shop_id = ?
    `).get(input.message_id, shopId) as MessageView | undefined;
    if (!row) throw new HttpError(404, 'Message not found.', 'not_found');
    if (row.status === 'processed' && row.order_id) {
      throw new HttpError(409, `This message was already processed into order ${row.order_no ?? row.order_id}.`, 'message_already_processed', { order_id: row.order_id });
    }
    message = row;
  } else if (input.customer_id && input.body) {
    message = createInboundMessage(shopId, input.customer_id, input.body, input.received_at);
  } else {
    throw new HttpError(400, 'Provide a message_id or a customer_id and message body.', 'validation_error');
  }

  const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(shopId) as ShopRow | undefined;
  if (!shop) throw new HttpError(404, 'Shop not found.', 'not_found');

  const parsed = parseMessage(message.body);
  const parsedOut = {
    isRepeat: parsed.isRepeat,
    changes: parsed.changes.map((c) => ({ op: c.op, qty: c.qty, unit: c.unit, hint: c.hint })),
    direct_items: parsed.directItems.map((d) => ({ qty: d.qty, unit: d.unit, hint: d.hint })),
  };
  const memoryEnabled = Boolean(shop.memory_enabled);

  if (!parsed.isRepeat) {
    return {
      outcome: 'manual_required',
      detail: 'This message is not a repeat-order request. Create a new order manually using the quantities you understood.',
      memory_enabled: memoryEnabled,
      message,
      parsed: parsedOut,
    };
  }

  if (!memoryEnabled) {
    return {
      outcome: 'memory_unavailable',
      reason: 'memory_disabled',
      detail: 'Memory is turned off for this shop, so the previous order cannot be recalled. Turn Memory ON in Settings → Memory to draft repeat orders, or create the order manually.',
      memory_enabled: false,
      memory: { state: 'disabled' },
      message,
      parsed: parsedOut,
    };
  }

  // 1. Mandatory Geniffy briefing before repeat-order draft.
  const briefing = await memory.getCustomerBriefing(shopId, message.customer_id, message.body);
  if (!briefing.ok) {
    return {
      outcome: 'memory_unavailable',
      reason: briefing.code === 'not_configured' ? 'not_configured' : 'briefing_failed',
      detail: briefing.error || 'Geniffy memory is unavailable right now.',
      memory_enabled: true,
      memory: { state: 'unavailable', error: briefing.error, request_id: briefing.request_id },
      message,
      parsed: parsedOut,
    };
  }

  // 2. Recall the previous order only from Geniffy (never from local order rows).
  let recalled: memory.RecalledOrder | null = null;
  try {
    recalled = await memory.recallPreviousOrder(shopId, message.customer_id, briefing.briefing ?? '');
  } catch (err) {
    const e = err as { requestId?: string; message?: string };
    return {
      outcome: 'memory_unavailable',
      reason: 'recall_failed',
      detail: 'Geniffy memory could not be read just now. Please retry in a moment or create the order manually.',
      memory_enabled: true,
      memory: { state: 'unavailable', error: 'Geniffy memory could not be read.', request_id: e.requestId, briefing: briefing.briefing },
      message,
      parsed: parsedOut,
    };
  }
  if (!recalled) {
    return {
      outcome: 'memory_unavailable',
      reason: 'no_previous_order',
      detail: 'Geniffy briefing ran, but no saved previous order memory was found for this customer. No draft was created from local order history. Create the order manually or retry after the earlier order memory has been learned.',
      memory_enabled: true,
      memory: { state: 'connected', briefing: briefing.briefing },
      message,
      parsed: parsedOut,
    };
  }

  // 3. Apply requested quantity changes to the recalled items using the current catalogue.
  const activeProducts = listProducts(shopId, false);
  const workItems: Array<{ product_id: number; name: string; qty: number; unit: string; price_paise: number }> = [];
  const missing: string[] = [];

  for (const item of recalled.record.items) {
    let product: ProductView | undefined = item.product_id
      ? activeProducts.find((p) => p.id === item.product_id)
      : undefined;
    if (!product) product = matchProduct(activeProducts, item.name) ?? undefined;
    if (!product) {
      missing.push(item.name);
      continue;
    }
    const existing = workItems.find((w) => w.product_id === product!.id);
    if (existing) existing.qty = Math.round((existing.qty + item.qty) * 1000) / 1000;
    else workItems.push({ product_id: product.id, name: product.name, qty: item.qty, unit: product.unit, price_paise: product.price_paise });
  }

  for (const change of parsed.changes) {
    const product = matchProduct(activeProducts, change.hint);
    if (!product) {
      missing.push(change.hint);
      continue;
    }
    const existing = workItems.find((w) => w.product_id === product.id);
    if (change.op === 'remove') {
      if (existing) {
        existing.qty = Math.round((existing.qty - change.qty) * 1000) / 1000;
        if (existing.qty <= 0) workItems.splice(workItems.indexOf(existing), 1);
      }
    } else if (change.op === 'set') {
      if (existing) existing.qty = change.qty;
      else workItems.push({ product_id: product.id, name: product.name, qty: change.qty, unit: product.unit, price_paise: product.price_paise });
    } else {
      if (existing) existing.qty = Math.round((existing.qty + change.qty) * 1000) / 1000;
      else workItems.push({ product_id: product.id, name: product.name, qty: change.qty, unit: product.unit, price_paise: product.price_paise });
    }
  }

  if (missing.length > 0) {
    return {
      outcome: 'needs_review',
      reason: 'product_not_matched',
      detail: `Could not match these items to active products in your catalogue: ${[...new Set(missing)].join(', ')}. No draft was created. Create the order manually or update the catalogue.`,
      memory_enabled: true,
      memory: {
        state: 'connected',
        briefing: briefing.briefing,
        previous_memory_id: recalled.memory_id,
        previous_order: {
          order_id: recalled.record.order_id,
          order_no: recalled.record.order_no,
          order_date: recalled.record.order_date,
          total_paise: recalled.record.total_paise,
          items: recalled.record.items.map((i) => ({ product_id: i.product_id ?? null, name: i.name, qty: i.qty, unit: i.unit, price_paise: i.price_paise })),
        },
      },
      message,
      parsed: parsedOut,
    };
  }

  if (workItems.length === 0) {
    return {
      outcome: 'needs_review',
      reason: 'empty_draft',
      detail: 'After applying the requested changes, no items remain in the draft. Create the order manually.',
      memory_enabled: true,
      memory: { state: 'connected', briefing: briefing.briefing, previous_memory_id: recalled.memory_id },
      message,
      parsed: parsedOut,
    };
  }

  const previousBalance = getCustomerBalance(shopId, message.customer_id);

  // 4. Create the DRAFT (not charged to khata yet). The linked message is marked processed in the same transaction.
  const draft = createOrderDraft(shopId, {
    customer_id: message.customer_id,
    items: workItems.map((w) => ({ product_id: w.product_id, qty: w.qty })),
    order_date: todayStr(),
    source_message: message.body,
    message_id: message.id,
    notes: `Draft recalled from Geniffy memory (previous order ${recalled.record.order_no}).`,
  });

  const updatedMessage = db.prepare(`
    SELECT m.*, c.name AS customer_name, o.order_no AS order_no
    FROM messages m JOIN customers c ON c.id = m.customer_id LEFT JOIN orders o ON o.id = m.order_id
    WHERE m.id = ?
  `).get(message.id) as MessageView;

  return {
    outcome: 'draft_ready',
    detail: 'Draft prepared from the previous order recalled via Geniffy memory. Review and confirm it before it is charged to the khata.',
    memory_enabled: true,
    memory: {
      state: 'connected',
      briefing: briefing.briefing,
      previous_memory_id: recalled.memory_id,
      previous_order: {
        order_id: recalled.record.order_id,
        order_no: recalled.record.order_no,
        order_date: recalled.record.order_date,
        total_paise: recalled.record.total_paise,
        items: recalled.record.items.map((i) => ({ product_id: i.product_id ?? null, name: i.name, qty: i.qty, unit: i.unit, price_paise: i.price_paise })),
      },
    },
    draft,
    previous_balance_paise: previousBalance,
    draft_total_paise: draft.total_paise,
    message: updatedMessage,
    parsed: parsedOut,
  };
}

/** Returns the linked draft for a processed message, if any. */
export function getMessageOrder(shopId: number, messageId: number): OrderView | null {
  const row = getDb().prepare('SELECT order_id FROM messages WHERE id = ? AND shop_id = ?').get(messageId, shopId) as { order_id: number | null } | undefined;
  if (!row?.order_id) return null;
  return getOrder(shopId, row.order_id);
}
