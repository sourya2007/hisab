# Hisab (হিসাব) — Digital Khata for Neighbourhood Retail

Hisab is a calm, Bengali-first shop ledger for neighbourhood retailers: customer khata, orders, daily collections, payment reminders, and **Geniffy-backed memory** for recall-based repeat orders. Built for Studio1 Buildathon 2026, problem statement **PS-02**.

The UI keeps the supplied Stitch visual language — forest `#315B45`, terracotta `#B96348`, paper `#F7F6F0`, the Alpana motif, the floating bottom dock, and Inter / Noto Sans Bengali / Devanagari. It is a real database-backed application with a locally compiled Tailwind stylesheet (no CDN, no inline scripts).

## Quick start

Requires **Node.js 20+** (verified on Node 26.12.1) and npm.

```bash
npm install
cp .env.example .env      # then set SESSION_SECRET and (optionally) GENIFFY_API_KEY
npm run db:seed           # creates the demo shop and Maya's exact order history
npm run dev               # http://localhost:3000
```

Open <http://localhost:3000> and click **Explore the demo shop**, or sign in with:

| Field | Value |
| --- | --- |
| Phone | `9876543210` |
| Password | `hisab-demo-2026` |
| Shop | Maa Annapurna Stores, Kolkata |
| Owner | Rohan |

The demo shop is fictional and can be restored at any time from **Settings → Reset demo data** (or `POST /api/demo/reset` while signed in as the demo shop), which also forgets and recreates its Geniffy space.

### Environment

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Set `production` for secure cookies/HSTS and to require `SESSION_SECRET`. |
| `PORT` | `3000` | HTTP port. |
| `SESSION_SECRET` | dev fallback | HMAC secret for the signed session cookie (JWT via `jose`). **Must be ≥16 chars in production.** |
| `GENIFFY_API_KEY` | empty | Server-only Geniffy API key. Without it, memory runs in an honest `not_configured` state: events queue in the outbox, repeat-order recalls are refused (never guessed from SQLite), and status is shown as not connected. |
| `HISAB_DB_PATH` | `data/hisab.db` | SQLite file path. |

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start with `tsx watch` on `server/index.ts`. |
| `npm run build` | Compile Tailwind (`public/assets/css/tailwind.css`) and TypeScript to `dist/`. |
| `npm run build:css` | Rebuild only the local Tailwind stylesheet. |
| `npm start` | Run the production build (`node dist/server/index.js`). |
| `npm run typecheck` | `tsc --noEmit`. |
| `npm test` | Full offline suite (parser, Geniffy mock integration, HTTP API, auth, scoping, demo reset) using `node:test` + in-memory SQLite. No API key or network needed. |
| `npm run test:geniffy` | Live Geniffy SDK contract test. Skips with exit code 0 when `GENIFFY_API_KEY` is absent; creates a throwaway space and always forgets it. |
| `npm run db:seed` | Seed/ensure the demo shop (idempotent). |
| `npm run db:reset` | Forget the demo space (when configured) and rebuild the demo shop from scratch. |

## The demo flow

Seed data includes **Maya Das** with a previous order on **09 Dec 2026**:

| Item | Qty | Rate | Line total |
| --- | --- | --- | --- |
| Rice | 5 kg | ₹60/kg | ₹300 |
| Atta | 2 kg | ₹50/kg | ₹100 |
| Mustard oil | 1 L | ₹180/L | ₹180 |
| Masoor dal | 2 kg | ₹160/kg | ₹320 |
| **Total** | | | **₹900** |

She paid **₹450 by UPI**, leaving **₹450** outstanding. Her message on **16 Dec 2026** reads *"Same as last time, plus 2 kg atta."*

With Geniffy connected and Memory ON, processing that message produces a **draft only**:

- Rice 5 kg ₹300, Atta **4 kg** ₹200, Mustard oil 1 L ₹180, Masoor dal 2 kg ₹320 → **₹1,000**
- Previous **₹450** outstanding is flagged separately and is not added to the draft.
- Confirming the draft charges ₹1,000 to the khata (balance becomes ₹1,450), sends a promise reminder for the selected date, and records the updated order in Geniffy memory.

See [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) for the click-by-click walkthrough and [`docs/GENIFFY_INTEGRATION.md`](docs/GENIFFY_INTEGRATION.md) for the memory design.

## Features

- **Auth & onboarding** — signup/login/logout with `bcryptjs` + signed HttpOnly SameSite cookie; 4-step onboarding (shop details, language/reminder language, text size, starter catalogue of 10 products).
- **Overview** — today's deliveries and collections, new customer messages, outstanding totals, recent activity, customer search.
- **Orders & message inbox** — list/filter orders, create manual orders, edit drafts, confirm drafts (charges ledger, creates delivery/collection commitments + outbox memory), update statuses (`draft → confirmed → ready → out_for_delivery → delivered`, cancel), print-friendly order view.
- **Repeat-order drafts** — mandatory Geniffy `briefing()` before recall; deterministic message parser extracts additions/removals/sets; unmatched products return `needs_review` without a draft; honest `memory_unavailable` state with a Memory ON/OFF demo switch and no local-history fallback.
- **Customers & khata** — customer CRUD, ledger entries (charges, payments, adjustments), per-customer memory list, correction, and labelled forget; open orders; search.
- **Payments** — record partial/full payments by cash/UPI/bank/other; overpayment rejected; balance derived from ledger entries; payment event queued for memory and related order memory corrected.
- **Today's work** — deliveries and collections due today/overdue with one-tap mark done, order status advance.
- **Payment reminders** — Bengali/Hindi/English templates from the real outstanding balance; editable draft saved in `reminders` with `draft`/`sent_demo` status. Demo seed includes the exact Bengali text for Maya: *"প্রিয় মায়া দি, আপনার আগের অর্ডারের ₹৪৫০ বাকি আছে। সুবিধামতো পরিশোধ করবেন। ধন্যবাদ — মা অন্নপূর্ণা স্টোরস।"*
- **Settings** — shop profile, language, reminder language, normal/large text, Memory ON/OFF (enabling flushes queued outbox), demo reset.
- **Products** — catalogue with aliases, units, paise prices, soft deactivation.
- **Memory page** — connection status, shop space, outbox counts, recent events with error/request id, manual retry.
- **Localisation** — English / বাংলা / हिन्दी UI switch persisted to settings and `localStorage`.

