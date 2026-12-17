/**
 * Full test suite for Hisab. Runs with `npm test` (tsx tests/all.test.ts).
 * Uses an in-memory SQLite database and an in-memory mock of the Geniffy SDK client,
 * injected through setMemoryClientForTests() so no API key or network is needed.
 */
process.env.NODE_ENV = 'test';
process.env.GENIFFY_API_KEY = '';

const { test } = await import('node:test');
const assert = (await import('node:assert/strict')).default;
const { openDb } = await import('../server/db.js');
const memory = await import('../server/services/memoryService.js');
const { createApp } = await import('../server/app.js');
const { parseMessage, normalizeUnit } = await import('../server/services/messageParser.js');
const { todayStr, addDays } = await import('../server/util.js');
const { DEMO_PHONE, DEMO_PASSWORD, DEMO_SHOP_NAME, DEMO_MAYA_MESSAGE } = await import('../server/demoConfig.js');

// ---------- Mock Geniffy client ----------

interface MockSource {
  id: string;
  text: string;
  external_id: string | null;
  labels: Record<string, string>;
  status: string;
}
interface MockMemory {
  id: number;
  text: string;
  kind: string;
  status: string;
  learned_at: string;
  sourceId: string;
}
interface MockSpace {
  sources: Map<string, MockSource>;
  memories: Map<number, MockMemory>;
}

function labelMatches(actual: Record<string, string>, filter: Record<string, string | string[]> = {}): boolean {
  for (const [key, expected] of Object.entries(filter)) {
    const value = actual[key];
    if (Array.isArray(expected)) {
      if (!expected.includes(value)) return false;
    } else if (value !== expected) {
      return false;
    }
  }
  return true;
}

function connectionError(): Error {
  const err = new Error('mock Geniffy connection failure') as Error & { name: string };
  err.name = 'APIConnectionError';
  return err;
}

function createMockGeniffy() {
  let nextMemoryId = 1;
  let nextSourceSeq = 1;
  const spaces = new Map<string, MockSpace>();
  const calls: Array<Record<string, any>> = [];
  const state = {
    failNextAdd: false,
    failNextBriefing: false,
    failNextForgetSpace: false,
    emptyLists: false,
  };

  function spaceData(name: string): MockSpace {
    let s = spaces.get(name);
    if (!s) {
      s = { sources: new Map(), memories: new Map() };
      spaces.set(name, s);
    }
    return s;
  }

  const client = {
    async forgetSpace(name: string) {
      calls.push({ space: name, op: 'forgetSpace' });
      if (state.failNextForgetSpace) {
        state.failNextForgetSpace = false;
        throw connectionError();
      }
      spaces.delete(name);
    },
    space(name: string) {
      const data = spaceData(name);
      return {
        async briefing(opts: { project?: string; cue?: string }) {
          calls.push({ space: name, op: 'briefing', project: opts.project, cue: opts.cue });
          if (state.failNextBriefing) {
            state.failNextBriefing = false;
            throw connectionError();
          }
          const relevant = [...data.memories.values()]
            .filter((m) => data.sources.get(m.sourceId)?.labels.project === opts.project)
            .sort((a, b) => b.id - a.id)
            .map((m) => m.text);
          return `Briefing for ${opts.project}: ${relevant.join('\n')}`;
        },
        memories: {
          async add(input: { text: string; externalId?: string; labels?: Record<string, string> }) {
            calls.push({ space: name, op: 'add', labels: input.labels, externalId: input.externalId, text: input.text });
            if (state.failNextAdd) {
              state.failNextAdd = false;
              throw connectionError();
            }
            const sourceId = `src_${nextSourceSeq++}`;
            const labels = { ...(input.labels ?? {}) };
            data.sources.set(sourceId, { id: sourceId, text: input.text, external_id: input.externalId ?? null, labels, status: 'ready' });
            const memoryId = nextMemoryId++;
            data.memories.set(memoryId, {
              id: memoryId, text: input.text, kind: 'fact', status: 'current', learned_at: new Date().toISOString(), sourceId,
            });
            return { id: sourceId, status: 'ready', external_id: input.externalId ?? null };
          },
          async list(opts: { labels?: Record<string, string | string[]>; limit?: number } = {}) {
            calls.push({ space: name, op: 'list', labels: opts.labels, limit: opts.limit });
            if (state.emptyLists) return { memories: [] };
            const filter = opts.labels ?? {};
            const out = [...data.memories.values()]
              .filter((m) => {
                const src = data.sources.get(m.sourceId);
                return Boolean(src && labelMatches(src.labels, filter));
              })
              .sort((a, b) => b.id - a.id)
              .slice(0, opts.limit ?? 100)
              .map((m) => {
                const src = data.sources.get(m.sourceId)!;
                return {
                  id: m.id, text: m.text, kind: m.kind, status: m.status, learned_at: m.learned_at,
                  source: { id: src.id, title: 'Hisab record', labels: { ...src.labels } },
                };
              });
            return { memories: out };
          },
          async correct(id: number, text: string) {
            calls.push({ space: name, op: 'correct', id, text });
            const m = data.memories.get(id);
            if (!m) return { id, corrected: false };
            m.text = text;
            const src = data.sources.get(m.sourceId);
            if (src) {
              src.text = text;
              return { id, corrected: true, source: { id: src.id, status: 'ready', external_id: src.external_id } };
            }
            return { id, corrected: true };
          },
        },
        sources: {
          async text(ref: string) {
            const src = data.sources.get(ref);
            if (!src) throw new Error('mock source not found');
            return src.text;
          },
          async wait(id: string) {
            const src = data.sources.get(id);
            return { id, status: src?.status ?? 'ready', external_id: src?.external_id ?? null };
          },
          async deleteLabelled(labels: Record<string, string | string[]>) {
            calls.push({ space: name, op: 'deleteLabelled', labels });
            let deleted = 0;
            for (const [sid, src] of [...data.sources.entries()]) {
              if (!labelMatches(src.labels, labels)) continue;
              data.sources.delete(sid);
              deleted++;
              for (const [mid, m] of [...data.memories.entries()]) {
                if (m.sourceId === sid) data.memories.delete(mid);
              }
            }
            return deleted;
          },
        },
      };
    },
  };

  return { client, calls, state, spaces };
}

// ---------- HTTP helpers ----------

function makeClient(base: string) {
  let cookie = '';
  async function request(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = {};
    if (cookie) headers.Cookie = cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'manual',
    });
    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const pair = raw.split(';')[0];
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1);
      if (name === 'hisab_session') cookie = value ? `${name}=${value}` : '';
    }
    const text = await res.text();
    let data: any = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    return { status: res.status, data, headers: res.headers, text };
  }
  return {
    get: (path: string) => request('GET', path),
    post: (path: string, body?: unknown) => request('POST', path, body),
    patch: (path: string, body?: unknown) => request('PATCH', path, body),
    del: (path: string) => request('DELETE', path),
    raw: request,
    get cookie() { return cookie; },
  };
}

async function makeServer() {
  const app = createApp();
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', () => resolve());
    server.once('error', (err) => reject(err));
  });
  const address = server.address();
  const base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  const close = async () => {
    (server as any).closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return { base, close };
}

type Mock = ReturnType<typeof createMockGeniffy>;

async function withEnv(fn: (ctx: { base: string; anon: ReturnType<typeof makeClient>; mock: Mock | null }) => Promise<void>, opts: { mock?: Mock | null } = {}) {
  openDb(':memory:');
  const mock = opts.mock === null ? null : (opts.mock ?? createMockGeniffy());
  memory.setMemoryClientForTests(mock ? (mock.client as any) : null);
  const srv = await makeServer();
  try {
    await fn({ base: srv.base, anon: makeClient(srv.base), mock });
  } finally {
    await srv.close();
    memory.setMemoryClientForTests(null);
  }
}

async function loginDemo(base: string) {
  const c = makeClient(base);
  const res = await c.post('/api/auth/demo');
  assert.equal(res.status, 200, `demo login failed: ${JSON.stringify(res.data)}`);
  return { c, shop: res.data.shop, user: res.data.user };
}

async function findCustomer(c: ReturnType<typeof makeClient>, name: string) {
  const res = await c.get('/api/customers');
  assert.equal(res.status, 200);
  const found = res.data.customers.find((x: any) => x.name === name);
  assert.ok(found, `customer ${name} not found`);
  return found;
}

async function findProduct(c: ReturnType<typeof makeClient>, name: string) {
  const res = await c.get('/api/products?include_inactive=1');
  assert.equal(res.status, 200);
  const found = res.data.products.find((x: any) => x.name === name);
  assert.ok(found, `product ${name} not found`);
  return found;
}

// ---------- Tests: parser ----------

test('parser: exact demo repeat message extracts "add 2 kg atta" only', () => {
  const parsed = parseMessage(DEMO_MAYA_MESSAGE);
  assert.equal(parsed.isRepeat, true);
  assert.deepEqual(parsed.changes, [{ op: 'add', qty: 2, unit: 'kg', hint: 'atta' }]);
  assert.equal(parsed.directItems.length, 0);
});

