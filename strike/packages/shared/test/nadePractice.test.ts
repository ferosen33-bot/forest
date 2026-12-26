import { describe, expect, it } from 'vitest';
import { BTN, cleanPlan, MAPS, NadePractice, planSpot, scoreThrow, Simulation, throwPath, TICK_DT, type GrenadeKind, type NadePlan, type NadeThrow, type SimEvent, type SimPlayer, type Team } from '../src';
import { cmd, resetSeqs } from './simhelpers';

const BOMB = MAPS.filter((m) => m.mode === 'bomb').map((m) => m.id);

function setup(mapId: string, team: Team = 1) {
  resetSeqs();
  const sim = new Simulation({ mode: 'practice', nades: true, mapId, seed: 5, skipWarmup: true });
  const p = sim.addPlayer({ name: 'A', team });
  const mode = sim.mode as NadePractice;
  for (let i = 0; i < 40; i++) sim.step();
  return { sim, p, mode };
}
/** Ticks bis zum Klick: so lange ist nach dem vorigen Wurf noch die Hand leer */
const WAIT = 24;
/** Zündpunkt, beim Abwurf vorausgerechnet wie im Browser: danach können Scheiben auf der Bahn schon zerbrochen sein */
const LAND = new WeakMap<Simulation, NadePlan['land']>();
/** Linksklick (oder Rechtsklick) drücken und loslassen, dann bis `sec` nach dem Wurf warten; Ereignisse sammeln */
function toss(sim: Simulation, p: SimPlayer, lob: boolean, sec = 2.2) {
  const ev: SimEvent[] = [];
  const btn = lob ? BTN.ATTACK2 : BTN.ATTACK;
  for (let i = 0; i < WAIT + 16 + sec / TICK_DT; i++) {
    sim.queueCmd(p.id, cmd(sim, p, i > WAIT && i < WAIT + 10 ? btn : 0));
    sim.step();
    const got = sim.takeEvents();
    for (const e of got) if (e.e === 'thrown') LAND.set(sim, throwPath(sim.world, e.t).end);
    ev.push(...got);
  }
  return ev;
}

