# Demo Script — Hisab (Studio1 Buildathon 2026, PS-02)

A 5–7 minute walkthrough. The demo shop is fictional (Maa Annapurna Stores, Kolkata, owner Rohan) and can be reset at any time.

## Before you start

```bash
npm install
cp .env.example .env
# edit .env:
#   SESSION_SECRET=<at least 16 random characters>
#   GENIFFY_API_KEY=<your Geniffy key>   # optional for offline mode
npm run db:seed
npm run dev
```

Open <http://localhost:3000>. If you want a clean slate at any point, click **More → Settings → Reset demo data** (or run `npm run db:reset`), then sign in again or click **Explore the demo shop**.

**Demo credentials:** phone `9876543210` / password `hisab-demo-2026`, or the **Explore the demo shop** button.

### Two ways to present

- **Live memory mode (recommended on stage):** `GENIFFY_API_KEY` set and valid. The demo seed writes Maya's 09 Dec order to the `shop_<id>` Geniffy space, waits for learning, and stores synced events. The Memory page shows `connected` with synced counts.
- **Offline / honest failure mode (no key or network):** everything else works fully; memory shows **Geniffy not connected** and the repeat-order step honestly refuses to draft instead of guessing from SQLite. Use this to demonstrate the no-fallback guarantee, then switch to live if available.

> If `db:seed` runs without a key, seeded memory events stay `pending` in the outbox with no error. Adding the key and clicking **Retry sync** on the Memory page (or restarting the server) flushes them.

## Step-by-step

### 1. Sign in / landing (30s)

- Show the auth page: Hisab branding, Alpana motif, calm paper/forest/terracotta palette, local fonts, no external app CDN.
- Click **Explore the demo shop**. You land on **Overview** for Maa Annapurna Stores.

### 2. Overview (45s)

Point out the seeded state:

- **New messages:** 3 (Maya Das, Fatima Begum, Anil Verma).
- **Deliveries to prepare:** 2 (Priya Sharma out for delivery, Anil Verma ready).
- **Money to collect today:** 4 customers, **₹1,715**.
- **Total outstanding:** **₹2,515** across 5 active khatas.
- Quick customer search in the header, language switch (EN / বাংলা / हिन्दी), dock at the bottom: Overview, Orders, Today, central **New Order**, Customers, Khata, More (Products, Settings, Memory).

### 3. The core demo — Maya's repeat order (2 min)

1. Open **Orders → Repeat order** (dock **More → Repeat order**, or the repeat-order button on the inbox).
2. Confirm the memory banner shows the shop space `shop_<id>`. Use the **Memory ON/OFF demo switch** here if you want to show the OFF state first:
   - *Optional OFF demo:* switch Memory OFF, select Maya's message, press **Process message** → "Memory is OFF — no repeat-order draft created", no draft, link to create manually. Switch it back ON.
3. Select **Maya Das · New · "Same as last time, plus 2 kg atta."** and press **Process message**.
4. In live mode the screen shows:
   - **Geniffy briefing** panel (scoped to `project: customer_<Maya's id>`).
   - **Recalled from Geniffy memory:** previous order from **09 Dec 2026** — Rice 5 kg @₹60 = ₹300, Atta 2 kg @₹50 = ₹100, Mustard oil 1 L @₹180, Masoor dal 2 kg @₹160 = ₹320; total ₹900.
   - **Previous outstanding: ₹450** in a separate warning box — *not* added to the draft.
   - **Draft total ₹1,000:** Rice 5 kg ₹300, **Atta 4 kg** ₹200, Mustard oil 1 L ₹180, Masoor dal 2 kg ₹320.
   - Status is **Draft only — nothing is charged to the khata until you confirm.**
5. (Optional) Show the quantities are editable and removal works; press **Update draft**.
6. Press **Confirm order** (choose a due date if prompted). Result:
   - Order becomes **Confirmed**; ledger charge of ₹1,000 is posted.
   - Maya's khata balance becomes **₹1,450** (₹450 previous + ₹1,000 new).
   - Delivery and collection commitments appear on **Today**.
   - Memory outbox queues the updated order record (with outstanding ₹1,450).

*If memory is unavailable (no key, API failure, or no remembered order):* the screen says **Memory unavailable — no repeat-order draft created**, shows the reason, and offers **Create order manually**. No draft is ever fabricated from SQLite history.

### 4. Khata, payment and reminder (1.5 min)

