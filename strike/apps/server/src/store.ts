import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { addSupply, craftItem, emptyCareer, matchWon, newSupply, openCase, parseRank, RATING, rankIndex, rankInfo, readDossier, softResetMmr, withDossier, type Career, type CaseDrop, type CaseId, type FileTally, type LinkState, type MatchResult, type RandomInt, type Supply } from '@strike/shared';
import { relate, type Counts, type Link, type LinkAct } from './friends';
import { editBooks, readBooks, settleBooks, type BookEdit, type Books, type Settle, type Settled } from './books';

export interface SeasonInfo {
  id: number;
  name: string;
  startedAt: string;
}
export interface SeasonResult {
  season: number;
  name: string;
  rank: string;
  matches: number;
}
export interface RolloverResult {
  from: SeasonInfo;
  to: SeasonInfo;
  /** Spieler mit Ranked-Spielen in der alten Saison (Endstand archiviert, MMR zurückgesetzt) */
  archived: number;
}

export interface User {
  id: string;
  name: string;
  guest: boolean;
  mmr: number;
  rankedMatches: number;
  abandons: number;
  passHash: string | null;
  /** Hash des Wiederherstellungscodes; null = es gibt keinen (Gast, älteres Konto) */
  recoveryHash: string | null;
  /** Konto aus der Steam-Fassung (ohne Passwort); null = Passwort oder Gast */
  steamId: string | null;
  /** Chatsperre bis (ms), null = nie gesperrt */
  chatUntil: number | null;
}

/** Steht statt des Namens in gespeicherten Matches, wenn das Konto gelöscht wurde */
export const GONE = 'Gelöscht';

const NO_ACCOUNT = 'Dieses Konto gibt es nicht (mehr)';
const LINK_TEXT: Record<LinkState, string> = { friend: 'befreundet', out: 'Anfrage gestellt', in: 'Anfrage erhalten', blocked: 'blockiert' };
const linkData = (ls: readonly Link[]) => ls.map((l) => ({ name: l.name, stand: LINK_TEXT[l.state], seit: new Date(l.at).toISOString() }));

/** Alles, was zu einem Konto gespeichert ist (Auskunft, „Meine Daten herunterladen“) */
export interface UserData {
  konto: { name: string; gast: boolean; erstellt: string; mmr: number; rankedMatches: number; abgebrocheneMatches: number; wiederherstellungscode: boolean; steamId: string | null };
  sitzungen: { gueltigBis: string }[];
  sperre: { bis: string; grund: string; anzahl: number } | null;
  chatsperre: string | null;
  saisons: { saison: number; name: string; rang: string; matches: number }[];
  matches: HistoryRow[];
  /** Nachschub, gefundene Gegenstände und geöffnete Kisten */
  ausruestung: { nachschub: Supply; gegenstaende: { id: string; seit: string }[]; kisten: { kiste: string; gegenstand: string; doppelt: boolean; zeit: string }[] };
  /** Buch der Nächte und Schichtbuch (SPERRSTUNDE, LETZTE SCHICHT) */
  fortschritt: Books;
  /** Freunde, offene Anfragen und blockierte Konten */
  freundesliste: { name: string; stand: string; seit: string }[];
  /** Meldungen dieses Kontos über andere (ohne deren Namen) und Zahl der Meldungen über dieses Konto */
  meldungen: { abgegeben: { match: string; grund: string; zeit: string }[]; erhalten: number };
}

export interface PlayerStatsRow {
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
  mmrDelta: number | null;
  createdAt: string;
  /** Es gibt eine Aufzeichnung zum Ansehen */
  replay: boolean;
}

/** Chatzeilen, die an einer Meldung wegen Beleidigung hängen, werden so lange aufgehoben */
export const REPORT_CHAT_DAYS = 90;

/** So lange bleibt die Zufalls-ID eines gelöschten Kontos vermerkt (länger als jede Sicherungskopie, siehe deploy/sicherung.sh) */
export const DELETED_DAYS = 120;

/** Ein Fehler, der so lange nicht mehr vorkam, wird vergessen; mehr als so viele verschiedene werden nicht aufgehoben */
export const ERROR_DAYS = 30;
export const ERROR_MAX = 300;

/** Fehler des Spiels oder des Servers, schon bereinigt (errors.ts) */
export interface ErrorEntry {
  /** Kennung: gleich bei gleichem Fehler */
  fp: string;
  side: 'client' | 'server';
  kind: string;
  message: string;
  stack: string;
  /** Bildschirm bzw. Modus und Map */
  place: string;
  version: string;
  browser: string | null;
}

export interface ErrorRow extends Omit<ErrorEntry, 'browser'> {
  count: number;
  browsers: Record<string, number>;
  firstAt: number;
  lastAt: number;
}

/** So lange und so viel wird aufgehoben; danach fallen die ältesten Aufzeichnungen weg */
export const replayLimits = () => ({ days: Number(process.env.REPLAY_DAYS) || 30, bytes: (Number(process.env.REPLAY_MAX_MB) || 2000) * 1e6 });

export interface Inventory {
  supply: Supply;
  items: string[];
}

export interface SavedPlayer {
  /** Nachschub für dieses Match (supplyGain) */
  supply?: number;
  userId?: string;
  mmrBefore?: number;
  mmrDelta?: number;
}

export type ReportReason = 'aim' | 'wall' | 'grief' | 'abuse' | 'auto_aim';
export type ReportStatus = 'open' | 'confirmed' | 'dismissed';
export interface ReportRow {
  /** vom Speicher vergeben */
  id?: number;
  /** Prüfstatus (Standard offen) */
  status?: ReportStatus;
  note?: string | null;
  reviewedAt?: number | null;
  matchId: string;
  reporterId: string | null;
  targetId: string | null;
  targetName: string;
  reason: ReportReason;
  auto: boolean;
  metrics: unknown;
  at: number;
}

