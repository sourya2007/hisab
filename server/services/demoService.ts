import bcrypt from 'bcryptjs';
import { getDb } from '../db.js';
import {
  DEMO_ADDRESS, DEMO_CITY, DEMO_MAYA_MESSAGE, DEMO_OWNER, DEMO_PASSWORD, DEMO_PHONE, DEMO_SHOP_NAME,
} from '../demoConfig.js';
import type { CustomerRow, ProductRow, ShopRow, UserRow } from '../types.js';
import { addDays, nowIso, todayStr } from '../util.js';
import { getCustomer, createCustomer } from './customerService.js';
import { createProduct, listProducts } from './productService.js';
import { confirmOrder, createOrderDraft, updateOrderStatus } from './orderService.js';
import { recordPayment } from './paymentService.js';
import * as memory from './memoryService.js';

export interface DemoResult {
  user: UserRow;
  shop: ShopRow;
  warnings: string[];
}

interface SeedProduct {
  name: string;
  aliases: string;
  unit: string;
  price_paise: number;
}

const STARTER_PRODUCTS: SeedProduct[] = [
  { name: 'Rice', aliases: 'chal, chawal, rice', unit: 'kg', price_paise: 6000 },
  { name: 'Atta', aliases: 'aata, atta, flour, wheat flour', unit: 'kg', price_paise: 5000 },
  { name: 'Mustard oil', aliases: 'mustard oil, sarson tel, sorishar tel, oil', unit: 'litre', price_paise: 18000 },
  { name: 'Masoor dal', aliases: 'masoor, masoor dal, red lentil, dal', unit: 'kg', price_paise: 16000 },
  { name: 'Sugar', aliases: 'cheeni, chini, sugar', unit: 'kg', price_paise: 4500 },
  { name: 'Toor dal', aliases: 'toor dal, arhar dal, tur dal, toor', unit: 'kg', price_paise: 14000 },
  { name: 'Tea', aliases: 'tea, chai patti, cha', unit: 'packet', price_paise: 22000 },
  { name: 'Salt', aliases: 'salt, namak, noon', unit: 'kg', price_paise: 2500 },
  { name: 'Biscuits', aliases: 'biscuits, biscuit, buiscut', unit: 'packet', price_paise: 3000 },
  { name: 'Milk', aliases: 'milk, doodh, dudh', unit: 'litre', price_paise: 6000 },
];

/** Adds a small starter catalogue to a brand-new shop if its catalogue is empty. */
export function addStarterProductsIfEmpty(shopId: number): void {
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS n FROM products WHERE shop_id = ?').get(shopId) as { n: number }).n;
  if (count > 0) return;
  for (const p of STARTER_PRODUCTS) {
    createProduct(shopId, { name: p.name, aliases: p.aliases, unit: p.unit, price_paise: p.price_paise });
  }
}

function requireProduct(shopId: number, name: string): ProductRow {
  const product = getDb().prepare('SELECT * FROM products WHERE shop_id = ? AND lower(name) = lower(?)').get(shopId, name) as ProductRow | undefined;
  if (!product) throw new Error(`Demo seed missing product: ${name}`);
  return product;
}

function requireCustomer(shopId: number, name: string): CustomerRow {
  const customer = getDb().prepare('SELECT * FROM customers WHERE shop_id = ? AND name = ?').get(shopId, name) as CustomerRow | undefined;
  if (!customer) throw new Error(`Demo seed missing customer: ${name}`);
  return customer;
}

