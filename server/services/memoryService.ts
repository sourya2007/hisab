/**
 * Central Geniffy integration. All Geniffy SDK calls live in this module.
 * One Geniffy memory space per shop: `shop_<shopId>`.
 * Customers are separated inside that space by labels:
 *   { project: "customer_<customerId>", customer_id: "<customerId>", record_type: "order" | "payment" | "promise" | "preference" | "correction" }
 * Labels are always derived on the server from the authenticated shop and owned customer ids.
 */
import { Geniffy } from 'geniffy';
import { getDb } from '../db.js';
import { env } from '../env.js';
import type { OutboxRow } from '../types.js';
import { HttpError } from '../util.js';

/** Minimal structural types so tests can inject a fake client without a live key. */
export interface MemorySourceLike {
  id: string;
  status?: string;
  external_id?: string | null;
}
export interface MemoryItemLike {
  id: number;
  text: string;
  kind?: string;
  status?: string;
  learned_at?: string | null;
  source?: { id: string | null; title?: string; labels?: Record<string, string> } | null;
}
export interface MemorySpaceLike {
  briefing(opts: { project?: string; cue?: string }): Promise<string>;
  memories: {
    add(input: { text: string; externalId?: string; labels?: Record<string, string> }): Promise<MemorySourceLike>;
    list(opts?: { labels?: Record<string, string>; limit?: number }): Promise<{ memories: MemoryItemLike[] }>;
    correct(id: number, text: string): Promise<{ id: number; corrected: boolean; source?: MemorySourceLike }>;
  };
  sources: {
    text(ref: string): Promise<string>;
    wait(id: string, opts?: { timeoutMs?: number; intervalMs?: number }): Promise<MemorySourceLike>;
    deleteLabelled(labels: Record<string, string | string[]>): Promise<number>;
  };
}
export interface MemoryClientLike {
  space(space: string): MemorySpaceLike;
  forgetSpace(space: string): Promise<void>;
}

let injectedClient: MemoryClientLike | null = null;
let singleton: Geniffy | null = null;

export function setMemoryClientForTests(client: MemoryClientLike | null): void {
  injectedClient = client;
  singleton = null;
}

export function isMemoryConfigured(): boolean {
  if (injectedClient) return true;
  return Boolean(env.geniffyApiKey && env.geniffyApiKey.trim());
}

function getClient(): MemoryClientLike {
  if (injectedClient) return injectedClient;
  if (!singleton) singleton = new Geniffy();
  return singleton as unknown as MemoryClientLike;
}

export function shopSpaceName(shopId: number): string {
  return `shop_${shopId}`;
}
export function customerProject(customerId: number): string {
  return `customer_${customerId}`;
}
export function customerLabels(customerId: number, recordType: string): Record<string, string> {
  return {
    project: customerProject(customerId),
    customer_id: String(customerId),
    record_type: recordType,
  };
}

export function getShopSpace(shopId: number): MemorySpaceLike {
  return getClient().space(shopSpaceName(shopId));
}

function describeError(err: unknown): { message: string; request_id?: string } {
  const e = (err ?? {}) as { name?: string; status?: number; code?: string; requestId?: string; message?: string };
  const request_id = e.requestId;
  if (e.name === 'AuthenticationError' || e.status === 401 || e.status === 403) return { message: 'Geniffy rejected the API key.', request_id };
  if (e.name === 'RateLimitError' || e.status === 429) return { message: 'Geniffy rate limit reached. Will retry later.', request_id };
  if (e.name === 'UsageLimitError' || e.status === 402) return { message: 'Geniffy usage limit reached for this month.', request_id };
  if (e.name === 'APIConnectionError') return { message: 'Could not reach Geniffy. Will retry later.', request_id };
  if (e.name === 'NotFoundError' || e.status === 404) return { message: 'Geniffy could not find that memory.', request_id };
  return { message: `Geniffy request failed${e.status ? ` (${e.status})` : ''}.`, request_id };
}

