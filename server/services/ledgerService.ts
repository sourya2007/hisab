import { getDb } from '../db.js';
import type { LedgerRow, OrderRow } from '../types.js';

export type PaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'other';

export function getCustomerBalance(shopId: number, customerId: number): number {
  const row = getDb().prepare('SELECT COALESCE(SUM(amount_paise), 0) AS bal FROM ledger_entries WHERE shop_id = ? AND customer_id = ?').get(shopId, customerId) as { bal: number };
  return Number(row.bal) || 0;
}

export function getOrderPaid(shopId: number, orderId: number): number {
  const row = getDb().prepare('SELECT COALESCE(SUM(amount_paise), 0) AS paid FROM payments WHERE shop_id = ? AND order_id = ?').get(shopId, orderId) as { paid: number };
  return Number(row.paid) || 0;
}

export function getOrderRemaining(shopId: number, order: Pick<OrderRow, 'id' | 'total_paise'>): number {
  return Math.max(0, order.total_paise - getOrderPaid(shopId, order.id));
}

export interface LedgerEntryView extends LedgerRow {
  running_paise: number;
}

export function listLedger(shopId: number, customerId: number): LedgerEntryView[] {
  const rows = getDb().prepare(`SELECT * FROM ledger_entries WHERE shop_id = ? AND customer_id = ? ORDER BY entry_date ASC, id ASC`).all(shopId, customerId) as LedgerRow[];
  let running = 0;
  return rows.map((r) => {
    running += r.amount_paise;
    return { ...r, running_paise: running };
  });
}

export function recordOrderCharge(shopId: number, customerId: number, orderId: number, amountPaise: number, orderNo: string, entryDate: string): void {
  getDb().prepare(`INSERT INTO ledger_entries (shop_id, customer_id, order_id, type, amount_paise, description, entry_date) VALUES (?, ?, ?, 'charge', ?, ?, ?)`)
    .run(shopId, customerId, orderId, amountPaise, `Order ${orderNo}`, entryDate);
}

export function recordAdjustment(shopId: number, customerId: number, orderId: number, deltaPaise: number, description: string, entryDate: string): void {
  getDb().prepare(`INSERT INTO ledger_entries (shop_id, customer_id, order_id, type, amount_paise, description, entry_date) VALUES (?, ?, ?, 'adjustment', ?, ?, ?)`)
    .run(shopId, customerId, orderId, deltaPaise, description, entryDate);
}
