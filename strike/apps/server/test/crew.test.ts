/** SPERRSTUNDE und LETZTE SCHICHT auf dem echten Server: Plätze, Trupps, Vertretung, Teamchat, Ergebnis mit Fortschritt, nächste Runde zusammen. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matchMaker, type Room as ServerRoom } from '@colyseus/core';
import { Client as Sdk, type Room } from '@colyseus/sdk';
import {
  CurfewMode,
  MSG,
  RosterReader,
  ShiftMode,
  SnapReader,
  unpackEvents,
  type AgainState,
  type GroupState,
  type MatchInfo,
  type RosterEntry,
  type SimEvent,
  type Snapshot,
  type WireEvent,
  type WireRoster,
  type WireSnap,
} from '@strike/shared';
import { createGameServer } from '../src/app';
import { getContext } from '../src/ctx';
import type { MatchRoom, ServerMeta } from '../src/rooms/MatchRoom';
import { MemoryStore } from '../src/store';

const PORT = 28000 + Math.floor(Math.random() * 1500);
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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function api(path: string, token: string | null, body?: unknown) {
  const r = await fetch(`${URL}${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: (await r.json()) as any };
}
interface User {
  name: string;
  token: string;
  id: string;
}
async function user(name: string): Promise<User> {
  const { body } = await api('/api/auth/guest', null, { name });
  return { name: body.user.name, token: body.token, id: body.user.id };
}
const sdk = (token: string) => {
  const c = new Sdk(URL);
  c.auth.token = token;
  return c;
};

interface Seat {
  u: User;
  room: Room;
  infos: (MatchInfo & { you: number })[];
  snap?: Snapshot;
  snaps: number;
  roster: RosterEntry[];
  events: SimEvent[];
  results: any[];
  again: (AgainState | null)[];
  tally: any[];
  left?: number;
}
function seat(u: User, room: Room, ready = true): Seat {
  const s: Seat = { u, room, infos: [], snaps: 0, roster: [], events: [], results: [], again: [], tally: [] };
  const snaps = new SnapReader(),
    roster = new RosterReader();
  room.onMessage(MSG.INFO, (i: MatchInfo & { you: number }) => {
    s.infos.push(i);
    if (ready) room.send(MSG.READY);
  });
  room.onMessage(MSG.SNAP, (m: WireSnap) => {
    s.snap = snaps.read(m) ?? s.snap;
    s.snaps++;
  });
  room.onMessage(MSG.ROSTER, (m: WireRoster) => (s.roster = roster.read(m) ?? s.roster));
  room.onMessage(MSG.EVENTS, (m: WireEvent[]) => s.events.push(...unpackEvents(m)));
  room.onMessage(MSG.RESULT, (r: any) => s.results.push(r));
  room.onMessage(MSG.AGAIN, (r: AgainState) => s.again.push(r));
  room.onMessage(MSG.TALLY, (r: any) => s.tally.push(r));
  room.onMessage('*', () => {});
  room.onLeave((c) => (s.left = c));
  return s;
}
async function play(u: User, wish: Record<string, unknown>, ready = true): Promise<Seat> {
  const r = await api('/api/play', u.token, wish);
  if (r.status !== 200) throw new Error(r.body.error);
  const s = seat(u, await sdk(u.token).consumeSeatReservation(r.body.reservation), ready);
  await until(() => s.infos.length && s.snap && s.roster.length, 'erster Stand');
  return s;
}
const local = (roomId: string) => matchMaker.getLocalRoomById(roomId) as ServerRoom as MatchRoom;
const me = (s: Seat) => local(s.room.roomId).sim.players.get(s.infos.at(-1)!.you)!;
const texts = (s: Seat) => s.events.flatMap((e) => (e.e === 'msg' ? [e.text] : []));
const bye = (...ss: Seat[]) => Promise.all(ss.map((s) => s.room.leave(true).catch(() => {})));
/** Lässt die laufende Nacht enden: Der Zug fährt ab */
function endNight(room: MatchRoom) {
  const m = room.sim.mode as CurfewMode;
  for (let i = 0; i < 6 && !m.result; i++) {
    (m as unknown as { stageEnd: number }).stageEnd = room.sim.time;
    for (let k = 0; k < 200 && !m.result; k++) room.sim.step();
  }
  for (let k = 0; k < 64 * 30 && !(room as unknown as { ended: boolean }).ended; k++) room.sim.step();
}

