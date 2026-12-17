import { Router, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { isProd } from '../env.js';
import { requireAuth } from '../middleware/auth.js';
import {
  createSessionToken, getShopForUser, login, publicShop, publicUser, sessionCookie, signup,
} from '../services/authService.js';
import { ensureDemoShop } from '../services/demoService.js';
import { HttpError, ah, parseBody } from '../util.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test',
  message: { error: 'Too many attempts. Please wait a few minutes and try again.', code: 'rate_limited' },
});

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(sessionCookie.name, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    maxAge: sessionCookie.maxAgeMs,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(sessionCookie.name, { httpOnly: true, sameSite: 'lax', secure: isProd, path: '/' });
}

export async function issueSession(res: Response, userId: number): Promise<void> {
  setSessionCookie(res, await createSessionToken(userId));
}

const phoneSchema = z.string().trim().regex(/^[0-9+\-\s]{6,20}$/, 'Enter a valid mobile number.');

const signupSchema = z.object({
  name: z.string().trim().min(2, 'Enter your name.').max(80),
  phone: phoneSchema,
  password: z.string().min(6, 'Password must be at least 6 characters.').max(100),
});
const loginSchema = z.object({ phone: phoneSchema, password: z.string().min(1, 'Enter your password.').max(100) });

router.post('/signup', authLimiter, ah(async (req, res) => {
  const input = parseBody(signupSchema, req.body);
  const { user, shop } = await signup(input);
  await issueSession(res, user.id);
  res.status(201).json({ user: publicUser(user), shop: publicShop(shop) });
}));

router.post('/login', authLimiter, ah(async (req, res) => {
  const input = parseBody(loginSchema, req.body);
  const { user, shop } = await login(input.phone, input.password);
  await issueSession(res, user.id);
  res.json({ user: publicUser(user), shop: publicShop(shop) });
}));

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.auth!.user), shop: publicShop(req.auth!.shop) });
});

// One-click entry to the fictional, reseedable demo shop.
router.post('/demo', authLimiter, ah(async (_req, res) => {
  const demo = await ensureDemoShop();
  const shop = getShopForUser(demo.user.id)!;
  await issueSession(res, demo.user.id);
  res.json({ user: publicUser(demo.user), shop: publicShop(shop), warnings: demo.warnings });
}));

export { HttpError };
export default router;
