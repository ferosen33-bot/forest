import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameServer } from './app';
import { createStore } from './store';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 2567);
const host = process.env.HOST ?? '0.0.0.0';

async function main() {
  const store = createStore();
  await store.init();
  const { server, ctx } = createGameServer({
    store,
    webDist: process.env.WEB_DIST ?? resolve(here, '../../web/dist'),
    corsOrigins: process.env.CORS_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
    trustProxy: process.env.TRUST_PROXY === '1',
    logRequests: process.env.LOG_REQUESTS === '1',
  });
  await server.listen(port, host);
  console.log(`[server] PROJECT STRIKE Gameserver auf http://${host}:${port}  (Speicher: ${store.kind}, Ranked-Teamgröße: ${ctx.rankedTeamSize})`);
  const shutdown = async () => {
    console.log('[server] Fahre herunter …');
    await server.gracefullyShutdown(false);
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((e) => {
  console.error('[server] Start fehlgeschlagen:', e);
  process.exit(1);
});