function logFailure(context: string, requestId?: string): void {
  // Log only a request id, never secrets or customer content.
  console.warn(`[geniffy] ${context} failed${requestId ? ` (request ${requestId})` : ''}`);
}

// ---------- Memory text builders (human readable + machine parseable record line) ----------

export const RECORD_PREFIX = 'HISAB_RECORD ';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function longDate(dateStr: string): string {
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
export function rupees(paise: number): string {
  const v = paise / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
}
export function qtyText(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : String(Math.round(qty * 100) / 100);
}
const METHOD_LABEL: Record<string, string> = { cash: 'cash', upi: 'UPI', bank_transfer: 'bank transfer', other: 'other' };
const STATUS_LABEL: Record<string, string> = {
  draft: 'draft', confirmed: 'confirmed', ready: 'ready', out_for_delivery: 'out for delivery', delivered: 'delivered', cancelled: 'cancelled',
};

export interface OrderMemoryItem {
  product_id?: number | null;
  name: string;
  qty: number;
  unit: string;
  price_paise: number;
}
export interface OrderMemoryInput {
  order_id: number;
  order_no: string;
  order_date: string;
  status: string;
  customer_name: string;
  items: OrderMemoryItem[];
  total_paise: number;
  paid_paise: number;
  remaining_paise: number;
  payment_method?: string | null;
  source_message?: string | null;
  delivery_date?: string | null;
  delivery_slot?: string | null;
  due_date?: string | null;
}

export interface OrderRecord {
  v: 1;
  record_type: 'order';
  order_id: number;
  order_no: string;
  order_date: string;
  customer_name: string;
  status: string;
  total_paise: number;
  delivery_date?: string | null;
  items: Array<{ product_id: number | null; name: string; qty: number; unit: string; price_paise: number }>;
}

export function orderRecord(order: OrderMemoryInput): OrderRecord {
  return {
    v: 1,
    record_type: 'order',
    order_id: order.order_id,
    order_no: order.order_no,
    order_date: order.order_date.slice(0, 10),
    customer_name: order.customer_name,
    status: order.status,
    total_paise: order.total_paise,
    delivery_date: order.delivery_date ?? null,
    items: order.items.map((i) => ({ product_id: i.product_id ?? null, name: i.name, qty: i.qty, unit: i.unit, price_paise: i.price_paise })),
  };
}

export function buildOrderText(order: OrderMemoryInput): string {
  const items = order.items.map((i) => `${qtyText(i.qty)} ${i.unit} ${i.name} (₹${rupees(i.price_paise)}/${i.unit})`);
  const parts = [
    `On ${longDate(order.order_date)}, ${order.customer_name} placed order ${order.order_no}: ${items.join(', ')}.`,
    `Total ₹${rupees(order.total_paise)}. Paid ₹${rupees(order.paid_paise)}. Outstanding ₹${rupees(order.remaining_paise)}.`,
  ];
  if (order.payment_method) parts.push(`Last payment method: ${METHOD_LABEL[order.payment_method] ?? order.payment_method}.`);
  if (order.source_message) parts.push(`Original customer message: "${order.source_message}".`);
  if (order.delivery_date) parts.push(`Delivery promised for ${longDate(order.delivery_date)}${order.delivery_slot ? ` (${order.delivery_slot})` : ''}.`);
  parts.push(`Delivery status: ${STATUS_LABEL[order.status] ?? order.status}.`);
  return `${parts.join(' ')}\n${RECORD_PREFIX}${JSON.stringify(orderRecord(order))}`;
}

export function buildCorrectedOrderText(order: OrderMemoryInput): string {
  const pay = order.paid_paise > 0
    ? `Paid ₹${rupees(order.paid_paise)}${order.payment_method ? ` by ${METHOD_LABEL[order.payment_method] ?? order.payment_method}` : ''}. Remaining amount: ₹${rupees(order.remaining_paise)}.`
    : `No payment received yet. Outstanding ₹${rupees(order.remaining_paise)}.`;
  const items = order.items.map((i) => `${qtyText(i.qty)} ${i.unit} ${i.name} (₹${rupees(i.price_paise)}/${i.unit})`);
  const parts = [
    `${order.customer_name}'s order ${order.order_no} (placed ${longDate(order.order_date)}) was ₹${rupees(order.total_paise)}: ${items.join(', ')}.`,
    pay,
    `Delivery status: ${STATUS_LABEL[order.status] ?? order.status}.`,
  ];
  if (order.delivery_date) parts.push(`Delivery promised for ${longDate(order.delivery_date)}${order.delivery_slot ? ` (${order.delivery_slot})` : ''}.`);
  return `${parts.join(' ')}\n${RECORD_PREFIX}${JSON.stringify(orderRecord(order))}`;
}

export interface PaymentMemoryInput {
  payment_id: number;
  customer_name: string;
  amount_paise: number;
  method: string;
  paid_at: string;
  order_id?: number | null;
  order_no?: string | null;
  order_remaining_paise?: number | null;
  customer_balance_paise: number;
}
export function buildPaymentText(p: PaymentMemoryInput): string {
  const target = p.order_no ? ` towards order ${p.order_no}` : ' towards their khata';
  const parts = [`On ${longDate(p.paid_at)}, ${p.customer_name} paid ₹${rupees(p.amount_paise)} by ${METHOD_LABEL[p.method] ?? p.method}${target}.`];
  if (p.order_remaining_paise != null) parts.push(`Remaining on that order: ₹${rupees(p.order_remaining_paise)}.`);
  parts.push(`Total khata outstanding: ₹${rupees(p.customer_balance_paise)}.`);
  const record = {
    v: 1, record_type: 'payment', payment_id: p.payment_id, amount_paise: p.amount_paise, method: p.method, paid_at: p.paid_at,
    order_id: p.order_id ?? null, order_no: p.order_no ?? null,
  };
  return `${parts.join(' ')}\n${RECORD_PREFIX}${JSON.stringify(record)}`;
}

export interface PromiseMemoryInput {
  promise_id: number;
  customer_name: string;
  type: string;
  due_date?: string | null;
  note?: string | null;
  order_id?: number | null;
  order_no?: string | null;
  status: string;
  created_date: string;
}
export function buildPromiseText(p: PromiseMemoryInput): string {
  const due = p.due_date ? ` due ${longDate(p.due_date)}` : '';
  const order = p.order_no ? ` for order ${p.order_no}` : '';
  const note = p.note ? `: ${p.note}` : '';
  const text = `On ${longDate(p.created_date)}, ${p.customer_name} and the shop agreed on a ${p.type.replace('_', ' ')} commitment${order}${due}${note}. Status: ${p.status}.`;
  const record = { v: 1, record_type: 'promise', promise_id: p.promise_id, type: p.type, due_date: p.due_date ?? null, order_id: p.order_id ?? null, order_no: p.order_no ?? null, status: p.status };
  return `${text}\n${RECORD_PREFIX}${JSON.stringify(record)}`;
}

// ---------- Outbox ----------

interface QueuedPayload {
  text: string;
  record_type: string;
  order_id?: number;
  order_no?: string;
  promise_id?: number;
  [k: string]: unknown;
}

function queueEvent(shopId: number, customerId: number, eventType: string, externalId: string, payload: QueuedPayload): void {
  getDb().prepare(`
    INSERT INTO memory_outbox (shop_id, customer_id, event_type, external_id, payload, status, last_error)
    VALUES (?, ?, ?, ?, ?, 'pending', NULL)
    ON CONFLICT(external_id) DO UPDATE SET
      payload = excluded.payload,
      status = CASE WHEN memory_outbox.status = 'synced' THEN 'synced' ELSE 'pending' END,
      last_error = CASE WHEN memory_outbox.status = 'synced' THEN memory_outbox.last_error ELSE NULL END,
      updated_at = datetime('now')
  `).run(shopId, customerId, eventType, externalId, JSON.stringify(payload));
}

function saveMemoryRef(shopId: number, customerId: number, orderId: number, kind: string, memoryId: number, sourceId: string | null): void {
  getDb().prepare(`
    INSERT INTO memory_refs (shop_id, customer_id, order_id, memory_id, source_id, kind, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(shop_id, order_id, kind) DO UPDATE SET memory_id = excluded.memory_id, source_id = excluded.source_id, updated_at = datetime('now')
  `).run(shopId, customerId, orderId, memoryId, sourceId, kind);
}

function getMemoryRef(shopId: number, orderId: number, kind: string): { memory_id: number; source_id: string | null } | undefined {
  return getDb().prepare('SELECT memory_id, source_id FROM memory_refs WHERE shop_id = ? AND order_id = ? AND kind = ?').get(shopId, orderId, kind) as { memory_id: number; source_id: string | null } | undefined;
}

function parseRecordLines(text: string): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  for (const line of text.split('\n')) {
    const idx = line.indexOf(RECORD_PREFIX);
    if (idx === -1) continue;
    try {
      const parsed = JSON.parse(line.slice(idx + RECORD_PREFIX.length).trim());
      if (parsed && typeof parsed === 'object') out.push(parsed as Record<string, unknown>);
    } catch { /* ignore malformed line */ }
  }
  return out;
}

