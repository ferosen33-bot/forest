import { describe, expect, it } from 'vitest';
import { RoadGraph } from './RoadGraph';

describe('RoadGraph', () => {
  const g = new RoadGraph([-100, 0, 100]);

  it('Rechtsverkehr: nach Osten fahrend liegt die Spur südlich (+z) der Mitte', () => {
    const p = g.approach(1, 1, 0);
    expect(p.z).toBeGreaterThan(0);
    expect(p.x).toBeLessThan(0);
  });

  it('wendet nicht, wenn es Alternativen gibt, und bleibt im Raster', () => {
    for (let r = 0; r < 1; r += 0.05) {
      const d = g.nextDir(2, 1, 0, r); // am östlichen Rand, nach Osten
      expect(d).not.toBe(2);
      expect(d).not.toBe(0);
    }
  });

  it('Route endet am Ziel und läuft über Kreuzungen', () => {
    const r = g.route(-95, -100, 90, 95);
    expect(r[0].x).toBe(-100);
    expect(r.at(-1)!.x).toBe(90);
    expect(r.length).toBe(6);
  });

  it('Abbiegeweg endet auf der Ausfahrtspur', () => {
    const path = g.turnPath(1, 1, 0, 1); // Ost → Süd (rechts abbiegen)
    const end = path.at(-1)!;
    expect(end.z).toBeGreaterThan(0);
    expect(end.x).toBeLessThan(0); // Spur rechts von "Süden" ist Westen
  });
});
