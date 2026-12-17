# AGENTS.md — Hisab repository guide

Hisab (হিসাব) is a database-backed neighbourhood shop khata app: Express 5 + TypeScript + `better-sqlite3` backend, multi-page HTML/ES-module frontend in `public/`, offline tests, optional live Geniffy integration. Read `README.md` and `docs/GENIFFY_INTEGRATION.md` for product and memory context.

## Commands

```bash
npm run dev          # tsx watch server/index.ts
npm run build        # build:css + tsc -> dist/
npm run start        # node dist/server/index.js
npm run typecheck    # tsc --noEmit
npm test             # offline suite (tests/all.test.ts via tsx)
npm run test:geniffy # live Geniffy test (skips without GENIFFY_API_KEY)
npm run db:seed      # ensure demo shop
npm run db:reset     # reset demo shop + forget Geniffy demo space if configured
npm run build:css    # rebuild public/assets/css/tailwind.css after HTML/JS class changes
```

PowerShell is the shell on Windows: use `;` instead of `&&`, no `head`/`tail`.

## Non-negotiables

- **Money is integer paise.** Store/transport paise (`*_paise`), format to ₹ only in the frontend. Never use floats for money. Quantity math rounds to 3 decimals.
- **Balances come from `ledger_entries`** (`charges − payments + adjustments`), never a stored balance column. Order confirmation posts a charge; edits post adjustments; cancellation reverses; payments post negative entries.
- **Tenant scoping:** every DB query filters by the authenticated `shop_id` from the session middleware. Never accept `shop_id` from request bodies/query. Customers/orders/products/payments/reminders/memories from another shop must 404.
- **All Geniffy SDK calls belong in `server/services/memoryService.ts`.** Server-only key; never expose it to the browser or logs.
- **Memory labels are server-derived:** shop space `shop_<shopId>`, customer labels `{ project: "customer_<customerId>", customer_id: "<customerId>", record_type }`. Never trust browser-supplied labels/space names.
- **Repeat-order recall is briefing-first and mandatory:** call `space.briefing({ project, cue })` before reading the previous order from Geniffy. Never fall back to SQLite order history for recall. If memory is OFF/unconfigured/failing, return an honest `memory_unavailable` outcome with no draft.
- **Writes use the outbox.** Queue memory events in `memory_outbox` inside the same SQLite transaction as the business mutation; flush after commit. Payments/orders must succeed locally even if Geniffy fails.
- **Validation at boundaries:** zod schemas for request bodies, HTTP errors via `HttpError(status, message, code, details?)`.
- **Frontend safety:** escape dynamic HTML with `esc()` from `public/assets/js/ui.js`; no inline event handlers/scripts (CSP `script-src 'self'`). Shared header/dock/helpers live in `ui.js`. API calls go through `api()` in `api.js` (same-origin cookie, credentials included).
- **Styling:** design tokens and component classes live in `public/assets/css/tailwind-input.css` and `tailwind.config.cjs`. Run `npm run build:css` after changing classes/markup. Do not add a Tailwind CDN or inline `<script>` config. Static assets are grouped under `public/assets/{css,js,images}/`; reference them with `/assets/css/…`, `/assets/js/…`, `/assets/images/…`.

## Layout

- `server/index.ts` — server start + 60s outbox retry timer.
- `server/app.ts` — `createApp()`: helmet CSP, rate limits (skipped in tests), JSON parser, routers, auth page gate, static `public/`, 404/error handlers.
- `server/db.ts` — SQLite schema and connection (`openDb(path?)`, `getDb()`, `closeDb()`).
- `server/middleware/auth.ts` — session cookie → `req.auth = { user, shop }`, `requireAuth`, `requireShop`, `pageGate`.
- `server/routes/*.ts` — HTTP endpoints (thin; logic in services).
- `server/services/` — business logic: auth, onboarding/products, customers, orders, ledger, payments, commitments/today/dashboard, reminders, messageParser, messageService (processing + Geniffy recall), memoryService, demoService.
- `server/database/seedCli.ts` — `db:seed` / `db:reset`.
- `public/` — live HTML pages (16) plus grouped assets: `assets/css/` (Tailwind input/output and `hisab-ui.css`), `assets/js/` (shared modules + one per page), `assets/images/` (cover art and Alpana motif).
- `design/` — original static Stitch prototype (`01-dashboard` … `11-products`, its `assets/`, `index.html`, `onboarding.html`). Design reference only; not served by the app. Relative links inside it stay self-contained.
- `tests/all.test.ts` — single offline suite. It sets `NODE_ENV=test`, clears `GENIFFY_API_KEY`, uses in-memory SQLite and injects a mock Geniffy client via `setMemoryClientForTests()`. HTTP tests start `createApp()` on port 0 with a manual cookie jar.
- `tests/geniffy.live.ts` — opt-in live SDK contract check; throwaway space; always forgets in `finally`.

## Demo fixtures (keep exact)

- Shop **Maa Annapurna Stores**, owner **Rohan**, Kolkata; demo login phone `9876543210`, password `hisab-demo-2026` (reserved; signup returns 409 `demo_phone_reserved`).
- Customer **Maya Das**: previous order 09 Dec 2026 — Rice 5 kg @₹60 = ₹300, Atta 2 kg @₹50 = ₹100, Mustard oil 1 L @₹180, Masoor dal 2 kg @₹160 = ₹320, total ₹900; UPI payment ₹450; outstanding ₹450. Message 16 Dec 2026: *"Same as last time, plus 2 kg atta."*
- Expected draft: Rice 5 kg ₹300, Atta 4 kg ₹200, Mustard oil 1 L ₹180, Masoor dal 2 kg ₹320 = ₹1,000; previous ₹450 flagged separately.
- Expected Bengali reminder: `প্রিয় মায়া দি, আপনার আগের অর্ডারের ₹৪৫০ বাকি আছে। সুবিধামতো পরিশোধ করবেন। ধন্যবাদ — মা অন্নপূর্ণা স্টোরস।` (exact template lives in `reminderService.ts`; tests assert it).
- Demo reset requires demo-shop auth; forgets old demo space (warn on failure) and recreates data + fresh session cookie.

## Testing workflow

- After backend/service changes run `npm run typecheck; npm test`.
- After frontend class/markup changes run `npm run build:css` and `npm run build` for final verification.
- Live Geniffy calls are only verified when `GENIFFY_API_KEY` is set and `npm run test:geniffy` is run. Without a key, say so explicitly rather than claiming live verification.
- For UI smoke tests, start the server on a spare port with `HISAB_DB_PATH` pointing at a temp DB (don't pollute `data/hisab.db`).
