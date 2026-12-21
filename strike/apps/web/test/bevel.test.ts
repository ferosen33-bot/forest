import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getMap, type Brush } from '@strike/shared';
import { bevelSize, chamferedBox, EDGES, exposedEdges, SolidIndex } from '../src/game/render/bevel';

const brush = (min: [number, number, number], max: [number, number, number]): Brush =>
  ({ min: { x: min[0], y: min[1], z: min[2] }, max: { x: max[0], y: max[1], z: max[2] }, mat: 'concrete' }) as Brush;

/** Summe der flächengewichteten Normalen eines geschlossenen Körpers ist 0 */
function closure(polys: ReturnType<typeof chamferedBox>) {
  const acc = new THREE.Vector3();
  for (const p of polys)
    for (let k = 1; k + 1 < p.pts.length; k++)
      acc.add(new THREE.Vector3().subVectors(p.pts[k], p.pts[0]).cross(new THREE.Vector3().subVectors(p.pts[k + 1], p.pts[0])).multiplyScalar(0.5));
  return acc.length();
}

describe('Abgefaste Kanten', () => {
  const min = new THREE.Vector3(0, 0, 0),
    max = new THREE.Vector3(4, 3, 2);

  it('ohne Fase genau der Quader, mit allen Fasen geschlossen und innerhalb des Kollisionsblocks', () => {
    const none = chamferedBox(min, max, EDGES.map(() => false), 0.05, false);
    expect(none.length).toBe(6);
    const all = chamferedBox(min, max, EDGES.map(() => true), 0.05, false);
    expect(all.length).toBe(18);
    expect(closure(all)).toBeLessThan(1e-6);
    for (const p of all)
      for (const v of p.pts) {
        expect(v.x).toBeGreaterThanOrEqual(-1e-6);
        expect(v.x).toBeLessThanOrEqual(4 + 1e-6);
        expect(v.y).toBeLessThanOrEqual(3 + 1e-6);
      }
    // gemischte Fasen bleiben geschlossen
    const mixed = chamferedBox(min, max, EDGES.map((_, i) => i % 3 === 0), 0.05, false);
    expect(closure(mixed)).toBeLessThan(1e-6);
  });

  it('Kanten an einem Nachbarblock bleiben scharf, freie Kanten werden abgefast', () => {
    const a = brush([0, 0, 0], [4, 3, 2]);
    const b = brush([4, 0, 0], [8, 3, 2]); // schließt bündig an +x an
    const idx = new SolidIndex([a, b]);
    const f = exposedEdges(a, idx);
    EDGES.forEach((e, i) => {
      const touchesPlusX = (e.a === 0 && e.sa > 0) || (e.b === 0 && e.sb > 0);
      expect(f[i]).toBe(!touchesPlusX);
    });
  });

  it('auf den echten Maps: Fasenbreite höchstens 5 cm, viele Blöcke betroffen', () => {
    for (const id of ['dustfront', 'neon']) {
      const m = getMap(id);
      const idx = new SolidIndex(m.brushes);
      let n = 0;
      for (const b of m.brushes) {
        expect(bevelSize(b)).toBeLessThanOrEqual(0.05);
        if (b.mat !== 'clip' && bevelSize(b) > 0 && exposedEdges(b, idx).some((x) => x)) n++;
      }
      expect(n).toBeGreaterThan(50);
    }
  });
});