describe('Granatenübung', () => {
  it.each(BOMB)('%s: Wurfstellen an beiden Plätzen; von jeder kommt die Granate dort an, wo die Übung es ankündigt', (map) => {
    const { sim, p, mode } = setup(map);
    while (!mode.search(50));
    const spots = mode.spots!;
    expect(new Set(spots.map((o) => o.site)).size).toBe(sim.map.bombsites.length);
    expect(new Set(spots.map((o) => o.id)).size).toBe(spots.length);
    expect(spots.some((o) => o.kind === 'smoke') && spots.some((o) => o.kind === 'flash')).toBe(true);
    for (const o of spots) {
      expect(o.fromName && o.toName, o.id).toBeTruthy();
      expect(mode.goTo(p, o), o.id).toBe(true);
      const nade = toss(sim, p, o.lob, 1.8).find((e) => e.e === 'nade') as Extract<SimEvent, { e: 'nade' }>;
      expect(nade?.k, o.id).toBe(o.kind);
      const t = mode.last.get(p.id)!,
        end = LAND.get(sim)!;
      // nachgerechneter Zündpunkt = echter Zündpunkt, und beide am Ziel der Wurfstelle
      expect(Math.hypot(nade.x - end.x, nade.y - end.y, nade.z - end.z), o.id).toBeLessThan(0.02);
      const hit = scoreThrow(spots, t, end)!;
      expect(hit.spot.id).toBe(o.id);
      expect(hit.miss, o.id).toBeLessThan(0.75);
      expect(t.stance).toBe(0);
      mode.clear();
    }
  }, 30000);

  it('jede Granate kommt nach, die Vorschau stimmt, nichts verletzt', () => {
    const { sim, p, mode } = setup('dustfront');
    expect(p.gun.active).toBe(4);
    expect(p.gun.grenades).toEqual(['smoke', 'flash', 'frag', 'fire']);
    for (const kind of ['smoke', 'flash', 'frag', 'fire'] as GrenadeKind[]) {
      p.gun.grenadeSel = p.gun.grenades.indexOf(kind);
      p.pitch = -1.2; // vor die eigenen Füße
      const want = mode.preview(sim.eyePos(p), p.move.vel, kind, p.yaw, p.pitch, false);
      const e = toss(sim, p, false).find((x) => x.e === 'nade') as Extract<SimEvent, { e: 'nade' }>;
      expect(e.k).toBe(kind);
      expect(Math.hypot(e.x - want.end.x, e.y - want.end.y, e.z - want.end.z)).toBeLessThan(0.02);
      expect(p.gun.grenades).toHaveLength(4);
      expect(p.gun.active).toBe(4);
      expect(p.gun.grenades[p.gun.grenadeSel]).toBe(kind);
    }
    expect(p.hp).toBe(100);
    expect(p.alive).toBe(true);
    expect(sim.smokes.length + sim.fires.length).toBeGreaterThan(0);
    mode.clear();
    expect(sim.smokes.length + sim.fires.length + sim.grenades.length).toBe(0);
    expect(mode.last.size).toBe(0);
  });

  it('Vorschau rechnet Laufen und Sprung mit ein', () => {
    const { sim, p, mode } = setup('frostline');
    let far = 0;
    for (const btn of [BTN.FORWARD, BTN.FORWARD | BTN.JUMP]) {
      mode.clear();
      let want = mode.preview(sim.eyePos(p), p.move.vel, 'smoke', p.yaw, 0.3, false);
      for (let i = 0; i < 90 && !mode.last.size; i++) {
        sim.queueCmd(p.id, cmd(sim, p, (i < 64 ? btn & ~BTN.JUMP : btn) | (i > 60 && i < 70 ? BTN.ATTACK : 0), p.yaw, 0.3));
        sim.step();
        want = mode.preview(sim.eyePos(p), p.move.vel, 'smoke', p.yaw, 0.3, false);
      }
      const t = mode.last.get(p.id)!;
      expect(throwPath(sim.world, t).end).toEqual(want.end);
      // gemerkt wird, wo der Anlauf begann – nicht, wo die Hand sie losließ
      expect(t.stance).toBe(btn & BTN.JUMP ? 2 : 1);
      expect(Math.hypot(t.from.x - t.pos.x, t.from.z - t.pos.z)).toBeGreaterThan(1.5);
      const still = mode.preview(sim.eyePos(p), { x: 0, y: 0, z: 0 }, 'smoke', p.yaw, 0.3, false);
      far = Math.max(far, Math.hypot(still.end.x - want.end.x, still.end.z - want.end.z));
    }
    expect(far).toBeGreaterThan(1.5); // im Lauf geworfen fliegt sie deutlich weiter
  });

  it('zurück zum letzten Wurf: gleiche Stelle, gleicher Blick, gleiche Granate; Sprung gilt für den Browser als Einstieg', () => {
    const { sim, p, mode } = setup('neon', 2);
    expect(mode.request(p, { a: 'back' })).toBe(false);
    p.yaw = 1.1;
    p.pitch = 0.4;
    toss(sim, p, true);
    const at = { ...mode.last.get(p.id)!.from },
      n = p.spawnCount!;
    p.move.pos.x += 3;
    p.yaw = 0;
    p.gun.grenadeSel = 2;
    expect(mode.request(p, { a: 'back' })).toBe(true);
    expect(p.move.pos).toEqual(at);
    expect([p.yaw, p.pitch]).toEqual([1.1, 0.4]);
    expect(p.gun.grenades[p.gun.grenadeSel]).toBe('smoke');
    expect(p.spawnCount).toBe(n + 1);
  });

  it('Sprung in den eigenen Rauch räumt nur diesen weg', () => {
    const { sim, p, mode } = setup('ironworks');
    while (!mode.search(50));
    const o = mode.spots!.find((x) => x.kind === 'smoke')!;
    expect(mode.goTo(p, o)).toBe(true);
    toss(sim, p, o.lob); // liegt am Ziel, weit weg
    p.pitch = -1.4;
    toss(sim, p, true); // liegt vor den eigenen Füßen
    expect(sim.smokes.length).toBe(2);
    expect(mode.goTo(p, o)).toBe(true);
    expect(sim.smokes.length).toBe(1);
    expect(Math.hypot(sim.smokes[0].pos.x - o.land.x, sim.smokes[0].pos.z - o.land.z)).toBeLessThan(1);
  });

  /** Wurf in eine Wurfstelle verwandeln, wie es der Browser beim Speichern tut */
  const plan = (t: NadeThrow, land: NadePlan['land'], name = 'Mein Rauch'): NadePlan => ({ name, kind: t.kind, lob: t.lob, stance: t.stance, from: t.from, yaw: t.yaw, pitch: t.pitch, land });

  it('eigener Wurf: speichern, später hinspringen, gleicher Wurf landet an derselben Stelle', () => {
    const { sim, p, mode } = setup('terrarium');
    p.yaw = 0.7;
    p.pitch = 0.35;
    const ev = toss(sim, p, false);
    const t = (ev.find((e) => e.e === 'thrown') as Extract<SimEvent, { e: 'thrown' }>).t;
    const land = throwPath(sim.world, t).end;
    // über den Speicher (JSON) und zurück
    const mine = cleanPlan(JSON.parse(JSON.stringify(plan(t, land))), sim.map)!;
    mode.clear();
    p.move.pos.x += 2;
    p.yaw = 3;
    expect(mode.request(p, { a: 'go', s: mine })).toBe(true);
    toss(sim, p, false);
    const again = mode.last.get(p.id)!;
    const spot = planSpot(sim.map, mine, 'E1');
    expect(spot.fromName && spot.toName).toBeTruthy();
    const hit = scoreThrow([spot], again, throwPath(sim.world, again).end)!;
    expect(hit.spot.id).toBe('E1');
    expect(hit.miss).toBeLessThan(0.05);
  });

  it('fremde Wünsche werden geprüft: nicht in Wände, nicht aus der Map, kein Müll', () => {
    const { sim, p, mode } = setup('dustfront');
    const good: NadePlan = { name: 'x', kind: 'smoke', lob: false, stance: 0, from: { ...p.move.pos }, yaw: 1, pitch: 0, land: { ...p.move.pos } };
    expect(mode.request(p, { a: 'go', s: good })).toBe(true);
    const at = { ...p.move.pos };
    const wall = sim.map.brushes.find((b) => b.max.y - b.min.y > 5 && b.max.x - b.min.x > 4 && b.max.z - b.min.z > 4)!;
    const bad = [
      { ...good, from: { x: (wall.min.x + wall.max.x) / 2, y: 0, z: (wall.min.z + wall.max.z) / 2 } },
      { ...good, from: { ...at, y: at.y + 6 } }, // frei in der Luft
      { ...good, from: { x: 9999, y: 0, z: 0 } },
      { ...good, from: { x: Number.NaN, y: 0, z: 0 } },
      { ...good, kind: 'awm' },
      { ...good, yaw: 'links' },
      { ...good, land: null },
      null,
    ];
    for (const s of bad) expect(mode.request(p, { a: 'go', s }), JSON.stringify(s)).toBe(false);
    for (const r of [null, 7, {}, { a: 'kill' }, { a: 'share' }]) expect(mode.request(p, r)).toBe(false);
    expect(p.move.pos).toEqual(at);
    expect(cleanPlan({ ...good, name: `  a\u202e\n${'b'.repeat(80)}` }, sim.map)!.name).toBe(`a${'b'.repeat(27)}`);
  });

  it('zu zweit: jeder hat seinen eigenen letzten Wurf, geteilte Wurfstellen erreichen alle, höchstens eine je Sekunde', () => {
    const { sim, p, mode } = setup('dustfront');
    const q = sim.addPlayer({ name: 'B', team: 1 });
    for (let i = 0; i < 40; i++) sim.step();
    toss(sim, p, true);
    expect(mode.request(q, { a: 'back' })).toBe(false);
    const t = mode.last.get(p.id)!;
    const s = plan(t, throwPath(sim.world, t).end);
    sim.takeEvents();
    expect(mode.request(p, { a: 'share', s })).toBe(true);
    expect(mode.request(p, { a: 'share', s })).toBe(false);
    const got = sim.takeEvents().filter((e) => e.e === 'spot');
    expect(got).toEqual([{ e: 'spot', p: p.id, s: { ...s, yaw: expect.closeTo(s.yaw, 9) } }]);
    sim.removePlayer(p.id);
    expect(mode.last.has(p.id)).toBe(false);
  });

  it('Eingaben, die beim Sprung noch unterwegs waren, verdrehen weder Blick noch Stelle', () => {
    const { sim, p, mode } = setup('neon');
    while (!mode.search(50));
    const o = mode.spots![0];
    const old = { yaw: o.yaw + 1.5, view: sim.tick - 6 };
    expect(mode.goTo(p, o)).toBe(true);
    // alte Eingaben: anderer Blick, laufen, noch vor dem Sprung gesehenes Bild
    for (let i = 0; i < 10; i++) {
      sim.queueCmd(p.id, cmd(sim, p, BTN.FORWARD | BTN.ATTACK, old.yaw, 0.9, old.view + i / 2));
      sim.step();
      expect([p.yaw, p.pitch]).toEqual([expect.closeTo(o.yaw < 0 ? o.yaw + Math.PI * 2 : o.yaw, 6), o.pitch]);
    }
    expect(Math.hypot(p.move.pos.x - o.from.x, p.move.pos.z - o.from.z)).toBeLessThan(0.05);
    // sobald der Browser die neue Stelle gesehen hat, gilt wieder jede Eingabe
    for (let i = 0; i < 10; i++) {
      sim.queueCmd(p.id, cmd(sim, p, BTN.FORWARD, 2, 0.1, sim.tick));
      sim.step();
    }
    expect(p.yaw).toBeCloseTo(2, 6);
    expect(Math.hypot(p.move.pos.x - o.from.x, p.move.pos.z - o.from.z)).toBeGreaterThan(0.05);
  });

  it('ohne die Option bleibt das Bombenspiel unverändert: geworfene Granaten sind weg', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 5, skipWarmup: true });
    expect(sim.mode).not.toBeInstanceOf(NadePractice);
    expect(sim.mode.keepNades).toBeUndefined();
  });

  it('nach dem Sprung gilt der neue Blick, bis ein Bild nach dem Sprung ihn gezeigt hat – auch bei Eingaben vom selben Tick', () => {
    const { sim, p, mode } = setup('dustfront');
    while (!mode.search(50));
    const o = mode.spots![0];
    p.yaw = 2;
    p.pitch = 0.5;
    expect(mode.goTo(p, o)).toBe(true);
    const at = sim.tick;
    // Eingaben, die der Browser vor dem Sprung abgeschickt hat: Sein letztes Bild war das von diesem Tick
    for (const viewTick of [at - 1, at]) {
      sim.processCmd(p, { ...cmd(sim, p, 0), yaw: 2, pitch: 0.5, viewTick });
      expect([p.yaw, p.pitch]).toEqual([o.yaw, o.pitch]);
    }
    // Danach hat er den neuen Blick gesehen und darf sich wieder umsehen
    sim.processCmd(p, { ...cmd(sim, p, 0), yaw: 1, pitch: 0.1, viewTick: at + 1 });
    expect([p.yaw, p.pitch]).toEqual([1, 0.1]);
  });
});
