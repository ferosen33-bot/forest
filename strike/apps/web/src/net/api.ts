/**
 * REST-Client für den Gameserver. Das Sitzungstoken liegt im localStorage (kein Geheimnis des Spiels,
 * nur die eigene Sitzung; wird serverseitig nur gehasht gespeichert und kann per Logout widerrufen werden).
 */

import { desktop } from '../desktop';
import { patientTimeout } from './patience';
import type { Career, CaseDrop, CaseId, Dossier, NightBook, ShiftBook, SocialState, Supply } from '@strike/shared';
import type { AnyMode, PlayWish } from './connection';

const TOKEN_KEY = 'strike.session.v1';

export interface PublicUser {
  id: string;
  name: string;
  guest: boolean;
  /** Konto über Steam: hat kein Passwort */
  steam?: true;
}

export interface MeResponse {
  user: PublicUser;
  /** Es gibt einen Wiederherstellungscode (Gäste und ältere Konten: nein) */
  recovery?: boolean;
  rank: string | null;
  /** Fortschritt zur nächsten Unterstufe (0..1), null in der Platzierung */
  rankProgress?: number | null;
  rankNext?: string | null;
  placement: { played: number; of: number } | null;
  rankedMatches: number;
  abandons: number;
  penalty: { until: number; reason: string } | null;
  /** Chatsperre durch den Betreiber bis (ms) */
  chatBan?: number | null;
  activeMatch: { roomId: string; mode: string; ranked: boolean } | null;
  season?: SeasonInfo;
  /** Endränge vergangener Saisons (neueste zuerst) */
  pastSeasons?: SeasonResult[];
  /** Laufbahn über alle Saisons (Freischaltungen, siehe rewards.ts) */
  career?: Career;
  /** Kistenmarken, Splitter und Stand des Nachschubs */
  supply?: Supply;
  /** Fortschritt in SPERRSTUNDE und LETZTE SCHICHT */
  books?: Books;
}
export interface Books {
  night: NightBook;
  shift: ShiftBook;
  file: Dossier;
}
export interface BookEdit {
  swap?: number;
  tool?: number;
  tier?: number;
  take?: string;
  drop?: string;
  title?: string;
  card?: string;
}

interface Bag {
  supply: Supply;
  items: string[];
}

/** Angaben für Impressum und Datenschutz (Server: legal.ts) */
export interface LegalInfo {
  operator: { name: string; address: string[]; email: string; phone: string } | null;
  hosting: string;
  replayDays: number;
  sessionDays: number;
  guestDays: number;
  backupDays: number;
  errorDays: number;
  voiceHosts: string[];
}

/** Zusammengefasster Fehler (Server: errors.ts) */
export interface AdminError {
  fp: string;
  side: 'client' | 'server';
  kind: string;
  message: string;
  stack: string;
  place: string;
  version: string;
  count: number;
  browsers: Record<string, number>;
  firstAt: number;
  lastAt: number;
}

/** Stand der Sicherungskopien (Server: backup.ts) */
export interface BackupState {
  at: number | null;
  bytes: number;
  count: number;
  days: number;
  free: number;
  problem: string | null;
}

/** Antwort nach Registrieren oder Zurücksetzen: Der Code wird nur dieses eine Mal geliefert */
interface NewAccount {
  token: string;
  user: PublicUser;
  recovery: string;
}

export interface SeasonInfo {
  id: number;
  name: string;
  startedAt: number;
}
export interface SeasonResult {
  season: number;
  name: string;
  rank: string;
  matches: number;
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
  /** LETZTE SCHICHT: Schichtstufe */
  tier?: number;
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
  /** Es gibt eine Aufzeichnung zum Ansehen */
  replay: boolean;
}

/** Änderung an der Freundesliste: Anfrage an einen Namen, sonst die Kennung der Zeile */
export type FriendEdit = { ask: string } | { accept: string } | { drop: string } | { block: string } | { unblock: string } | { invite: string };

