import { beforeEach, describe, expect, it } from 'vitest';
import {
  BOXES,
  CURFEW,
  CURFEW_MAPS,
  CurfewMode,
  drawLoot,
  drillCheck,
  drillHit,
  getMap,
  LOOT_TIERS,
  mapFor,
  NIGHT_EYE,
  NIGHTS,
  PF,
  sanitizeCmd,
  Simulation,
  TOOLS,
  trainDoors,
  trainX,
  TREASURE,
  worth,
  type ActId,
  type SimEvent,
  type SimPlayer,
} from '../src';
import { arm, BTN, drive, resetSeqs } from './simhelpers';

beforeEach(() => resetSeqs());

/** Klare Nacht ohne lose Fundstücke und Ereignisse, damit nichts dazwischenkommt; `bare: false` lässt alles an */
function match(n = 12, seed = 3, { night = 0, bare = true } = {}) {
  const sim = new Simulation({ mode: 'curfew', mapId: 'neon', seed, night });
  const mode = sim.mode as CurfewMode;
  if (bare) {
    mode.bags = [];
    mode.plan = [];
  }
  const ps = Array.from({ length: n }, (_, i) => sim.addPlayer({ name: `P${i}` }));
  return { sim, mode, ps };
}
type Inner = { stageEnd: number; noises: { at: { x: number }; r: number }[]; take(p: SimPlayer, items: number[]): number[]; begin(k: ActId): void; purse(id: number): { left: number; tool: number } };
/** Spult den laufenden Abschnitt vor */
function skip(sim: Simulation, mode: CurfewMode) {
  (mode as unknown as Inner).stageEnd = sim.time;
  sim.step();
}
const give = (mode: CurfewMode, p: SimPlayer, ...items: number[]) => (mode as unknown as Inner).take(p, items);
const item = (id: string) => TREASURE.findIndex((t) => t.id === id);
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
    drive(sim, 64 * 6, [
      [ps[0], () => BTN.USE],
      [ps[1], () => BTN.USE],
    ]);
    expect(mode.opened(i)).toBe(true);
    expect(mode.loot(ps[0].id).items.length + mode.loot(ps[1].id).items.length).toBe(BOXES[1].loot);
    const rich = mode.loot(ps[0].id).items.length ? ps[0] : ps[1];
    expect(mode.loot(rich.id).items).toEqual(mode.goods[i]);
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
    const loot = [item('vase'), item('camera'), item('duck')];
    give(mode, a, ...loot);
    sim.killPlayer(a, foe, 'ak', false, false);
    expect(mode.loot(a.id).items).toEqual([]);
    expect(mode.bags.map((b) => b.items)).toEqual([loot]);
    drive(sim, 64 * (CURFEW.respawn + 1));
    expect([a.alive, a.team, a.zclass]).toEqual([true, 1, 0]);
    // Beutel einsammeln: hinlaufen genügt
    put(a, 0, 0.12, 56);
    drive(sim, 2);
    expect(mode.loot(a.id).items).toEqual(loot);
    expect(mode.bags.length).toBe(0);
    skip(sim, mode);
    sim.killPlayer(a, foe, 'ak', false, false);
    drive(sim, 64 * (CURFEW.respawnInfected + 1));
    expect([a.alive, a.team, a.zclass, a.squad]).toEqual([true, 2, 2, 0]);
    expect(a.gun.slots[3]?.id).toBe('claws');
    // Kopfgeld gibt es nur für fremde Trupps, und dem eigenen schadet er nicht
    expect(sim.allied(a, mate)).toBe(true);
    expect(sim.allied(a, foe)).toBe(false);
    give(mode, foe, item('bust'));
    sim.killPlayer(foe, a, 'claws', false, false);
    expect(mode.loot(a.id).gold).toBe(CURFEW.bounty + CURFEW.share * TREASURE[item('bust')].value);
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
    give(mode, ps[0], item('katana'), item('watch'));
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
    if (mode.seats.includes(ps[0].id)) expect(worth(mode.loot(ps[0].id).saved)).toBe(TREASURE[item('katana')].value + TREASURE[item('watch')].value);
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

  it('niemand kommt immer zuerst dran: die Reihenfolge wandert mit jedem Schritt', () => {
    const { sim, ps } = match(12, 3, { night: 0 });
    const inner = sim as unknown as { turn(): Iterable<SimPlayer> };
    const first = new Map<number, number>();
    for (let i = 0; i < 120; i++) {
      const order = [...inner.turn()];
      expect(new Set(order).size).toBe(12);
      first.set(order[0].id, (first.get(order[0].id) ?? 0) + 1);
      sim.step();
    }
    expect(ps.map((p) => first.get(p.id))).toEqual(ps.map(() => 10));
  });

  it('nur noch vier Menschen im Dunkeln: Der letzte Zug kommt sofort, das Finale fällt nicht aus', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    skip(sim, mode);
    expect(mode.stage).toBe(2);
    for (const p of ps) p.protectUntil = Infinity;
    for (const p of ps.slice(5)) sim.killPlayer(p, null, 'fall', false, false);
    for (let i = 0; i < 64 * 4; i++) sim.step();
    expect(mode.stage).toBe(2); // zu fünft geht es weiter wie geplant
    sim.killPlayer(ps[4], null, 'fall', false, false);
    for (let i = 0; i < 64 * 4; i++) sim.step();
    expect(mode.stage).toBe(3);
    expect(sim.takeEvents().some((e) => e.e === 'msg' && e.text.includes('Nur noch vier Menschen'))).toBe(true);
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

describe('SPERRSTUNDE: Beute und Bohren', () => {
  it('Fundstücke: eindeutige Kennungen, Wert steigt mit der Seltenheit, das Nachtauge gibt es genau einmal', () => {
    expect(new Set(TREASURE.map((t) => t.id)).size).toBe(TREASURE.length);
    const [a, b, c, d] = LOOT_TIERS.map((l) => l.map((i) => TREASURE[i].value));
    expect(Math.max(...a)).toBeLessThan(Math.min(...b));
    expect(Math.max(...b)).toBeLessThan(Math.min(...c));
    expect(Math.max(...c)).toBeLessThan(Math.min(...d));
    expect(TREASURE[NIGHT_EYE].value).toBeGreaterThan(Math.max(...d));
    for (const seed of [1, 2, 3, 4]) {
      const { mode } = match(1, seed, { bare: false });
      const home = mode.goods.flatMap((g, i) => (g.includes(NIGHT_EYE) ? [mode.def.boxes[i].kind] : []));
      expect(home).toEqual([2]);
      expect(mode.bags.length).toBe(CURFEW.finds);
      expect(mode.bags.some((q) => q.items.includes(NIGHT_EYE))).toBe(false);
    }
  });

  it('die Verteilung stimmt mit den Chancen in der Tabelle überein', () => {
    const n = [0, 0, 0, 0];
    for (let i = 0; i < 1000; i++) n[TREASURE[drawLoot(BOXES[1].odds, i / 1000, 0.5)].tier]++;
    expect(n).toEqual(BOXES[1].odds.map((q) => q * 10));
  });

  it('ein voller Rucksack behält das Wertvollste, den Rest lässt er liegen', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    const [a] = ps;
    clear(ps, a);
    put(a, 0, 0.12, 56);
    const full = [...'xxxxxx'].slice(0, CURFEW.bag).map((_, k) => item('camera') - (k % 2));
    expect(give(mode, a, ...full)).toEqual([]);
    expect(give(mode, a, item('ship'), item('duck'))).toEqual([Math.min(...full), item('duck')]);
    expect(mode.loot(a.id).items.length).toBe(CURFEW.bag);
    expect(mode.loot(a.id).items[0]).toBe(item('ship'));
    // Schlechteres vom Boden rührt er nicht an
    mode.bags = [{ id: 1, at: { ...a.move.pos }, items: [item('tea')] }];
    drive(sim, 2);
    expect(mode.bags.length).toBe(1);
    mode.bags = [{ id: 2, at: { ...a.move.pos }, items: [item('vase')] }];
    drive(sim, 2);
    expect(mode.loot(a.id).items.slice(0, 2)).toEqual([item('ship'), item('vase')]);
    expect(mode.bags.map((q) => q.items.length)).toEqual([1]);
  });

  /** Bohrt am Behälter davor und klickt genau in der Mitte des Fensters (`off` = daneben) */
  function drillTimed(sim: Simulation, mode: CurfewMode, p: SimPlayer, ticks: number, off = 0) {
    drive(sim, ticks, [
      [
        p,
        () => {
          const c = mode.roundInfo(p).cf?.chk;
          const phase = c ? (sim.tick + 1 - c[0]) / 64 / CURFEW.drill.sweep : -1;
          return BTN.USE | (c && Math.abs(phase - c[1] - off) < 0.5 / 64 / CURFEW.drill.sweep + 1e-6 ? BTN.ATTACK : 0);
        },
      ],
    ]);
  }

  it('Bohren mit Timing: perfekte Klicks sparen Zeit und öffnen das Geheimfach, daneben klemmt der Bohrer', () => {
    const kind = 1;
    const run = (off: number | null) => {
      resetSeqs();
      const { sim, mode, ps } = match();
      skip(sim, mode);
      const i = mode.def.boxes.findIndex((b) => b.kind === kind);
      clear(ps, ps[0]);
      atBox(mode, ps[0], i);
      const t0 = sim.time;
      while (!mode.opened(i) && sim.time < t0 + 30) off === null ? drive(sim, 1, [[ps[0], () => BTN.USE]]) : drillTimed(sim, mode, ps[0], 1, off);
      return { time: sim.time - t0, got: mode.loot(ps[0].id).items.length, stats: mode.stats(ps[0].id) };
    };
    const plain = run(null),
      perfect = run(0),
      bad = run(0.2);
    expect(plain.time).toBeCloseTo(BOXES[kind].time, 0);
    expect(perfect.time).toBeLessThan(plain.time * 0.75);
    expect(perfect.stats.perfect).toBeGreaterThanOrEqual(BOXES[kind].secret);
    expect(perfect.stats.secrets).toBe(1);
    expect([plain.got, perfect.got]).toEqual([BOXES[kind].loot, BOXES[kind].loot + 1]);
    expect(bad.time).toBeGreaterThan(plain.time + 1);
    expect(bad.stats.miss).toBeGreaterThan(2);
    expect(bad.stats.perfect).toBe(0);
  });

  it('das Fenster liegt je Umlauf fest und immer ganz auf dem Ring', () => {
    for (let n = 0; n < 200; n++) {
      const c = drillCheck(9, 4, n);
      expect(c).toEqual(drillCheck(9, 4, n));
      expect(c.at - CURFEW.drill.win / 2).toBeGreaterThan(0.25);
      expect(c.at + CURFEW.drill.win / 2).toBeLessThan(1);
    }
    expect([drillHit(0.5, 0.5), drillHit(0.5, 0.57), drillHit(0.5, 0.7)]).toEqual([2, 1, -1]);
  });

  it('Rohrpost: das wertvollste Stück ist sicher, einmal je Match, das Nachtauge passt nicht hinein', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    const [a, , , foe] = ps;
    clear(ps, a);
    mode.def.tubes.forEach((t, i) => {
      const n = sim.nav.nearest({ x: t.pos.x + Math.sin(t.yaw) * 0.8, y: t.pos.y, z: t.pos.z + Math.cos(t.yaw) * 0.8 }, 1.5);
      expect(n, `Rohrpost ${i}`).toBeGreaterThanOrEqual(0);
      expect(sim.nav.reachable(sim.nav.nearest(mode.entry(0)[0].pos))[n], `Rohrpost ${i}`).toBeTruthy();
    });
    const t = mode.def.tubes[0];
    put(a, t.pos.x + Math.sin(t.yaw) * 0.8, t.pos.y, t.pos.z + Math.cos(t.yaw) * 0.8, Math.atan2(Math.sin(t.yaw), Math.cos(t.yaw)));
    give(mode, a, NIGHT_EYE, item('chest'), item('duck'));
    drive(sim, Math.ceil(64 * CURFEW.tube.time) + 2, [[a, () => BTN.USE]]);
    expect(mode.loot(a.id).saved).toEqual([item('chest')]);
    expect(mode.loot(a.id).items).toEqual([NIGHT_EYE, item('duck')]);
    drive(sim, 64 * 4, [[a, () => BTN.USE]]);
    expect(mode.loot(a.id).saved.length).toBe(1);
    // auch wer danach stirbt, behält das Verschickte
    sim.killPlayer(a, foe, 'ak', false, false);
    expect(mode.loot(a.id).saved).toEqual([item('chest')]);
  });
});

