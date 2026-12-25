import { describe, expect, it } from 'vitest';
import { aimedSwitch, anglesFromDir, applyGates, BTN, CollisionWorld, CONTROLS, emptyCmd, eyeHeight, gateCenter, gateStep, getMap, Simulation, SnapReader, SnapWriter, type SimPlayer, type SwitchDef } from '../src';

const MAP = 'terrarium';
const map = getMap(MAP);

function start() {
  const sim = new Simulation({ mode: 'casual', mapId: MAP, seed: 5, skipWarmup: true });
  const a = sim.addPlayer({ name: 'A', team: 1 }),
    b = sim.addPlayer({ name: 'B', team: 2 });
  for (let i = 0; i < 64 * 40 && !sim.mode.canMove(a); i++) sim.step();
  expect(sim.mode.canMove(a)).toBe(true);
  sim.takeEvents();
  return { sim, a, b };
}
let seq = 1000;
/** Vor einen Schalter stellen, hinsehen und einmal drücken */
function press(sim: Simulation, p: SimPlayer, sw: SwitchDef) {
  p.move.pos = { x: sw.pos.x + Math.sin(sw.yaw), y: 0.02, z: sw.pos.z + Math.cos(sw.yaw) };
  p.move.vel = { x: 0, y: 0, z: 0 };
  const a = anglesFromDir({ x: sw.pos.x - p.move.pos.x, y: sw.pos.y - eyeHeight(0), z: sw.pos.z - p.move.pos.z });
  for (const buttons of [0, BTN.USE, 0]) sim.processCmd(p, { ...emptyCmd(++seq), yaw: a.yaw, pitch: a.pitch, buttons });
}
const run = (sim: Simulation, s: number) => {
  for (let i = 0; i < s * 64; i++) sim.step();
};
/** Sicht durch das Schott hindurch */
const through = (w: CollisionWorld, i: number) => {
  const c = gateCenter(map.gates![i]);
  return w.lineOfSight({ x: c.x - 2, y: 1.4, z: c.z }, { x: c.x + 2, y: 1.4, z: c.z });
};

