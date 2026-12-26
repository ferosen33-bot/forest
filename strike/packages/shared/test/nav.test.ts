import { describe, expect, it } from 'vitest';
import { BOMB_MAPS, CollisionWorld, getMap, NavGrid, Simulation, ZOMBIE_MAPS } from '../src';

describe('Wegsuche', () => {
  it('Ziele liegen auf begehbarem Boden, nicht auf Tischen oder Kisten (alle Bombenmaps, beide Plätze)', () => {
    for (const mapId of BOMB_MAPS) {
      const sim = new Simulation({ mode: 'casual', mapId, seed: 1, skipWarmup: true });
      const nav = sim.nav;
      const from = nav.nearest(sim.map.spawns[2][0].pos, 6);
      expect(nav.ground[from]).toBe(1);
      for (const s of sim.map.bombsites)
        for (let x = s.zone.min.x + 1; x < s.zone.max.x; x += 2)
          for (let z = s.zone.min.z + 1; z < s.zone.max.z; z += 2) {
            const n = nav.nearest({ x, y: s.zone.min.y + 1, z }, 6, true);
            expect(n, `${mapId} ${s.name} ${x}/${z}`).toBeGreaterThanOrEqual(0);
            expect(nav.path(from, n), `${mapId} ${s.name} ${x}/${z}`).not.toBeNull();
          }
    }
  });

  it('ein Ziel auf einer Kiste wird sofort abgelehnt, statt die ganze Map abzusuchen', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'ironworks', seed: 1, skipWarmup: true });
    const nav = sim.nav;
    const top = [...nav.ground.keys()].find((n) => !nav.ground[n] && nav.ys[n] > 0.8 && nav.ys[n] < 2)!;
    expect(nav.path(nav.nearest(sim.map.spawns[1][0].pos), top)).toBeNull();
    // umgekehrt: von der Kiste herunter geht es (Ziel daneben)
    const below = nav.nearest({ ...nav.pos(top), y: nav.ys[top] }, 4, true);
    expect(nav.ground[below]).toBe(1);
  });

  it('Bots suchen im Match nie vergeblich nach einem Weg (vorher blieben sie dabei stehen)', () => {
    let fails = 0;
    const path = NavGrid.prototype.path;
    NavGrid.prototype.path = function (...a) {
      const r = path.apply(this, a);
      if (!r) fails++;
      return r;
    };
    try {
      for (const mapId of BOMB_MAPS) {
        const sim = new Simulation({ mode: 'casual', mapId, seed: 101, botSkill: 0.55, skipWarmup: true });
        for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
        for (let i = 0; i < 64 * 90; i++) sim.step();
        expect(fails, mapId).toBe(0);
      }
    } finally {
      NavGrid.prototype.path = path;
    }
  }, 60000);

  it('die Horde findet auch Überlebende, die auf einer Kiste stehen (alle Zombie-Maps)', () => {
    for (const mapId of ZOMBIE_MAPS) {
      const sim = new Simulation({ mode: 'zombie', mapId, seed: 3 });
      const ps = [0, 1].map((i) => sim.addPlayer({ name: `P${i}` }));
      for (let i = 0; i < 64 * 60 && sim.mode.roundInfo(null).phase !== 'live'; i++) sim.step();
      expect(sim.mode.roundInfo(null).phase, mapId).toBe('live');
      const { nav } = sim;
      const start = nav.nearest(sim.map.spawns[1][0].pos, 6, true);
      const near = nav.reachable(start);
      // höchstens 2 m neben dem Boden, auf den man auch wieder herunterkommt
      const top = [...nav.ground.keys()].find((n) => {
        if (nav.ground[n] || nav.ys[n] < 0.8 || nav.ys[n] > 1.7 || Math.hypot(nav.xs[n] - nav.xs[start], nav.zs[n] - nav.zs[start]) > 60) return false;
        const m = nav.nearest(nav.pos(n), 4, true);
        return m >= 0 && near[m] === 1 && Math.hypot(nav.xs[m] - nav.xs[n], nav.zs[m] - nav.zs[n]) < 2;
      })!;
      expect(top, mapId).toBeGreaterThan(0);
      const human = ps.find((p) => p.team === 1 && p.alive)!;
      for (const p of ps) if (p !== human) sim.removePlayer(p.id);
      const box = nav.pos(top);
      for (let i = 0; i < 40; i++) {
        human.move.pos = { ...box };
        human.move.vel = { x: 0, y: 0, z: 0 };
        sim.step();
      }
      const field = (sim.mode as unknown as { field: Float32Array | null }).field!;
      const m = nav.nearest(box, 4, true);
      const reached = [...field].filter((d, n) => Number.isFinite(d) && nav.ground[n]).length;
      expect(field[m], mapId).toBeLessThan(2);
      expect(reached, mapId).toBeGreaterThan(100);
    }
  }, 30000);
});

describe('Navigation über mehrere Ebenen', () => {
  for (const id of [...BOMB_MAPS, ...ZOMBIE_MAPS]) {
    it(`${id}: kein Sprung nach unten durch einen Boden hindurch`, () => {
      const map = getMap(id);
      const nav = new NavGrid(map, new CollisionWorld(map));
      const solids = map.brushes.filter((b) => !b.noCollide);
      const bad: string[] = [];
      for (let a = 0; a < nav.size; a++) {
        const p = nav.pos(a);
        for (const b of nav.adj[a]) {
          const q = nav.pos(b);
          if (p.y - q.y < 1.2) continue;
          const f = solids.find((s) => q.x > s.min.x && q.x < s.max.x && q.z > s.min.z && q.z < s.max.z && s.max.y > q.y + 0.1 && s.min.y < p.y + 1.5);
          if (f) bad.push(`${p.x},${p.y},${p.z} → ${q.x},${q.y},${q.z} durch ${f.mat}`);
        }
      }
      expect(bad.slice(0, 5)).toEqual([]);
    });
  }
});

describe('geteiltes Wegenetz', () => {
  it('ein zweites Match auf derselben Map bekommt dieselben Wege, aber eigene Sperren', () => {
    const mk = (mapId: string, mode: 'casual' | 'zombie') => new Simulation({ mode, mapId, seed: 1 });
    for (const [id, mode] of [['neon', 'casual'], ['ze_outbreak', 'zombie']] as const) {
      const a = mk(id, mode).nav;
      const b = mk(id, mode).nav;
      expect(b).not.toBe(a);
      expect(b.adj).toBe(a.adj);
      expect(b.blocked).toEqual(a.blocked);
      const [s, t] = [a.nearest(getMap(id).spawns[1][0].pos), a.nearest(getMap(id).spawns[2][0].pos)];
      const way = a.path(s, t)!;
      expect(b.path(s, t)).toEqual(way);
      const mid = way[way.length >> 1];
      b.blocked[mid] = 1;
      expect(b.path(s, t) ?? []).not.toContain(mid);
      expect(a.blocked[mid]).toBe(0);
      expect(a.path(s, t)).toEqual(way);
    }
  });
});