async function findMemoryIdBySource(mem: MemorySpaceLike, customerId: number, recordType: string, sourceId: string): Promise<number | null> {
  try {
    const page = await mem.memories.list({ labels: customerLabels(customerId, recordType), limit: 25 });
    const match = page.memories.find((m) => m.source?.id === sourceId);
    return match ? match.id : null;
  } catch {
    return null;
  }
}

/** Find the Geniffy memory id of the order memory carrying this order_no (used when local ref is missing). */
async function findOrderMemoryIdByOrderNo(mem: MemorySpaceLike, customerId: number, orderNo: string): Promise<number | null> {
  try {
    const page = await mem.memories.list({ labels: { project: customerProject(customerId), customer_id: String(customerId) }, limit: 50 });
    for (const m of page.memories) {
      if (!m.source?.id) continue;
      try {
        const text = await mem.sources.text(m.source.id);
        const rec = parseRecordLines(text).find((r) => r.record_type === 'order' && r.order_no === orderNo);
        if (rec) return m.id;
      } catch { /* keep scanning */ }
    }
  } catch { /* ignore */ }
  return null;
}

function markOutboxSynced(row: OutboxRow, sourceId: string | null, memoryId: number | null): void {
  getDb().prepare(`UPDATE memory_outbox SET status = 'synced', source_id = ?, memory_id = ?, attempts = attempts + 1, last_error = NULL, request_id = NULL, updated_at = datetime('now') WHERE id = ?`).run(sourceId, memoryId, row.id);
}
function markOutboxUnsent(row: OutboxRow, message: string, requestId?: string): void {
  getDb().prepare(`UPDATE memory_outbox SET last_error = ?, request_id = ?, updated_at = datetime('now') WHERE id = ?`).run(message, requestId ?? null, row.id);
}
function markOutboxFailed(row: OutboxRow, message: string, requestId?: string): void {
  getDb().prepare(`UPDATE memory_outbox SET status = 'failed', attempts = attempts + 1, last_error = ?, request_id = ?, updated_at = datetime('now') WHERE id = ?`).run(message, requestId ?? null, row.id);
}

