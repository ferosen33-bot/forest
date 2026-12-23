import { describe, expect, it } from 'vitest';
import { BODY, BTN, bodyHeight, getMap, horizontalSpeed, MAPS, MOVEMENT, newMoveState, Simulation, stepMove, TICK_DT, type Body, type MoveInput, type MoveState } from '../src';
import { grounded, input, testWorld } from './helpers';
import { drive, resetSeqs } from './simhelpers';

const world = testWorld();
const EAST = -Math.PI / 2;
const body = (x: number, z: number, o: Partial<Body> = {}): Body => ({ x, y: 0, z, h: MOVEMENT.standHeight, id: 2, ...o });
const go = (s: MoveState, inp: MoveInput, bodies: Body[], ticks: number) => {
  for (let i = 0; i < ticks; i++) stepMove(s, inp, world, TICK_DT, undefined, bodies, 1);
};
const apart = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('Spieler als Hindernis', () => {
  it('niemand läuft durch einen anderen hindurch', () => {
    const s = grounded(world, 0, -30);
    const b = body(3, -30);
    go(s, input({ forward: 1, yaw: EAST }), [b], 128);
    expect(s.pos.x).toBeGreaterThan(3 - BODY.gap - 0.02);
    expect(s.pos.x).toBeLessThan(3 - BODY.gap + 0.01);
    expect(horizontalSpeed(s)).toBeLessThan(0.2);
  });

  it('seitlich versetzt gleitet man vorbei', () => {
    const s = grounded(world, 0, -30.3);
    go(s, input({ forward: 1, yaw: EAST }), [body(3, -30)], 128);
    expect(s.pos.x).toBeGreaterThan(4);
  });

  it('zwei Überlappende gehen auseinander, auch bei exakt gleicher Position', () => {
    for (const dx of [0, 0.2]) {
      const a = grounded(world, 0, -30),
        b = grounded(world, dx, -30);
      for (let i = 0; i < 48; i++) {
        stepMove(a, input(), world, TICK_DT, undefined, [{ ...b.pos, h: 1.8, id: 2 }], 1);
        stepMove(b, input(), world, TICK_DT, undefined, [{ ...a.pos, h: 1.8, id: 1 }], 2);
      }
      expect(apart(a.pos, b.pos)).toBeGreaterThan(BODY.gap - 0.03);
      // Das Schieben ist kein Tempo: wer steht, schießt weiter genau
      expect(horizontalSpeed(a)).toBe(0);
    }
  });

  it('niemand wird in eine Wand geschoben', () => {
    const s = grounded(world, 10 - MOVEMENT.hullRadius - 0.01, 0);
    go(s, input(), [body(s.pos.x - 0.1, 0)], 64);
    expect(s.pos.x).toBeLessThanOrEqual(10 - MOVEMENT.hullRadius + 1e-3);
  });

  it('auf einem geduckten Mitspieler kann man stehen und wird hochgehoben, wenn er aufsteht', () => {
    const s = newMoveState({ x: 0.1, y: 1.6, z: -30 });
    const b = body(0, -30, { h: bodyHeight(1) });
    go(s, input(), [b], 40);
    expect(s.onGround).toBe(true);
    expect(s.pos.y).toBeCloseTo(MOVEMENT.crouchHeight, 3);
    for (let d = 1; d >= 0; d -= 0.1) go(s, input(), [{ ...b, h: bodyHeight(d) }], 1);
    go(s, input(), [{ ...b, h: bodyHeight(0) }], 2);
    expect(s.pos.y).toBeCloseTo(MOVEMENT.standHeight, 3);
    // tritt er weg, fällt man
    go(s, input(), [], 64);
    expect(s.pos.y).toBeCloseTo(0, 3);
  });

  it('weiche Körper versperren keinen Weg', () => {
    const s = grounded(world, 0, -30);
    go(s, input({ forward: 1, yaw: EAST }), [body(3, -30, { soft: true })], 128);
    expect(s.pos.x).toBeGreaterThan(6);
  });
});

describe('Spieler als Hindernis in der Simulation', () => {
  it('zwei Mitspieler laufen aufeinander zu und bleiben getrennt', () => {
    resetSeqs();
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 3, skipWarmup: true });
    const a = sim.addPlayer({ name: 'A' }),
      b = sim.addPlayer({ name: 'B' });
    drive(sim, 64 * 9, [[a, () => 0], [b, () => 0]]);
    b.move.pos = { ...a.move.pos, z: a.move.pos.z - 2.5 };
    a.yaw = 0;
    b.yaw = Math.PI;
    let min = Infinity;
    for (let i = 0; i < 96; i++) {
      drive(sim, 1, [[a, () => BTN.FORWARD], [b, () => BTN.FORWARD]]);
      min = Math.min(min, apart(a.move.pos, b.move.pos));
    }
    expect(min).toBeGreaterThan(BODY.gap - 0.06);
  });

  it('Bots stehen in einer ganzen Runde nie ineinander und bleiben nicht aneinander hängen', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'ironworks', seed: 5, botSkill: 0.6, skipWarmup: true });
    for (let i = 0; i < 10; i++) sim.addBot(((i % 2) + 1) as 1 | 2);
    let near = 0,
      inside = 0,
      longest = 0;
    const last = new Map<number, { x: number; z: number; t: number }>();
    for (let t = 0; t < 64 * 60; t++) {
      sim.step();
      sim.takeEvents();
      if (t % 4) continue;
      const ps = [...sim.players.values()].filter((p) => p.alive);
      ps.forEach((p, i) => {
        for (const q of ps.slice(i + 1)) {
          if (Math.abs(p.move.pos.y - q.move.pos.y) > 1.2) continue;
          const d = apart(p.move.pos, q.move.pos);
          if (d < 3) near++;
          if (d < 0.55) inside++;
        }
        const wants = (p.lastButtons & (BTN.FORWARD | BTN.BACK | BTN.LEFT | BTN.RIGHT)) !== 0 && sim.mode.canMove(p) && !p.action;
        const l = last.get(p.id);
        if (!wants || !l || apart(p.move.pos, l) > 0.5) last.set(p.id, { x: p.move.pos.x, z: p.move.pos.z, t });
        else longest = Math.max(longest, t - l.t);
      });
    }
    expect(near).toBeGreaterThan(100);
    expect(inside).toBe(0);
    expect(longest / 64).toBeLessThan(5);
  });

  it('Startplätze aller Maps liegen weit genug auseinander', () => {
    for (const m of MAPS) {
      const spawns = getMap(m.id).spawns;
      for (const team of [1, 2] as const) {
        const list = spawns[team] ?? [];
        list.forEach((a, i) => {
          for (const b of list.slice(i + 1)) if (Math.abs(a.pos.y - b.pos.y) < 1.8) expect(apart(a.pos, b.pos), `${m.id} Team ${team}`).toBeGreaterThan(BODY.gap);
        });
      }
    }
  });
});
