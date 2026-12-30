/** Gruppen: Beitritt per Code, Leiter-Rechte, gemeinsame Ranked-Suche und gemeinsamer Start offener Modi (echter Server). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { GROUP_MAX, MSG, RosterReader, type GroupState, type RosterEntry, type WireRoster } from '@strike/shared';
import { createGameServer } from '../src/app';
import { getContext } from '../src/ctx';
import { MemoryStore } from '../src/store';

const PORT = 24000 + Math.floor(Math.random() * 2000);
const URL = `http://127.0.0.1:${PORT}`;
/** poolServer.test.ts und poolGroup.test.ts lassen dieselben Tests noch einmal mit Matches in Arbeitsprozessen laufen */
const WORKERS = (globalThis as { STRIKE_WORKERS?: number }).STRIKE_WORKERS;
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
async function user(name: string, guest = false): Promise<{ name: string; token: string }> {
  const r = await fetch(`${URL}/api/auth/${guest ? 'guest' : 'register'}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(guest ? { name } : { name: `${name}${++n}`, password: 'passwort123' }),
  });
  const d = (await r.json()) as { token: string; user: { name: string } };
  return { name: d.user.name, token: d.token };
}

interface InGroup {
  room: Room;
  state?: GroupState;
  notes: string[];
  tickets: string[];
  match: Room[];
  roster?: RosterEntry[];
  kicked?: boolean;
  token: string;
  /** folgt nach der Nachricht „queue“ von selbst in die Warteschlange */
  queue?: Room;
  queueMsgs: any[];
}
/** wie der Web-Client: folgt Reservierungen und Ranked-Scheinen */
function watch(room: Room, token: string): InGroup {
  const g: InGroup = { room, notes: [], tickets: [], match: [], token, queueMsgs: [] };
  const enter = async (reservation: any) => {
    const r = await sdk(token).consumeSeatReservation(reservation);
    const reader = new RosterReader();
    r.onMessage(MSG.ROSTER, (m: WireRoster) => (g.roster = reader.read(m) ?? g.roster));
    r.onMessage('*', () => {});
    g.match.push(r);
  };
  room.onMessage('group', (s: GroupState) => (g.state = s));
  room.onMessage('note', (m: { text: string }) => g.notes.push(m.text));
  room.onMessage('kicked', () => (g.kicked = true));
  room.onMessage('match', (m: { reservation: any }) => void enter(m.reservation));
  room.onMessage('queue', async (m: { ticket: string }) => {
    g.tickets.push(m.ticket);
    const q = await sdk(token).joinOrCreate('ranked_queue', { ticket: m.ticket });
    g.queue = q;
    for (const t of ['queued', 'status', 'ready_status', 'ready_failed']) q.onMessage(t, (x: unknown) => g.queueMsgs.push([t, x]));
    q.onMessage('ready_check', () => {
      g.queueMsgs.push(['ready_check']);
      q.send('accept');
    });
    q.onMessage('match', (x: { reservation: any }) => void enter(x.reservation));
  });
  return g;
}
async function party(...us: { token: string }[]): Promise<InGroup[]> {
  const first = watch(await sdk(us[0].token).create('group', {}), us[0].token);
  await until(() => first.state, 3000, 'Gruppenstand');
  const out = [first];
  for (const u of us.slice(1)) out.push(watch(await sdk(u.token).joinById(first.room.roomId, {}), u.token));
  await until(() => out.every((g) => g.state?.members.length === us.length), 3000, 'alle in der Gruppe');
  return out;
}
const leaveAll = (gs: InGroup[]) => Promise.all(gs.flatMap((g) => [...g.match, g.room]).map((r) => r.leave(true).catch(() => {})));
const teamIn = (g: InGroup, name: string) => g.roster?.find((e) => e.name === name)?.team;

beforeAll(async () => {
  server = createGameServer({ store: new MemoryStore(), authBurst: 1000, workers: WORKERS, context: { rankedTeamSize: 2, readyCheckSec: 3, reconnectRanked: 1, reconnectCasual: 1, noShowSec: 600, groupReconnect: 1 } }).server;
  await server.listen(PORT, '127.0.0.1');
}, 60_000); // Arbeitsprozesse brauchen beim Start auf ausgelasteten Rechnern länger als die üblichen 10 s
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('Gruppe', () => {
  it('Beitritt per Code; der Stand nennt Namen, Leiter und keine Konto-IDs', async () => {
    const [a, b] = [await user('Anna'), await user('Berta', true)];
    const g = await party(a, b);
    expect(g[0].room.roomId).toMatch(/^[A-HJ-KM-NP-Z2-9]{6}$/);
    expect(g[1].state!.code).toBe(g[0].room.roomId);
    expect(g[1].state!.members.map((m) => [m.name, m.guest])).toEqual([[a.name, false], [b.name, true]]);
    expect(g[1].state!.leader).toBe(g[0].state!.you);
    expect(Object.keys(g[0].state!.members[0]).sort()).toEqual(['guest', 'id', 'name', 'online', 'playing', 'rank']);
    await expect(sdk(a.token).joinById('ZZZZZZ', {})).rejects.toThrow();
    // Gruppen tauchen in keiner öffentlichen Suche auf: „irgendeine Gruppe“ gibt es nicht
    await expect(sdk((await user('Fremd')).token).join('group', {})).rejects.toThrow();
    await leaveAll(g);
  });

  it('höchstens fünf Spieler; der Leiter kann entfernen und den Vorsitz abgeben, andere nicht', async () => {
    const us = await Promise.all(Array.from({ length: GROUP_MAX }, (_, i) => user(`Voll${i}x`)));
    const g = await party(...us);
    await expect(sdk((await user('Sechs')).token).joinById(g[0].room.roomId, {})).rejects.toThrow(/voll/);
    const id = (i: number) => g[i].state!.you;
    g[1].room.send('kick', { id: id(2) });
    await until(() => g[1].notes.some((t) => /Gruppenleiter/.test(t)), 3000, 'Hinweis nur Leiter');
    expect(g[0].state!.members).toHaveLength(5);
    g[0].room.send('kick', { id: id(2) });
    await until(() => g[2].kicked && g[0].state!.members.length === 4, 3000, 'entfernt');
    g[0].room.send('promote', { id: id(1) });
    await until(() => g[3].state!.leader === id(1), 3000, 'neuer Leiter');
    // Geht der Leiter, rückt jemand nach
    await g[1].room.leave(true);
    await until(() => g[3].state!.members.length === 3 && g[3].state!.leader !== id(1), 3000, 'Nachfolger');
    await leaveAll([g[0], g[3], g[4]]);
  });

  it('Verbindungsabbruch: Platz bleibt kurz frei, danach geht die Gruppe ohne ihn weiter', async () => {
    const g = await party(await user('Halt'), await user('Weg'));
    g[1].room.reconnection.enabled = false;
    await g[1].room.leave(false);
    await until(() => g[0].state!.members[1]?.online === false, 3000, 'offline sichtbar');
    g[0].room.send('open', { mode: 'casual' });
    await until(() => g[0].notes.some((t) => /nicht verbunden/.test(t)), 3000, 'Start wartet auf alle');
    await until(() => g[0].state!.members.length === 1, 4000, 'entfernt nach Frist');
    await leaveAll([g[0]]);
  });

  it('Unranked: alle landen im selben Match und im selben Team, auch wenn dort schon jemand spielt', async () => {
    const solo = await user('Allein');
    const other = await sdk(solo.token).joinOrCreate('casual', { mapId: 'neon' });
    other.onMessage('*', () => {});
    const us = await Promise.all([1, 2, 3, 4].map((i) => user(`Team${i}x`, i > 2)));
    const g = await party(...us);
    g[2].room.send('open', { mode: 'casual', mapId: 'neon' });
    await until(() => g[2].notes.length, 3000, 'nur Leiter startet');
    g[0].room.send('open', { mode: 'casual', mapId: 'neon' });
    await until(() => g.every((x) => x.match.length === 1), 5000, 'alle im Match');
    expect(new Set(g.map((x) => x.match[0].roomId))).toEqual(new Set([other.roomId]));
    await until(() => us.every((u) => teamIn(g[0], u.name)), 4000, 'alle in der Spielerliste');
    expect(new Set(us.map((u) => teamIn(g[0], u.name))).size).toBe(1);
    expect(teamIn(g[0], solo.name)).not.toBe(teamIn(g[0], us[0].name));
    await until(() => g[0].state!.members.every((m) => m.playing), 3000, 'Stand „im Match“');
    await other.leave(true);
    await leaveAll(g);
  });

  it('Zombie Escape: Der Leiter tritt einem Server bei und holt die Gruppe nach', async () => {
    const g = await party(await user('Zehn'), await user('Elf'));
    const ze = await sdk(g[0].token).create('zombie', { serverName: 'Privat', private: true });
    ze.onMessage('*', () => {});
    g[0].room.send('bring');
    await until(() => g[1].match.length === 1, 4000, 'nachgeholt');
    expect(g[1].match[0].roomId).toBe(ze.roomId);
    await ze.leave(true);
    await leaveAll(g);
  });

  it('LETZTE SCHICHT: geschlossene Runde nur für die Gruppe, der Rest sind Bots; die Stufe muss der Leiter offen haben', async () => {
    const [a, b] = [await user('Boss', true), await user('Hand', true)];
    const g = await party(a, b);
    g[0].room.send('open', { mode: 'shift', tier: 2, closed: true });
    await until(() => g[0].notes.some((t) => /verschlossen/.test(t)), 5000, 'Stufe verschlossen');
    g[0].room.send('open', { mode: 'shift', closed: true });
    await until(() => g.every((x) => x.match.length && x.roster?.length), 10_000, 'beide im Match');
    expect(g[0].match[0].roomId).toBe(g[1].match[0].roomId);
    await until(() => g[0].roster!.filter((e) => !e.bot).length === 2, 5000, 'beide sitzen');
    expect(g[0].roster!.map((e) => e.name).filter((x) => !x.startsWith('BOT ')).sort()).toEqual([a.name, b.name].sort());
    expect(g[0].roster).toHaveLength(4);
    // Die Suche eines Fremden führt nicht hierher
    const c = await user('Extern', true);
    const r = await fetch(`${URL}/api/play`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.token}` }, body: JSON.stringify({ mode: 'shift' }) });
    const { reservation } = (await r.json()) as { reservation: any };
    const own = await sdk(c.token).consumeSeatReservation(reservation);
    expect(own.roomId).not.toBe(g[0].match[0].roomId);
    await own.leave(true);
    await leaveAll(g);
  }, 30_000);

  it('Ranked: Gruppe gegen zwei Einzelspieler, die Gruppe bleibt zusammen', async () => {
    const us = await Promise.all([user('Rot'), user('Blau'), user('Solo'), user('Mono')]);
    const g = await party(us[0], us[1]);
    // Zwei Einzelne warten schon: ohne die Gruppe reicht es nicht
    const solos = await Promise.all(us.slice(2).map((u) => sdk(u.token).joinOrCreate('ranked_queue')));
    const rooms: Room[] = [];
    solos.forEach((q, i) => {
      q.onMessage('ready_check', () => q.send('accept'));
      q.onMessage('match', async (m: { reservation: any }) => {
        const r = await sdk(us[2 + i].token).consumeSeatReservation(m.reservation);
        r.onMessage('*', () => {});
        rooms.push(r);
      });
      q.onMessage('*', () => {});
    });
    g[0].room.send('ranked');
    await until(() => g[1].state!.searching, 3000, 'Suche läuft für alle sichtbar');
    await until(() => g.every((x) => x.match.length) && rooms.length === 2, 8000, 'Match');
    await until(() => us.every((u) => teamIn(g[0], u.name)), 4000, 'Spielerliste');
    expect(teamIn(g[0], us[0].name)).toBe(teamIn(g[0], us[1].name));
    expect(teamIn(g[0], us[2].name)).toBe(teamIn(g[0], us[3].name));
    expect(teamIn(g[0], us[0].name)).not.toBe(teamIn(g[0], us[2].name));
    await until(() => !g[1].state!.searching, 3000, 'Suche beendet');
    expect(getContext().tickets.size).toBe(0);
    await leaveAll([...g]);
    await Promise.all(rooms.map((r) => r.leave(true)));
  });

  it('Ranked: Gäste, Gesperrte und zu große Gruppen starten nicht; ein fremder Schein gilt nicht', async () => {
    const [a, b, c] = [await user('Fest'), await user('Gast', true), await user('Dritt')];
    const g = await party(a, b);
    g[0].room.send('ranked');
    await until(() => g[1].notes.some((t) => t.startsWith(b.name) && /registriertes Konto/.test(t)), 3000, 'Grund mit Name');
    expect(g[0].tickets).toHaveLength(0);
    await leaveAll(g);
    const big = await party(a, c, await user('Viert'));
    big[0].room.send('ranked');
    await until(() => big[0].notes.some((t) => /höchstens 2/.test(t)), 3000, 'zu groß');
    await leaveAll(big);
    const h = await party(a, c);
    h[0].room.send('ranked');
    const id = await until(() => h[0].tickets[0], 3000, 'Schein');
    await expect(sdk((await user('Dieb')).token).joinOrCreate('ranked_queue', { ticket: id })).rejects.toThrow(/nicht mehr aktiv/);
    // Bricht einer ab, endet die Suche für alle
    await until(() => h.every((x) => x.queue), 3000, 'beide in der Warteschlange');
    h[1].room.send('stop');
    await until(() => h.every((x) => x.queueMsgs.some((m) => m[0] === 'ready_failed' && m[1].out)), 3000, 'Suche für alle beendet');
    await until(() => !h[0].state!.searching, 3000, 'Stand');
    expect(getContext().tickets.size).toBe(0);
    await leaveAll(h);
  });

  it('Ready-Check: Nimmt ein Mitglied nicht an, fliegt die Gruppe aus der Suche, gesperrt wird nur dieses', async () => {
    const [a, b, x, y] = await Promise.all(['Ja', 'Nein', 'Xen', 'Yps'].map((s) => user(`${s}__`)));
    const [g, h] = [await party(a, b), await party(x, y)];
    g[1].room.send('stop'); // ohne laufende Suche folgenlos
    h[0].room.send('ranked');
    await until(() => h.every((m) => m.queue), 3000, 'Gegner warten');
    // b nimmt nicht an: Nachricht abfangen, bevor der Helfer annimmt
    g[0].room.send('ranked');
    const q = await until(() => g[1].queue, 3000, 'b in der Warteschlange');
    q.onMessage('ready_check', () => q.send('decline'));
    (q as any).onMessageHandlers.events.ready_check.splice(0, 1);
    await until(() => g[0].queueMsgs.some((m) => m[0] === 'ready_failed' && m[1].out), 8000, 'Gruppe raus');
    expect(getContext().dodges.until((await getContext().auth.userFromToken(b.token))!.id)).toBeGreaterThan(Date.now());
    expect(getContext().dodges.until((await getContext().auth.userFromToken(a.token))!.id)).toBe(0);
    // Die unbeteiligte Gruppe sucht weiter
    expect(h[0].state!.searching).toBe(true);
    await leaveAll([...g, ...h]);
  });
});
