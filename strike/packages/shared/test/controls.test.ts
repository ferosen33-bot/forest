import { describe, expect, it } from 'vitest';
import { aimedSwitch, anglesFromDir, applyGates, BTN, CollisionWorld, CONTROLS, darkOff, emptyCmd, eyeHeight, gateCenter, gateHalted, gatePassable, gateSlices, gateState, gateStep, gateTiming, getMap, MAPS, Simulation, SnapReader, SnapWriter, switchesOf, TACTICS, veilBetween, type BombMode, type SimPlayer, type SwitchDef } from '../src';

const MAP = 'terrarium';
const map = getMap(MAP);
const ALL = MAPS.map((m) => getMap(m.id));

function start(mapId = MAP) {
  const sim = new Simulation({ mode: 'casual', mapId, seed: 5, skipWarmup: true });
  const a = sim.addPlayer({ name: 'A', team: 1 }),
    b = sim.addPlayer({ name: 'B', team: 2 });
  for (let i = 0; i < 64 * 40 && !sim.mode.canMove(a); i++) sim.step();
  expect(sim.mode.canMove(a)).toBe(true);
  sim.takeEvents();
  return { sim, a, b };
}
let seq = 1000;
/** Höhe zum Hinstellen: knapp über der Gehsteigkante */
const CURB = 0.14;
/** Vor einen Schalter stellen, hinsehen und einmal drücken */
function press(sim: Simulation, p: SimPlayer, sw: SwitchDef) {
  p.move.pos = { x: sw.pos.x + Math.sin(sw.yaw), y: CURB, z: sw.pos.z + Math.cos(sw.yaw) };
  p.move.vel = { x: 0, y: 0, z: 0 };
  const a = anglesFromDir({ x: sw.pos.x - p.move.pos.x, y: sw.pos.y - CURB - eyeHeight(0), z: sw.pos.z - p.move.pos.z });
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
  it('gibt es auf jeder Bomben- und Zombie-Karte, und jeder Schalter hängt frei und erreichbar an der Wand', () => {
    const count = Object.fromEntries(ALL.map((m) => [m.id, [...switchesOf(m)].length]).filter(([, n]) => n));
    expect(count).toEqual({ dustfront: 4, ironworks: 2, neon: 3, frostline: 4, terrarium: 6, ze_lasttrain: 4, ze_outbreak: 4, ze_whiteout: 4 });
    for (const m of ALL) {
      const w = new CollisionWorld(m);
      for (const { sw } of switchesOf(m)) {
        const eye = { x: sw.pos.x + Math.sin(sw.yaw), y: eyeHeight(0), z: sw.pos.z + Math.cos(sw.yaw) };
        const a = anglesFromDir({ x: sw.pos.x - eye.x, y: sw.pos.y - eye.y, z: sw.pos.z - eye.z });
        const at = `${m.id} ${JSON.stringify(sw.pos)}`;
        expect(aimedSwitch(m, eye, a.yaw, a.pitch)?.sw, at).toBe(sw);
        // davor ist Platz, dahinter sitzt gleich die Wand
        expect(w.hullOverlaps(eye.x, CURB, eye.z, 0.32, 1.8), at).toBe(false);
        const back = w.raycast({ ...sw.pos }, { x: -Math.sin(sw.yaw), y: 0, z: -Math.cos(sw.yaw) }, 0.3);
        expect(back, at).not.toBeNull();
        // von hinten durch die Wand geht es nicht
        const behind = { x: sw.pos.x - Math.sin(sw.yaw) * 1.2, y: eyeHeight(0), z: sw.pos.z - Math.cos(sw.yaw) * 1.2 };
        const b = anglesFromDir({ x: sw.pos.x - behind.x, y: sw.pos.y - behind.y, z: sw.pos.z - behind.z });
        expect(aimedSwitch(m, behind, b.yaw, b.pitch)?.sw, at).not.toBe(sw);
      }
      // Tore füllen ihre Öffnung: zu ist nirgends ein Spalt, durch den jemand passt, offen steht nichts im Weg
      for (const g of m.gates ?? []) {
        const [a, b] = g.axis === 'x' ? [{ x: (g.a0 + g.a1) / 2, z: g.c - 1 }, { x: (g.a0 + g.a1) / 2, z: g.c + 1 }] : [{ x: g.c - 1, z: (g.a0 + g.a1) / 2 }, { x: g.c + 1, z: (g.a0 + g.a1) / 2 }];
        for (const y of [0.3, 1.2, 1.9]) expect(w.lineOfSight({ ...a, y: g.y0 + y }, { ...b, y: g.y0 + y }), `${m.id} ${g.id}`).toBe(true);
        for (const s of [g.a0 - 0.25, g.a1 + 0.25]) {
          const p = g.axis === 'x' ? { x: s, z: g.c } : { x: g.c, z: s };
          expect(w.hullOverlaps(p.x, 0.02, p.z, 0.1, 1.8), `${m.id} ${g.id} Laibung`).toBe(true);
        }
      }
    }
  });

  it('schließt und öffnet auf Knopfdruck, hält Blick, Kugeln und Spieler auf', () => {
    const { sim, a, b } = start();
    const g = map.gates![0];
    expect(through(sim.world, 0)).toBe(true);
    press(sim, a, g.switches[1]);
    expect(sim.takeEvents().filter((e) => e.e === 'snd').map((e) => e.s)).toEqual(expect.arrayContaining(['switch', 'gate']));
    run(sim, CONTROLS.steps * CONTROLS.slide.stepTime + 0.2);
    expect(sim.controls.gates[0].step).toBe(CONTROLS.steps);
    expect(through(sim.world, 0)).toBe(false);
    expect(through(sim.world, 1)).toBe(true);
    expect(sim.takeEvents().some((e) => e.e === 'snd' && e.s === 'gateshut')).toBe(true);
    // die andere Seite öffnet es wieder
    press(sim, b, g.switches[0]);
    run(sim, CONTROLS.steps * CONTROLS.slide.stepTime + 0.2);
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

describe('Rolltor auf Ironworks', () => {
  const iron = getMap('ironworks'),
    g = iron.gates![0],
    c = gateCenter(g),
    full = CONTROLS.steps * CONTROLS.roll.stepTime;
  const see = (sim: Simulation, y: number) => sim.world.lineOfSight({ x: c.x, y, z: c.z - 1 }, { x: c.x, y, z: c.z + 1 });

  it('fährt von oben zu, hält auf halbem Weg an und lässt unten Beine und Kugeln durch', () => {
    const { sim, a } = start('ironworks');
    press(sim, a, g.switches[0]);
    run(sim, full / 2);
    press(sim, a, g.switches[0]);
    const st = sim.controls.gates[0];
    expect(st.halt).toBe(true);
    const step = st.step;
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(CONTROLS.steps);
    run(sim, 2);
    expect(st.step).toBe(step);
    expect(see(sim, 0.5)).toBe(true);
    expect(see(sim, 3.8)).toBe(false);
    expect(gateHalted(sim.sharedSnapshot().ct![0])).toBe(true);
    // der nächste Druck dreht um: es geht wieder auf
    press(sim, a, g.switches[0]);
    run(sim, full);
    expect(st).toMatchObject({ step: 0, closing: false, halt: false });
    expect(sim.sharedSnapshot().ct).toBeUndefined();
  });

  it('ist zu dicht, und halb offen weiß jeder, ob er hindurchpasst', () => {
    const { sim, a } = start('ironworks');
    press(sim, a, g.switches[1]);
    run(sim, full + 0.3);
    expect(see(sim, 0.3)).toBe(false);
    expect(gateState(sim, 0)).toBe('shut');
    for (let k = 0; k <= CONTROLS.steps; k++) {
      const w = new CollisionWorld(iron);
      applyGates(w, iron, [k]);
      expect(w.hullOverlaps(c.x, 0.02, c.z, 0.32, 1.8), `Stufe ${k}`).toBe(!gatePassable(g, k));
    }
    expect(gateSlices(g, 0)).toHaveLength(1);
  });
});

describe('Schleuse auf Frostline', () => {
  const frost = getMap('frostline'),
    [outer, inner] = frost.gates!;
  it('einmal in Betrieb ist immer genau eine Tür zu – und nie sind beide offen', () => {
    const { sim, a } = start('frostline');
    const [o, i] = sim.controls.gates;
    expect([o.step, i.step]).toEqual([0, 0]);
    press(sim, a, outer.switches[0]);
    run(sim, CONTROLS.lockGap + 0.1);
    expect([o.step, i.step]).toEqual([CONTROLS.steps, 0]);
    let both = 0;
    for (const sw of [inner.switches[1], outer.switches[1], inner.switches[0]]) {
      const was = o.closing;
      press(sim, a, sw);
      expect(o.closing).toBe(!was);
      // Wer sofort noch einmal drückt, erreicht nichts
      press(sim, a, sw);
      expect(o.closing).toBe(!was);
      for (let t = 0; t < CONTROLS.lockGap * 64 + 6; t++) {
        sim.step();
        expect(o.step < CONTROLS.steps && i.step < CONTROLS.steps && o.closing === i.closing).toBe(false);
        if (!o.step && !i.step) both++;
      }
      expect([o.step, i.step].sort()).toEqual([0, CONTROLS.steps]);
    }
    expect(both).toBe(0);
  });

  it('Bots kommen aus beiden Richtungen hindurch, auch wenn sie sich begegnen', () => {
    for (const seed of [3, 4, 5]) {
      const { sim, a } = start('frostline');
      const l = sim.addBot(1, 0.5 + seed / 100),
        r = sim.addBot(1, 0.5);
      for (let t = 0; t < 64 * 40 && !(sim.mode.canMove(l) && l.alive && r.alive); t++) sim.step();
      if (!l.alive) sim.spawnPlayer(l, { pos: { x: 8, y: 0.02, z: 0 }, yaw: 0 });
      if (!r.alive) sim.spawnPlayer(r, { pos: { x: 30, y: 0.02, z: -1.8 }, yaw: 0 });
      press(sim, a, outer.switches[0]);
      a.move.pos = { x: 0, y: 0.02, z: 58 };
      run(sim, 2);
      l.move.pos = { x: 8, y: 0.02, z: 0 };
      r.move.pos = { x: 28, y: 0.02, z: -1.8 };
      sim.botGoal = (q) => (q === l ? { pos: { x: 28, y: 0, z: -1.8 }, walk: false } : q === r ? { pos: { x: 8, y: 0, z: 0 }, walk: false } : null);
      let lt = 0,
        rt = 0;
      for (let t = 1; t < 64 * 45 && !(lt && rt); t++) {
        sim.step();
        if (!lt && l.move.pos.x > 22) lt = t / 64;
        if (!rt && r.move.pos.x < 14.5) rt = t / 64;
      }
      expect(lt, `links → rechts, ${seed}`).toBeGreaterThan(0);
      expect(rt, `rechts → links, ${seed}`).toBeGreaterThan(0);
    }
  });
});

describe('Vorhänge auf Dustfront', () => {
  const dust = getMap('dustfront');
  it('nehmen die Sicht, aber weder Spieler noch Kugeln werden aufgehalten', () => {
    const { sim, a } = start('dustfront');
    for (const [i, g] of dust.gates!.entries()) {
      const c = gateCenter(g);
      const p = g.axis === 'x' ? [{ x: c.x + 0.4, y: 1.4, z: c.z - 3 }, { x: c.x + 0.4, y: 1.4, z: c.z + 3 }] : [{ x: c.x - 3, y: 1.4, z: c.z + 0.4 }, { x: c.x + 3, y: 1.4, z: c.z + 0.4 }];
      expect(sim.smokeBlocks(p[0], p[1])).toBe(false);
      press(sim, a, g.switches[i]);
      run(sim, CONTROLS.steps * gateTiming(g).stepTime + 0.2);
      expect(sim.controls.gates[i].step).toBe(CONTROLS.steps);
      expect(sim.smokeBlocks(p[0], p[1])).toBe(true);
      expect(sim.world.lineOfSight(p[0], p[1])).toBe(true);
      expect(sim.world.hullOverlaps(c.x, 0.02, c.z, 0.32, 1.8)).toBe(false);
      // darüber hinweg und daran vorbei sieht man weiter
      expect(veilBetween(g, CONTROLS.steps, { ...p[0], y: 3.6 }, { ...p[1], y: 3.6 })).toBe(false);
      expect(veilBetween(g, CONTROLS.steps, p[0], { x: (p[0].x + c.x) / 2, y: 1.4, z: (p[0].z + c.z) / 2 })).toBe(false);
      expect(gateState(sim, i)).toBe('free');
    }
  });

  it('halb zugezogen bleibt in der Mitte ein Spalt', () => {
    const g = dust.gates![0],
      c = gateCenter(g);
    const cut = (x: number) => veilBetween(g, CONTROLS.steps / 2, { x, y: 1.4, z: c.z - 2 }, { x, y: 1.4, z: c.z + 2 });
    expect(cut(c.x)).toBe(false);
    expect(cut(g.a0 + 0.3)).toBe(true);
    expect(cut(g.a1 - 0.3)).toBe(true);
  });

  it('der Sichtbarkeitsfilter schickt niemanden hinter dem Vorhang', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 5, skipWarmup: true, visibilityFilter: true });
    const a = sim.addPlayer({ name: 'A', team: 1 }),
      b = sim.addPlayer({ name: 'B', team: 2 });
    for (let i = 0; i < 64 * 40 && !sim.mode.canMove(a); i++) sim.step();
    const g = dust.gates![0],
      c = gateCenter(g);
    // Geräusche der letzten Sekunden (Aufkommen beim Hinstellen) zählen hier nicht
    const sees = () => (sim.takeEvents(), sim.snapshotFor(a.id, sim.sharedSnapshot()).pl.some((q) => q[0] === b.id));
    const put = () => {
      a.move.pos = { x: c.x, y: 0.02, z: c.z - 6 };
      b.move.pos = { x: c.x, y: 0.02, z: c.z + 6 };
    };
    put();
    run(sim, 1);
    expect(sees()).toBe(true);
    press(sim, a, g.switches[1]);
    put();
    run(sim, 3);
    expect(sees()).toBe(false);
  });
});

