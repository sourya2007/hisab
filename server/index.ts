import { pathToFileURL } from 'node:url';
import { createApp } from './app.js';
import { closeDb, openDb } from './db.js';
import { env } from './env.js';
import { flushAllPending } from './services/memoryService.js';

export function startServer() {
  openDb();
  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`Hisab running at http://localhost:${env.port} (${env.nodeEnv})`);
  });

  // Retry unsynced Geniffy outbox events; never blocks requests.
  const retryTimer = setInterval(() => {
    flushAllPending().catch((err) => console.warn('[geniffy] outbox retry failed:', err instanceof Error ? err.message : 'unknown'));
  }, 60_000);
  retryTimer.unref();
  flushAllPending().catch(() => undefined);

  const shutdown = () => {
    clearInterval(retryTimer);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}
