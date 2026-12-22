import { beforeEach, describe, expect, it } from 'vitest';
import { CollisionWorld, getMap, GRENADE_RULES, holeOpen, MAPS, Simulation, SMOKE, SmokeVolume, smokeFade, smokeFront, type Brush, type Vec3 } from '../src';
import { drive, resetSeqs } from './simhelpers';

const v3 = ([x, y, z]: [number, number, number]): Vec3 => ({ x, y, z });
const box = (min: [number, number, number], max: [number, number, number]): Brush => ({ min: v3(min), max: v3(max), mat: 'concrete' });
/** Boden mit optionalen Wänden */
const world = (...walls: Brush[]) => new CollisionWorld({ bounds: { min: v3([-40, -2, -40]), max: v3([40, 10, 40]) }, brushes: [box([-40, -1, -40], [40, 0, 40]), ...walls], ramps: [], dynamics: [] });
const DUR = GRENADE_RULES.smokeDuration;
const body = (v: SmokeVolume, x: number, y: number, z: number) => v.body(x, y, z, 1);
const eye = (x: number, z: number) => ({ x, y: 1.6, z });

describe('Rauch als Volumen', () => {
  beforeEach(resetSeqs);

  it('ist im Freien eine runde Wolke, höher als ein Spieler und blickdicht', () => {
    const v = new SmokeVolume(world(), { x: 0, y: 0.07, z: 0 });
    expect(v.count).toBe(SMOKE.cells);
    // Halbmesser am Boden in acht Richtungen ähnlich groß
    const reach = [...Array(8)].map((_, i) => {
      const a = (i * Math.PI) / 4;
      let r = 0;
      while (body(v, Math.cos(a) * r, 0.4, Math.sin(a) * r) > 0.5) r += 0.05;
      return r;
    });
    expect(Math.min(...reach)).toBeGreaterThan(3.9);
    expect(Math.max(...reach)).toBeLessThan(5.3);
    expect(Math.max(...reach) / Math.min(...reach)).toBeLessThan(1.2);
    expect(body(v, 0, 2.6, 0)).toBeGreaterThan(0.9);
    expect(body(v, 0, 5.2, 0)).toBe(0);
    expect(v.depth(eye(-8, 0), eye(8, 0), 10, 5, 10)).toBeGreaterThan(6);
    expect(v.depth(eye(-8, 7), eye(8, 7), 10, 5, 10)).toBe(0);
  });

  it('geht nicht durch Wände, aber durch eine Tür', () => {
    const wall = [box([-20, 0, 1.5], [20, 6, 1.9])];
    const closed = new SmokeVolume(world(...wall), { x: 0, y: 0.07, z: 0 });
    for (let x = -4; x <= 4; x += 0.5) expect(body(closed, x, 1, 2.6)).toBeLessThan(0.05);
    // direkt vor der Wand bleibt kein Spalt
    expect(body(closed, 0, 1, 1.3)).toBeGreaterThan(0.5);
    const door = new SmokeVolume(world(box([-20, 0, 1.5], [-0.8, 6, 1.9]), box([0.8, 0, 1.5], [20, 6, 1.9]), box([-0.8, 2.4, 1.5], [0.8, 6, 1.9])), { x: 0, y: 0.07, z: 0 });
    expect(body(door, 0, 1, 3)).toBeGreaterThan(0.9);
    // hinter der Wand kommt er später an als gleich weit vor ihr
    expect(door.body(2, 1, 3, 0.45)).toBeLessThan(door.body(2, 1, -3, 0.45) + 1e-6);
  });

  it('zieht im engen Gang weiter als auf dem Platz', () => {
    const hall = new SmokeVolume(world(box([-20, 0, -2.4], [20, 4, -1.4]), box([-20, 0, 1.4], [20, 4, 2.4]), box([-20, 2.8, -2.4], [20, 4, 2.4])), { x: 0, y: 0.07, z: 0 });
    expect(body(hall, 7, 1, 0)).toBeGreaterThan(0.9);
    expect(body(new SmokeVolume(world(), { x: 0, y: 0.07, z: 0 }), 7, 1, 0)).toBe(0);
  });

  it('breitet sich aus und löst sich auf', () => {
    const v = new SmokeVolume(world(), { x: 0, y: 0.07, z: 0 });
    expect(smokeFront(0)).toBe(0);
    expect(smokeFront(SMOKE.spread)).toBe(1);
    const at = (age: number) => v.depth(eye(-8, 0), eye(8, 0), 0, age, DUR - age);
    expect(at(0.15)).toBeLessThan(at(0.6));
    expect(at(0.6)).toBeLessThan(at(2));
    expect(at(DUR - 0.4)).toBeLessThan(SMOKE.blockDepth);
    expect(smokeFade(5)).toBe(1);
  });

  it('eine Splittergranate reißt ein Loch, das sich wieder schließt; ein Schuss nur einen schmalen Tunnel', () => {
    const v = new SmokeVolume(world(), { x: 0, y: 0.07, z: 0 });
    const see = (now: number, z = 0) => v.depth(eye(-8, z), eye(8, z), now, 5, 10) < SMOKE.blockDepth;
    expect(see(100)).toBe(false);
    expect(v.shot(eye(-8, 0), eye(8, 0), 0.23, 100)).toBe(true);
    expect(see(100.1)).toBe(true);
    expect(see(100.1, 0.6)).toBe(false);
    expect(see(101.2)).toBe(false);
    // daneben geschossen oder zu weit weg explodiert: nichts passiert
    expect(v.shot(eye(-8, 9), eye(8, 9), 0.23, 102)).toBe(false);
    expect(v.blast({ x: 12, y: 0.3, z: 0 }, 102)).toBe(false);
    expect(v.blast({ x: 0, y: 0.3, z: 0 }, 110)).toBe(true);
    expect(v.depth({ x: -2, y: 1.2, z: 0 }, { x: 2, y: 1.2, z: 0 }, 110.6, 5, 10)).toBeLessThan(SMOKE.blockDepth);
    expect(see(113.5)).toBe(false);
    expect(holeOpen({ t: 110, blast: true }, 113.5)).toBe(0);
    for (let i = 0; i < 40; i++) v.shot(eye(-8, 0), eye(8, 0), 0.2, 120 + i * 0.01);
    expect(v.holes.length).toBeLessThanOrEqual(SMOKE.maxHoles);
    v.prune(130);
    expect(v.holes.length).toBe(0);
  });

  it('Server und Client füllen aus dem übertragenen Ort dieselben Zellen – auf jeder Map', () => {
    for (const m of MAPS.filter((x) => x.mode === 'bomb')) {
      const map = getMap(m.id);
      const w = new CollisionWorld(map);
      let worst = 0;
      for (const s of [...map.spawns[1], ...map.spawns[2]]) {
        const p = { x: s.pos.x, y: s.pos.y + 0.07, z: s.pos.z };
        const t0 = performance.now();
        const a = new SmokeVolume(w, p);
        worst = Math.max(worst, performance.now() - t0);
        const b = new SmokeVolume(new CollisionWorld(map), JSON.parse(JSON.stringify(p)));
        expect(a.count).toBe(SMOKE.cells);
        expect(Buffer.compare(Buffer.from(a.grid), Buffer.from(b.grid))).toBe(0);
      }
      if (process.env.SMOKE_TIME) console.log(m.id, 'längste Berechnung', worst.toFixed(1), 'ms');
    }
  });

  it('im Spiel: Rauch verdeckt, die Splittergranate öffnet ihn, ein Schuss hindurch schneidet einen Tunnel', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 5, skipWarmup: true });
    const p = sim.addPlayer({ name: 'A', userId: 'a', team: 1 });
    sim.addPlayer({ name: 'B', userId: 'b', team: 2 });
    drive(sim, 64 * 14);
    const pos = { x: p.move.pos.x, y: p.move.pos.y + 0.07, z: p.move.pos.z };
    const put = (kind: 'smoke' | 'frag', id: number) => sim.grenades.push({ id, kind, owner: p.id, team: 1, pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, fuse: 0, resting: true, bounces: 1 });
    put('smoke', 901);
    for (let i = 0; i < 128; i++) sim.step();
    expect(sim.smokes.length).toBe(1);
    const a = { x: pos.x, y: pos.y + 1.5, z: pos.z },
      b = { x: pos.x, y: pos.y + 1.5, z: pos.z + 2.5 };
    expect(sim.smokeBlocks(a, b)).toBe(true);
    put('frag', 902);
    for (let i = 0; i < 20; i++) sim.step();
    expect(sim.smokes[0].vol.holes.filter((h) => h.blast).length).toBe(1);
    expect(sim.smokeBlocks(a, b)).toBe(false);
    for (let i = 0; i < 64 * 4; i++) sim.step();
    expect(sim.smokeBlocks(a, b)).toBe(true);
  });
});