async function processEvent(row: OutboxRow): Promise<void> {
  if (!isMemoryConfigured()) {
    markOutboxUnsent(row, 'GENIFFY_API_KEY is not configured');
    return;
  }
  const payload = JSON.parse(row.payload) as QueuedPayload;
  const mem = getShopSpace(row.shop_id);
  try {
    if (row.event_type === 'order' || row.event_type === 'payment' || row.event_type === 'promise') {
      const recordType = payload.record_type;
      const src = await mem.memories.add({
        text: payload.text,
        externalId: row.external_id,
        labels: customerLabels(row.customer_id, recordType),
      });
      if (recordType === 'order') {
        try { await mem.sources.wait(src.id, { timeoutMs: 30000, intervalMs: 1000 }); } catch { /* memory may still be learned later */ }
        const memoryId = await findMemoryIdBySource(mem, row.customer_id, 'order', src.id);
        if (memoryId) saveMemoryRef(row.shop_id, row.customer_id, Number(payload.order_id), 'order', memoryId, src.id);
        markOutboxSynced(row, src.id, memoryId);
      } else if (recordType === 'promise') {
        try { await mem.sources.wait(src.id, { timeoutMs: 30000, intervalMs: 1000 }); } catch { /* best effort */ }
        const memoryId = await findMemoryIdBySource(mem, row.customer_id, 'promise', src.id);
        if (memoryId) saveMemoryRef(row.shop_id, row.customer_id, Number(payload.order_id ?? 0), `promise:${payload.promise_id}`, memoryId, src.id);
        markOutboxSynced(row, src.id, memoryId);
      } else {
        // Payments are separate dated events; the related order memory is corrected by its own outbox row.
        await mem.sources.wait(src.id, { timeoutMs: 30000, intervalMs: 1000 }).catch(() => undefined);
        markOutboxSynced(row, src.id, null);
      }
      return;
    }
    if (row.event_type === 'order_correct' || row.event_type === 'promise_correct') {
      const isOrder = row.event_type === 'order_correct';
      const kind = isOrder ? 'order' : `promise:${payload.promise_id}`;
      const refOrderId = Number(payload.order_id ?? 0);
      const ref = getMemoryRef(row.shop_id, refOrderId, kind);
      let memoryId = ref?.memory_id ?? null;
      if (!memoryId && isOrder && payload.order_no) memoryId = await findOrderMemoryIdByOrderNo(mem, row.customer_id, String(payload.order_no));
      if (!memoryId) throw new Error('Related Geniffy memory id is not known yet.');
      const res = await mem.memories.correct(memoryId, payload.text);
      if (res.corrected === false) throw new Error('Geniffy reported the memory could not be corrected.');
      const newMemoryId = res.id ?? memoryId;
      saveMemoryRef(row.shop_id, row.customer_id, refOrderId, kind, newMemoryId, res.source?.id ?? null);
      markOutboxSynced(row, res.source?.id ?? null, newMemoryId);
      return;
    }
    markOutboxFailed(row, `Unknown memory event type: ${row.event_type}`);
  } catch (err) {
    const d = describeError(err);
    logFailure(row.event_type, d.request_id);
    markOutboxFailed(row, d.message, d.request_id);
  }
}

