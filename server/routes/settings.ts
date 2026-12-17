import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireShop, shopId } from '../middleware/auth.js';
import { publicShop } from '../services/authService.js';
import * as memory from '../services/memoryService.js';
import type { ShopRow } from '../types.js';
import { ah, parseBody } from '../util.js';

const router = Router();
router.use(requireShop);

const settingsSchema = z.object({
  shop_name: z.string().trim().min(2, 'Shop name is too short.').max(100).optional(),
  owner_name: z.string().trim().min(1).max(80).optional(),
  business_type: z.string().trim().min(1).max(40).optional(),
  city: z.string().trim().min(1).max(80).optional(),
  address: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(20).optional(),
  language: z.enum(['en', 'bn', 'hi']).optional(),
  reminder_language: z.enum(['en', 'bn', 'hi']).optional(),
  text_size: z.enum(['normal', 'large']).optional(),
  memory_enabled: z.boolean().optional(),
});

router.get('/', (req, res) => {
  res.json({ shop: publicShop(req.auth!.shop), memory: memory.getShopMemory(shopId(req)) });
});

router.patch('/', ah(async (req, res) => {
  const input = parseBody(settingsSchema, req.body);
  const db = getDb();
  const sid = shopId(req);
  const current = req.auth!.shop;
  const next = {
    name: input.shop_name ?? current.name,
    owner_name: input.owner_name ?? current.owner_name,
    business_type: input.business_type ?? current.business_type,
    city: input.city ?? current.city,
    address: input.address ?? current.address,
    phone: input.phone ?? current.phone,
    language: input.language ?? current.language,
    reminder_language: input.reminder_language ?? current.reminder_language,
    text_size: input.text_size ?? current.text_size,
    memory_enabled: input.memory_enabled === undefined ? current.memory_enabled : (input.memory_enabled ? 1 : 0),
  };
  db.prepare(`UPDATE shops SET name = ?, owner_name = ?, business_type = ?, city = ?, address = ?, phone = ?, language = ?, reminder_language = ?, text_size = ?, memory_enabled = ? WHERE id = ?`)
    .run(next.name, next.owner_name, next.business_type, next.city, next.address, next.phone, next.language, next.reminder_language, next.text_size, next.memory_enabled, sid);
  const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(sid) as ShopRow;
  // When memory is switched back ON, push any queued events in the background.
  if (next.memory_enabled && !current.memory_enabled) {
    memory.flushShopOutbox(sid).catch(() => undefined);
  }
  res.json({ shop: publicShop(shop), memory: memory.getShopMemory(sid) });
}));

export default router;
