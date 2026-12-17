import { Router } from 'express';
import { z } from 'zod';
import { requireShop, shopId } from '../middleware/auth.js';
import {
  ORDER_STATUSES, confirmOrder, createOrderDraft, getOrder, listOrders, updateOrder, updateOrderStatus, type OrderStatus,
} from '../services/orderService.js';
import { ah, parseBody, parseId } from '../util.js';

const router = Router();
router.use(requireShop);

const itemSchema = z.object({
  product_id: z.number().int().positive(),
  qty: z.number().positive('Quantity must be greater than zero.').max(1000),
});
const dateSchema = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD dates.');
const slotSchema = z.string().trim().max(80).nullable().optional();

const createSchema = z.object({
  customer_id: z.number().int().positive(),
  items: z.array(itemSchema).min(1, 'Add at least one item.').max(100),
  order_date: dateSchema.optional(),
  due_date: dateSchema.nullable().optional(),
  delivery_date: dateSchema.nullable().optional(),
  delivery_slot: slotSchema,
  notes: z.string().trim().max(1000).nullable().optional(),
  source_message: z.string().trim().max(2000).nullable().optional(),
  message_id: z.number().int().positive().nullable().optional(),
});

const patchSchema = z.object({
  items: z.array(itemSchema).min(1).max(100).optional(),
  order_date: dateSchema.optional(),
  due_date: dateSchema.nullable().optional(),
  delivery_date: dateSchema.nullable().optional(),
  delivery_slot: slotSchema,
  notes: z.string().trim().max(1000).nullable().optional(),
});

const confirmSchema = z.object({
  due_date: dateSchema.nullable().optional(),
  delivery_date: dateSchema.nullable().optional(),
  delivery_slot: slotSchema,
});

const statusSchema = z.object({ status: z.enum(ORDER_STATUSES) });

router.get('/', (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const customerId = req.query.customer_id ? parseId(req.query.customer_id) : undefined;
  const limit = req.query.limit ? Math.min(parseId(req.query.limit), 300) : undefined;
  res.json({ orders: listOrders(shopId(req), { status, customer_id: customerId, limit }) });
});

router.post('/', ah(async (req, res) => {
  const input = parseBody(createSchema, req.body);
  const order = createOrderDraft(shopId(req), input);
  res.status(201).json(order);
}));

// Draft aliases make the draft workflow explicit for API consumers.
router.get('/drafts/:id', ah(async (req, res) => {
  res.json(getOrder(shopId(req), parseId(req.params.id)));
}));
router.patch('/drafts/:id', ah(async (req, res) => {
  const patch = parseBody(patchSchema, req.body);
  res.json(await updateOrder(shopId(req), parseId(req.params.id), patch));
}));

router.get('/:id', ah(async (req, res) => {
  res.json(getOrder(shopId(req), parseId(req.params.id)));
}));

router.patch('/:id', ah(async (req, res) => {
  const patch = parseBody(patchSchema, req.body);
  res.json(await updateOrder(shopId(req), parseId(req.params.id), patch));
}));

router.post('/:id/confirm', ah(async (req, res) => {
  const opts = parseBody(confirmSchema, req.body ?? {});
  const order = await confirmOrder(shopId(req), parseId(req.params.id), opts);
  res.json(order);
}));

const statusHandler = ah(async (req, res) => {
  const input = parseBody(statusSchema, req.body);
  const order = await updateOrderStatus(shopId(req), parseId(req.params.id), input.status as OrderStatus);
  res.json(order);
});
router.patch('/:id/status', statusHandler);
router.post('/:id/status', statusHandler);

export default router;
