import { pack, unpack } from 'msgpackr';
import { describe, expect, it } from 'vitest';
import { BombMode, packEvents, RosterReader, RosterWriter, Simulation, SnapReader, SnapWriter, unpackEvents, type SimEvent, type SimPlayer, type Snapshot, type WireSnap } from '../src';

/** Rundet wie die Leitung und vergleicht zwei Snapshots; Winkel modulo 2π */
function expectSame(got: Snapshot, want: Snapshot) {
  const ang = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  expect(got.t).toBe(want.t);
  expect(got.ack).toBe(want.ack);
  expect(JSON.parse(JSON.stringify(got.r))).toEqual(JSON.parse(JSON.stringify({ ...want.r, timeLeft: Math.round(want.r.timeLeft * 100) / 100 })));
  expect(!!got.me).toBe(!!want.me);
  if (got.me && want.me) {
    const { pos, vel, yaw, pitch, gun, ...me } = got.me;
    const { pos: p2, vel: v2, yaw: y2, pitch: pi2, gun: g2, ...me2 } = want.me;
    expect(JSON.parse(JSON.stringify(me))).toEqual(JSON.parse(JSON.stringify(me2)));
    expect(JSON.parse(JSON.stringify(gun))).toEqual(JSON.parse(JSON.stringify(g2)));
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(pos[i] - p2[i])).toBeLessThan(1e-5);
      expect(Math.abs(vel[i] - v2[i])).toBeLessThan(1e-5);
    }
    expect(ang(yaw, y2)).toBeLessThan(1e-4);
    expect(Math.abs(pitch - pi2)).toBeLessThan(1e-4);
  }
  expect(got.pl.length).toBe(want.pl.length);
  got.pl.forEach((a, i) => {
    const b = want.pl[i];
    expect(a.length).toBe(b.length);
    for (const k of [0, 6, 7, 8, 9, 10, 12]) expect(a[k]).toBe(b[k]);
    for (const k of [1, 2, 3]) expect(Math.abs(a[k]! - b[k]!)).toBeLessThan(0.0051);
    expect(ang(a[4], b[4])).toBeLessThan(6e-4);
    expect(Math.abs(a[5] - b[5])).toBeLessThan(6e-4);
    if (b[11] !== undefined) expect(Math.abs(a[11]! - b[11])).toBeLessThan(0.003);
  });
  expect(got.npc?.length ?? 0).toBe(want.npc?.length ?? 0);
  got.npc?.forEach((a, i) => {
    const b = want.npc![i];
    for (const k of [0, 1, 6]) expect(a[k]).toBe(b[k]);
    for (const k of [2, 3, 4]) expect(Math.abs(a[k]! - b[k]!)).toBeLessThan(0.0051);
    expect(ang(a[5], b[5])).toBeLessThan(0.0135);
    expect(Math.abs(a[7] - Math.max(0, b[7]))).toBeLessThan(0.003); // Tote: unter 0 zählt als 0
  });
  for (const k of ['gr', 'sm', 'fi'] as const) {
    expect(got[k]?.length ?? 0).toBe(want[k]?.length ?? 0);
    got[k]?.forEach((a, i) => a.forEach((v, j) => expect(Math.abs((v as number) - (want[k]![i][j] as number))).toBeLessThan(0.0051)));
  }
  for (const k of ['dw', 'doors', 'tg', 'gl'] as const) expect(got[k] ?? null).toEqual(want[k] ?? null);
}
/** Ereignis nach der Leitung: gleiche Felder, Zahlen auf 1 cm genau */
function near(a: SimEvent, b: SimEvent) {
  const walk = (x: unknown, y: unknown): void => {
    if (typeof y === 'number') expect(Math.abs((x as number) - y)).toBeLessThan(0.0051);
    else if (y && typeof y === 'object') {
      const set = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined).sort();
      expect(set(x as object)).toEqual(set(y));
      for (const k of Object.keys(y)) if ((y as Record<string, unknown>)[k] !== undefined) walk((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k]);
    } else expect(x).toBe(y);
  };
  walk(a, b);
}
const line = (w: WireSnap): WireSnap => unpack(pack(w)) as WireSnap;

