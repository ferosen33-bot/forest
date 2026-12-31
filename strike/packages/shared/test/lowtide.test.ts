import { describe, expect, it } from 'vitest';
import { BTN, CollisionWorld, getMap, HubMode, MOVEMENT, Simulation, Terrain, type SimPlayer, type Vec3 } from '../src';
import { lowtideLand, TIDE, TRAILS } from '../src/maps/lowtideLand';

const map = getMap('hub');
const hub = map.hub!;
const world = new CollisionWorld(map);
const land = new Terrain(lowtideLand());

function join() {
  const sim = new Simulation({ mode: 'hub', mapId: 'hub', seed: 3 });
  const p = sim.addPlayer({ name: 'P', team: 1 });
  sim.step();
  return { sim, p, mode: sim.mode as HubMode };
}
let seq = 0;
/** Läuft die Punkte nacheinander an, wie ein Mensch mit gedrückter Vorwärtstaste; Rückgabe: Sekunden oder die Stelle, an der es hakt */
function walk(sim: Simulation, p: SimPlayer, pts: readonly { x: number; z: number }[], limit: number): number | string {
  const t0 = sim.time;
  for (const q of pts)
    for (;;) {
      const at = p.move.pos,
        dx = q.x - at.x,
        dz = q.z - at.z;
      if (Math.hypot(dx, dz) < 0.9) break;
      if (sim.time - t0 > limit) return `hängt bei ${at.x.toFixed(1)}, ${at.y.toFixed(1)}, ${at.z.toFixed(1)} auf dem Weg nach ${q.x.toFixed(1)}, ${q.z.toFixed(1)}`;
      sim.queueCmd(p.id, { seq: ++seq, buttons: BTN.FORWARD, yaw: Math.atan2(-dx, -dz), pitch: 0, viewTick: 0, sw: 0 });
      sim.step();
    }
  return sim.time - t0;
}
function put(p: SimPlayer, at: Vec3) {
  p.move.pos = { ...at };
  p.move.vel = { x: 0, y: 0, z: 0 };
  p.move.onGround = true;
}

describe('LOWTIDE', () => {
  it('vom Anleger über den Steg bis zum Wegkreuz, ohne zu springen', () => {
    const { sim, p } = join();
    put(p, { x: -20, y: -1.4, z: 51 });
    expect(walk(sim, p, [{ x: -42, z: 51.4 }, { x: -58, z: 51.4 }, { x: -73, z: 51 }, { x: -80, z: 51.4 }, { x: -98, z: 49.6 }, { x: -107, z: 46 }], 40)).toBeTypeOf('number');
  });

  it.each(TRAILS.map((t) => [t.name, t] as const))('Weg %s ist hin und zurück begehbar', (_n, t) => {
    const { sim, p } = join();
    const pts = t.pts.filter((_, i) => i % 3 === 0 || i === t.pts.length - 1).map(([x, , z]) => ({ x, z }));
    const y = world.supportHeight(pts[0].x, pts[0].z, MOVEMENT.hullRadius, -5, 30);
    put(p, { x: pts[0].x, y, z: pts[0].z });
    expect(walk(sim, p, pts.slice(1), 60)).toBeTypeOf('number');
    expect(walk(sim, p, pts.slice(0, -1).reverse(), 60)).toBeTypeOf('number');
  });

  it('jeder Ort hat einen freien Platz zum Ankommen, und die Schnellreise bringt einen hin', () => {
    const { sim, p, mode } = join();
    expect(hub.spots.length).toBe(5);
    for (const s of hub.spots) {
      const a = s.arrive.pos;
      const y = world.supportHeight(a.x, a.z, MOVEMENT.hullRadius, a.y - 2, a.y + 1);
      expect(Math.abs(y - a.y), `${s.id} Boden`).toBeLessThan(0.3);
      expect(world.hullOverlaps(a.x, y + 0.01, a.z, MOVEMENT.hullRadius, MOVEMENT.standHeight), `${s.id} steckt fest`).toBe(false);
      for (let i = 0; i < 60; i++) sim.step();
      expect(mode.travel(p, s.id)).toBe(true);
      for (let i = 0; i < 30; i++) sim.step();
      expect(Math.hypot(p.move.pos.x - a.x, p.move.pos.z - a.z), s.id).toBeLessThan(0.5);
      expect(p.move.onGround, `${s.id} steht`).toBe(true);
      expect(s.hint.de.length && s.hint.en.length).toBeTruthy();
    }
  });

  it('wer vor LOWTIDE ins Wasser fällt, steht auf LOWTIDE wieder an Land', () => {
    const { sim, p } = join();
    put(p, { x: -150, y: -1, z: 90 });
    for (let i = 0; i < 300; i++) sim.step();
    expect(p.move.pos.x).toBeLessThan(-66);
    expect(p.move.pos.y).toBeGreaterThan(TIDE);
  });

  it('Bäume, Felsen und Bauten stehen auf dem Boden, keiner auf einem Weg', () => {
    for (const d of map.decor.filter((q) => q.pos.x < -66)) expect(Math.abs(land.height(d.pos.x, d.pos.z) - d.pos.y), `${d.kind} ${d.pos.x},${d.pos.z}`).toBeLessThan(0.2);
    for (const t of TRAILS)
      for (const [x, , z] of t.pts) {
        // am Steg liegt das Holz über dem Sand
        const y = Math.max(land.height(x, z), world.supportHeight(x, z, 0.1, -3, land.height(x, z) + 0.6));
        expect(world.hullOverlaps(x, y + 0.55, z, 0.25, 1.2), `${t.name} bei ${x.toFixed(1)}, ${z.toFixed(1)}`).toBe(false);
      }
  });
});
