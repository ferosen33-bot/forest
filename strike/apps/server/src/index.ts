import { availableParallelism } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGameServer } from './app';
import { getContext } from './ctx';
import { watchProcess } from './errors';
import { legalInfo } from './legal';
import { createStore } from './store';
import { warmUp } from './warmup';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 2567);
const host = process.env.HOST ?? '0.0.0.0';

/**
 * WORKERS: Arbeitsprozesse für Matches. `auto` = ein Kern bleibt für den Hauptprozess (Verbindungsaufbau, Menüs, Datenbank),
 * jeder weitere bekommt einen Arbeitsprozess. 0 (Standard): alles in einem Prozess.
 */
function workerCount(v = process.env.WORKERS ?? '0') {
  return v === 'auto' ? Math.max(1, availableParallelism() - 1) : Math.max(0, Math.min(64, Math.floor(Number(v)) || 0));
}

async function main() {
  const store = createStore();
  await store.init();
  const workers = workerCount();
  const { server, ctx } = createGameServer({
    store,
    workers,
    webDist: process.env.WEB_DIST ?? resolve(here, '../../web/dist'),
    corsOrigins: process.env.CORS_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean),
    trustProxy: process.env.TRUST_PROXY === '1',
    logRequests: process.env.LOG_REQUESTS === '1',
    metrics: process.env.METRICS === '1',
    authBurst: process.env.AUTH_BURST ? Math.max(1, Number(process.env.AUTH_BURST) || 10) : undefined,
  });
  watchProcess(() => getContext().errors, 'hauptprozess');
  if (!workers) warmUp(); // sonst wärmen sich die Arbeitsprozesse auf
  await server.listen(port, host);
  console.log(`[server] PROJECT STRIKE Gameserver auf http://${host}:${port}  (Speicher: ${store.kind}, Ranked-Teamgröße: ${ctx.rankedTeamSize}, ${workers ? `${workers} Arbeitsprozesse` : 'ein Prozess'})`);
  if (process.env.NODE_ENV === 'production' && !legalInfo().operator) console.warn('[legal] Impressum unvollständig: OPERATOR_NAME, OPERATOR_ADDRESS und OPERATOR_EMAIL setzen (DEPLOYMENT.md)');
  // Abgelaufene Sitzungen und Gastkonten aufräumen: beim Start und alle 6 Stunden
  const purge = () =>
    store
      .purge(new Set(ctx.activeMatches.keys()))
      .then((r) => (r.guests || r.sessions) && console.log(`[db] aufgeräumt: ${r.sessions} abgelaufene Sitzungen, ${r.guests} Gastkonten`))
      .catch((e: unknown) => console.error('[db] Aufräumen fehlgeschlagen', e));
  void purge();
  setInterval(purge, 6 * 3600_000).unref();
  // SIGINT/SIGTERM behandelt Colyseus selbst (gracefullyShutdown: Räume schließen, dann Prozessende).
}

main().catch((e) => {
  console.error('[server] Start fehlgeschlagen:', e);
  process.exit(1);
});
