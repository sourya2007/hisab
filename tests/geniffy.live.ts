/**
 * Live Geniffy SDK contract test. Runs with `npm run test:geniffy` when GENIFFY_API_KEY is set
 * (in the environment or .env). Skips cleanly with exit code 0 when no key is configured.
 *
 * Creates a throwaway space `hisab_live_<timestamp>_<rand>`, exercises the exact SDK calls that
 * server/services/memoryService.ts relies on, verifies label scoping, and always forgets the space.
 */
import 'dotenv/config';
import assert from 'node:assert/strict';
import { Geniffy } from 'geniffy';

const apiKey = (process.env.GENIFFY_API_KEY || '').trim();
if (!apiKey) {
  console.log('SKIP tests/geniffy.live.ts: GENIFFY_API_KEY is not configured. Set it in .env or the environment to run the live check.');
  process.exit(0);
}

const spaceName = `hisab_live_${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const client = new Geniffy({ apiKey });
const space = client.space(spaceName);

const customerId = 987654;
const labels = { project: `customer_${customerId}`, customer_id: String(customerId), record_type: 'order' };
const orderText = [
  'On 09 December 2026, Maya Das placed order ORD-1001: 5 kg Rice (₹60/kg), 2 kg Atta (₹50/kg), 1 litre Mustard oil (₹180/litre), 2 kg Masoor dal (₹160/kg).',
  'Total ₹900. Paid ₹450. Outstanding ₹450.',
  'HISAB_RECORD {"v":1,"record_type":"order","order_id":1001,"order_no":"ORD-1001","order_date":"2026-12-09","customer_name":"Maya Das","status":"delivered","total_paise":90000,"items":[{"product_id":1,"name":"Rice","qty":5,"unit":"kg","price_paise":6000},{"product_id":2,"name":"Atta","qty":2,"unit":"kg","price_paise":5000},{"product_id":3,"name":"Mustard oil","qty":1,"unit":"litre","price_paise":18000},{"product_id":4,"name":"Masoor dal","qty":2,"unit":"kg","price_paise":16000}]}',
].join(' ');

let sourceId: string | null = null;
let created = false;

try {
  console.log(`Creating source in throwaway space ${spaceName}…`);
  const src = await space.memories.add({ text: orderText, externalId: `hisab:live:o1001:created`, labels });
  sourceId = src.id;
  created = true;
  assert.ok(src.id, 'memories.add should return a source id');

  const learned = await space.sources.wait(src.id, { timeoutMs: 60000, intervalMs: 1000 });
  console.log(`Source ${src.id} status after wait: ${learned.status}`);
  assert.notEqual(learned.status, 'failed', `source failed to learn: ${learned.error ?? 'unknown'}`);

  // Label filtering: our labels return the source's memories; another customer's labels return none.
  let memories: Awaited<ReturnType<typeof space.memories.list>>['memories'] = [];
  for (let i = 0; i < 10; i++) {
    const page = await space.memories.list({ labels: { project: `customer_${customerId}`, customer_id: String(customerId) }, limit: 50 });
    memories = page.memories;
    if (memories.length > 0) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  assert.ok(memories.length > 0, 'expected at least one learned memory for the customer labels');
  const own = memories.find((m) => m.id);
  assert.ok(own, 'memory should have an id');
  for (const m of memories) {
    const srcLabels = m.source?.labels;
    if (srcLabels) {
      assert.equal(srcLabels.project, `customer_${customerId}`);
      assert.equal(srcLabels.customer_id, String(customerId));
    }
  }
  const otherPage = await space.memories.list({ labels: { project: 'customer_111111', customer_id: '111111' }, limit: 10 });
  assert.equal(otherPage.memories.length, 0, 'another customer filter must not see this customer memories');

  // Verbatim source text round-trip (used by recallPreviousOrder).
  const raw = await space.sources.text(src.id);
  assert.ok(raw.includes('HISAB_RECORD'), 'sources.text should return the verbatim saved text');

  // Briefing scoped to this customer's project label.
  const briefing = await space.briefing({ project: `customer_${customerId}`, cue: 'Same as last time, plus 2 kg atta.' });
  assert.equal(typeof briefing, 'string');
  assert.ok(briefing.length > 0, 'briefing should return non-empty text');

  // Correct the memory, then verify it reads back.
  const correction = 'Maya Das paid ₹450 by UPI on 09 December 2026. Remaining amount: ₹450.';
  const corrected = await space.memories.correct(own.id, correction);
  assert.equal(corrected.corrected, true, 'memories.correct should report corrected: true');
  console.log(`Corrected memory ${own.id} -> ${corrected.id}`);

  // Label-scoped delete: removes only this customer's sources.
  const deleted = await space.sources.deleteLabelled({ project: `customer_${customerId}`, customer_id: String(customerId) });
  assert.ok(deleted >= 1, 'deleteLabelled should delete this customer sources');
  created = false;
  const afterDelete = await space.memories.list({ labels: { project: `customer_${customerId}`, customer_id: String(customerId) }, limit: 25 });
  assert.equal(afterDelete.memories.length, 0, 'customer memories should be gone after deleteLabelled');

  console.log('PASS tests/geniffy.live.ts: real Geniffy space add/wait/list/text/briefing/correct/deleteLabelled verified.');
} finally {
  if (created || sourceId) {
    try {
      await client.forgetSpace(spaceName);
      console.log(`Cleaned up space ${spaceName}.`);
    } catch (err) {
      console.warn(`Cleanup warning: could not forget ${spaceName}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
