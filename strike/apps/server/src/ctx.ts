import { randomBytes } from 'node:crypto';
import { Auth, RateLimiter } from './auth';
import { DodgeTracker } from './matchmaking';
import { TickMetrics } from './metrics';
import type { Store } from './store';

/** Prozessweiter Serverzustand (Store, Auth, Registries). Wird in index.ts bzw. Tests initialisiert. */
export interface ServerContext {
  store: Store;
  auth: Auth;
  /** Geheimnis, mit dem nur der Queue-Raum Ranked-Räume erzeugen kann. */
  internalSecret: string;
  rankedTeamSize: number;
  dodges: DodgeTracker;
  /** userId → roomId laufender Matches (für Reconnect nach komplettem Verbindungsabbruch / Reload). */
  activeMatches: Map<string, { roomId: string; mode: string; ranked: boolean }>;
  chatLimiter: RateLimiter;
  /** Dauer des Reconnect-Fensters in Sekunden. */
  reconnectRanked: number;
  reconnectCasual: number;
  /** Ready-Check-Dauer (s) */
  readyCheckSec: number;
  /** Zeit, bis nicht erschienene Ranked-Spieler als Abbrecher gelten (s) */
  noShowSec: number;
  /** Tick-Zeitmessung je Raum (Lasttest, /api/metrics bei METRICS=1) */
  metrics: TickMetrics;
}

let ctx: ServerContext | null = null;

export function initContext(store: Store, o: Partial<ServerContext> = {}): ServerContext {
  ctx = {
    store,
    auth: new Auth(store),
    internalSecret: randomBytes(24).toString('hex'),
    rankedTeamSize: Math.max(1, Math.min(5, Number(process.env.RANKED_TEAM_SIZE ?? 5) || 5)),
    dodges: new DodgeTracker(),
    activeMatches: new Map(),
    chatLimiter: new RateLimiter(4, 0.6),
    reconnectRanked: 120,
    reconnectCasual: 30,
    readyCheckSec: 15,
    noShowSec: 90,
    metrics: new TickMetrics(),
    ...o,
  };
  return ctx;
}

export function getContext(): ServerContext {
  if (!ctx) throw new Error('ServerContext nicht initialisiert');
  return ctx;
}
