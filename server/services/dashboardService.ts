import { getDb } from '../db.js';
import type { CommitmentRow, CustomerRow, OrderRow } from '../types.js';
import { HttpError, nowIso, todayStr } from '../util.js';
import { getCustomerBalance, getOrderRemaining } from './ledgerService.js';
import { getCustomer } from './customerService.js';

export interface DeliveryView {
  commitment_id: number | null;
  order_id: number | null;
  order_no: string | null;
  order_status: string | null;
  customer_id: number;
  customer_name: string;
  phone: string | null;
  address: string | null;
  items_summary: string;
  slot: string | null;
  due_date: string | null;
  overdue: boolean;
  note: string;
}

export interface CollectionView {
  commitment_id: number;
  customer_id: number;
  customer_name: string;
  phone: string | null;
  order_id: number | null;
  order_no: string | null;
  amount_paise: number;
  due_date: string | null;
  overdue: boolean;
  note: string;
}

export interface TodayData {
  date: string;
  deliveries: DeliveryView[];
  collections: CollectionView[];
  summary: { deliveries_count: number; collections_count: number; collections_total_paise: number; overdue_count: number };
}

function itemsSummary(orderId: number | null): string {
  if (!orderId) return '';
  const rows = getDb().prepare('SELECT name, qty, unit FROM order_items WHERE order_id = ? ORDER BY id').all(orderId) as Array<{ name: string; qty: number; unit: string }>;
  return rows.map((r) => `${r.name} ${Number.isInteger(r.qty) ? r.qty : Math.round(r.qty * 100) / 100} ${r.unit}`).join(', ');
}

export function getTodayData(shopId: number): TodayData {
  const db = getDb();
  const today = todayStr();

  interface DeliveryRow {
    commitment_id: number | null; order_id: number | null; order_no: string | null; order_status: string | null;
    customer_id: number; customer_name: string; phone: string | null; address: string | null;
    delivery_slot: string | null; due_date: string | null; note: string | null;
  }

  const fromCommitments = db.prepare(`
    SELECT cm.id AS commitment_id, cm.order_id, o.order_no, o.status AS order_status, cm.due_date, cm.note,
      o.delivery_slot AS delivery_slot, c.id AS customer_id, c.name AS customer_name, c.phone, c.address
    FROM commitments cm
    JOIN customers c ON c.id = cm.customer_id AND c.shop_id = cm.shop_id
    LEFT JOIN orders o ON o.id = cm.order_id AND o.shop_id = cm.shop_id
    WHERE cm.shop_id = ? AND cm.type IN ('delivery', 'delivery_change') AND cm.status = 'open'
      AND (o.id IS NULL OR o.status IN ('confirmed', 'ready', 'out_for_delivery'))
      AND (cm.due_date IS NULL OR cm.due_date <= ?)
  `).all(shopId, today) as DeliveryRow[];
  const fromOrders = db.prepare(`
    SELECT NULL AS commitment_id, o.id AS order_id, o.order_no, o.status AS order_status, o.delivery_date AS due_date,
      '' AS note, o.delivery_slot, c.id AS customer_id, c.name AS customer_name, c.phone, c.address
    FROM orders o JOIN customers c ON c.id = o.customer_id AND c.shop_id = o.shop_id
    WHERE o.shop_id = ? AND o.status IN ('confirmed', 'ready', 'out_for_delivery')
      AND o.delivery_date IS NOT NULL AND o.delivery_date <= ?
      AND NOT EXISTS (
        SELECT 1 FROM commitments cm WHERE cm.shop_id = o.shop_id AND cm.order_id = o.id
          AND cm.type IN ('delivery', 'delivery_change') AND cm.status = 'open'
      )
  `).all(shopId, today) as DeliveryRow[];

  const deliveryMap = new Map<string, DeliveryView>();
  const addDelivery = (r: DeliveryRow) => {
    const key = r.order_id ? `o${r.order_id}` : `c${r.commitment_id}`;
    if (deliveryMap.has(key)) return;
    let slot = r.delivery_slot;
    if (!slot && r.order_id) {
      const o = db.prepare('SELECT delivery_slot FROM orders WHERE id = ?').get(r.order_id) as { delivery_slot: string | null } | undefined;
      slot = o?.delivery_slot ?? null;
    }
    deliveryMap.set(key, {
      commitment_id: r.commitment_id,
      order_id: r.order_id,
      order_no: r.order_no,
      order_status: r.order_status,
      customer_id: r.customer_id,
      customer_name: r.customer_name,
      phone: r.phone,
      address: r.address,
      items_summary: itemsSummary(r.order_id),
      slot,
      due_date: r.due_date,
      overdue: Boolean(r.due_date && r.due_date < today),
      note: r.note ?? '',
    });
  };
  for (const r of fromCommitments) addDelivery(r);
  for (const r of fromOrders) addDelivery(r);

  const deliveries = [...deliveryMap.values()].sort((a, b) => {
    if (a.order_status === 'out_for_delivery' && b.order_status !== 'out_for_delivery') return -1;
    if (b.order_status === 'out_for_delivery' && a.order_status !== 'out_for_delivery') return 1;
    return (a.due_date ?? '').localeCompare(b.due_date ?? '');
  });

  interface PromiseRow extends CommitmentRow { customer_name: string; phone: string | null; order_no: string | null; order_total: number | null }
  const promises = db.prepare(`
    SELECT cm.*, c.name AS customer_name, c.phone, o.order_no, o.total_paise AS order_total
    FROM commitments cm
    JOIN customers c ON c.id = cm.customer_id AND c.shop_id = cm.shop_id
    LEFT JOIN orders o ON o.id = cm.order_id AND o.shop_id = cm.shop_id
    WHERE cm.shop_id = ? AND cm.type = 'payment_followup' AND cm.status = 'open'
      AND cm.due_date IS NOT NULL AND cm.due_date <= ?
    ORDER BY cm.due_date ASC, cm.id ASC
  `).all(shopId, today) as PromiseRow[];

  const collections: CollectionView[] = [];
  for (const p of promises) {
    let amount: number;
    if (p.order_id) {
      const order = db.prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ?').get(p.order_id, shopId) as OrderRow | undefined;
      amount = order && order.status !== 'draft' && order.status !== 'cancelled' ? getOrderRemaining(shopId, order) : 0;
    } else {
      amount = Math.max(0, getCustomerBalance(shopId, p.customer_id));
    }
    if (amount <= 0) continue;
    collections.push({
      commitment_id: p.id,
      customer_id: p.customer_id,
      customer_name: p.customer_name,
      phone: p.phone,
      order_id: p.order_id,
      order_no: p.order_no,
      amount_paise: amount,
      due_date: p.due_date,
      overdue: Boolean(p.due_date && p.due_date < today),
      note: p.note,
    });
  }

  return {
    date: today,
    deliveries,
    collections,
    summary: {
      deliveries_count: deliveries.length,
      collections_count: collections.length,
      collections_total_paise: collections.reduce((sum, c) => sum + c.amount_paise, 0),
      overdue_count: collections.filter((c) => c.overdue).length + deliveries.filter((d) => d.overdue).length,
    },
  };
}