export async function flushShopOutbox(shopId: number): Promise<void> {
  if (!isMemoryConfigured()) return;
  const db = getDb();
  const rows = db.prepare(`SELECT o.* FROM memory_outbox o JOIN shops s ON s.id = o.shop_id WHERE o.shop_id = ? AND s.memory_enabled = 1 AND o.status IN ('pending', 'failed') ORDER BY o.id ASC LIMIT 50`).all(shopId) as OutboxRow[];
  for (const row of rows) {
    await processEvent(row);
  }
}

export async function flushAllPending(): Promise<void> {
  if (!isMemoryConfigured()) return;
  const shops = getDb().prepare(`SELECT DISTINCT o.shop_id FROM memory_outbox o JOIN shops s ON s.id = o.shop_id WHERE s.memory_enabled = 1 AND o.status IN ('pending', 'failed')`).all() as Array<{ shop_id: number }>;
  for (const s of shops) await flushShopOutbox(s.shop_id);
}

/** Retry failed/pending events for the shop; returns counts. */
export async function retryOutbox(shopId: number): Promise<{ synced: number; pending: number; failed: number }> {
  const db = getDb();
  db.prepare(`UPDATE memory_outbox SET status = 'pending' WHERE shop_id = ? AND status = 'failed'`).run(shopId);
  await flushShopOutbox(shopId);
  const counts = db.prepare(`SELECT
      SUM(CASE WHEN status = 'synced' THEN 1 ELSE 0 END) AS synced,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
    FROM memory_outbox WHERE shop_id = ?`).get(shopId) as { synced: number | null; pending: number | null; failed: number | null };
  return { synced: counts.synced ?? 0, pending: counts.pending ?? 0, failed: counts.failed ?? 0 };
}

