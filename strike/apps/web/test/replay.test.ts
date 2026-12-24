import { GAME, ReplayRecorder, Simulation, type RosterEntry, type SimEvent, type Snapshot } from '@strike/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ConnHandlers } from '../src/net/connection';
import { pack, ReplayConnection, replays, KEEP } from '../src/net/replay';

let file: Uint8Array;
async function record(secs: number, at?: string) {
  const sim = new Simulation({ mode: 'casual', mapId: 'dustfront', seed: 3, skipWarmup: true });
  for (let i = 0; i < 10; i++) sim.addBot(i < 5 ? 1 : 2);
  const rec = new ReplayRecorder(sim, { matchId: 'x', title: 'Test', ranked: false, at }, pack);
  for (let i = 0; i < secs * GAME.tickRate; i++) {
    sim.step();
    if (sim.tick % GAME.snapshotEvery === 0) rec.capture(sim.takeEvents(), sim.sharedSnapshot());
  }
  return (await rec.finish(undefined, 5))!;
}
beforeAll(async () => {
  file = await record(45);
}, 60_000);

function watch(c: ReplayConnection) {
  const log = { snaps: [] as Snapshot[], events: [] as SimEvent[], rosters: [] as RosterEntry[][], jumps: 0, you: 0 };
  c.setHandlers({
    onInfo: (i) => (log.you = i.you),
    onSnapshot: (s) => log.snaps.push(s),
    onEvents: (e) => log.events.push(...e),
    onRoster: (r) => log.rosters.push(r),
    onResult: () => undefined,
    onPong: () => undefined,
    onStatus: () => undefined,
    onJump: () => log.jumps++,
  } satisfies ConnHandlers);
  return log;
}
const ready = async (c: ReplayConnection) => {
  while (c.busy) await new Promise((r) => setTimeout(r, 1));
};
/** Bilder mit 60 Hz, `secs` Sekunden lang */
async function play(c: ReplayConnection, secs: number) {
  for (let i = 0; i < secs * 60; i++) {
    c.pump(1 / 60);
    await ready(c);
  }
}

describe('Aufzeichnung abspielen', () => {
  it('liefert alle Stände in Reihenfolge, in Zeitlupe langsamer, angehalten gar nicht', async () => {
    const c = ReplayConnection.open(file);
    const log = watch(c);
    await ready(c);
    expect(log.you).toBe(-1);
    expect(log.rosters.at(-1)!.length).toBe(10);
    await play(c, 12); // über die Grenze des ersten Abschnitts
    expect(c.tick - c.head.from).toBeCloseTo(12 * GAME.tickRate, 0);
    const t = log.snaps.map((s) => s.t);
    expect(t.every((x, i) => !i || x - t[i - 1] === c.head.every)).toBe(true);
    expect(t.at(-1)! + c.head.every).toBeGreaterThan(c.tick);
    const n = c.tick;
    c.faster(-1);
    expect(c.speed).toBe(0.5);
    await play(c, 2);
    expect(c.tick - n).toBeCloseTo(GAME.tickRate, 0);
    c.toggle();
    expect(c.rate).toBe(0);
    const still = log.snaps.length;
    await play(c, 1);
    expect(log.snaps.length).toBe(still);
  });

  it('springt vor und zurück: neuer Anfang mit Spielerliste und kurzem Vorlauf, ohne Ereignisse von vorher', async () => {
    const c = ReplayConnection.open(file);
    const log = watch(c);
    await ready(c);
    const jumps = log.jumps;
    await c.seek(c.head.from + 37 * GAME.tickRate);
    expect(log.jumps).toBe(jumps + 1);
    const snaps = log.snaps.length;
    expect(log.snaps.at(-1)!.t).toBeGreaterThan(c.tick - c.head.every);
    expect(log.events.length).toBe(0);
    await c.seek(c.head.from + 13 * GAME.tickRate);
    const back = log.snaps.slice(snaps);
    expect(back[0].t).toBeGreaterThanOrEqual(c.tick - 32);
    expect(back.at(-1)!.t).toBeLessThanOrEqual(c.tick);
    expect(back.length).toBeGreaterThan(5);
    // Mehrere schnelle Sprünge: nur der letzte gilt
    void c.seek(c.head.from + 5 * GAME.tickRate);
    void c.seek(c.head.from + 25 * GAME.tickRate);
    await c.seek(c.head.from + 41 * GAME.tickRate);
    await play(c, 1);
    expect(log.snaps.at(-1)!.t).toBeGreaterThan(c.head.from + 41.8 * GAME.tickRate);
    // Am Ende hält sie an, „Abspielen“ beginnt von vorn
    c.speed = 4;
    await play(c, 3);
    expect(c.ended && !c.playing).toBe(true);
    c.toggle();
    await ready(c);
    expect(c.playing && !c.ended).toBe(true);
  });

  it('lehnt Aufzeichnungen einer umgebauten Map ab', () => {
    const at = new DataView(file.buffer, file.byteOffset).getUint32(4);
    const head = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + at))) as { sig: number };
    const sig = String(head.sig);
    const other = file.slice();
    const text = new TextDecoder('latin1').decode(file.subarray(8, 8 + at));
    const k = 8 + text.indexOf(`"sig":${sig}`) + 6;
    other[k] = other[k] === 49 ? 50 : 49;
    expect(() => ReplayConnection.open(other)).toThrow(/umgebaut/);
    expect(() => ReplayConnection.open(file)).not.toThrow();
  });

  it(`hält auf dem Gerät nur die letzten ${KEEP} (hier ohne Datenbank, im Arbeitsspeicher)`, async () => {
    const small = [];
    for (let i = 0; i < KEEP + 2; i++) small.push(await record(6, `2026-01-${10 + i}T10:00:00.000Z`));
    for (const f of small) await replays.save(f);
    const list = await replays.list();
    expect(list.length).toBe(KEEP);
    expect(list[0].head.at).toBe(`2026-01-${10 + KEEP + 1}T10:00:00.000Z`);
    expect((await replays.load(list[0].id)).length).toBe(small.at(-1)!.length);
    await replays.remove(list[0].id);
    expect((await replays.list()).length).toBe(KEEP - 1);
  }, 60_000);
});