describe('SPERRSTUNDE: Ereignisse der Nacht', () => {
  it('jede Nacht hat drei Ereignisse bei Licht und drei im Dunkeln, die Reihenfolge wechselt', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const { mode } = match(1, seed, { bare: false });
      const of = (stage: number) => mode.plan.filter((a) => a.stage === stage).map((a) => a.k);
      expect([...of(1)].sort()).toEqual(['alarm', 'drop', 'tip']);
      expect([...of(2)].sort()).toEqual(['drop', 'guard', 'power']);
      orders.add([...of(1), ...of(2)].join());
      for (const a of mode.plan) expect(a.at).toBeLessThan((a.stage === 1 ? CURFEW.heist : CURFEW.dark) - 20);
    }
    expect(orders.size).toBeGreaterThan(3);
  });

  it('Abwurf: fällt, landet als festes Hindernis, wird aufgebrochen; niemand steckt darin', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    (mode as unknown as Inner).begin('drop');
    const pod = mode.pods[0],
      at = mode.def.drops[pod.k];
    clear(ps, ps[0]);
    put(ps[0], at.x, at.y, at.z);
    drive(sim, 64 * CURFEW.drop.fall + 2);
    expect(pod.s).toBe(1);
    expect(Math.max(Math.abs(ps[0].move.pos.x - at.x), Math.abs(ps[0].move.pos.z - at.z))).toBeGreaterThan(0.8);
    expect(sim.world.raycast({ x: at.x, y: at.y + 0.5, z: at.z + 4 }, { x: 0, y: 0, z: -1 }, 8)!.t).toBeCloseTo(3.475, 1);
    put(ps[0], at.x, at.y, at.z + 1.1, 0);
    expect(mode.roundInfo(ps[0]).cf?.use?.[0]).toBe(5);
    drive(sim, Math.ceil(64 * CURFEW.drop.open) + 2, [[ps[0], () => BTN.USE]]);
    expect(pod.s).toBe(2);
    expect(mode.loot(ps[0].id).items).toEqual(pod.items);
    expect(pod.items.every((i) => TREASURE[i].tier >= 2)).toBe(true);
    // jeder Landeplatz ist zu Fuß erreichbar und liegt nicht auf dem Gleis
    const from = sim.nav.reachable(sim.nav.nearest(mode.entry(0)[0].pos));
    mode.def.drops.forEach((d, i) => expect(from[sim.nav.nearest({ x: d.x, y: d.y, z: d.z + 2 }, 2)], `Abwurf ${i}`).toBeTruthy());
  });

  it('Alarm-Tresor: ein Haupttresor lässt sich vor dem Stromausfall öffnen, danach ist er wieder zu', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    (mode as unknown as Inner).begin('alarm');
    const { i } = mode.alarm!;
    expect(mode.def.boxes[i].kind).toBe(2);
    clear(ps, ps[0]);
    atBox(mode, ps[0], i);
    drive(sim, 64, [[ps[0], () => BTN.USE]]);
    expect(mode.drilled[i]).toBeGreaterThan(0.8);
    drive(sim, 64 * CURFEW.alarm);
    expect(mode.alarm).toBeNull();
    expect(mode.roundInfo(ps[0]).cf?.use?.[0]).toBe(4);
  });

  it('Tipp: jeder Trupp erfährt nur von seinem eigenen Behälter, darin liegt etwas Legendäres', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    (mode as unknown as Inner).begin('tip');
    const tips = [0, 3, 6, 9].map((k) => mode.roundInfo(ps[k]).cf!.tip!);
    expect(new Set(tips).size).toBe(4);
    for (const i of tips) expect(mode.goods[i].some((g) => TREASURE[g].tier === 3)).toBe(true);
    // die Meldung selbst verrät niemandem den Ort
    for (const e of sim.takeEvents()) if (e.e === 'act') expect([e.x, e.y, e.z]).toEqual([0, 0, 0]);
  });

  it('Notstrom: vierzehn Sekunden Licht, der Bohrer läuft doppelt so schnell', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    skip(sim, mode);
    for (const p of ps) p.protectUntil = 1e9;
    const i = mode.def.boxes.findIndex((b) => b.kind === 1);
    clear(ps, ps[0]);
    atBox(mode, ps[0], i);
    expect(mode.dark(ps[0].move.pos)).toBe(true);
    (mode as unknown as Inner).begin('power');
    drive(sim, 64, [[ps[0], () => BTN.USE]]);
    expect(mode.dark(ps[0].move.pos)).toBe(false);
    expect(mode.drilled[i]).toBeCloseTo(CURFEW.power.drill, 1);
    drive(sim, 64 * CURFEW.power.time);
    expect(mode.dark(ps[0].move.pos)).toBe(true);
  });

  it('Nachtwächter: viel Leben, lässt drei Fundstücke fallen', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    skip(sim, mode);
    for (const p of ps) p.protectUntil = 1e9;
    (mode as unknown as Inner).begin('guard');
    const n = mode.horde.list.find((o) => o.id === mode.boss)!;
    expect(n.hp).toBeGreaterThan(1000);
    mode.bags = [];
    mode.horde.hurt(n, 1e5, ps[0], false, 'ak');
    expect(mode.boss).toBe(0);
    expect(mode.bags.map((b) => b.items.length)).toEqual([3]);
    expect(mode.stats(ps[0].id).guard).toBe(1);
  });

  it('Nachtauge: Alle erfahren, wo der Träger ist, nur er selbst sieht keine Markierung', () => {
    const { sim, mode, ps } = match();
    skip(sim, mode);
    skip(sim, mode);
    give(mode, ps[0], NIGHT_EYE);
    drive(sim, 4);
    expect(mode.roundInfo(ps[0]).cf?.eye).toBeUndefined();
    expect(mode.roundInfo(ps[4]).cf?.eye?.[3]).toBe(ps[0].id);
    sim.killPlayer(ps[0], ps[4], 'ak', false, false);
    expect(mode.roundInfo(ps[4]).cf?.eye?.[3]).toBe(0);
  });

  it('Lagen der Nacht: kurzer Zug hat vier Plätze, Blutmond verdoppelt das Kopfgeld, im Nebel sieht man kürzer', () => {
    const of = (id: string) => match(12, 3, { night: NIGHTS.findIndex((n) => n.id === id) });
    expect(of('short').mode.maxSeats).toBe(4);
    expect(of('clear').mode.maxSeats).toBe(CURFEW.seats);
    const moon = of('moon');
    skip(moon.sim, moon.mode);
    skip(moon.sim, moon.mode);
    const [a, , , b] = moon.ps;
    sim2(moon.sim, a);
    moon.sim.killPlayer(b, a, 'claws', false, false);
    expect(moon.mode.loot(a.id).gold).toBe(CURFEW.bounty * 2);
    const seen = new Set(Array.from({ length: 24 }, (_, i) => (new Simulation({ mode: 'curfew', mapId: 'neon', seed: i + 1 }).mode as CurfewMode).night));
    expect(seen.size).toBe(NIGHTS.length);
  });
});

