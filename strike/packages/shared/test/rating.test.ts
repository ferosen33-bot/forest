import { describe, expect, it } from 'vitest';
import { computeRatingChanges, rankFor, RATING } from '../src';

const team = (t: 1 | 2, mmr = 1000, matches = 20) => Array.from({ length: 5 }, () => ({ mmr, matches, team: t, impact: 0.2, abandoned: false }));

describe('Rating', () => {
  it('Gleich starke Teams: Gewinner +16, Verlierer −16', () => {
    const d = computeRatingChanges([...team(1), ...team(2)], 1);
    expect(d.slice(0, 5)).toEqual([16, 16, 16, 16, 16]);
    expect(d.slice(5)).toEqual([-16, -16, -16, -16, -16]);
  });
  it('Außenseitersieg bringt mehr', () => {
    const d = computeRatingChanges([...team(1, 900), ...team(2, 1100)], 1);
    expect(d[0]).toBeGreaterThan(20);
  });
  it('Platzierungsspiele zählen doppelt, Rang erst danach', () => {
    const d = computeRatingChanges([...team(1, 1000, 0), ...team(2)], 1);
    expect(d[0]).toBe(32);
    expect(rankFor(1000, 2)).toContain('Platzierung');
    expect(rankFor(1000, RATING.placementMatches)).toBe('Silber I');
  });
  it('Spielabbruch wird bestraft, auch bei Sieg', () => {
    const players = [...team(1), ...team(2)];
    players[0].abandoned = true;
    const d = computeRatingChanges(players, 1);
    expect(d[0]).toBe(-RATING.abandonPenalty);
  });
  it('Leistung skaliert maximal ±20 %', () => {
    const p = [...team(1), ...team(2)];
    p[0].impact = 0.6;
    p[1].impact = 0;
    const d = computeRatingChanges(p, 1);
    expect(d[0]).toBe(19);
    expect(d[1]).toBe(13);
  });
});
