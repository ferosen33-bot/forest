import { beforeEach, describe, expect, it } from 'vitest';
import { BTN, CollisionWorld, FIRE, fireCells, getMap, inFire, MAPS, Simulation, type SimPlayer } from '../src';
import { planThrow } from '../src/sim/botNades';
import { drive, resetSeqs } from './simhelpers';

/** Übungsraum mit zwei echten Spielern auf freier Fläche */
function setup(friendlyFire = false) {
  const sim = new Simulation({ mode: friendlyFire ? 'competitive' : 'casual', mapId: 'dustfront', seed: 5, skipWarmup: true });
  expect(sim.friendlyFire).toBe(friendlyFire);
  const a = sim.addPlayer({ name: 'A', userId: 'a', team: 1 });
  const b = sim.addPlayer({ name: 'B', userId: 'b', team: 2 });
  const c = sim.addPlayer({ name: 'C', userId: 'c', team: 1 });
  drive(sim, 64 * 16);
  return { sim, a, b, c };
}
/** Wirft eine Brandgranate mit der echten Waffenlogik */
function toss(sim: Simulation, p: SimPlayer, pitch: number) {
  p.gun.grenades = ['fire'];
  p.gun.active = 4;
  p.gun.grenadeSel = 0;
  p.gun.drawEnd = p.gun.nextFire = 0;
  p.pitch = pitch;
  drive(sim, 12, [[p, (i) => (i > 1 && i < 6 ? BTN.ATTACK : 0)]]);
}

