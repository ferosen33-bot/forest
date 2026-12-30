import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { GAME, REPLAY_EVERY, ReplayFile, replayHead, ReplayRecorder, Simulation, type SimEvent, type Snapshot } from '../src';

const pack = (b: Uint8Array) => new Uint8Array(deflateRawSync(b));
const unpack = (b: Uint8Array) => new Uint8Array(inflateRawSync(b));

function match(secs: number, mapId = 'dustfront') {
  const sim = new Simulation({ mode: 'competitive', mapId, seed: 7, skipWarmup: true, visibilityFilter: true });
  for (let i = 0; i < 10; i++) sim.addBot(i < 5 ? 1 : 2);
  const rec = new ReplayRecorder(sim, { matchId: 'm1', title: 'Test', ranked: false }, pack);
  const seen: { snaps: Map<number, Snapshot['pl']>; events: [number, SimEvent[]][] } = { snaps: new Map(), events: [] };
  for (let i = 0; i < secs * GAME.tickRate; i++) {
    sim.step();
    if (sim.tick % GAME.snapshotEvery) continue;
    const ev = sim.takeEvents();
    const shared = sim.sharedSnapshot();
    rec.capture(ev, shared);
    if (ev.length) seen.events.push([sim.tick, ev]);
    seen.snaps.set(sim.tick, shared.pl);
  }
  return { sim, rec, seen };
}

describe('Match-Aufzeichnung', () => {
  it('gibt Stände, Ereignisse und Spielerliste eines ganzen Ablaufs wieder und lässt sich an jeder Stelle öffnen', async () => {
    const { rec, seen, sim } = match(100);
    const file = (await rec.finish())!;
    const { head } = replayHead(file);
    expect(head).toMatchObject({ v: 1, map: 'dustfront', mode: 'competitive', matchId: 'm1' });
    const r = new ReplayFile(file, unpack);
    expect(r.count).toBe(10);
    const all = (await Promise.all(Array.from({ length: r.count }, (_, i) => r.block(i)))).flat();
    // jeder zweite Stand der Übertragung, lückenlos, mit allen zehn Spielern (kein Sichtfilter)
    const snaps = all.flatMap((f) => ('snap' in f ? [f.snap] : []));
    expect(snaps.length).toBeGreaterThan((100 * GAME.tickRate) / REPLAY_EVERY - 3);
    for (let i = 1; i < snaps.length; i++) expect(snaps[i].t - snaps[i - 1].t).toBe(REPLAY_EVERY);
    for (const s of snaps) {
      const want = seen.snaps.get(s.t)!;
      expect(s.pl.length).toBe(10);
      s.pl.forEach((p, k) => {
        expect(p[0]).toBe(want[k][0]);
        for (const c of [1, 2, 3]) expect(p[c]).toBeCloseTo(want[k][c]!, 1);
        expect(p[8]).toBe(want[k][8]);
        expect(p[9]).toBe(want[k][9]);
      });
      expect(s.me!.mates!.length).toBe(s.pl.filter((p) => p[7] & 1).length);
    }
    // Ereignisse vollständig und in Reihenfolge
    const events = all.flatMap((f) => ('events' in f ? f.events.map((e) => e.e) : []));
    expect(events).toEqual(seen.events.flatMap(([, e]) => e.map((x) => x.e)));
    expect(all.some((f) => 'roster' in f && f.roster.length === 10)).toBe(true);
    // Zeitmarken der Runden und Abschüsse passen zum Spielverlauf
    expect(head.marks.filter((m) => m.k === 'kill').length).toBe(seen.events.flatMap(([, e]) => e).filter((e) => e.e === 'kill').length);
    expect(head.marks.some((m) => m.k === 'round')).toBe(true);
    // Einzeln geöffneter Abschnitt = derselbe Inhalt wie beim Durchlesen
    const k = r.blockAt(head.from + 55 * GAME.tickRate);
    expect(k).toBe(5);
    const part = await r.block(k);
    expect((part.find((f) => 'snap' in f) as { snap: Snapshot }).snap.t).toBe(head.blocks[k]);
    expect(part.some((f) => 'roster' in f)).toBe(true);
    expect(sim.players.size).toBe(10);
  }, 60_000);

  it('lässt Team-Chat weg, verwirft zu kurze Mitschnitte und erkennt fremde oder abgeschnittene Dateien', async () => {
    const { rec, sim } = match(12);
    const shared = { ...sim.sharedSnapshot(), t: sim.tick + 2 };
    rec.capture([{ e: 'msg', text: 'geheim', kind: 'chat', from: 'A', team: true }, { e: 'msg', text: 'offen', kind: 'chat', from: 'A', team: false }], shared);
    const file = (await rec.finish(undefined, 5))!;
    const r = new ReplayFile(file, unpack);
    const text = JSON.stringify(await Promise.all(Array.from({ length: r.count }, (_, i) => r.block(i))));
    expect(text).toContain('offen');
    expect(text).not.toContain('geheim');
    expect(() => new ReplayFile(file.slice(0, file.length - 40), unpack)).toThrow('unvollständig');
    expect(() => replayHead(new Uint8Array(64))).toThrow('Keine Aufzeichnung');
    expect(await match(12).rec.finish()).toBeNull();
  }, 30_000);

  it('Letzte Schicht: Meer, Horde und Mannschaft stehen in der Aufzeichnung', async () => {
    const sim = new Simulation({ mode: 'shift', mapId: 'blacktide', seed: 3 });
    for (let i = 0; i < 4; i++) sim.addBot(1);
    const rec = new ReplayRecorder(sim, { matchId: 'm2', title: 'Test', ranked: false }, pack);
    const sea = new Map<number, number>();
    for (let i = 0; i < 45 * GAME.tickRate; i++) {
      sim.step();
      if (sim.tick % GAME.snapshotEvery) continue;
      const shared = sim.sharedSnapshot();
      rec.capture(sim.takeEvents(), shared);
      sea.set(sim.tick, shared.sf!.s);
    }
    const r = new ReplayFile((await rec.finish())!, unpack);
    const snaps = (await Promise.all(Array.from({ length: r.count }, (_, i) => r.block(i)))).flat().flatMap((f) => ('snap' in f ? [f.snap] : []));
    for (const s of snaps) expect(s.sf!.s).toBe(sea.get(s.t));
    expect(new Set(sea.values()).size).toBeGreaterThan(3); // das Meer ist gestiegen
    expect(snaps.some((s) => (s.npc?.length ?? 0) > 3)).toBe(true);
    expect(snaps.at(-1)!.r.sf!.crew.length).toBe(4);
  });
});
