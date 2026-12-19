/**
 * REST-Client für den Gameserver. Das Sitzungstoken liegt im localStorage (kein Geheimnis des Spiels,
 * nur die eigene Sitzung; wird serverseitig nur gehasht gespeichert und kann per Logout widerrufen werden).
 */

const TOKEN_KEY = 'strike.session.v1';

export interface PublicUser {
  id: string;
  name: string;
  guest: boolean;
}

export interface MeResponse {
  user: PublicUser;
  rank: string | null;
  /** Fortschritt zur nächsten Unterstufe (0..1), null in der Platzierung */
  rankProgress?: number | null;
  rankNext?: string | null;
  placement: { played: number; of: number } | null;
  rankedMatches: number;
  abandons: number;
  penalty: { until: number; reason: string } | null;
  activeMatch: { roomId: string; mode: string; ranked: boolean } | null;
}

export interface ServerEntry {
  roomId: string;
  name: string;
  mapId: string;
  mapName: string;
  humans: number;
  bots: number;
  max: number;
  phase: string;
  score: [number, number];
  locked: boolean;
}

export interface StatsRow {
  matches: number;
  wins: number;
  losses: number;
  kills: number;
  deaths: number;
  assists: number;
  hs: number;
  shots: number;
  hits: number;
  damage: number;
  mvps: number;
}

export interface HistoryRow {
  matchId: string;
  mode: string;
  ranked: boolean;
  mapId: string;
  won: boolean;
  draw: boolean;
  score: [number, number];
  team: number;
  kills: number;
  deaths: number;
  assists: number;
  hs: number;
  createdAt: string;
}

/** Basis-URL des Gameservers. Standard: gleicher Host (Vite-Proxy bzw. Produktion hinter einem Reverse-Proxy). */
export function serverBase(): string {
  const env = import.meta.env.VITE_SERVER_URL as string | undefined;
  if (env) return env.replace(/\/$/, '');
  return `${location.protocol}//${location.host}`;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const session = {
  token(): string | null {
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(t: string | null) {
    try {
      if (t) localStorage.setItem(TOKEN_KEY, t);
      else localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignorieren */
    }
  },
};

async function req<T>(path: string, body?: unknown, timeoutMs = 8000): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const t = session.token();
    const r = await fetch(serverBase() + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(t ? { Authorization: `Bearer ${t}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
    });
    let data: unknown = null;
    try {
      data = await r.json();
    } catch {
      /* kein JSON */
    }
    if (!r.ok) throw new ApiError(r.status, (data as { error?: string })?.error ?? `HTTP ${r.status}`);
    return data as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(0, 'Server nicht erreichbar');
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  health: () => req<{ ok: boolean; store: string; version: string }>('/api/health', undefined, 3000),
  config: () => req<{ name: string; version: string; rankedTeamSize: number; bombMaps: { id: string; name: string }[]; zombieMaps: { id: string; name: string }[]; store: string }>('/api/config'),
  async ping(): Promise<number> {
    const t0 = performance.now();
    await req('/api/ping', undefined, 3000);
    return performance.now() - t0;
  },
  async guest(name: string) {
    const r = await req<{ token: string; user: PublicUser }>('/api/auth/guest', { name });
    session.set(r.token);
    return r.user;
  },
  async register(name: string, password: string) {
    const r = await req<{ token: string; user: PublicUser }>('/api/auth/register', { name, password });
    session.set(r.token);
    return r.user;
  },
  async login(name: string, password: string) {
    const r = await req<{ token: string; user: PublicUser }>('/api/auth/login', { name, password });
    session.set(r.token);
    return r.user;
  },
  async logout() {
    try {
      await req('/api/auth/logout', {});
    } finally {
      session.set(null);
    }
  },
  me: () => req<MeResponse>('/api/me'),
  stats: (mode: 'ranked' | 'casual' | 'zombie') => req<{ mode: string; stats: StatsRow }>(`/api/stats?mode=${mode}`),
  history: () => req<{ history: HistoryRow[] }>('/api/history'),
  leaderboard: () => req<{ season: number; entries: { pos: number; name: string; rank: string; matches: number; wins: number }[] }>('/api/leaderboard'),
  servers: (mode: 'zombie' | 'casual') => req<{ servers: ServerEntry[] }>(`/api/servers?mode=${mode}`),
};