/** Persistenzschicht: PostgreSQL in Produktion, In-Memory für lokale Entwicklung ohne Datenbank. */
export interface Store {
  readonly kind: 'postgres' | 'memory';
  init(): Promise<void>;
  createUser(name: string, passHash: string | null, guest: boolean, recoveryHash?: string | null, steamId?: string | null): Promise<User>;
  userBySteam(steamId: string): Promise<User | null>;
  userByName(name: string): Promise<User | null>;
  userById(id: string): Promise<User | null>;
  /** Konto, das der Betreiber umbenannt hat, über den alten Namen finden */
  userByFormerName(name: string): Promise<User | null>;
  /** Namen ändern (Betreiber), auch in gespeicherten Matches und Meldungen; false = Name vergeben oder Konto fehlt */
  rename(userId: string, name: string): Promise<boolean>;
  /** Text- und Sprachchat sperren (Vergangenheit = aufheben); false, wenn es das Konto nicht gibt */
  setChatBan(userId: string, until: number): Promise<boolean>;
  /** Laufende Chatsperren unter diesen Konten */
  chatBans(userIds: string[]): Promise<{ id: string; until: number }[]>;
  createSession(tokenHash: string, userId: string, ttlSec: number): Promise<void>;
  sessionUser(tokenHash: string): Promise<User | null>;
  deleteSession(tokenHash: string): Promise<void>;
  /** Alle Sitzungen eines Kontos beenden, auf Wunsch bis auf eine */
  deleteSessions(userId: string, except?: string): Promise<void>;
  setPassword(userId: string, passHash: string): Promise<void>;
  setRecovery(userId: string, hash: string | null): Promise<void>;
  /**
   * Konto endgültig löschen: Zugang, Sitzungen, Sperren, Saisonstände, Meldungen über das Konto und Aufzeichnungen seiner
   * Matches. Matches selbst bleiben für die Statistik der anderen, dort steht nur noch GONE statt des Namens.
   */
  deleteUser(userId: string): Promise<boolean>;
  /** Alles zu einem Konto (Auskunft) */
  userData(userId: string): Promise<UserData | null>;
  /** Abgelaufene Sitzungen, alte Aufzeichnungen und Gastkonten ohne gültige Sitzung entfernen; `busy` = Konten in laufenden Matches */
  purge(busy: Set<string>): Promise<{ sessions: number; guests: number }>;
  saveMatch(r: MatchResult, extra: Map<number, SavedPlayer>, log: unknown): Promise<void>;
  /** Statistik einer Saison (Standard: laufende) */
  stats(userId: string, mode: 'ranked' | 'casual' | 'zombie', season?: number): Promise<PlayerStatsRow>;
  /** Laufbahn über alle Saisons und Modi (Grundlage für Freischaltungen); abgebrochene Matches zählen nicht */
  career(userId: string): Promise<Career>;
  inventory(userId: string): Promise<Inventory>;
  /** Kiste mit einer Marke öffnen; null = keine Marke. Gleichzeitige Aufrufe eines Kontos laufen nacheinander */
  openCase(userId: string, id: CaseId, rnd: RandomInt): Promise<(Inventory & { drop: CaseDrop }) | null>;
  /** Gegenstand aus Splittern bauen; null = zu wenige oder schon vorhanden */
  craft(userId: string, item: string): Promise<Inventory | null>;
  /** Akte und Fortschritt in SPERRSTUNDE und LETZTE SCHICHT (wird beim ersten Mal angelegt) */
  books(userId: string): Promise<Books>;
  editBooks(userId: string, e: BookEdit): Promise<Books>;
  /** Runde abrechnen: Bücher fortschreiben, Kistenmarken und Splitter gutschreiben; null = für dieses Match schon geschehen oder Konto weg */
  settle(userId: string, matchId: string, s: Settle | null, t: FileTally | null): Promise<Settled | null>;
  /** Freunde, Anfragen und Sperrliste eines Kontos, nach Namen */
  links(userId: string): Promise<Link[]>;
  /** Anfragen, annehmen, beenden, blockieren (Regeln: friends.ts); gibt bei einem Hindernis den Grund zurück */
  relate(userId: string, other: string, act: LinkAct): Promise<string | null>;
  history(userId: string, limit: number): Promise<HistoryRow[]>;
  /** Aufzeichnung zu einem gespeicherten Match ablegen; räumt dabei alte weg */
  saveReplay(matchId: string, file: Uint8Array): Promise<void>;
  /** Aufzeichnung, nur für Spieler, die in diesem Match dabei waren */
  replay(matchId: string, userId: string): Promise<Uint8Array | null>;
  leaderboard(limit: number): Promise<{ name: string; mmr: number; matches: number; wins: number }[]>;
  getPenalty(userId: string): Promise<{ until: number; reason: string; count: number } | null>;
  setPenalty(userId: string, until: number, reason: string): Promise<number>;
  recordAbandon(userId: string): Promise<void>;
  /** Fehler festhalten; ein bekannter zählt nur hoch (Stelle, Verlauf und Fassung sind die des letzten Auftretens) */
  saveError(e: ErrorEntry): Promise<void>;
  /** Fehler, zuletzt aufgetretene zuerst */
  errors(): Promise<ErrorRow[]>;
  /** Einen Fehler abhaken; ohne Kennung alle */
  clearErrors(fp?: string): Promise<number>;
  saveReport(r: ReportRow): Promise<void>;
  /** Neueste Meldungen zuerst (Prüfung durch Betreiber) */
  /** Neueste Meldungen, optional nur mit einem Prüfstatus */
  reports(limit: number, status?: ReportStatus): Promise<ReportRow[]>;
  /** Prüfstatus setzen; false, wenn es die Meldung nicht gibt */
  reviewReport(id: number, status: ReportStatus, note: string | null): Promise<boolean>;
  /** Laufende Saison */
  season(): Promise<SeasonInfo>;
  /** Endränge eines Spielers in vergangenen Saisons (neueste zuerst) */
  seasonResults(userId: string): Promise<SeasonResult[]>;
  /** Saisonwechsel: Endstände archivieren, MMR weich zurücksetzen, Platzierung neu, neue Saison beginnen */
  rolloverSeason(name?: string): Promise<RolloverResult>;
}

/** Gastkonten bleiben mindestens so lange (s), auch wenn die Sitzung schon beendet wurde */
const GUEST_GRACE = 60 * 60 * 24;

const emptyStats = (): PlayerStatsRow => ({ matches: 0, wins: 0, losses: 0, kills: 0, deaths: 0, assists: 0, hs: 0, shots: 0, hits: 0, damage: 0, mvps: 0 });

const modeFilter = (mode: 'ranked' | 'casual' | 'zombie') => (m: { mode: string; ranked: boolean }) =>
  mode === 'ranked' ? m.ranked : mode === 'casual' ? !m.ranked && m.mode === 'casual' : m.mode === 'zombie';

/** Saison-Anteile der Laufbahn aus den archivierten Endrängen */
function seasonCareer(rows: SeasonResult[]) {
  const done = rows.filter((r) => r.matches >= RATING.placementMatches);
  return { seasons: done.length, bestSeason: Math.max(-1, ...done.map((r) => parseRank(r.rank))) };
}

// ---------------------------------------------------------------- Memory

interface MemMatch extends MatchResult {
  season: number;
  createdAt: string;
}

