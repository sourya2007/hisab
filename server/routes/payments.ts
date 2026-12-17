import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { ownedCustomer, requireShop, shopId } from '../middleware/auth.js';
import { recordPayment } from '../services/paymentService.js';
import { ah, parseBody, parseId } from '../util.js';

const router = Router();
router.use(requireShop);

const paymentSchema = z.object({
  customer_id: z.number().int().positive(),
  order_id: z.number().int().positive().nullable().optional(),
  amount_paise: z.number().int('Amount in paise must be a whole number.').positive('Payment amount must be greater than zero.').max(100_000_000_00),
  method: z.enum(['cash', 'upi', 'bank_transfer', 'other']),
  paid_at: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD for the payment date.').optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

router.get('/', (req, res) => {
  const db = getDb();
  const sid = shopId(req);
  const customerId = req.query.customer_id ? parseId(req.query.customer_id) : null;
  const rows = customerId
    ? db.prepare(`SELECT p.*, c.name AS customer_name, o.order_no AS order_no FROM payments p JOIN customers c ON c.id = p.customer_id AND c.shop_id = p.shop_id LEFT JOIN orders o ON o.id = p.order_id AND o.shop_id = p.shop_id WHERE p.shop_id = ? AND p.customer_id = ? ORDER BY p.paid_at DESC, p.id DESC LIMIT 200`).all(sid, customerId)
    : db.prepare(`SELECT p.*, c.name AS customer_name, o.order_no AS order_no FROM payments p JOIN customers c ON c.id = p.customer_id AND c.shop_id = p.shop_id LEFT JOIN orders o ON o.id = p.order_id AND o.shop_id = p.shop_id WHERE p.shop_id = ? ORDER BY p.paid_at DESC, p.id DESC LIMIT 200`).all(sid);
  res.json({ payments: rows });
});

router.post('/', ah(async (req, res) => {
  const input = parseBody(paymentSchema, req.body);
  const sid = shopId(req);
  ownedCustomer(req, input.customer_id);
  const result = await recordPayment(sid, input.customer_id, input);
  res.status(201).json(result);
}));

export default router;
