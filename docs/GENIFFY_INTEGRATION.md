# Geniffy Integration

All Geniffy SDK calls live in one server-only module: `server/services/memoryService.ts`. The browser never receives `GENIFFY_API_KEY` or talks to Geniffy directly. The SDK is the official `geniffy` package (`0.8.0`).

## Configuration

- Set `GENIFFY_API_KEY` in `.env` or the environment. It is read once via `server/env.ts`.
- If the key is missing, Hisab reports `configured: false` and `status: "not_configured"`. Writes still queue in the local `memory_outbox`; repeat-order recall returns an honest `memory_unavailable` response. Nothing silently degrades into SQLite-based recall.
- In tests, `setMemoryClientForTests(client)` injects a mock implementing the same structural interface used from the real SDK.

## Space and label model

- **One Geniffy space per shop:** `shop_<shopId>` (e.g. `shop_1`). This keeps every shop's memory isolated at the space level.
- **Customers are separated inside the shop space by labels**, always derived server-side from the authenticated shop and an owned customer id:

```json
{
  "project": "customer_<customerId>",
  "customer_id": "<customerId>",
  "record_type": "order | payment | promise | preference | correction"
}
```

- `briefing()` is called with `{ project: "customer_<id>", cue: <incoming message> }`.
- `memories.list()` is called with the full `{ project, customer_id }` label filter.
- `sources.deleteLabelled()` for a single customer is called with `{ project: "customer_<id>", customer_id: "<id>" }`, so one customer can be forgotten without touching other customers or calling `forgetSpace()` on the whole shop.
- Memory ids are validated against the customer's labelled memories before `memories.correct()` is called, so a memory id from another customer or shop is rejected with 404.

## What gets written

Memory text is human-readable prose followed by a single machine-parseable line beginning with `HISAB_RECORD ` and a JSON payload. `recallPreviousOrder()` parses these lines from the verbatim source returned by `sources.text()` — Geniffy is the source of truth for recall, not local order rows.

| Event type | Trigger | Labels `record_type` | Notes |
| --- | --- | --- | --- |
| `order` | Order confirmed (and seeded previous order) | `order` | Includes items, prices, total, paid, outstanding. After `memories.add`, waits for `sources.wait`, then stores `memory_refs` (memory id/source id) and records `memory_id` on the outbox row. |
| `order_correct` | Confirmed order edited, or payment changes its paid/outstanding summary | `correction` | Calls `memories.correct()` on the referenced order memory and updates `memory_refs`. |
| `payment` | Payment recorded | `payment` | Separate dated event with amount, method, and total khata outstanding. |
| `promise` | Order confirmed with a delivery/collection date, or commitment completed | `promise` | Records the promise date/slot/amount; corrections applied when status changes. |
| `promise_correct` | Commitment status or details updated | `correction` | Calls `memories.correct()` on the promise memory. |

`external_id` format: `hisab:s<shopId>:o<orderId>:created`, `...:correct:<n>`, `hisab:s<shopId>:p<paymentId>:created`, `hisab:s<shopId>:pr<promiseId>:created|correct:<n>`. Deterministic ids prevent duplicate stored memories on retry.

## Outbox and retry

- Every memory write is inserted into `memory_outbox` **in the same SQLite transaction** as the business mutation (order confirm/edit/cancel, payment, commitment update, customer correction/forget handled separately).
- After commit, the service calls `flushShopOutbox(shopId)`.
- Flushing selects `pending`/`failed` rows for shops with `memory_enabled = 1`, oldest first (max 50 per pass).
- Outcomes:
  - success → `status = 'synced'`, stores `memory_id` (and `source_id` in `memory_refs` where relevant);
  - transient/permanent API failure → `status = 'failed'`, `attempts++`, `last_error` (safe description, never content or secrets), `request_id` if Geniffy supplied one;
  - no API key configured → stays `pending` with `last_error = NULL`, so it syncs cleanly once the key is added.
- Retry paths:
  - `POST /api/memory/retry` resets `failed` rows to `pending` and flushes immediately.
  - Server background timer flushes all pending/failed rows every 60 seconds (`server/index.ts`), and on startup.
  - `PATCH /api/settings` with `memory_enabled: true` triggers a background flush.
- `GET /api/memory/status` returns: `configured`, `connected`, `space`, `memory_enabled`, `status` (`not_configured` | `degraded` when any failed | `connected`), `counts {synced, pending, failed}`, and the 30 most recent outbox events.

## Repeat-order recall (briefing-first)

