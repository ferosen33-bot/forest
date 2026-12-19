import { describe, expect, it } from 'vitest';
import { computeRatingChanges, parseRank, rankFor, rankInfo, RANKS, RANK_TIERS, RATING } from '../src';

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
    expect(rankFor(1000, RATING.placementMatches)).toBe('Operator I');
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

describe('Signal-Ränge', () => {
  it('15 Ränge, aufsteigende Schwellen, je Stufe I–III', () => {
    expect(RANKS).toHaveLength(15);
    for (let i = 1; i < RANKS.length; i++) expect(RANKS[i].min).toBeGreaterThan(RANKS[i - 1].min);
    expect(RANKS.map((r) => r.name).slice(0, 3)).toEqual(['Rekrut I', 'Rekrut II', 'Rekrut III']);
    expect(RANKS[14].name).toBe('Apex III');
    expect(new Set(RANKS.map((r) => r.tier)).size).toBe(RANK_TIERS.length);
  });

  it('rankInfo: Fortschritt, nächster Rang, Platzierung', () => {
    const p = RATING.placementMatches;
    expect(rankInfo(1000, 2)).toMatchObject({ index: -1, placement: { played: 2, of: p } });
    const r = rankInfo(1000, p);
    expect(r.name).toBe('Operator I');
    expect(r.next).toBe('Operator II');
    expect(r.progress).toBeCloseTo(0.5, 2); // 950..1050
    expect(rankInfo(5000, p)).toMatchObject({ name: 'Apex III', progress: 1, next: null });
    expect(rankInfo(-50, p).name).toBe('Rekrut I');
  });

  it('parseRank ordnet Server-Bezeichnungen zu', () => {
    expect(parseRank('Spectre II')).toBe(10);
    expect(parseRank('Platzierung 1/5')).toBe(-1);
    expect(parseRank(undefined)).toBe(-1);
    for (let i = 0; i < RANKS.length; i++) expect(parseRank(rankFor(RANKS[i].min, p0()))).toBe(i);
  });
});

function p0() {
  return RATING.placementMatches;
}