// ---------- Public memory operations ----------

export async function rememberOrder(shopId: number, customerId: number, order: OrderMemoryInput): Promise<void> {
  const externalId = `hisab:s${shopId}:o${order.order_id}:created`;
  queueEvent(shopId, customerId, 'order', externalId, { text: buildOrderText(order), record_type: 'order', order_id: order.order_id, order_no: order.order_no });
  await flushShopOutbox(shopId);
}

export async function correctOrderMemory(shopId: number, customerId: number, order: OrderMemoryInput): Promise<void> {
  const db = getDb();
  const prefix = `hisab:s${shopId}:o${order.order_id}:correct:`;
  const count = (db.prepare(`SELECT COUNT(*) AS n FROM memory_outbox WHERE external_id LIKE ?`).get(`${prefix}%`) as { n: number }).n;
  queueEvent(shopId, customerId, 'order_correct', `${prefix}${count + 1}`, {
    text: buildCorrectedOrderText(order), record_type: 'correction', order_id: order.order_id, order_no: order.order_no,
  });
  await flushShopOutbox(shopId);
}

export async function rememberPayment(shopId: number, customerId: number, payment: PaymentMemoryInput): Promise<void> {
  const externalId = `hisab:s${shopId}:p${payment.payment_id}:created`;
  queueEvent(shopId, customerId, 'payment', externalId, { text: buildPaymentText(payment), record_type: 'payment', payment_id: payment.payment_id });
  await flushShopOutbox(shopId);
}

export async function rememberPromise(shopId: number, customerId: number, promise: PromiseMemoryInput): Promise<void> {
  const externalId = `hisab:s${shopId}:pr${promise.promise_id}:created`;
  queueEvent(shopId, customerId, 'promise', externalId, { text: buildPromiseText(promise), record_type: 'promise', promise_id: promise.promise_id, order_id: promise.order_id ?? 0 });
  await flushShopOutbox(shopId);
}

export async function correctPromiseMemory(shopId: number, customerId: number, promise: PromiseMemoryInput): Promise<void> {
  const db = getDb();
  const key = `hisab:s${shopId}:pr${promise.promise_id}:correct:`;
  const count = (db.prepare(`SELECT COUNT(*) AS n FROM memory_outbox WHERE external_id LIKE ?`).get(`${key}%`) as { n: number }).n;
  queueEvent(shopId, customerId, 'promise_correct', `${key}${count + 1}`, {
    text: buildPromiseText(promise), record_type: 'correction', promise_id: promise.promise_id, order_id: promise.order_id ?? 0,
  });
  await flushShopOutbox(shopId);
}

export interface BriefingResult {
  ok: boolean;
  briefing?: string;
  error?: string;
  code?: 'not_configured' | 'geniffy_error';
  request_id?: string;
}

/**
 * Mandatory recall call before a repeat-order draft is prepared.
 * Calls Geniffy briefing() scoped to this customer's project label inside the shop space.
 */
export async function getCustomerBriefing(shopId: number, customerId: number, incomingMessage: string): Promise<BriefingResult> {
  if (!isMemoryConfigured()) {
    return { ok: false, code: 'not_configured', error: 'Geniffy is not connected because GENIFFY_API_KEY is not configured.' };
  }
  try {
    const mem = getShopSpace(shopId);
    const briefing = await mem.briefing({ project: customerProject(customerId), cue: incomingMessage });
    return { ok: true, briefing: typeof briefing === 'string' ? briefing : String(briefing ?? '') };
  } catch (err) {
    const d = describeError(err);
    logFailure('briefing', d.request_id);
    return { ok: false, code: 'geniffy_error', error: d.message, request_id: d.request_id };
  }
}

