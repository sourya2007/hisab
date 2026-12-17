import { getDb } from '../db.js';
import type { CustomerRow, OrderRow, PaymentRow } from '../types.js';
import { HttpError, todayStr } from '../util.js';
import { getCustomerBalance, getOrderPaid, type PaymentMethod } from './ledgerService.js';
import { getOrderForMemory } from './orderService.js';
import * as memory from './memoryService.js';

export interface PaymentInput {
  order_id?: number | null;
  amount_paise: number;
  method: PaymentMethod;
  paid_at?: string;
  note?: string | null;
}

export interface PaymentResult {
  payment: PaymentRow;
  order_id: number | null;
  order_no: string | null;
  customer_balance_paise: number;
  order_remaining_paise: number | null;
  memory: { status: 'synced' | 'pending' | 'unavailable' | 'skipped'; detail: string };
}

function statusForEvents(externalIds: string[]): PaymentResult['memory'] {
  const db = getDb();
  if (!memory.isMemoryConfigured()) return { status: 'unavailable', detail: 'Geniffy is not connected (GENIFFY_API_KEY missing). The payment is saved locally and queued for memory sync.' };
  const rows = db.prepare(`SELECT status, last_error FROM memory_outbox WHERE external_id IN (${externalIds.map(() => '?').join(',')})`).all(...externalIds) as Array<{ status: string; last_error: string | null }>;
  if (rows.some((r) => r.status === 'failed')) return { status: 'pending', detail: rows.find((r) => r.last_error)?.last_error ?? 'Memory sync will be retried.' };
  if (rows.length && rows.every((r) => r.status === 'synced')) return { status: 'synced', detail: 'Payment memory saved and the related order memory corrected in Geniffy.' };
  return { status: 'pending', detail: 'Memory sync is queued and will be retried.' };
}

/**
 * Records a payment inside a single database transaction (payment + ledger entry), then saves the
 * dated payment memory and corrects the related order memory. Outstanding balance can never go negative.
 */
export async function recordPayment(shopId: number, customerId: number, input: PaymentInput): Promise<PaymentResult> {
  const db = getDb();
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(customerId, shopId) as CustomerRow | undefined;
  if (!customer) throw new HttpError(404, 'Customer not found.', 'not_found');

  const amount = Math.round(input.amount_paise);
  if (!Number.isFinite(amount) || amount <= 0) throw new HttpError(400, 'Payment amount must be greater than zero.', 'validation_error');
  const paidAt = input.paid_at || todayStr();

  const tx = db.transaction(() => {
    const balance = getCustomerBalance(shopId, customerId);
    if (balance <= 0) throw new HttpError(400, 'This customer has no outstanding balance to pay.', 'no_outstanding');

    let order: OrderRow | undefined;
    if (input.order_id) {
      order = db.prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ? AND customer_id = ?').get(input.order_id, shopId, customerId) as OrderRow | undefined;
      if (!order) throw new HttpError(404, 'Order not found for this customer.', 'not_found');
      if (order.status === 'draft' || order.status === 'cancelled') throw new HttpError(400, `Order ${order.order_no} is ${order.status} and cannot take a payment.`, 'invalid_order');
    } else {
      const open = db.prepare(`SELECT * FROM orders WHERE shop_id = ? AND customer_id = ? AND status IN ('confirmed','ready','out_for_delivery','delivered') ORDER BY order_date ASC, id ASC`).all(shopId, customerId) as OrderRow[];
      order = open.find((o) => o.total_paise - getOrderPaid(shopId, o.id) > 0);
    }

    const orderRemainingBefore = order ? Math.max(0, order.total_paise - getOrderPaid(shopId, order.id)) : null;
    if (order && orderRemainingBefore !== null && amount > orderRemainingBefore) {
      throw new HttpError(400, `Payment exceeds the outstanding of order ${order.order_no} (₹${orderRemainingBefore / 100} remaining).`, 'overpayment');
    }
    if (amount > balance) {
      throw new HttpError(400, `Payment exceeds the customer's outstanding balance (₹${balance / 100}).`, 'overpayment');
    }

    const paymentInfo = db.prepare(`INSERT INTO payments (shop_id, customer_id, order_id, amount_paise, method, paid_at, note) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(shopId, customerId, order ? order.id : null, amount, input.method, paidAt, input.note ?? null);
    const paymentId = Number(paymentInfo.lastInsertRowid);
    db.prepare(`INSERT INTO ledger_entries (shop_id, customer_id, order_id, payment_id, type, amount_paise, description, entry_date) VALUES (?, ?, ?, ?, 'payment', ?, ?, ?)`)
      .run(shopId, customerId, order ? order.id : null, paymentId, -amount, `Payment received — ${order ? `Order ${order.order_no}` : 'Khata'} (${input.method.replace('_', ' ')})`, paidAt);

    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId) as PaymentRow;
    return {
      payment,
      order: order ?? null,
      orderRemainingAfter: order ? Math.max(0, order.total_paise - getOrderPaid(shopId, order.id)) : null,
      customerBalanceAfter: getCustomerBalance(shopId, customerId),
    };
  });

  const result = tx();
  const shop = db.prepare('SELECT memory_enabled FROM shops WHERE id = ?').get(shopId) as { memory_enabled: number };

  if (!shop.memory_enabled) {
    return {
      payment: result.payment, order_id: result.order?.id ?? null, order_no: result.order?.order_no ?? null,
      customer_balance_paise: result.customerBalanceAfter, order_remaining_paise: result.orderRemainingAfter,
      memory: { status: 'skipped', detail: 'Memory is turned off for this shop.' },
    };
  }

  const eventIds = [`hisab:s${shopId}:p${result.payment.id}:created`];
  try {
    await memory.rememberPayment(shopId, customerId, {
      payment_id: result.payment.id,
      customer_name: customer.name,
      amount_paise: amount,
      method: result.payment.method,
      paid_at: paidAt,
      order_id: result.order?.id ?? null,
      order_no: result.order?.order_no ?? null,
      order_remaining_paise: result.orderRemainingAfter,
      customer_balance_paise: result.customerBalanceAfter,
    });
    if (result.order) {
      const before = (db.prepare('SELECT COUNT(*) AS n FROM memory_outbox WHERE shop_id = ? AND event_type = ?').get(shopId, 'order_correct') as { n: number }).n;
      const orderView = getOrderForMemory(shopId, result.order.id);
      if (orderView) await memory.correctOrderMemory(shopId, customerId, orderView);
      const after = db.prepare(`SELECT external_id FROM memory_outbox WHERE shop_id = ? AND event_type = 'order_correct' ORDER BY id DESC LIMIT 1`).get(shopId) as { external_id: string } | undefined;
      if (after && (db.prepare('SELECT COUNT(*) AS n FROM memory_outbox WHERE shop_id = ? AND event_type = ?').get(shopId, 'order_correct') as { n: number }).n > before) eventIds.push(after.external_id);
    }
  } catch (err) {
    console.warn('[payments] memory sync deferred:', err instanceof Error ? err.message : 'unknown');
  }

  return {
    payment: result.payment, order_id: result.order?.id ?? null, order_no: result.order?.order_no ?? null,
    customer_balance_paise: result.customerBalanceAfter, order_remaining_paise: result.orderRemainingAfter,
    memory: statusForEvents(eventIds),
  };
}