export function getDashboardSummary(shopId: number) {
  const db = getDb();
  const today = getTodayData(shopId);

  const outstanding = db.prepare(`
    SELECT COALESCE(SUM(bal), 0) AS total, COUNT(*) AS active FROM (
      SELECT customer_id, SUM(amount_paise) AS bal FROM ledger_entries WHERE shop_id = ? GROUP BY customer_id HAVING bal > 0
    )
  `).get(shopId) as { total: number; active: number };

  const newMessages = (db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE shop_id = ? AND status = 'new'`).get(shopId) as { n: number }).n;
  const newest = db.prepare(`
    SELECT m.id, m.body, m.received_at, m.customer_id, c.name AS customer_name
    FROM messages m JOIN customers c ON c.id = m.customer_id AND c.shop_id = m.shop_id
    WHERE m.shop_id = ? AND m.status = 'new'
    ORDER BY m.received_at DESC, m.id DESC LIMIT 1
  `).get(shopId) as { id: number; body: string; received_at: string; customer_id: number; customer_name: string } | undefined;

  let newestPreview: null | {
    id: number; body: string; received_at: string; customer_id: number; customer_name: string;
    balance_paise: number; last_order_date: string | null;
  } = null;
  if (newest) {
    const lastOrder = db.prepare(`SELECT MAX(order_date) AS d FROM orders WHERE shop_id = ? AND customer_id = ? AND status NOT IN ('draft', 'cancelled')`)
      .get(shopId, newest.customer_id) as { d: string | null };
    newestPreview = {
      ...newest,
      balance_paise: getCustomerBalance(shopId, newest.customer_id),
      last_order_date: lastOrder.d ?? null,
    };
  }

  const readyCount = today.deliveries.filter((d) => d.order_status === 'ready').length;
  const packingCount = today.deliveries.filter((d) => d.order_status === 'confirmed' || d.order_status === 'out_for_delivery').length;

  return {
    date: today.date,
    orders_to_deliver: { count: today.summary.deliveries_count, ready: readyCount, packing: packingCount },
    money_to_collect_today: { total_paise: today.summary.collections_total_paise, customers_count: today.summary.collections_count },
    total_outstanding: { total_paise: Number(outstanding.total) || 0, active_khatas: Number(outstanding.active) || 0 },
    new_messages: { count: newMessages, newest: newestPreview },
    today_deliveries: today.deliveries.slice(0, 4),
    today_collections: today.collections.slice(0, 4),
  };
}

export interface ActivityItem {
  type: 'charge' | 'payment' | 'adjustment' | 'order' | 'message' | 'reminder';
  title: string;
  detail: string;
  amount_paise?: number;
  customer_id?: number;
  customer_name?: string;
  created_at: string;
}

export function getDashboardActivity(shopId: number, limit = 15): ActivityItem[] {
  const db = getDb();
  const items: ActivityItem[] = [];

  const ledger = db.prepare(`
    SELECT l.id, l.type, l.amount_paise, l.description, l.entry_date, l.created_at, l.customer_id, c.name AS customer_name
    FROM ledger_entries l JOIN customers c ON c.id = l.customer_id AND c.shop_id = l.shop_id
    WHERE l.shop_id = ? ORDER BY l.id DESC LIMIT 25
  `).all(shopId) as Array<{ id: number; type: 'charge' | 'payment' | 'adjustment'; amount_paise: number; description: string; entry_date: string; created_at: string; customer_id: number; customer_name: string }>;
  for (const l of ledger) {
    items.push({
      type: l.type,
      title: l.type === 'payment' ? 'Payment received' : l.type === 'charge' ? 'Order charged to khata' : 'Khata adjustment',
      detail: `${l.customer_name} · ${l.description}`,
      amount_paise: l.amount_paise,
      customer_id: l.customer_id,
      customer_name: l.customer_name,
      created_at: `${l.entry_date}T12:00:00.000Z`,
    });
  }

  const orders = db.prepare(`
    SELECT o.id, o.order_no, o.status, o.total_paise, o.order_date, o.created_at, o.customer_id, c.name AS customer_name
    FROM orders o JOIN customers c ON c.id = o.customer_id AND c.shop_id = o.shop_id
    WHERE o.shop_id = ? AND o.status = 'draft' ORDER BY o.id DESC LIMIT 10
  `).all(shopId) as Array<{ id: number; order_no: string; status: string; total_paise: number; order_date: string; created_at: string; customer_id: number; customer_name: string }>;
  for (const o of orders) {
    items.push({
      type: 'order', title: 'Draft order waiting for review', detail: `${o.customer_name} · ${o.order_no}`,
      amount_paise: o.total_paise, customer_id: o.customer_id, customer_name: o.customer_name, created_at: o.created_at,
    });
  }

  const messages = db.prepare(`
    SELECT m.id, m.body, m.received_at, m.status, m.customer_id, c.name AS customer_name
    FROM messages m JOIN customers c ON c.id = m.customer_id AND c.shop_id = m.shop_id
    WHERE m.shop_id = ? ORDER BY m.received_at DESC LIMIT 10
  `).all(shopId) as Array<{ id: number; body: string; received_at: string; status: string; customer_id: number; customer_name: string }>;
  for (const m of messages) {
    items.push({
      type: 'message', title: m.status === 'new' ? 'New customer message' : 'Customer message processed',
      detail: `${m.customer_name}: "${m.body}"`, customer_id: m.customer_id, customer_name: m.customer_name, created_at: m.received_at,
    });
  }

  return items
    .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0))
    .slice(0, limit);
}

export function updateCommitmentStatus(shopId: number, commitmentId: number, status: 'open' | 'done' | 'cancelled') {
  const db = getDb();
  const row = db.prepare('SELECT * FROM commitments WHERE id = ? AND shop_id = ?').get(commitmentId, shopId) as CommitmentRow | undefined;
  if (!row) throw new HttpError(404, 'Commitment not found.', 'not_found');
  db.prepare('UPDATE commitments SET status = ?, updated_at = ? WHERE id = ? AND shop_id = ?').run(status, nowIso(), commitmentId, shopId);
  return db.prepare('SELECT * FROM commitments WHERE id = ?').get(commitmentId) as CommitmentRow;
}

export { getCustomer };
