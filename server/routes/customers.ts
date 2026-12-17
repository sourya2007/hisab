import { Router } from 'express';
import { z } from 'zod';
import { ownedCustomer, requireShop, shopId } from '../middleware/auth.js';
import {
  createCustomer, getCustomer, getCustomerDetail, getCustomerOpenOrders, listCustomers, updateCustomer,
} from '../services/customerService.js';
import { listLedger } from '../services/ledgerService.js';
import { correctCustomerMemory, forgetCustomerMemory, getCustomerMemories } from '../services/memoryService.js';
import { ah, parseBody, parseId } from '../util.js';

const router = Router();
router.use(requireShop);

const createSchema = z.object({
  name: z.string().trim().min(1, 'Customer name is required.').max(100),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  language: z.enum(['en', 'bn', 'hi']).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});
const patchSchema = createSchema.partial();
const correctSchema = z.object({
  memory_id: z.number().int().positive(),
  text: z.string().trim().min(1, 'Corrected memory text cannot be empty.').max(4000),
});

router.get('/', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : '';
  res.json({ customers: listCustomers(shopId(req), search) });
});

router.post('/', ah(async (req, res) => {
  const input = parseBody(createSchema, req.body);
  res.status(201).json(createCustomer(shopId(req), input));
}));

router.get('/:id', ah(async (req, res) => {
  const customerId = parseId(req.params.id);
  const detail = getCustomerDetail(shopId(req), customerId);
  res.json({ ...detail, open_orders: getCustomerOpenOrders(shopId(req), customerId) });
}));

router.patch('/:id', ah(async (req, res) => {
  const customerId = parseId(req.params.id);
  ownedCustomer(req, customerId);
  const patch = parseBody(patchSchema, req.body);
  res.json(updateCustomer(shopId(req), customerId, patch));
}));

router.get('/:id/ledger', ah(async (req, res) => {
  const customerId = parseId(req.params.id);
  ownedCustomer(req, customerId);
  const customer = getCustomer(shopId(req), customerId);
  res.json({ balance_paise: customer.balance_paise, entries: listLedger(shopId(req), customerId) });
}));

router.get('/:id/memories', ah(async (req, res) => {
  const customerId = parseId(req.params.id);
  ownedCustomer(req, customerId);
  const result = await getCustomerMemories(shopId(req), customerId);
  res.json(result);
}));

const correctHandler = ah(async (req, res) => {
  const customerId = parseId(req.params.id);
  ownedCustomer(req, customerId);
  const input = parseBody(correctSchema, req.body);
  const result = await correctCustomerMemory(shopId(req), customerId, input.memory_id, input.text);
  res.json(result);
});
router.post('/:id/correct', correctHandler);
router.post('/:id/memories/correct', correctHandler);

router.delete('/:id/memories', ah(async (req, res) => {
  const customerId = parseId(req.params.id);
  ownedCustomer(req, customerId);
  const result = await forgetCustomerMemory(shopId(req), customerId);
  res.json(result);
}));

export default router;