`POST /api/messages/process` handles inbound messages (`message_id` or `customer_id + body`).

1. `server/services/messageParser.ts` deterministically classifies the message: repeat intent (`same as last time`, etc.) vs direct items; extracts quantity changes (`plus 2 kg atta`, `remove 1 kg rice`, `set ...`).
2. **Non-repeat message** → `outcome: "manual_required"` with any understood direct items; no briefing is needed and no draft is created.
3. **Repeat message with memory OFF** (`shops.memory_enabled = 0`) → `outcome: "memory_unavailable"`, `reason: "memory_disabled"`; no draft.
4. **Repeat message with memory ON**:
   - **Mandatory step:** `getCustomerBriefing()` calls `space.briefing({ project, cue })`. If Geniffy is not configured or the call fails, return `outcome: "memory_unavailable"` with `reason: "not_configured" | "briefing_failed"` and the error/request id. **No draft is created.**
   - `recallPreviousOrder()` lists the customer's labelled memories (limit 50), reads verbatim source text via `sources.text()` (falling back to the memory text), extracts `HISAB_RECORD` lines with `record_type: "order"`, prefers the latest correction, skips cancelled/draft orders, and picks the most recent non-cancelled order. If none is found → `outcome: "memory_unavailable"`, `reason: "no_previous_order"`. **Local SQLite order history is never used as fallback.**
   - The recalled items are matched against the shop's active catalogue by product id, name, or alias. Requested changes are applied (`add`/`set`/`remove`), prices come from the current catalogue. Any unmatched item or empty result → `outcome: "needs_review"` and no draft. The briefing text is still returned for transparency.
   - On success, a **draft order** is created (`status: "draft"`, no ledger charge), linked to the message, and the message becomes `processed`. The response returns the briefing, recalled previous order, `previous_balance_paise`, and `draft_total_paise` separately. The UI shows the previous balance as a separate warning, never added to the draft total.
5. The draft is charged to the khata only when the shop owner confirms it (`POST /api/orders/:id/confirm`), which also queues promise/order memory.

For the seeded demo message *"Same as last time, plus 2 kg atta."* the recalled order is the 09 Dec 2026 order (₹900, outstanding ₹450) and the draft becomes Rice 5 kg ₹300, Atta 4 kg ₹200, Mustard oil 1 L ₹180, Masoor dal 2 kg ₹320 = **₹1,000**.

## Corrections and forget

- **Customer memory page / API:** `GET /api/customers/:id/memories` lists the customer's labelled memories (or `connected: false` when unconfigured). `POST /api/customers/:id/correct` (alias `POST /api/customers/:id/memories/correct`) calls `memories.correct()` after ownership validation. `DELETE /api/customers/:id/memories` calls `sources.deleteLabelled()` for that customer and clears local `memory_refs`/`memory_outbox` rows for them.
- **Demo reset:** `POST /api/demo/reset` / `npm run db:reset` calls `forgetShopSpace(oldDemoShopId)` (i.e. `client.forgetSpace("shop_<oldId>")`) when Geniffy is configured. Failures are logged and returned as warnings; the local demo data is recreated regardless. The new demo shop receives a fresh space name `shop_<newId>` and a fresh session cookie.

## Honest failure states in the UI

| State | Where it shows |
| --- | --- |
| Memory not configured (`GENIFFY_API_KEY` missing) | Chips say "Geniffy not connected"; memory page shows pending outbox; repeat-order returns "Memory unavailable — no repeat-order draft created" with a manual-order link. |
| Memory switched OFF | Demo toggle on Repeat order / Memory pages and Settings; recall returns "Memory is OFF" with no draft and no fallback. |
| Briefing or recall API failure | Error message plus Geniffy request id when available; draft refused; outbox unaffected. |
| Outbox write failure | Order/payment still succeeds locally; memory page shows `failed` event with safe error text; Retry button (or 60s timer) recovers. |

## Live verification

`tests/geniffy.live.ts` (`npm run test:geniffy`) runs only when `GENIFFY_API_KEY` is set. It creates a unique throwaway space `hisab_live_<timestamp>_<rand>`, adds a labelled order memory, waits for learning, verifies label-filtered listing (and that another customer label sees nothing), checks `sources.text()`, calls `briefing()`, corrects the memory, deletes by labels, and always calls `forgetSpace()` in `finally`. Without a key it prints a SKIP message and exits 0.

The offline suite (`npm test`) never calls Geniffy; it uses the mock client to assert the exact call order (briefing before list), no local fallback, outbox queueing/retry, corrections, label scoping, and reset cleanup.
