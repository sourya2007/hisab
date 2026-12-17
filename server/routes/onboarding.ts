import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireAuth, shopId } from '../middleware/auth.js';
import { publicShop, publicUser } from '../services/authService.js';
import { addStarterProductsIfEmpty } from '../services/demoService.js';
import type { ShopRow } from '../types.js';
import { ah, parseBody } from '../util.js';

const router = Router();

const onboardingSchema = z.object({
  shop_name: z.string().trim().min(2, 'Enter your shop name.').max(100),
  owner_name: z.string().trim().min(1).max(80).optional(),
  business_type: z.string().trim().min(1).max(40).optional(),
  city: z.string().trim().min(1, 'Enter your city or town.').max(80),
  address: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(20).optional(),
  language: z.enum(['en', 'bn', 'hi']).optional(),
  reminder_language: z.enum(['en', 'bn', 'hi']).optional(),
  text_size: z.enum(['normal', 'large']).optional(),
  memory_enabled: z.boolean().optional(),
});

router.get('/', requireAuth, (req, res) => {
  res.json({
    user: publicUser(req.auth!.user),
    shop: publicShop(req.auth!.shop),
    complete: Boolean(req.auth!.shop.onboarding_complete),
  });
});

router.post('/complete', requireAuth, ah(async (req, res) => {
  const input = parseBody(onboardingSchema, req.body);
  const db = getDb();
  const id = shopId(req);
  const current = req.auth!.shop;
  db.prepare(`UPDATE shops SET name = ?, owner_name = ?, business_type = ?, city = ?, address = ?, phone = ?, language = ?, reminder_language = ?, text_size = ?, memory_enabled = ?, onboarding_complete = 1 WHERE id = ?`)
    .run(
      input.shop_name,
      input.owner_name || current.owner_name || req.auth!.user.name,
      input.business_type || current.business_type || 'grocery',
      input.city,
      input.address ?? current.address,
      input.phone ?? current.phone,
      input.language ?? current.language,
      input.reminder_language ?? current.reminder_language,
      input.text_size ?? current.text_size,
      input.memory_enabled === undefined ? current.memory_enabled : (input.memory_enabled ? 1 : 0),
      id,
    );
  addStarterProductsIfEmpty(id);
  const shop = db.prepare('SELECT * FROM shops WHERE id = ?').get(id) as ShopRow;
  res.json({ user: publicUser(req.auth!.user), shop: publicShop(shop), complete: true });
}));

export default router;
