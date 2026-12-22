import { beforeEach, describe, expect, it } from 'vitest';
import { activeWeapon, aimedDrop, anglesFromDir, BombMode, DROPS, giveWeapon, sanitizeCmd, Simulation, type SimPlayer } from '../src';
import { arm, BTN, cmd, drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

/** Zwei Spieler auf freier Fläche in Mid, Runde läuft */
function duel(opts: { visibilityFilter?: boolean } = {}) {
  const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', skipWarmup: true, ...opts });
  const a = sim.addPlayer({ name: 'A', team: 1 });
  const b = sim.addPlayer({ name: 'B', team: 2 });
  sim.spawnPlayer(a, { pos: { x: -2, y: 0, z: 14 }, yaw: 0 });
  sim.spawnPlayer(b, { pos: { x: -2, y: 0, z: 4 }, yaw: Math.PI });
  for (const p of [a, b]) giveWeapon(p.gun, 'p9');
  const mode = sim.mode as BombMode;
  mode.phase = 'live';
  mode.phaseEnd = sim.time + 100;
  mode.roundStart = sim.time;
  return { sim, a, b, mode, drops: sim.drops! };
}
const lookAt = (sim: Simulation, p: SimPlayer, o: { x: number; y: number; z: number }) => {
  const e = sim.eyePos(p);
  return anglesFromDir({ x: o.x - e.x, y: o.y - e.y, z: o.z - e.z });
};
const use = (sim: Simulation, p: SimPlayer, yaw: number, pitch: number, b: number = BTN.USE) => {
  sim.queueCmd(p.id, cmd(sim, p, 0, yaw, pitch));
  sim.step();
  sim.queueCmd(p.id, cmd(sim, p, b, yaw, pitch));
  sim.step();
};

describe('Waffen am Boden', () => {
  it('beim Tod bleibt die Primärwaffe mit ihrer echten Munition liegen', () => {
    const { sim, a, b, drops } = duel();
    arm(b, 'ak');
    b.gun.slots[1]!.mag = 7;
    b.gun.slots[1]!.reserve = 31;
    sim.killPlayer(b, a, 'ak', false, false);
    expect(drops.list).toHaveLength(1);
    expect(drops.list[0].weapon).toMatchObject({ id: 'ak', mag: 7, reserve: 31 });
    drive(sim, 128);
    const o = drops.list[0];
    expect(o.resting).toBe(true);
    expect(o.pos.y - b.move.pos.y).toBeLessThan(0.12);
    expect(sim.sharedSnapshot().dw).toHaveLength(1);
  });

  it('ohne Primärwaffe fällt die Pistole, nie das Messer', () => {
    const { sim, a, b, drops } = duel();
    b.gun.slots[1] = null;
    const pistol = 'p9';
    sim.killPlayer(b, a, 'ak', false, false);
    expect(drops.list.map((o) => o.weapon.id)).toEqual([pistol]);
    a.gun.slots[1] = a.gun.slots[2] = null;
    sim.killPlayer(a, b, 'ak', false, false);
    expect(drops.list).toHaveLength(1);
  });

  it('Darüberlaufen nimmt eine Waffe nur in einen leeren Slot', () => {
    const { sim, a, b, drops } = duel();
    arm(b, 'ak');
    b.gun.slots[1]!.mag = 5;
    sim.killPlayer(b, a, 'ak', false, false);
    drive(sim, 100);
    a.move.pos = { ...drops.list[0].pos, y: b.move.pos.y };
    drive(sim, 1);
    expect(a.gun.slots[1]).toMatchObject({ id: 'ak', mag: 5 });
    expect(activeWeapon(a.gun).id).toBe('ak');
    expect(drops.list).toHaveLength(0);
    // Zweite Waffe bleibt liegen, weil der Slot jetzt belegt ist
    sim.spawnPlayer(b, { pos: { ...a.move.pos }, yaw: 0 });
    arm(b, 'awm');
    sim.killPlayer(b, a, 'ak', false, false);
    drive(sim, 64);
    expect(drops.list).toHaveLength(1);
    expect(a.gun.slots[1]?.id).toBe('ak');
  });

  it('Benutzen tauscht die angesehene Waffe gegen die eigene', () => {
    const { sim, a, b, drops } = duel();
    arm(b, 'awm');
    b.gun.slots[1]!.mag = 2;
    sim.killPlayer(b, a, 'ak', false, false);
    drive(sim, 128);
    arm(a, 'ak');
    a.gun.slots[1]!.mag = 11;
    const o = drops.list[0];
    a.move.pos = { x: o.pos.x, y: b.move.pos.y, z: o.pos.z + 1.4 };
    // Wegschauen: nichts passiert
    use(sim, a, Math.PI, 0);
    expect(a.gun.slots[1]?.id).toBe('ak');
    const l = lookAt(sim, a, o.pos);
    use(sim, a, l.yaw, l.pitch);
    expect(a.gun.slots[1]).toMatchObject({ id: 'awm', mag: 2 });
    expect(activeWeapon(a.gun).id).toBe('awm');
    expect(a.gun.drawEnd).toBeGreaterThan(a.gun.time);
    expect(drops.list).toHaveLength(1);
    expect(drops.list[0].weapon).toMatchObject({ id: 'ak', mag: 11 });
  });

  it('aus der Ferne oder durch eine Wand lässt sich nichts nehmen', () => {
    const { sim } = duel();
    const eye = { x: -2, y: 1.6, z: 14 };
    const near = { pos: { x: -2, y: 1.6, z: 12.5 } };
    expect(aimedDrop(eye, 0, 0, [near], sim.world)).toBe(near);
    expect(aimedDrop(eye, 0, 0, [{ pos: { x: -2, y: 1.6, z: 14 - DROPS.reach - 0.1 } }], sim.world)).toBeNull();
    const wall = Object.create(sim.world, { lineOfSight: { value: () => false } });
    expect(aimedDrop(eye, 0, 0, [near], wall)).toBeNull();
  });

  it('Abwerfen: Waffe fliegt nach vorn, wird nicht sofort selbst eingesammelt, das Messer bleibt', () => {
    const { sim, a, drops } = duel();
    arm(a, 'ak');
    use(sim, a, 0, 0, BTN.DROP);
    expect(a.gun.slots[1]).toBeNull();
    expect(a.gun.active).toBe(2);
    expect(drops.list).toHaveLength(1);
    drive(sim, 100);
    expect(a.gun.slots[1]).toBeNull();
    const o = drops.list[0];
    expect(a.move.pos.z - o.pos.z).toBeGreaterThan(1.5);
    use(sim, a, 0, 0, BTN.DROP);
    expect(a.gun.active).toBe(3);
    use(sim, a, 0, 0, BTN.DROP);
    expect(a.gun.slots[3]).not.toBeNull();
    expect(drops.list).toHaveLength(2);
  });

  it('gehaltene Taste wirft nur eine Waffe ab', () => {
    const { sim, a, drops } = duel();
    arm(a, 'ak');
    drive(sim, 40, [[a, () => BTN.DROP]]);
    expect(drops.list).toHaveLength(1);
    expect(a.gun.slots[2]).not.toBeNull();
  });

  it('das Kommando DROP überlebt die Prüfung des Servers', () => {
    const c = sanitizeCmd({ seq: 1, buttons: BTN.DROP | (1 << 20), yaw: 0, pitch: 0, viewTick: 0, sw: 0 });
    expect(c?.buttons).toBe(BTN.DROP);
  });

  it('beim Kauf wird die alte Waffe abgelegt', () => {
    const { sim, a, mode, drops } = duel();
    mode.phase = 'freeze';
    mode.phaseEnd = sim.time + 10;
    giveWeapon(a.gun, 'ak');
    a.money = 16000;
    const spawn = sim.map.spawns[1][0].pos;
    a.move.pos = { ...spawn };
    expect(sim.buy(a.id, 'awm')).toBe(true);
    expect(a.gun.slots[1]?.id).toBe('awm');
    expect(drops.list.map((o) => o.weapon.id)).toContain('ak');
  });

  it('zu Rundenbeginn ist der Boden leer', () => {
    const { sim, a, b, mode, drops } = duel();
    arm(b, 'ak');
    sim.killPlayer(b, a, 'ak', false, false);
    expect(drops.list).toHaveLength(1);
    mode.startRound();
    expect(drops.list).toHaveLength(0);
    expect(sim.sharedSnapshot().dw).toBeUndefined();
  });

  it('Entschärfen geht vor', () => {
    const { sim, a, b, mode, drops } = duel();
    arm(a, 'ak');
    sim.killPlayer(a, b, 'ak', false, false);
    drive(sim, 100);
    const o = drops.list[0];
    b.move.pos = { x: o.pos.x, y: a.move.pos.y, z: o.pos.z + 0.7 };
    arm(b, 'awm');
    drive(sim, 4);
    mode.phase = 'planted';
    mode.phaseEnd = sim.time + 40;
    Object.assign(mode.bomb, { state: 2, pos: { ...o.pos }, carrier: 0 });
    const l = lookAt(sim, b, o.pos);
    use(sim, b, l.yaw, l.pitch);
    expect(b.action).toBeTruthy();
    expect(b.gun.slots[1]?.id).toBe('awm');
  });

  it('Sichtbarkeitsfilter: das andere Team erfährt erst beim Hinsehen von der Waffe', () => {
    const { sim, a, b, drops } = duel({ visibilityFilter: true });
    const far = sim.map.spawns[2][0].pos;
    b.move.pos = { ...far };
    arm(a, 'ak');
    use(sim, a, 0, 0, BTN.DROP);
    drive(sim, 32);
    const o = drops.list[0];
    expect(sim.world.lineOfSight(sim.eyePos(b), o.pos)).toBe(false);
    const rows = () => sim.snapshotFor(b.id, sim.sharedSnapshot()).dw ?? [];
    expect(rows()).toHaveLength(0);
    expect(sim.snapshotFor(a.id, sim.sharedSnapshot()).dw).toHaveLength(1);
    b.move.pos = { x: o.pos.x, y: a.move.pos.y, z: o.pos.z + 3 };
    drive(sim, 9);
    expect(rows()).toHaveLength(1);
    // einmal gesehen bleibt bekannt
    b.move.pos = { ...far };
    drive(sim, 9);
    expect(rows()).toHaveLength(1);
  });

  it('höchstens DROPS.max Waffen gleichzeitig', () => {
    const { sim, a, drops } = duel();
    for (let i = 0; i < DROPS.max + 5; i++) {
      giveWeapon(a.gun, 'ak');
      drops.dropSlot(a, 1);
    }
    expect(drops.list).toHaveLength(DROPS.max);
    sim.step();
  });
});