/** Lässt einen Spieler sterben und als Infizierten zurückkommen */
function sim2(sim: Simulation, p: SimPlayer) {
  p.protectUntil = 0;
  sim.killPlayer(p, null, 'fall', false, false);
  drive(sim, 64 * (CURFEW.respawnInfected + 1));
  expect(p.zclass).toBe(2);
}

describe('SPERRSTUNDE: Werkzeuge und Infizierte', () => {
  const dark = () => {
    const m = match();
    skip(m.sim, m.mode);
    skip(m.sim, m.mode);
    for (const p of m.ps) p.protectUntil = 1e9;
    return m;
  };
  const press = (sim: Simulation, p: SimPlayer) => drive(sim, 4, [[p, (i) => (i < 2 ? BTN.GADGET : 0)]]);

  it('die neue Taste kommt durch die Prüfung des Servers, alles darüber nicht', () => {
    const cmd = sanitizeCmd({ seq: 1, buttons: BTN.GADGET | (1 << 15), yaw: 0, pitch: 0, viewTick: 0 });
    expect(cmd?.buttons).toBe(BTN.GADGET);
  });

  it('vor dem Einstieg wechselt die Taste das Werkzeug, aber nur unter den freigespielten', () => {
    const { sim, mode, ps } = match();
    mode.setTools(ps[0], [0, 1], 1);
    expect(mode.roundInfo(ps[0]).cf?.tool?.slice(0, 2)).toEqual([1, TOOLS[1].n]);
    press(sim, ps[0]);
    expect(mode.roundInfo(ps[0]).cf?.tool?.[0]).toBe(0);
    press(sim, ps[0]);
    expect(mode.roundInfo(ps[0]).cf?.tool?.[0]).toBe(1);
    mode.setTools(ps[0], [0, 1], 3);
    expect(mode.loot(ps[0].id).tool).toBe(0);
  });

  it('Adrenalin: schnell trotz voller Taschen, heilt; zweimal je Match mit Pause', () => {
    const { sim, mode, ps } = dark();
    mode.setTools(ps[0], [1], 1);
    give(mode, ps[0], 0, 1, 2, 3, 4, 5);
    ps[0].hp = 50;
    expect(ps[0].speedBonus).toBeLessThan(0.9);
    press(sim, ps[0]);
    expect(ps[0].speedBonus).toBeGreaterThan(1.2);
    expect(ps[0].hp).toBe(80);
    press(sim, ps[0]);
    expect(mode.loot(ps[0].id).left).toBe(1);
    drive(sim, 64 * 5);
    expect(ps[0].speedBonus).toBeLessThan(0.9);
    drive(sim, 64 * 2);
    press(sim, ps[0]);
    drive(sim, 64 * 7);
    press(sim, ps[0]);
    expect(mode.loot(ps[0].id).left).toBe(0);
    expect(mode.stats(ps[0].id).tools).toBe(2);
  });

  it('Spieluhr: Der Lärm kommt vom Landeplatz, nicht vom Werfer', () => {
    const { sim, mode, ps } = dark();
    mode.setTools(ps[0], [0], 0);
    clear(ps, ps[0]);
    put(ps[0], 0, 0.12, 50, 0);
    press(sim, ps[0]);
    drive(sim, 64 * 4);
    const noises = (mode as unknown as Inner).noises.filter((n) => n.r > 40);
    expect(noises.length).toBeGreaterThan(0);
    expect((sim.sharedSnapshot().cf?.l ?? []).map((l) => l[4])).toEqual([1]);
    drive(sim, 64 * 11);
    expect(sim.sharedSnapshot().cf?.l).toBeUndefined();
  });

  it('Thermit öffnet den Behälter vor einem in zwei Sekunden, ohne Behälter bleibt es in der Tasche', () => {
    const { sim, mode, ps } = dark();
    mode.setTools(ps[0], [3], 3);
    clear(ps, ps[0]);
    put(ps[0], 0, 0.12, 56);
    press(sim, ps[0]);
    expect(mode.loot(ps[0].id).left).toBe(1);
    const i = mode.def.boxes.findIndex((b) => b.kind === 2);
    atBox(mode, ps[0], i);
    press(sim, ps[0]);
    drive(sim, 64 * 2);
    expect(mode.opened(i)).toBe(true);
    expect(mode.loot(ps[0].id).items.length).toBe(mode.goods[i].length);
  });

  it('Sonar zeigt Gegner und Behälter für kurze Zeit, sonst steht nichts davon in den Daten', () => {
    const { sim, mode, ps } = dark();
    mode.setTools(ps[0], [2], 2);
    clear(ps, ps[0], ps[3]);
    atBox(mode, ps[0], 0);
    put(ps[3], ps[0].move.pos.x + 6, ps[0].move.pos.y, ps[0].move.pos.z);
    expect(mode.roundInfo(ps[0]).cf?.scan).toBeUndefined();
    press(sim, ps[0]);
    const kinds = mode.roundInfo(ps[0]).cf!.scan!.map((s) => s[3]);
    expect(kinds).toContain(1);
    expect(kinds.some((k) => k >= 10)).toBe(true);
    drive(sim, 64 * 5);
    expect(mode.roundInfo(ps[0]).cf?.scan).toBeUndefined();
  });

  it('Infizierte: jeder Fang macht stärker, der zweite bringt einen einmal je Match zurück', () => {
    const { sim, mode, ps } = dark();
    const [a, , , b, c, d, e] = ps;
    sim2(sim, a);
    const hp = a.maxHp;
    sim.killPlayer(b, a, 'claws', false, false);
    expect(a.maxHp).toBe(hp + CURFEW.grow.hp);
    expect(a.speedBonus).toBeCloseTo(1 + CURFEW.grow.speed, 5);
    expect(mode.roundInfo(a).cf).toMatchObject({ lvl: 1, need: 1 });
    sim.killPlayer(c, a, 'claws', false, false);
    drive(sim, 64 * 2);
    expect([a.team, a.zclass, a.alive]).toEqual([1, 0, true]);
    expect(mode.stats(a.id)).toMatchObject({ catches: 2, reborn: 1 });
    // beim nächsten Mal bleibt er infiziert
    sim2(sim, a);
    for (const v of [d, e]) sim.killPlayer(v, a, 'claws', false, false);
    drive(sim, 64 * 2);
    expect(a.zclass).toBe(2);
    expect(mode.roundInfo(a).cf?.need).toBeUndefined();
  });

  it('Schrei: Menschen in der Nähe sind kurz markiert, dann ist Pause', () => {
    const { sim, mode, ps } = dark();
    const [a, , , b] = ps;
    sim2(sim, a);
    clear(ps, a, b);
    put(a, 0, 0.12, 50);
    put(b, 8, 0.12, 50);
    press(sim, a);
    expect(mode.roundInfo(a).cf?.scan?.length).toBe(1);
    expect(mode.roundInfo(a).cf?.cry).toBeGreaterThan(10);
    expect(mode.roundInfo(b).cf?.scan).toBeUndefined();
    drive(sim, 64 * 4);
    expect(mode.roundInfo(a).cf?.scan).toBeUndefined();
  });
});

