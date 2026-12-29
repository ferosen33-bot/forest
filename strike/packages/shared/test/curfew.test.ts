import { beforeEach, describe, expect, it } from 'vitest';
import { BOXES, CURFEW, CURFEW_MAPS, CurfewMode, getMap, mapFor, PF, Simulation, trainDoors, trainX, type SimEvent, type SimPlayer } from '../src';
import { arm, BTN, drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

function match(n = 12, seed = 3) {
  const sim = new Simulation({ mode: 'curfew', mapId: 'neon', seed });
  const mode = sim.mode as CurfewMode;
  const ps = Array.from({ length: n }, (_, i) => sim.addPlayer({ name: `P${i}` }));
  return { sim, mode, ps };
}
type Inner = { stageEnd: number; noises: { at: { x: number }; r: number }[]; give(p: SimPlayer, n: number): void };
/** Spult den laufenden Abschnitt vor */
function skip(sim: Simulation, mode: CurfewMode) {
  (mode as unknown as Inner).stageEnd = sim.time;
  sim.step();
}
const give = (mode: CurfewMode, p: SimPlayer, n: number) => (mode as unknown as Inner).give(p, n);
function put(p: SimPlayer, x: number, y: number, z: number, yaw = 0) {
  p.move.pos = { x, y, z };
  p.move.vel = { x: 0, y: 0, z: 0 };
  p.yaw = yaw;
}
/** Stellt einen Spieler vor den Behälter, Blick darauf */
function atBox(mode: CurfewMode, p: SimPlayer, i: number) {
  const c = mode.def.boxes[i];
  put(p, c.pos.x + Math.sin(c.yaw) * 1.1, c.pos.y, c.pos.z + Math.cos(c.yaw) * 1.1, Math.atan2(Math.sin(c.yaw), Math.cos(c.yaw)));
}
/** Alle anderen weit weg und ungefährlich */
function clear(ps: SimPlayer[], ...keep: SimPlayer[]) {
  ps.filter((p) => !keep.includes(p)).forEach((p, k) => put(p, 40 + (k % 4) * 1.2, 0, 24 + Math.floor(k / 4) * 1.2));
}

describe('SPERRSTUNDE', () => {
  it('zwölf Leute, vier Dreiertrupps; jeder Trupp hat einen eigenen Einstieg', () => {
    const { mode, ps } = match();
    expect(ps.map((p) => p.squad)).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
    expect(ps.every((p) => p.team === 1 && p.alive && p.look === p.squad)).toBe(true);
    for (const p of ps) expect(Math.min(...mode.entry(p.squad!).map((s) => Math.hypot(s.pos.x - p.move.pos.x, s.pos.z - p.move.pos.z)))).toBeLessThan(2.5);
    const at = [0, 1, 2, 3].map((s) => mode.entry(s)[1].pos);
    for (let a = 0; a < 4; a++) for (let b = a + 1; b < 4; b++) expect(Math.hypot(at[a].x - at[b].x, at[a].z - at[b].z)).toBeGreaterThan(30);
    // je Match ausgelost
    expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => match(1, seed).mode.entry(0))).size).toBeGreaterThan(2);
  });

  it('die Grundkarte bleibt unverändert, Behälter sind vom Boden aus erreichbar', () => {
    expect(CURFEW_MAPS).toEqual(['neon']);
    const base = getMap('neon');
    expect(base.curfew).toBeUndefined();
    expect(mapFor('competitive', 'neon')).toBe(base);
    expect(base.brushes.some((b) => b.part === 'cf')).toBe(false);
    const { sim, mode } = match(12);
    const from = sim.nav.reachable(sim.nav.nearest(mode.entry(0)[0].pos));
    for (let s = 0; s < 4; s++) expect(from[sim.nav.nearest(mode.entry(s)[1].pos)]).toBeTruthy();
    mode.def.boxes.forEach((c, i) => {
      const front = { x: c.pos.x + Math.sin(c.yaw) * 1.1, y: c.pos.y, z: c.pos.z + Math.cos(c.yaw) * 1.1 };
      const n = sim.nav.nearest(front, 1.5);
      expect(n, `Behälter ${i}`).toBeGreaterThanOrEqual(0);
      expect(from[n], `Behälter ${i}`).toBeTruthy();
      const q = sim.nav.pos(n);
      expect(Math.hypot(q.x - c.pos.x, q.z - c.pos.z), `Behälter ${i}`).toBeLessThan(CURFEW.reach + 0.6);
    });
  });

  it('Bohren: Fortschritt bleibt, zwei bohren doppelt so schnell, Beute im Rucksack macht langsamer', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    expect(mode.stage).toBe(1);
    const i = mode.def.boxes.findIndex((b) => b.kind === 1);
    clear(ps, ps[0], ps[1]);
    atBox(mode, ps[0], i);
    drive(sim, 64, [[ps[0], () => BTN.USE]]);
    expect(mode.drilled[i]).toBeCloseTo(1, 1);
    expect(mode.canFire(ps[0])).toBe(false);
    // loslassen: der Fortschritt bleibt, die Waffe ist wieder frei
    drive(sim, 32, [[ps[0], () => 0]]);
    expect(mode.drilled[i]).toBeCloseTo(1, 1);
    expect(mode.canFire(ps[0])).toBe(true);
    atBox(mode, ps[1], i);
    ps[1].move.pos.x += 0.35;
    ps[0].move.pos.x -= 0.35;
    drive(sim, 64, [
      [ps[0], () => BTN.USE],
      [ps[1], () => BTN.USE],
    ]);
    expect(mode.drilled[i]).toBeGreaterThan(2.7);
    drive(sim, 64 * 5, [
      [ps[0], () => BTN.USE],
      [ps[1], () => BTN.USE],
    ]);
    expect(mode.opened(i)).toBe(true);
    expect(mode.loot(ps[0].id).bag + mode.loot(ps[1].id).bag).toBe(BOXES[1].loot);
    const rich = mode.loot(ps[0].id).bag ? ps[0] : ps[1];
    expect(rich.speedBonus).toBeCloseTo(1 - BOXES[1].loot * CURFEW.weight, 5);
  });

  it('Haupttresore sind verriegelt, bis der Strom ausfällt', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    const i = mode.def.boxes.findIndex((b) => b.kind === 2);
    clear(ps, ps[0]);
    atBox(mode, ps[0], i);
    drive(sim, 64, [[ps[0], () => BTN.USE]]);
    expect(mode.drilled[i]).toBe(0);
    expect(mode.roundInfo(ps[0]).cf?.use?.[0]).toBe(4);
    skip(sim, mode);
    expect(mode.stage).toBe(2);
    drive(sim, 64, [[ps[0], () => BTN.USE]]);
    expect(mode.drilled[i]).toBeGreaterThan(0.8);
  });

  it('der eigene Trupp verletzt sich nicht, andere Trupps schon', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    const [a, mate, , foe] = ps;
    a.protectUntil = mate.protectUntil = foe.protectUntil = 0;
    expect(sim.allied(a, mate)).toBe(true);
    expect(sim.allied(a, foe)).toBe(false);
    sim.applyDamage(mate, 30, a.id, a, 'ak', 'chest', false);
    sim.applyDamage(foe, 30, a.id, a, 'ak', 'chest', false);
    expect(mate.hp).toBe(100);
    expect(foe.hp).toBeLessThan(100);
  });

  it('Tod vor dem Stromausfall: Beute liegt als Beutel da, Rückkehr als Mensch; danach als Infizierter des eigenen Trupps', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    const [a, mate, , foe] = ps;
    clear(ps, a);
    put(a, 0, 0.12, 56);
    give(mode, a, 5);
    sim.killPlayer(a, foe, 'ak', false, false);
    expect(mode.loot(a.id).bag).toBe(0);
    expect(mode.bags.map((b) => b.n)).toEqual([5]);
    drive(sim, 64 * (CURFEW.respawn + 1));
    expect([a.alive, a.team, a.zclass]).toEqual([true, 1, 0]);
    // Beutel einsammeln: hinlaufen genügt
    put(a, 0, 0.12, 56);
    drive(sim, 2);
    expect(mode.loot(a.id).bag).toBe(5);
    expect(mode.bags.length).toBe(0);
    skip(sim, mode);
    sim.killPlayer(a, foe, 'ak', false, false);
    drive(sim, 64 * (CURFEW.respawnInfected + 1));
    expect([a.alive, a.team, a.zclass, a.squad]).toEqual([true, 2, 2, 0]);
    expect(a.gun.slots[3]?.id).toBe('claws');
    // Kopfgeld gibt es nur für fremde Trupps, und dem eigenen schadet er nicht
    expect(sim.allied(a, mate)).toBe(true);
    expect(sim.allied(a, foe)).toBe(false);
    sim.killPlayer(foe, a, 'claws', false, false);
    expect(mode.loot(a.id).gold).toBe(CURFEW.bounty);
  });

  it('Lärm lockt die Horde an, aber nur nach dem Stromausfall; Infizierte hören ihn, Menschen erfahren ihn nicht', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    const noises = () => (mode as unknown as Inner).noises;
    arm(ps[0]);
    ps[0].protectUntil = 0;
    drive(sim, 20, [[ps[0], (i) => (i < 10 ? BTN.ATTACK : 0)]]);
    expect(noises().length).toBe(0);
    skip(sim, mode);
    drive(sim, 20, [[ps[0], (i) => (i < 10 ? BTN.ATTACK : 0)]]);
    expect(Math.max(...noises().map((n) => n.r))).toBeGreaterThan(30);
    expect(mode.roundInfo(ps[1]).cf?.hear).toBeUndefined();
    const z = ps[5];
    sim.killPlayer(z, null, 'fall', false, false);
    drive(sim, 64 * (CURFEW.respawnInfected + 1));
    expect(z.zclass).toBe(2);
    put(z, ps[0].move.pos.x + 12, 0.12, ps[0].move.pos.z);
    ps[0].gun.nextFire = 0;
    drive(sim, 12, [[ps[0], (i) => (i < 6 ? BTN.ATTACK : 0)]]);
    expect(mode.roundInfo(z).cf?.hear?.length).toBeGreaterThan(0);
    // die Horde kommt
    drive(sim, 64 * 6);
    expect(mode.horde.alive.length).toBeGreaterThan(2);
    expect(mode.horde.alive.length).toBeLessThan(24);
  });

  it('Taschenlampe: an/aus auf Tastendruck, für andere sichtbar', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    drive(sim, 8, [[ps[0], () => BTN.LIGHT]]);
    expect(ps[0].light).toBe(true);
    expect(sim.playerSnaps().find((q) => q[0] === ps[0].id)![7] & PF.LIGHT).toBeTruthy();
    drive(sim, 4, [[ps[0], () => 0]]);
    drive(sim, 8, [[ps[0], () => BTN.LIGHT]]);
    expect(ps[0].light).toBe(false);
  });

  it('Zug: sechs Plätze, wer sitzt ist sicher und nimmt seine Beute mit; der siebte bleibt zurück', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    skip(sim, mode);
    skip(sim, mode);
    expect(mode.stage).toBe(3);
    const events: SimEvent[] = [];
    const seven = ps.slice(0, 7);
    clear(ps, ...seven);
    // vor der Einfahrt gibt es nichts einzusteigen
    drive(sim, 32);
    expect(mode.train?.[0]).toBe(0);
    for (const p of ps) p.protectUntil = 1e9;
    // bis der Zug steht
    for (let i = 0; i < 64 * CURFEW.arrive; i++) sim.step(), events.push(...sim.takeEvents());
    expect(mode.train?.[0]).toBe(1);
    // jetzt ist er fest: Ein Strahl quer über das Gleis trifft ihn
    const { train } = mode.def;
    expect(sim.world.raycast({ x: train.stop, y: 1.2, z: train.z + 4 }, { x: 0, y: 0, z: -1 }, 8)!.t).toBeCloseTo(4 - train.half, 1);
    mode.horde.list.length = 0;
    const doors = trainDoors(mode.def);
    expect(doors.length).toBe(3);
    give(mode, ps[0], 7);
    seven.forEach((p, k) => put(p, doors[k % 3].x + (Math.floor(k / 3) - 1) * 0.75, 0.12, doors[k % 3].z, Math.PI));
    drive(sim, Math.ceil(64 * CURFEW.board) + 6, seven.map((p) => [p, () => BTN.USE]));
    expect(mode.seats.length).toBe(CURFEW.seats);
    const out = seven.find((p) => !p.safe)!;
    expect(out).toBeDefined();
    const rider = sim.players.get(mode.seats[0])!;
    sim.applyDamage(rider, 500, out.id, out, 'ak', 'head', false);
    expect(rider.alive && rider.hp === 100).toBe(true);
    expect(sim.snapshotFor(rider.id, sim.sharedSnapshot()).me?.ride).toBe(1);
    // voll: Der Zug fährt ab, die Beute ist gerettet
    drive(sim, 64 * 3);
    expect(mode.stage).toBe(4);
    const x0 = rider.move.pos.x;
    drive(sim, 64 * 4);
    expect(rider.move.pos.x).toBeLessThan(x0 - 5);
    if (mode.seats.includes(ps[0].id)) expect(mode.loot(ps[0].id).saved).toBe(7);
    drive(sim, 64 * 5);
    expect(mode.phase).toBe('roundend');
    expect(mode.result!.squads.reduce((n, s) => n + s[2], 0)).toBe(6);
    let over = -1;
    sim.onMatchEnd = (w) => (over = w);
    drive(sim, 64 * (CURFEW.end + 1));
    expect(over).toBe(0);
    expect(mode.finished).toBe(true);
  });

  it('der Zug fährt stetig ein und wieder aus, steht dazwischen still', () => {
    const { mode } = match(1);
    const { def } = mode;
    let last = -1e9;
    for (let t = 0; t <= CURFEW.arrive * 64; t++) {
      const x = trainX(def, [0, 0], t)!;
      expect(x).toBeGreaterThanOrEqual(last - 1e-9);
      if (last > -1e8) expect(x - last).toBeLessThan(0.4);
      last = x;
    }
    expect(last).toBeCloseTo(def.train.stop, 2);
    expect(trainX(def, [1, 0], 999)).toBeCloseTo(def.train.stop, 5);
    expect(trainX(def, [2, 0], CURFEW.leave * 64)!).toBeLessThan(def.train.portal);
  });

  it('niemand übrig: Das Match endet, statt leer weiterzulaufen', () => {
    const { sim, mode, ps } = match(3);
    skip(sim, mode);
    skip(sim, mode);
    for (const p of ps) sim.killPlayer(p, null, 'fall', false, false);
    drive(sim, 4);
    expect(mode.phase).toBe('roundend');
    expect(mode.result!.win).toBe(-1);
  });
});

