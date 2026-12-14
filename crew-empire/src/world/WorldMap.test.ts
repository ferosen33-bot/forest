import { describe, expect, it } from 'vitest';
import { RoadGraph } from './RoadGraph';
import { HIGHWAYS, lineX, lineZ, RoadMask, SOLARA_I0, SOLARA_K0, TOWNS, townAt, townOfPoint, WORLD, XS, ZS } from './WorldMap';

describe('Großkarte', () => {
  const mask = new RoadMask();
  const net = new RoadGraph(XS, 2.6, 9, ZS, mask);

  it('Solara Bay liegt genau auf den alten Straßenlinien', () => {
    expect(lineX(SOLARA_I0)).toBe(-145);
    expect(lineZ(SOLARA_K0)).toBe(-145);
    expect(lineX(SOLARA_I0 + 5)).toBe(145);
  });

  it('Städte überschneiden sich nicht und liegen im Land', () => {
    for (const a of TOWNS) {
      expect(lineX(a.i0)).toBeGreaterThan(WORLD.minX);
      expect(lineZ(a.k0)).toBeGreaterThan(WORLD.minZ);
      expect(lineZ(a.k1)).toBeLessThan(WORLD.maxZ);
      for (const b of TOWNS) {
        if (a === b) continue;
        const apart = a.i1 < b.i0 || b.i1 < a.i0 || a.k1 < b.k0 || b.k1 < a.k0;
        expect(apart).toBe(true);
      }
    }
  });

  it('alle Städte sind über Landstraßen verbunden', () => {
    const c = (t: (typeof TOWNS)[number]) => ({ x: lineX(t.i0), z: lineZ(t.k0) });
    for (const a of TOWNS) for (const b of TOWNS) {
      const p = net.path(net.nearest(c(a).x, c(a).z).i, net.nearest(c(a).x, c(a).z).k, net.nearest(c(b).x, c(b).z).i, net.nearest(c(b).x, c(b).z).k);
      const last = p.at(-1)!;
      expect(townAt(last.i, last.k)).toBe(b);
      // jeder Schritt folgt einer befahrbaren Kante
      for (let s = 1; s < p.length; s++) {
        const di = p[s].i - p[s - 1].i, dk = p[s].k - p[s - 1].k;
        const d = di === 1 ? 0 : dk === 1 ? 1 : di === -1 ? 2 : 3;
        expect(mask.has(p[s - 1].i, p[s - 1].k, d)).toBe(true);
      }
    }
  });

  it('Landstraßen-Knoten außerhalb der Städte gelten als ländlich', () => {
    const [i, k] = HIGHWAYS[0].pts[0];
    expect(townAt(i, k)?.id).toBe('solara');
    expect(mask.isRural(i - 3, k)).toBe(true);
    expect(mask.isRural(i + 1, k)).toBe(false);
  });

  it('Wegsuche bleibt auf Straßen und kommt ans Ziel', () => {
    const r = net.route(-140, -30, lineX(4) + 5, lineZ(4) + 5);
    expect(r.length).toBeGreaterThan(10);
    expect(townOfPoint(r.at(-2)!.x, r.at(-2)!.z)?.id).toBe('palmvale');
  });

  it('nearest wählt nur Knoten mit Straße', () => {
    const n = net.nearest(lineX(12) + 3, lineZ(4));
    expect(net.validDirs(n.i, n.k).length).toBeGreaterThan(0);
  });

  it('Stoppschilder: nur außerhalb Solara, Vierer-Kreuzung alle, Einmündung nur der Seitenarm', () => {
    const m = new RoadMask();
    for (let i = 20; i <= 25; i++) for (let k = 12; k <= 17; k++) for (const d of [0, 1, 2, 3] as const) expect(m.stop(i, k, d)).toBe(false);
    // Palmvale (4,4) ist eine Vierer-Kreuzung im Ort
    for (const d of [0, 1, 2, 3] as const) expect(m.stop(4, 4, d)).toBe(true);
    // Rand von Palmvale (4,3): Einmündung von Süden (Richtung Norden = 3) hält, Querverkehr nicht
    expect(m.stop(4, 3, 3)).toBe(true);
    expect(m.stop(4, 3, 0)).toBe(false);
    expect(m.stop(4, 3, 2)).toBe(false);
  });
});
