import { describe, expect, it } from 'vitest';
import { MAPS, getMap } from '@strike/shared';
import { planDressing } from '../src/game/render/dressing';

/**
 * Kontaktschatten und Decken-Ausstattung sind reine Optik ohne Kollision. Die Tests sichern ab, dass die Planung
 * deterministisch ist, auf jeder Map etwas erzeugt, Streifen flach am Boden bzw. an der Wand liegen und
 * Deckenteile nie in Kopfhöhe hängen.
 */
describe('Map-Ausstattung (Kontaktschatten, Decken)', () => {
  it('ist deterministisch', () => {
    const a = planDressing(getMap('ironworks'));
    const b = planDressing(getMap('ironworks'));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  for (const info of MAPS) {
    it(`${info.id}: Kontaktschatten sind gültig`, () => {
      const map = getMap(info.id);
      const plan = planDressing(map);
      expect(plan.ao.length).toBeGreaterThan(50);
      for (const q of plan.ao) {
        expect(q.p).toHaveLength(4);
        for (const v of q.p) {
          for (const n of v) expect(Number.isFinite(n)).toBe(true);
          expect(v[0]).toBeGreaterThanOrEqual(map.bounds.min.x - 1);
          expect(v[0]).toBeLessThanOrEqual(map.bounds.max.x + 1);
          expect(v[2]).toBeGreaterThanOrEqual(map.bounds.min.z - 1);
          expect(v[2]).toBeLessThanOrEqual(map.bounds.max.z + 1);
        }
        for (const k of q.a) {
          expect(k).toBeGreaterThan(0);
          expect(k).toBeLessThanOrEqual(1);
        }
        for (const [u, v] of q.uv) {
          expect(u).toBeGreaterThanOrEqual(0);
          expect(u).toBeLessThanOrEqual(1);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        // entweder waagerecht (Bodenstreifen) oder senkrecht an einer Wand (alle Punkte auf einer x- oder z-Ebene)
        const ys = q.p.map((v) => v[1]);
        const flat = Math.max(...ys) - Math.min(...ys) < 1e-6;
        const xs = q.p.map((v) => v[0]),
          zs = q.p.map((v) => v[2]);
        const vertical = Math.max(...xs) - Math.min(...xs) < 1e-6 || Math.max(...zs) - Math.min(...zs) < 1e-6;
        expect(flat || vertical).toBe(true);
        if (vertical) expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(0.9 + 1e-6);
      }
    });

    it(`${info.id}: Deckenteile hängen über Kopfhöhe`, () => {
      const plan = planDressing(getMap(info.id));
      for (const c of plan.ceilings) {
        expect(c.y - c.floor).toBeGreaterThanOrEqual(2.9);
        for (const b of c.beams) expect(b.min[1] - c.floor).toBeGreaterThanOrEqual(2.55);
        for (const d of c.ducts) expect(Math.min(d.a[1], d.b[1]) - d.r - c.floor).toBeGreaterThanOrEqual(2.55);
        for (const p of c.panels) expect(p.c[1]).toBeLessThanOrEqual(c.y);
      }
    });
  }

  it('wenig Details → keine Decken, Kontaktschatten bleiben', () => {
    const plan = planDressing(getMap('ironworks'), 0);
    expect(plan.ceilings).toHaveLength(0);
    expect(plan.ao.length).toBeGreaterThan(0);
  });

  it('Innenräume mit Dachplatten bekommen Decken (mindestens auf einigen Maps)', () => {
    const total = MAPS.reduce((n, m) => n + planDressing(getMap(m.id)).ceilings.length, 0);
    expect(total).toBeGreaterThanOrEqual(5);
  });
});
