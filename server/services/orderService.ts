import { getDb } from '../db.js';
import type { CommitmentRow, CustomerRow, OrderItemRow, OrderRow, PaymentRow, ProductRow, ShopRow } from '../types.js';
import { HttpError, nowIso, round2, todayStr } from '../util.js';
import { recordAdjustment, recordOrderCharge, getOrderPaid } from './ledgerService.js';
import * as memory from './memoryService.js';
import type { OrderMemoryInput } from './memoryService.js';

export interface OrderItemInput {
  product_id: number;
  qty: number;
}

export const ORDER_STATUSES = ['draft', 'confirmed', 'ready', 'out_for_delivery', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface OrderView extends OrderRow {
  customer_name: string;
  customer_phone: string | null;
  customer_address: string | null;
  customer_language: string;
  items: OrderItemRow[];
  paid_paise: number;
  remaining_paise: number;
  payment_status: 'unpaid' | 'partial' | 'paid';
  has_charge: boolean;
}

function paymentStatus(total: number, paid: number): 'unpaid' | 'partial' | 'paid' {
  if (paid <= 0) return 'unpaid';
  return paid >= total ? 'paid' : 'partial';
}

export function toOrderView(shopId: number, row: OrderRow): OrderView {
  const db = getDb();
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(row.customer_id, shopId) as CustomerRow | undefined;
  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ? ORDER BY id ASC').all(row.id) as OrderItemRow[];
  const paid = getOrderPaid(shopId, row.id);
  const charged = db.prepare(`SELECT 1 AS x FROM ledger_entries WHERE shop_id = ? AND order_id = ? AND type = 'charge' LIMIT 1`).get(shopId, row.id) as { x: number } | undefined;
  return {
    ...row,
    customer_name: customer?.name ?? 'Unknown customer',
    customer_phone: customer?.phone ?? null,
    customer_address: customer?.address ?? null,
    customer_language: customer?.language ?? 'bn',
    items,
    paid_paise: paid,
    remaining_paise: Math.max(0, row.total_paise - paid),
    payment_status: paymentStatus(row.total_paise, paid),
    has_charge: Boolean(charged),
  };
}

export function listOrders(shopId: number, opts: { customer_id?: number; status?: string; limit?: number } = {}): OrderView[] {
  const db = getDb();
  const where: string[] = ['shop_id = ?'];
  const params: unknown[] = [shopId];
  if (opts.customer_id) { where.push('customer_id = ?'); params.push(opts.customer_id); }
  if (opts.status && opts.status !== 'all') { where.push('status = ?'); params.push(opts.status); }
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 300);
  const rows = db.prepare(`SELECT * FROM orders WHERE ${where.join(' AND ')} ORDER BY order_date DESC, id DESC LIMIT ${limit}`).all(...params) as OrderRow[];
  return rows.map((r) => toOrderView(shopId, r));
}

export function getOrder(shopId: number, orderId: number): OrderView {
  const row = getDb().prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?').get(orderId, shopId) as OrderRow | undefined;
  if (!row) throw new HttpError(404, 'Order not found.', 'not_found');
  return toOrderView(shopId, row);
}

function isOrderMemoryExcluded(status: string): boolean {
  return status === 'draft';
}

/** Builds the exact structured input used to write or correct the Geniffy order memory. */
export function getOrderForMemory(shopId: number, orderId: number): OrderMemoryInput | null {
  const view = getOrder(shopId, orderId);
  const db = getDb();
  const lastPayment = db.prepare(`SELECT method FROM payments WHERE shop_id = ? AND (order_id = ? OR customer_id = ?) ORDER BY CASE WHEN order_id = ? THEN 0 ELSE 1 END, paid_at DESC, id DESC LIMIT 1`)
    .get(shopId, orderId, view.customer_id, orderId) as Pick<PaymentRow, 'method'> | undefined;
  return {
    order_id: view.id,
    order_no: view.order_no,
    order_date: view.order_date,
    status: view.status,
    customer_name: view.customer_name,
    items: view.items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, unit: i.unit, price_paise: i.price_paise })),
    total_paise: view.total_paise,
    paid_paise: view.paid_paise,
    remaining_paise: view.remaining_paise,
    payment_method: lastPayment?.method ?? null,
    source_message: view.source_message,
    delivery_date: view.delivery_date,
    delivery_slot: view.delivery_slot,
    due_date: view.due_date,
  };
}