test('parser: non-repeat message extracts direct items; remove/units handled', () => {
  const direct = parseMessage('Please send 2 kg atta and 1 kg sugar tomorrow.');
  assert.equal(direct.isRepeat, false);
  assert.deepEqual(direct.directItems.map((d) => ({ qty: d.qty, unit: d.unit, hint: d.hint })), [
    { qty: 2, unit: 'kg', hint: 'atta' },
    { qty: 1, unit: 'kg', hint: 'sugar' },
  ]);
  const remove = parseMessage('Same as last time, remove 1 kg rice');
  assert.equal(remove.isRepeat, true);
  assert.equal(remove.changes[0].op, 'remove');
  assert.equal(remove.changes[0].qty, 1);
  assert.equal(remove.changes[0].hint, 'rice');
  assert.equal(normalizeUnit('কেজি'), 'kg');
  assert.equal(normalizeUnit('litres'), 'litre');
  assert.equal(normalizeUnit('mystery'), null);
});

// ---------- Tests: exact demo scenario + Geniffy recall ----------

test('demo seed + exact repeat-order flow: briefing before list, draft totals, separate previous balance, confirm', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c, shop } = await loginDemo(base);
    assert.equal(shop.name, DEMO_SHOP_NAME);
    assert.equal(shop.is_demo, true);
    const shopId = shop.id as number;

    const maya = await findCustomer(c, 'Maya Das');
    assert.equal(maya.balance_paise, 45000);
    assert.equal(maya.language, 'bn');

    // Previous order 09 Dec 2026: exact items, total ₹900, UPI ₹450 paid, ₹450 outstanding.
    const ordersRes = await c.get(`/api/orders?customer_id=${maya.id}`);
    assert.equal(ordersRes.status, 200);
    assert.equal(ordersRes.data.orders.length, 1);
    const prev = ordersRes.data.orders[0];
    assert.equal(prev.order_date, '2026-12-09');
    assert.equal(prev.status, 'delivered');
    assert.equal(prev.total_paise, 90000);
    assert.equal(prev.paid_paise, 45000);
    assert.equal(prev.remaining_paise, 45000);
    assert.deepEqual(
      prev.items.map((i: any) => [i.name, i.qty, i.unit, i.price_paise, i.total_paise]),
      [
        ['Rice', 5, 'kg', 6000, 30000],
        ['Atta', 2, 'kg', 5000, 10000],
        ['Mustard oil', 1, 'litre', 18000, 18000],
        ['Masoor dal', 2, 'kg', 16000, 32000],
      ],
    );

    // Memory status: configured (mock), connected, one space per shop, synced events, labels enforced.
    const memStatus = await c.get('/api/memory/status');
    assert.equal(memStatus.status, 200);
    assert.equal(memStatus.data.space, `shop_${shopId}`);
    assert.equal(memStatus.data.configured, true);
    assert.equal(memStatus.data.status, 'connected');
    assert.equal(memStatus.data.memory_enabled, true);
    assert.ok(memStatus.data.counts.synced >= 5);
    assert.equal(memStatus.data.counts.pending, 0);
    assert.equal(memStatus.data.counts.failed, 0);

    const seedAdds = mock!.calls.filter((x) => x.op === 'add');
    assert.ok(seedAdds.length >= 5, 'demo seed should write order, payment and promise memories');
    for (const call of seedAdds) {
      assert.equal(call.space, `shop_${shopId}`);
      assert.match(call.labels.project, /^customer_\d+$/);
      assert.equal(call.labels.customer_id, call.labels.project.replace('customer_', ''));
      assert.ok(['order', 'payment', 'promise'].includes(call.labels.record_type));
    }
    assert.ok(mock!.calls.some((x) => x.op === 'correct'), 'seed payment should correct the order memory');
    // Only the demo shop space exists and Maya's memories were labelled with her id.
    assert.deepEqual([...mock!.spaces.keys()], [`shop_${shopId}`]);
    const memList = await c.get(`/api/customers/${maya.id}/memories`);
    assert.equal(memList.status, 200);
    assert.equal(memList.data.connected, true);
    assert.ok(memList.data.memories.length >= 3);
    for (const m of memList.data.memories) {
      assert.equal(m.source.labels.project, `customer_${maya.id}`);
      assert.equal(m.source.labels.customer_id, String(maya.id));
    }

    // Find Maya's seeded message.
    const messagesRes = await c.get('/api/messages');
    assert.equal(messagesRes.status, 200);
    assert.equal(messagesRes.data.messages.length, 3);
    const mayaMessage = messagesRes.data.messages.find((m: any) => m.body === DEMO_MAYA_MESSAGE);
    assert.ok(mayaMessage);
    assert.equal(mayaMessage.customer_id, maya.id);
    assert.equal(mayaMessage.received_at.slice(0, 10), '2026-12-16');

    // Reset call log, then process: briefing() MUST be called before memories.list().
    mock!.calls.length = 0;
    const proc = await c.post('/api/messages/process', { message_id: mayaMessage.id });
    assert.equal(proc.status, 200, JSON.stringify(proc.data));
    assert.equal(proc.data.outcome, 'draft_ready');
    assert.equal(proc.data.memory_enabled, true);
    assert.equal(proc.data.memory.state, 'connected');
    assert.ok(typeof proc.data.memory.briefing === 'string' && proc.data.memory.briefing.length > 0);
    assert.equal(proc.data.memory.previous_order.order_date, '2026-12-09');
    assert.equal(proc.data.memory.previous_order.total_paise, 90000);

    const ops = mock!.calls.map((x) => x.op);
    const briefingIdx = ops.indexOf('briefing');
    const listIdx = ops.indexOf('list');
    assert.ok(briefingIdx >= 0, 'briefing must be called');
    assert.ok(listIdx > briefingIdx, `briefing must happen before listing memories, got ${JSON.stringify(ops)}`);
    const briefingCall = mock!.calls[briefingIdx];
    assert.equal(briefingCall.space, `shop_${shopId}`);
    assert.equal(briefingCall.project, `customer_${maya.id}`);
    assert.equal(briefingCall.cue, DEMO_MAYA_MESSAGE);
    for (const call of mock!.calls) assert.equal(call.space, `shop_${shopId}`);
    const listCall = mock!.calls[listIdx];
    assert.equal(listCall.labels.project, `customer_${maya.id}`);
    assert.equal(listCall.labels.customer_id, String(maya.id));

    // Draft only: exact items and total ₹1,000; previous ₹450 flagged separately; khata unchanged.
    assert.equal(proc.data.draft.status, 'draft');
    assert.equal(proc.data.draft.payment_status, 'unpaid');
    assert.equal(proc.data.draft_total_paise, 100000);
    assert.equal(proc.data.draft.total_paise, 100000);
    assert.equal(proc.data.previous_balance_paise, 45000);
    assert.deepEqual(
      proc.data.draft.items.map((i: any) => [i.name, i.qty, i.unit, i.price_paise, i.total_paise]),
      [
        ['Rice', 5, 'kg', 6000, 30000],
        ['Atta', 4, 'kg', 5000, 20000],
        ['Mustard oil', 1, 'litre', 18000, 18000],
        ['Masoor dal', 2, 'kg', 16000, 32000],
      ],
    );
    assert.equal(proc.data.parsed.isRepeat, true);
    assert.equal(proc.data.parsed.changes.length, 1);
    assert.equal(proc.data.message.status, 'processed');
    assert.equal(proc.data.message.order_id, proc.data.draft.id);

    const mayaAfterDraft = await c.get(`/api/customers/${maya.id}`);
    assert.equal(mayaAfterDraft.data.balance_paise, 45000, 'draft must not be charged to khata');
    assert.equal(mayaAfterDraft.data.open_orders.length, 1);

    // Re-processing a processed message is rejected but does not create a second draft.
    const again = await c.post('/api/messages/process', { message_id: mayaMessage.id });
    assert.equal(again.status, 409);
    assert.equal(again.data.code, 'message_already_processed');
    const ordersAfterAgain = await c.get(`/api/orders?customer_id=${maya.id}`);
    assert.equal(ordersAfterAgain.data.orders.length, 2);

    // Save edited draft via draft alias endpoint (Atta 4 -> 3 kg) then confirm.
    const draftId = proc.data.draft.id as number;
    const patchDraft = await c.patch(`/api/orders/drafts/${draftId}`, {
      items: proc.data.draft.items.map((i: any) => ({ product_id: i.product_id, qty: i.name === 'Atta' ? 3 : i.qty })),
      notes: 'Edited before confirming',
    });
    assert.equal(patchDraft.status, 200);
    assert.equal(patchDraft.data.total_paise, 95000);

    const alreadyConfirmed = await c.post(`/api/orders/${draftId}/confirm`, { due_date: todayStr() });
    assert.equal(alreadyConfirmed.status, 200, JSON.stringify(alreadyConfirmed.data));
    assert.equal(alreadyConfirmed.data.status, 'confirmed');
    assert.equal(alreadyConfirmed.data.total_paise, 95000);
    assert.ok(alreadyConfirmed.data.commitment_id > 0);

    const mayaAfterConfirm = await c.get(`/api/customers/${maya.id}`);
    assert.equal(mayaAfterConfirm.data.balance_paise, 45000 + 95000);
    assert.equal(mayaAfterConfirm.data.open_orders.length, 2);
    assert.ok(mayaAfterConfirm.data.open_orders.some((o: any) => o.remaining_paise === 45000));

    const ledger = await c.get(`/api/customers/${maya.id}/ledger`);
    assert.equal(ledger.status, 200);
    assert.deepEqual(ledger.data.entries.map((e: any) => e.amount_paise), [90000, -45000, 95000]);
    assert.deepEqual(ledger.data.entries.map((e: any) => e.running_paise), [90000, 45000, 140000]);
    assert.equal(ledger.data.balance_paise, 140000);

    // Confirming wrote a new order memory with server-derived labels.
    const confirmAdds = mock!.calls.filter((x) => x.op === 'add' && x.labels?.record_type === 'order');
    assert.ok(confirmAdds.length >= 1);
    assert.equal(confirmAdds[confirmAdds.length - 1].labels.project, `customer_${maya.id}`);
    assert.equal(confirmAdds[confirmAdds.length - 1].labels.customer_id, String(maya.id));
    assert.match(confirmAdds[confirmAdds.length - 1].text, /HISAB_RECORD/);

    const status = await c.get('/api/memory/status');
    assert.equal(status.data.counts.pending, 0);
    assert.equal(status.data.counts.failed, 0);
  });
});

