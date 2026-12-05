import { describe, expect, it } from 'vitest';
import { addXp, maxCrewSize, MAX_LEVEL, recruitCost, xpToNext } from './Progression';

describe('Progression', () => {
  it('Erfahrungskurve steigt streng an', () => {
    for (let l = 1; l < MAX_LEVEL; l++) expect(xpToNext(l + 1)).toBeGreaterThan(xpToNext(l));
  });

  it('steigt bei genug XP auch mehrere Level auf einmal auf', () => {
    const s = { level: 1, xp: 0 };
    const ups = addXp(s, xpToNext(1) + xpToNext(2) + 5);
    expect(ups).toBe(2);
    expect(s.level).toBe(3);
    expect(s.xp).toBe(5);
  });

  it('bleibt beim Maximallevel stehen', () => {
    const s = { level: MAX_LEVEL - 1, xp: 0 };
    addXp(s, 10_000_000);
    expect(s.level).toBe(MAX_LEVEL);
    expect(s.xp).toBe(0);
  });

  it('Crew wächst mit dem Level, aber begrenzt', () => {
    expect(maxCrewSize(1)).toBe(2);
    expect(maxCrewSize(10)).toBe(7);
    expect(maxCrewSize(50)).toBe(12);
  });

  it('Rekrutieren wird teurer', () => {
    expect(recruitCost(3)).toBeGreaterThan(recruitCost(2));
  });
});