describe('SPERRSTUNDE mit Bots', () => {
  it('ein ganzes Match: Beute, Infizierte, Zug, Ergebnis', () => {
    // Ein Match, in dem jemand den Zug erreicht: In etwa jedem zehnten schafft es niemand, dann fällt die Abfahrt aus
    const sim = new Simulation({ mode: 'curfew', mapId: 'neon', seed: 204, botSkill: 0.5 });
    const mode = sim.mode as CurfewMode;
    for (let i = 0; i < 12; i++) sim.addBot(1);
    let infected = 0,
      horde = 0,
      stuck = 0,
      falls = 0;
    const loot = new Set<number>(),
      acts = new Set<string>();
    const stages = new Set<number>();
    while (!mode.finished && sim.time < 480) {
      sim.step();
      stages.add(mode.stage);
      for (const e of sim.takeEvents()) {
        if (e.e === 'infect') infected++;
        else if (e.e === 'loot') loot.add(e.k);
        else if (e.e === 'act') acts.add(e.k);
        else if (e.e === 'kill' && e.w === 'fall') falls++;
      }
      horde = Math.max(horde, mode.horde.alive.length);
      for (const p of sim.players.values()) if (p.alive && p.move.pos.y < -5) stuck++;
    }
    expect(mode.finished).toBe(true);
    expect([...stages]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(mode.drilled.filter((_, i) => mode.opened(i)).length).toBeGreaterThan(10);
    expect(infected).toBeGreaterThan(2);
    expect(horde).toBeGreaterThan(4);
    expect([stuck, falls]).toEqual([0, 0]);
    // Kisten, Tresore, loses und jedes Ereignis
    for (const k of [0, 1, 7]) expect(loot.has(k), `Fundort ${k}`).toBe(true);
    expect([...acts].sort()).toEqual(['alarm', 'drop', 'guard', 'power', 'tip']);
    const sum = (k: 'perfect' | 'finds' | 'tools' | 'sent') => [...sim.players.values()].reduce((n, p) => n + mode.stats(p.id)[k], 0);
    expect(sum('perfect')).toBeGreaterThan(2);
    expect(sum('finds')).toBeGreaterThan(10);
    expect(sum('tools')).toBeGreaterThan(2);
    expect(sum('sent')).toBeGreaterThan(0);
    expect(mode.seats.length).toBeGreaterThan(0);
    expect(mode.result!.win).toBeGreaterThanOrEqual(0);
  }, 60_000);
});
