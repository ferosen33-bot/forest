/**
 * PostgreSQL-Speicher – läuft nur, wenn DATABASE_URL_TEST gesetzt ist (sonst als übersprungen gemeldet).
 * Beispiel: DATABASE_URL_TEST=postgres://strike:strike_dev@127.0.0.1:5432/strike_test npm test
 */
import { afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import type { MatchResult } from '@strike/shared';
import { GONE, PgStore } from '../src/store';
import { accountScenario } from './accountScenario';
import { bookScenario } from './bookScenario';
import { friendScenario } from './friendScenario';
import { itemScenario } from './itemScenario';
import { fullSeason } from './fullSeason';
import { errorScenario, moderationScenario } from './moderationScenario';
import { seasonScenario } from './seasonScenario';

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)('PgStore (PostgreSQL)', () => {
  const store = url ? new PgStore(url) : (null as unknown as PgStore);
  afterAll(async () => {
    await store?.close();
  });

  it('Migration, Benutzer, Sitzungen, Match speichern, Statistik, Verlauf, Rangliste, Strafen', async () => {
    const admin = new pg.Pool({ connectionString: url });
    await admin.query('DROP TABLE IF EXISTS user_books, case_openings, user_items, supplies, error_reports, deleted_accounts, match_replays, season_results, seasons, reports, match_players, matches, penalties, sessions, users, schema_migrations CASCADE');
    await admin.end();
    await store.init();
    await store.init(); // idempotent

    const a = await store.createUser('PgAlpha', 'scrypt$x$y', false);
    const b = await store.createUser('PgBeta', null, true);
    await expect(store.createUser('pgalpha', null, false)).rejects.toThrow(/vergeben/);
    expect((await store.userByName('PGALPHA'))?.id).toBe(a.id);

    await store.createSession('h1', a.id, 60);
    expect((await store.sessionUser('h1'))?.name).toBe('PgAlpha');
    await store.createSession('h0', a.id, -5);
    expect(await store.sessionUser('h0')).toBeNull();
    await store.deleteSession('h1');
    expect(await store.sessionUser('h1')).toBeNull();

    const r: MatchResult = {
      matchId: 'm-1',
      mode: 'competitive',
      ranked: true,
      mapId: 'dustfront',
      winner: 1,
      score: [13, 7],
      rounds: 20,
      durationSec: 1800,
      players: [
        { id: 1, name: 'PgAlpha', team: 1, bot: false, kills: 20, deaths: 10, assists: 3, hs: 9, shots: 300, hits: 120, damage: 2500, mvps: 4, abandoned: false },
        { id: 2, name: 'PgBeta', team: 2, bot: false, kills: 10, deaths: 20, assists: 1, hs: 2, shots: 250, hits: 70, damage: 1400, mvps: 1, abandoned: true },
      ],
    };
    await store.saveMatch(
      r,
      new Map([
        [1, { userId: a.id, mmrBefore: 1000, mmrDelta: 30 }],
        [2, { userId: b.id, mmrBefore: 1000, mmrDelta: -50 }],
      ]),
      { test: true },
    );
    expect((await store.userById(a.id))?.mmr).toBe(1030);
    expect((await store.userById(a.id))?.rankedMatches).toBe(1);
    // Zweiter Versuch, nachdem nur die Antwort verloren ging: nichts doppelt, Wertung unverändert
    await store.saveMatch(r, new Map([[1, { userId: a.id, mmrBefore: 1000, mmrDelta: 30 }]]), null);
    expect(await store.userById(a.id)).toMatchObject({ mmr: 1030, rankedMatches: 1 });
    const st = await store.stats(a.id, 'ranked');
    expect(st).toMatchObject({ matches: 1, wins: 1, losses: 0, kills: 20, hs: 9, mvps: 4 });
    expect((await store.stats(a.id, 'casual')).matches).toBe(0);
    const h = await store.history(b.id, 10);
    expect(h[0]).toMatchObject({ matchId: 'm-1', won: false, mmrDelta: -50, score: [13, 7] });
    // Aufzeichnung: nur für Beteiligte, der Verlauf weiß davon, die Obergrenze räumt die ältesten weg
    expect(h[0].replay).toBe(false);
    const data = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) & 255);
    await store.saveReplay('m-1', data);
    expect((await store.history(b.id, 10))[0].replay).toBe(true);
    expect(new Uint8Array((await store.replay('m-1', a.id))!)).toEqual(data);
    expect(await store.replay('m-1', '00000000-0000-0000-0000-000000000000')).toBeNull();
    process.env.REPLAY_MAX_MB = '0.004';
    try {
      await store.saveReplay('m-1', data);
    } finally {
      delete process.env.REPLAY_MAX_MB;
    }
    expect(await store.replay('m-1', a.id)).toBeNull();
    expect(await store.leaderboard(10)).toEqual([]); // erst nach 5 Platzierungsspielen

    expect(await store.setPenalty(b.id, Date.now() + 60_000, 'test')).toBe(1);
    expect(await store.setPenalty(b.id, Date.now() + 120_000, 'test2')).toBe(2);
    expect((await store.getPenalty(b.id))?.reason).toBe('test2');
    await store.recordAbandon(b.id);
    expect((await store.userById(b.id))?.abandons).toBe(1);
  });

  it('Chatsperre, Umbenennen, Aufbewahrung der Chatzeilen', () => moderationScenario(store, 'Pg'));

  it('Fehlermeldungen', () => errorScenario(store));

  it('Neustart der Datenbank: offene Verbindungen brechen ab, der Server läuft weiter und verbindet sich neu', async () => {
    await Promise.all(Array.from({ length: 5 }, () => store.leaderboard(5)));
    // Mitten in einer Transaktion und im Leerlauf: Beides beendete vorher den ganzen Prozess
    const pool = (store as unknown as { pool: pg.Pool }).pool;
    const busy = await pool.connect();
    await busy.query('BEGIN');
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    const killed = await admin.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()');
    await admin.end();
    expect(killed.rowCount).toBeGreaterThan(1);
    await new Promise((r) => setTimeout(r, 200));
    await expect(busy.query('SELECT 1')).rejects.toThrow();
    busy.release();
    expect(await store.season()).toMatchObject({ id: expect.any(Number) as number });
  });

  it('Meldungen speichern und neueste zuerst lesen (Migration 002)', async () => {
    const a = await store.createUser('PgMelder', null, true);
    const b = await store.createUser('PgZiel', null, true);
    await store.saveReport({ matchId: 'm-r', reporterId: a.id, targetId: b.id, targetName: 'PgZiel', reason: 'aim', auto: false, metrics: null, at: Date.now() - 1000 });
    await store.saveReport({ matchId: 'm-r', reporterId: null, targetId: b.id, targetName: 'PgZiel', reason: 'auto_aim', auto: true, metrics: { score: 71 }, at: Date.now() });
    const rows = await store.reports(5);
    expect(rows[0]).toMatchObject({ reason: 'auto_aim', auto: true, reporterId: null, targetId: b.id, metrics: { score: 71 } });
    expect(rows[1]).toMatchObject({ reason: 'aim', auto: false, reporterId: a.id, metrics: null });
  });

  it('Prüfstatus von Meldungen setzen und filtern (Migration 003)', async () => {
    const t = await store.createUser('PgPruef', null, true);
    await store.saveReport({ matchId: 'm-p', reporterId: null, targetId: t.id, targetName: 'PgPruef', reason: 'auto_aim', auto: true, metrics: { score: 66 }, at: Date.now() });
    const [row] = await store.reports(1);
    expect(row).toMatchObject({ status: 'open', note: null, reviewedAt: null });
    expect(typeof row.id).toBe('number');
    expect(await store.reviewReport(row.id!, 'confirmed', 'geprüft')).toBe(true);
    expect(await store.reviewReport(987654321, 'dismissed', null)).toBe(false);
    const [c] = await store.reports(10, 'confirmed');
    expect(c).toMatchObject({ id: row.id, status: 'confirmed', note: 'geprüft' });
    expect(c.reviewedAt).toBeGreaterThan(0);
    expect((await store.reports(50, 'open')).some((r) => r.id === row.id)).toBe(false);
    expect(await store.reviewReport(row.id!, 'open', null)).toBe(true);
    expect((await store.reports(1, 'open'))[0]).toMatchObject({ id: row.id, reviewedAt: null });
  });

  it('Freundesliste (Migration 013)', () => friendScenario(store, `P${Date.now() % 100000}`));

  it('Buch der Nächte und Schichtbuch (Migration 012)', () => bookScenario(store, `Pg${Date.now() % 100000}`));

  it('Kisten und Gegenstände: gleichzeitige Öffnungen, Nachschub, Bauen, Auskunft, Löschen (Migration 010)', async () => {
    await itemScenario(store, `Pg${Date.now() % 100000}`);
  });

  it('Saisonwechsel: Archiv, Soft-Reset, neue Saison (Migration 004)', async () => {
    await seasonScenario(store, `pg${Date.now() % 100000}`);
  });

  it('zwei komplette Saisons in der Datenbank: jede Wertung, jeder Endrang und jede Belohnung stimmt', async () => {
    const { one, two } = await fullSeason(store, `Pg${Date.now() % 100000}x`, { players: 30, evenings: 12 });
    expect(one.matches + two.matches).toBeGreaterThan(40);
  }, 60_000);

  it('Konto löschen, Daten herunterladen, alte Gastkonten aufräumen', async () => {
    const db = new pg.Pool({ connectionString: url });
    try {
      const { gone } = await accountScenario(store, 'Pg', async (id, h) => void (await db.query("UPDATE users SET created_at = now() - ($2 || ' hours')::interval WHERE id = $1", [id, String(h)])), async (id, d) => void (await db.query("UPDATE match_replays SET created_at = now() - ($2 || ' days')::interval WHERE match_id = $1", [id, String(d)])));
      // Der Name steht in keiner Tabelle mehr
      const rows = await db.query('SELECT name, user_id FROM match_players WHERE match_id LIKE $1', ['Pg-m%']);
      expect(rows.rows.filter((r) => r.name === gone)).toEqual([]);
      expect(rows.rows.filter((r) => r.name === GONE && r.user_id === null)).toHaveLength(3); // m1, m3 und der alte Gast in m4
      expect((await db.query('SELECT 1 FROM reports WHERE target_name = $1', [gone])).rowCount).toBe(0);
    } finally {
      await db.end();
    }
  });

  it('Steam-Konto: eindeutig je Steam-ID, wiederzufinden, mit dem Konto gelöscht', async () => {
    const id = '76561198000000009';
    const u = await store.createUser('Dampf', null, false, null, id);
    expect(await store.userBySteam(id)).toEqual(u);
    expect(u).toMatchObject({ steamId: id, guest: false, passHash: null });
    await expect(store.createUser('Dampf2', null, false, null, id)).rejects.toThrow();
    expect((await store.createUser('Ohne', null, true)).steamId).toBeNull();
    expect((await store.userData(u.id))!.konto.steamId).toBe(id);
    await store.deleteUser(u.id);
    expect(await store.userBySteam(id)).toBeNull();
  });
});
