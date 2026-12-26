/** Basis: echte Spieler treffen sich, Schnellreise, Gesten, Chat; kein laufendes Match, keine Wertung (echter Server). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { BTN, getMap, MSG, RosterReader, SnapReader, unpackEvents, type RosterEntry, type SimEvent, type Snapshot, type WireEvent, type WireRoster, type WireSnap } from '@strike/shared';
import { createGameServer } from '../src/app';
import { getContext } from '../src/ctx';
import { HUB_SEATS } from '../src/rooms/MatchRoom';
import { MemoryStore } from '../src/store';

const PORT = 26000 + Math.floor(Math.random() * 2000);
const URL = `http://127.0.0.1:${PORT}`;
let server: ReturnType<typeof createGameServer>['server'];

async function until<T>(fn: () => T | undefined | null | false, label: string, ms = 8000): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`Timeout: ${label}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}
async function guest(name: string) {
  const r = await fetch(`${URL}/api/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
  return ((await r.json()) as { token: string }).token;
}
interface Seen {
  room: Room;
  you: number;
  snap?: Snapshot;
  roster: RosterEntry[];
  events: SimEvent[];
  seq: number;
}
async function enter(token: string): Promise<Seen> {
  const c = new Client(URL);
  c.auth.token = token;
  const room = await c.joinOrCreate('hub', { mapId: 'dustfront', private: true, maxClients: 2 });
  const s: Seen = { room, you: 0, roster: [], events: [], seq: 0 };
  const snaps = new SnapReader(),
    roster = new RosterReader();
  room.onMessage(MSG.INFO, (i: { you: number; mapId: string; mode: string }) => {
    expect(i).toMatchObject({ mapId: 'hub', mode: 'hub' });
    s.you = i.you;
  });
  room.onMessage(MSG.SNAP, (m: WireSnap) => (s.snap = snaps.read(m) ?? s.snap));
  room.onMessage(MSG.ROSTER, (m: WireRoster) => (s.roster = roster.read(m) ?? s.roster));
  room.onMessage(MSG.EVENTS, (m: WireEvent[]) => s.events.push(...unpackEvents(m)));
  room.onMessage('*', () => {});
  await until(() => s.you && s.snap && s.roster.length, 'erster Stand');
  return s;
}
const where = (s: Seen, id: number) => s.snap!.pl.find((p) => p[0] === id);

beforeAll(async () => {
  ({ server } = createGameServer({ store: new MemoryStore() }));
  await server.listen(PORT);
});
afterAll(async () => {
  await server.gracefullyShutdown(false).catch(() => {});
});

describe('Basis auf dem Server', () => {
  it('zwei Spieler sehen einander laufen, reisen, winken und schreiben', async () => {
    const a = await enter(await guest('Ada'));
    const b = await enter(await guest('Ben'));
    expect(b.room.roomId).toBe(a.room.roomId);
    await until(() => a.roster.length === 2 && where(a, b.you), 'Ada sieht Ben');
    expect(a.roster.map((r) => r.name.split('#')[0]).sort()).toEqual(['Ada', 'Ben']); // Gäste tragen eine Nummer
    expect(a.roster.every((r) => !r.bot)).toBe(true); // die Basis wird nie mit Bots gefüllt

    const from = [...where(a, b.you)!] as number[];
    const far = (x: number, z: number) => Math.hypot(where(a, b.you)![1] - x, where(a, b.you)![3] - z);
    const walk = setInterval(() => b.room.send(MSG.CMD, [{ seq: b.seq++, buttons: BTN.FORWARD, yaw: 0, pitch: 0, viewTick: 0, sw: 0 }]), 15);
    await until(() => far(from[1], from[3]) > 2, 'Ben läuft');
    clearInterval(walk);

    b.room.send(MSG.HUB, { to: 'gibtsnicht' });
    b.room.send(MSG.HUB, null);
    b.room.send(MSG.HUB, { to: 'ranked' });
    const arena = getMap('hub').hub!.stations.find((s) => s.id === 'ranked')!.arrive.pos;
    await until(() => far(arena.x, arena.z) < 1, 'Ben ist an der Arena');

    await until(() => {
      b.room.send(MSG.HUB, { emote: 'wave' });
      return a.events.some((e) => e.e === 'emote' && e.p === b.you && e.id === 'wave');
    }, 'Ada sieht Ben winken');
    b.room.send(MSG.CHAT, { text: 'Hallo Ada' });
    await until(() => a.events.some((e) => e.e === 'msg' && e.kind === 'chat' && e.text === 'Hallo Ada' && !!e.from?.startsWith('Ben#')), 'Nachricht kommt an');

    // Seite wechseln ändert nur die Figur, niemand stirbt
    const me = b.roster.find((r) => r.id === b.you)!;
    b.room.send(MSG.TEAM, { team: me.team === 1 ? 2 : 1 });
    await until(() => a.roster.find((r) => r.id === b.you)?.team === (me.team === 1 ? 2 : 1), 'andere Seite');
    expect(a.events.some((e) => e.e === 'kill')).toBe(false);

    // kein laufendes Match, nichts in der Serverliste
    expect(getContext().activeMatches.size).toBe(0);
    for (const mode of ['zombie', 'casual', 'hub']) expect(((await (await fetch(`${URL}/api/servers?mode=${mode}`)).json()) as { servers: unknown[] }).servers).toEqual([]);
    await b.room.leave(true);
    await until(() => a.roster.length === 1, 'Ben ist weg');
    await a.room.leave(true);
  }, 30_000);

  it('eine Basis hat feste Plätze, danach öffnet die nächste', async () => {
    const first = await enter(await guest('Platz0'));
    const rest: Room[] = [];
    for (let i = 1; i <= HUB_SEATS; i++) {
      const c = new Client(URL);
      c.auth.token = await tokenFor(i);
      const r = await c.joinOrCreate('hub', {});
      r.onMessage('*', () => {});
      rest.push(r);
    }
    expect(rest.filter((r) => r.roomId === first.room.roomId)).toHaveLength(HUB_SEATS - 1);
    expect(rest.at(-1)!.roomId).not.toBe(first.room.roomId);
    await Promise.all([first.room, ...rest].map((r) => r.leave(true)));
  }, 60_000);
});

/** Gäste direkt im Speicher anlegen: Die Anmeldung begrenzt, wie viele Gäste eine Adresse holen darf */
async function tokenFor(i: number) {
  return getContext().auth.guest(`Platz${i}`).then((r: { token: string }) => r.token);
}