describe('Brandgranate', () => {
  beforeEach(resetSeqs);

  it('zündet beim ersten Bodenkontakt, brennt sieben Sekunden und breitet sich nach außen aus', () => {
    const { sim, a } = setup();
    toss(sim, a, -0.5);
    let born = -1,
      gone = -1,
      nade = 0;
    for (let i = 0; i < 64 * 12 && gone < 0; i++) {
      sim.step();
      for (const e of sim.takeEvents()) if (e.e === 'nade' && e.k === 'fire') nade++;
      if (born < 0 && sim.fires.length) {
        born = sim.time;
        const f = sim.fires[0];
        expect(f.cells.length).toBeGreaterThan(8);
        // Mitte brennt sofort, der Rand erst später
        const far = f.cells.reduce((m, q) => (q.r > m.r ? q : m));
        expect(inFire(f.cells, f.mask, 0, f.pos)).toBe(true);
        expect(inFire([far], 1, 0.1, far)).toBe(false);
        expect(inFire([far], 1, 1.2, far)).toBe(true);
      }
      if (born >= 0 && !sim.fires.length) gone = sim.time;
    }
    expect(nade).toBe(1);
    expect(gone - born).toBeGreaterThan(FIRE.duration - 0.1);
    expect(gone - born).toBeLessThan(FIRE.duration + 0.1);
  });

  it('Schaden steigt an, trifft Gegner und den Werfer, Mitspieler nur bei Eigenbeschuss, und bremst nicht', () => {
    for (const ff of [false, true]) {
      const { sim, a, b, c } = setup(ff);
      const at = { ...a.move.pos };
      for (const p of [b, c]) p.move.pos = { x: at.x, y: at.y, z: at.z };
      for (const p of [a, b, c]) {
        p.hp = 100;
        p.armor = 100;
        p.protectUntil = 0;
      }
      sim.fires.push({ id: 900, pos: at, owner: a.id, born: sim.time, until: sim.time + FIRE.duration, next: sim.time, cells: fireCells(sim.world, at), mask: 2 ** 30 - 1 });
      const steps: number[] = [];
      for (let i = 0; i < 64; i++) {
        sim.step();
        for (const e of sim.takeEvents())
          if (e.e === 'hit' && e.v === b.id) {
            steps.push(e.d);
            expect(e.c).toBe(4);
          }
      }
      expect(steps.length).toBeGreaterThanOrEqual(4);
      expect(steps.length).toBeLessThanOrEqual(5);
      expect(steps[3]).toBeGreaterThan(steps[0]);
      expect(100 - b.hp).toBe(steps.reduce((s, d) => s + d, 0));
      expect(b.armor).toBe(100);
      expect(b.move.velMod).toBeGreaterThan(0.99);
      expect(a.hp).toBeLessThan(100);
      if (ff) expect(c.hp).toBeLessThan(100);
      else expect(c.hp).toBe(100);
    }
  });

  it('Rauch löscht das Feuer und verhindert das Zünden; eine neue Runde räumt alles ab', () => {
    const { sim, a } = setup();
    toss(sim, a, -0.9);
    for (let i = 0; i < 64 * 3 && !sim.fires.length; i++) sim.step();
    expect(sim.fires.length).toBe(1);
    const pos = { ...sim.fires[0].pos };
    const detonate = (kind: 'smoke' | 'fire', id: number) => sim.grenades.push({ id, kind, owner: a.id, team: 1, pos: { ...pos }, vel: { x: 0, y: 0, z: 0 }, fuse: 0, resting: true, bounces: 1 });
    detonate('smoke', 901);
    sim.step();
    expect(sim.fires.length).toBe(0);
    detonate('fire', 902);
    sim.step();
    expect(sim.fires.length).toBe(0);
    expect(sim.smokes.length).toBe(1);
    sim.clearUtility();
    expect(sim.smokes.length).toBe(0);
  });

  it('Felder liegen auf dem Boden, nicht hinter Wänden, und passen in die Bitmaske', () => {
    for (const m of MAPS.filter((x) => x.mode === 'bomb')) {
      const map = getMap(m.id);
      const world = new CollisionWorld(map);
      for (const s of [...map.spawns[1], ...map.spawns[2], ...map.bombsites.map((q) => ({ pos: { x: (q.zone.min.x + q.zone.max.x) / 2, y: q.zone.min.y + 0.5, z: (q.zone.min.z + q.zone.max.z) / 2 } }))]) {
        // Platzmitte kann in einer Kiste liegen – dort landet keine Granate
        if ((world.raycast({ x: s.pos.x, y: s.pos.y + 0.1, z: s.pos.z }, { x: 0, y: -1, z: 0 }, 2)?.t ?? 0) < 0.01) continue;
        const cells = fireCells(world, s.pos);
        expect(cells.length).toBeGreaterThan(0);
        expect(cells.length).toBeLessThanOrEqual(30);
        for (const c of cells) {
          expect(c.r).toBeLessThanOrEqual(FIRE.radius);
          const g = world.raycast({ x: c.x, y: c.y + 0.3, z: c.z }, { x: 0, y: -1, z: 0 }, 1);
          expect(Math.abs((g?.t ?? 9) - 0.3)).toBeLessThan(0.02);
        }
      }
    }
  });

  it('Schnappschuss enthält nur ganze Zahlen und reicht zum Nachrechnen der Felder', () => {
    const { sim, a } = setup();
    toss(sim, a, -0.6);
    for (let i = 0; i < 64 * 3 && !sim.fires.length; i++) sim.step();
    const row = sim.sharedSnapshot().fi![0];
    expect(row.every(Number.isInteger)).toBe(true);
    const cells = fireCells(new CollisionWorld(getMap('dustfront')), { x: row[1] / 100, y: row[2] / 100, z: row[3] / 100 });
    expect(cells.length).toBe(sim.fires[0].cells.length);
    cells.forEach((c, i) => expect(Math.hypot(c.x - sim.fires[0].cells[i].x, c.z - sim.fires[0].cells[i].z)).toBeLessThan(0.02));
  });

  it('Bots laufen aus dem Feuer und gehen nicht hinein', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', seed: 5, skipWarmup: true, botSkill: 0.6 });
    const bots = Array.from({ length: 4 }, () => sim.addBot(1));
    drive(sim, 64 * 16);
    const b = bots[0];
    const at = { ...b.move.pos };
    sim.fires.push({ id: 900, pos: at, owner: 0, born: sim.time - 2, until: sim.time + 6, next: sim.time, cells: fireCells(sim.world, at), mask: 2 ** 30 - 1 });
    let out = -1,
      again = 0;
    for (let i = 0; i < 64 * 5; i++) {
      sim.step();
      const inside = bots.some((p) => p.alive && sim.fireAt(p.move.pos));
      if (!inside && out < 0) out = i / 64;
      else if (inside && out >= 0) again++;
    }
    expect(out).toBeGreaterThanOrEqual(0);
    expect(out).toBeLessThan(1.8);
    // Rand kurz streifen ist möglich, hineinlaufen nicht
    expect(again).toBeLessThan(16);
    expect(b.alive).toBe(true);
  });

  it('Wurfplanung rechnet das Zerspringen am Boden mit', () => {
    const map = getMap('dustfront');
    const world = new CollisionWorld(map);
    const sp = map.spawns[1][0].pos;
    const target = { x: sp.x, y: sp.y, z: sp.z - 12 };
    const plan = planThrow(world, { x: sp.x, y: sp.y + 1.62, z: sp.z }, target, 'fire', 2);
    expect(plan).not.toBeNull();
    expect(Math.hypot(plan!.land.x - target.x, plan!.land.z - target.z)).toBeLessThan(2);
    expect(plan!.land.y - target.y).toBeLessThan(0.3);
  });
});