export class MemoryStore implements Store {
  readonly kind = 'memory' as const;
  private users = new Map<string, User>();
  private sessions = new Map<string, { userId: string; expires: number }>();
  private matches: { m: MemMatch; extra: Map<number, SavedPlayer> }[] = [];
  private penalties = new Map<string, { until: number; reason: string; count: number }>();
  private seasons: SeasonInfo[] = [{ id: 1, name: 'Saison 1', startedAt: new Date().toISOString() }];
  private results: (SeasonResult & { userId: string; mmr: number })[] = [];
  async init() {}
  async season() {
    return { ...this.seasons[this.seasons.length - 1] };
  }
  async seasonResults(userId: string) {
    return this.results
      .filter((r) => r.userId === userId)
      .sort((a, b) => b.season - a.season)
      .map(({ season, name, rank, matches }) => ({ season, name, rank, matches }));
  }
  async rolloverSeason(name?: string) {
    const from = await this.season();
    let archived = 0;
    for (const u of this.users.values()) {
      if (u.guest || u.rankedMatches === 0) continue;
      this.results.push({ userId: u.id, season: from.id, name: from.name, rank: rankInfo(u.mmr, u.rankedMatches).name, matches: u.rankedMatches, mmr: u.mmr });
      u.mmr = softResetMmr(u.mmr);
      u.rankedMatches = 0;
      archived++;
    }
    const to: SeasonInfo = { id: from.id + 1, name: name?.trim() || `Saison ${from.id + 1}`, startedAt: new Date().toISOString() };
    this.seasons.push(to);
    return { from, to: { ...to }, archived };
  }
  private created = new Map<string, number>();
  async createUser(name: string, passHash: string | null, guest: boolean, recoveryHash: string | null = null, steamId: string | null = null) {
    if ((await this.userByName(name)) || (steamId && (await this.userBySteam(steamId)))) throw new Error('Name bereits vergeben');
    const u: User = { id: randomUUID(), name, guest, mmr: RATING.start, rankedMatches: 0, abandons: 0, passHash, recoveryHash, steamId, chatUntil: null };
    this.created.set(u.id, Date.now());
    this.users.set(u.id, u);
    return { ...u };
  }
  async userByName(name: string) {
    for (const u of this.users.values()) if (u.name.toLowerCase() === name.toLowerCase()) return { ...u };
    return null;
  }
  async userBySteam(steamId: string) {
    for (const u of this.users.values()) if (u.steamId === steamId) return { ...u };
    return null;
  }
  async userById(id: string) {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }
  private former = new Map<string, string>();
  async userByFormerName(name: string) {
    const id = this.former.get(name.toLowerCase());
    return id ? this.userById(id) : null;
  }
  async rename(userId: string, name: string) {
    const u = this.users.get(userId);
    if (!u || (await this.userByName(name))) return false;
    this.former.set(u.name.toLowerCase(), userId);
    u.name = name;
    for (const { m, extra } of this.matches) for (const p of m.players) if (extra.get(p.id)?.userId === userId) p.name = name;
    for (const r of this.reportRows) if (r.targetId === userId) r.targetName = name;
    return true;
  }
  async setChatBan(userId: string, until: number) {
    const u = this.users.get(userId);
    if (u) u.chatUntil = until;
    return !!u;
  }
  async chatBans(userIds: string[]) {
    return userIds.flatMap((id) => {
      const until = this.users.get(id)?.chatUntil ?? 0;
      return until > Date.now() ? [{ id, until }] : [];
    });
  }
  async createSession(tokenHash: string, userId: string, ttlSec: number) {
    this.sessions.set(tokenHash, { userId, expires: Date.now() + ttlSec * 1000 });
  }
  async sessionUser(tokenHash: string) {
    const s = this.sessions.get(tokenHash);
    if (!s || s.expires < Date.now()) return null;
    return this.userById(s.userId);
  }
  async deleteSession(tokenHash: string) {
    this.sessions.delete(tokenHash);
  }
  async deleteSessions(userId: string, except?: string) {
    for (const [h, s] of this.sessions) if (s.userId === userId && h !== except) this.sessions.delete(h);
  }
  async setPassword(userId: string, passHash: string) {
    const u = this.users.get(userId);
    if (u) u.passHash = passHash;
  }
  async setRecovery(userId: string, hash: string | null) {
    const u = this.users.get(userId);
    if (u) u.recoveryHash = hash;
  }
  /** Name und Zuordnung aus gespeicherten Matches nehmen */
  private forget(userId: string) {
    for (const { m, extra } of this.matches)
      for (const p of m.players) {
        if (extra.get(p.id)?.userId !== userId) continue;
        extra.delete(p.id);
        p.name = GONE;
      }
    this.users.delete(userId);
    this.created.delete(userId);
    this.penalties.delete(userId);
    this.bags.delete(userId);
    this.bookRows.delete(userId);
    this.linkRows = this.linkRows.filter((l) => l.userId !== userId && l.other !== userId);
    for (const [n, id] of this.former) if (id === userId) this.former.delete(n);
    this.results = this.results.filter((r) => r.userId !== userId);
    this.reportRows = this.reportRows.filter((r) => r.targetId !== userId);
    for (const r of this.reportRows) if (r.reporterId === userId) r.reporterId = null;
  }
  async deleteUser(userId: string) {
    if (!this.users.has(userId)) return false;
    await this.deleteSessions(userId);
    for (const { m, extra } of this.matches) if ([...extra.values()].some((e) => e.userId === userId)) this.replays.delete(m.matchId);
    this.forget(userId);
    return true;
  }
  async userData(userId: string): Promise<UserData | null> {
    const u = this.users.get(userId);
    if (!u) return null;
    const pen = this.penalties.get(userId);
    return {
      konto: { name: u.name, gast: u.guest, erstellt: new Date(this.created.get(userId) ?? 0).toISOString(), mmr: u.mmr, rankedMatches: u.rankedMatches, abgebrocheneMatches: u.abandons, wiederherstellungscode: !!u.recoveryHash, steamId: u.steamId },
      sitzungen: [...this.sessions.values()].filter((s) => s.userId === userId).map((s) => ({ gueltigBis: new Date(s.expires).toISOString() })),
      sperre: pen ? { bis: new Date(pen.until).toISOString(), grund: pen.reason, anzahl: pen.count } : null,
      chatsperre: u.chatUntil ? new Date(u.chatUntil).toISOString() : null,
      saisons: (await this.seasonResults(userId)).map((s) => ({ saison: s.season, name: s.name, rang: s.rank, matches: s.matches })),
      matches: await this.history(userId, Infinity),
      ausruestung: {
        nachschub: this.bag(userId).supply,
        gegenstaende: [...this.bag(userId).items].map(([id, at]) => ({ id, seit: new Date(at).toISOString() })),
        kisten: this.bag(userId).log.map((l) => ({ kiste: l.id, gegenstand: l.item, doppelt: l.dup, zeit: new Date(l.at).toISOString() })),
      },
      fortschritt: await this.books(userId),
      freundesliste: linkData(await this.links(userId)),
      meldungen: {
        abgegeben: this.reportRows.filter((r) => r.reporterId === userId).map((r) => ({ match: r.matchId, grund: r.reason, zeit: new Date(r.at).toISOString() })),
        erhalten: this.reportRows.filter((r) => r.targetId === userId).length,
      },
    };
  }
  async purge(busy: Set<string>) {
    const now = Date.now();
    let sessions = 0,
      guests = 0;
    for (const [h, s] of this.sessions) if (s.expires < now) sessions += +this.sessions.delete(h);
    for (const { m } of this.matches) if (Date.parse(m.createdAt) < now - replayLimits().days * 86_400_000) this.replays.delete(m.matchId);
    for (const r of this.reportRows) if (r.at < now - REPORT_CHAT_DAYS * 86_400_000 && r.metrics && typeof r.metrics === 'object') delete (r.metrics as { chat?: unknown }).chat;
    for (const [fp, e] of this.errorRows) if (e.lastAt < now - ERROR_DAYS * 86_400_000) this.errorRows.delete(fp);
    const active = new Set([...this.sessions.values()].map((s) => s.userId));
    for (const u of [...this.users.values()]) {
      if (!u.guest || active.has(u.id) || busy.has(u.id) || now - (this.created.get(u.id) ?? 0) < GUEST_GRACE * 1000) continue;
      this.forget(u.id);
      guests++;
    }
    return { sessions, guests };
  }
  async saveMatch(r: MatchResult, all: Map<number, SavedPlayer>) {
    // Wer sein Konto während des Matches gelöscht hat, steht nur noch als GONE darin
    const gone = (id: number) => !!all.get(id)?.userId && !this.users.has(all.get(id)!.userId!);
    const extra = new Map([...all].filter(([id]) => !gone(id)));
    this.matches.push({ m: { ...r, players: r.players.map((p) => ({ ...p, ...(gone(p.id) && { name: GONE }) })), season: (await this.season()).id, createdAt: new Date().toISOString() }, extra });
    for (const p of r.players) {
      const e = extra.get(p.id);
      if (!e?.userId) continue;
      const u = this.users.get(e.userId);
      if (u && e.supply) this.bag(u.id).supply = addSupply(this.bag(u.id).supply, e.supply);
      if (u && r.ranked) {
        u.mmr += e.mmrDelta ?? 0;
        u.rankedMatches++;
      }
    }
  }
  async stats(userId: string, mode: 'ranked' | 'casual' | 'zombie', season?: number) {
    season ??= (await this.season()).id;
    const s = emptyStats();
    for (const { m, extra } of this.matches) {
      if (m.season !== season || !modeFilter(mode)(m)) continue;
      for (const p of m.players) {
        if (extra.get(p.id)?.userId !== userId) continue;
        s.matches++;
        if (matchWon(m, p)) s.wins++;
        else if (m.winner !== 0) s.losses++;
        s.kills += p.kills;
        s.deaths += p.deaths;
        s.assists += p.assists;
        s.hs += p.hs;
        s.shots += p.shots;
        s.hits += p.hits;
        s.damage += p.damage;
        s.mvps += p.mvps;
      }
    }
    return s;
  }
  async career(userId: string) {
    const c: Career = { ...emptyCareer(), ...seasonCareer(await this.seasonResults(userId)), items: [...this.bag(userId).items.keys()] };
    const placed = new Map<number, number>();
    for (const { m, extra } of this.matches)
      for (const p of m.players) {
        const e = extra.get(p.id);
        if (p.bot || e?.userId !== userId) continue;
        if (m.ranked) {
          const n = (placed.get(m.season) ?? 0) + 1;
          placed.set(m.season, n);
          if (n >= RATING.placementMatches && e.mmrBefore !== undefined) c.peak = Math.max(c.peak, rankIndex(e.mmrBefore + (e.mmrDelta ?? 0)));
        }
        if (p.abandoned) continue;
        const won = matchWon(m, p);
        c.matches++;
        c.wins += +won;
        c.zeWins += +(won && m.mode === 'zombie');
        c.kills += p.kills;
        c.hs += p.hs;
        c.mvps += p.mvps;
      }
    return withDossier(c, this.bookRow(userId).file);
  }
  private bookRows = new Map<string, Books & { last?: string }>();
  private bookRow(userId: string) {
    let b = this.bookRows.get(userId);
    if (!b) {
      b = readBooks();
      if (this.users.has(userId)) this.bookRows.set(userId, b);
    }
    return b;
  }
  async books(userId: string): Promise<Books> {
    const { night, shift, file } = this.bookRow(userId);
    return { night, shift, file };
  }
  async editBooks(userId: string, e: BookEdit) {
    Object.assign(this.bookRow(userId), editBooks(this.bookRow(userId), e));
    return this.books(userId);
  }
  private linkRows: { id: string; userId: string; other: string; state: LinkState; at: number }[] = [];
  async links(userId: string): Promise<Link[]> {
    return this.linkRows
      .filter((l) => l.userId === userId)
      .map((l) => {
        const u = this.users.get(l.other)!;
        return { id: l.id, userId: l.other, name: u.name, mmr: u.mmr, rankedMatches: u.rankedMatches, state: l.state, at: l.at };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  async relate(userId: string, other: string, act: LinkAct) {
    if (userId === other || !this.users.has(userId) || !this.users.has(other)) return NO_ACCOUNT;
    const row = (a: string, b: string) => this.linkRows.find((l) => l.userId === a && l.other === b);
    const count = (id: string) => this.linkRows.filter((l) => l.userId === id).reduce<Counts>((n, l) => ({ ...n, [l.state]: (n[l.state] ?? 0) + 1 }), {});
    const r = relate(row(userId, other)?.state, row(other, userId)?.state, act, count(userId), count(other));
    if ('error' in r) return r.error;
    for (const [a, b, state] of [[userId, other, r.mine], [other, userId, r.theirs]] as const) {
      const old = row(a, b);
      if (!state) this.linkRows = this.linkRows.filter((l) => l !== old);
      else if (!old) this.linkRows.push({ id: randomUUID(), userId: a, other: b, state, at: Date.now() });
      else if (old.state !== state) Object.assign(old, { state, at: Date.now() });
    }
    return null;
  }
  async settle(userId: string, matchId: string, s: Settle | null, t: FileTally | null) {
    const row = this.bookRow(userId);
    if (!this.users.has(userId) || row.last === matchId) return null;
    const r = settleBooks({ night: row.night, shift: row.shift, file: row.file }, s, t);
    Object.assign(row, r.books, { last: matchId });
    const bag = this.bag(userId);
    bag.supply = { ...bag.supply, tokens: bag.supply.tokens + r.tokens, shards: bag.supply.shards + r.shards };
    return r;
  }
  private bags = new Map<string, { supply: Supply; items: Map<string, number>; log: { id: CaseId; item: string; dup: boolean; at: number }[] }>();
  private bag(userId: string) {
    let b = this.bags.get(userId);
    if (!b) {
      b = { supply: newSupply(), items: new Map(), log: [] };
      if (this.users.has(userId)) this.bags.set(userId, b);
    }
    return b;
  }
  async inventory(userId: string) {
    const b = this.bag(userId);
    return { supply: b.supply, items: [...b.items.keys()] };
  }
  async openCase(userId: string, id: CaseId, rnd: RandomInt) {
    const b = this.bag(userId);
    const r = openCase(b.supply, new Set(b.items.keys()), id, rnd);
    if (!r) return null;
    b.supply = r.supply;
    if (!r.drop.dup) b.items.set(r.drop.item, Date.now());
    b.log.push({ id, item: r.drop.item, dup: r.drop.dup, at: Date.now() });
    return { drop: r.drop, ...(await this.inventory(userId)) };
  }
  async craft(userId: string, item: string) {
    const b = this.bag(userId);
    const s = craftItem(b.supply, new Set(b.items.keys()), item);
    if (!s) return null;
    b.supply = s;
    b.items.set(item, Date.now());
    return this.inventory(userId);
  }
  async history(userId: string, limit: number) {
    const out: HistoryRow[] = [];
    for (const { m, extra } of [...this.matches].reverse()) {
      const p = m.players.find((x) => extra.get(x.id)?.userId === userId);
      if (!p) continue;
      out.push({
        matchId: m.matchId,
        mode: m.mode,
        ranked: m.ranked,
        mapId: m.mapId,
        won: matchWon(m, p),
        draw: m.winner === 0 && m.mode !== 'curfew',
        score: m.score,
        team: p.team,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        hs: p.hs,
        mmrDelta: extra.get(p.id)?.mmrDelta ?? null,
        createdAt: m.createdAt,
        replay: this.replays.has(m.matchId),
      });
      if (out.length >= limit) break;
    }
    return out;
  }
  private replays = new Map<string, Uint8Array>();
  async saveReplay(matchId: string, file: Uint8Array) {
    // Mitspieler hat sein Konto inzwischen gelöscht: Sein Name stünde noch in der Aufzeichnung
    if (this.matches.some(({ m, extra }) => m.matchId === matchId && m.players.some((p) => !p.bot && p.name === GONE && !extra.has(p.id)))) return;
    this.replays.set(matchId, file);
    // Entwicklung ohne Datenbank: nur die letzten im Speicher halten
    for (const id of [...this.replays.keys()].slice(0, -10)) this.replays.delete(id);
  }
  async replay(matchId: string, userId: string) {
    const x = this.matches.find((r) => r.m.matchId === matchId);
    return x && [...x.extra.values()].some((e) => e.userId === userId) ? (this.replays.get(matchId) ?? null) : null;
  }
  async leaderboard(limit: number) {
    return [...this.users.values()]
      .filter((u) => !u.guest && u.rankedMatches >= RATING.placementMatches)
      .sort((a, b) => b.mmr - a.mmr)
      .slice(0, limit)
      .map((u) => ({ name: u.name, mmr: u.mmr, matches: u.rankedMatches, wins: 0 }));
  }
  async getPenalty(userId: string) {
    const p = this.penalties.get(userId);
    return p ? { ...p } : null;
  }
  async setPenalty(userId: string, until: number, reason: string) {
    if (!this.users.has(userId)) return 0;
    const prev = this.penalties.get(userId);
    const count = (prev?.count ?? 0) + 1;
    this.penalties.set(userId, { until, reason, count });
    return count;
  }
  async recordAbandon(userId: string) {
    const u = this.users.get(userId);
    if (u) u.abandons++;
  }
  private reportRows: ReportRow[] = [];
  private reportSeq = 0;
  private errorRows = new Map<string, ErrorRow>();
  async saveError({ browser, ...e }: ErrorEntry) {
    const now = Date.now();
    const old = this.errorRows.get(e.fp);
    const browsers = { ...old?.browsers };
    if (browser && (browser in browsers || Object.keys(browsers).length < 12)) browsers[browser] = (browsers[browser] ?? 0) + 1;
    this.errorRows.delete(e.fp); // neu einfügen: Die Reihenfolge ist die des letzten Auftretens
    this.errorRows.set(e.fp, { ...e, browsers, count: (old?.count ?? 0) + 1, firstAt: old?.firstAt ?? now, lastAt: now });
    if (this.errorRows.size > ERROR_MAX) this.errorRows.delete(this.errorRows.keys().next().value!);
  }
  async errors() {
    return [...this.errorRows.values()].reverse();
  }
  async clearErrors(fp?: string) {
    if (fp) return +this.errorRows.delete(fp);
    const n = this.errorRows.size;
    this.errorRows.clear();
    return n;
  }
  async saveReport(r: ReportRow) {
    if (r.targetId && !this.users.has(r.targetId)) return;
    this.reportRows.push({ ...r, id: ++this.reportSeq, status: 'open', note: null, reviewedAt: null });
    if (this.reportRows.length > 5000) this.reportRows.shift();
  }
  async reports(limit: number, status?: ReportStatus) {
    const rows = status ? this.reportRows.filter((r) => r.status === status) : this.reportRows;
    return rows.slice(-limit).reverse().map((r) => ({ ...r }));
  }
  async reviewReport(id: number, status: ReportStatus, note: string | null) {
    const r = this.reportRows.find((x) => x.id === id);
    if (!r) return false;
    r.status = status;
    r.note = note;
    r.reviewedAt = status === 'open' ? null : Date.now();
    return true;
  }
}

// ---------------------------------------------------------------- Postgres

export class PgStore implements Store {
  readonly kind = 'postgres' as const;
  private pool: pg.Pool;
  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 5000 });
    // Startet die Datenbank neu, melden alle offenen Verbindungen einen Fehler. Ohne Abnehmer beendet Node dann den ganzen
    // Server samt laufenden Matches; so verbindet sich die nächste Abfrage einfach neu.
    this.pool.on('error', (e) => console.error('[db] Verbindung verloren:', e.message));
    this.pool.on('connect', (c) => c.on('error', () => {})); // gerade verliehene Verbindungen; ihre Abfrage scheitert ohnehin
  }

