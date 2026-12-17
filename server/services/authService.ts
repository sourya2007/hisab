import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { getDb } from '../db.js';
import { getSessionSecret } from '../env.js';
import type { ShopRow, UserRow } from '../types.js';
import { HttpError } from '../util.js';

const COOKIE_NAME = 'hisab_session';
const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

function secretKey(): Uint8Array {
  return new TextEncoder().encode(getSessionSecret());
}

export async function createSessionToken(userId: number): Promise<string> {
  return new SignJWT({ sub: String(userId) })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${THIRTY_DAYS_SECONDS}s`)
    .sign(secretKey());
}

export async function verifySessionToken(token: string): Promise<number | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    const id = Number(payload.sub);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

export const sessionCookie = {
  name: COOKIE_NAME,
  maxAgeMs: THIRTY_DAYS_SECONDS * 1000,
};

export function getShopForUser(userId: number): ShopRow | undefined {
  return getDb().prepare('SELECT * FROM shops WHERE user_id = ?').get(userId) as ShopRow | undefined;
}

export function getUserById(userId: number): UserRow | undefined {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
}

export function publicUser(user: UserRow) {
  return { id: user.id, name: user.name, phone: user.phone };
}

export function publicShop(shop: ShopRow) {
  return {
    id: shop.id,
    name: shop.name,
    owner_name: shop.owner_name,
    business_type: shop.business_type,
    city: shop.city,
    address: shop.address,
    phone: shop.phone,
    language: shop.language,
    reminder_language: shop.reminder_language,
    currency: shop.currency,
    text_size: shop.text_size,
    memory_enabled: Boolean(shop.memory_enabled),
    onboarding_complete: Boolean(shop.onboarding_complete),
    is_demo: Boolean(shop.is_demo),
  };
}

export async function signup(input: { name: string; phone: string; password: string }) {
  const db = getDb();
  if (input.phone === '9876543210') {
    throw new HttpError(409, 'This mobile number is reserved for the demo shop. Use another number or try the demo.', 'demo_phone_reserved');
  }
  const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(input.phone);
  if (existing) throw new HttpError(409, 'An account with this mobile number already exists. Please sign in.', 'phone_taken');
  const hash = await bcrypt.hash(input.password, 10);
  const tx = db.transaction(() => {
    const info = db.prepare('INSERT INTO users (name, phone, password_hash) VALUES (?, ?, ?)').run(input.name, input.phone, hash);
    const userId = Number(info.lastInsertRowid);
    db.prepare('INSERT INTO shops (user_id, owner_name, phone) VALUES (?, ?, ?)').run(userId, input.name, input.phone);
    return userId;
  });
  const userId = tx();
  const user = getUserById(userId)!;
  const shop = getShopForUser(userId)!;
  return { user, shop };
}

export async function login(phone: string, password: string) {
  const db = getDb();
  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) as UserRow | undefined;
  const ok = user ? await bcrypt.compare(password, user.password_hash) : false;
  if (!user || !ok) throw new HttpError(401, 'Mobile number or password is incorrect.', 'invalid_credentials');
  const shop = getShopForUser(user.id);
  if (!shop) throw new HttpError(500, 'Shop profile is missing for this account.', 'shop_missing');
  return { user, shop };
}