// ---------- Tests: memory unavailable, memory OFF, no SQLite fallback ----------

test('repeat order never falls back to SQLite order history and reports memory unavailable honestly', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');
    const startOrders = (await c.get(`/api/orders?customer_id=${maya.id}`)).data.orders.length;

    // 1. Memory list is empty in Geniffy even though SQLite has the previous order -> no draft, no fallback.
    mock!.calls.length = 0;
    mock!.state.emptyLists = true;
    const res = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Same as last time, plus 1 kg atta.' });
    assert.equal(res.status, 200);
    assert.equal(res.data.outcome, 'memory_unavailable');
    assert.equal(res.data.reason, 'no_previous_order');
    assert.equal(res.data.draft, undefined);
    assert.equal(res.data.memory.state, 'connected');
    assert.ok(mock!.calls.some((x) => x.op === 'briefing'));
    assert.equal((await c.get(`/api/orders?customer_id=${maya.id}`)).data.orders.length, startOrders, 'no draft may be created from local history');
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000);
    mock!.state.emptyLists = false;

    // 2. Memory OFF: no briefing, explicit disabled state, no draft, no memory_outbox growth.
    const off = await c.patch('/api/settings', { memory_enabled: false });
    assert.equal(off.status, 200);
    assert.equal(off.data.shop.memory_enabled, false);
    assert.equal(off.data.memory.memory_enabled, false);
    mock!.calls.length = 0;
    const disabled = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Same as last time, plus 1 kg atta.' });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.data.outcome, 'memory_unavailable');
    assert.equal(disabled.data.reason, 'memory_disabled');
    assert.equal(disabled.data.memory.state, 'disabled');
    assert.equal(disabled.data.draft, undefined);
    assert.equal(mock!.calls.length, 0, 'briefing must not be called when memory is OFF');
    assert.equal((await c.get(`/api/orders?customer_id=${maya.id}`)).data.orders.length, startOrders);

    // While memory is OFF, confirming an order and recording a payment skip memory entirely.
    const rice = await findProduct(c, 'Rice');
    const draft = await c.post('/api/orders', { customer_id: maya.id, items: [{ product_id: rice.id, qty: 1 }] });
    assert.equal(draft.status, 201);
    const confirmed = await c.post(`/api/orders/${draft.data.id}/confirm`, {});
    assert.equal(confirmed.status, 200);
    const paid = await c.post('/api/payments', { customer_id: maya.id, order_id: draft.data.id, amount_paise: 6000, method: 'cash' });
    assert.equal(paid.status, 201);
    assert.equal(paid.data.memory.status, 'skipped');
    const memWhileOff = await c.get('/api/memory/status');
    const offEvents = memWhileOff.data.events.filter((e: any) => e.customer_id === maya.id && e.status !== 'synced');
    assert.equal(offEvents.length, 0);
    assert.equal(mock!.calls.filter((x) => x.op === 'add').length, 0);

    // 3. Briefing failure: honest unavailable state with no draft; list is never called.
    await c.patch('/api/settings', { memory_enabled: true });
    mock!.calls.length = 0;
    mock!.state.failNextBriefing = true;
    const briefFail = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Same as last time, plus 1 kg atta.' });
    assert.equal(briefFail.status, 200);
    assert.equal(briefFail.data.outcome, 'memory_unavailable');
    assert.equal(briefFail.data.reason, 'briefing_failed');
    assert.equal(briefFail.data.memory.state, 'unavailable');
    assert.equal(briefFail.data.memory.error, 'Could not reach Geniffy. Will retry later.');
    assert.equal(briefFail.data.draft, undefined);
    assert.deepEqual(mock!.calls.map((x) => x.op), ['briefing']);
  });
});

test('memory not configured: honest status, queued outbox, retry syncs after client becomes available', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c, shop } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');

    // The demo seeded with mock, so all initial events are synced. Now remove the client (no API key).
    memory.setMemoryClientForTests(null);

    const repeat = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Same as last time, plus 1 kg atta.' });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.data.outcome, 'memory_unavailable');
    assert.equal(repeat.data.reason, 'not_configured');
    assert.equal(repeat.data.memory.state, 'unavailable');
    assert.equal(repeat.data.draft, undefined);

    const status = await c.get('/api/memory/status');
    assert.equal(status.status, 200);
    assert.equal(status.data.configured, false);
    assert.equal(status.data.connected, false);
    assert.equal(status.data.status, 'not_configured');
    assert.equal(status.data.space, `shop_${shop.id}`);

    const rice = await findProduct(c, 'Rice');
    const draft = await c.post('/api/orders', { customer_id: maya.id, items: [{ product_id: rice.id, qty: 1 }] });
    const confirmed = await c.post(`/api/orders/${draft.data.id}/confirm`, {});
    assert.equal(confirmed.status, 200, 'order must still confirm locally');
    const paid = await c.post('/api/payments', { customer_id: maya.id, order_id: draft.data.id, amount_paise: 2000, method: 'upi' });
    assert.equal(paid.status, 201);
    assert.equal(paid.data.customer_balance_paise, 45000 + 6000 - 2000);
    assert.equal(paid.data.memory.status, 'unavailable');
    assert.match(paid.data.memory.detail, /queued/i);

    const after = await c.get('/api/memory/status');
    assert.ok(after.data.counts.pending >= 2, `expected queued events, got ${JSON.stringify(after.data.counts)}`);
    const queued = after.data.events.filter((e: any) => e.status === 'pending');
    assert.ok(queued.length >= 2);
    assert.ok(queued.every((e: any) => !e.last_error), 'pending events should wait cleanly without an error while no key is configured');

    // Retry while still unconfigured stays pending and does not crash.
    const syncedBefore = after.data.counts.synced;
    const retryNoKey = await c.post('/api/memory/retry');
    assert.equal(retryNoKey.status, 200);
    assert.ok(retryNoKey.data.counts.pending >= 2);
    assert.equal(retryNoKey.data.counts.synced, syncedBefore);

    // Re-inject the mock client: retry now flushes the queued order, payment and order correction.
    memory.setMemoryClientForTests(mock!.client as any);
    mock!.calls.length = 0;
    const retry = await c.post('/api/memory/retry');
    assert.equal(retry.status, 200);
    assert.equal(retry.data.memory.counts.pending, 0, `expected all queued events to sync, got ${JSON.stringify(retry.data.counts)}`);
    assert.equal(retry.data.memory.counts.failed, 0);
    assert.ok(retry.data.counts.synced >= 3);
    assert.ok(mock!.calls.some((x) => x.op === 'add' && x.labels?.record_type === 'payment'));
    assert.ok(mock!.calls.some((x) => x.op === 'correct'));
    for (const call of mock!.calls) assert.equal(call.space, `shop_${shop.id}`);
  });
});

// ---------- Tests: outbox failure + retry ----------

test('Geniffy write failure marks outbox failed (order still saved); retry recovers and marks synced', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c, shop } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');
    const rice = await findProduct(c, 'Rice');

    const draft = await c.post('/api/orders', { customer_id: maya.id, items: [{ product_id: rice.id, qty: 2 }] });
    assert.equal(draft.status, 201);
    mock!.state.failNextAdd = true;
    const confirmed = await c.post(`/api/orders/${draft.data.id}/confirm`, {});
    assert.equal(confirmed.status, 200, 'order must confirm even if Geniffy write fails');
    assert.equal(confirmed.data.status, 'confirmed');
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000 + 12000);

    const degraded = await c.get('/api/memory/status');
    assert.equal(degraded.data.status, 'degraded');
    assert.ok(degraded.data.counts.failed >= 1);
    const failedEvent = degraded.data.events.find((e: any) => e.status === 'failed' && e.event_type === 'order' && e.memory_id === null);
    assert.ok(failedEvent);
    assert.equal(failedEvent.customer_id, maya.id);
    assert.equal(failedEvent.customer_name, 'Maya Das');
    assert.equal(failedEvent.attempts, 1);
    assert.equal(failedEvent.last_error, 'Could not reach Geniffy. Will retry later.');

    const retry = await c.post('/api/memory/retry');
    assert.equal(retry.status, 200);
    assert.equal(retry.data.memory.counts.failed, 0);
    assert.equal(retry.data.memory.counts.pending, 0);
    assert.equal(retry.data.memory.status, 'connected');
    const recovered = retry.data.memory.events.find((e: any) => e.id === failedEvent.id);
    assert.equal(recovered.status, 'synced');
    assert.ok(recovered.memory_id > 0, 'synced order memory should be linked');
    assert.equal(recovered.attempts, 2);
    assert.equal(recovered.last_error, null);

    // Turning memory OFF then ON also flushes pending/failed events in the background.
    mock!.state.failNextAdd = true;
    const draft2 = await c.post('/api/orders', { customer_id: maya.id, items: [{ product_id: rice.id, qty: 1 }] });
    await c.post(`/api/orders/${draft2.data.id}/confirm`, {});
    assert.ok((await c.get('/api/memory/status')).data.counts.failed >= 1);
    await c.patch('/api/settings', { memory_enabled: false });
    const on = await c.patch('/api/settings', { memory_enabled: true });
    assert.equal(on.data.shop.memory_enabled, true);
    let settled = false;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 25));
      const st = await c.get('/api/memory/status');
      if (st.data.counts.failed === 0 && st.data.counts.pending === 0) { settled = true; break; }
    }
    assert.ok(settled, 'enabling memory should flush queued outbox events');
  });
});

