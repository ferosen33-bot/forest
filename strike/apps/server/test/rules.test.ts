/** Match-Regeln am echten Server: Untätige, Rauswurf, Aufgeben, taktische Auszeit. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { BTN, type BombMode, MSG, RosterReader, SnapReader, unpackEvents, type RosterEntry, type SimEvent, type Snapshot, type VoteState, type WireEvent, type WireRoster, type WireSnap } from '@strike/shared';
import { matchMaker } from '@colyseus/core';
import type { MatchRoom } from '../src/rooms/MatchRoom';
import { createGameServer } from '../src/app';
import { MemoryStore } from '../src/store';

const PORT = 27000 + Math.floor(Math.random() * 2000);
const URL = `http://127.0.0.1:${PORT}`;
const store = new MemoryStore();
let server: ReturnType<typeof createGameServer>['server'];
async function until<T>(fn: () => T | undefined | null | false, ms = 8000, label = 'Bedingung'): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`Timeout: ${label}`);
    await new Promise((r) => setTimeout(r, 25));
  }
}
const sdk = (token: string) => {
  const c = new Client(URL);
  c.auth.token = token;
  return c;
};
let n = 0;
async function user(name: string) {
  const r = await fetch(`${URL}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: `${name}${++n}`, password: 'passwort123' }) });
  const d = (await r.json()) as { token: string; user: { id: string; name: string } };
  return { ...d.user, token: d.token };
}
interface P {
  room: Room;
  you?: number;
  snap?: Snapshot;
  roster?: RosterEntry[];
  vote?: VoteState;
  events: SimEvent[];
  idle: number[];
  left?: [number, string?];
  result?: any;
  /** drückt Tasten bzw. schickt nur leere Befehle */
  play: 'move' | 'idle' | 'none';
  team: () => number | undefined;
}
function track(room: Room, play: P['play'] = 'move'): P {
  const p: P = { room, events: [], idle: [], play, team: () => p.roster?.find((r) => r.id === p.you)?.team };
  const reader = new SnapReader(),
    roster = new RosterReader();
  let seq = 0;
  room.onMessage(MSG.SNAP, (m: WireSnap) => {
    p.snap = reader.read(m) ?? p.snap;
    if (p.play === 'none') return void room.send(MSG.ALIVE);
    room.send(MSG.CMD, [{ seq: ++seq, buttons: p.play === 'move' ? BTN.CROUCH : 0, yaw: 0, pitch: 0, viewTick: p.snap?.t ?? 0, sw: 0 }]);
  });
  room.onMessage(MSG.INFO, (m: { you: number }) => (p.you = m.you));
  room.onMessage(MSG.ROSTER, (m: WireRoster) => (p.roster = roster.read(m) ?? p.roster));
  room.onMessage(MSG.EVENTS, (m: WireEvent[]) => p.events.push(...unpackEvents(m)));
  room.onMessage(MSG.VOTE, (m: VoteState) => (p.vote = m));
  room.onMessage(MSG.IDLE, (m: { left: number }) => p.idle.push(m.left));
  room.onMessage(MSG.RESULT, (m: any) => (p.result = m));
  room.onMessage('*', () => {});
  room.onLeave((code, reason) => (p.left = [code, reason]));
  return p;
}
const said = (p: P, re: RegExp) => p.events.some((e) => e.e === 'msg' && re.test(e.text));
const local = (id: string) => matchMaker.getLocalRoomById(id) as unknown as MatchRoom;

/** n gegen n im Ranked, bis alle im Match sind */
async function ranked(us: { token: string }[], play: P['play'][] = []): Promise<P[]> {
  const out: P[] = [];
  await Promise.all(
    us.map(async (u, i) => {
      const q = await sdk(u.token).joinOrCreate('ranked_queue');
      q.onMessage('ready_check', () => q.send('accept'));
      q.onMessage('match', async (m: { reservation: any }) => void (out[i] = track(await sdk(u.token).consumeSeatReservation(m.reservation), play[i])));
      q.onMessage('*', () => {});
    }),
  );
  await until(() => us.every((_, i) => out[i]?.snap?.me && out[i].roster?.length === us.length), 8000, 'alle im Ranked-Match');
  return out;
}

