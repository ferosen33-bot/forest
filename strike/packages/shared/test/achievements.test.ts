import { describe, expect, it } from 'vitest';
import { achieved, ACHIEVEMENTS, emptyCareer, ITEMS } from '../src';

describe('Erfolge', () => {
  it('am Anfang keiner, am Ende alle; Kennungen eindeutig und für Steam gültig', () => {
    expect(achieved(emptyCareer())).toEqual([]);
    const all = { matches: 9999, wins: 9999, kills: 99999, hs: 9999, mvps: 9999, zeWins: 9999, peak: 14, seasons: 9, bestSeason: 14, items: ITEMS.map((i) => i.id) };
    expect(achieved(all)).toHaveLength(ACHIEVEMENTS.length);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    expect(new Set(ACHIEVEMENTS.map((a) => a.name)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect(a.id).toMatch(/^[A-Z0-9_]{2,40}$/);
  });

  it('Grenzen stimmen', () => {
    const c = emptyCareer();
    expect(achieved({ ...c, matches: 1 })).toEqual(['MATCH_1']);
    expect(achieved({ ...c, kills: 99 })).toEqual([]);
    expect(achieved({ ...c, kills: 100 })).toEqual(['KILL_100']);
    expect(achieved({ ...c, peak: 0 })).toEqual(['RANK_PLACED']);
    expect(achieved({ ...c, peak: 6 })).toEqual(['RANK_PLACED', 'RANK_VANGUARD']);
    const glove = ITEMS.find((i) => i.kind === 'glove' && i.rarity !== 'ikone')!.id;
    const outfit = ITEMS.find((i) => i.kind === 'outfit' && i.rarity !== 'ikone')!.id;
    expect(achieved({ ...c, items: [glove] })).toEqual(['CASE_1']);
    expect(achieved({ ...c, items: [glove, outfit] })).toEqual(['CASE_1', 'DRESSED']);
    expect(achieved({ ...c, items: [ITEMS.find((i) => i.rarity === 'ikone')!.id] })).toContain('CASE_RARE');
  });
});