describe('Leitungsformat der Snapshots', () => {
  it.each(['competitive', 'zombie'] as const)('%s: kommt über ein ganzes Match vollständig an und ist höchstens halb so groß', (mode) => {
    const zombie = mode === 'zombie';
    const sim = new Simulation({ mode, mapId: zombie ? 'ze_outbreak' : 'ironworks', seed: 3, botSkill: 0.6, skipWarmup: true });
    const n = zombie ? 24 : 10;
    for (let i = 0; i < n; i++) sim.addBot(zombie ? 1 : ((i % 2) + 1) as 1 | 2);
    if (!zombie) {
      (sim.mode as BombMode).startMatch();
      for (const p of sim.players.values()) p.money = 9000; // Granaten kaufen
    }
    const ids = [...sim.players.keys()].slice(0, 3);
    const w = ids.map(() => new SnapWriter()),
      r = ids.map(() => new SnapReader());
    const rw = new RosterWriter(),
      rr = new RosterReader();
    let evBefore = 0,
      evAfter = 0,
      roBefore = 0,
      roAfter = 0;
    const kinds = new Set<string>();
    let before = 0,
      after = 0,
      snaps = 0;
    const seen = new Set<string>();
    // Eine Rauchgranate fliegt in jedem Fall – ob die Bots im Zeitfenster selbst eine werfen, hängt vom Rundenverlauf ab
    const smoke = (p: SimPlayer) => (sim as unknown as { throwGrenade(p: SimPlayer, kind: 'smoke', lob: boolean): void }).throwGrenade(p, 'smoke', false);
    let mates = 0;
    for (let t = 0; t < 64 * 100; t++) {
      if (!zombie && t === 64 * 42) sim.glass.hit(1, 999, sim.map.panes![1].min, { x: 1, y: 0, z: 0 }, sim.time);
      if (!zombie && t === 64 * 40) smoke([...sim.players.values()].find((p) => p.alive)!);
      // ebenso fällt einer der beobachteten Spieler sicher, solange noch Mitspieler leben
      if (!zombie && t === 64 * 41) {
        const v = ids.map((id) => sim.players.get(id)!).find((p) => p.alive);
        if (v) sim.applyDamage(v, 500, 0, null, 'ak', 'chest', false);
      }
      sim.step();
      const ev = sim.takeEvents();
      if (ev.length) {
        const msg = packEvents(ev);
        evBefore += pack(ev).length;
        evAfter += pack(msg).length;
        const got = unpackEvents(unpack(pack(msg)) as typeof msg);
        ev.forEach((e, i) => {
          kinds.add(e.e);
          near(got[i], e);
        });
      }
      if (t % 64 === 0) {
        const list = sim.roster(1);
        const msg = rw.write(list);
        roBefore += pack(list).length;
        if (msg) {
          roAfter += pack(msg).length;
          expect(rr.read(unpack(pack(msg)))).toEqual(list);
        }
      }
      if (t % 2) continue;
      const shared = sim.sharedSnapshot();
      ids.forEach((id, i) => {
        const s = sim.snapshotFor(id, shared);
        for (const k of ['gr', 'sm', 'fi', 'dw', 'npc'] as const) if (s[k]?.length) seen.add(k);
        mates += s.me?.mates?.length ? 1 : 0;
        const msg = w[i].write(s);
        const got = r[i].read(line(msg));
        // jede Nachricht lesen, aber nur einen Teil ausführlich vergleichen (Laufzeit)
        if (t % 26 === 0 || i === 0 && t % 10 === 0) expectSame(got!, s);
        before += pack(s).length;
        after += pack(msg).length;
        snaps++;
      });
    }
    if (process.env.WIRE_LOG) (process.stderr as unknown as { write(s: string): void }).write(`${mode}: ${Math.round(before / snaps)} → ${Math.round(after / snaps)} Bytes je Snapshot, Ereignisse ${evBefore} → ${evAfter}, Punktetafel ${roBefore} → ${roAfter}\n`);
    for (const k of ['shot', 'impact', 'hit', 'snd', 'kill']) expect(kinds).toContain(k);
    expect(evAfter).toBeLessThan(evBefore * 0.6);
    expect(roAfter).toBeLessThan(roBefore * 0.6);
    if (zombie) expect(seen).toContain('npc');
    else {
      for (const k of ['gr', 'sm', 'dw']) expect(seen).toContain(k);
      // Tote sehen Waffe und Leben ihrer Mitspieler, auch das ist oben mitverglichen
      expect(mates).toBeGreaterThan(0);
    }
    expect(after).toBeLessThan(before * 0.5);
  });

  it('Lücke wird erkannt, nach reset() geht es mit vollem Stand weiter; alte Snapshots bleiben unverändert', () => {
    const sim = new Simulation({ mode: 'competitive', mapId: 'dustfront', seed: 3, skipWarmup: true });
    const p = sim.addPlayer({ name: 'A', team: 1 });
    sim.addPlayer({ name: 'B', team: 2 });
    (sim.mode as BombMode).startMatch();
    const w = new SnapWriter(),
      r = new SnapReader();
    const next = () => {
      sim.step();
      return sim.snapshotFor(p.id, sim.sharedSnapshot());
    };
    const first = r.read(line(w.write(next())))!;
    const money = first.me!.money;
    p.money += 500;
    const second = r.read(line(w.write(next())))!;
    expect(second.me!.money).toBe(money + 500);
    expect(first.me!.money).toBe(money);
    // eine Nachricht geht verloren
    w.write(next());
    expect(r.read(line(w.write(next())))).toBeNull();
    expect(r.read(line(w.write(next())))).toBeNull();
    w.reset();
    const s = next();
    expectSame(r.read(line(w.write(s)))!, s);
    // neuer Leser mitten im Strom (Reconnect): erst nach vollem Stand
    const r2 = new SnapReader();
    expect(r2.read(line(w.write(next())))).toBeNull();
  });

  it('Punktetafel: Zu- und Abgänge, ohne Änderung keine Nachricht, vor dem vollen Stand nichts', () => {
    const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 3 });
    const a = sim.addPlayer({ name: 'A', team: 1 });
    const w = new RosterWriter(),
      r = new RosterReader();
    const first = w.write(sim.roster(1))!;
    expect(w.write(sim.roster(1))).toBeNull();
    a.stats.kills++;
    sim.addPlayer({ name: 'B', team: 2 });
    const second = w.write(sim.roster(1))!;
    expect(r.read(second)).toBeNull();
    r.read(first);
    expect(r.read(second)).toEqual(sim.roster(1));
    sim.removePlayer(a.id);
    expect(r.read(w.write(sim.roster(1))!)!.map((x) => x.name)).toEqual(['B']);
  });

  it('bemerkt Änderungen auch an weitergereichten Arrays (Spielstand) und entfernte Felder', () => {
    const w = new SnapWriter(),
      r = new SnapReader();
    const score: [number, number] = [0, 0];
    const base = (over: Partial<Snapshot['r']>): Snapshot => ({ t: 1, ack: -1, me: null, pl: [], r: { phase: 'live', timeLeft: 12.34, round: 1, score, ...over } });
    r.read(line(w.write(base({ action: 0.5, bomb: { state: 0, x: 1, y: 0, z: 2, carrier: 4, timer: 0, site: '', defuser: 0, progress: 0 } }))));
    score[0] = 3;
    const got = r.read(line(w.write(base({ bomb: { state: 2, x: 1, y: 0, z: 2, carrier: 0, timer: 40, site: 'A', defuser: 0, progress: 0 } }))))!;
    expect(got.r.score).toEqual([3, 0]);
    expect('action' in got.r).toBe(false);
    expect(got.r.bomb).toEqual({ state: 2, x: 1, y: 0, z: 2, carrier: 0, timer: 40, site: 'A', defuser: 0, progress: 0 });
    expect(got.r.timeLeft).toBe(12.34);
  });
});