## Architecture

```
server/
  index.ts            HTTP entry, outbox retry timer (60s)
  app.ts              createApp(): helmet CSP, rate limits, routers, auth page gate, static public/
  db.ts               better-sqlite3 schema + helpers (WAL, FK)
  env.ts              env loading/validation
  middleware/auth.ts  cookie auth -> { user, shop }, page gate
  routes/*.ts         auth, onboarding, messages, orders, customers, payments,
                      reminders, products, settings, memory, dashboard/today, demo
  services/           auth, customer, product, order, ledger, payment, reminder,
                      messageParser, message, dashboard, demo, memory (all Geniffy calls)
  database/seedCli.ts db:seed / db:reset CLI
public/
  *.html              16 pages (auth, onboarding, 14 business pages)
  assets/css/         tailwind-input.css, built tailwind.css, hisab-ui.css
  assets/js/          api.js, i18n.js, ui.js + one ES module per page
  assets/images/      cover.png (login art), cover.webp, alpana-motif.svg
design/               Original Stitch prototype reference (01-dashboard … 11-products, assets, index/onboarding) — not served
tests/
  all.test.ts         offline test suite (mock Geniffy client)
  geniffy.live.ts     opt-in live Geniffy contract test
```

Key invariants:

- **Money is integer paise** everywhere (`price_paise`, `amount_paise`, `total_paise`). Formatting to ₹ happens only in the UI.
- **Balances derive from the ledger** (`charges − payments + adjustments`), never a mutable balance column.
- **Every query is scoped to the authenticated shop**; `shop_id` is never accepted from the browser.
- **Geniffy calls live only in `server/services/memoryService.ts`**; the API key is never sent to the browser.
- **Mutations that touch orders/payments/ledger/commitments run in SQLite transactions**; the memory outbox is written in the same transaction and flushed after commit.
- **Repeat-order recall never falls back to local order history** when Geniffy is off, unconfigured, or failing.

### API overview

All endpoints are under `/api` and require the session cookie unless noted. Errors return `{ error, code, details? }`.

| Area | Endpoints |
| --- | --- |
| Auth | `POST /auth/signup`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/demo` |
| Onboarding | `GET /onboarding`, `POST /onboarding/complete` |
| Dashboard | `GET /dashboard/summary`, `GET /dashboard/activity`, `GET /today`, `PATCH /commitments/:id` |
| Messages | `GET /messages`, `POST /messages`, `POST /messages/process` |
| Orders | `GET /orders`, `POST /orders`, `GET /orders/drafts/:id`, `PATCH /orders/drafts/:id`, `GET /orders/:id`, `PATCH /orders/:id`, `POST /orders/:id/confirm`, `PATCH|POST /orders/:id/status` |
| Customers | `GET /customers`, `POST /customers`, `GET|PATCH /customers/:id`, `GET /customers/:id/ledger`, `GET /customers/:id/memories`, `POST /customers/:id/correct`, `POST /customers/:id/memories/correct`, `DELETE /customers/:id/memories` |
| Payments | `GET /payments`, `POST /payments` |
| Reminders | `GET /reminders`, `POST /reminders/draft`, `GET|PATCH /reminders/:id` |
| Products | `GET /products`, `POST /products`, `PATCH /products/:id` |
| Settings | `GET /settings`, `PATCH /settings` |
| Memory | `GET /memory/status`, `POST /memory/retry` |
| Demo | `POST /demo/reset` (demo shop only) |

## Testing

```bash
npm test              # offline suite, 16 tests, no key/network required
npm run typecheck
npm run build
npm run test:geniffy  # only exercises Geniffy when GENIFFY_API_KEY is set
```

The offline suite injects a mock Geniffy client via `setMemoryClientForTests()`. The live test creates a unique throwaway space, verifies `memories.add`, `sources.wait`, label-scoped `memories.list`, `sources.text`, `briefing`, `memories.correct`, `sources.deleteLabelled`, and `forgetSpace`, then cleans up.

## Scope and limitations

- Payment reminders are **drafts** saved in Hisab (markable as `sent_demo`); no WhatsApp/SMS gateway is integrated.
- Payments are recorded in Hisab; no live payment gateway/UPI verification is integrated.
- Session cookie auth only (no OTP/password reset); designed as a single-owner shop workspace.
- `public/` is the live app with assets grouped into `css/`, `js/` and `images/`. The original static Stitch prototype lives under `design/` (`01-dashboard/` … `11-products/`, `assets/`, `index.html`, `onboarding.html`) as design reference only; it is not served. The login left panel uses `public/assets/images/cover.png` with a WebP version (`cover.webp`) served first when supported.
