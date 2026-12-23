import { describe, expect, it } from 'vitest';
import { flashLevel } from '../src/game/render/viewmodel';

describe('Mündungsfeuer', () => {
  it.each([30, 60, 144, 240, 360])('wird bei %i Bildern/s nie negativ (auch nicht im letzten Bild)', (fps) => {
    let t = 0;
    const levels: number[] = [];
    while (t < 1) {
      t += 1 / fps / 0.05;
      levels.push(flashLevel(t));
    }
    expect(Math.min(...levels)).toBeGreaterThanOrEqual(0);
    expect(levels.at(-1)).toBeCloseTo(0, 5);
  });
});
