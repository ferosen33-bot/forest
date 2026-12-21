import { describe, expect, it } from 'vitest';
import { AnimThrottle, LOD, animInterval } from '../src/game/render/lod';

describe('Figuren-Detailstufe', () => {
  it('animiert in Kampfentfernung jedes Bild, weiter weg und außer Sicht seltener', () => {
    expect(animInterval(5, true)).toBe(1);
    expect(animInterval(LOD.near, true)).toBe(1);
    expect(animInterval(LOD.near + 1, true)).toBe(2);
    expect(animInterval(LOD.mid + 1, true)).toBe(3);
    expect(animInterval(5, false)).toBe(LOD.offscreen);
  });

  it('verliert keine Animationszeit beim Drosseln', () => {
    const th = new AnimThrottle(0);
    let total = 0;
    let steps = 0;
    for (let i = 0; i < 300; i++) {
      const r = th.step(1 / 60, 3);
      if (r !== null) {
        total += r;
        steps++;
      }
    }
    expect(steps).toBe(100);
    expect(total).toBeCloseTo(300 / 60, 5);
  });

  it('Zustandswechsel erzwingen sofort einen Schritt', () => {
    const th = new AnimThrottle(0);
    expect(th.step(1 / 60, 6)).toBeNull();
    const r = th.step(1 / 60, 6, true);
    expect(r).toBeCloseTo(2 / 60, 6);
  });

  it('staffelt Figuren über die Bilder', () => {
    const a = new AnimThrottle(0);
    const b = new AnimThrottle(1);
    const fa: number[] = [];
    const fb: number[] = [];
    for (let i = 0; i < 6; i++) {
      if (a.step(0.016, 3) !== null) fa.push(i);
      if (b.step(0.016, 3) !== null) fb.push(i);
    }
    expect(fa).not.toEqual(fb);
  });
});
