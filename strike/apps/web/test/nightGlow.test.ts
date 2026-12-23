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

  it('jedes gezeichnete Stück liegt auf Boden: nichts schwebt über Treppenlöchern, nichts steckt in Wänden', () => {
    const solids = map.brushes.filter((b) => !b.noCollide);
    let n = 0;
    for (const p of pools)
      for (const s of p.parts!) {
        const a = (s.a0 + s.a1) / 2,
          b = (s.b0 + s.b1) / 2;
        const x = p.c[0] + p.u[0] * a + p.v[0] * b,
          z = p.c[2] + p.u[2] * a + p.v[2] * b,
          y = s.y - 0.025;
        const over = solids.filter((t) => x > t.min.x - 1e-6 && x < t.max.x + 1e-6 && z > t.min.z - 1e-6 && z < t.max.z + 1e-6);
        expect(Math.abs(y) < 1e-6 || over.some((t) => Math.abs(t.max.y - y) < 1e-6)).toBe(true);
        expect(over.some((t) => x > t.min.x + 0.01 && x < t.max.x - 0.01 && z > t.min.z + 0.01 && z < t.max.z - 0.01 && t.min.y < y + 0.05 && t.max.y > y + 0.07)).toBe(false);
        expect(Math.abs(s.y - p.c[1])).toBeLessThanOrEqual(0.301);
        n++;
      }
    // zusammengefasst: höchstens ein paar tausend Rechtecke
    expect(n).toBeGreaterThan(pools.length);
    expect(n).toBeLessThan(6000);
  });

  it('Flecken liegen auf dem Fußboden, nicht oben auf Automaten und Kisten; an Kanten sind sie abgeschnitten', () => {
    // Lampe über dem Spielautomaten bei (−20 | 21): Fleck gehört auf den Hallenboden
    const lamp = pools.find((p) => Math.abs(p.c[0] + 20) < 0.01 && Math.abs(p.c[2] - 21) < 0.01 && p.u[0] > 3.5 && p.c[1] < 3)!;
    expect(lamp.c[1]).toBeLessThan(0.3);
    const share = (p: (typeof pools)[number]) => p.parts!.reduce((s, q) => s + (q.a1 - q.a0) * (q.b1 - q.b0), 0) / 4;
    expect(pools.filter((p) => p.c[1] > 2 && share(p) < 0.75).length).toBeGreaterThan(0);
    for (const p of pools) expect(share(p)).toBeLessThanOrEqual(1.0001);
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
