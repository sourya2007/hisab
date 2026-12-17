import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../db.js';
import { sessionCookie, getShopForUser, getUserById, verifySessionToken } from '../services/authService.js';
import type { ShopRow, UserRow } from '../types.js';
import { HttpError } from '../util.js';

export interface AuthContext {
  user: UserRow;
  shop: ShopRow;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function readSessionCookie(req: Request): string | undefined {
  return (req.cookies as Record<string, string> | undefined)?.[sessionCookie.name];
}

export async function resolveAuth(req: Request): Promise<AuthContext | null> {
  const token = readSessionCookie(req);
  if (!token) return null;
  const userId = await verifySessionToken(token);
  if (!userId) return null;
  const user = getUserById(userId);
  if (!user) return null;
  const shop = getShopForUser(user.id);
  if (!shop) return null;
  return { user, shop };
}

/** Requires a signed-in user with a shop. Onboarding does not need to be complete. */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  resolveAuth(req)
    .then((auth) => {
      if (!auth) return next(new HttpError(401, 'Please sign in to continue.', 'unauthenticated'));
      req.auth = auth;
      next();
    })
    .catch(next);
}

/** Requires a signed-in user whose shop onboarding is complete. */
export function requireShop(req: Request, res: Response, next: NextFunction) {
  requireAuth(req, res, (err?: unknown) => {
    if (err) return next(err);
    if (!req.auth!.shop.onboarding_complete) {
      return next(new HttpError(403, 'Finish setting up your shop first.', 'onboarding_required'));
    }
    next();
  });
}

/** Server-side gate for static business pages. */
export function pageGate(req: Request, res: Response, next: NextFunction) {
  resolveAuth(req)
    .then((auth) => {
      if (!auth) return res.redirect('/index.html');
      if (!auth.shop.onboarding_complete) return res.redirect('/onboarding.html');
      next();
    })
    .catch(next);
}

export function shopId(req: Request): number {
  const id = req.auth?.shop.id;
  if (!id) throw new HttpError(401, 'Please sign in to continue.', 'unauthenticated');
  return id;
}

/** Verifies that a customer belongs to the authenticated shop. Never trust browser-supplied shop ids. */
export function ownedCustomer(req: Request, customerId: number) {
  const row = getDb().prepare('SELECT * FROM customers WHERE id = ? AND shop_id = ?').get(customerId, shopId(req));
  if (!row) throw new HttpError(404, 'Customer not found.', 'not_found');
  return row as import('../types.js').CustomerRow;
}