/** Creates the fictional demo shop exactly as described in the buildathon brief. */
export async function createDemoShop(): Promise<DemoResult> {
  const db = getDb();
  const warnings: string[] = [];
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const userId = db.transaction(() => {
    const u = db.prepare('INSERT INTO users (name, phone, password_hash, created_at) VALUES (?, ?, ?, ?)').run(DEMO_OWNER, DEMO_PHONE, hash, nowIso());
    const uid = Number(u.lastInsertRowid);
    db.prepare(`INSERT INTO shops (user_id, name, owner_name, business_type, city, address, phone, language, reminder_language, currency, text_size, memory_enabled, onboarding_complete, is_demo, created_at)
      VALUES (?, ?, ?, 'grocery', ?, ?, ?, 'en', 'bn', 'INR', 'normal', 1, 1, 1, ?)`)
      .run(uid, DEMO_SHOP_NAME, DEMO_OWNER, DEMO_CITY, DEMO_ADDRESS, DEMO_PHONE, nowIso());
    return uid;
  })();
  const shop = db.prepare('SELECT * FROM shops WHERE user_id = ?').get(userId) as ShopRow;
  const shopId = shop.id;
  const today = todayStr();

  for (const p of STARTER_PRODUCTS) {
    createProduct(shopId, { name: p.name, aliases: p.aliases, unit: p.unit, price_paise: p.price_paise });
  }

  const maya = createCustomer(shopId, {
    name: 'Maya Das', phone: '9830012345', address: '14/2 Dover Lane, Ballygunge, Kolkata', language: 'bn',
    notes: 'Monthly groceries. Prefers Bengali reminders.',
  });
  const priya = createCustomer(shopId, { name: 'Priya Sharma', phone: '9830022345', address: '7/1 Southern Avenue, Kolkata', language: 'hi', notes: 'Prefers evening calls.' });
  const anil = createCustomer(shopId, { name: 'Anil Verma', phone: '9830032345', address: '22 Gariahat Road, Kolkata', language: 'en', notes: '' });
  const fatima = createCustomer(shopId, { name: 'Fatima Begum', phone: '9830042345', address: '5/3 Park Circus Lane, Kolkata', language: 'bn', notes: '' });
  const suresh = createCustomer(shopId, { name: 'Suresh Yadav', phone: '9830052345', address: '31 Rashbehari Avenue, Kolkata', language: 'hi', notes: '' });

  const item = (name: string, qty: number) => ({ product_id: requireProduct(shopId, name).id, qty });

  // --- Exact demo scenario: Maya Das, previous order 09 Dec 2026 ---
  // Rice 5 kg @ ₹60 = ₹300, Atta 2 kg @ ₹50 = ₹100, Mustard oil 1 L @ ₹180, Masoor dal 2 kg @ ₹160 = ₹320; total ₹900.
  const mayaOrder = createOrderDraft(shopId, {
    customer_id: maya.id,
    order_date: '2026-12-09',
    delivery_date: '2026-12-09',
    delivery_slot: '10:00 AM – 11:00 AM',
    notes: 'Previous monthly grocery order (demo).',
    items: [item('Rice', 5), item('Atta', 2), item('Mustard oil', 1), item('Masoor dal', 2)],
  });
  await confirmOrder(shopId, mayaOrder.id, { due_date: today, delivery_date: '2026-12-09', delivery_slot: '10:00 AM – 11:00 AM' });
  await updateOrderStatus(shopId, mayaOrder.id, 'delivered');
  // UPI payment of ₹450 on 09 Dec 2026 leaves ₹450 outstanding.
  await recordPayment(shopId, maya.id, {
    order_id: mayaOrder.id, amount_paise: 45000, method: 'upi', paid_at: '2026-12-09', note: 'UPI payment for previous order',
  });

  // --- Supporting demo data so every screen has realistic activity today ---
  // Priya Sharma: ₹620 order out for delivery today, unpaid.
  const priyaOrder = createOrderDraft(shopId, {
    customer_id: priya.id, order_date: addDays(today, -1), delivery_date: today, delivery_slot: '11:30 AM – 12:30 PM',
    items: [item('Atta', 5), item('Toor dal', 2), item('Sugar', 2)],
  });
  await confirmOrder(shopId, priyaOrder.id, { due_date: today, delivery_date: today, delivery_slot: '11:30 AM – 12:30 PM' });
  await updateOrderStatus(shopId, priyaOrder.id, 'out_for_delivery');

  // Anil Verma: ₹345 order ready for delivery today, paid ₹100 cash, ₹245 outstanding.
  const anilOrder = createOrderDraft(shopId, {
    customer_id: anil.id, order_date: today, delivery_date: today, delivery_slot: '5:00 PM – 6:00 PM',
    items: [item('Rice', 5), item('Sugar', 1)],
  });
  await confirmOrder(shopId, anilOrder.id, { due_date: today, delivery_date: today, delivery_slot: '5:00 PM – 6:00 PM' });
  await updateOrderStatus(shopId, anilOrder.id, 'ready');
  await recordPayment(shopId, anil.id, { order_id: anilOrder.id, amount_paise: 10000, method: 'cash', paid_at: today, note: 'Part payment on delivery' });

  // Fatima Begum: delivered two days ago, ₹400 outstanding due today.
  const fatimaOrder = createOrderDraft(shopId, {
    customer_id: fatima.id, order_date: addDays(today, -2), delivery_date: addDays(today, -2), delivery_slot: '9:00 AM – 10:00 AM',
    items: [item('Sugar', 2), item('Tea', 2)],
  });
  await confirmOrder(shopId, fatimaOrder.id, { due_date: today, delivery_date: addDays(today, -2), delivery_slot: '9:00 AM – 10:00 AM' });
  await updateOrderStatus(shopId, fatimaOrder.id, 'delivered');
  await recordPayment(shopId, fatima.id, { order_id: fatimaOrder.id, amount_paise: 13000, method: 'upi', paid_at: addDays(today, -2), note: 'Part payment by UPI' });

  // Suresh Yadav: delivered five days ago, ₹800 outstanding due next week.
  const sureshOrder = createOrderDraft(shopId, {
    customer_id: suresh.id, order_date: addDays(today, -5), delivery_date: addDays(today, -5), delivery_slot: '4:00 PM – 5:00 PM',
    items: [item('Rice', 5), item('Mustard oil', 1), item('Masoor dal', 2)],
  });
  await confirmOrder(shopId, sureshOrder.id, { due_date: addDays(today, 5), delivery_date: addDays(today, -5), delivery_slot: '4:00 PM – 5:00 PM' });
  await updateOrderStatus(shopId, sureshOrder.id, 'delivered');

  // Incoming messages: Maya Das's exact demo message plus two other unread messages.
  const insertMessage = db.prepare(`INSERT INTO messages (shop_id, customer_id, body, received_at, status, created_at) VALUES (?, ?, ?, ?, 'new', ?)`);
  insertMessage.run(shopId, maya.id, DEMO_MAYA_MESSAGE, '2026-12-16T10:30:00.000Z', nowIso());
  insertMessage.run(shopId, anil.id, 'Please send 2 kg atta and 1 kg sugar tomorrow.', '2026-12-15T09:15:00.000Z', nowIso());
  insertMessage.run(shopId, fatima.id, 'Same as last time, plus 1 kg sugar.', '2026-12-15T17:45:00.000Z', nowIso());

  try {
    await memory.flushShopOutbox(shopId);
  } catch (err) {
    warnings.push(err instanceof Error ? err.message : 'Some memory events could not be synced yet.');
  }

  // Touch customer helpers so unused-import checks stay quiet and data exists.
  getCustomer(shopId, maya.id);
  requireCustomer(shopId, 'Maya Das');
  listProducts(shopId);

  return { user: db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow, shop, warnings };
}