function shopRow(shopId: number): ShopRow {
  const shop = getDb().prepare('SELECT * FROM shops WHERE id = ?').get(shopId) as ShopRow | undefined;
  if (!shop) throw new HttpError(404, 'Shop not found.', 'not_found');
  return shop;
}

function resolveItems(shopId: number, items: OrderItemInput[]): { items: Array<{ product_id: number; name: string; qty: number; unit: string; price_paise: number; total_paise: number }>; total: number } {
  const db = getDb();
  const merged = new Map<number, number>();
  for (const item of items) {
    if (!item || !Number.isFinite(item.qty) || item.qty <= 0 || item.qty > 1000) throw new HttpError(400, 'Each item needs a positive quantity.', 'validation_error');
    const qty = Math.round(item.qty * 1000) / 1000;
    merged.set(item.product_id, (merged.get(item.product_id) ?? 0) + qty);
  }
  if (merged.size === 0) throw new HttpError(400, 'Add at least one product to the order.', 'validation_error');
  const resolved: Array<{ product_id: number; name: string; qty: number; unit: string; price_paise: number; total_paise: number }> = [];
  let total = 0;
  for (const [productId, qty] of merged) {
    const product = db.prepare('SELECT * FROM products WHERE id = ? AND shop_id = ?').get(productId, shopId) as ProductRow | undefined;
    if (!product) throw new HttpError(400, 'One of the selected products does not exist in this shop.', 'validation_error');
    if (!product.active) throw new HttpError(400, `${product.name} is not active in the catalogue.`, 'validation_error');
    const lineTotal = Math.round(round2(qty) * product.price_paise);
    total += lineTotal;
    resolved.push({ product_id: product.id, name: product.name, qty, unit: product.unit, price_paise: product.price_paise, total_paise: lineTotal });
  }
  return { items: resolved, total };
}

