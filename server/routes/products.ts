import { Router } from 'express';
import { z } from 'zod';
import { requireShop, shopId } from '../middleware/auth.js';
import { createProduct, listProducts, updateProduct } from '../services/productService.js';
import { ah, parseBody, parseId } from '../util.js';

const router = Router();
router.use(requireShop);

const priceSchema = z.number().int('Price in paise must be a whole number.').min(0).max(10_000_000);
const createSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required.').max(100),
  aliases: z.string().trim().max(500).optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  price_paise: priceSchema,
  active: z.boolean().optional(),
});
const patchSchema = createSchema.partial();

router.get('/', (req, res) => {
  const includeInactive = req.query.include_inactive === '1' || req.query.include_inactive === 'true';
  res.json({ products: listProducts(shopId(req), includeInactive) });
});

router.post('/', ah(async (req, res) => {
  const input = parseBody(createSchema, req.body);
  res.status(201).json(createProduct(shopId(req), input));
}));

router.patch('/:id', ah(async (req, res) => {
  const input = parseBody(patchSchema, req.body);
  res.json(updateProduct(shopId(req), parseId(req.params.id), input));
}));

export default router;
