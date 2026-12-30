import { expect } from 'vitest';
import { RATING, rankIndex, softResetMmr, type MatchResult } from '@strike/shared';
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

  // Laufbahn: höchster Rang erst nach der Platzierung (ab dem 5. Spiel: 1250, dann 1300), noch keine Saison beendet
  expect(await store.career(a.id)).toEqual({ matches: 6, wins: 6, kills: 120, hs: 48, mvps: 18, zeWins: 0, peak: rankIndex(1300), seasons: 0, bestSeason: -1, items: [], level: 1, bonds: [], guns: {} });
  expect(await store.career(b.id)).toMatchObject({ matches: 2, wins: 0, peak: -1 });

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
  // Laufbahn über den Saisonwechsel hinweg: höchster Rang bleibt, B war nicht platziert ⇒ keine Saison-Belohnung
  expect(await store.career(a.id)).toMatchObject({ matches: 7, wins: 6, peak: rankIndex(1300), seasons: 1, bestSeason: rankIndex(1300) });
  expect(await store.career(b.id)).toMatchObject({ seasons: 0, bestSeason: -1 });
  // Zombie Escape zählt eigene Siege, abgebrochene Matches zählen nicht
  const ze = (id: string, abandoned: boolean): MatchResult => ({ matchId: `${tag}-ze-${id}`, mode: 'zombie', ranked: false, mapId: 'ze_outbreak', winner: 1, score: [3, 1], rounds: 4, durationSec: 900, players: [{ id: 1, name: a.name, team: 1, bot: false, kills: 30, deaths: 1, assists: 0, hs: 10, shots: 300, hits: 200, damage: 4000, mvps: 0, abandoned }] });
  await store.saveMatch(ze('1', false), new Map([[1, { userId: a.id }]]), null);
  await store.saveMatch(ze('2', true), new Map([[1, { userId: a.id }]]), null);
  expect(await store.career(a.id)).toMatchObject({ matches: 8, wins: 7, zeWins: 1, kills: 155 });
  return { a, b };
}
