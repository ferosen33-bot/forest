import { describe, expect, it } from 'vitest';
import { getMap } from '@strike/shared';
import { facadePlan } from '../src/game/render/facades';
import { planGlow } from '../src/game/render/nightGlow';

describe('Nacht-Lichtflecken (Neon)', () => {
  const map = getMap('neon');
  const glow = planGlow(map, facadePlan(map));
  const pools = glow.filter((q) => q.kind === 'pool');
  const halos = glow.filter((q) => q.kind === 'halo');

  it('je Neonschild ein Lichthof, dazu viele Bodenflecken', () => {
    expect(halos.length).toBe(map.decor.filter((d) => d.kind === 'neon_sign').length + facadePlan(map).halos.length);
    expect(pools.length).toBeGreaterThan(map.lights.length);
    expect(planGlow(map, facadePlan(map))).toEqual(glow);
  });

  it('Bodenflecken liegen flach knapp über einer Bodenfläche innerhalb der Map', () => {
    const B = map.bounds;
    const tops = new Set<number>([0, ...map.brushes.map((b) => Math.round(b.max.y * 1000))]);
    for (const p of pools) {
      expect(p.u[1]).toBe(0);
      expect(p.v[1]).toBe(0);
      expect(p.c[0]).toBeGreaterThanOrEqual(B.min.x);
      expect(p.c[0]).toBeLessThanOrEqual(B.max.x);
      expect(p.c[2]).toBeGreaterThanOrEqual(B.min.z);
      expect(p.c[2]).toBeLessThanOrEqual(B.max.z);
      expect(tops.has(Math.round((p.c[1] - 0.025) * 1000))).toBe(true);
    }
  });

  it('Helligkeit bleibt gedämpft (keine weißen Flächen)', () => {
    for (const q of glow) for (const c of q.color) expect(c).toBeLessThanOrEqual(0.7);
  });
});

describe('Lichthöfe der Innenwand-Leuchten (Tag-Map)', () => {
  it('IRONWORKS: nur die Wand-Lichthöfe der Halle, senkrecht an der Wand, gedämpft', () => {
    const map = getMap('ironworks');
    const plan = facadePlan(map);
    const glow = planGlow(map, plan, false);
    expect(plan.halos.length).toBeGreaterThan(5);
    expect(glow.length).toBe(plan.halos.length);
    for (const q of glow) {
      expect(q.kind).toBe('halo');
      // senkrechte Fläche: v zeigt nach oben, u waagerecht
      expect(q.u[1]).toBe(0);
      expect(q.v[0]).toBe(0);
      expect(q.v[2]).toBe(0);
      for (const c of q.color) expect(c).toBeLessThanOrEqual(0.3);
    }
  });
});