// ---------- Tests: corrections and forget customer memory ----------

test('customer memory correction and forget stay scoped to that customer inside the shop space', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c, shop } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');
    const priya = await findCustomer(c, 'Priya Sharma');

    const mayaMem = await c.get(`/api/customers/${maya.id}/memories`);
    const priyaMem = await c.get(`/api/customers/${priya.id}/memories`);
    assert.ok(mayaMem.data.memories.length >= 2);
    assert.ok(priyaMem.data.memories.length >= 1);
    const target = mayaMem.data.memories[0];
    const foreignId = priyaMem.data.memories[0].id;

    // Correcting another customer's memory id is rejected (ownership check via labels).
    const cross = await c.post(`/api/customers/${maya.id}/correct`, { memory_id: foreignId, text: 'Hijacked memory' });
    assert.equal(cross.status, 404);
    assert.equal(cross.data.code, 'not_found');

    const corrected = await c.post(`/api/customers/${maya.id}/correct`, {
      memory_id: target.id, text: 'Maya Das prefers morning delivery before 10 AM.',
    });
    assert.equal(corrected.status, 200, JSON.stringify(corrected.data));
    assert.equal(corrected.data.corrected, true);
    const afterCorrect = await c.get(`/api/customers/${maya.id}/memories`);
    assert.ok(afterCorrect.data.memories.some((m: any) => m.text === 'Maya Das prefers morning delivery before 10 AM.'));
    assert.ok(afterCorrect.data.memories.every((m: any) => m.source.labels.project === `customer_${maya.id}`));

    // Alias route also works.
    const second = afterCorrect.data.memories.find((m: any) => m.text !== 'Maya Das prefers morning delivery before 10 AM.');
    const corrected2 = await c.post(`/api/customers/${maya.id}/memories/correct`, { memory_id: second.id, text: 'Maya Das note (corrected via alias).' });
    assert.equal(corrected2.status, 200);
    const emptyText = await c.post(`/api/customers/${maya.id}/correct`, { memory_id: second.id, text: '   ' });
    assert.equal(emptyText.status, 400);

    // Forget removes only Maya's labelled sources, never forgetSpace and never Priya's memories.
    mock!.calls.length = 0;
    const forgotten = await c.del(`/api/customers/${maya.id}/memories`);
    assert.equal(forgotten.status, 200, JSON.stringify(forgotten.data));
    assert.ok(forgotten.data.deleted >= 3);
    const deleteCall = mock!.calls.find((x) => x.op === 'deleteLabelled');
    assert.ok(deleteCall);
    assert.equal(deleteCall.space, `shop_${shop.id}`);
    assert.deepEqual(deleteCall.labels, { project: `customer_${maya.id}`, customer_id: String(maya.id) });
    assert.equal(mock!.calls.filter((x) => x.op === 'forgetSpace').length, 0);

    const mayaAfter = await c.get(`/api/customers/${maya.id}/memories`);
    assert.equal(mayaAfter.data.connected, true);
    assert.equal(mayaAfter.data.memories.length, 0);
    const priyaAfter = await c.get(`/api/customers/${priya.id}/memories`);
    assert.ok(priyaAfter.data.memories.length >= 1, 'Priya memories must be untouched');

    // With Maya's memory forgotten, a repeat-order message reports no previous order (no SQLite fallback).
    const repeat = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Same as last time, plus 1 kg atta.' });
    assert.equal(repeat.status, 200);
    assert.equal(repeat.data.outcome, 'memory_unavailable');
    assert.equal(repeat.data.reason, 'no_previous_order');

    // Unconfigured memory returns connected:false instead of pretending.
    memory.setMemoryClientForTests(null);
    const unconfigured = await c.get(`/api/customers/${maya.id}/memories`);
    assert.equal(unconfigured.status, 200);
    assert.deepEqual(unconfigured.data, { connected: false, memories: [] });
    const correctUnconfigured = await c.post(`/api/customers/${maya.id}/correct`, { memory_id: 1, text: 'x' });
    assert.equal(correctUnconfigured.status, 503);
    assert.equal(correctUnconfigured.data.code, 'memory_unavailable');
  });
});

// ---------- Tests: reminders ----------

test('payment reminders: exact Bengali demo text, editable status, language override, no_outstanding', async () => {
  await withEnv(async ({ base }) => {
    const { c } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');
    const prevOrder = (await c.get(`/api/orders?customer_id=${maya.id}`)).data.orders[0];

    const draft = await c.post('/api/reminders/draft', { customer_id: maya.id });
    assert.equal(draft.status, 201, JSON.stringify(draft.data));
    assert.equal(draft.data.language, 'bn');
    assert.equal(draft.data.status, 'draft');
    assert.equal(draft.data.customer_id, maya.id);
    assert.equal(draft.data.order_id, prevOrder.id);
    assert.equal(
      draft.data.body,
      'প্রিয় মায়া দি, আপনার আগের অর্ডারের ₹৪৫০ বাকি আছে। সুবিধামতো পরিশোধ করবেন। ধন্যবাদ — মা অন্নপূর্ণা স্টোরস।',
    );

    // Same amount when addressed to the specific order.
    const orderDraft = await c.post('/api/reminders/draft', { customer_id: maya.id, order_id: prevOrder.id });
    assert.equal(orderDraft.status, 201);
    assert.equal(orderDraft.data.order_id, prevOrder.id);
    assert.match(orderDraft.data.body, /₹৪৫০/);

    const english = await c.post('/api/reminders/draft', { customer_id: maya.id, language: 'en' });
    assert.equal(english.status, 201);
    assert.equal(english.data.language, 'en');
    assert.match(english.data.body, /Dear Maya Das, ₹450 is pending/);
    assert.match(english.data.body, /Maa Annapurna Stores/);

    const hindi = await c.post('/api/reminders/draft', { customer_id: maya.id, language: 'hi' });
    assert.equal(hindi.status, 201);
    assert.match(hindi.data.body, /₹450 बाकी है/);

    // Edit and mark sent (demo only).
    const patched = await c.patch(`/api/reminders/${draft.data.id}`, { body: 'Custom reminder text', status: 'sent_demo' });
    assert.equal(patched.status, 200);
    assert.equal(patched.data.body, 'Custom reminder text');
    assert.equal(patched.data.status, 'sent_demo');
    const emptyPatch = await c.patch(`/api/reminders/${draft.data.id}`, {});
    assert.equal(emptyPatch.status, 400);
    const emptyBody = await c.patch(`/api/reminders/${draft.data.id}`, { body: '   ' });
    assert.equal(emptyBody.status, 400);

    const list = await c.get(`/api/reminders?customer_id=${maya.id}`);
    assert.equal(list.status, 200);
    assert.equal(list.data.reminders.length, 4);
    assert.equal((await c.get(`/api/reminders/${draft.data.id}`)).data.body, 'Custom reminder text');

    // Settle Maya's balance: no reminder can be drafted; error code is explicit.
    const pay = await c.post('/api/payments', { customer_id: maya.id, order_id: prevOrder.id, amount_paise: 45000, method: 'upi' });
    assert.equal(pay.status, 201);
    assert.equal(pay.data.customer_balance_paise, 0);
    const none = await c.post('/api/reminders/draft', { customer_id: maya.id });
    assert.equal(none.status, 400);
    assert.equal(none.data.code, 'no_outstanding');
    const badLanguage = await c.post('/api/reminders/draft', { customer_id: maya.id, language: 'fr' });
    assert.equal(badLanguage.status, 400);
  });
});

// ---------- Tests: payments, overpayment, ledger adustments, statuses ----------

