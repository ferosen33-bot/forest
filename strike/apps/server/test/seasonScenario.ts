import { expect } from 'vitest';
import { RATING, softResetMmr, type MatchResult } from '@strike/shared';
import type { Store } from '../src/store';

/** Gemeinsamer Ablauf für MemoryStore und PgStore: Saisonwechsel mit Archiv und Soft-Reset. */
export async function seasonScenario(store: Store, tag: string) {
  const s1 = await store.season();
  const a = await store.createUser(`Saison${tag}A`, 'scrypt$x$y', false);
  const b = await store.createUser(`Saison${tag}B`, 'scrypt$x$y', false);
  const g = await store.createUser(`Saison${tag}G`, null, true);
  // A: 6 Ranked-Siege (platziert, MMR +300), B: 2 Niederlagen (unplatziert)
  for (let i = 0; i < 6; i++) {
    const r: MatchResult = {
      matchId: `${tag}-s-${i}`,
      mode: 'competitive',
      ranked: true,
      mapId: 'dustfront',
      winner: 1,
      score: [13, 5],
      rounds: 18,
      durationSec: 1500,
      players: [
        { id: 1, name: a.name, team: 1, bot: false, kills: 20, deaths: 8, assists: 2, hs: 8, shots: 200, hits: 90, damage: 2000, mvps: 3, abandoned: false },
        { id: 2, name: b.name, team: 2, bot: false, kills: 8, deaths: 20, assists: 1, hs: 2, shots: 200, hits: 50, damage: 900, mvps: 0, abandoned: false },
      ],
    };
    await store.saveMatch(
      r,
      new Map([
        [1, { userId: a.id, mmrBefore: 1000 + i * 50, mmrDelta: 50 }],
        [2, i < 2 ? { userId: b.id, mmrBefore: 1000, mmrDelta: -40 } : {}],
      ]),
      null,
    );
  }
  const aBefore = (await store.userById(a.id))!;
  expect(aBefore.mmr).toBe(1300);
  expect(aBefore.rankedMatches).toBe(6);
  expect((await store.stats(a.id, 'ranked')).matches).toBe(6);
  const lb1 = (await store.leaderboard(100)).map((x) => x.name);
  expect(lb1).toContain(a.name);

  const r = await store.rolloverSeason();
  expect(r.from.id).toBe(s1.id);
  expect(r.to.id).toBe(s1.id + 1);
  expect(r.to.name).toBe(`Saison ${s1.id + 1}`);
  expect(r.archived).toBeGreaterThanOrEqual(2);
  expect((await store.season()).id).toBe(s1.id + 1);

  // Soft-Reset: halber Abstand zur Startwertung, Platzierung neu
  const aAfter = (await store.userById(a.id))!;
  expect(aAfter.mmr).toBe(softResetMmr(1300));
  expect(aAfter.mmr).toBe(RATING.start + 150);
  expect(aAfter.rankedMatches).toBe(0);
  expect((await store.userById(b.id))!.mmr).toBe(softResetMmr(920));
  expect((await store.userById(g.id))!.mmr).toBe(RATING.start);

  // Archiv: Endrang der alten Saison bleibt, Gast nicht archiviert
  const past = await store.seasonResults(a.id);
  expect(past[0]).toMatchObject({ season: s1.id, matches: 6 });
  expect(past[0].rank).not.toBe('Unplatziert');
  expect((await store.seasonResults(b.id))[0]).toMatchObject({ season: s1.id, rank: 'Unplatziert', matches: 2 });
  expect(await store.seasonResults(g.id)).toEqual([]);

  // Neue Saison: Statistik leer, Rangliste ohne A (erst nach neuen Platzierungsspielen), alte Statistik abrufbar
  expect((await store.stats(a.id, 'ranked')).matches).toBe(0);
  expect((await store.stats(a.id, 'ranked', s1.id)).matches).toBe(6);
  expect((await store.leaderboard(100)).map((x) => x.name)).not.toContain(a.name);
  // Neues Match landet in der neuen Saison
  await store.saveMatch(
    { matchId: `${tag}-s-new`, mode: 'competitive', ranked: true, mapId: 'neon', winner: 2, score: [4, 13], rounds: 17, durationSec: 1400, players: [{ id: 1, name: a.name, team: 1, bot: false, kills: 5, deaths: 15, assists: 0, hs: 1, shots: 100, hits: 30, damage: 600, mvps: 0, abandoned: false }] },
    new Map([[1, { userId: a.id, mmrBefore: 1150, mmrDelta: -60 }]]),
    null,
  );
  expect((await store.stats(a.id, 'ranked')).matches).toBe(1);
  expect((await store.userById(a.id))!.mmr).toBe(1090);
  return { a, b };
}