describe('Lichtschalter auf Neon', () => {
  const neon = getMap('neon'),
    d = neon.darks![0];
  it('schaltet das Parkhaus dunkel und wieder hell, aber nicht im Stakkato', () => {
    const { sim, a } = start('neon');
    const inside = { x: (d.zone.min.x + d.zone.max.x) / 2, y: 1.2, z: (d.zone.min.z + d.zone.max.z) / 2 };
    expect(sim.controls.darkAt(inside)).toBeNull();
    press(sim, a, d.switches[0]);
    expect(sim.controls.darkAt(inside)?.id).toBe('garage');
    expect(sim.controls.darkAt({ x: 0, y: 1, z: 0 })).toBeNull();
    const snap = sim.snapshotFor(a.id, sim.sharedSnapshot());
    expect(darkOff(neon, new SnapReader().read(new SnapWriter().write(snap))!.ct, 0)).toBe(true);
    press(sim, a, d.switches[0]);
    expect(sim.controls.darks[0].off).toBe(true);
    run(sim, CONTROLS.darkGap);
    press(sim, a, d.switches[2]);
    expect(sim.controls.darks[0].off).toBe(false);
    expect(sim.sharedSnapshot().ct).toBeUndefined();
  });

  it('im Dunkeln erkennen Bots einen Gegner erst aus der Nähe', () => {
    const spotted = (off: boolean, dist: number) => {
      const { sim, a } = start('neon');
      const bot = sim.addBot(2, 0.6);
      for (let t = 0; t < 64 * 40 && !bot.alive; t++) sim.step();
      if (!bot.alive) sim.spawnPlayer(bot, { pos: { x: 0, y: 0, z: 0 }, yaw: 0 });
      if (off) press(sim, a, d.switches[0]);
      // freie Fahrgasse in Längsrichtung
      let line: { x: number; z: number } | null = null;
      for (let x = d.zone.min.x + 2; x < d.zone.max.x - 2 && !line; x += 0.5)
        for (let z = d.zone.min.z + 1; z + dist < d.zone.max.z - 0.5; z += 1)
          if (!sim.world.hullOverlaps(x, 0.05, z, 0.32, 1.8) && !sim.world.hullOverlaps(x, 0.05, z + dist, 0.32, 1.8) && sim.world.lineOfSight({ x, y: 1.6, z }, { x, y: 1.6, z: z + dist }) && sim.world.lineOfSight({ x, y: 0.8, z }, { x, y: 0.8, z: z + dist })) {
            line = { x, z };
            break;
          }
      expect(line).not.toBeNull();
      sim.botGoal = () => ({ pos: null, walk: false, look: { yaw: Math.PI, pitch: 0 } });
      for (let t = 0; t < 64 * 2; t++) {
        a.move.pos = { x: line!.x, y: 0.02, z: line!.z + dist };
        a.hp = 100;
        bot.move.pos = { x: line!.x, y: 0.02, z: line!.z };
        bot.move.vel = a.move.vel = { x: 0, y: 0, z: 0 };
        sim.step();
        if ((bot.brain as { target?: unknown }).target) return true;
      }
      return false;
    };
    expect(spotted(false, 22)).toBe(true);
    expect(spotted(true, 22)).toBe(false);
    expect(spotted(true, 10)).toBe(true);
  });
});