test('payments: partial, overpayment rejection, full settlement, no_outstanding, payment memory + order correction', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');
    const prevOrder = (await c.get(`/api/orders?customer_id=${maya.id}`)).data.orders[0];

    const overpay = await c.post('/api/payments', { customer_id: maya.id, order_id: prevOrder.id, amount_paise: 50000, method: 'cash' });
    assert.equal(overpay.status, 400);
    assert.equal(overpay.data.code, 'overpayment');
    assert.match(overpay.data.error, /exceeds the outstanding of order/);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000);

    const invalidMethod = await c.post('/api/payments', { customer_id: maya.id, amount_paise: 1000, method: 'card' });
    assert.equal(invalidMethod.status, 400);
    const zero = await c.post('/api/payments', { customer_id: maya.id, amount_paise: 0, method: 'cash' });
    assert.equal(zero.status, 400);

    mock!.calls.length = 0;
    const partial = await c.post('/api/payments', {
      customer_id: maya.id, order_id: prevOrder.id, amount_paise: 20000, method: 'cash', paid_at: todayStr(), note: 'Part payment',
    });
    assert.equal(partial.status, 201, JSON.stringify(partial.data));
    assert.equal(partial.data.payment.amount_paise, 20000);
    assert.equal(partial.data.payment.method, 'cash');
    assert.equal(partial.data.payment.note, 'Part payment');
    assert.equal(partial.data.order_id, prevOrder.id);
    assert.equal(partial.data.order_no, prevOrder.order_no);
    assert.equal(partial.data.customer_balance_paise, 25000);
    assert.equal(partial.data.order_remaining_paise, 25000);
    assert.equal(partial.data.memory.status, 'synced');

    const payAdd = mock!.calls.find((x) => x.op === 'add' && x.labels?.record_type === 'payment');
    assert.ok(payAdd, 'payment must be saved as dated Geniffy memory');
    assert.equal(payAdd.labels.project, `customer_${maya.id}`);
    assert.equal(payAdd.labels.customer_id, String(maya.id));
    assert.match(payAdd.text, /Maya Das paid ₹200 by cash towards order/);
    assert.match(payAdd.text, /Total khata outstanding: ₹250/);
    assert.ok(mock!.calls.some((x) => x.op === 'correct'), 'related order memory must be corrected');
    const correctedCall = mock!.calls.find((x) => x.op === 'correct');
    assert.match(correctedCall.text, /Paid ₹650 by cash\. Remaining amount: ₹250\./);

    const detail = await c.get(`/api/customers/${maya.id}`);
    assert.equal(detail.data.balance_paise, 25000);
    assert.equal(detail.data.orders.find((o: any) => o.id === prevOrder.id).remaining_paise, 25000);
    assert.equal(detail.data.open_orders[0].remaining_paise, 25000);

    const orderOver = await c.post('/api/payments', { customer_id: maya.id, order_id: prevOrder.id, amount_paise: 25001, method: 'upi' });
    assert.equal(orderOver.status, 400);
    assert.equal(orderOver.data.code, 'overpayment');

    const settle = await c.post('/api/payments', { customer_id: maya.id, order_id: prevOrder.id, amount_paise: 25000, method: 'upi' });
    assert.equal(settle.status, 201);
    assert.equal(settle.data.customer_balance_paise, 0);
    assert.equal(settle.data.order_remaining_paise, 0);
    const settledOrder = (await c.get(`/api/orders/${prevOrder.id}`)).data;
    assert.equal(settledOrder.payment_status, 'paid');
    assert.equal(settledOrder.remaining_paise, 0);

    const none = await c.post('/api/payments', { customer_id: maya.id, amount_paise: 100, method: 'cash' });
    assert.equal(none.status, 400);
    assert.equal(none.data.code, 'no_outstanding');

    const payments = await c.get(`/api/payments?customer_id=${maya.id}`);
    assert.equal(payments.data.payments.length, 3);
    assert.ok(payments.data.payments.some((p: any) => p.order_no === prevOrder.order_no && p.amount_paise === 45000));
    const ledger = await c.get(`/api/customers/${maya.id}/ledger`);
    assert.deepEqual(ledger.data.entries.map((e: any) => e.amount_paise), [90000, -45000, -20000, -25000]);
    assert.equal(ledger.data.entries[ledger.data.entries.length - 1].running_paise, 0);
  });
});

test('orders: draft edits, confirm charges khata, confirmed edits adjust ledger, cancel reverses charge, statuses', async () => {
  await withEnv(async ({ base }) => {
    const { c } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');
    const rice = await findProduct(c, 'Rice');
    const atta = await findProduct(c, 'Atta');
    const today = todayStr();

    const draft = await c.post('/api/orders', { customer_id: maya.id, items: [{ product_id: rice.id, qty: 2 }] });
    assert.equal(draft.status, 201);
    assert.equal(draft.data.status, 'draft');
    assert.equal(draft.data.total_paise, 12000);
    assert.equal(draft.data.order_no, `ORD-${1000 + draft.data.id}`);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000);

    const editDraft = await c.patch(`/api/orders/${draft.data.id}`, { items: [{ product_id: rice.id, qty: 3 }] });
    assert.equal(editDraft.status, 200);
    assert.equal(editDraft.data.total_paise, 18000);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000);

    const draftPay = await c.post('/api/payments', { customer_id: maya.id, order_id: draft.data.id, amount_paise: 1000, method: 'cash' });
    assert.equal(draftPay.status, 400);
    assert.equal(draftPay.data.code, 'invalid_order');

    const confirm = await c.post(`/api/orders/${draft.data.id}/confirm`, { due_date: today });
    assert.equal(confirm.status, 200);
    assert.equal(confirm.data.status, 'confirmed');
    assert.ok(confirm.data.commitment_id > 0);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000 + 18000);

    // Editing a confirmed order posts a ledger adjustment for the difference.
    const editConfirmed = await c.patch(`/api/orders/${draft.data.id}`, { items: [{ product_id: rice.id, qty: 2 }] });
    assert.equal(editConfirmed.status, 200);
    assert.equal(editConfirmed.data.total_paise, 12000);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000 + 12000);
    const ledger1 = await c.get(`/api/customers/${maya.id}/ledger`);
    const adj = ledger1.data.entries.find((e: any) => e.type === 'adjustment');
    assert.ok(adj);
    assert.equal(adj.amount_paise, -6000);
    assert.match(adj.description, /edited/);

    // Invalid transitions rejected; valid progression works.
    const skip = await c.patch(`/api/orders/${draft.data.id}/status`, { status: 'draft' });
    assert.equal(skip.status, 409);
    assert.equal(skip.data.code, 'invalid_transition');
    assert.equal((await c.patch(`/api/orders/${draft.data.id}/status`, { status: 'out_for_delivery' })).status, 200);
    assert.equal((await c.post(`/api/orders/${draft.data.id}/status`, { status: 'delivered' })).status, 200);
    const afterDelivered = await c.patch(`/api/orders/${draft.data.id}/status`, { status: 'cancelled' });
    assert.equal(afterDelivered.status, 409);
    const editedAfterDelivered = await c.patch(`/api/orders/${draft.data.id}`, { items: [{ product_id: rice.id, qty: 1 }] });
    assert.equal(editedAfterDelivered.status, 200);
    assert.equal(editedAfterDelivered.data.total_paise, 6000);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000 + 6000);

    // Cancel a confirmed order: charge + adjustment net to zero and promises are cancelled.
    const second = await c.post('/api/orders', { customer_id: maya.id, items: [{ product_id: atta.id, qty: 2 }] });
    assert.equal(second.status, 201);
    const confirm2 = await c.post(`/api/orders/${second.data.id}/confirm`, { due_date: today });
    assert.equal(confirm2.status, 200);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000 + 6000 + 10000);
    const cancelled = await c.patch(`/api/orders/${second.data.id}/status`, { status: 'cancelled' });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.data.status, 'cancelled');
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 45000 + 6000);

    const detail = await c.get(`/api/customers/${maya.id}`);
    const cancelledCommitments = detail.data.commitments.filter((cm: any) => cm.order_id === second.data.id);
    assert.ok(cancelledCommitments.length >= 1);
    assert.ok(cancelledCommitments.every((cm: any) => cm.status === 'cancelled'));

    const payCancelled = await c.post('/api/payments', { customer_id: maya.id, order_id: second.data.id, amount_paise: 100, method: 'cash' });
    assert.equal(payCancelled.status, 400);
    assert.equal(payCancelled.data.code, 'invalid_order');

    const badStatus = await c.patch(`/api/commitments/${confirm.data.commitment_id}`, { status: 'open' });
    assert.equal(badStatus.status, 200);
    const doneCommitment = await c.patch(`/api/commitments/${confirm.data.commitment_id}`, { status: 'done' });
    assert.equal(doneCommitment.status, 200);
    assert.equal(doneCommitment.data.status, 'done');
    const invalidCommitment = await c.patch(`/api/commitments/${confirm.data.commitment_id}`, { status: 'weird' });
    assert.equal(invalidCommitment.status, 400);
  });
});

// ---------- Tests: dashboard / today / activity ----------

