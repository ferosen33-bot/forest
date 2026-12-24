import { expect } from 'vitest';
import { computeRatingChanges, expected, ownedFrame, parseRank, RANKS, rankFor, rankIndex, RATING, softResetMmr, type MatchResult } from '@strike/shared';
import { findMatches, type QueueEntry } from '../src/matchmaking';
import type { Store } from '../src/store';

/** Reproduzierbarer Zufall */
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mean = (x: number[]) => x.reduce((s, v) => s + v, 0) / x.length;
const ranksOf = (x: number[]) => x.map((v) => x.filter((w) => w < v).length + x.filter((w) => w === v).length / 2);
function spearman(a: number[], b: number[]) {
  const x = ranksOf(a),
    y = ranksOf(b),
    mx = mean(x),
    my = mean(y);
  let sxy = 0,
    sx = 0,
    sy = 0;
  x.forEach((v, i) => {
    sxy += (v - mx) * (y[i] - my);
    sx += (v - mx) ** 2;
    sy += (y[i] - my) ** 2;
  });
  return sxy / Math.sqrt(sx * sy);
}

export interface SeasonReport {
  matches: number;
  perPlayer: [number, number];
  corr: number;
  meanMmr: number;
  /** mittlere Abweichung der Wertung von der wahren Stärke */
  error: number;
  spread: number;
  gap: number;
  favourite: number;
  tiers: number[];
}

/**
 * Zwei komplette Ranked-Saisons mit erfundenen Konten: Jeder hat eine verborgene wahre Stärke, sucht abends (auch zu zweit oder dritt) ein
 * Match, die echte Spielersuche bildet Teams, der Ausgang wird nach wahrer Stärke gewürfelt, die echte Wertung und Speicherung rechnen.
 */