function insertItems(orderId: number, items: Array<{ product_id: number; name: string; qty: number; unit: string; price_paise: number; total_paise: number }>): void {
  const db = getDb();
  const stmt = db.prepare('INSERT INTO order_items (order_id, product_id, name, qty, unit, price_paise, total_paise) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const i of items) stmt.run(orderId, i.product_id, i.name, i.qty, i.unit, i.price_paise, i.total_paise);
}

export interface CreateOrderInput {
  customer_id: number;
  items: OrderItemInput[];
  order_date?: string;
  due_date?: string | null;
  delivery_date?: string | null;
  delivery_slot?: string | null;
  notes?: string | null;
  source_message?: string | null;
  message_id?: number | null;
}

/** Creates a draft order with prices resolved from the product catalogue. Never confirms automatically. */
export function createOrderDraft(shopId: number, input: CreateOrderInput): OrderView {
  const db = getDb();
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(input.customer_id, shopId) as CustomerRow | undefined;
  if (!customer) throw new HttpError(404, 'Customer not found.', 'not_found');
  const { items, total } = resolveItems(shopId, input.items);
  const orderDate = input.order_date || todayStr();
  const tx = db.transaction(() => {
    const info = db.prepare(`INSERT INTO orders (shop_id, customer_id, order_no, status, source_message, order_date, due_date, delivery_date, delivery_slot, notes, total_paise, created_at, updated_at)
      VALUES (?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(shopId, input.customer_id, `TMP-${Date.now()}`, input.source_message ?? null, orderDate, input.due_date ?? null, input.delivery_date ?? null, input.delivery_slot ?? null, input.notes ?? null, total, nowIso(), nowIso());
    const orderId = Number(info.lastInsertRowid);
    db.prepare('UPDATE orders SET order_no = ? WHERE id = ?').run(`ORD-${1000 + orderId}`, orderId);
    insertItems(orderId, items);
    if (input.message_id) {
      const updated = db.prepare('UPDATE messages SET status = ?, order_id = ? WHERE id = ? AND shop_id = ?').run('processed', orderId, input.message_id, shopId);
      if (updated.changes === 0) throw new HttpError(400, 'The linked message was not found.', 'validation_error');
    }
    return orderId;
  });
  const orderId = tx();
  return getOrder(shopId, orderId);
}

function createCommitment(shopId: number, customerId: number, orderId: number | null, type: CommitmentRow['type'], dueDate: string | null, note: string): CommitmentRow {
  const db = getDb();
  const info = db.prepare(`INSERT INTO commitments (shop_id, customer_id, order_id, type, status, due_date, note, created_at, updated_at) VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?)`)
    .run(shopId, customerId, orderId, type, dueDate, note, nowIso(), nowIso());
  return db.prepare('SELECT * FROM commitments WHERE id = ?').get(Number(info.lastInsertRowid)) as CommitmentRow;
}

async function syncOrderMemory(shopId: number, orderId: number, mode: 'create' | 'correct'): Promise<void> {
  const shop = shopRow(shopId);
  if (!shop.memory_enabled) return;
  const view = getOrder(shopId, orderId);
  if (isOrderMemoryExcluded(view.status)) return;
  const memOrder = getOrderForMemory(shopId, orderId)!;
  try {
    if (mode === 'create') await memory.rememberOrder(shopId, view.customer_id, memOrder);
    else await memory.correctOrderMemory(shopId, view.customer_id, memOrder);
  } catch (err) {
    console.warn('[orders] memory sync deferred:', err instanceof Error ? err.message : 'unknown');
  }
}

async function syncPromiseMemory(shopId: number, commitment: CommitmentRow): Promise<void> {
  const shop = shopRow(shopId);
  if (!shop.memory_enabled) return;
  const db = getDb();
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(commitment.customer_id, shopId) as CustomerRow | undefined;
  if (!customer) return;
  const order = commitment.order_id ? db.prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?').get(commitment.order_id, shopId) as OrderRow | undefined : undefined;
  const input: memory.PromiseMemoryInput = {
    promise_id: commitment.id,
    customer_name: customer.name,
    type: commitment.type,
    due_date: commitment.due_date,
    note: commitment.note,
    order_id: commitment.order_id,
    order_no: order?.order_no ?? null,
    status: commitment.status,
    created_date: commitment.created_at.slice(0, 10),
  };
  try {
    await memory.rememberPromise(shopId, commitment.customer_id, input);
  } catch (err) {
    console.warn('[promises] memory sync deferred:', err instanceof Error ? err.message : 'unknown');
  }
}

export interface ConfirmOrderResult extends OrderView {
  commitment_id: number | null;
}

/** Confirms a draft: posts the ledger charge and optional payment-follow-up promise, then writes order memory. */
export async function confirmOrder(shopId: number, orderId: number, opts: { due_date?: string | null; delivery_date?: string | null; delivery_slot?: string | null } = {}): Promise<ConfirmOrderResult> {
  const db = getDb();
  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?').get(orderId, shopId) as OrderRow | undefined;
    if (!order) throw new HttpError(404, 'Order not found.', 'not_found');
    if (order.status !== 'draft') throw new HttpError(409, `Order ${order.order_no} is already ${order.status}.`, 'invalid_status');
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(orderId) as OrderItemRow[];
    if (items.length === 0) throw new HttpError(400, 'Cannot confirm an empty order.', 'validation_error');
    const dueDate = opts.due_date !== undefined ? opts.due_date : order.due_date;
    const deliveryDate = opts.delivery_date !== undefined ? opts.delivery_date : order.delivery_date;
    const deliverySlot = opts.delivery_slot !== undefined ? opts.delivery_slot : order.delivery_slot;
    db.prepare(`UPDATE orders SET status = 'confirmed', due_date = ?, delivery_date = ?, delivery_slot = ?, updated_at = ? WHERE id = ?`).run(dueDate ?? null, deliveryDate ?? null, deliverySlot ?? null, nowIso(), orderId);
    recordOrderCharge(shopId, order.customer_id, orderId, order.total_paise, order.order_no, order.order_date);
    let commitmentId: number | null = null;
    if (dueDate) {
      const c = createCommitment(shopId, order.customer_id, orderId, 'payment_followup', dueDate, `Payment due for ${order.order_no}`);
      commitmentId = c.id;
    }
    return commitmentId;
  });
  const commitmentId = tx();
  const view = getOrder(shopId, orderId);
  await syncOrderMemory(shopId, orderId, 'create');
  if (commitmentId) {
    const c = getDb().prepare('SELECT * FROM commitments WHERE id = ?').get(commitmentId) as CommitmentRow;
    await syncPromiseMemory(shopId, c);
  }
  // If the linked order had a delivery promise date, record that too.
  if (view.delivery_date && view.status !== 'delivered') {
    const existing = getDb().prepare(`SELECT * FROM commitments WHERE shop_id = ? AND order_id = ? AND type = 'delivery' AND status = 'open'`).get(shopId, orderId) as CommitmentRow | undefined;
    const c = existing ?? createCommitment(shopId, view.customer_id, orderId, 'delivery', view.delivery_date, `Deliver ${view.order_no}`);
    await syncPromiseMemory(shopId, c);
  }
  return { ...view, commitment_id: commitmentId };
}

export interface UpdateOrderInput {
  items?: OrderItemInput[];
  order_date?: string;
  due_date?: string | null;
  delivery_date?: string | null;
  delivery_slot?: string | null;
  notes?: string | null;
}

/** Edits an order, keeps the ledger consistent via adjustments, and corrects Geniffy memory when order facts change. */
export async function updateOrder(shopId: number, orderId: number, patch: UpdateOrderInput): Promise<OrderView> {
  const db = getDb();
  let memoryChanged = false;
  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?').get(orderId, shopId) as OrderRow | undefined;
    if (!order) throw new HttpError(404, 'Order not found.', 'not_found');
    if (order.status === 'cancelled') throw new HttpError(400, 'Cancelled orders cannot be edited.', 'invalid_status');
    let total = order.total_paise;
    if (patch.items) {
      const { items, total: newTotal } = resolveItems(shopId, patch.items);
      const oldItems = db.prepare('SELECT product_id, name, qty, unit, price_paise, total_paise FROM order_items WHERE order_id = ? ORDER BY id').all(orderId);
      const newComparable = items.map((i) => ({ product_id: i.product_id, name: i.name, qty: i.qty, unit: i.unit, price_paise: i.price_paise, total_paise: i.total_paise }));
      const itemsChanged = JSON.stringify(oldItems) !== JSON.stringify(newComparable);
      if (itemsChanged) {
        db.prepare('DELETE FROM order_items WHERE order_id = ?').run(orderId);
        insertItems(orderId, items);
        const delta = newTotal - order.total_paise;
        if (delta !== 0) {
          if (order.status === 'draft') {
            // not charged yet
          } else {
            recordAdjustment(shopId, order.customer_id, orderId, delta, `Order ${order.order_no} edited`, todayStr());
          }
          memoryChanged = true;
        }
        total = newTotal;
      }
    }
    const next = {
      order_date: patch.order_date ?? order.order_date,
      due_date: patch.due_date !== undefined ? patch.due_date : order.due_date,
      delivery_date: patch.delivery_date !== undefined ? patch.delivery_date : order.delivery_date,
      delivery_slot: patch.delivery_slot !== undefined ? patch.delivery_slot : order.delivery_slot,
      notes: patch.notes !== undefined ? patch.notes : order.notes,
    };
    if (next.due_date !== order.due_date || next.delivery_date !== order.delivery_date || next.delivery_slot !== order.delivery_slot || next.order_date !== order.order_date) memoryChanged = true;
    db.prepare(`UPDATE orders SET order_date = ?, due_date = ?, delivery_date = ?, delivery_slot = ?, notes = ?, total_paise = ?, updated_at = ? WHERE id = ?`)
      .run(next.order_date, next.due_date, next.delivery_date, next.delivery_slot, next.notes, total, nowIso(), orderId);

    if (order.status !== 'draft') {
      // Keep the payment follow-up promise in sync with the order due date.
      const openPromise = db.prepare(`SELECT * FROM commitments WHERE shop_id = ? AND order_id = ? AND type = 'payment_followup' AND status = 'open' ORDER BY id LIMIT 1`).get(shopId, orderId) as CommitmentRow | undefined;
      if (openPromise && next.due_date && next.due_date !== openPromise.due_date) {
        db.prepare(`UPDATE commitments SET due_date = ?, updated_at = ? WHERE id = ?`).run(next.due_date, nowIso(), openPromise.id);
        memoryChanged = true;
      } else if (!openPromise && next.due_date) {
        createCommitment(shopId, order.customer_id, orderId, 'payment_followup', next.due_date, `Payment due for ${order.order_no}`);
      }
      if (next.delivery_date) {
        const dp = db.prepare(`SELECT * FROM commitments WHERE shop_id = ? AND order_id = ? AND type = 'delivery' AND status = 'open' ORDER BY id LIMIT 1`).get(shopId, orderId) as CommitmentRow | undefined;
        if (dp && dp.due_date !== next.delivery_date) {
          db.prepare(`UPDATE commitments SET due_date = ?, updated_at = ? WHERE id = ?`).run(next.delivery_date, nowIso(), dp.id);
        } else if (!dp) {
          createCommitment(shopId, order.customer_id, orderId, 'delivery', next.delivery_date, `Deliver ${order.order_no}`);
        }
        memoryChanged = true;
      }
    }
  });
  tx();
  const view = getOrder(shopId, orderId);
  if (view.status !== 'draft' && memoryChanged) await syncOrderMemory(shopId, orderId, 'correct');
  return view;
}

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: [],
  confirmed: ['ready', 'out_for_delivery', 'delivered', 'cancelled'],
  ready: ['out_for_delivery', 'delivered', 'cancelled'],
  out_for_delivery: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};

export async function updateOrderStatus(shopId: number, orderId: number, status: OrderStatus): Promise<OrderView> {
  const db = getDb();
  let changed = false;
  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?').get(orderId, shopId) as OrderRow | undefined;
    if (!order) throw new HttpError(404, 'Order not found.', 'not_found');
    const allowed = TRANSITIONS[order.status] ?? [];
    if (!allowed.includes(status)) {
      throw new HttpError(409, `Cannot change order ${order.order_no} from ${order.status} to ${status}.${order.status === 'draft' ? ' Confirm the draft first.' : ''}`, 'invalid_transition');
    }
    db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), orderId);
    if (status === 'cancelled') {
      const charge = db.prepare(`SELECT COALESCE(SUM(amount_paise), 0) AS total FROM ledger_entries WHERE shop_id = ? AND order_id = ? AND type IN ('charge', 'adjustment')`).get(shopId, orderId) as { total: number };
      if (Number(charge.total) !== 0) {
        recordAdjustment(shopId, order.customer_id, orderId, -Number(charge.total), `Order ${order.order_no} cancelled`, todayStr());
      }
      db.prepare(`UPDATE commitments SET status = 'cancelled', updated_at = ? WHERE shop_id = ? AND order_id = ? AND status = 'open'`).run(nowIso(), shopId, orderId);
    }
    if (status === 'delivered') {
      db.prepare(`UPDATE commitments SET status = 'done', updated_at = ? WHERE shop_id = ? AND order_id = ? AND type IN ('delivery', 'delivery_change') AND status = 'open'`).run(nowIso(), shopId, orderId);
    }
    changed = true;
  });
  tx();
  if (changed) await syncOrderMemory(shopId, orderId, 'correct');
  return getOrder(shopId, orderId);
}
