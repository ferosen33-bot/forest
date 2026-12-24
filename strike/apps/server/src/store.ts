import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { emptyCareer, parseRank, RATING, rankIndex, rankInfo, softResetMmr, type Career, type MatchResult } from '@strike/shared';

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

/** So lange und so viel wird aufgehoben; danach fallen die ältesten Aufzeichnungen weg */
export const replayLimits = () => ({ days: Number(process.env.REPLAY_DAYS) || 30, bytes: (Number(process.env.REPLAY_MAX_MB) || 2000) * 1e6 });

export interface SavedPlayer {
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
  createUser(name: string, passHash: string | null, guest: boolean): Promise<User>;
  userByName(name: string): Promise<User | null>;
  userById(id: string): Promise<User | null>;
  createSession(tokenHash: string, userId: string, ttlSec: number): Promise<void>;
  sessionUser(tokenHash: string): Promise<User | null>;
  deleteSession(tokenHash: string): Promise<void>;
  saveMatch(r: MatchResult, extra: Map<number, SavedPlayer>, log: unknown): Promise<void>;
  /** Statistik einer Saison (Standard: laufende) */
  stats(userId: string, mode: 'ranked' | 'casual' | 'zombie', season?: number): Promise<PlayerStatsRow>;
  /** Laufbahn über alle Saisons und Modi (Grundlage für Freischaltungen); abgebrochene Matches zählen nicht */
  career(userId: string): Promise<Career>;
  history(userId: string, limit: number): Promise<HistoryRow[]>;
  /** Aufzeichnung zu einem gespeicherten Match ablegen; räumt dabei alte weg */
  saveReplay(matchId: string, file: Uint8Array): Promise<void>;
  /** Aufzeichnung, nur für Spieler, die in diesem Match dabei waren */
  replay(matchId: string, userId: string): Promise<Uint8Array | null>;
  leaderboard(limit: number): Promise<{ name: string; mmr: number; matches: number; wins: number }[]>;
  getPenalty(userId: string): Promise<{ until: number; reason: string; count: number } | null>;
  setPenalty(userId: string, until: number, reason: string): Promise<number>;
  recordAbandon(userId: string): Promise<void>;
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
  async createUser(name: string, passHash: string | null, guest: boolean) {
    if (await this.userByName(name)) throw new Error('Name bereits vergeben');
    const u: User = { id: randomUUID(), name, guest, mmr: RATING.start, rankedMatches: 0, abandons: 0, passHash };
    this.users.set(u.id, u);
    return { ...u };
  }
  async userByName(name: string) {
    for (const u of this.users.values()) if (u.name.toLowerCase() === name.toLowerCase()) return { ...u };
    return null;
  }
  async userById(id: string) {
    const u = this.users.get(id);
    return u ? { ...u } : null;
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
  async saveMatch(r: MatchResult, extra: Map<number, SavedPlayer>) {
    this.matches.push({ m: { ...r, season: (await this.season()).id, createdAt: new Date().toISOString() }, extra });
    for (const p of r.players) {
      const e = extra.get(p.id);
      if (!e?.userId) continue;
      const u = this.users.get(e.userId);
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
        if (m.winner === p.team) s.wins++;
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
    const c = { ...emptyCareer(), ...seasonCareer(await this.seasonResults(userId)) };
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
        const won = m.winner === p.team;
        c.matches++;
        c.wins += +won;
        c.zeWins += +(won && m.mode === 'zombie');
        c.kills += p.kills;
        c.hs += p.hs;
        c.mvps += p.mvps;
      }
    return c;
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
        won: m.winner === p.team,
        draw: m.winner === 0,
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
  async saveReport(r: ReportRow) {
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
    this.pool = new pg.Pool({ connectionString: url, max: 10 });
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
      await c.query('ROLLBACK');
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
    };
  }

  async createUser(name: string, passHash: string | null, guest: boolean) {
    const id = randomUUID();
    try {
      const r = await this.pool.query('INSERT INTO users (id, name, name_lower, pass_hash, guest, mmr) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [
        id,
        name,
        name.toLowerCase(),
        passHash,
        guest,
        RATING.start,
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
  async userById(id: string) {
    const r = await this.pool.query('SELECT * FROM users WHERE id = $1', [id]);
    return this.row(r.rows[0]);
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
  async saveMatch(r: MatchResult, extra: Map<number, SavedPlayer>, log: unknown) {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      await c.query(
        'INSERT INTO matches (id, mode, ranked, map_id, season, winner, score1, score2, rounds, duration_sec, log) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (id) DO NOTHING',
        [r.matchId, r.mode, r.ranked, r.mapId, (await this.season()).id, r.winner, r.score[0], r.score[1], r.rounds, r.durationSec, JSON.stringify(log ?? null)],
      );
      for (const p of r.players) {
        const e = extra.get(p.id);
        await c.query(
          'INSERT INTO match_players (match_id, user_id, name, team, bot, won, kills, deaths, assists, hs, shots, hits, damage, mvps, abandoned, mmr_before, mmr_delta) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)',
          [r.matchId, e?.userId ?? null, p.name, p.team, p.bot, r.winner === p.team, p.kills, p.deaths, p.assists, p.hs, p.shots, p.hits, p.damage, p.mvps, p.abandoned, e?.mmrBefore ?? null, e?.mmrDelta ?? null],
        );
        if (r.ranked && e?.userId) await c.query('UPDATE users SET mmr = mmr + $2, ranked_matches = ranked_matches + 1 WHERE id = $1', [e.userId, e.mmrDelta ?? 0]);
      }
      await c.query('COMMIT');
    } catch (err) {
      await c.query('ROLLBACK');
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
    const [sum, peak, seasons] = await Promise.all([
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
    ]);
    const mmr = peak.rows[0]?.mmr as number | null | undefined;
    return { ...emptyCareer(), ...(sum.rows[0] as Partial<Career>), ...seasonCareer(seasons), peak: mmr == null ? -1 : rankIndex(mmr) };
  }
  async history(userId: string, limit: number) {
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
      draw: x.winner === 0,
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
    await this.pool.query('INSERT INTO match_replays (match_id, size, data) VALUES ($1,$2,$3) ON CONFLICT (match_id) DO NOTHING', [matchId, file.length, Buffer.from(file.buffer, file.byteOffset, file.length)]);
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
      'INSERT INTO penalties (user_id, until, reason, count) VALUES ($1, to_timestamp($2/1000.0), $3, 1) ON CONFLICT (user_id) DO UPDATE SET until = EXCLUDED.until, reason = EXCLUDED.reason, count = penalties.count + 1 RETURNING count',
      [userId, until, reason],
    );
    return r.rows[0].count as number;
  }
  async recordAbandon(userId: string) {
    await this.pool.query('UPDATE users SET abandons = abandons + 1 WHERE id = $1', [userId]);
  }
  async saveReport(r: ReportRow) {
    await this.pool.query(
      'INSERT INTO reports (match_id, reporter_id, target_id, target_name, reason, auto, metrics, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8/1000.0))',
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
