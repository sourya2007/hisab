import { getDb } from '../db.js';
import type { CommitmentRow, CustomerRow, OrderRow } from '../types.js';
import { HttpError, nowIso } from '../util.js';
import { getCustomerBalance } from './ledgerService.js';
import { listOrders } from './orderService.js';

export interface CustomerView extends CustomerRow {
  balance_paise: number;
  orders_count: number;
  last_order_date: string | null;
}

export function listCustomers(shopId: number, search = ''): CustomerView[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT c.*,
      (SELECT COALESCE(SUM(l.amount_paise), 0) FROM ledger_entries l WHERE l.shop_id = c.shop_id AND l.customer_id = c.id) AS bal,
      (SELECT COUNT(*) FROM orders o WHERE o.shop_id = c.shop_id AND o.customer_id = c.id AND o.status != 'draft') AS orders_count,
      (SELECT MAX(o.order_date) FROM orders o WHERE o.shop_id = c.shop_id AND o.customer_id = c.id AND o.status != 'draft') AS last_order
    FROM customers c WHERE c.shop_id = ? ORDER BY c.name COLLATE NOCASE ASC
  `).all(shopId) as Array<CustomerRow & { bal: number; orders_count: number; last_order: string | null }>;
  const q = search.trim().toLowerCase();
  return rows
    .filter((r) => !q || r.name.toLowerCase().includes(q) || (r.phone ?? '').includes(q))
    .map(({ bal, last_order, ...rest }) => ({ ...rest, balance_paise: Number(bal) || 0, orders_count: Number(rest.orders_count) || 0, last_order_date: last_order }));
}

export function getCustomer(shopId: number, customerId: number): CustomerView {
  const found = listCustomers(shopId).find((c) => c.id === customerId);
  if (!found) throw new HttpError(404, 'Customer not found.', 'not_found');
  return found;
}

export function getCustomerDetail(shopId: number, customerId: number) {
  const customer = getCustomer(shopId, customerId);
  const db = getDb();
  const orders = listOrders(shopId, { customer_id: customerId, limit: 50 });
  const commitments = db.prepare(`SELECT * FROM commitments WHERE shop_id = ? AND customer_id = ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, due_date ASC, id DESC LIMIT 50`).all(shopId, customerId) as CommitmentRow[];
  return { ...customer, orders, commitments };
}

export interface CustomerInput {
  name: string;
  phone?: string | null;
  address?: string | null;
  language?: string;
  notes?: string | null;
}

export function createCustomer(shopId: number, input: CustomerInput): CustomerRow {
  const db = getDb();
  const info = db.prepare('INSERT INTO customers (shop_id, name, phone, address, language, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(shopId, input.name.trim(), input.phone?.trim() || null, input.address?.trim() || null, input.language || 'bn', input.notes?.trim() || null, nowIso());
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(info.lastInsertRowid)) as CustomerRow;
}

export function updateCustomer(shopId: number, customerId: number, patch: Partial<CustomerInput> & { name?: string }): CustomerRow {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(customerId, shopId) as CustomerRow | undefined;
  if (!existing) throw new HttpError(404, 'Customer not found.', 'not_found');
  const next = {
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    phone: patch.phone !== undefined ? (patch.phone?.trim() || null) : existing.phone,
    address: patch.address !== undefined ? (patch.address?.trim() || null) : existing.address,
    language: patch.language !== undefined ? patch.language : existing.language,
    notes: patch.notes !== undefined ? (patch.notes?.trim() || null) : existing.notes,
  };
  if (!next.name) throw new HttpError(400, 'Customer name is required.', 'validation_error');
  db.prepare('UPDATE customers SET name = ?, phone = ?, address = ?, language = ?, notes = ? WHERE id = ? AND shop_id = ?')
    .run(next.name, next.phone, next.address, next.language, next.notes, customerId, shopId);
  return db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId) as CustomerRow;
}

export function listCommitments(shopId: number, opts: { customer_id?: number } = {}) {
  const db = getDb();
  const rows = opts.customer_id
    ? db.prepare('SELECT * FROM commitments WHERE shop_id = ? AND customer_id = ? ORDER BY due_date ASC, id ASC').all(shopId, opts.customer_id)
    : db.prepare('SELECT * FROM commitments WHERE shop_id = ? ORDER BY due_date ASC, id ASC').all(shopId);
  return rows.map((c) => {
    const row = c as CommitmentRow;
    const customer = db.prepare('SELECT name FROM customers WHERE id = ?').get(row.customer_id) as { name: string } | undefined;
    const order = row.order_id ? db.prepare('SELECT order_no FROM orders WHERE id = ?').get(row.order_id) as { order_no: string } | undefined : undefined;
    return { ...row, customer_name: customer?.name ?? '', order_no: order?.order_no ?? null };
  });
}

export function getCustomerOpenOrders(shopId: number, customerId: number) {
  const db = getDb();
  const orders = listOrders(shopId, { customer_id: customerId, limit: 100 });
  return orders.filter((o) => o.status !== 'draft' && o.status !== 'cancelled' && o.remaining_paise > 0).map((o) => ({ id: o.id, order_no: o.order_no, order_date: o.order_date, total_paise: o.total_paise, paid_paise: o.paid_paise, remaining_paise: o.remaining_paise }));
}

export { getCustomerBalance };
export type { OrderRow };