/** Basis-URL des Gameservers. Standard: gleicher Host (Vite-Proxy bzw. Produktion hinter einem Reverse-Proxy). */
export function serverBase(): string {
  if (desktop?.server) return desktop.server;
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
  const done = patientTimeout(timeoutMs, () => ctl.abort());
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
    done();
  }
}

const steamTicket = async () => {
  if (!desktop?.steam) throw new Error('Dieses Konto läuft über Steam. Starte dafür die Steam-Fassung.');
  return desktop.ticket().catch(() => {
    throw new Error('Steam hat keinen Schein ausgestellt – ist Steam online?');
  });
};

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
  /** Steam-Fassung: einmaliger Schein von Steam statt Name und Passwort */
  async steam() {
    if (!desktop?.steam) throw new Error('Steam läuft nicht');
    const r = await req<{ token: string; user: PublicUser }>('/api/auth/steam', { ticket: await steamTicket(), name: desktop.steam.name }, 15_000);
    session.set(r.token);
    return r.user;
  },
  async register(name: string, password: string) {
    const r = await req<NewAccount>('/api/auth/register', { name, password });
    session.set(r.token);
    return r;
  },
  /** Passwort vergessen: neues Passwort mit dem Wiederherstellungscode */
  async recover(name: string, code: string, password: string) {
    const r = await req<NewAccount>('/api/auth/recover', { name, code, password });
    session.set(r.token);
    return r;
  },
  changePassword: (old: string, password: string) => req<{ ok: true }>('/api/account/password', { old, password }),
  renewRecovery: (password: string) => req<{ recovery: string }>('/api/account/recovery', { password }),
  accountData: () => req<unknown>('/api/account/data'),
  async deleteAccount(password: string | undefined, steam = false) {
    await req('/api/account/delete', steam ? { ticket: await steamTicket() } : { password });
    session.set(null);
  },
  legal: () => req<LegalInfo>('/api/legal'),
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
  openCase: (id: CaseId) => req<Bag & { drop: CaseDrop }>('/api/cases/open', { case: id }),
  craft: (item: string) => req<Bag>('/api/cases/craft', { item }),
  stats: (mode: 'ranked' | 'casual' | 'zombie') => req<{ mode: string; stats: StatsRow }>(`/api/stats?mode=${mode}`),
  history: () => req<{ history: HistoryRow[] }>('/api/history'),
  /** Aufzeichnung eines eigenen Matches */
  async replay(matchId: string): Promise<Uint8Array> {
    const r = await fetch(`${serverBase()}/api/replays/${encodeURIComponent(matchId)}`, { headers: { Authorization: `Bearer ${session.token() ?? ''}` } }).catch(() => null);
    if (!r) throw new ApiError(0, 'Server nicht erreichbar');
    if (!r.ok) throw new ApiError(r.status, r.status === 404 ? 'Diese Aufzeichnung gibt es nicht mehr' : 'Aufzeichnung konnte nicht geladen werden');
    return new Uint8Array(await r.arrayBuffer());
  },
  leaderboard: () => req<{ season: number; seasonName?: string; seasonStart?: number; entries: { pos: number; name: string; rank: string; matches: number; wins: number }[] }>('/api/leaderboard'),
  /** Auftrag tauschen, Werkzeug oder Schichtstufe wählen */
  editBooks: (e: BookEdit) => req<{ books: Books }>('/api/books', e),
  play: (mode: AnyMode, o: PlayWish) => req<{ reservation: unknown }>('/api/play', { mode, ...o }, 15_000),
  /** Dem Match eines Freundes beitreten (Kennung aus der Freundesliste) */
  playFriend: (friend: string) => req<{ reservation: unknown }>('/api/play', { friend }, 15_000),
  editFriends: (e: FriendEdit) => req<SocialState>('/api/friends', e),
  servers: (mode: AnyMode) => req<{ servers: ServerEntry[] }>(`/api/servers?mode=${mode}`),
};