describe('SPERRSTUNDE mit Bots', () => {
  it('ein ganzes Match: Beute, Infizierte, Zug, Ergebnis', () => {
    const sim = new Simulation({ mode: 'curfew', mapId: 'neon', seed: 5, botSkill: 0.5 });
    const mode = sim.mode as CurfewMode;
    for (let i = 0; i < 12; i++) sim.addBot(1);
    let infected = 0,
      horde = 0,
      stuck = 0;
    const stages = new Set<number>();
    while (!mode.finished && sim.time < 480) {
      sim.step();
      stages.add(mode.stage);
      for (const e of sim.takeEvents()) if (e.e === 'infect') infected++;
      horde = Math.max(horde, mode.horde.alive.length);
      for (const p of sim.players.values()) if (p.alive && p.move.pos.y < -5) stuck++;
    }
    expect(mode.finished).toBe(true);
    expect([...stages]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(mode.drilled.filter((_, i) => mode.opened(i)).length).toBeGreaterThan(10);
    expect(infected).toBeGreaterThan(2);
    expect(horde).toBeGreaterThan(4);
    expect(stuck).toBe(0);
    expect(mode.seats.length).toBeGreaterThan(0);
    expect(mode.result!.win).toBeGreaterThanOrEqual(0);
  }, 60_000);
});