1. Open **Khata** (or **Customers → Maya Das**). Show the ledger entries: ₹900 charge (09 Dec), ₹450 UPI payment (09 Dec), ₹1,000 charge (today) and balance ₹1,450. Money is stored as integer paise in the API; formatted as ₹ in the UI.
2. Open **Record payment**, select Maya, record e.g. **₹450 by UPI** against her. Show the updated balances (customer ₹1,000, order remaining ₹550 for the new order or allocated as chosen) and memory status/toast. Try an overpayment amount to show it is rejected.
3. Open **Customers → Maya Das → Reminder** (or **Record payment → Reminder** / dock flow). The generated Bengali reminder uses the real remaining balance, e.g.:

   > প্রিয় মায়া দি, আপনার আগের অর্ডারের ₹৪৫০ বাকি আছে। সুবিধামতো পরিশোধ করবেন। ধন্যবাদ — মা অন্নপূর্ণা স্টোরস।

   (Seeded demo reminder shows the exact ₹450 text; a fresh draft after the new order reflects the new balance.) Edit the text or switch language (bn/hi/en), save; optionally mark **Mark as sent (demo)** — no real WhatsApp/SMS is sent.
4. Open **Today**. Show deliveries and collections, mark a commitment done (which advances/corrects memory where applicable).

### 5. Honest memory operations (1 min)

Open **Memory** (More → Memory):

- Space `shop_<id>`, status, counts synced / pending / failed.
- Outbox event list with event type, external id, linked memory id, attempts, and any error/request id.
- **Retry sync** button.

Open **Customers → Maya Das → Memory**:

- Show labelled memories listed from Geniffy (or "not connected" honestly without a key).
- **Correct** a memory → updates Geniffy via `memories.correct()` and the local ref.
- **Forget customer memory** → deletes only Maya's labelled sources via `sources.deleteLabelled()`; other customers in the same shop space are untouched. (No local fallback; repeat-order then reports no remembered order.)

### 6. Catalogue, settings, onboarding (1 min)

- **Products:** 10 seeded starter items with Bengali aliases, units (`kg`, `gram`, `litre`, `ml`, `piece`, `packet`, `dozen`), paise prices, add/edit/deactivate.
- **New order:** create a manual order for any customer from the catalogue; confirm it to post to the khata.
- **Settings:** shop name/owner/city/address/phone, UI language, reminder language, text size normal/large, Memory ON/OFF switch, **Reset demo data** (also forgets and recreates the Geniffy space, then refreshes your session).
- **Onboarding:** sign up with a fresh phone/password (e.g. `9000000001` / `secret123`; the demo phone is reserved) and show the 4-step onboarding, which seeds the starter catalogue. Note that every page and API is scoped to the signed-in shop.

### 7. Reset for the next run

**Settings → Reset demo data** → confirm. The demo shop is rebuilt (Maya's 09 Dec order, ₹450 outstanding, 3 messages, 5 customers, 10 products) and the old Geniffy space is forgotten. Or run `npm run db:reset` when the server is stopped.

## Numbers cheat sheet

| Thing | Value |
| --- | --- |
| Maya previous order | 09 Dec 2026 — ₹900 |
| Maya UPI payment | ₹450 → outstanding ₹450 |
| Maya message | 16 Dec 2026 — "Same as last time, plus 2 kg atta." |
| Draft items | Rice 5 kg ₹300 · Atta 4 kg ₹200 · Mustard oil 1 L ₹180 · Masoor dal 2 kg ₹320 |
| Draft total | ₹1,000 (separate from ₹450 previous) |
| After confirming | Maya balance ₹1,450 |
| Seeded totals | Deliveries 2 · Collections 4 (₹1,715) · Outstanding ₹2,515 · Active khatas 5 · New messages 3 |

## Q&A talking points

- **Why not recall from SQLite?** The requirement is memory-backed recall. SQLite remains the system of record for the khata; Geniffy is the recall layer. If memory is off or down, the product says so and lets the shop owner create the order manually.
- **How are shops and customers isolated?** One Geniffy space per shop (`shop_<id>`); each customer is a labelled project (`project: customer_<id>`, `customer_id`) inside that space. Labels and ids are derived server-side; customer-facing memory endpoints validate ownership.
- **What if Geniffy is down during a write?** The order/payment is saved in SQLite and the memory event waits in `memory_outbox`; the Memory page shows it and Retry/background flush syncs it later. Customer balances never depend on Geniffy availability.
- **What about secrets?** `GENIFFY_API_KEY` stays server-side; sessions use signed HttpOnly SameSite cookies; CSP blocks inline scripts; all HTML rendering escapes user/customer text.
