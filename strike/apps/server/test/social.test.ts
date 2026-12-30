/** Freundesliste auf dem echten Server: Anfragen, Status nur für Freunde, Einladungen in die Gruppe, direkt mitspielen, Grenzen, Konto weg. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { MSG, type FriendEntry, type GroupState, type SocialInvite, type SocialState } from '@strike/shared';
import { createGameServer } from '../src/app';
import { relate } from '../src/friends';
import { getContext } from '../src/ctx';
import { MemoryStore } from '../src/store';
import { friendScenario } from './friendScenario';

const PORT = 26000 + Math.floor(Math.random() * 1500);
const URL = `http://127.0.0.1:${PORT}`;
/** poolSocial.test.ts lässt dieselben Tests noch einmal mit Matches in Arbeitsprozessen laufen */
const WORKERS = (globalThis as { STRIKE_WORKERS?: number }).STRIKE_WORKERS;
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
async function api(path: string, token: string, body?: unknown) {
  const r = await fetch(`${URL}/api${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: (await r.json()) as any };
}
const sdk = (token: string) => {
  const c = new Client(URL);
  c.auth.token = token;
  return c;
};

interface Page {
  name: string;
  token: string;
  social?: Room;
  friends: FriendEntry[];
  /** wie oft ein neuer Stand kam */
  pushes: number;
  invites: SocialInvite[];
  left?: number;
}
let n = 0;
async function account(name: string, guest = false): Promise<Page> {
  const { body } = await api(`/auth/${guest ? 'guest' : 'register'}`, '', { name: guest ? name : `${name}${++n}`, password: 'passwort123' });
  return { name: body.user.name, token: body.token, friends: [], pushes: 0, invites: [] };
}
/** Seite öffnen: Leitung zur Freundesliste */
async function open(p: Page): Promise<Page> {
  const r = await sdk(p.token).joinOrCreate('social', {});
  r.reconnection.enabled = false;
  r.onMessage('friends', (s: SocialState) => {
    p.friends = s.friends;
    p.pushes++;
  });
  r.onMessage('invite', (i: SocialInvite) => p.invites.push(i));
  r.onLeave((c) => (p.left = c || 1));
  p.social = r;
  await until(() => p.pushes, 'erster Stand');
  return p;
}
const row = (p: Page, other: Page) => p.friends.find((f) => f.name === other.name);
const edit = (p: Page, body: unknown) => api('/friends', p.token, body);
async function befriend(a: Page, b: Page) {
  expect((await edit(a, { ask: b.name })).status).toBe(200);
  const id = ((await api('/friends', b.token)).body as SocialState).friends.find((f) => f.name === a.name)!.id;
  expect((await edit(b, { accept: id })).status).toBe(200);
}
/** Zwei Freunde mit offener Seite */
async function pair(x = 'Paula', y = 'Quirin') {
  const [a, b] = [await account(x), await account(y)];
  await befriend(a, b);
  await Promise.all([open(a), open(b)]);
  await until(() => row(a, b)?.online && row(b, a)?.online, 'beide online');
  return [a, b] as const;
}
async function enter(p: Page, reservation: any) {
  const r = await sdk(p.token).consumeSeatReservation(reservation);
  r.onMessage(MSG.INFO, () => r.send(MSG.READY));
  r.onMessage('*', () => {});
  return r;
}
async function play(p: Page, wish: Record<string, unknown>) {
  const r = await api('/play', p.token, wish);
  if (r.status !== 200) throw new Error(r.body.error);
  return enter(p, r.body.reservation);
}
interface InGroup {
  room: Room;
  state?: GroupState;
  notes: string[];
  match: Room[];
}
function watch(p: Page, room: Room): InGroup {
  const g: InGroup = { room, notes: [], match: [] };
  room.onMessage('group', (s: GroupState) => (g.state = s));
  room.onMessage('note', (m: { text: string }) => g.notes.push(m.text));
  room.onMessage('match', async (m: { reservation: any }) => void g.match.push(await enter(p, m.reservation)));
  room.onMessage('*', () => {});
  return g;
}
const bye = (...rs: (Room | undefined)[]) => Promise.all(rs.map((r) => r?.leave(true).catch(() => {})));

beforeAll(async () => {
  ({ server } = createGameServer({ store: new MemoryStore(), authBurst: 1000, workers: WORKERS, context: { rankedTeamSize: 1, readyCheckSec: 3, reconnectCasual: 1, reconnectRanked: 1 } }));
  await server.listen(PORT, '127.0.0.1');
}, 60_000);
afterAll(async () => {
  await server.gracefullyShutdown(false).catch(() => {});
});

describe('Regeln der Freundesliste', () => {
  it('im Speicher: anfragen, annehmen, entfernen, blockieren, Grenzen, Auskunft, Löschen', () => friendScenario(new MemoryStore(), 'Mem'));
  it('volle Listen verraten nicht, woran es liegt', () => {
    const voll = { friend: 100 };
    expect(relate(undefined, undefined, 'ask', voll, {})).toEqual({ error: 'Deine Freundesliste ist voll (100)' });
    const other = relate(undefined, undefined, 'ask', {}, voll);
    expect(other).toEqual(relate(undefined, undefined, 'ask', {}, { in: 50 }));
    expect(other).toEqual(relate(undefined, 'blocked', 'ask', {}, {}));
    expect(relate(undefined, undefined, 'block', { blocked: 200 }, {})).toEqual({ error: 'Deine Sperrliste ist voll' });
  });
});

describe('Freundesliste online', () => {
  it('Anfrage und Antwort kommen sofort auf der anderen Seite an; der Stand nennt keine Konto-IDs', async () => {
    const [a, b] = [await open(await account('Anna')), await open(await account('Ben'))];
    expect(a.friends).toEqual([]);
    const r = await edit(a, { ask: ` ${b.name.toUpperCase()} ` }); // Groß-/Kleinschreibung ist egal
    expect(r.status).toBe(200);
    expect(r.body.friends).toMatchObject([{ name: b.name, state: 'out' }]);
    await until(() => row(b, a)?.state === 'in', 'Anfrage bei Ben');
    // Vor der Zusage verrät die Liste nichts: weder Status noch Rang
    for (const f of [row(a, b)!, row(b, a)!]) expect(Object.keys(f).sort()).toEqual(['id', 'name', 'state']);
    expect((await edit(b, { accept: row(b, a)!.id })).status).toBe(200);
    await until(() => row(a, b)?.state === 'friend' && row(a, b)?.online, 'Ben ist Freund und online');
    expect(Object.keys(row(a, b)!).sort()).toEqual(['id', 'name', 'online', 'rank', 'state']);
    const ids = JSON.stringify([a.friends, b.friends]);
    for (const p of [a, b]) expect(ids).not.toContain((await getContext().store.userByName(p.name))!.id);

    // Ben schließt die Seite; ein zweites Fenster hält ihn online
    const second = await open({ ...b, pushes: 0 });
    await bye(b.social);
    await sleep(1300);
    expect(row(a, b)?.online).toBe(true);
    await bye(second.social);
    await until(() => row(a, b) && !row(a, b)!.online, 'Ben offline');
    await bye(a.social);
  });

  it('ohne Änderung kommt nichts Neues über die Leitung', async () => {
    const [a, b] = await pair();
    await sleep(400);
    const had = a.pushes + b.pushes;
    await sleep(2500);
    expect(a.pushes + b.pushes).toBe(had);
    await bye(a.social, b.social);
  });

  it('was ein Freund spielt; dazustoßen mit einem Klick; Fremde und geschlossene Runden bleiben außen vor', async () => {
    const [a, b] = await pair();
    b.social!.send('busy', { b: true });
    await until(() => row(a, b)?.at === 'solo', 'Training');
    b.social!.send('busy', { b: false });
    await until(() => row(a, b) && !row(a, b)!.at, 'Training vorbei');

    expect((await api('/play', a.token, { friend: row(a, b)!.id })).body.error).toMatch(/spielt gerade nicht/);
    const mb = await play(b, { mode: 'shift' });
    await until(() => row(a, b)?.at === 'shift' && row(a, b)?.join, 'spielt Letzte Schicht, Platz frei');
    const ma = await play(a, { friend: row(a, b)!.id });
    expect(ma.roomId).toBe(mb.roomId);
    await until(() => row(b, a)?.at === 'shift', 'Ben sieht Anna im Match');

    // Fremde: Die Kennung einer Zeile gilt nur für den, dem die Liste gehört
    const c = await account('Clara');
    expect((await api('/play', c.token, { friend: row(a, b)!.id })).status).toBe(404);
    await bye(ma, mb);
    await until(() => row(a, b) && !row(a, b)!.at, 'Match zu Ende');

    const closed = await play(b, { mode: 'curfew', closed: true });
    await until(() => row(a, b)?.at === 'curfew', 'geschlossene Nacht');
    expect(row(a, b)!.join).toBeUndefined();
    const no = await api('/play', a.token, { friend: row(a, b)!.id });
    expect([no.status, no.body.error]).toEqual([409, 'Diese Runde ist geschlossen – lass dich in die Gruppe einladen']);
    await bye(closed, a.social, b.social);
  });

  it('Ranked: Freunde sehen es, können aber nicht dazustoßen; danach stimmt der Rang', async () => {
    const [a, b] = await pair();
    const c = await account('Gegner');
    const rooms: Room[] = [];
    for (const p of [b, c]) {
      const q = await sdk(p.token).joinOrCreate('ranked_queue', {});
      q.onMessage('ready_check', () => q.send('accept'));
      q.onMessage('match', async (m: { reservation: any }) => void rooms.push(await enter(p, m.reservation)));
      q.onMessage('*', () => {});
    }
    await until(() => rooms.length === 2, 'Ranked-Match', 15_000);
    await until(() => row(a, b)?.ranked, 'Status Ranked');
    expect(row(a, b)).toMatchObject({ at: 'competitive', ranked: true });
    expect(row(a, b)!.join).toBeUndefined();
    expect((await api('/play', a.token, { friend: row(a, b)!.id })).body.error).toBe('In ein Ranked-Match kann man nicht dazustoßen');
    // Beide geben auf: Das Match zählt, Anna sieht ohne neue Anmeldung den neuen Stand
    const rank = JSON.stringify(row(a, b)!.rank);
    await bye(...rooms);
    await until(() => !row(a, b)!.at && JSON.stringify(row(a, b)!.rank) !== rank, 'neuer Rang', 15_000);
    await bye(a.social, b.social);
  });

  it('Einladen: Freund kommt in die Gruppe und stößt auch zu einer geschlossenen Runde', async () => {
    const [a, b] = await pair();
    expect((await edit(a, { invite: row(a, b)!.id })).body.error).toBe('Erstelle zuerst eine Gruppe');
    const ga = watch(a, await sdk(a.token).create('group', {}));
    await until(() => ga.state, 'Gruppe');
    ga.room.send('open', { mode: 'shift', closed: true });
    await until(() => ga.match.length, 'geschlossene Schicht');
    await until(() => row(b, a)?.at === 'shift', 'Ben sieht die Schicht');
    expect(row(b, a)!.join).toBeUndefined();

    expect((await edit(a, { invite: row(a, b)!.id })).status).toBe(200);
    const inv = await until(() => b.invites[0], 'Einladung');
    expect(inv).toEqual({ name: a.name, code: ga.room.roomId, mode: 'shift' });
    const gb = watch(b, await sdk(b.token).joinById(inv.code, {}));
    await until(() => gb.state?.follow, 'Match des Leiters offen');
    gb.room.send('follow');
    await until(() => gb.match.length, 'Ben im Match');
    expect(gb.match[0].roomId).toBe(ga.match[0].roomId);
    await until(() => !gb.state?.follow, 'kein Nachkommen mehr nötig');
    expect((await edit(a, { invite: row(a, b)!.id })).body.error).toBe('Ihr seid schon in derselben Gruppe');
    await bye(...ga.match, ...gb.match, ga.room, gb.room);

    // Die Gruppe ist zu: Der alte Code lädt niemanden mehr ein
    await until(() => !getContext().groups.size, 'Gruppen aufgeräumt');
    expect((await edit(a, { invite: row(a, b)!.id })).body.error).toBe('Erstelle zuerst eine Gruppe');
    await bye(b.social);
    await until(() => !row(a, b)!.online, 'Ben offline');
    expect((await edit(a, { invite: row(a, b)!.id })).body.error).toBe(`${b.name} ist gerade nicht online`);
    await bye(a.social);
  });

  it('Einladungen und Anfragen sind begrenzt', async () => {
    const [a, b] = await pair();
    const ga = watch(a, await sdk(a.token).create('group', {}));
    await until(() => ga.state, 'Gruppe');
    const codes = [];
    for (let i = 0; i < 5; i++) codes.push((await edit(a, { invite: row(a, b)!.id })).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    expect(b.invites).toHaveLength(3);
    const tries = [];
    for (let i = 0; i < 12; i++) tries.push((await edit(b, { ask: 'GibtEsNicht' })).status);
    expect(tries.slice(0, 10)).toEqual(Array(10).fill(404));
    expect(tries.slice(10)).toEqual([429, 429]);
    await bye(ga.room, a.social, b.social);
  });

  it('Entfernen und Blockieren wirken sofort; der Blockierte erfährt nichts', async () => {
    const [a, b] = await pair();
    await edit(a, { block: row(a, b)!.id });
    await until(() => !row(b, a), 'aus Bens Liste verschwunden');
    expect(row(a, b)).toMatchObject({ state: 'blocked' });
    expect(row(a, b)!.online).toBeUndefined();
    const r = await edit(b, { ask: a.name });
    expect([r.status, r.body.error]).toEqual([409, 'Dieses Konto nimmt gerade keine Anfragen an']);
    expect((await edit(a, { invite: row(a, b)!.id })).status).toBe(409);
    await edit(a, { unblock: row(a, b)!.id });
    expect((await edit(b, { ask: a.name })).status).toBe(200);
    await until(() => row(a, b)?.state === 'in', 'neue Anfrage');
    await edit(a, { drop: row(a, b)!.id });
    await until(() => !row(b, a) && !row(a, b), 'abgelehnt');
    await bye(a.social, b.social);
  });

  it('Gäste haben keine Liste und sind über sie nicht zu finden; Unsinn wird abgelehnt', async () => {
    const [g, a] = [await account('Gast', true), await account('Mitglied')];
    await expect(sdk(g.token).joinOrCreate('social', {})).rejects.toThrow();
    await expect(sdk('unsinn').joinOrCreate('social', {})).rejects.toThrow();
    expect((await edit(g, { ask: a.name })).status).toBe(403);
    expect((await edit(a, { ask: g.name })).body.error).toMatch(/Gäste haben keine Freundesliste/);
    expect((await edit(a, { ask: a.name })).body.error).toBe('Das bist du selbst');
    for (const body of [{}, { ask: 5 }, { ask: '' }, { ask: 'x'.repeat(200) }]) expect((await edit(a, body)).status, JSON.stringify(body)).toBe(400);
    for (const body of [{ accept: 'x' }, { drop: { a: 1 } }, { block: null }, { invite: a.name }]) expect((await edit(a, body)).status, JSON.stringify(body)).toBe(404);
    expect((await api('/friends', '')).status).toBe(401);
    expect((await api('/play', a.token, {})).status).toBe(400);
  });

  it('Passwort geändert: alle Fenster müssen sich neu ausweisen; Konto gelöscht: überall weg', async () => {
    const [a, b] = await pair();
    expect((await api('/account/password', b.token, { old: 'passwort123', password: 'passwort456' })).status).toBe(200);
    await until(() => b.left, 'Leitung getrennt');
    await until(() => !row(a, b)!.online, 'offline');
    const again = await open({ ...b, left: undefined, pushes: 0 }); // diese Anmeldung gilt weiter
    await until(() => row(a, b)!.online, 'wieder da');
    expect((await api('/account/data', a.token)).body.freundesliste).toMatchObject([{ name: b.name, stand: 'befreundet' }]);
    expect((await api('/account/delete', b.token, { password: 'passwort456' })).status).toBe(200);
    await until(() => a.friends.length === 0 && again.left, 'Eintrag weg');
    await bye(a.social);
  });
});
