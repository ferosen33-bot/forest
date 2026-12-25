import { describe, expect, it } from 'vitest';
import { BTN, CollisionWorld, GAME, NadePractice, PF, Simulation, TICK_DT, bodyHeight, getMap, type Snapshot, type UserCmd } from '@strike/shared';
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
  let prev: Snapshot | null = null;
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
      o.pred.setBodies(
        s.pl
          .filter((p) => p[0] !== o.p.id && p[7] & PF.ALIVE)
          .map((p) => {
            const l = prev?.pl.find((q) => q[0] === p[0]);
            const v = l ? 1 / ((s.t - prev!.t) * TICK_DT) : 0;
            return { x: p[1], y: p[2], z: p[3], h: bodyHeight(p[6]), id: p[0], vx: l ? (p[1] - l[1]) * v : 0, vz: l ? (p[3] - l[3]) * v : 0 };
          }),
      );
      prev = s;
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

  it('Granatenübung: Granate bleibt in der Hand, Sprung zur Wurfstelle setzt Position und Blick sofort', () => {
    const sim = new Simulation({ mode: 'practice', nades: true, mapId: 'neon', seed: 7, skipWarmup: true });
    const p = sim.addPlayer({ name: 'Tester', team: 1 });
    const pred = new Predictor(new CollisionWorld(getMap('neon')));
    pred.pid = p.id;
    pred.keepNades = true;
    let look: number[] = [];
    pred.onSpawn = (yaw, pitch) => (look = [yaw, pitch]);
    const mode = sim.mode as NadePractice;
    while (!mode.search(50));
    for (let i = 0; i < 4; i++) sim.step();
    const held: number[] = [];
    let throws = 0;
    // alle 1,5 s ein Wurf: Vorhersage und Simulation behalten dieselben Granaten in derselben Reihenfolge
    run({ sim, p, pred }, 400, 3, (t) => (t % 96 > 80 ? BTN.ATTACK : 0), () => 0.3, () => {
      held.push(pred.gun.grenades.length);
      throws += sim.takeEvents().filter((e) => e.e === 'thrown').length;
    });
    expect(throws).toBeGreaterThanOrEqual(3);
    expect(Math.min(...held.slice(4))).toBe(4);
    expect(pred.gun.grenades).toEqual(p.gun.grenades);
    expect(pred.gun.active).toBe(4);
    expect(pred.corrections).toBe(0);
    const o = mode.spots![0];
    expect(mode.goTo(p, o)).toBe(true);
    pred.reconcile(sim.snapshotFor(p.id, sim.sharedSnapshot()).me, p.lastSeq);
    expect(pred.move.pos).toEqual(o.from);
    expect(look[0]).toBeCloseTo(o.yaw, 3);
    expect(look[1]).toBeCloseTo(o.pitch, 3);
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

  it('läuft gegen einen laufenden Mitspieler, ohne dass der Server spürbar korrigiert (100 ms Latenz)', () => {
    const o = setup('practice', 'training');
    const mate = o.sim.addPlayer({ name: 'Mate' });
    run(o, 8, 0, () => 0);
    mate.move.pos = { ...o.p.move.pos, z: o.p.move.pos.z - 5 };
    let seq = 0,
      min = Infinity;
    const err: number[] = [];
    run(o, 220, 6, () => BTN.FORWARD, () => 0, () => {
      // Der Mitspieler kommt entgegen, bleibt stehen und geht wieder zurück
      const b = seq < 40 ? BTN.FORWARD : seq < 120 ? 0 : BTN.BACK;
      o.sim.queueCmd(mate.id, { seq: seq++, buttons: b, yaw: Math.PI, pitch: 0, viewTick: o.sim.tick, sw: 0 });
      min = Math.min(min, Math.hypot(o.p.move.pos.x - mate.move.pos.x, o.p.move.pos.z - mate.move.pos.z));
      err.push(o.pred.lastError);
    });
    expect(min).toBeGreaterThan(0.58);
    // Ohne Körper in der Vorhersage liefe man bis zu 0,5 m in ihn hinein und würde zurückgerissen
    expect(Math.max(...err)).toBeLessThan(0.2);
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