export interface RecalledOrder {
  memory_id: number;
  source_id: string | null;
  record: OrderRecord;
  raw_text: string;
}

/**
 * Reads the customer's order memories from Geniffy (never from SQLite order history), parses the
 * verbatim source text of each memory, and returns the most recent order record.
 */
export async function recallPreviousOrder(shopId: number, customerId: number, briefingText: string): Promise<RecalledOrder | null> {
  if (!isMemoryConfigured()) return null;
  const mem = getShopSpace(shopId);
  const page = await mem.memories.list({
    labels: { project: customerProject(customerId), customer_id: String(customerId) },
    limit: 50,
  });
  const byOrder = new Map<number, RecalledOrder>();
  for (const m of page.memories) {
    let raw = '';
    if (m.source?.id) {
      try { raw = await mem.sources.text(m.source.id); } catch { raw = ''; }
    }
    if (!raw) raw = m.text || '';
    // Prefer machine record lines from the verbatim source; fall back to memory text/quote.
    let records = parseRecordLines(raw).filter((r) => r.record_type === 'order');
    if (records.length === 0) records = parseRecordLines(briefingText).filter((r) => r.record_type === 'order');
    for (const r of records) {
      const orderId = Number(r.order_id);
      if (!Number.isInteger(orderId) || byOrder.has(orderId)) continue;
      const rec = r as unknown as OrderRecord;
      if (!Array.isArray(rec.items)) continue;
      byOrder.set(orderId, { memory_id: m.id, source_id: m.source?.id ?? null, record: rec, raw_text: raw });
    }
  }
  // Memories are returned newest first, so the first record seen per order is the latest correction.
  let best: RecalledOrder | null = null;
  for (const candidate of byOrder.values()) {
    if (candidate.record.status === 'cancelled' || candidate.record.status === 'draft') continue;
    if (!best || candidate.record.order_date > best.record.order_date
      || (candidate.record.order_date === best.record.order_date && candidate.record.order_id > best.record.order_id)) {
      best = candidate;
    }
  }
  return best;
}

export async function getCustomerMemories(shopId: number, customerId: number): Promise<{
  connected: boolean;
  memories: Array<{ id: number; text: string; kind: string; status: string; learned_at: string | null; source: { id: string | null; title?: string; labels?: Record<string, string> } | null }>;
}> {
  if (!isMemoryConfigured()) return { connected: false, memories: [] };
  try {
    const mem = getShopSpace(shopId);
    const page = await mem.memories.list({
      labels: { project: customerProject(customerId), customer_id: String(customerId) },
      limit: 100,
    });
    return {
      connected: true,
      memories: page.memories.map((m) => ({
        id: m.id,
        text: m.text,
        kind: m.kind ?? 'detail',
        status: m.status ?? 'current',
        learned_at: m.learned_at ?? null,
        source: m.source ? { id: m.source.id, title: m.source.title, labels: m.source.labels } : null,
      })),
    };
  } catch (err) {
    const d = describeError(err);
    logFailure('list memories', d.request_id);
    throw new HttpError(502, `Memory service unavailable: ${d.message}`, 'memory_unavailable');
  }
}

/** Removes only this customer's labelled sources. Never calls forgetSpace() for one customer. */
/**
 * Corrects one memory. Verifies first that the memory id belongs to this customer's labelled
 * memories in the authenticated shop's space, so a memory id from another customer/shop is rejected.
 */
