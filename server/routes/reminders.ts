import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { ownedCustomer, requireShop, shopId } from '../middleware/auth.js';
import type { ReminderRow } from '../types.js';
import { createReminderDraft, listReminders, updateReminder } from '../services/reminderService.js';
import { ah, parseBody, parseId } from '../util.js';
import { HttpError } from '../util.js';

const router = Router();
router.use(requireShop);

const draftSchema = z.object({
  customer_id: z.number().int().positive(),
  order_id: z.number().int().positive().nullable().optional(),
  language: z.enum(['en', 'bn', 'hi']).optional(),
});
const patchSchema = z.object({
  body: z.string().trim().min(1, 'Reminder text cannot be empty.').max(2000).optional(),
  status: z.enum(['draft', 'sent_demo']).optional(),
}).refine((v) => v.body !== undefined || v.status !== undefined, { message: 'Nothing to update.' });

router.get('/', (req, res) => {
  const customerId = req.query.customer_id ? parseId(req.query.customer_id) : undefined;
  res.json({ reminders: listReminders(shopId(req), customerId) });
});

router.post('/draft', ah(async (req, res) => {
  const input = parseBody(draftSchema, req.body);
  const sid = shopId(req);
  ownedCustomer(req, input.customer_id);
  const reminder = createReminderDraft(sid, input.customer_id, { order_id: input.order_id ?? null, language: input.language });
  res.status(201).json(reminder);
}));

router.get('/:id', ah(async (req, res) => {
  const row = getDb().prepare('SELECT * FROM reminders WHERE id = ? AND shop_id = ?').get(parseId(req.params.id), shopId(req)) as ReminderRow | undefined;
  if (!row) throw new HttpError(404, 'Reminder not found.', 'not_found');
  res.json(row);
}));

router.patch('/:id', ah(async (req, res) => {
  const input = parseBody(patchSchema, req.body);
  res.json(updateReminder(shopId(req), parseId(req.params.id), input));
}));

export default router;