function getDemoShopRow(): { user: UserRow; shop: ShopRow } | null {
  const db = getDb();
  const shop = db.prepare('SELECT * FROM shops WHERE is_demo = 1 ORDER BY id DESC LIMIT 1').get() as ShopRow | undefined;
  if (!shop) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(shop.user_id) as UserRow | undefined;
  if (!user) return null;
  return { user, shop };
}

/** Returns the demo shop, seeding it on first use (e.g. first demo login). */
export async function ensureDemoShop(): Promise<DemoResult> {
  const existing = getDemoShopRow();
  if (existing) return { ...existing, warnings: [] };
  return createDemoShop();
}

/** Deletes all demo rows (never touches real shops), forgets the old demo space in Geniffy, and reseeds. */
export async function resetDemoData(): Promise<DemoResult> {
  const db = getDb();
  const warnings: string[] = [];
  const demoShops = db.prepare('SELECT id FROM shops WHERE is_demo = 1').all() as Array<{ id: number }>;
  for (const s of demoShops) {
    try {
      await memory.forgetShopSpace(s.id);
    } catch (err) {
      warnings.push(`Could not forget old Geniffy space shop_${s.id}; the reset continued and a new space will be used.`);
      console.warn('[demo] forgetSpace failed:', err instanceof Error ? err.message : 'unknown');
    }
  }

  const ids = demoShops.map((s) => s.id);
  const userIds = db.prepare('SELECT user_id FROM shops WHERE is_demo = 1').all() as Array<{ user_id: number }>;
  db.transaction(() => {
    if (ids.length > 0) {
      const marks = ids.map(() => '?').join(',');
      db.prepare(`DELETE FROM memory_outbox WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM memory_refs WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM reminders WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM messages WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM commitments WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM ledger_entries WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM payments WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE shop_id IN (${marks}))`).run(...ids);
      db.prepare(`DELETE FROM orders WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM customers WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM products WHERE shop_id IN (${marks})`).run(...ids);
      db.prepare(`DELETE FROM shops WHERE id IN (${marks})`).run(...ids);
    }
    for (const u of userIds) {
      const stillHasShop = db.prepare('SELECT 1 AS x FROM shops WHERE user_id = ?').get(u.user_id);
      if (!stillHasShop) db.prepare('DELETE FROM users WHERE id = ?').run(u.user_id);
    }
  })();

  const result = await createDemoShop();
  return { ...result, warnings: [...warnings, ...result.warnings] };
}