  async init() {
    await migrate(this.pool);
  }

  async season(): Promise<SeasonInfo> {
    const r = await this.pool.query('SELECT id, name, started_at FROM seasons WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1');
    const x = r.rows[0];
    if (!x) throw new Error('Keine laufende Saison (Migration 004 fehlt?)');
    return { id: x.id, name: x.name, startedAt: new Date(x.started_at).toISOString() };
  }

  async seasonResults(userId: string) {
    const r = await this.pool.query(
      'SELECT sr.season, s.name, sr.rank, sr.ranked_matches FROM season_results sr JOIN seasons s ON s.id = sr.season WHERE sr.user_id = $1 ORDER BY sr.season DESC',
      [userId],
    );
    return r.rows.map((x) => ({ season: x.season as number, name: x.name as string, rank: x.rank as string, matches: x.ranked_matches as number }));
  }

  async rolloverSeason(name?: string): Promise<RolloverResult> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      // Zeile sperren: zwei gleichzeitige Wechsel können nicht beide durchlaufen
      const cur = (await c.query('SELECT id, name, started_at FROM seasons WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1 FOR UPDATE')).rows[0];
      if (!cur) throw new Error('Keine laufende Saison');
      const users = (await c.query('SELECT id, mmr, ranked_matches FROM users WHERE NOT guest AND ranked_matches > 0 FOR UPDATE')).rows;
      for (const u of users) {
        await c.query('INSERT INTO season_results (season, user_id, mmr, ranked_matches, rank) VALUES ($1,$2,$3,$4,$5)', [cur.id, u.id, u.mmr, u.ranked_matches, rankInfo(u.mmr, u.ranked_matches).name]);
        await c.query('UPDATE users SET mmr = $2, ranked_matches = 0 WHERE id = $1', [u.id, softResetMmr(u.mmr)]);
      }
      await c.query('UPDATE seasons SET ended_at = now() WHERE id = $1', [cur.id]);
      const next = cur.id + 1;
      const nm = name?.trim() || `Saison ${next}`;
      const ins = (await c.query('INSERT INTO seasons (id, name) VALUES ($1,$2) RETURNING started_at', [next, nm])).rows[0];
      await c.query('COMMIT');
      return {
        from: { id: cur.id, name: cur.name, startedAt: new Date(cur.started_at).toISOString() },
        to: { id: next, name: nm, startedAt: new Date(ins.started_at).toISOString() },
        archived: users.length,
      };
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {}); // Verbindung weg: Die Datenbank hat schon selbst verworfen
      throw err;
    } finally {
      c.release();
    }
  }

  private row(r: Record<string, unknown> | undefined): User | null {
    if (!r) return null;
    return {
      id: r.id as string,
      name: r.name as string,
      guest: r.guest as boolean,
      mmr: r.mmr as number,
      rankedMatches: r.ranked_matches as number,
      abandons: r.abandons as number,
      passHash: (r.pass_hash as string) ?? null,
      recoveryHash: (r.recovery_hash as string) ?? null,
      steamId: (r.steam_id as string) ?? null,
      chatUntil: r.chat_until ? new Date(r.chat_until as string).getTime() : null,
    };
  }

  async createUser(name: string, passHash: string | null, guest: boolean, recoveryHash: string | null = null, steamId: string | null = null) {
    const id = randomUUID();
    try {
      const r = await this.pool.query('INSERT INTO users (id, name, name_lower, pass_hash, guest, mmr, recovery_hash, steam_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *', [
        id,
        name,
        name.toLowerCase(),
        passHash,
        guest,
        RATING.start,
        recoveryHash,
        steamId,
      ]);
      return this.row(r.rows[0])!;
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new Error('Name bereits vergeben');
      throw e;
    }
  }
  async userByName(name: string) {
    const r = await this.pool.query('SELECT * FROM users WHERE name_lower = $1', [name.toLowerCase()]);
    return this.row(r.rows[0]);
  }
  async userBySteam(steamId: string) {
    const r = await this.pool.query('SELECT * FROM users WHERE steam_id = $1', [steamId]);
    return this.row(r.rows[0]);
  }
  async userById(id: string) {
    const r = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]);
    return this.row(r.rows[0]);
  }
  async userByFormerName(name: string) {
    const r = await this.pool.query('SELECT * FROM users WHERE former_name_lower = $1 LIMIT 1', [name.toLowerCase()]);
    return this.row(r.rows[0]);
  }
  async rename(userId: string, name: string) {
    try {
      return await this.tx(async (c) => {
        const r = await c.query('UPDATE users SET former_name_lower = name_lower, name = $2, name_lower = $3 WHERE id = $1', [userId, name, name.toLowerCase()]);
        if (!r.rowCount) return false;
        await c.query('UPDATE match_players SET name = $2 WHERE user_id = $1', [userId, name]);
        await c.query('UPDATE reports SET target_name = $2 WHERE target_id = $1', [userId, name]);
        return true;
      });
    } catch (e) {
      if ((e as { code?: string }).code === '23505') return false;
      throw e;
    }
  }
  async setChatBan(userId: string, until: number) {
    const r = await this.pool.query('UPDATE users SET chat_until = to_timestamp($2/1000.0) WHERE id = $1', [userId, until]);
    return !!r.rowCount;
  }
  async chatBans(userIds: string[]) {
    const r = await this.pool.query('SELECT id, chat_until FROM users WHERE id = ANY($1::uuid[]) AND chat_until > now()', [userIds]);
    return r.rows.map((x) => ({ id: x.id as string, until: new Date(x.chat_until).getTime() }));
  }
  async createSession(tokenHash: string, userId: string, ttlSec: number) {
    await this.pool.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2, now() + ($3 || ' seconds')::interval)", [tokenHash, userId, String(ttlSec)]);
  }
  async sessionUser(tokenHash: string) {
    const r = await this.pool.query('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()', [tokenHash]);
    return this.row(r.rows[0]);
  }
  async deleteSession(tokenHash: string) {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash]);
  }
  async deleteSessions(userId: string, except = '') {
    await this.pool.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, except]);
  }
  async setPassword(userId: string, passHash: string) {
    await this.pool.query('UPDATE users SET pass_hash = $2 WHERE id = $1', [userId, passHash]);
  }
  async setRecovery(userId: string, hash: string | null) {
    await this.pool.query('UPDATE users SET recovery_hash = $2 WHERE id = $1', [userId, hash]);
  }
  private async tx<T>(f: (c: pg.PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const r = await f(c);
      await c.query('COMMIT');
      return r;
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {}); // Verbindung weg: Die Datenbank hat schon selbst verworfen
      throw err;
    } finally {
      c.release();
    }
  }
  deleteUser(userId: string) {
    return this.tx(async (c) => {
      // Zeile sperren: Ein Match, das gerade gespeichert wird, ist entweder schon dabei oder findet das Konto nicht mehr
      if (!(await c.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId])).rowCount) return false;
      await c.query('DELETE FROM match_replays WHERE match_id IN (SELECT match_id FROM match_players WHERE user_id = $1)', [userId]);
      await c.query('UPDATE match_players SET name = $2 WHERE user_id = $1', [userId, GONE]);
      // Sitzungen, Sperren, Saisonstände und Meldungen über das Konto hängen am Konto (ON DELETE CASCADE)
      await c.query('DELETE FROM users WHERE id = $1', [userId]);
      await this.markDeleted([userId], c);
      return true;
    });
  }
  async links(userId: string): Promise<Link[]> {
    const r = await this.pool.query('SELECT l.id, l.other_id, l.state, l.at, u.name, u.mmr, u.ranked_matches FROM user_links l JOIN users u ON u.id = l.other_id WHERE l.user_id = $1 ORDER BY u.name_lower', [userId]);
    return r.rows.map((x) => ({ id: x.id, userId: x.other_id, name: x.name, mmr: x.mmr, rankedMatches: x.ranked_matches, state: x.state, at: new Date(x.at).getTime() }));
  }
  relate(userId: string, other: string, act: LinkAct) {
    if (userId === other) return Promise.resolve(NO_ACCOUNT);
    return this.tx(async (c) => {
      // Beide Konten sperren (immer in derselben Reihenfolge): Gleichzeitige Anfragen hin und her laufen nacheinander
      if ((await c.query('SELECT 1 FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [[userId, other]])).rowCount !== 2) return NO_ACCOUNT;
      const row = async (a: string, b: string) => (await c.query('SELECT state FROM user_links WHERE user_id = $1 AND other_id = $2', [a, b])).rows[0]?.state as LinkState | undefined;
      const count = async (id: string): Promise<Counts> => Object.fromEntries((await c.query('SELECT state, count(*)::int n FROM user_links WHERE user_id = $1 GROUP BY state', [id])).rows.map((x) => [x.state, x.n]));
      const r = relate(await row(userId, other), await row(other, userId), act, await count(userId), await count(other));
      if ('error' in r) return r.error;
      for (const [a, b, state] of [[userId, other, r.mine], [other, userId, r.theirs]] as const) {
        if (!state) await c.query('DELETE FROM user_links WHERE user_id = $1 AND other_id = $2', [a, b]);
        else
          await c.query(
            `INSERT INTO user_links (id, user_id, other_id, state) VALUES ($1,$2,$3,$4)
              ON CONFLICT (user_id, other_id) DO UPDATE SET state = $4, at = CASE WHEN user_links.state = $4 THEN user_links.at ELSE now() END`,
            [randomUUID(), a, b, state],
          );
      }
      return null;
    });
  }
  /** Vermerken, damit eine später eingespielte ältere Sicherung das Konto nicht zurückbringt */
  async markDeleted(ids: string[], c: pg.Pool | pg.PoolClient = this.pool) {
    await c.query('INSERT INTO deleted_accounts (id) SELECT unnest($1::uuid[]) ON CONFLICT DO NOTHING', [ids]);
  }
  async userData(userId: string): Promise<UserData | null> {
    const u = (await this.pool.query('SELECT *, (SELECT count(*)::int FROM reports WHERE target_id = $1) got FROM users WHERE id = $1', [userId])).rows[0];
    if (!u) return null;
    const iso = (d: unknown) => new Date(d as string).toISOString();
    const [sess, pen, seasons, matches, sent, inv, items, cases, books, links] = await Promise.all([
      this.pool.query('SELECT expires_at FROM sessions WHERE user_id = $1 ORDER BY expires_at', [userId]),
      this.getPenalty(userId),
      this.seasonResults(userId),
      this.history(userId, null),
      this.pool.query('SELECT match_id, reason, created_at FROM reports WHERE reporter_id = $1 ORDER BY created_at', [userId]),
      this.inventory(userId),
      this.pool.query('SELECT item_id, at FROM user_items WHERE user_id = $1 ORDER BY at', [userId]),
      this.pool.query('SELECT case_id, item_id, dup, at FROM case_openings WHERE user_id = $1 ORDER BY id', [userId]),
      this.books(userId),
      this.links(userId),
    ]);
    return {
      konto: { name: u.name, gast: u.guest, erstellt: iso(u.created_at), mmr: u.mmr, rankedMatches: u.ranked_matches, abgebrocheneMatches: u.abandons, wiederherstellungscode: !!u.recovery_hash, steamId: u.steam_id ?? null },
      sitzungen: sess.rows.map((s) => ({ gueltigBis: iso(s.expires_at) })),
      sperre: pen ? { bis: iso(pen.until), grund: pen.reason, anzahl: pen.count } : null,
      chatsperre: u.chat_until ? iso(u.chat_until) : null,
      saisons: seasons.map((s) => ({ saison: s.season, name: s.name, rang: s.rank, matches: s.matches })),
      matches,
      ausruestung: {
        nachschub: inv.supply,
        gegenstaende: items.rows.map((r) => ({ id: r.item_id, seit: iso(r.at) })),
        kisten: cases.rows.map((r) => ({ kiste: r.case_id, gegenstand: r.item_id, doppelt: r.dup, zeit: iso(r.at) })),
      },
      fortschritt: books,
      freundesliste: linkData(links),
      meldungen: { abgegeben: sent.rows.map((r) => ({ match: r.match_id, grund: r.reason, zeit: iso(r.created_at) })), erhalten: u.got },
    };
  }
  purge(busy: Set<string>) {
    return this.tx(async (c) => {
      const sessions = (await c.query('DELETE FROM sessions WHERE expires_at < now()')).rowCount ?? 0;
      // Auch ohne neue Matches (saveReplay räumt ebenfalls auf) bleibt keine Aufzeichnung länger als zugesagt
      await c.query("DELETE FROM match_replays WHERE created_at < now() - ($1 || ' days')::interval", [String(replayLimits().days)]);
      await c.query("UPDATE reports SET metrics = metrics - 'chat' WHERE metrics ? 'chat' AND created_at < now() - ($1 || ' days')::interval", [String(REPORT_CHAT_DAYS)]);
      await c.query("DELETE FROM deleted_accounts WHERE at < now() - ($1 || ' days')::interval", [String(DELETED_DAYS)]);
      await c.query("DELETE FROM error_reports WHERE last_at < now() - ($1 || ' days')::interval", [String(ERROR_DAYS)]);
      const old = await c.query(
        `SELECT id FROM users u WHERE guest AND created_at < now() - ($1 || ' seconds')::interval AND id <> ALL($2::uuid[])
          AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = u.id) FOR UPDATE SKIP LOCKED`,
        [String(GUEST_GRACE), [...busy]],
      );
      const ids = old.rows.map((r) => r.id as string);
      if (ids.length) {
        await c.query('UPDATE match_players SET name = $2 WHERE user_id = ANY($1::uuid[])', [ids, GONE]);
        await c.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [ids]);
      }
      return { sessions, guests: ids.length };
    });
  }
  async saveMatch(r: MatchResult, extra: Map<number, SavedPlayer>, log: unknown) {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const added = await c.query(
        'INSERT INTO matches (id, mode, ranked, map_id, season, winner, score1, score2, rounds, duration_sec, log) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING',
        [r.matchId, r.mode, r.ranked, r.mapId, (await this.season()).id, r.winner, r.score[0], r.score[1], r.rounds, r.durationSec, JSON.stringify(log ?? null)],
      );
      // Schon gespeichert: ein zweiter Versuch, nachdem nur die Antwort verloren ging. Wertung nicht doppelt buchen.
      if (!added.rowCount) return void (await c.query('ROLLBACK'));
      // Wer sein Konto während des Matches gelöscht hat, steht nur noch als GONE darin (und das Match wird trotzdem gespeichert)
      const ids = [...extra.values()].map((e) => e.userId).filter((x): x is string => !!x);
      const alive = new Set((await c.query('SELECT id FROM users WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE', [ids])).rows.map((x) => x.id as string));
      for (const p of r.players) {
        const saved = extra.get(p.id);
        const gone = !!saved?.userId && !alive.has(saved.userId);
        const e = gone ? undefined : saved;
        await c.query(
          'INSERT INTO match_players (match_id, user_id, name, team, bot, won, kills, deaths, assists, hs, shots, hits, damage, mvps, abandoned, mmr_before, mmr_delta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
          [r.matchId, e?.userId ?? null, gone ? GONE : p.name, p.team, p.bot, matchWon(r, p), p.kills, p.deaths, p.assists, p.hs, p.shots, p.hits, p.damage, p.mvps, p.abandoned, e?.mmrBefore ?? null, e?.mmrDelta ?? null],
        );
        if (e?.userId && e.supply) await this.putSupply(c, e.userId, addSupply(await this.lockSupply(c, e.userId), e.supply));
        if (r.ranked && e?.userId) await c.query('UPDATE users SET mmr = mmr + $2, ranked_matches = ranked_matches + 1 WHERE id = $1', [e.userId, e.mmrDelta ?? 0]);
      }
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK').catch(() => {}); // Verbindung weg: Die Datenbank hat schon selbst verworfen
      throw err;
    } finally {
      c.release();
    }
  }
  async stats(userId: string, mode: 'ranked' | 'casual' | 'zombie', season?: number) {
    season ??= (await this.season()).id;
    const cond = mode === 'ranked' ? 'm.ranked' : mode === 'casual' ? "NOT m.ranked AND m.mode = 'casual'" : "m.mode = 'zombie'";
    const r = await this.pool.query(
      `SELECT count(*)::int matches, count(*) FILTER (WHERE mp.won)::int wins, count(*) FILTER (WHERE NOT mp.won AND m.winner <> 0)::int losses,
        coalesce(sum(kills),0)::int kills, coalesce(sum(deaths),0)::int deaths, coalesce(sum(assists),0)::int assists, coalesce(sum(hs),0)::int hs,
        coalesce(sum(shots),0)::int shots, coalesce(sum(hits),0)::int hits, coalesce(sum(damage),0)::int damage, coalesce(sum(mvps),0)::int mvps
       FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = $1 AND m.season = $2 AND ${cond}`,
      [userId, season],
    );
    return { ...emptyStats(), ...r.rows[0] } as PlayerStatsRow;
  }
  async career(userId: string) {
    const [sum, peak, seasons, items, file] = await Promise.all([
      this.pool.query(
        `SELECT count(*)::int matches, count(*) FILTER (WHERE mp.won)::int wins, count(*) FILTER (WHERE mp.won AND m.mode = 'zombie')::int "zeWins",
          coalesce(sum(kills),0)::int kills, coalesce(sum(hs),0)::int hs, coalesce(sum(mvps),0)::int mvps
         FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = $1 AND NOT mp.bot AND NOT mp.abandoned`,
        [userId],
      ),
      // höchster Stand nach einem Ranked-Match, Platzierungsspiele jeder Saison ausgenommen
      this.pool.query(
        `SELECT max(mmr) mmr FROM (
           SELECT mp.mmr_before + mp.mmr_delta mmr, row_number() OVER (PARTITION BY m.season ORDER BY m.created_at, m.id) n
           FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = $1 AND m.ranked) x WHERE n >= $2`,
        [userId, RATING.placementMatches],
      ),
      this.seasonResults(userId),
      this.itemsOf(this.pool, userId),
      this.pool.query('SELECT file FROM user_books WHERE user_id = $1', [userId]),
    ]);
    const mmr = peak.rows[0]?.mmr as number | null | undefined;
    return withDossier({ ...emptyCareer(), ...(sum.rows[0] as Partial<Career>), ...seasonCareer(seasons), peak: mmr == null ? -1 : rankIndex(mmr), items }, readDossier(file.rows[0]?.file));
  }
  private async itemsOf(c: pg.Pool | pg.PoolClient, userId: string) {
    return (await c.query('SELECT item_id FROM user_items WHERE user_id = $1 ORDER BY at', [userId])).rows.map((r) => r.item_id as string);
  }
  /** Nachschub eines Kontos sperren (legt die Zeile beim ersten Mal an) */
  private async lockSupply(c: pg.PoolClient, userId: string) {
    await c.query('INSERT INTO supplies (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [userId]);
    return (await c.query('SELECT points, tokens, shards, pity, opened FROM supplies WHERE user_id = $1 FOR UPDATE', [userId])).rows[0] as Supply;
  }
  private async putSupply(c: pg.PoolClient, userId: string, s: Supply) {
    await c.query('UPDATE supplies SET points = $2, tokens = $3, shards = $4, pity = $5, opened = $6 WHERE user_id = $1', [userId, s.points, s.tokens, s.shards, s.pity, s.opened]);
  }
  async inventory(userId: string) {
    const [s, items] = await Promise.all([this.pool.query('SELECT points, tokens, shards, pity, opened FROM supplies WHERE user_id = $1', [userId]), this.itemsOf(this.pool, userId)]);
    return { supply: (s.rows[0] as Supply | undefined) ?? newSupply(), items };
  }
  openCase(userId: string, id: CaseId, rnd: RandomInt) {
    return this.tx(async (c) => {
      const s = await this.lockSupply(c, userId);
      const items = await this.itemsOf(c, userId);
      const r = openCase(s, new Set(items), id, rnd);
      if (!r) return null;
      await this.putSupply(c, userId, r.supply);
      if (!r.drop.dup) await c.query('INSERT INTO user_items (user_id, item_id) VALUES ($1, $2)', [userId, r.drop.item]);
      await c.query('INSERT INTO case_openings (user_id, case_id, item_id, dup) VALUES ($1, $2, $3, $4)', [userId, id, r.drop.item, r.drop.dup]);
      return { drop: r.drop, supply: r.supply, items: r.drop.dup ? items : [...items, r.drop.item] };
    });
  }
  craft(userId: string, item: string) {
    return this.tx(async (c) => {
      const s = await this.lockSupply(c, userId);
      const items = await this.itemsOf(c, userId);
      const next = craftItem(s, new Set(items), item);
      if (!next) return null;
      await this.putSupply(c, userId, next);
      await c.query('INSERT INTO user_items (user_id, item_id) VALUES ($1, $2)', [userId, item]);
      return { supply: next, items: [...items, item] };
    });
  }
  /** limit null = alle */
  /** Buch eines Kontos sperren (legt die Zeile beim ersten Mal an); null = Konto gelöscht */
  private async lockBooks(c: pg.PoolClient, userId: string): Promise<(Books & { last: string | null }) | null> {
    const b = readBooks();
    await c.query('INSERT INTO user_books (user_id, night, shift, file) SELECT id, $2, $3, $4 FROM users WHERE id = $1 ON CONFLICT DO NOTHING', [userId, JSON.stringify(b.night), JSON.stringify(b.shift), JSON.stringify(b.file)]);
    const row = (await c.query('SELECT night, shift, file, last_match FROM user_books WHERE user_id = $1 FOR UPDATE', [userId])).rows[0];
    return row ? { ...readBooks(row.night, row.shift, row.file), last: row.last_match } : null;
  }
  private async putBooks(c: pg.PoolClient, userId: string, b: Books, last: string | null) {
    await c.query('UPDATE user_books SET night = $2, shift = $3, last_match = $4, file = $5 WHERE user_id = $1', [userId, JSON.stringify(b.night), JSON.stringify(b.shift), last, JSON.stringify(b.file)]);
  }
  async books(userId: string): Promise<Books> {
    const row = (await this.pool.query('SELECT night, shift, file FROM user_books WHERE user_id = $1', [userId])).rows[0];
    if (row) return readBooks(row.night, row.shift, row.file);
    const b = await this.tx((c) => this.lockBooks(c, userId));
    return b ? { night: b.night, shift: b.shift, file: b.file } : readBooks();
  }
  editBooks(userId: string, e: BookEdit) {
    return this.tx(async (c) => {
      const row = await this.lockBooks(c, userId);
      const b = editBooks(row ?? readBooks(), e);
      if (row) await this.putBooks(c, userId, b, row.last);
      return b;
    });
  }
  settle(userId: string, matchId: string, s: Settle | null, t: FileTally | null) {
    return this.tx(async (c) => {
      const row = await this.lockBooks(c, userId);
      if (!row || row.last === matchId) return null;
      const r = settleBooks({ night: row.night, shift: row.shift, file: row.file }, s, t);
      await this.putBooks(c, userId, r.books, matchId);
      if (r.tokens || r.shards) {
        const bag = await this.lockSupply(c, userId);
        await this.putSupply(c, userId, { ...bag, tokens: bag.tokens + r.tokens, shards: bag.shards + r.shards });
      }
      return r;
    });
  }
  async history(userId: string, limit: number | null) {
    const r = await this.pool.query(
      `SELECT m.id, m.mode, m.ranked, m.map_id, m.winner, m.score1, m.score2, m.created_at, mp.team, mp.won, mp.kills, mp.deaths, mp.assists, mp.hs, mp.mmr_delta,
        EXISTS (SELECT 1 FROM match_replays v WHERE v.match_id = m.id) replay
       FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = $1 ORDER BY m.created_at DESC LIMIT $2`,
      [userId, limit],
    );
    return r.rows.map((x) => ({
      matchId: x.id,
      mode: x.mode,
      ranked: x.ranked,
      mapId: x.map_id,
      won: x.won,
      draw: x.winner === 0 && x.mode !== 'curfew',
      score: [x.score1, x.score2] as [number, number],
      team: x.team,
      kills: x.kills,
      deaths: x.deaths,
      assists: x.assists,
      hs: x.hs,
      mmrDelta: x.mmr_delta,
      createdAt: new Date(x.created_at).toISOString(),
      replay: x.replay,
    }));
  }
  async saveReplay(matchId: string, file: Uint8Array) {
    const { days, bytes } = replayLimits();
    // Nicht speichern, wenn ein Mitspieler sein Konto inzwischen gelöscht hat: Sein Name stünde noch in der Aufzeichnung
    await this.pool.query(
      `INSERT INTO match_replays (match_id, size, data) SELECT $1, $2::int, $3::bytea
       WHERE NOT EXISTS (SELECT 1 FROM match_players WHERE match_id = $1 AND user_id IS NULL AND NOT bot AND name = $4) ON CONFLICT (match_id) DO NOTHING`,
      [matchId, file.length, Buffer.from(file.buffer, file.byteOffset, file.length), GONE],
    );
    await this.pool.query("DELETE FROM match_replays WHERE created_at < now() - ($1 || ' days')::interval", [String(days)]);
    await this.pool.query('DELETE FROM match_replays WHERE match_id IN (SELECT match_id FROM (SELECT match_id, sum(size) OVER (ORDER BY created_at DESC, match_id) total FROM match_replays) x WHERE total > $1)', [bytes]);
  }
  async replay(matchId: string, userId: string) {
    const r = await this.pool.query('SELECT v.data FROM match_replays v WHERE v.match_id = $1 AND EXISTS (SELECT 1 FROM match_players mp WHERE mp.match_id = v.match_id AND mp.user_id = $2)', [matchId, userId]);
    return (r.rows[0]?.data as Buffer | undefined) ?? null;
  }
  async leaderboard(limit: number) {
    const r = await this.pool.query(
      `SELECT u.name, u.mmr, u.ranked_matches matches,
        (SELECT count(*)::int FROM match_players mp JOIN matches m ON m.id = mp.match_id WHERE mp.user_id = u.id AND m.ranked AND mp.won) wins
       FROM users u WHERE NOT u.guest AND u.ranked_matches >= $2 ORDER BY u.mmr DESC LIMIT $1`,
      [limit, RATING.placementMatches],
    );
    return r.rows;
  }
  async getPenalty(userId: string) {
    const r = await this.pool.query('SELECT until, reason, count FROM penalties WHERE user_id = $1', [userId]);
    const x = r.rows[0];
    return x ? { until: new Date(x.until).getTime(), reason: x.reason, count: x.count } : null;
  }
  async setPenalty(userId: string, until: number, reason: string) {
    const r = await this.pool.query(
      'INSERT INTO penalties (user_id, until, reason, count) SELECT id, to_timestamp($2/1000.0), $3, 1 FROM users WHERE id = $1 ON CONFLICT (user_id) DO UPDATE SET until = EXCLUDED.until, reason = EXCLUDED.reason, count = penalties.count + 1 RETURNING count',
      [userId, until, reason],
    );
    return (r.rows[0]?.count as number | undefined) ?? 0; // 0 = Konto gibt es nicht mehr
  }
  async recordAbandon(userId: string) {
    await this.pool.query('UPDATE users SET abandons = abandons + 1 WHERE id = $1', [userId]);
  }
  async saveError(e: ErrorEntry) {
    // Höchstens 12 verschiedene Browser je Fehler mitzählen: Die Angabe kommt von außen
    await this.pool.query(
      `INSERT INTO error_reports AS r (fp, side, kind, message, stack, place, version, browsers) VALUES ($1,$2,$3,$4,$5,$6,$7,
         CASE WHEN $8::text IS NULL THEN '{}'::jsonb ELSE jsonb_build_object($8::text, 1) END)
       ON CONFLICT (fp) DO UPDATE SET count = r.count + 1, last_at = now(), message = $4, stack = $5, place = $6, version = $7,
         browsers = CASE WHEN $8::text IS NULL OR (NOT r.browsers ? $8::text AND (SELECT count(*) FROM jsonb_object_keys(r.browsers)) >= 12) THEN r.browsers
           ELSE r.browsers || jsonb_build_object($8::text, COALESCE((r.browsers->>$8::text)::int, 0) + 1) END`,
      [e.fp, e.side, e.kind, e.message, e.stack, e.place, e.version, e.browser],
    );
    await this.pool.query('DELETE FROM error_reports WHERE fp IN (SELECT fp FROM error_reports ORDER BY last_at DESC OFFSET $1)', [ERROR_MAX]);
  }
  async errors(): Promise<ErrorRow[]> {
    const r = await this.pool.query('SELECT * FROM error_reports ORDER BY last_at DESC');
    return r.rows.map((x) => ({ fp: x.fp, side: x.side, kind: x.kind, message: x.message, stack: x.stack, place: x.place, version: x.version, count: x.count, browsers: x.browsers, firstAt: x.first_at.getTime(), lastAt: x.last_at.getTime() }));
  }
  async clearErrors(fp?: string) {
    return (await this.pool.query('DELETE FROM error_reports WHERE $1::text IS NULL OR fp = $1', [fp ?? null])).rowCount ?? 0;
  }
  async saveReport(r: ReportRow) {
    await this.pool.query(
      // Ein inzwischen gelöschtes Konto kann nicht mehr gemeldet werden; ein gelöschter Melder fällt nur weg
      `INSERT INTO reports (match_id, reporter_id, target_id, target_name, reason, auto, metrics, created_at)
       SELECT $1, (SELECT id FROM users WHERE id = $2::uuid), $3::uuid, $4, $5, $6, $7, to_timestamp($8/1000.0)
       WHERE $3::uuid IS NULL OR EXISTS (SELECT 1 FROM users WHERE id = $3::uuid)`,
      [r.matchId, r.reporterId, r.targetId, r.targetName, r.reason, r.auto, r.metrics === undefined ? null : JSON.stringify(r.metrics), r.at],
    );
  }
  async reports(limit: number, status?: ReportStatus) {
    const q = await this.pool.query(
      `SELECT id, match_id, reporter_id, target_id, target_name, reason, auto, metrics, created_at, status, note, reviewed_at FROM reports
       ${status ? 'WHERE status = $2' : ''} ORDER BY created_at DESC, id DESC LIMIT $1`,
      status ? [limit, status] : [limit],
    );
    return q.rows.map((x) => ({
      id: Number(x.id),
      status: x.status as ReportStatus,
      note: (x.note as string | null) ?? null,
      reviewedAt: x.reviewed_at ? new Date(x.reviewed_at as string).getTime() : null,
      matchId: x.match_id as string,
      reporterId: (x.reporter_id as string | null) ?? null,
      targetId: (x.target_id as string | null) ?? null,
      targetName: x.target_name as string,
      reason: x.reason as ReportReason,
      auto: !!x.auto,
      metrics: x.metrics ?? null,
      at: new Date(x.created_at as string).getTime(),
    }));
  }
  async reviewReport(id: number, status: ReportStatus, note: string | null) {
    const r = await this.pool.query('UPDATE reports SET status = $2, note = $3, reviewed_at = CASE WHEN $2 = \'open\' THEN NULL ELSE now() END WHERE id = $1', [id, status, note]);
    return (r.rowCount ?? 0) > 0;
  }
  async close() {
    await this.pool.end();
  }
}

/** Führt alle SQL-Migrationen aus migrations/ genau einmal aus. */
export async function migrate(pool: pg.Pool) {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())');
  const done = new Set((await pool.query('SELECT name FROM schema_migrations')).rows.map((r) => r.name));
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    if (done.has(f)) continue;
    const sql = readFileSync(join(dir, f), 'utf8');
    await pool.query('BEGIN');
    try {
      await pool.query(sql);
      await pool.query('INSERT INTO schema_migrations (name) VALUES ($1)', [f]);
      await pool.query('COMMIT');
      console.log(`[db] Migration angewendet: ${f}`);
    } catch (e) {
      await pool.query('ROLLBACK');
      throw e;
    }
  }
}

export function createStore(): Store {
  const url = process.env.DATABASE_URL;
  if (url) return new PgStore(url);
  if (process.env.NODE_ENV === 'production' && !process.env.ALLOW_MEMORY_STORE) throw new Error('DATABASE_URL fehlt (Produktion benötigt PostgreSQL)');
  console.warn('[db] Keine DATABASE_URL gesetzt – verwende In-Memory-Speicher (nur für lokale Entwicklung, Daten gehen beim Neustart verloren).');
  return new MemoryStore();
}
