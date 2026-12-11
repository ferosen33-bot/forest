/**
 * PostgreSQL-Speicher – läuft nur, wenn DATABASE_URL_TEST gesetzt ist (sonst als übersprungen gemeldet).
 * Beispiel: DATABASE_URL_TEST=postgres://strike:strike_dev@127.0.0.1:5432/strike_test npm test
 */
import { afterAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import type { MatchResult } from '@strike/shared';
import { PgStore } from '../src/store';

const url = process.env.DATABASE_URL_TEST;

describe.skipIf(!url)('PgStore (PostgreSQL)', () => {
  const store = url ? new PgStore(url) : (null as unknown as PgStore);
  afterAll(async () => {
    await store?.close();
  });

  it('Migration, Benutzer, Sitzungen, Match speichern, Statistik, Verlauf, Rangliste, Strafen', async () => {
    const admin = new pg.Pool({ connectionString: url });
    await admin.query('DROP TABLE IF EXISTS match_players, matches, penalties, sessions, users, schema_migrations CASCADE');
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
    const st = await store.stats(a.id, 'ranked');
    expect(st).toMatchObject({ matches: 1, wins: 1, losses: 0, kills: 20, hs: 9, mvps: 4 });
    expect((await store.stats(a.id, 'casual')).matches).toBe(0);
    const h = await store.history(b.id, 10);
    expect(h[0]).toMatchObject({ matchId: 'm-1', won: false, mmrDelta: -50, score: [13, 7] });
    expect(await store.leaderboard(10)).toEqual([]); // erst nach 5 Platzierungsspielen

    expect(await store.setPenalty(b.id, Date.now() + 60_000, 'test')).toBe(1);
    expect(await store.setPenalty(b.id, Date.now() + 120_000, 'test2')).toBe(2);
    expect((await store.getPenalty(b.id))?.reason).toBe('test2');
    await store.recordAbandon(b.id);
    expect((await store.userById(b.id))?.abandons).toBe(1);
  });
});
