import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import path from 'node:path';
import { isProd } from './env.js';
import { pageGate, resolveAuth } from './middleware/auth.js';
import authRouter from './routes/auth.js';
import customersRouter from './routes/customers.js';
import dashboardRouter from './routes/dashboard.js';
import demoRouter from './routes/demo.js';
import memoryRouter from './routes/memory.js';
import messagesRouter from './routes/messages.js';
import onboardingRouter from './routes/onboarding.js';
import ordersRouter from './routes/orders.js';
import paymentsRouter from './routes/payments.js';
import productsRouter from './routes/products.js';
import remindersRouter from './routes/reminders.js';
import settingsRouter from './routes/settings.js';
import { HttpError } from './util.js';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');
const GATED_PAGES = /^\/(dashboard|orders|repeat-order|new-order|order|customers|customer|khata|record-payment|today|reminder|settings|products|memory)\.html$/;

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: isProd ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: isProd ? undefined : false,
  }));
  app.use(cookieParser());
  app.use(express.json({ limit: '300kb' }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 1200,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === 'test',
    message: { error: 'Too many requests. Please slow down.', code: 'rate_limited' },
  });
  app.use('/api', apiLimiter);

  app.use('/api/auth', authRouter);
  app.use('/api/onboarding', onboardingRouter);
  app.use('/api/messages', messagesRouter);
  app.use('/api/orders', ordersRouter);
  app.use('/api/customers', customersRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/reminders', remindersRouter);
  app.use('/api/products', productsRouter);
  app.use('/api/settings', settingsRouter);
  app.use('/api/memory', memoryRouter);
  app.use('/api/demo', demoRouter);
  app.use('/api', dashboardRouter);

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'API endpoint not found.', 'not_found')));

  app.get('/', (req, res, next) => {
    resolveAuth(req)
      .then((auth) => {
        if (!auth) return res.redirect('/index.html');
        return res.redirect(auth.shop.onboarding_complete ? '/dashboard.html' : '/onboarding.html');
      })
      .catch(next);
  });

  // Business pages require an authenticated user whose onboarding is complete (server-side gate).
  app.use((req, res, next) => {
    if (req.method === 'GET' && GATED_PAGES.test(req.path)) return pageGate(req, res, next);
    next();
  });

  app.use(express.static(PUBLIC_DIR, { index: false, maxAge: isProd ? '1h' : 0 }));

  app.use((_req, res) => {
    res.status(404).type('text/plain').send('Not found');
  });

  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, code: err.code, details: err.details });
    }
    const candidate = err as { type?: string; status?: number; message?: string };
    if (candidate?.type === 'entity.parse.failed' || candidate?.status === 400) {
      return res.status(400).json({ error: 'The request body is not valid JSON.', code: 'bad_request' });
    }
    console.error('[server] unhandled error:', err instanceof Error ? err.message : err);
    return res.status(500).json({ error: 'Something went wrong on the server. Please try again.', code: 'internal_error' });
  });

  return app;
}
