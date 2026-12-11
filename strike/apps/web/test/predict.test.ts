import { describe, expect, it } from 'vitest';
import { BTN, CollisionWorld, GAME, Simulation, getMap, type Snapshot, type UserCmd } from '@strike/shared';
import { Predictor } from '../src/game/predict';

/**
 * Prüft Client-Vorhersage + Abgleich gegen die echte autoritative Simulation:
 * gleiche Kommandos, künstliche Latenz, Snapshots jeden 2. Tick.
 */
function setup(mode: 'practice' | 'casual' = 'practice', mapId = 'training') {
  const sim = new Simulation({ mode, mapId, seed: 7, botSkill: 0.5, skipWarmup: true });
  const p = sim.addPlayer({ name: 'Tester' });
  const pred = new Predictor(new CollisionWorld(getMap(mapId)));
  pred.pid = p.id;
  return { sim, p, pred };
}

function run(o: ReturnType<typeof setup>, ticks: number, latencyTicks: number, buttonsAt: (t: number) => number, yawAt: (t: number) => number = () => 0, hook?: (t: number) => void) {
  const inflightCmds: { at: number; cmd: UserCmd }[] = [];
  const inflightSnaps: { at: number; s: Snapshot }[] = [];
  let seq = 0;
  // Erster Zustand
  o.pred.reconcile(o.sim.snapshotFor(o.p.id, o.sim.sharedSnapshot()).me, -1);
  for (let t = 0; t < ticks; t++) {
    const cmd: UserCmd = { seq: seq++, buttons: buttonsAt(t), yaw: yawAt(t), pitch: 0, viewTick: o.sim.tick, sw: 0 };
    o.pred.step(cmd);
    inflightCmds.push({ at: t + latencyTicks, cmd });
    while (inflightCmds.length && inflightCmds[0].at <= t) o.sim.queueCmd(o.p.id, inflightCmds.shift()!.cmd);
    hook?.(t);
    o.sim.step();
    if (o.sim.tick % GAME.snapshotEvery === 0) inflightSnaps.push({ at: t + latencyTicks, s: o.sim.snapshotFor(o.p.id, o.sim.sharedSnapshot()) });
    while (inflightSnaps.length && inflightSnaps[0].at <= t) {
      const s = inflightSnaps.shift()!.s;
      o.pred.reconcile(s.me, s.ack);
    }
  }
}

describe('Client-Vorhersage', () => {
  it('stimmt bei Laufen, Strafen, Springen und Ducken mit dem Server überein (100 ms Latenz)', () => {
    const o = setup();
    const pattern = (t: number) => {
      let b = 0;
      if (t % 200 < 150) b |= BTN.FORWARD;
      if (t % 90 > 50) b |= BTN.LEFT;
      if (t % 120 === 30) b |= BTN.JUMP;
      if (t % 300 > 250) b |= BTN.CROUCH;
      return b;
    };
    run(o, 1200, 6, pattern, (t) => Math.sin(t / 80) * 1.2);
    expect(o.pred.maxError).toBeLessThan(0.001);
    expect(o.pred.corrections).toBe(0);
    // Nach Abarbeitung: vorhergesagte Position entspricht Server + unbestätigte Kommandos → Abstand klein
    const d = Math.hypot(o.pred.move.pos.x - o.p.move.pos.x, o.pred.move.pos.z - o.p.move.pos.z);
    expect(d).toBeLessThan(0.1 * 6 + 0.01);
  });

  it('korrigiert serverseitige Abweichungen (z. B. Rückstoß/Teleport) und rechnet unbestätigte Eingaben nach', () => {
    const o = setup();
    run(o, 300, 4, (t) => (t < 200 ? BTN.FORWARD : 0), () => 0, (t) => {
      if (t === 100) o.p.move.pos.x += 0.5; // Server weicht ab
    });
    expect(o.pred.corrections).toBeGreaterThan(0);
    // Nach Stillstand müssen Client und Server wieder exakt übereinstimmen
    expect(Math.abs(o.pred.move.pos.x - o.p.move.pos.x)).toBeLessThan(1e-6);
    expect(Math.abs(o.pred.move.pos.z - o.p.move.pos.z)).toBeLessThan(1e-6);
  });

  it('Waffe: vorhergesagte Munition entspricht dem Server nach Dauerfeuer', () => {
    const o = setup();
    run(o, 200, 5, (t) => (t > 20 && t < 120 ? BTN.ATTACK : 0));
    const held = o.pred.gun.slots[1];
    const sHeld = o.p.gun.slots[1];
    expect(held?.mag).toBe(sHeld?.mag);
    expect(held!.mag).toBeLessThan(30);
  });
});
