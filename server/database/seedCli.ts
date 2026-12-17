import { closeDb, openDb } from '../db.js';
import { DEMO_PASSWORD, DEMO_PHONE } from '../demoConfig.js';
import { env } from '../env.js';
import { ensureDemoShop, resetDemoData } from '../services/demoService.js';
import { getShopMemory } from '../services/memoryService.js';

async function main() {
  const reset = process.argv.includes('--reset');
  openDb();
  const result = reset ? await resetDemoData() : await ensureDemoShop();
  const status = getShopMemory(result.shop.id);
  console.log(`${reset ? 'Reset' : 'Seeded'} demo shop: ${result.shop.name} (shop id ${result.shop.id})`);
  console.log(`Demo login: phone ${DEMO_PHONE} / password ${DEMO_PASSWORD}`);
  console.log(`Database: ${env.dbPath}`);
  console.log(`Memory status: ${status.status} (${status.counts.synced} synced, ${status.counts.pending} pending, ${status.counts.failed} failed) in space ${status.space}`);
  if (result.warnings.length) console.log(`Warnings: ${result.warnings.join(' | ')}`);
  closeDb();
}

main().catch((err) => {
  console.error('Seed failed:', err instanceof Error ? err.message : err);
  closeDb();
  process.exit(1);
});
