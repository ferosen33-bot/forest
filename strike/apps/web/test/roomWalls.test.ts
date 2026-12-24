import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getMap } from '@strike/shared';
import { SolidIndex } from '../src/game/render/bevel';
import { planLinings } from '../src/game/render/roomWalls';

describe('Innenputz', () => {
  const map = getMap('neon');
  const solid = map.brushes.filter((b) => b.style !== 'proxy' && !b.noCollide);
  const ix = new SolidIndex(solid);
  const list = planLinings(map.brushes, ix, map.theme);

  it('liegt vor der Wand, zeigt in den Raum und reicht höchstens vom Boden bis zur Decke', () => {
    expect(list.length).toBeGreaterThan(40);
    for (const l of list) {
      const [a, b, c, d] = l.quad;
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize();
      expect(n.dot(l.n)).toBeGreaterThan(0.99);
      expect(d.y - a.y).toBeLessThanOrEqual(5.01);
      const mid = a.clone().add(c).multiplyScalar(0.5).addScaledVector(l.n, 0.1);
      expect(ix.gaps(mid.x, mid.z).some((g) => g.y0 <= mid.y && g.y1 >= mid.y), `${mid.x}/${mid.y}/${mid.z}`).toBe(true);
    }
  });

  it('gleiche Decke = gleiche Farbe, unter freiem Himmel kein Innenputz', () => {
    const byTop = new Map<string, Set<number>>();
    for (const l of list) {
      const mid = l.quad[0].clone().add(l.quad[2]).multiplyScalar(0.5).addScaledVector(l.n, 0.16);
      const g = ix.gaps(mid.x, mid.z).find((q) => q.y0 <= mid.y && q.y1 >= mid.y)!;
      const k = `${g.ceiling.min.x}/${g.ceiling.min.z}/${g.y1}`;
      byTop.set(k, (byTop.get(k) ?? new Set()).add(l.plan.color.getHex()));
    }
    for (const s of byTop.values()) expect(s.size).toBe(1);
    expect(planLinings(getMap('dustfront').brushes, ix, 'desert')).toEqual([]);
  });
});
