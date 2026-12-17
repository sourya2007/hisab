import { getDb } from '../db.js';
import type { ProductRow } from '../types.js';
import { HttpError, nowIso } from '../util.js';

export const UNITS = ['kg', 'gram', 'litre', 'ml', 'piece', 'packet', 'dozen'] as const;

export interface ProductInput {
  name: string;
  aliases?: string;
  unit?: string;
  price_paise: number;
  active?: boolean;
}

export interface ProductView extends Omit<ProductRow, 'active'> {
  active: boolean;
  aliases_list: string[];
}

function view(p: ProductRow): ProductView {
  return { ...p, active: Boolean(p.active), aliases_list: p.aliases ? p.aliases.split(',').map((a) => a.trim()).filter(Boolean) : [] };
}

export function listProducts(shopId: number, includeInactive = false): ProductView[] {
  const rows = getDb().prepare(`SELECT * FROM products WHERE shop_id = ? ${includeInactive ? '' : 'AND active = 1'} ORDER BY name COLLATE NOCASE ASC`).all(shopId) as ProductRow[];
  return rows.map(view);
}

export function createProduct(shopId: number, input: ProductInput): ProductView {
  const db = getDb();
  const name = input.name.trim();
  if (!name) throw new HttpError(400, 'Product name is required.', 'validation_error');
  const unit = input.unit || 'kg';
  if (!UNITS.includes(unit as (typeof UNITS)[number])) throw new HttpError(400, 'Choose a valid unit.', 'validation_error');
  const price = Math.round(input.price_paise);
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Price must be zero or more.', 'validation_error');
  const dup = db.prepare('SELECT id FROM products WHERE shop_id = ? AND lower(name) = lower(?)').get(shopId, name);
  if (dup) throw new HttpError(409, 'A product with this name already exists.', 'duplicate');
  const info = db.prepare('INSERT INTO products (shop_id, name, aliases, unit, price_paise, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(shopId, name, (input.aliases || '').trim(), unit, price, input.active === false ? 0 : 1, nowIso());
  return view(db.prepare('SELECT * FROM products WHERE id = ?').get(Number(info.lastInsertRowid)) as ProductRow);
}

export function updateProduct(shopId: number, productId: number, patch: Partial<ProductInput>): ProductView {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM products WHERE id = ? AND shop_id = ?').get(productId, shopId) as ProductRow | undefined;
  if (!existing) throw new HttpError(404, 'Product not found.', 'not_found');
  const name = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!name) throw new HttpError(400, 'Product name is required.', 'validation_error');
  const unit = patch.unit ?? existing.unit;
  if (!UNITS.includes(unit as (typeof UNITS)[number])) throw new HttpError(400, 'Choose a valid unit.', 'validation_error');
  const price = patch.price_paise !== undefined ? Math.round(patch.price_paise) : existing.price_paise;
  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'Price must be zero or more.', 'validation_error');
  const aliases = patch.aliases !== undefined ? patch.aliases.trim() : existing.aliases;
  const active = patch.active !== undefined ? (patch.active ? 1 : 0) : existing.active;
  db.prepare('UPDATE products SET name = ?, aliases = ?, unit = ?, price_paise = ?, active = ? WHERE id = ? AND shop_id = ?')
    .run(name, aliases, unit, price, active, productId, shopId);
  return view(db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as ProductRow);
}
