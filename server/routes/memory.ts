import { Router } from 'express';
import { requireShop, shopId } from '../middleware/auth.js';
import { getShopMemory, retryOutbox } from '../services/memoryService.js';
import { ah } from '../util.js';

const router = Router();
router.use(requireShop);

router.get('/status', (req, res) => {
  res.json(getShopMemory(shopId(req)));
});

router.post('/retry', ah(async (req, res) => {
  const sid = shopId(req);
  const counts = await retryOutbox(sid);
  res.json({ counts, memory: getShopMemory(sid) });
}));

export default router;
