import { describe, expect, it } from 'vitest';
import { addRace, cleanStats } from './Cloud';
import { trackLength } from '../game/Race';

const zero = { name: 'A', wins: 0, podiums: 0, races: 0, bestKmh: 0 };

describe('Rennbilanz', () => {
  it('zählt Siege und Podest nur gegen echte Gegner', () => {
    const solo = addRace(zero, 1, 1, 90);
    expect(solo).toMatchObject({ races: 1, wins: 0, podiums: 0, bestKmh: 90 });
    const win = addRace(solo, 1, 3, 80);
    expect(win).toMatchObject({ races: 2, wins: 1, podiums: 1, bestKmh: 90 });
    const third = addRace(win, 3, 4, 120.04);
    expect(third).toMatchObject({ races: 3, wins: 1, podiums: 2, bestKmh: 120 });
    expect(addRace(third, 4, 4, 9999).bestKmh).toBe(400);
  });

  it('säubert fremde Einträge', () => {
    expect(cleanStats(undefined)).toBeNull();
    expect(cleanStats({ name: '<b>X</b>\u0007' + 'y'.repeat(40), wins: -3, races: 'viel', bestKmh: Infinity, podiums: 2.7 }))
      .toEqual({ name: '<b>X</b>' + 'y'.repeat(10), wins: 0, podiums: 2, races: 0, bestKmh: 0 });
    expect(cleanStats({})?.name).toBe('Fahrer');
  });

  it('misst die Strecke über alle Kontrollpunkte', () => {
    expect(trackLength({ x: 0, z: 0 }, [{ x: 3, z: 4 }, { x: 3, z: 14 }])).toBe(15);
    expect(trackLength({ x: 1, z: 1 }, [])).toBe(0);
  });
});
