import { Router } from 'express';
import { requireAuth, shopId } from '../middleware/auth.js';
import { resetDemoData } from '../services/demoService.js';
import { publicShop, publicUser } from '../services/authService.js';
import { getShopMemory } from '../services/memoryService.js';
import { HttpError, ah } from '../util.js';
import { issueSession } from './auth.js';

const router = Router();

router.post('/reset', requireAuth, ah(async (req, res) => {
  if (!req.auth!.shop.is_demo) {
    throw new HttpError(403, 'Demo reset is only available for the demo shop. Your shop data was not touched.', 'demo_only');
  }
  const result = await resetDemoData();
  await issueSession(res, result.user.id);
  res.json({
    ok: true,
    user: publicUser(result.user),
    shop: publicShop(result.shop),
    warnings: result.warnings,
    memory: getShopMemory(result.shop.id),
  });
}));

// Keeps the import used if middleware is extended later.
export { shopId };

export default router;
