import { describe, expect, it } from 'vitest';
import { mountainHeightFn, type MountainOptions } from '../src/game/render/mountains';

describe('Bergkette (Frostline-Kulisse)', () => {
  const o: MountainOptions = { cx: 0, cz: 0, r0: 184, r1: 584, height: 300, fogDensity: 0.009, seed: 1234, openAt: -1.1, openWidth: 0.6 };
  const h = mountainHeightFn(o);
  const ring = (r: number, a0 = 0, a1 = Math.PI * 2, n = 720) => Array.from({ length: n }, (_, i) => a0 + ((a1 - a0) * i) / n).map((a) => h(Math.cos(a) * r, Math.sin(a) * r));

  it('Innenrand liegt unter dem Boden (keine Wand direkt hinter der Map)', () => {
    expect(Math.max(...ring(o.r0))).toBeLessThan(0);
  });

  it('Gipfelband erreicht echte Berghöhe, aber nicht über die Vorgabe hinaus', () => {
    const mid = ring(o.r0 + (o.r1 - o.r0) * 0.5);
    expect(Math.max(...mid)).toBeGreaterThan(o.height * 0.35);
    expect(Math.max(...mid)).toBeLessThan(o.height * 1.3);
  });

  it('in Richtung des Wahrzeichens deutlich niedriger', () => {
    const r = o.r0 + (o.r1 - o.r0) * 0.5;
    const open = ring(r, o.openAt! - 0.15, o.openAt! + 0.15, 60);
    const rest = ring(r);
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(avg(open)).toBeLessThan(avg(rest) * 0.5);
  });

  it('deterministisch je Seed', () => {
    const h2 = mountainHeightFn(o);
    expect(h2(250, -120)).toBe(h(250, -120));
    expect(mountainHeightFn({ ...o, seed: 99 })(250, -120)).not.toBe(h(250, -120));
  });
});