test('dashboard summary, today, activity and commitment updates match seeded demo data', async () => {
  await withEnv(async ({ base }) => {
    const { c } = await loginDemo(base);
    const today = todayStr();

    const summary = await c.get('/api/dashboard/summary');
    assert.equal(summary.status, 200);
    const s = summary.data;
    assert.equal(s.date, today);
    assert.equal(s.orders_to_deliver.count, 2);
    assert.equal(s.orders_to_deliver.ready, 1);
    assert.equal(s.money_to_collect_today.customers_count, 4);
    assert.equal(s.money_to_collect_today.total_paise, 45000 + 62000 + 24500 + 40000);
    assert.equal(s.total_outstanding.total_paise, 45000 + 62000 + 24500 + 40000 + 80000);
    assert.equal(s.total_outstanding.active_khatas, 5);
    assert.equal(s.new_messages.count, 3);
    assert.equal(s.new_messages.newest.customer_name, 'Maya Das');
    assert.equal(s.new_messages.newest.balance_paise, 45000);
    assert.equal(s.today_deliveries.length, 2);
    assert.deepEqual(s.today_deliveries.map((d: any) => d.customer_name).sort(), ['Anil Verma', 'Priya Sharma']);
    assert.equal(s.today_collections.length, 4);

    const todayRes = await c.get('/api/today');
    assert.equal(todayRes.status, 200);
    assert.equal(todayRes.data.date, today);
    assert.equal(todayRes.data.deliveries.length, 2);
    assert.equal(todayRes.data.collections.length, 4);
    assert.equal(todayRes.data.summary.collections_total_paise, 45000 + 62000 + 24500 + 40000);
    assert.equal(todayRes.data.summary.overdue_count, 0);
    const priyaDelivery = todayRes.data.deliveries.find((d: any) => d.customer_name === 'Priya Sharma');
    assert.ok(priyaDelivery);
    assert.equal(priyaDelivery.order_status, 'out_for_delivery');
    assert.ok(priyaDelivery.items_summary.includes('Atta'));
    assert.ok(priyaDelivery.items_summary.includes('Toor dal'));
    const mayaCollection = todayRes.data.collections.find((x: any) => x.customer_name === 'Maya Das');
    assert.ok(mayaCollection);
    assert.equal(mayaCollection.amount_paise, 45000);

    const activity = await c.get('/api/dashboard/activity');
    assert.equal(activity.status, 200);
    assert.ok(activity.data.activity.length > 0);
    assert.ok(activity.data.activity.some((a: any) => a.type === 'payment'));
    assert.ok(activity.data.activity.some((a: any) => a.type === 'charge'));

    // Marking Priya's order delivered removes it from today's deliveries.
    const delivered = await c.patch(`/api/orders/${priyaDelivery.order_id}/status`, { status: 'delivered' });
    assert.equal(delivered.status, 200);
    const todayAfter = await c.get('/api/today');
    assert.equal(todayAfter.data.deliveries.length, 1);
    assert.equal(todayAfter.data.deliveries[0].customer_name, 'Anil Verma');

    // Marking a payment follow-up commitment done removes it from collections.
    const anilCollection = todayAfter.data.collections.find((x: any) => x.customer_name === 'Anil Verma');
    assert.ok(anilCollection);
    const done = await c.patch(`/api/commitments/${anilCollection.commitment_id}`, { status: 'done' });
    assert.equal(done.status, 200);
    const todayFinal = await c.get('/api/today');
    assert.equal(todayFinal.data.collections.length, 3);
    assert.ok(!todayFinal.data.collections.some((x: any) => x.customer_name === 'Anil Verma'));

    // Suresh's collection is due next week and never appears today.
    assert.ok(!todayFinal.data.collections.some((x: any) => x.customer_name === 'Suresh Yadav'));
    assert.equal(addDays(today, 5) > today, true);
  });
});

// ---------- Tests: auth, onboarding, products, customers, cross-shop scoping ----------

