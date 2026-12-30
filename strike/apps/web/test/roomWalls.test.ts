import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getMap } from '@strike/shared';
import { SolidIndex } from '../src/game/render/bevel';
import { planLinings, TALL } from '../src/game/render/roomWalls';
import { facadePlan } from '../src/game/render/facades';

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
      expect(d.y - a.y).toBeLessThanOrEqual(TALL);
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
    // Dustfront hat seit dem Karten-Durchgang ebenfalls Innenputz – aber nur dort, wo eine Decke darüber liegt
    const dust = getMap('dustfront');
    const dx = new SolidIndex(dust.brushes);
    const inside = planLinings(dust.brushes, dx, 'desert');
    expect(inside.length).toBeGreaterThan(50);
    for (const l of inside) {
      const mid = l.quad[0].clone().add(l.quad[2]).multiplyScalar(0.5).addScaledVector(l.n, 0.16);
      expect(dx.gaps(mid.x, mid.z).some((q) => q.ceiling && q.y0 <= mid.y && q.y1 >= mid.y)).toBe(true);
    }
    // Werkhallen behalten Ziegel und Blech
    expect(planLinings(getMap('ironworks').brushes, new SolidIndex(getMap('ironworks').brushes), 'industrial')).toEqual([]);
  });

  it('Halle und Empore sind ein Raum, benachbarte Räume haben verschiedene Farben', () => {
    // Spielhalle auf Neon: Wände unter der Empore (Decke bei 3,65) und in der hohen Mitte
    const hall = list.filter((l) => l.floor < 0.2 && l.quad.every((v) => v.x > -30 && v.x < -6 && v.z > 12 && v.z < 30.1));
    expect(new Set(hall.map((l) => Math.round(l.top * 4))).size).toBeGreaterThan(1);
    expect(new Set(hall.map((l) => l.room)).size).toBe(1);
    // Dustfront: genug verschiedene Anstriche, und das Band sitzt immer unter Augenhöhe
    const dust = getMap('dustfront');
    const rooms = new Map(planLinings(dust.brushes, new SolidIndex(dust.brushes), 'desert').map((l) => [l.room, l.look]));
    expect(new Set([...rooms.values()].map((l) => l!.wall)).size).toBe(6);
    for (const l of rooms.values()) expect(l!.high).toBeLessThan(1.5);
  });

  it('ein Zimmer unter zwei aneinanderstoßenden Deckenplatten hat eine Wandfarbe', () => {
    // Neon, Obergeschoss: Wand bei z = 14, Decken von x 14–24 und 24–30
    const wall = list.filter((l) => l.n.z > 0 && Math.abs(l.quad[0].z - 14) < 0.05 && l.floor === 4 && Math.min(...l.quad.map((v) => v.x)) >= 13.9 && Math.max(...l.quad.map((v) => v.x)) <= 30.1);
    expect(wall.length).toBeGreaterThan(1);
    expect(new Set(wall.map((l) => l.plan.color.getHex())).size).toBe(1);
  });

  it('keine Fassadengliederung (Pfeiler, Sockel, Gesims) auf Zimmerwänden', () => {
    const bad = facadePlan(map).boxes.filter((b) => {
      if (!['fin', 'plinth', 'cornice', 'ledge'].includes(b.kind)) return false;
      const c = b.min.map((v, i) => (v + b.max[i]) / 2);
      return list.some((l) => {
        const ax = l.n.x ? 0 : 2,
          u = 2 - ax;
        const q = l.quad.map((v) => v.toArray());
        const us = q.map((v) => v[u]);
        return Math.abs(q[0][ax] - c[ax]) < 0.12 && c[u] > Math.min(...us) && c[u] < Math.max(...us) && c[1] > q[0][1] && c[1] < q[2][1];
      });
    });
    expect(bad.map((b) => `${b.kind} ${b.min.map((v) => v.toFixed(1))}`)).toEqual([]);
  });
});