beforeAll(async () => {
  ({ server } = createGameServer({ store: new MemoryStore(), authBurst: 1000, context: { reconnectCasual: 20 } }));
  await server.listen(PORT, '127.0.0.1');
});
afterAll(async () => {
  await server.gracefullyShutdown(false).catch(() => {});
});

describe('SPERRSTUNDE online', () => {
  it('zwei Fremde landen in derselben Nacht, in verschiedenen Trupps; der Rest sind gekennzeichnete Bots', async () => {
    const a = await play(await user('Nacht1'), { mode: 'curfew' });
    const b = await play(await user('Nacht2'), { mode: 'curfew' });
    expect(b.room.roomId).toBe(a.room.roomId);
    expect(a.infos[0]).toMatchObject({ mode: 'curfew', mapId: 'neon' });
    await until(() => a.roster.filter((r) => !r.bot).length === 2, 'beide in der Liste');
    expect(a.roster).toHaveLength(12);
    expect(a.roster.filter((r) => r.bot).every((r) => r.name.startsWith('BOT '))).toBe(true);
    expect(me(a).squad).not.toBe(me(b).squad);
    const r = await api('/api/servers?mode=curfew', null);
    expect(r.body.servers).toEqual([expect.objectContaining({ humans: 2, bots: 10, max: 12 })]);
    // Wer noch in einem Match steckt, bekommt keinen zweiten Platz
    expect((await api('/api/play', a.u.token, { mode: 'curfew' })).status).toBe(409);
    await bye(a, b);
  });

  it('eine Gruppe kommt in denselben Trupp; Teamchat und Sprache bleiben im Trupp', async () => {
    const us = [await user('Trio1'), await user('Trio2'), await user('Trio3')];
    const seats: Seat[] = [];
    const rooms: Room[] = [];
    let state: GroupState | undefined;
    for (const u of us) {
      const g: Room = rooms.length ? await sdk(u.token).joinById(rooms[0].roomId) : await sdk(u.token).create('group');
      g.onMessage('group', (x: GroupState) => (state = x));
      g.onMessage('match', async (m: { reservation: any }) => seats.push(seat(u, await sdk(u.token).consumeSeatReservation(m.reservation))));
      g.onMessage('*', () => {});
      rooms.push(g);
    }
    await until(() => state?.members.length === 3, 'Gruppe voll');
    rooms[0].send('open', { mode: 'curfew' });
    await until(() => seats.length === 3 && seats.every((s) => s.snap && s.roster.length), 'alle im Match');
    expect(new Set(seats.map((s) => s.room.roomId)).size).toBe(1);
    expect(new Set(seats.map((s) => me(s).squad)).size).toBe(1);
    const foe = await play(await user('Gegner'), { mode: 'curfew' });
    expect(foe.room.roomId).toBe(seats[0].room.roomId);
    expect(me(foe).squad).not.toBe(me(seats[0]).squad);
    // Einer wird infiziert: Er wechselt die Seite, bleibt aber im Trupp und in dessen Chat
    me(seats[1]).team = 2;
    seats[0].room.send(MSG.CHAT, { text: 'nur wir drei', team: true });
    await until(() => texts(seats[1]).concat(texts(seats[2])).filter((t) => t.includes('nur wir drei')).length === 2, 'Teamchat im Trupp');
    foe.room.send(MSG.CHAT, { text: 'hallo alle' });
    await until(() => texts(seats[0]).some((t) => t.includes('hallo alle')), 'Chat an alle');
    expect(texts(foe).some((t) => t.includes('nur wir drei'))).toBe(false);
    await bye(...seats, foe);
    await Promise.all(rooms.map((r) => r.leave(true)));
  });

  it('die Vorbereitung wartet, bis alle geladen haben', async () => {
    const a = await play(await user('Lader'), { mode: 'curfew', closed: true }, false);
    const { sim } = local(a.room.roomId);
    expect(sim.waiting).toBe(1);
    const left = sim.mode.roundInfo(null).timeLeft;
    await sleep(700);
    expect(Math.abs(sim.mode.roundInfo(null).timeLeft - left)).toBeLessThan(0.2);
    a.room.send(MSG.READY);
    await until(() => sim.waiting === 0, 'bereit');
    await until(() => sim.mode.roundInfo(null).timeLeft < left - 0.3, 'Uhr läuft');
    // Private Runde: taucht in keiner Suche auf
    expect((await api('/api/servers?mode=curfew', null)).body.servers).toEqual([]);
    await bye(a);
  });

  it('Verbindung weg: Bot vertritt den Platz, nach der Rückkehr spielt derselbe Mensch weiter', async () => {
    const a = await play(await user('Abriss'), { mode: 'curfew', closed: true });
    const room = local(a.room.roomId),
      p = me(a);
    p.stats.kills = 4;
    a.room.reconnection.enabled = false;
    const token = a.room.reconnectionToken;
    await a.room.leave(false);
    await until(() => p.bot && p.away, 'Bot vertritt');
    expect(p.alive).toBe(true);
    const back = seat(a.u, await sdk(a.u.token).reconnect(token));
    await until(() => !p.bot, 'wieder da');
    expect(p).toMatchObject({ name: a.u.name, stats: expect.objectContaining({ kills: 4 }) });
    back.room.send(MSG.RESYNC);
    await until(() => back.snap && back.infos.length, 'voller Stand');
    // Bewusst gegangen: Platz gehört wieder ganz dem Bot, das Konto ist frei
    const id = room.roomId;
    await bye(back);
    await until(() => !matchMaker.getLocalRoomById(id), 'leerer Raum schließt');
    expect(getContext().activeMatches.size).toBe(0);
  });

  it('Ergebnis: Fortschritt je Konto, Zusagen, nächste Nacht mit allen, die wollen; wer aussetzt, kann nachkommen', async () => {
    const a = await play(await user('Weiter1'), { mode: 'curfew' });
    const b = await play(await user('Weiter2'), { mode: 'curfew' });
    const room = local(a.room.roomId);
    const mode = room.sim.mode as CurfewMode;
    Object.assign(mode.stats(me(a).id), { crates: 3 });
    await until(() => a.tally.at(-1)?.crates === 3, 'eigene Zählung');
    expect(b.tally.at(-1)?.crates ?? 0).toBe(0);
    endNight(room);
    await until(() => a.results.length && b.results.length, 'Ergebnis');
    const r = a.results[0];
    expect(r.result.curfew.night).toBe(mode.night);
    expect(r.result.players.every((p: any) => p.userId === undefined)).toBe(true);
    expect(r.night.fame[0]).toEqual(['Nacht gespielt', 15]);
    expect(r.books.night.nights).toBe(1);
    expect((await api('/api/me', a.u.token)).body.books.night).toEqual(r.books.night);
    // a will weiter, b sieht sich noch das Ergebnis an
    await sleep(3100);
    a.room.send(MSG.AGAIN);
    await until(() => b.again.some((x) => x?.n === 1 && x.of === 2 && x.left > 0), 'Zusage sichtbar');
    expect(room.sim.mode).toBe(mode);
    (room as unknown as { crowd: { againAt: number } }).crowd.againAt -= 20_000; // Frist um
    await until(() => a.infos.length === 2, 'neue Nacht');
    const next = room.sim.mode as CurfewMode;
    expect(next).not.toBe(mode);
    expect(next.night).not.toBe(mode.night);
    expect(a.infos[1].matchId).not.toBe(a.infos[0].matchId);
    expect(me(a)).toMatchObject({ name: a.u.name, bot: false });
    expect(b.infos).toHaveLength(1);
    const n = b.snaps;
    await sleep(300);
    expect(b.snaps - n).toBeLessThan(2); // schaut nicht unbemerkt zu
    expect(getContext().activeMatches.has(b.u.id)).toBe(false);
    b.room.send(MSG.AGAIN);
    await until(() => b.infos.length === 2, 'nachgekommen');
    expect(me(b)).toMatchObject({ name: b.u.name, bot: false });
    expect(room.sim.players.size).toBe(12);
    await until(() => b.snaps > n + 5, 'bekommt wieder Stände');
    // Wollen beide, geht es ohne Frist weiter
    endNight(room);
    await until(() => a.results.length === 2 && b.results.length === 2, 'zweites Ergebnis');
    a.room.send(MSG.AGAIN);
    b.room.send(MSG.AGAIN);
    await until(() => a.infos.length === 3 && b.infos.length === 3, 'dritte Nacht', 6000);
    await bye(a, b);
  }, 40_000);

  it('wer erst nach dem Stromausfall auf den Platz eines Bots kommt, erntet dessen Nacht nicht', async () => {
    const a = await play(await user('Früh'), { mode: 'curfew' });
    const room = local(a.room.roomId);
    (room.sim.mode as CurfewMode).stage = 2;
    await (room as unknown as { updateMeta(f: boolean): Promise<void> }).updateMeta(true);
    expect((room.metadata as ServerMeta).open).toBe(false);
    const other = await play(await user('Neue'), { mode: 'curfew' });
    expect(other.room.roomId).not.toBe(room.roomId); // die Suche öffnet lieber eine frische Nacht
    await bye(other);
    const u = await user('Spät');
    const late = seat(u, await sdk(u.token).joinById(room.roomId));
    await until(() => late.snap, 'per Einladung geht es trotzdem');
    endNight(room);
    await until(() => late.results.length && a.results.length, 'Ergebnis');
    expect(late.results[0]).toMatchObject({ late: true });
    expect(late.results[0].night).toBeUndefined();
    expect(a.results[0].night).toBeDefined();
    await bye(a, late);
  });
});