test('auth, onboarding, starter catalogue, settings, products and customers CRUD', async () => {
  await withEnv(async ({ base, anon }) => {
    // Reserved demo phone and validation.
    const reserved = await anon.post('/api/auth/signup', { name: 'Fake', phone: DEMO_PHONE, password: 'secret123' });
    assert.equal(reserved.status, 409);
    assert.equal(reserved.data.code, 'demo_phone_reserved');
    const shortPw = await anon.post('/api/auth/signup', { name: 'Kiran', phone: '9000000001', password: '123' });
    assert.equal(shortPw.status, 400);
    const badJson = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json',
    });
    assert.equal(badJson.status, 400);
    assert.equal((await badJson.json()).code, 'bad_request');

    // Unauthenticated gates.
    assert.equal((await anon.get('/api/auth/me')).status, 401);
    assert.equal((await anon.get('/api/customers')).status, 401);
    const pageAnon = await anon.get('/dashboard.html');
    assert.equal(pageAnon.status, 302);
    assert.match(pageAnon.headers.get('location') || '', /\/index\.html$/);
    const rootAnon = await anon.get('/');
    assert.equal(rootAnon.status, 302);
    assert.match(rootAnon.headers.get('location') || '', /\/index\.html$/);
    assert.equal((await anon.get('/index.html')).status, 200);
    assert.equal((await anon.get('/api/nope')).status, 404);

    // Sign up -> onboarding incomplete blocks business APIs and pages.
    const c = makeClient(base);
    const signup = await c.post('/api/auth/signup', { name: 'Kiran', phone: '9000000001', password: 'secret123' });
    assert.equal(signup.status, 201, JSON.stringify(signup.data));
    assert.equal(signup.data.user.name, 'Kiran');
    assert.equal(signup.data.shop.onboarding_complete, false);
    assert.ok(c.cookie.includes('hisab_session='));
    const me = await c.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.user.name, 'Kiran');
    const onboardingGet = await c.get('/api/onboarding');
    assert.equal(onboardingGet.status, 200);
    assert.equal(onboardingGet.data.complete, false);
    const blocked = await c.get('/api/customers');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.data.code, 'onboarding_required');
    const pageIncomplete = await c.get('/dashboard.html');
    assert.equal(pageIncomplete.status, 302);
    assert.match(pageIncomplete.headers.get('location') || '', /\/onboarding\.html$/);
    assert.equal((await c.post('/api/onboarding/complete', { city: 'Pune' })).status, 400);

    // Duplicate phone.
    const dup = await makeClient(base).post('/api/auth/signup', { name: 'Kiran 2', phone: '9000000001', password: 'secret123' });
    assert.equal(dup.status, 409);
    assert.equal(dup.data.code, 'phone_taken');

    // Complete onboarding: shop fields saved, starter catalogue added.
    const complete = await c.post('/api/onboarding/complete', {
      shop_name: 'Kiran General Store', city: 'Pune', address: '12 MG Road', language: 'en', reminder_language: 'hi',
      text_size: 'large', memory_enabled: true,
    });
    assert.equal(complete.status, 200, JSON.stringify(complete.data));
    assert.equal(complete.data.complete, true);
    assert.equal(complete.data.shop.name, 'Kiran General Store');
    assert.equal(complete.data.shop.city, 'Pune');
    assert.equal(complete.data.shop.text_size, 'large');
    assert.equal(complete.data.shop.reminder_language, 'hi');
    const shopId = complete.data.shop.id as number;
    const starter = await c.get('/api/products');
    assert.equal(starter.status, 200);
    assert.equal(starter.data.products.length, 10);
    assert.ok(starter.data.products.every((p: any) => p.active === true && Array.isArray(p.aliases_list)));

    // Re-completing onboarding must not duplicate starter products.
    const complete2 = await c.post('/api/onboarding/complete', { shop_name: 'Kiran General Store', city: 'Pune', owner_name: 'Kiran Patil' });
    assert.equal(complete2.status, 200);
    assert.equal(complete2.data.shop.owner_name, 'Kiran Patil');
    assert.equal((await c.get('/api/products')).data.products.length, 10);

    // Settings partial update preserves other values; validation rejects bad values.
    const settingsGet = await c.get('/api/settings');
    assert.equal(settingsGet.status, 200);
    assert.equal(settingsGet.data.shop.name, 'Kiran General Store');
    assert.equal(settingsGet.data.memory.space, `shop_${shopId}`);
    const settingsPatch = await c.patch('/api/settings', { shop_name: 'Kiran Kirana', text_size: 'normal' });
    assert.equal(settingsPatch.status, 200);
    assert.equal(settingsPatch.data.shop.name, 'Kiran Kirana');
    assert.equal(settingsPatch.data.shop.city, 'Pune');
    assert.equal(settingsPatch.data.shop.owner_name, 'Kiran Patil');
    assert.equal(settingsPatch.data.shop.text_size, 'normal');
    assert.equal((await c.patch('/api/settings', { language: 'fr' })).status, 400);
    assert.equal((await c.patch('/api/settings', { shop_name: 'x' })).status, 400);

    // Products: create, duplicate, unit/price validation, edit, deactivate, include_inactive filter.
    const created = await c.post('/api/products', { name: 'Basmati Rice', aliases: 'basmati, gobindobhog', unit: 'kg', price_paise: 12000 });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    assert.deepEqual(created.data.aliases_list, ['basmati', 'gobindobhog']);
    assert.equal(created.data.active, true);
    const dupProduct = await c.post('/api/products', { name: 'basmati rice', price_paise: 100 });
    assert.equal(dupProduct.status, 409);
    assert.equal(dupProduct.data.code, 'duplicate');
    assert.equal((await c.post('/api/products', { name: 'Box item', unit: 'box', price_paise: 100 })).status, 400);
    assert.equal((await c.post('/api/products', { name: 'Bad price', price_paise: 10.5 })).status, 400);
    assert.equal((await c.post('/api/products', { name: '', price_paise: 100 })).status, 400);
    const prodPatch = await c.patch(`/api/products/${created.data.id}`, { price_paise: 13500, active: false, aliases: 'basmati' });
    assert.equal(prodPatch.status, 200);
    assert.equal(prodPatch.data.price_paise, 13500);
    assert.equal(prodPatch.data.active, false);
    assert.equal((await c.get('/api/products')).data.products.length, 10);
    const withInactive = await c.get('/api/products?include_inactive=1');
    assert.equal(withInactive.data.products.length, 11);
    assert.equal(withInactive.data.products.find((p: any) => p.id === created.data.id).price_paise, 13500);
    const useInactive = await c.post('/api/orders', { customer_id: 1, items: [{ product_id: created.data.id, qty: 1 }] });
    assert.equal(useInactive.status, 404, 'customer 1 does not belong to this shop');

    // Customers: create, search, update, detail shape.
    const cust = await c.post('/api/customers', { name: 'Asha Devi', phone: '9000000002', address: 'Lane 1', language: 'hi', notes: 'Prefers UPI' });
    assert.equal(cust.status, 201);
    const asha = cust.data;
    assert.equal(asha.language, 'hi');
    assert.equal((await c.post('/api/customers', { name: '   ' })).status, 400);
    const searchHit = await c.get('/api/customers?search=asha');
    assert.equal(searchHit.data.customers.length, 1);
    assert.equal(searchHit.data.customers[0].balance_paise, 0);
    const searchPhone = await c.get('/api/customers?search=9000000002');
    assert.equal(searchPhone.data.customers.length, 1);
    assert.equal((await c.get('/api/customers?search=zzzz')).data.customers.length, 0);
    const custPatch = await c.patch(`/api/customers/${asha.id}`, { address: 'Lane 2', notes: 'Loves fresh milk' });
    assert.equal(custPatch.status, 200);
    assert.equal(custPatch.data.address, 'Lane 2');
    assert.equal((await c.patch(`/api/customers/${asha.id}`, { name: '' })).status, 400);
    const detail = await c.get(`/api/customers/${asha.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.data.balance_paise, 0);
    assert.deepEqual(detail.data.orders, []);
    assert.deepEqual(detail.data.commitments, []);
    assert.deepEqual(detail.data.open_orders, []);
    const ledger = await c.get(`/api/customers/${asha.id}/ledger`);
    assert.equal(ledger.status, 200);
    assert.deepEqual(ledger.data.entries, []);
    const memo = await c.get(`/api/customers/${asha.id}/memories`);
    assert.equal(memo.status, 200);
    assert.equal(memo.data.connected, true);
    assert.deepEqual(memo.data.memories, []);
    const draft = await c.post('/api/orders', { customer_id: asha.id, items: [{ product_id: starter.data.products.find((p: any) => p.name === 'Milk').id, qty: 2 }] });
    assert.equal(draft.status, 201);
    assert.equal(draft.data.total_paise, 12000);
    const confirm = await c.post(`/api/orders/${draft.data.id}/confirm`, {});
    assert.equal(confirm.status, 200);
    assert.equal((await c.get(`/api/customers/${asha.id}`)).data.balance_paise, 12000);
  });
});

test('cross-shop isolation: every resource is scoped to the authenticated shop', async () => {
  await withEnv(async ({ base }) => {
    const { c: shop1, shop: shop1Data } = await loginDemo(base);
    const maya = await findCustomer(shop1, 'Maya Das');
    const prevOrder = (await shop1.get(`/api/orders?customer_id=${maya.id}`)).data.orders[0];
    const mayaReminder = (await shop1.post('/api/reminders/draft', { customer_id: maya.id })).data;
    const mayaPayment = (await shop1.get(`/api/payments?customer_id=${maya.id}`)).data.payments[0];
    const mayaProduct = await findProduct(shop1, 'Rice');
    const mayaCommitment = (await shop1.get(`/api/customers/${maya.id}`)).data.commitments[0];

    // Second shop with its own data.
    const shop2Client = makeClient(base);
    const signup = await shop2Client.post('/api/auth/signup', { name: 'Second Owner', phone: '9000000003', password: 'secret123' });
    assert.equal(signup.status, 201);
    const complete = await shop2Client.post('/api/onboarding/complete', { shop_name: 'Second Shop', city: 'Delhi', memory_enabled: true });
    assert.equal(complete.status, 200);
    const shop2Id = complete.data.shop.id as number;
    assert.notEqual(shop2Id, shop1Data.id);
    const shop2Customer = (await shop2Client.post('/api/customers', { name: 'Ravi Kumar', phone: '9000000004' })).data;
    const shop2Product = (await shop2Client.post('/api/products', { name: 'Ghee', price_paise: 55000, unit: 'litre' })).data;
    const shop2Order = (await shop2Client.post('/api/orders', { customer_id: shop2Customer.id, items: [{ product_id: shop2Product.id, qty: 1 }] })).data;
    assert.equal((await shop2Client.post(`/api/orders/${shop2Order.id}/confirm`, { due_date: todayStr() })).status, 200);
    const shop2Payment = (await shop2Client.post('/api/payments', { customer_id: shop2Customer.id, order_id: shop2Order.id, amount_paise: 5000, method: 'cash' })).data.payment;
    const shop2Reminder = (await shop2Client.post('/api/reminders/draft', { customer_id: shop2Customer.id })).data;

    // Shop 1 cannot read or mutate any of shop 2's resources (404, never 200).
    assert.equal((await shop1.get(`/api/customers/${shop2Customer.id}`)).status, 404);
    assert.equal((await shop1.patch(`/api/customers/${shop2Customer.id}`, { name: 'Hacked' })).status, 404);
    assert.equal((await shop1.get(`/api/customers/${shop2Customer.id}/ledger`)).status, 404);
    assert.equal((await shop1.get(`/api/customers/${shop2Customer.id}/memories`)).status, 404);
    assert.equal((await shop1.post(`/api/customers/${shop2Customer.id}/correct`, { memory_id: 1, text: 'x' })).status, 404);
    assert.equal((await shop1.del(`/api/customers/${shop2Customer.id}/memories`)).status, 404);
    assert.equal((await shop1.get(`/api/orders/${shop2Order.id}`)).status, 404);
    assert.equal((await shop1.patch(`/api/orders/${shop2Order.id}`, { notes: 'hacked' })).status, 404);
    assert.equal((await shop1.post(`/api/orders/${shop2Order.id}/confirm`, {})).status, 404);
    assert.equal((await shop1.patch(`/api/orders/${shop2Order.id}/status`, { status: 'cancelled' })).status, 404);
    assert.equal((await shop1.post(`/api/orders/${shop2Order.id}/status`, { status: 'cancelled' })).status, 404);
    assert.equal((await shop1.get('/api/orders?customer_id=' + shop2Customer.id)).data.orders.length, 0);
    const payForeign = await shop1.post('/api/payments', { customer_id: shop2Customer.id, amount_paise: 100, method: 'cash' });
    assert.equal(payForeign.status, 404);
    assert.equal((await shop1.post('/api/reminders/draft', { customer_id: shop2Customer.id })).status, 404);
    assert.equal((await shop1.get(`/api/reminders/${shop2Reminder.id}`)).status, 404);
    assert.equal((await shop1.patch(`/api/reminders/${shop2Reminder.id}`, { body: 'hacked' })).status, 404);
    assert.equal((await shop1.patch(`/api/products/${shop2Product.id}`, { price_paise: 1 })).status, 404);
    assert.equal((await shop1.patch(`/api/commitments/${mayaCommitment.id + 1000}`, { status: 'done' })).status, 404);
    // Payment against own customer but foreign order id is rejected.
    const crossOrderPay = await shop1.post('/api/payments', { customer_id: maya.id, order_id: shop2Order.id, amount_paise: 100, method: 'cash' });
    assert.equal(crossOrderPay.status, 404);
    // Payment against own customer with a product from another shop cannot be ordered.
    const crossOrder = await shop1.post('/api/orders', { customer_id: maya.id, items: [{ product_id: shop2Product.id, qty: 1 }] });
    assert.equal(crossOrder.status, 400);
    // Draft order creation for a foreign customer id is rejected.
    assert.equal((await shop1.post('/api/orders', { customer_id: shop2Customer.id, items: [{ product_id: mayaProduct.id, qty: 1 }] })).status, 404);
    // Demo reset is forbidden for non-demo shops and does not touch their data.
    const resetAttempt = await shop2Client.post('/api/demo/reset');
    assert.equal(resetAttempt.status, 403);
    assert.equal(resetAttempt.data.code, 'demo_only');
    assert.equal((await shop2Client.get(`/api/customers/${shop2Customer.id}`)).status, 200);

    // Shop 1 lists only its own customers/products/orders/payments.
    assert.ok(!(await shop1.get('/api/customers')).data.customers.some((x: any) => x.id === shop2Customer.id));
    assert.ok(!(await shop1.get('/api/products?include_inactive=1')).data.products.some((x: any) => x.id === shop2Product.id));
    assert.ok(!(await shop1.get('/api/orders')).data.orders.some((x: any) => x.id === shop2Order.id));
    const shop1Payments = (await shop1.get('/api/payments')).data.payments;
    assert.ok(shop1Payments.some((x: any) => x.id === mayaPayment.id));
    assert.ok(!shop1Payments.some((x: any) => x.id === shop2Payment.id));
    assert.ok((await shop2Client.get('/api/payments')).data.payments.some((x: any) => x.id === shop2Payment.id));

    // Memory spaces are separate per shop.
    const mem1 = await shop1.get('/api/memory/status');
    const mem2 = await shop2Client.get('/api/memory/status');
    assert.equal(mem1.data.space, `shop_${shop1Data.id}`);
    assert.equal(mem2.data.space, `shop_${shop2Id}`);
    assert.notEqual(mem1.data.space, mem2.data.space);
    assert.ok(!mem1.data.events.some((e: any) => e.customer_id === shop2Customer.id));
    assert.ok(mem2.data.events.every((e: any) => e.customer_id === shop2Customer.id || e.customer_id === null));

    // Shop 2 never sees Maya's order/reminder/payment data.
    assert.equal((await shop2Client.get(`/api/orders/${prevOrder.id}`)).status, 404);
    assert.equal((await shop2Client.get(`/api/reminders/${mayaReminder.id}`)).status, 404);
    assert.equal((await shop2Client.post('/api/payments', { customer_id: maya.id, amount_paise: 100, method: 'cash' })).status, 404);
  });
});

test('auth endpoints: cookie flags, login/logout, demo login constants, security headers', async () => {
  await withEnv(async ({ base, anon }) => {
    // Seed the demo via POST /api/auth/demo.
    const demo = await anon.post('/api/auth/demo');
    assert.equal(demo.status, 200);
    assert.equal(demo.data.user.name, 'Rohan');
    assert.equal(demo.data.shop.owner_name, 'Rohan');
    assert.equal(demo.data.shop.city, 'Kolkata');
    assert.equal(demo.data.shop.phone, DEMO_PHONE);
    assert.equal(demo.data.warnings.length, 0);

    // Cookie attributes on a fresh login (raw fetch to inspect Set-Cookie).
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: DEMO_PHONE, password: DEMO_PASSWORD }),
    });
    assert.equal(loginRes.status, 200);
    const setCookies = loginRes.headers.getSetCookie();
    assert.equal(setCookies.length, 1);
    assert.match(setCookies[0], /^hisab_session=/);
    assert.match(setCookies[0], /HttpOnly/i);
    assert.match(setCookies[0], /SameSite=Lax/i);
    assert.match(setCookies[0], /Path=\//);
    assert.match(loginRes.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.equal(loginRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(loginRes.headers.get('x-powered-by'), null);

    const wrong = await makeClient(base).post('/api/auth/login', { phone: DEMO_PHONE, password: 'wrong-password' });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.data.code, 'invalid_credentials');
    const unknown = await makeClient(base).post('/api/auth/login', { phone: '9000000999', password: 'whatever' });
    assert.equal(unknown.status, 401);

    const c = makeClient(base);
    assert.equal((await c.post('/api/auth/login', { phone: DEMO_PHONE, password: DEMO_PASSWORD })).status, 200);
    assert.equal((await c.get('/api/auth/me')).data.shop.is_demo, true);
    const dash = await c.get('/dashboard.html');
    assert.equal(dash.status, 200);
    assert.match(dash.text, /Hisab/);
    const root = await c.get('/');
    assert.equal(root.status, 302);
    assert.match(root.headers.get('location') || '', /\/dashboard\.html$/);
    const logout = await c.post('/api/auth/logout');
    assert.equal(logout.status, 200);
    assert.equal((await c.get('/api/auth/me')).status, 401);
    assert.equal((await c.get('/dashboard.html')).status, 302);
  });
});

// ---------- Tests: demo reset ----------

test('demo reset restores exact demo state in a fresh space and forgets the old space', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c, shop: oldShop } = await loginDemo(base);
    const oldShopId = oldShop.id as number;
    const maya = await findCustomer(c, 'Maya Das');

    // Change demo state: confirm Maya's repeat draft and add a customer.
    const proc = await c.post('/api/messages/process', { customer_id: maya.id, body: DEMO_MAYA_MESSAGE });
    assert.equal(proc.status, 200);
    assert.equal(proc.data.outcome, 'draft_ready');
    assert.equal((await c.post(`/api/orders/${proc.data.draft.id}/confirm`, { due_date: todayStr() })).status, 200);
    assert.equal((await c.get(`/api/customers/${maya.id}`)).data.balance_paise, 145000);
    const temp = await c.post('/api/customers', { name: 'Temp Person' });
    assert.equal(temp.status, 201);
    assert.equal((await c.get('/api/customers')).data.customers.length, 6);

    mock!.calls.length = 0;
    const reset = await c.post('/api/demo/reset');
    assert.equal(reset.status, 200, JSON.stringify(reset.data));
    assert.equal(reset.data.ok, true);
    assert.equal(reset.data.shop.is_demo, true);
    assert.equal(reset.data.shop.name, DEMO_SHOP_NAME);
    assert.notEqual(reset.data.shop.id, oldShopId);
    const newShopId = reset.data.shop.id as number;

    // Old shop_<id> space was forgotten; new space exists with fresh memories.
    const forgetCalls = mock!.calls.filter((x) => x.op === 'forgetSpace');
    assert.deepEqual(forgetCalls.map((x) => x.space), [`shop_${oldShopId}`]);
    assert.ok(!mock!.spaces.has(`shop_${oldShopId}`));
    assert.ok(mock!.spaces.has(`shop_${newShopId}`));

    // The new session cookie works and the demo data is back to the exact starting point.
    const me = await c.get('/api/auth/me');
    assert.equal(me.status, 200);
    assert.equal(me.data.shop.id, newShopId);
    const customers = (await c.get('/api/customers')).data.customers;
    assert.equal(customers.length, 5);
    assert.ok(!customers.some((x: any) => x.name === 'Temp Person'));
    const mayaNew = customers.find((x: any) => x.name === 'Maya Das');
    assert.equal(mayaNew.balance_paise, 45000);
    const orders = (await c.get(`/api/orders?customer_id=${mayaNew.id}`)).data.orders;
    assert.equal(orders.length, 1);
    assert.equal(orders[0].order_date, '2026-12-09');
    assert.equal(orders[0].total_paise, 90000);
    assert.equal(orders[0].paid_paise, 45000);
    const messages = (await c.get('/api/messages')).data.messages;
    assert.equal(messages.length, 3);
    assert.ok(messages.some((m: any) => m.body === DEMO_MAYA_MESSAGE && m.status === 'new'));
    const status = await c.get('/api/memory/status');
    assert.equal(status.data.space, `shop_${newShopId}`);
    assert.equal(status.data.counts.failed, 0);
    assert.ok(status.data.counts.synced >= 5);

    // A failed forgetSpace during reset does not block reset; it reports an honest warning.
    mock!.state.failNextForgetSpace = true;
    const reset2 = await c.post('/api/demo/reset');
    assert.equal(reset2.status, 200);
    assert.equal(reset2.data.ok, true);
    assert.notEqual(reset2.data.shop.id, newShopId);
    assert.ok(reset2.data.warnings.some((w: string) => /Geniffy space/.test(w)));
    const me2 = await c.get('/api/auth/me');
    assert.equal(me2.data.shop.id, reset2.data.shop.id);
  });
});

// ---------- Tests: product mismatch / message edge cases ----------

test('message processing edge cases: manual_required, unmatched product needs review, never auto-confirms', async () => {
  await withEnv(async ({ base, mock }) => {
    const { c } = await loginDemo(base);
    const maya = await findCustomer(c, 'Maya Das');
    const rice = await findProduct(c, 'Rice');

    const direct = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Please send 2 kg atta and 1 kg sugar tomorrow.' });
    assert.equal(direct.status, 200);
    assert.equal(direct.data.outcome, 'manual_required');
    assert.equal(direct.data.draft, undefined);
    assert.equal(direct.data.parsed.isRepeat, false);
    assert.equal(direct.data.parsed.direct_items.length, 2);
    assert.equal(mock!.calls.filter((x) => x.op === 'briefing').length, 0, 'no briefing needed for non-repeat message');

    // Unmatched product in requested change -> needs_review, no draft created.
    const startOrders = (await c.get(`/api/orders?customer_id=${maya.id}`)).data.orders.length;
    const unknown = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Same as last time, plus 2 kg paneer.' });
    assert.equal(unknown.status, 200);
    assert.equal(unknown.data.outcome, 'needs_review');
    assert.equal(unknown.data.reason, 'product_not_matched');
    assert.equal(unknown.data.draft, undefined);
    assert.ok(unknown.data.memory.briefing.length > 0, 'briefing still ran');
    assert.equal((await c.get(`/api/orders?customer_id=${maya.id}`)).data.orders.length, startOrders);

    // Inbound message creation endpoint validates input.
    assert.equal((await c.post('/api/messages', { customer_id: maya.id, body: '' })).status, 400);
    const created = await c.post('/api/messages', { customer_id: maya.id, body: 'Same as last time' });
    assert.equal(created.status, 201);
    assert.equal(created.data.status, 'new');
    // The 3 seeded messages plus the ad-hoc direct/unknown/new messages that did not become drafts stay "new".
    const newMessages = (await c.get('/api/messages?status=new')).data.messages;
    assert.equal(newMessages.length, 6);
    assert.ok(newMessages.some((m: any) => m.id === created.data.id));

    // Archive price changes are reflected in the next repeat draft (prices always from catalogue).
    assert.equal((await c.patch(`/api/products/${rice.id}`, { price_paise: 6500 })).status, 200);
    const priced = await c.post('/api/messages/process', { customer_id: maya.id, body: 'Same as last time' });
    assert.equal(priced.status, 200);
    assert.equal(priced.data.outcome, 'draft_ready');
    const riceLine = priced.data.draft.items.find((i: any) => i.name === 'Rice');
    assert.equal(riceLine.price_paise, 6500);
    assert.equal(riceLine.total_paise, 32500);
    assert.equal(priced.data.draft.total_paise, 90000 - 30000 + 32500);
    assert.equal(priced.data.previous_balance_paise, 45000);
  });
});
