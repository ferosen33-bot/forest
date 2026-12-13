import { describe, expect, it } from 'vitest';
import { uiScale } from './Desktop';

describe('PC-Oberfläche', () => {
  it('wächst auf großen Bildschirmen mit, aber begrenzt', () => {
    expect(uiScale(900, 420)).toBe(1);
    expect(uiScale(1600, 900)).toBeCloseTo(1.45, 2);
    expect(uiScale(3840, 2160)).toBe(1.75);
    expect(uiScale(2560, 700)).toBeLessThan(1.2);
  });
});