export async function fullSeason(store: Store, tag: string, o: { players: number; evenings: number; seed?: number; dmgScale?: number }) {
  const r = rng(o.seed ?? 7);
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
  const people: { id: string; name: string; skill: number }[] = [];
  for (let i = 0; i < o.players; i++) people.push({ ...(await store.createUser(`${tag}${i}`, 'scrypt$x$y', false)), skill: 1000 + normal() * 280 });
  let no = 0;
  const season = async (): Promise<SeasonReport> => {
    const count = new Map(people.map((p) => [p.id, 0]));
    const first = no;
    const gaps: number[] = [];
    let fav = 0;
    for (let e = 0; e < o.evenings; e++) {
      const here = people.filter(() => r() < 0.7);
      for (let game = 0; game < 2; game++) {
        const queue: QueueEntry[] = [];
        let now = 0;
        for (let i = 0; i < here.length; ) {
          const n = r() < 0.7 ? 1 : r() < 0.6 ? 2 : 3;
          const g = here.slice(i, i + n);
          i += n;
          for (const p of g) {
            const u = (await store.userById(p.id))!;
            queue.push({ id: p.id, userId: p.id, name: p.name, mmr: u.mmr, matches: u.rankedMatches, joinedAt: now, ...(g.length > 1 ? { group: `g${i}`, groupSize: g.length } : {}) } as QueueEntry);
          }
          now += 1000;
        }
        for (let wait = 0; wait < 20 && queue.length >= 10; wait++) {
          now += 5000;
          for (const m of findMatches(queue, now)) {
            for (const x of m.entries) queue.splice(queue.indexOf(x), 1);
            const skill = (x: QueueEntry) => people.find((p) => p.id === x.userId)!.skill;
            const team = (t: 1 | 2) => m.entries.filter((x) => m.teams[x.id] === t);
            const p1 = expected(mean(team(1).map(skill)), mean(team(2).map(skill)));
            const winner = r() < p1 ? 1 : 2;
            gaps.push(Math.abs(m.avg[0] - m.avg[1]));
            fav += +((m.avg[0] >= m.avg[1] ? 1 : 2) === winner);
            const dmg = m.entries.map((x) => 1200 * Math.exp((skill(x) - 1000) / (o.dmgScale ?? 900) + normal() * 0.25));
            const left = r() < 0.03 ? Math.floor(r() * 10) : -1;
            const res: MatchResult = {
              matchId: `${tag}-${no++}`,
              mode: 'competitive',
              ranked: true,
              mapId: 'dustfront',
              winner,
              score: winner === 1 ? [13, 7] : [7, 13],
              rounds: 20,
              durationSec: 1900,
              players: m.entries.map((x, i) => ({ id: i + 1, name: x.name, team: m.teams[x.id], bot: false, kills: Math.round(dmg[i] / 100), deaths: 14, assists: 3, hs: 4, shots: 300, hits: 80, damage: Math.round(dmg[i]), mvps: 2, abandoned: i === left })),
            };
            const total = (t: number) => res.players.filter((p) => p.team === t).reduce((s, p) => s + p.damage, 0);
            const delta = computeRatingChanges(m.entries.map((x, i) => ({ mmr: x.mmr, matches: x.matches, team: m.teams[x.id], impact: res.players[i].damage / total(m.teams[x.id]), abandoned: i === left })), winner);
            await store.saveMatch(res, new Map(m.entries.map((x, i) => [i + 1, { userId: x.userId, mmrBefore: x.mmr, mmrDelta: delta[i] }])), null);
            for (const x of m.entries) count.set(x.userId, count.get(x.userId)! + 1);
          }
        }
      }
    }
    const mmr = await Promise.all(people.map(async (p) => (await store.userById(p.id))!.mmr));
    const tiers = [0, 0, 0, 0, 0];
    for (const v of mmr) tiers[RANKS[rankIndex(v)].tier]++;
    const c = [...count.values()];
    // Die Datenbank hat jedes Match genau einmal gezählt
    for (const p of people) expect((await store.stats(p.id, 'ranked')).matches).toBe(count.get(p.id));
    return { matches: no - first, perPlayer: [Math.min(...c), Math.max(...c)], corr: spearman(people.map((p) => p.skill), mmr), meanMmr: mean(mmr), error: mean(people.map((p, i) => Math.abs(p.skill - mmr[i]))), spread: Math.sqrt(mean(mmr.map((v) => (v - mean(mmr)) ** 2))), gap: mean(gaps), favourite: fav / gaps.length, tiers };
  };

  const one = await season();
  const before = new Map(await Promise.all(people.map(async (p) => [p.id, (await store.userById(p.id))!] as const)));
  const board = (await store.leaderboard(200)).filter((x) => x.name.startsWith(tag));
  expect(board.length).toBe(people.filter((p) => before.get(p.id)!.rankedMatches >= RATING.placementMatches).length);
  expect(board.every((x, i) => !i || board[i - 1].mmr >= x.mmr)).toBe(true);

  const roll = await store.rolloverSeason();
  for (const p of people) {
    const b = before.get(p.id)!,
      u = (await store.userById(p.id))!;
    expect(u.mmr).toBe(softResetMmr(b.mmr));
    expect(u.rankedMatches).toBe(0);
    const past = (await store.seasonResults(p.id))[0];
    expect(past).toMatchObject({ season: roll.from.id, matches: b.rankedMatches });
    expect(past.rank).toBe(b.rankedMatches >= RATING.placementMatches ? rankFor(b.mmr, b.rankedMatches) : 'Unplatziert');
    const c = await store.career(p.id);
    expect(c.bestSeason).toBe(parseRank(past.rank));
    expect(c.seasons).toBe(b.rankedMatches >= RATING.placementMatches ? 1 : 0);
    // Den Saison-Rahmen gibt es genau für beendete Saisons
    expect(!!ownedFrame('f_season', c)).toBe(c.seasons > 0);
  }
  expect((await store.leaderboard(200)).filter((x) => x.name.startsWith(tag))).toEqual([]);
  const two = await season();
  return { one, two, skillTiers: people.reduce((t, p) => (t[RANKS[rankIndex(p.skill)].tier]++, t), [0, 0, 0, 0, 0]) };
}