// ---------------------------------------------------------------- Admin (Prüf-Oberfläche)

export type ReportStatus = 'open' | 'confirmed' | 'dismissed';
export interface AdminReport {
  id: number;
  status: ReportStatus;
  note: string | null;
  reviewedAt: number | null;
  matchId: string;
  reporterId: string | null;
  targetId: string | null;
  targetName: string;
  reason: 'aim' | 'wall' | 'grief' | 'abuse' | 'auto_aim';
  auto: boolean;
  metrics: { score?: number; kills?: number; hsRate?: number | null; reactionMedianMs?: number | null; snapRate?: number | null; blindRate?: number | null; samples?: Record<string, number>; chat?: { at: number; team: boolean; text: string }[] } | null;
  at: number;
}
export interface CalibrationRow {
  threshold: number;
  hits: number;
  falseAlarms: number;
  missed: number;
  precision: number | null;
  recall: number | null;
}

/**
 * Admin-Aufrufe mit dem Betreiber-Token, das der Admin selbst eingibt (nur in sessionStorage dieses Tabs,
 * nicht im Code oder Build – es gibt keine Secrets im Frontend).
 */
async function adminReq<T>(token: string, path: string, body?: unknown): Promise<T> {
  const r = await fetch(serverBase() + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  if (!r) throw new ApiError(0, 'Server nicht erreichbar');
  const data = (await r.json().catch(() => null)) as T & { error?: string };
  if (!r.ok) throw new ApiError(r.status, r.status === 404 ? 'Prüf-Endpunkt nicht vorhanden (ADMIN_TOKEN am Server nicht gesetzt)' : (data?.error ?? `HTTP ${r.status}`));
  return data;
}

export const adminApi = {
  reports: (token: string, status?: ReportStatus) =>
    adminReq<{ reports: AdminReport[]; penalties: Record<string, { until: number; reason: string; count: number } | null>; chatBans: Record<string, number>; flagScore: number }>(token, `/api/admin/reports?limit=500${status ? `&status=${status}` : ''}`),
  review: (token: string, id: number, status: ReportStatus, note: string | null) => adminReq<{ ok: true }>(token, `/api/admin/reports/${id}/review`, { status, note }),
  penalty: (token: string, userId: string, hours: number, reason: string) => adminReq<{ ok: true; count: number }>(token, '/api/admin/penalty', { userId, hours, reason }),
  chatBan: (token: string, userId: string, hours: number) => adminReq<{ ok: true }>(token, '/api/admin/chatban', { userId, hours }),
  /** anstößigen Namen durch „Spieler12345“ ersetzen */
  rename: (token: string, userId: string) => adminReq<{ name: string }>(token, '/api/admin/rename', { userId }),
  errors: (token: string) => adminReq<{ errors: AdminError[]; backup: BackupState | null }>(token, '/api/admin/errors'),
  /** Fehler abhaken; ohne Kennung alle */
  clearErrors: (token: string, fp?: string) => adminReq<{ cleared: number }>(token, '/api/admin/errors/clear', { fp }),
  calibration: (token: string) => adminReq<{ flagScore: number; confirmed: number; dismissed: number; table: CalibrationRow[] }>(token, '/api/admin/calibration'),
  /** Konto eines Spielers, der sich an den Betreiber wendet (Name genau wie im Spiel) */
  newRecovery: (token: string, name: string) => adminReq<{ name: string; recovery: string }>(token, '/api/admin/account/recovery', { name }),
  deleteAccount: (token: string, name: string) => adminReq<{ name: string }>(token, '/api/admin/account/delete', { name }),
  season: (token: string) => adminReq<{ season: SeasonInfo; activeRanked: number; keep: number }>(token, '/api/admin/season'),
  rollover: (token: string, name: string | undefined, force: boolean) =>
    adminReq<{ from: SeasonInfo; to: SeasonInfo; archived: number }>(token, '/api/admin/season/rollover', { name, force }),
};
