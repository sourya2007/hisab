import { Router } from 'express';
import { z } from 'zod';
import { requireShop, shopId } from '../middleware/auth.js';
import { createInboundMessage, listMessages, processMessage } from '../services/messageService.js';
import { ah, parseBody } from '../util.js';

const router = Router();
router.use(requireShop);

const receivedAtSchema = z.string().trim().min(1).max(40).optional();

const createSchema = z.object({
  customer_id: z.number().int().positive(),
  body: z.string().trim().min(1, 'Message text is required.').max(2000),
  received_at: receivedAtSchema,
});

const processSchema = z.object({
  message_id: z.number().int().positive().optional(),
  customer_id: z.number().int().positive().optional(),
  body: z.string().trim().min(1).max(2000).optional(),
  received_at: receivedAtSchema,
}).refine((v) => Boolean(v.message_id) || Boolean(v.customer_id && v.body), {
  message: 'Provide message_id, or customer_id and body.',
});

router.get('/', (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json({ messages: listMessages(shopId(req), status) });
});

// Allows the demo/UI to simulate an inbound customer message.
router.post('/', ah(async (req, res) => {
  const input = parseBody(createSchema, req.body);
  const message = createInboundMessage(shopId(req), input.customer_id, input.body, input.received_at);
  res.status(201).json(message);
}));

router.post('/process', ah(async (req, res) => {
  const input = parseBody(processSchema, req.body);
  const result = await processMessage(shopId(req), input);
  res.json(result);
}));

export default router;
