import { getDb } from '../db.js';
import type { CustomerRow, ReminderRow, ShopRow } from '../types.js';
import { HttpError, nowIso, todayStr } from '../util.js';
import { getCustomerBalance, getOrderRemaining } from './ledgerService.js';
import type { OrderRow } from '../types.js';

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
export function toBengaliDigits(s: string): string {
  return s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

export function formatIndian(paise: number): string {
  const value = paise / 100;
  const str = Number.isInteger(value) ? String(value) : value.toFixed(2);
  return str.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

export function moneyForLanguage(paise: number, language: string): string {
  const formatted = formatIndian(paise);
  return language === 'bn' ? `₹${toBengaliDigits(formatted)}` : `₹${formatted}`;
}

function bengaliDisplayName(name: string): string {
  // Keep the exact demo reminder wording natural in Bengali.
  if (name === 'Maya Das') return 'মায়া দি';
  return name;
}

function bengaliShopName(name: string): string {
  if (name === 'Maa Annapurna Stores') return 'মা অন্নপূর্ণা স্টোরস';
  return name;
}

/** Natural, respectful reminder templates in the customer's preferred language. */
export function buildReminderText(opts: { customerName: string; shopName: string; amountPaise: number; language: string; orderNo?: string | null }): string {
  const { customerName, shopName, amountPaise, language } = opts;
  const amount = moneyForLanguage(amountPaise, language);
  if (language === 'bn') {
    return `প্রিয় ${bengaliDisplayName(customerName)}, আপনার আগের অর্ডারের ${amount} বাকি আছে। সুবিধামতো পরিশোধ করবেন। ধন্যবাদ — ${bengaliShopName(shopName)}।`;
  }
  if (language === 'hi') {
    return `प्रिय ${customerName}, आपके पिछले ऑर्डर की ${amount} बाकी है। कृपया सुविधानुसार भुगतान करें। धन्यवाद — ${shopName}।`;
  }
  return `Dear ${customerName}, ${amount} is pending from your previous order. Please pay at your convenience. Thank you — ${shopName}.`;
}

export function createReminderDraft(shopId: number, customerId: number, opts: { order_id?: number | null; language?: string } = {}): ReminderRow {
  const db = getDb();
  const customer = db.prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(customerId, shopId) as CustomerRow | undefined;
  if (!customer) throw new HttpError(404, 'Customer not found.', 'not_found');
  const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(shopId) as ShopRow;
  if (!shop) throw new HttpError(404, 'Shop not found.', 'not_found');

  const language = ['en', 'bn', 'hi'].includes(opts.language || '') ? (opts.language as string) : customer.language || 'bn';

  let amount = 0;
  let orderNo: string | null = null;
  let orderId: number | null = null;
  if (opts.order_id) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ? AND shop_id = ? AND customer_id = ?').get(opts.order_id, shopId, customerId) as OrderRow | undefined;
    if (!order) throw new HttpError(404, 'Order not found for this customer.', 'not_found');
    amount = getOrderRemaining(shopId, order);
    orderNo = order.order_no;
    orderId = order.id;
  } else {
    amount = getCustomerBalance(shopId, customerId);
    const open = db.prepare(`SELECT * FROM orders WHERE shop_id = ? AND customer_id = ? AND status IN ('confirmed','ready','out_for_delivery','delivered') ORDER BY order_date DESC, id DESC`).all(shopId, customerId) as OrderRow[];
    const unpaid = open.find((o) => getOrderRemaining(shopId, o) > 0);
    orderNo = unpaid?.order_no ?? null;
    orderId = unpaid?.id ?? null;
  }
  if (amount <= 0) throw new HttpError(400, 'This customer has no outstanding balance, so there is nothing to remind them about.', 'no_outstanding');

  const body = buildReminderText({ customerName: customer.name, shopName: shop.name, amountPaise: amount, language, orderNo });
  const info = db.prepare(`INSERT INTO reminders (shop_id, customer_id, order_id, language, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'draft', ?, ?)`)
    .run(shopId, customerId, orderId, language, body, nowIso(), nowIso());
  return db.prepare('SELECT * FROM reminders WHERE id = ?').get(Number(info.lastInsertRowid)) as ReminderRow;
}

export function updateReminder(shopId: number, reminderId: number, patch: { body?: string; status?: 'draft' | 'sent_demo' }): ReminderRow {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM reminders WHERE id = ? AND shop_id = ?').get(reminderId, shopId) as ReminderRow | undefined;
  if (!existing) throw new HttpError(404, 'Reminder not found.', 'not_found');
  const body = patch.body !== undefined ? patch.body.trim() : existing.body;
  if (!body) throw new HttpError(400, 'Reminder text cannot be empty.', 'validation_error');
  const status = patch.status ?? existing.status;
  db.prepare('UPDATE reminders SET body = ?, status = ?, updated_at = ? WHERE id = ? AND shop_id = ?').run(body, status, nowIso(), reminderId, shopId);
  return db.prepare('SELECT * FROM reminders WHERE id = ?').get(reminderId) as ReminderRow;
}

export function listReminders(shopId: number, customerId?: number): ReminderRow[] {
  const db = getDb();
  if (customerId) return db.prepare('SELECT * FROM reminders WHERE shop_id = ? AND customer_id = ? ORDER BY id DESC LIMIT 50').all(shopId, customerId) as ReminderRow[];
  return db.prepare('SELECT * FROM reminders WHERE shop_id = ? ORDER BY id DESC LIMIT 50').all(shopId) as ReminderRow[];
}

export function draftReminderForToday(shopId: number, customerId: number) {
  return createReminderDraft(shopId, customerId, {});
}

export { todayStr };