describe('Schotts und Bewässerung', () => {
  it('liegen nur auf Terrarium und jeder Schalter hängt frei und erreichbar an der Wand', () => {
    expect(map.gates).toHaveLength(2);
    expect(map.mists).toHaveLength(1);
    const w = new CollisionWorld(map);
    for (const sw of [...map.gates!, ...map.mists!].flatMap((g) => g.switches)) {
      const eye = { x: sw.pos.x + Math.sin(sw.yaw), y: eyeHeight(0), z: sw.pos.z + Math.cos(sw.yaw) };
      const a = anglesFromDir({ x: sw.pos.x - eye.x, y: sw.pos.y - eye.y, z: sw.pos.z - eye.z });
      expect(aimedSwitch(map, eye, a.yaw, a.pitch)?.sw).toBe(sw);
      // davor ist Platz, dahinter sitzt gleich die Wand
      expect(w.hullOverlaps(eye.x, 0.02, eye.z, 0.32, 1.8)).toBe(false);
      const back = w.raycast({ ...sw.pos }, { x: -Math.sin(sw.yaw), y: 0, z: -Math.cos(sw.yaw) }, 0.3);
      expect(back).not.toBeNull();
      // von hinten durch die Wand geht es nicht
      const behind = { x: sw.pos.x - Math.sin(sw.yaw) * 1.2, y: eyeHeight(0), z: sw.pos.z - Math.cos(sw.yaw) * 1.2 };
      const b = anglesFromDir({ x: sw.pos.x - behind.x, y: sw.pos.y - behind.y, z: sw.pos.z - behind.z });
      expect(aimedSwitch(map, behind, b.yaw, b.pitch)?.sw).not.toBe(sw);
    }
  });

  it('schließt und öffnet auf Knopfdruck, hält Blick, Kugeln und Spieler auf', () => {
    const { sim, a, b } = start();
    const g = map.gates![0];
    expect(through(sim.world, 0)).toBe(true);
    press(sim, a, g.switches[1]);
    expect(sim.takeEvents().filter((e) => e.e === 'snd').map((e) => e.s)).toEqual(expect.arrayContaining(['switch', 'gate']));
    run(sim, CONTROLS.steps * CONTROLS.stepTime + 0.2);
    expect(sim.controls.gates[0].step).toBe(CONTROLS.steps);
    expect(through(sim.world, 0)).toBe(false);
    expect(through(sim.world, 1)).toBe(true);
    expect(sim.takeEvents().some((e) => e.e === 'snd' && e.s === 'gateshut')).toBe(true);
    // die andere Seite öffnet es wieder
    press(sim, b, g.switches[0]);
    run(sim, CONTROLS.steps * CONTROLS.stepTime + 0.2);
    expect(sim.controls.gates[0].step).toBe(0);
    expect(through(sim.world, 0)).toBe(true);
  });

  it('klemmt niemanden ein: Wer im Schott steht, hält es auf', () => {
    const { sim, a, b } = start();
    const g = map.gates![1],
      c = gateCenter(g);
    press(sim, a, g.switches[0]);
    b.move.pos = { x: c.x, y: 0.02, z: c.z };
    run(sim, 3);
    expect(sim.controls.gates[1].step).toBeLessThan(CONTROLS.steps);
    expect(sim.world.hullOverlaps(b.move.pos.x, 0.02, b.move.pos.z, 0.32, 1.8)).toBe(false);
    b.move.pos = { x: c.x + 3, y: 0.02, z: c.z };
    run(sim, 2);
    expect(sim.controls.gates[1].step).toBe(CONTROLS.steps);
  });

  it('neue Runde: Schotts offen, Bewässerung bereit, kein Nebel', () => {
    const { sim, a } = start();
    press(sim, a, map.gates![0].switches[1]);
    press(sim, a, map.mists![0].switches[0]);
    run(sim, 2);
    expect(sim.sharedSnapshot().ct).toBeDefined();
    expect(sim.smokes.length).toBeGreaterThan(0);
    sim.clearUtility();
    expect(sim.sharedSnapshot().ct).toBeUndefined();
    expect(sim.sharedSnapshot().sm).toBeUndefined();
    expect(through(sim.world, 0)).toBe(true);
  });

  it('Bewässerung: Nebel nimmt die Sicht, vergeht wieder und braucht dann eine Pause', () => {
    const { sim, a } = start();
    const m = map.mists![0],
      n = m.nozzles[0];
    const from = { x: n.x - 5, y: 1.6, z: n.z },
      to = { x: n.x + 5, y: 1.6, z: n.z };
    expect(sim.smokeBlocks(from, to)).toBe(false);
    press(sim, a, m.switches[1]);
    run(sim, 4);
    expect(sim.smokes).toHaveLength(m.nozzles.length);
    expect(sim.smokes.every((s) => s.mist)).toBe(true);
    expect(sim.smokeBlocks(from, to)).toBe(true);
    // zweiter Druck während der Pause bewirkt nichts
    press(sim, a, m.switches[1]);
    run(sim, CONTROLS.mistTime);
    expect(sim.smokes).toHaveLength(0);
    expect(sim.smokeBlocks(from, to)).toBe(false);
    run(sim, CONTROLS.mistPause);
    expect(sim.mode.canMove(a)).toBe(true);
    press(sim, a, m.switches[1]);
    run(sim, 2);
    expect(sim.smokes.length).toBeGreaterThan(0);
  });

  it('kommt über die Leitung an: Zustand der Schotts und Kennzeichen des Nebels', () => {
    const { sim, a } = start();
    press(sim, a, map.gates![0].switches[1]);
    press(sim, a, map.mists![0].switches[0]);
    run(sim, 2.5);
    const snap = sim.snapshotFor(a.id, sim.sharedSnapshot());
    const got = new SnapReader().read(new SnapWriter().write(snap))!;
    expect(got.ct).toEqual(snap.ct);
    expect(got.sm!.map((s) => s[5])).toEqual(snap.sm!.map(() => 1));
    expect(got.sm![0][4]).toBeCloseTo(snap.sm![0][4], 1);
    // Client-Welt übernimmt dieselbe Kollision
    const w = new CollisionWorld(map);
    applyGates(w, map, got.ct);
    expect(gateStep(got.ct![0])).toBe(CONTROLS.steps);
    expect(through(w, 0)).toBe(false);
    applyGates(w, map, undefined);
    expect(through(w, 0)).toBe(true);
  });

  it('Bots öffnen ein geschlossenes Schott, das auf ihrem Weg liegt', () => {
    let opened = 0;
    for (const seed of [3, 4, 5]) {
      const sim = new Simulation({ mode: 'casual', mapId: MAP, seed, botSkill: 0.5, skipWarmup: true });
      const p = sim.addPlayer({ name: 'Mensch', team: 2 });
      const bot = sim.addBot(1);
      for (let i = 0; i < 64 * 40 && !sim.mode.canMove(bot); i++) sim.step();
      p.move.pos = { x: 0, y: 0.02, z: -58 };
      const g = map.gates![0],
        c = gateCenter(g);
      press(sim, p, g.switches[0]);
      run(sim, 2);
      expect(sim.controls.gates[0].step).toBe(CONTROLS.steps);
      p.move.pos = { x: 0, y: 0.02, z: -58 };
      bot.move.pos = { x: c.x + 6, y: 0.02, z: c.z };
      sim.botGoal = (q) => (q === bot ? { pos: { x: c.x - 8, y: 0, z: c.z }, walk: false } : null);
      for (let i = 0; i < 64 * 14 && bot.move.pos.x > c.x - 1.5; i++) sim.step();
      if (bot.move.pos.x < c.x - 1.4) opened++;
    }
    expect(opened).toBe(3);
  });
});