describe('LETZTE SCHICHT online', () => {
  it('vier Plätze; Karte wählen, bereit melden, Ergebnis mit Schichtbuch; fünfte Person bekommt eine neue Schicht', async () => {
    const ss: Seat[] = [];
    for (let i = 0; i < 4; i++) ss.push(await play(await user(`Crew${i}`), { mode: 'shift' }));
    expect(new Set(ss.map((s) => s.room.roomId)).size).toBe(1);
    const room = local(ss[0].room.roomId),
      m = room.sim.mode as ShiftMode;
    expect(room.sim.players.size).toBe(4);
    expect([...room.sim.players.values()].some((p) => p.bot)).toBe(false);
    const u5 = await user('Fünf');
    await expect(sdk(u5.token).joinById(room.roomId)).rejects.toThrow();
    const five = await play(u5, { mode: 'shift' });
    expect(five.room.roomId).not.toBe(room.roomId);
    await bye(five);

    const mine = m.crew.get(me(ss[0]).id)!;
    ss[0].room.send(MSG.SHIFT, { pick: 1 });
    await until(() => mine.pick === 1 || mine.offer.length === 0, 'Karte gewählt');
    for (const s of ss) s.room.send(MSG.SHIFT, { pick: 0 });
    await sleep(150);
    for (const s of ss) s.room.send(MSG.SHIFT, { ready: true });
    await until(() => m.wave === 1, 'alle bereit: Welle 1 früher', 9000);
    // Unsinn richtet nichts an
    for (const x of [null, {}, { pick: 99 }, { pick: 'a' }, { vote: -3 }, { ready: 1 }]) ss[1].room.send(MSG.SHIFT, x as never);
    await sleep(100);

    for (const p of room.sim.players.values()) room.sim.killPlayer(p, null, 'sea', false, false, true);
    for (let k = 0; k < 64 * 40 && !(room as unknown as { ended: boolean }).ended; k++) room.sim.step();
    await until(() => ss.every((s) => s.results.length), 'Ergebnis');
    const r = ss[0].results[0];
    expect(r.result.shift).toMatchObject({ win: false, tier: 0 });
    expect(r.shift).toBeDefined();
    expect(r.books.shift.runs).toBe(1);
    await bye(...ss);
  }, 40_000);

  it('Schichtstufe: nur wer sie offen hat, darf sie wählen; der Client kann sie nicht erzwingen', async () => {
    const u = await user('Stufe');
    expect(await api('/api/play', u.token, { mode: 'shift', tier: 1 })).toMatchObject({ status: 409, body: { error: expect.stringContaining('verschlossen') as string } });
    const direct = seat(u, await sdk(u.token).create('shift', { tier: 2, secret: 'geraten' }));
    await until(() => direct.snap, 'Runde offen');
    expect((local(direct.room.roomId).sim.mode as ShiftMode).tier).toBe(0);
    await bye(direct);
    const { store } = getContext();
    await store.settle(u.id, 'gewonnen', { mode: 'shift', res: { win: true, wave: 10, tier: 0, time: 900, crew: [[1, 'x', 0, 9, 9, 0, 0, 1]], bosses: 2, storms: 0, tasks: 0 }, id: 1, up: [] }, null);
    const s = await play(u, { mode: 'shift', tier: 1 });
    expect((local(s.room.roomId).sim.mode as ShiftMode).tier).toBe(1);
    // Ein Neuling sucht Stufe 0 und landet nicht in der schweren Schicht
    const n = await play(await user('Neuling'), { mode: 'shift' });
    expect(n.room.roomId).not.toBe(s.room.roomId);
    await bye(s, n);
  });

  it('nächste Schicht: nur die Gruppenleiterin wählt die Stufe, nur eine offene, und die gilt für alle', async () => {
    const [lead, mate] = [await user('Leitung'), await user('Kollege')];
    const { store } = getContext();
    await store.settle(lead.id, 'offen1', { mode: 'shift', res: { win: true, wave: 10, tier: 0, time: 900, crew: [[1, 'x', 0, 9, 9, 0, 0, 1]], bosses: 2, storms: 0, tasks: 0 }, id: 1, up: [] }, null);
    const seats = new Map<string, Seat>();
    const rooms: Room[] = [];
    let state: GroupState | undefined;
    for (const u of [lead, mate]) {
      const g: Room = rooms.length ? await sdk(u.token).joinById(rooms[0].roomId) : await sdk(u.token).create('group');
      g.onMessage('group', (x: GroupState) => (state = x));
      // Der Kollege ist immer zuerst im Match
      g.onMessage('match', async (m: { reservation: any }) => {
        if (u === lead) await until(() => seats.get(mate.id), 'Kollege zuerst');
        seats.set(u.id, seat(u, await sdk(u.token).consumeSeatReservation(m.reservation)));
      });
      g.onMessage('*', () => {});
      rooms.push(g);
    }
    await until(() => state?.members.length === 2, 'Gruppe voll');
    rooms[0].send('open', { mode: 'shift', closed: true });
    await until(() => seats.size === 2 && [...seats.values()].every((s) => s.snap), 'beide im Match');
    const [a, b] = [seats.get(lead.id)!, seats.get(mate.id)!];
    expect(a.room.roomId).toBe(b.room.roomId);
    const room = local(a.room.roomId);
    for (const p of room.sim.players.values()) room.sim.killPlayer(p, null, 'sea', false, false, true);
    for (let k = 0; k < 64 * 40 && !(room as unknown as { ended: boolean }).ended; k++) room.sim.step();
    await until(() => a.again.at(-1) && b.again.at(-1), 'Stand der Zusagen');
    expect(a.again.at(-1)).toMatchObject({ tier: 0, lead: lead.name, me: true });
    expect(b.again.at(-1)).toMatchObject({ tier: 0, lead: lead.name });
    expect(b.again.at(-1)!.me).toBeUndefined();
    // Verschlossen, Unsinn oder nicht zuständig: bleibt Stufe 0
    a.room.send(MSG.AGAIN, { tier: 2, go: false });
    b.room.send(MSG.AGAIN, { tier: 1, go: false });
    await sleep(500);
    a.room.send(MSG.AGAIN, { tier: 'x', go: false });
    await sleep(500);
    expect(b.again.at(-1)).toMatchObject({ tier: 0, n: 0 });
    a.room.send(MSG.AGAIN, { tier: 1, go: false });
    await until(() => b.again.at(-1)?.tier === 1, 'neue Stufe für alle sichtbar');
    expect(b.again.at(-1)!.n).toBe(0); // die Wahl ist noch keine Zusage
    await sleep(2000);
    for (const s of [a, b]) s.room.send(MSG.AGAIN, {});
    await until(() => a.infos.length === 2 && b.infos.length === 2, 'nächste Schicht', 6000);
    expect((room.sim.mode as ShiftMode).tier).toBe(1);
    await bye(a, b);
    await Promise.all(rooms.map((r) => r.leave(true)));
  }, 40_000);

  it('Werkzeug und Stufe über die API, nur mit Anmeldung und nur Erlaubtes', async () => {
    const u = await user('Buch');
    expect((await api('/api/books', null, { tier: 0 })).status).toBe(401);
    expect((await api('/api/books', u.token, { tier: 'x' })).status).toBe(400);
    expect((await api('/api/books', u.token, { tier: 2 })).body.books.shift.tier).toBe(0);
    expect((await api('/api/books', u.token, { swap: 0 })).body.books.night.swap).toBe(false);
  });
});
