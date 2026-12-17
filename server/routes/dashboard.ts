import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireShop, shopId } from '../middleware/auth.js';
import type { CommitmentRow } from '../types.js';
import {
  getDashboardActivity, getDashboardSummary, getTodayData, updateCommitmentStatus,
} from '../services/dashboardService.js';
import * as memory from '../services/memoryService.js';
import { ah, parseBody, parseId } from '../util.js';

const router = Router();

router.get('/dashboard/summary', requireShop, (req, res) => {
  res.json(getDashboardSummary(shopId(req)));
});

router.get('/dashboard/activity', requireShop, (req, res) => {
  res.json({ activity: getDashboardActivity(shopId(req)) });
});

router.get('/today', requireShop, (req, res) => {
  res.json(getTodayData(shopId(req)));
});

const commitmentSchema = z.object({ status: z.enum(['open', 'done', 'cancelled']) });

router.patch('/commitments/:id', requireShop, ah(async (req, res) => {
  const sid = shopId(req);
  const input = parseBody(commitmentSchema, req.body);
  const commitment = updateCommitmentStatus(sid, parseId(req.params.id), input.status);
  // Reflect the promise status change in Geniffy memory (queued via the outbox when off/unavailable).
  try {
    const db = getDb();
    const shop = db.prepare('SELECT memory_enabled FROM shops WHERE id = ?').get(sid) as { memory_enabled: number } | undefined;
    if (shop?.memory_enabled) {
      const customer = db.prepare('SELECT name FROM customers WHERE id = ? AND shop_id = ?').get(commitment.customer_id, sid) as { name: string } | undefined;
      const order = commitment.order_id
        ? db.prepare('SELECT order_no FROM orders WHERE id = ? AND shop_id = ?').get(commitment.order_id, sid) as { order_no: string } | undefined
        : undefined;
      if (customer) {
        await memory.correctPromiseMemory(sid, commitment.customer_id, {
          promise_id: commitment.id,
          customer_name: customer.name,
          type: commitment.type,
          due_date: commitment.due_date,
          note: commitment.note,
          order_id: commitment.order_id,
          order_no: order?.order_no ?? null,
          status: commitment.status,
          created_date: commitment.created_at.slice(0, 10),
        });
      }
    }
  } catch (err) {
    console.warn('[commitments] memory sync deferred:', err instanceof Error ? err.message : 'unknown');
  }
  res.json(commitment as CommitmentRow);
}));

export default router;
