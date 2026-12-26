import { beforeEach, describe, expect, it } from 'vitest';
import { anglesFromDir, BTN, CONTROLS, emptyCmd, eyeHeight, gateCenter, gateHurt, gatePassable, gateStep, getMap, Simulation, ZE_GATE, ZOMBIE, ZOMBIE_MAPS, type SimPlayer, type SwitchDef, type ZombieMode } from '../src';
import { drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

const CURB = 0.14;
let seq = 5000;
/** Vor einen Schalter stellen, hinsehen und einmal drücken */
function press(sim: Simulation, p: SimPlayer, sw: SwitchDef) {
  put(p, sw.pos.x + Math.sin(sw.yaw), sw.pos.z + Math.cos(sw.yaw));
  const a = anglesFromDir({ x: sw.pos.x - p.move.pos.x, y: sw.pos.y - CURB - eyeHeight(0), z: sw.pos.z - p.move.pos.z });
  for (const buttons of [0, BTN.USE, 0]) sim.processCmd(p, { ...emptyCmd(++seq), yaw: a.yaw, pitch: a.pitch, buttons });
}
const put = (p: SimPlayer, x: number, z: number) => {
  p.move.pos = { x, y: CURB, z };
  p.move.vel = { x: 0, y: 0, z: 0 };
};
/** Runde läuft; ab drei Spielern gibt es einen Mutterzombie */
function live(mapId: string, players: number, seed = 4) {
  const sim = new Simulation({ mode: 'zombie', mapId, seed });
  const ps = Array.from({ length: players }, (_, i) => sim.addPlayer({ name: `P${i}` }));
  drive(sim, ZOMBIE.infectCountdown * 64 + 2);
  const mode = sim.mode as ZombieMode;
  expect(mode.phase).toBe('live');
  for (const p of ps) p.hp = 1e9;
  sim.takeEvents();
  return { sim, mode, humans: ps.filter((p) => p.team === 1), zombie: ps.find((p) => p.team === 2)!, gates: sim.map.gates! };
}
/** Horde zum Testen gezielt aufstellen */
const spawn = (mode: ZombieMode, x: number, z: number, type = 0) => {
  const n = (mode as unknown as { addNpc(s: unknown): (typeof mode.npcs)[number] }).addNpc({ pos: { x, y: 0.02, z }, yaw: 0 });
  n.type = type as 0;
  n.move.pos = { x, y: 0.02, z };
  n.hp = n.maxHp = 1e9;
  return n;
};
/** Der gewöhnliche Nachschub bleibt aus */
const quiet = (mode: ZombieMode) => ((mode as unknown as { calmUntil: number }).calmUntil = 1e9);
const safe = (sim: Simulation, i: number, d = 6) => {
  const g = sim.map.gates![i],
    c = gateCenter(g);
  return g.axis === 'x' ? { x: c.x, z: g.c + g.push! * d } : { x: g.c + g.push! * d, z: c.z };
};
/** Schalter auf der Seite der Überlebenden */
const inner = (sim: Simulation, i: number) => {
  const g = sim.map.gates![i];
  return g.switches.find((s) => Math.sign((g.axis === 'x' ? s.pos.z : s.pos.x) - g.c) === g.push)!;
};

describe('Rolltore auf den Zombie-Maps', () => {
  it('gibt es auf jeder Zombie-Map, einschlagbar und quer über den ganzen Weg', () => {
    for (const id of ZOMBIE_MAPS) {
      const gates = getMap(id).gates ?? [];
      expect(gates.length, id).toBe(2);
      for (const g of gates) {
        expect(g.hp, `${id} ${g.id}`).toBeGreaterThan(0);
        expect(g.switches.length).toBe(2);
      }
      // Hinweis, dass man sie schließen kann, kommt an der richtigen Stelle der Route
      expect(getMap(id).ze!.stages.some((s) => s.tip), id).toBe(true);
      // sind alle Tore eines Durchgangs zu, führt kein Weg mehr hindurch (keine Lücke in der Wand)
      const sim = new Simulation({ mode: 'zombie', mapId: id, seed: 2 });
      for (const d of sim.map.dynamics) (sim.mode as unknown as { setDoor(i: string, o: boolean): void }).setDoor(d.id, true);
      const groups = id === 'ze_outbreak' ? [[0], [1]] : [[0, 1]];
      for (const grp of groups) {
        const block = grp.flatMap((i) => {
          const g = gates[i],
            y = { min: g.y0, max: g.y1 };
          return g.axis === 'x'
            ? sim.nav.nodesOverlapping({ x: g.a0, y: y.min, z: g.c - 0.3 }, { x: g.a1, y: y.max, z: g.c + 0.3 })
            : sim.nav.nodesOverlapping({ x: g.c - 0.3, y: y.min, z: g.a0 }, { x: g.c + 0.3, y: y.max, z: g.a1 });
        });
        const at = (d: number) => {
          const p = safe(sim, grp[0], d);
          return sim.nav.nearest({ ...p, y: 0 }, 3, true);
        };
        expect(sim.nav.path(at(-5), at(5)), id).not.toBeNull();
        for (const n of block) sim.nav.blocked[n] = 1;
        expect(sim.nav.path(at(-5), at(5)), `${id} ${grp}`).toBeNull();
        for (const n of block) sim.nav.blocked[n] = 0;
      }
    }
  });

  it('nur Überlebende bedienen sie; Krallen schlagen sie ein, danach bleiben sie bis zur nächsten Runde offen', () => {
    const { sim, mode, humans, zombie } = live('ze_outbreak', 4);
    quiet(mode);
    drive(sim, ZOMBIE.motherAwaken * 64 + 2);
    const g = sim.map.gates![0],
      st = sim.controls.gates[0];
    for (const h of humans) put(h, 34, 62);
    press(sim, zombie, g.switches[0]);
    expect(st.closing).toBe(false);
    press(sim, humans[0], inner(sim, 0));
    expect(st.closing).toBe(true);
    drive(sim, 3 * 64);
    expect(st.step).toBe(CONTROLS.steps);
    // Infizierter steht davor und schlägt zu
    const c = gateCenter(g);
    zombie.gun.drawEnd = zombie.gun.nextFire = 0;
    const face = anglesFromDir({ x: 1, y: 0, z: 0 });
    const claw = () => {
      put(zombie, g.c - 1.1, c.z);
      sim.processCmd(zombie, { ...emptyCmd(++seq), yaw: face.yaw, buttons: BTN.ATTACK });
      sim.step();
    };
    claw();
    expect(st.dmg).toBe(ZE_GATE.claw);
    let ct = sim.controls.code()![0];
    expect(gateHurt(ct)).toBeGreaterThan(0);
    expect(gateHurt(ct)).toBeLessThan(1);
    expect(sim.takeEvents().some((e) => e.e === 'snd' && e.s === 'gatehit')).toBe(true);
    for (let i = 0; i < 64 * 60 && !st.broken; i++) claw();
    expect(st.broken).toBe(true);
    expect(sim.takeEvents().some((e) => e.e === 'snd' && e.s === 'gatebreak')).toBe(true);
    ct = sim.controls.code()![0];
    expect(gateHurt(ct)).toBe(1);
    expect(gatePassable(g, gateStep(ct))).toBe(true);
    expect(sim.world.lineOfSight({ x: g.c - 1, y: 1.4, z: c.z }, { x: g.c + 1, y: 1.4, z: c.z })).toBe(true);
    // kaputt ist kaputt
    drive(sim, 64);
    press(sim, humans[0], inner(sim, 0));
    expect(st.closing).toBe(false);
    mode.startRound();
    expect(st).toMatchObject({ broken: false, dmg: 0, step: 0 });
  });

  it('die Horde schlägt ein Tor auf ihrem Weg ein, und wer darin steht, hält es auf', () => {
    const { sim, mode, humans } = live('ze_outbreak', 1);
    quiet(mode);
    const g = sim.map.gates![0],
      c = gateCenter(g),
      st = sim.controls.gates[0];
    const p = humans[0];
    press(sim, p, inner(sim, 0));
    put(p, 36, 62);
    // ein Zombie mitten im Tor: es bleibt auf ihm stehen
    const n = spawn(mode, g.c, c.z);
    n.stunUntil = 1e9;
    drive(sim, 4 * 64, [[p, () => 0]]);
    expect(st.step).toBeGreaterThan(0);
    expect(gatePassable(g, st.step)).toBe(true);
    n.alive = false;
    n.diedAt = sim.time;
    drive(sim, 3 * 64, [[p, () => 0]]);
    expect(st.step).toBe(CONTROLS.steps);
    for (let i = 0; i < 5; i++) spawn(mode, g.c - 2.5 - (i >> 1) * 0.9, 60 + (i % 2)); // neben der Straßenbahn
    let t = 0;
    for (; t < 64 * 90 && !st.broken; t++) drive(sim, 1, [[p, () => 0]]);
    expect(st.broken).toBe(true);
    // danach laufen sie hindurch
    drive(sim, 64 * 6, [[p, () => 0]]);
    expect(mode.npcs.filter((q) => q.alive && q.move.pos.x > g.c).length).toBeGreaterThan(0);
  });

  it('steht ein zweites Tor offen, läuft die Horde dorthin, statt das geschlossene einzuschlagen', () => {
    const { sim, mode, humans } = live('ze_whiteout', 1);
    quiet(mode);
    const p = humans[0];
    press(sim, p, inner(sim, 0));
    const home = { x: -26, z: 18 };
    put(p, home.x, home.z);
    drive(sim, 3 * 64, [[p, () => 0]]);
    expect(sim.controls.gates[0].step).toBe(CONTROLS.steps);
    const g = sim.map.gates![0],
      n = spawn(mode, -13, -12);
    // Weg zurück durch den Tunnel und durch die Schlucht ist länger als der erlaubte Umweg: Tor einschlagen
    drive(sim, 64 * 12, [[p, () => 0]]);
    const long = sim.controls.gates[0].dmg;
    expect(long).toBeGreaterThan(0);
    n.alive = false;
    // An der Weggabelung ist der Umweg kurz: durch die Schlucht
    const m = spawn(mode, -26, -52);
    for (let i = 0; i < 64 * 40 && m.move.pos.z < g.c + 1; i++) drive(sim, 1, [[p, () => 0]]);
    expect(m.move.pos.z).toBeGreaterThan(g.c);
    expect(sim.controls.gates[0].dmg).toBe(long);
  });

  it('hinter geschlossenen Toren taucht kein Nachschub der Horde auf', () => {
    const { sim, mode, humans } = live('ze_whiteout', 1);
    const p = humans[0];
    for (const i of [0, 1]) {
      press(sim, p, inner(sim, i));
      drive(sim, 4, [[p, () => 0]]);
    }
    put(p, -12, 22);
    drive(sim, 4 * 64, [[p, () => 0]]);
    expect(sim.controls.gates.every((g) => g.step === CONTROLS.steps)).toBe(true);
    mode.npcs = [];
    for (const g of sim.map.gates!) (g as { hp: number }).hp = 1e9;
    let seen = 0;
    const known = new Set<number>();
    for (let i = 0; i < 64 * 40; i++) {
      drive(sim, 1, [[p, () => 0]]);
      for (const n of mode.npcs)
        if (!known.has(n.id)) {
          known.add(n.id);
          seen++;
          expect(n.move.pos.z).toBeLessThan(sim.map.gates![0].c);
        }
    }
    expect(seen).toBeGreaterThan(1);
    for (const g of sim.map.gates!) (g as { hp: number }).hp = 900;
  });

  it('Bots schließen das Tor hinter der Gruppe, warten aber auf Nachzügler', () => {
    const sim = new Simulation({ mode: 'zombie', mapId: 'ze_outbreak', seed: 9, botSkill: 0.7 });
    const late = sim.addPlayer({ name: 'Nachzügler' });
    const bot = sim.addBot(1);
    const mode = sim.mode as ZombieMode;
    drive(sim, ZOMBIE.infectCountdown * 64 + 2);
    quiet(mode);
    const st = sim.controls.gates[0],
      g = sim.map.gates![0];
    // wer von beiden Mutterzombie wurde, kommt zurück ins Team der Überlebenden
    for (const p of [late, bot]) if (p.team === 2) (mode as unknown as { makeHuman(q: SimPlayer): void }).makeHuman(((p.team = 1), p));
    for (const p of [late, bot]) p.hp = 1e9;
    put(bot, g.c + 3, 59);
    put(late, g.c - 12, 59);
    spawn(mode, g.c - 26, 59).stunUntil = 1e9;
    for (let i = 0; i < 64 * 5; i++) {
      drive(sim, 1, [[late, () => 0]]);
      expect(st.closing).toBe(false);
    }
    put(late, g.c + 5, 60);
    for (let i = 0; i < 64 * 12 && !st.closing; i++) drive(sim, 1, [[late, () => 0]]);
    expect(st.closing).toBe(true);
  });

  it('ganze Runden nur mit Bots: Tore werden geschlossen und wieder durchbrochen, niemand schaltet im Dauerlauf', () => {
    let shut = 0,
      broken = 0;
    for (const id of ZOMBIE_MAPS) {
      const sim = new Simulation({ mode: 'zombie', mapId: id, seed: 34, botSkill: 0.55 });
      for (let i = 0; i < 10; i++) sim.addBot(1);
      const mode = sim.mode as ZombieMode;
      let here = 0;
      const was = sim.controls.gates.map(() => false);
      for (let t = 0; t < 64 * 60 * 12 && mode.round < 3 && !mode.finished; t++) {
        sim.step();
        sim.takeEvents();
        sim.controls.gates.forEach((g, i) => {
          if (g.closing && !was[i]) here++;
          if (g.broken && was[i]) broken++;
          was[i] = g.closing;
          expect(g.uses).toBeLessThan(ZE_GATE.uses * 3);
        });
      }
      expect(mode.round, id).toBe(3);
      expect(here, id).toBeGreaterThan(0);
      shut += here;
    }
    expect(broken).toBeGreaterThan(0);
    expect(shut).toBeGreaterThan(3);
  }, 120000);
});
