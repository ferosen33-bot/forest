import { describe, expect, it } from 'vitest';
import { BOMB_MAPS, CollisionWorld, getMap, NavGrid, siteRoutes } from '../src';

/** Knoten, die man vom Spawn aus zu Fuß erreicht (Treppen und Rampen, ohne Hinunterspringen) */
function onFoot(nav: NavGrid, from: number) {
  const seen = new Uint8Array(nav.size);
  const stack = [from];
  seen[from] = 1;
  while (stack.length) {
    const a = stack.pop()!;
    for (const b of nav.adj[a])
      if (!seen[b] && nav.pos(a).y - nav.pos(b).y < 1.2) {
        seen[b] = 1;
        stack.push(b);
      }
  }
  return seen;
}

describe('Obere Ebenen und Angriffswege', () => {
  for (const id of BOMB_MAPS) {
    const map = getMap(id);
    const nav = new NavGrid(map, new CollisionWorld(map));

    it(`${id}: jeder benannte Ort ist von beiden Spawns zu Fuß erreichbar`, () => {
      const seen = ([1, 2] as const).map((t) => onFoot(nav, nav.nearest(map.spawns[t][0].pos)));
      const bad: string[] = [];
      for (const c of map.callouts) {
        const inside: number[] = [];
        for (let n = 0; n < nav.size; n++) {
          const p = nav.pos(n),
            z = c.zone;
          if (p.x > z.min.x && p.x < z.max.x && p.z > z.min.z && p.z < z.max.z && p.y > z.min.y - 0.3 && p.y < z.max.y) inside.push(n);
        }
        seen.forEach((s, t) => {
          if (!inside.some((n) => s[n])) bad.push(`${c.name} von Team ${t + 1}`);
        });
      }
      expect(bad).toEqual([]);
    });

    it(`${id}: Bombe legen geht nur auf der Ebene des Platzes, nicht im Stockwerk darüber`, () => {
      for (const { name, zone: z } of map.bombsites) {
        const base = z.min.y + 1;
        let on = 0;
        for (let n = 0; n < nav.size; n++) {
          const p = nav.pos(n);
          if (p.x > z.min.x && p.x < z.max.x && p.z > z.min.z && p.z < z.max.z && Math.abs(p.y - base) < 0.3) on++;
        }
        expect(on, `Platz ${name}`).toBeGreaterThan(100);
        for (const f of map.floors) {
          const inside = f.x0 < z.max.x && f.x1 > z.min.x && f.z0 < z.max.z && f.z1 > z.min.z;
          if (inside && f.y > base + 1.5) expect(f.y, `Boden über Platz ${name}`).toBeGreaterThan(z.max.y);
        }
      }
    });

    for (const si of [0, 1])
      it(`${id} ${'AB'[si]}: mindestens drei Wege, darunter jeder vorgegebene über die obere Ebene`, () => {
        const routes = siteRoutes(map, nav, si);
        expect(routes.length).toBeGreaterThanOrEqual(3);
        const shortest = Math.min(...routes.map((r) => r.length));
        for (const r of routes) {
          expect(r.length).toBeLessThan(shortest * 1.75);
          expect(r.stage).toBeGreaterThan(0);
        }
        for (const v of (map.attackVia ?? []).filter((q) => q.site === si))
          for (const p of v.via) {
            // Zwischenpunkt liegt auf begehbarem Boden der oberen Ebene …
            const n = nav.pos(nav.nearest(p, 3));
            expect(Math.abs(n.y - p.y)).toBeLessThan(0.6);
            // … und mindestens ein Weg führt dort vorbei
            expect(routes.some((r) => r.way.some((w) => Math.hypot(w.x - p.x, w.z - p.z) < 8 && Math.abs(w.y - p.y) < 2))).toBe(true);
          }
      });
  }
});