beforeAll(async () => {
  server = createGameServer({ store, authBurst: 1000, context: { rankedTeamSize: 2, readyCheckSec: 3, reconnectRanked: 1, reconnectCasual: 1, noShowSec: 600, idleMax: 32, idleMaxLoading: 60 } }).server;
  await server.listen(PORT, '127.0.0.1');
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('Rauswurf im Unranked', () => {
  it('drei im Team: zwei Stimmen genügen, der Platz geht an einen Bot, Rückkehr ist gesperrt', async () => {
    const us = [await user('Eins'), await user('Zwei'), await user('Drei')];
    const ps: P[] = [];
    for (const u of us) {
      const room = ps[0] ? await sdk(u.token).joinById(ps[0].room.roomId) : await sdk(u.token).create('casual', { mapId: 'neon' });
      ps.push(track(room));
      room.send(MSG.TEAM, { team: 1 });
    }
    await until(() => ps[0].roster?.filter((r) => !r.bot && r.team === 1).length === 3, 4000, 'alle drei bei den Angreifern');
    const idOf = (i: number) => ps[0].roster!.find((r) => r.name === us[i].name)!.id;
    ps[1].room.send(MSG.VOTE, { call: 'surrender' });
    await until(() => said(ps[1], /nur im Ranked/), 3000, 'Aufgeben abgelehnt');
    ps[1].room.send(MSG.VOTE, { call: 'kick', target: 4711 });
    await until(() => said(ps[1], /gibt es in deinem Team nicht/), 3000, 'falsches Ziel');
    ps[0].room.send(MSG.VOTE, { call: 'kick', target: idOf(2) });
    await until(() => ps.every((p) => p.vote?.kind === 'kick'), 3000, 'alle sehen die Abstimmung');
    expect(ps[2].vote).toMatchObject({ target: us[2].name, by: us[0].name, can: false, yes: 1, need: 2 });
    expect(ps[0].vote!.can).toBe(false);
    ps[2].room.send(MSG.VOTE, { yes: false }); // zählt nicht
    ps[1].room.send(MSG.VOTE, { yes: true });
    await until(() => ps[1].vote?.result === 'passed' && ps[2].left, 3000, 'rausgeworfen');
    expect(ps[2].left![1]).toMatch(/gewählt/);
    await until(() => ps[0].roster!.filter((r) => r.team === 1 && r.bot).length === 3, 4000, 'Bot rückt nach');
    await expect(sdk(us[2].token).joinById(ps[0].room.roomId)).rejects.toThrow(/gewählt/);
    // direkt noch eine: Der Antragsteller muss warten
    ps[0].room.send(MSG.VOTE, { call: 'kick', target: idOf(1) });
    await until(() => said(ps[0], /zu wenige|erst in/), 3000, 'zu zweit kein Rauswurf');
    await Promise.all(ps.slice(0, 2).map((p) => p.room.leave(true)));
  });
});

describe('Ranked', () => {
  it('Auszeit in der Kaufphase, Aufgeben einstimmig mit gewertetem Ergebnis ohne Sperre', async () => {
    const us = await Promise.all(['Ta', 'Tb', 'Tc', 'Td'].map(user));
    const ps = await ranked(us);
    const [a, b] = [1, 2].map((t) => ps.filter((p) => p.team() === t));
    a[0].room.send(MSG.VOTE, { call: 'timeout' });
    await until(() => said(a[0], /keine Runde/), 3000, 'im Aufwärmen nicht');
    a[0].room.send(MSG.VOTE, { call: 'surrender' });
    await until(() => said(a[0], /noch nicht begonnen/), 3000, 'im Aufwärmen nicht');
    await until(() => ps[0].snap!.r.phase === 'freeze', 15_000, 'erste Kaufphase');
    const before = ps[0].snap!.r.timeLeft;
    a[0].room.send(MSG.VOTE, { call: 'timeout' });
    await until(() => a[1].vote?.kind === 'timeout', 3000, 'Mitspieler gefragt');
    expect(b[0].vote).toBeUndefined(); // der Gegner sieht die Abstimmung nicht
    a[1].room.send(MSG.VOTE, { yes: true });
    await until(() => ps[0].snap!.r.pause === 1, 3000, 'Auszeit läuft');
    expect(ps[0].snap!.r.timeLeft).toBeGreaterThan(before + 25);
    expect(ps[0].snap!.r.timeouts).toEqual([1, 2]);
    b[0].room.send(MSG.VOTE, { call: 'surrender' });
    await until(() => said(b[0], /erst nach 5/), 3000, 'zu früh');
    // Spielstand vorspulen: fünf Runden gespielt
    (local(ps[0].room.roomId).sim.mode as BombMode).score = { 1: 3, 2: 2 };
    b[0].room.send(MSG.VOTE, { call: 'surrender' });
    await until(() => b[1].vote?.kind === 'surrender', 3000, 'Aufgeben beantragt');
    b[1].room.send(MSG.VOTE, { yes: true });
    await until(() => ps.every((p) => p.result), 4000, 'Ergebnis');
    expect(ps[0].result.result.winner).toBe(1);
    expect(ps[0].result.result.players.every((p: any) => !p.abandoned)).toBe(true);
    for (const u of us) expect(await store.getPenalty(u.id)).toBeNull();
    await Promise.all(ps.map((p) => p.room.leave(true)));
  });

  it('Untätig: Warnung, dann Rauswurf mit Sperre; wer sich bewegt, bleibt', async () => {
    const us = await Promise.all(['Ua', 'Ub', 'Uc', 'Ud'].map(user));
    const ps = await ranked(us, ['idle', 'move', 'move', 'move']);
    const sim = local(ps[0].room.roomId).sim;
    const mode = sim.mode as BombMode;
    const [me, other] = us.map((u) => [...sim.players.values()].find((p) => p.name === u.name)!);
    mode.phaseEnd = 0; // Aufwärmen überspringen
    await until(() => ps[0].snap!.r.phase === 'freeze', 4000, 'Kaufphase');
    expect(me.idle).toBe(0); // zählt erst, wenn gespielt wird
    mode.phaseEnd = 0;
    await until(() => ps[0].snap!.r.phase === 'live', 4000, 'Runde läuft');
    // Hinter dem Ladebildschirm schickt die Seite schon leere Befehle: bis zur ersten echten Eingabe gilt die längere Frist
    me.idle = 40;
    await new Promise((res) => setTimeout(res, 2200));
    expect(ps[0].left).toBeUndefined();
    expect(me.acted).toBe(false);
    ps[0].play = 'move';
    await until(() => me.acted && me.idle < 0.5, 3000, 'erste Eingabe stellt die Uhr zurück');
    ps[0].play = 'idle';
    await until(() => ps[0].idle.at(-1) === 0, 3000, 'Warnung verschwindet');
    ps[0].idle.length = 0;
    await until(() => ps[0].idle.length, 6000, 'Warnung');
    expect(ps[0].idle[0]).toBeGreaterThan(25);
    // Wer schreibt oder abstimmt, ist da
    me.idle = 20;
    ps[0].room.send(MSG.CHAT, { text: 'bin da' });
    await until(() => me.idle < 5, 3000, 'Chat zählt als Lebenszeichen');
    expect(other.idle).toBeLessThan(0.5);
    me.idle = 31;
    await until(() => ps[0].left, 5000, 'entfernt');
    expect(ps[0].left![1]).toMatch(/untätig/);
    await until(() => said(ps[1], /Untätigkeit/), 3000, 'Mitspieler sehen den Grund');
    await new Promise((r) => setTimeout(r, 300));
    expect((await store.getPenalty(us[0].id))?.reason).toMatch(/untätig/);
    expect(ps[1].left).toBeUndefined();
    // Das Team darf nun vorzeitig aufgeben, weil jemand fehlt
    const mate = ps.find((p) => p !== ps[0] && p.team() === me.team)!;
    mate.room.send(MSG.VOTE, { call: 'surrender' });
    await until(() => ps.slice(1).every((p) => p.result), 4000, 'aufgegeben');
    await Promise.all(ps.slice(1).map((p) => p.room.leave(true)));
  });
});
