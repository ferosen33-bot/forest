import { randomBytes } from 'node:crypto';
import { Auth, RateLimiter } from './auth';
import { DodgeTracker, type GroupTicket } from './matchmaking';
import { TickMetrics } from './metrics';
import { ErrorLog } from './errors';
import { steamVerifier, type SteamVerify } from './steam';
import { Social } from './social';
import type { Store } from './store';

export interface ActiveMatch {
  roomId: string;
  mode: string;
  ranked: boolean;
}

/** Prozessweiter Serverzustand (Store, Auth, Registries). Wird in index.ts bzw. Tests initialisiert. */
export interface ServerContext {
  store: Store;
  auth: Auth;
  errors: ErrorLog;
  /** Anmeldung aus der Steam-Fassung; null = nicht eingerichtet (STEAM_APP_ID, STEAM_WEB_KEY) */
  steam: SteamVerify | null;
  /** Geheimnis, mit dem nur der Queue-Raum Ranked-Räume erzeugen kann. */
  internalSecret: string;
  rankedTeamSize: number;
  dodges: DodgeTracker;
  /** userId → roomId laufender Matches (für Reconnect nach komplettem Verbindungsabbruch / Reload). */
  activeMatches: Map<string, ActiveMatch>;
  /** laufende gemeinsame Ranked-Suchen (Schein-ID → Schein) */
  tickets: Map<string, GroupTicket>;
  /** userId → Code der Gruppe, in der jemand gerade ist */
  groups: Map<string, string>;
  /** Freundesliste: Online-Status und Einladungen */
  social: Social;
  /** So lange (s) bleibt ein Gruppenplatz nach einem Verbindungsabbruch frei */
  groupReconnect: number;
  chatLimiter: RateLimiter;
  /** Dauer des Reconnect-Fensters in Sekunden. */
  reconnectRanked: number;
  reconnectCasual: number;
  /**
   * So viele Bytes darf der Server senden, ohne vom Client etwas zu hören; danach pausieren Snapshots, Ereignisse und
   * Spielerliste, bis er sich wieder meldet. Grund (gemessen mit Chromium): Steht der Hauptthread der Seite still – etwa
   * beim Laden einer Map –, holt der Browser nur noch rund 128 KB vom Socket ab. Alles dahinter bleibt liegen, auch die
   * Pings, und der Server trennt nach 15–20 s einen Spieler, dessen Leitung in Ordnung ist. Bleiben wir deutlich darunter,
   * beantwortet der Browser die Pings weiter, egal wie lange das Laden dauert.
   */
  unreadMax: number;
  /** So lange (s) darf eine Seite ohne Lebenszeichen im Match bleiben, bevor der Server sie als getrennt behandelt */
  stallMax: number;
  /** Ready-Check-Dauer (s) */
  readyCheckSec: number;
  /** Zeit, bis nicht erschienene Ranked-Spieler als Abbrecher gelten (s) */
  noShowSec: number;
  /** So lange (s) darf ein lebender Spieler ohne Eingabe bleiben; wer seit dem Beitritt noch nichts getan hat (lädt vielleicht noch), länger */
  idleMax: number;
  idleMaxLoading: number;
  /** Basis: so lange darf man reglos bleiben (s) */
  idleMaxHub: number;
  /** Pausen (ms) zwischen den Versuchen, ein Ergebnis zu speichern: bevor die Spieler es sehen und danach im Hintergrund */
  saveRetry: { quick: number[]; slow: number[] };
  /** Tick-Zeitmessung je Raum (Lasttest, /api/metrics bei METRICS=1) */
  metrics: TickMetrics;
}

let ctx: ServerContext | null = null;

export function initContext(store: Store, o: Partial<ServerContext> = {}): ServerContext {
  ctx = {
    store,
    auth: new Auth(store),
    errors: new ErrorLog(store),
    steam: steamVerifier(),
    internalSecret: randomBytes(24).toString('hex'),
    rankedTeamSize: Math.max(1, Math.min(5, Number(process.env.RANKED_TEAM_SIZE ?? 5) || 5)),
    dodges: new DodgeTracker(),
    activeMatches: new Map(),
    tickets: new Map(),
    groups: new Map(),
    social: new Social(getContext),
    groupReconnect: 120,
    chatLimiter: new RateLimiter(4, 0.6),
    reconnectRanked: 120,
    reconnectCasual: 30,
    unreadMax: 64 * 1024,
    stallMax: 180,
    readyCheckSec: 15,
    noShowSec: 90,
    idleMax: 80,
    idleMaxLoading: 180,
    idleMaxHub: 1800,
    saveRetry: { quick: [500, 1500, 3000], slow: [10_000, 20_000, 30_000, 60_000, 120_000, 300_000] },
    metrics: new TickMetrics(),
    ...o,
  };
  return ctx;
}

export function getContext(): ServerContext {
  if (!ctx) throw new Error('ServerContext nicht initialisiert');
  return ctx;
}