export async function correctCustomerMemory(shopId: number, customerId: number, memoryId: number, text: string): Promise<{
  id: number;
  corrected: boolean;
  source_id: string | null;
}> {
  if (!isMemoryConfigured()) {
    throw new HttpError(503, 'Geniffy is not connected, so this memory cannot be corrected right now.', 'memory_unavailable');
  }
  const mem = getShopSpace(shopId);
  try {
    const page = await mem.memories.list({
      labels: { project: customerProject(customerId), customer_id: String(customerId) },
      limit: 100,
    });
    const owned = page.memories.some((m) => m.id === memoryId);
    if (!owned) throw new HttpError(404, 'Memory not found for this customer.', 'not_found');
    const res = await mem.memories.correct(memoryId, text);
    if (res.corrected === false) throw new HttpError(502, 'Geniffy reported that this memory could not be corrected.', 'memory_unavailable');
    const newId = res.id ?? memoryId;
    const sourceId = res.source?.id ?? null;
    getDb().prepare(`UPDATE memory_refs SET memory_id = ?, source_id = COALESCE(?, source_id), updated_at = datetime('now') WHERE shop_id = ? AND customer_id = ? AND memory_id = ?`)
      .run(newId, sourceId, shopId, customerId, memoryId);
    return { id: newId, corrected: true, source_id: sourceId };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    const d = describeError(err);
    logFailure('correct memory', d.request_id);
    throw new HttpError(502, `Could not correct memory: ${d.message}`, 'memory_unavailable', { request_id: d.request_id });
  }
}

/** Removes only this customer's labelled sources. Never calls forgetSpace() for one customer. */
export async function forgetCustomerMemory(shopId: number, customerId: number): Promise<{ deleted: number }> {
  if (!isMemoryConfigured()) {
    throw new HttpError(503, 'Geniffy is not connected, so customer memory cannot be forgotten right now.', 'memory_unavailable');
  }
  const db = getDb();
  try {
    const mem = getShopSpace(shopId);
    const deleted = await mem.sources.deleteLabelled({ project: customerProject(customerId), customer_id: String(customerId) });
    db.prepare('DELETE FROM memory_refs WHERE shop_id = ? AND customer_id = ?').run(shopId, customerId);
    db.prepare('DELETE FROM memory_outbox WHERE shop_id = ? AND customer_id = ?').run(shopId, customerId);
    return { deleted: Number(deleted ?? 0) };
  } catch (err) {
    const d = describeError(err);
    logFailure('forget customer memory', d.request_id);
    throw new HttpError(502, `Could not forget customer memory: ${d.message}`, 'memory_unavailable');
  }
}

export function getShopMemory(shopId: number) {
  const db = getDb();
  const shop = db.prepare('SELECT id, memory_enabled FROM shops WHERE id = ?').get(shopId) as { id: number; memory_enabled: number } | undefined;
  const counts = db.prepare(`SELECT
      SUM(CASE WHEN status = 'synced' THEN 1 ELSE 0 END) AS synced,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed
    FROM memory_outbox WHERE shop_id = ?`).get(shopId) as { synced: number | null; pending: number | null; failed: number | null };
  const events = db.prepare(`SELECT o.id, o.customer_id, c.name AS customer_name, o.event_type, o.external_id, o.status, o.memory_id, o.attempts, o.last_error, o.request_id, o.created_at, o.updated_at
    FROM memory_outbox o LEFT JOIN customers c ON c.id = o.customer_id AND c.shop_id = o.shop_id
    WHERE o.shop_id = ? ORDER BY o.id DESC LIMIT 30`).all(shopId);
  const configured = isMemoryConfigured();
  const pending = counts.pending ?? 0;
  const failed = counts.failed ?? 0;
  return {
    configured,
    connected: configured,
    space: shopSpaceName(shopId),
    memory_enabled: Boolean(shop?.memory_enabled),
    status: !configured ? 'not_configured' : failed > 0 ? 'degraded' : 'connected',
    counts: { synced: counts.synced ?? 0, pending, failed },
    events,
  };
}

export async function forgetShopSpace(shopId: number): Promise<void> {
  if (!isMemoryConfigured()) return;
  await getClient().forgetSpace(shopSpaceName(shopId));
}