describe('Bots nutzen die Schalter', () => {
  it('Verteidiger machen das Tor zu, hinter dem ein Gegner anrückt – nicht, wenn ein Mitspieler dort ist', () => {
    const shut = (mate: boolean) => {
      const g = map.gates![0],
        c = gateCenter(g),
        sim = new Simulation({ mode: 'casual', mapId: MAP, seed: 11, botSkill: 0.5, skipWarmup: true });
      const foe = sim.addPlayer({ name: 'Mensch', team: 1 }),
        pal = sim.addPlayer({ name: 'Freund', team: 2 }),
        bot = sim.addBot(2);
      for (let i = 0; i < 64 * 40 && !sim.mode.canMove(bot); i++) sim.step();
      const mode = sim.mode as BombMode;
      // die Zeit, in der sie das von sich aus tun könnten, ist vorbei
      mode.roundStart = sim.time - 45;
      const side = Math.sign((g.axis === 'x' ? g.switches[0].pos.z : g.switches[0].pos.x) - g.c);
      const off = (k: number) => (g.axis === 'x' ? { x: c.x, y: 0.02, z: c.z + k } : { x: c.x + k, y: 0.02, z: c.z });
      bot.move.pos = off(side * 4);
      sim.botGoal = (q) => (q === bot ? { pos: null, walk: false, look: { yaw: 0, pitch: 0 } } : null);
      const brain = bot.brain as unknown as { lastKnown: unknown; lastKnownAt: number };
      for (let i = 0; i < 64 * 5; i++) {
        // gehört, aber nicht zu sehen: sonst schießt er lieber
        foe.move.pos = { x: 0, y: 0.02, z: 58 };
        pal.move.pos = mate ? off(-side * 5) : { x: 0, y: 0.02, z: -58 };
        brain.lastKnown = off(-side * 14);
        brain.lastKnownAt = sim.time;
        sim.step();
        if (sim.controls.gates[0].closing) return true;
      }
      return false;
    };
    expect(shut(false)).toBe(true);
    expect(shut(true)).toBe(false);
  });

  it('in ganzen Runden auf jeder Bombenkarte: geschaltet wird regelmäßig, aber nie im Dauerlauf', () => {
    for (const m of ALL.filter((q) => q.mode !== 'zombie' && [...switchesOf(q)].length)) {
      const sim = new Simulation({ mode: 'casual', mapId: m.id, seed: 21, botSkill: 0.55, skipWarmup: true });
      for (let i = 0; i < 10; i++) sim.addBot(i % 2 ? 1 : 2);
      let presses = 0,
        rounds = 0;
      for (let t = 0; t < 64 * 60 * 8 && rounds < 5; t++) {
        sim.step();
        for (const e of sim.takeEvents()) {
          if (e.e === 'snd' && e.s === 'switch') presses++;
          if (e.e === 'round' && e.phase === 'roundend') rounds++;
        }
        for (const g of sim.controls.gates) expect(g.uses).toBeLessThan(TACTICS.uses * 3);
      }
      expect(rounds, m.id).toBeGreaterThan(3);
      expect(presses, m.id).toBeGreaterThan(0);
      expect(presses / rounds, m.id).toBeLessThan(12);
    }
  }, 120000);
});
