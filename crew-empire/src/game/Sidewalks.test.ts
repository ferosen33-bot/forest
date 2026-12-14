import { describe, expect, it } from 'vitest';
import { cornerPos, crossingPoints, legsFrom, nearestCorner, type GridSpec } from './Sidewalks';

// gleiche Maße wie die Stadt: 5 Blöcke à 44 m, Straßen 14 m
const road = 14, block = 44, n = 5;
const half = (n * block + (n + 1) * road) / 2;
const g: GridSpec = { road, centers: Array.from({ length: n + 1 }, (_, i) => -half + road / 2 + i * (block + road)) };

describe('Gehwegnetz', () => {
  it('Ecken liegen auf dem Gehweg und genau auf der Linie der Zebrastreifen', () => {
    const [x, z] = cornerPos({ ix: 2, iz: 1, sx: 1, sz: 0 }, g);
    // Zebrastreifen: road/2 + 1,8 m von der Kreuzungsmitte
    expect(g.centers[3] - x).toBeCloseTo(road / 2 + 1.8);
    expect(z - g.centers[1]).toBeCloseTo(road / 2 + 1.8);
  });

  it('Innenecke: zwei Wege am Block, zwei Übergänge', () => {
    const legs = legsFrom({ ix: 2, iz: 2, sx: 1, sz: 1 }, g);
    expect(legs.length).toBe(4);
    expect(legs.filter((l) => l.crossing).length).toBe(2);
  });

  it('am Stadtrand kein Übergang ins Leere', () => {
    const legs = legsFrom({ ix: 0, iz: 0, sx: 0, sz: 0 }, g);
    expect(legs.every((l) => !l.crossing)).toBe(true);
  });

  it('Übergang führt über genau eine Straße zur gegenüberliegenden Ecke derselben Kreuzung', () => {
    for (const from of [{ ix: 1, iz: 3, sx: 1, sz: 0 }, { ix: 3, iz: 2, sx: 0, sz: 1 }] as const) {
      for (const leg of legsFrom(from, g).filter((l) => l.crossing)) {
        const [ax, az] = cornerPos(from, g);
        const [bx, bz] = cornerPos(leg.to, g);
        const c = leg.crossing!;
        // Gehrichtung = Achse des Übergangs, Länge = Straße + 2 × Abstand zur Kante
        if (c.axis === 0) { expect(az).toBeCloseTo(bz); expect(Math.abs(bx - ax)).toBeCloseTo(road + 3.6); }
        else { expect(ax).toBeCloseTo(bx); expect(Math.abs(bz - az)).toBeCloseTo(road + 3.6); }
        // Kreuzungsmitte liegt neben dem Übergang
        const ix = g.centers[c.i], iz = g.centers[c.k];
        expect(Math.abs((c.axis === 0 ? (ax + bx) / 2 : (az + bz) / 2) - (c.axis === 0 ? ix : iz))).toBeLessThan(0.01);
        // Wartepunkte stehen vor der Bordsteinkante, nicht auf der Fahrbahn
        const [[wx, wz], [ex, ez]] = crossingPoints(from, leg, g, 0);
        if (c.axis === 0) {
          expect(Math.abs(wx - ix)).toBeGreaterThan(road / 2);
          expect(Math.abs(ex - ix)).toBeGreaterThan(road / 2);
        } else {
          expect(Math.abs(wz - iz)).toBeGreaterThan(road / 2);
          expect(Math.abs(ez - iz)).toBeGreaterThan(road / 2);
        }
      }
    }
  });

  it('nächste Ecke', () => {
    const c = { ix: 4, iz: 0, sx: 1, sz: 1 } as const;
    const [x, z] = cornerPos(c, g);
    expect(nearestCorner(x + 0.3, z - 0.2, g)).toEqual(c);
  });

  it('rechteckiges Raster (Kleinstadt): Wege bleiben im Raster', () => {
    const r: GridSpec = { centers: [0, 58, 116, 174, 232], zs: [0, 58, 116, 174], road };
    for (let ix = 0; ix < 4; ix++) {
      for (let iz = 0; iz < 3; iz++) {
        for (const sx of [0, 1] as const) for (const sz of [0, 1] as const) {
          for (const l of legsFrom({ ix, iz, sx, sz }, r)) {
            expect(l.to.ix).toBeGreaterThanOrEqual(0);
            expect(l.to.ix).toBeLessThan(4);
            expect(l.to.iz).toBeGreaterThanOrEqual(0);
            expect(l.to.iz).toBeLessThan(3);
          }
        }
      }
    }
    const c = { ix: 3, iz: 2, sx: 1, sz: 1 } as const;
    const [x, z] = cornerPos(c, r);
    expect(z).toBeCloseTo(174 - road / 2 - 1.8);
    expect(nearestCorner(x, z, r)).toEqual(c);
  });
});
