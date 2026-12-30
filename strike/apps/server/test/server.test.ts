/**
 * Integrationstests: echter Colyseus-Server (WebSocket) + mehrere echte SDK-Clients im selben Prozess.
 * Prüft REST-Auth, Unranked-Raum (Bots, Bewegung, Chat-Sichtbarkeit), Ranked-Queue mit Ready-Check,
 * Reconnect nach Verbindungsabbruch, Abbruch/Aufgabe mit Strafe und Ergebnis-Speicherung.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { BTN, MSG, RosterReader, SnapReader, unpackEvents, type MatchInfo, type RosterEntry, type SimEvent, type Snapshot, type WireEvent, type WireRoster, type WireSnap } from '@strike/shared';
import { createGameServer } from '../src/app';
import { getContext } from '../src/ctx';
import { MemoryStore } from '../src/store';

const PORT = 21000 + Math.floor(Math.random() * 2000);
const URL = `http://127.0.0.1:${PORT}`;
/** poolServer.test.ts und poolGroup.test.ts lassen dieselben Tests noch einmal mit Matches in Arbeitsprozessen laufen */
const WORKERS = (globalThis as { STRIKE_WORKERS?: number }).STRIKE_WORKERS;
const store = new MemoryStore();
let server: ReturnType<typeof createGameServer>['server'];
let pool: ReturnType<typeof createGameServer>['pool'];
/** Grenzwerte ändern, auch in den Arbeitsprozessen */
const tune = (patch: { unreadMax?: number; stallMax?: number }) => (pool ? pool.configure(patch) : Object.assign(getContext(), patch));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | undefined | null | false, ms = 8000, label = 'Bedingung', step = 25): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error(`Timeout: ${label}`);
    await wait(step);
  }
}

async function api<T = any>(path: string, body?: unknown, token?: string): Promise<{ status: number; data: T }> {
  const r = await fetch(URL + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: (await r.json()) as T };
}

interface Tracked {
  room: Room;
  info?: MatchInfo;
  snap?: Snapshot;
  roster?: RosterEntry[];
  events: SimEvent[];
  result?: any;
  voiceCfg?: { ice: { urls: string[] }[] };
  voicePeers?: number[];
  voiceIn: { from: number; d: any }[];
  /** true = Seite steht still: liest scheinbar nichts und meldet sich nicht (kein MSG.ALIVE) */
  deaf?: boolean;
  /** Zahl der angekommenen Snapshots */
  snaps: number;
}

function track(room: Room): Tracked {
  const t: Tracked = { room, events: [], voiceIn: [], snaps: 0 };
  room.onMessage(MSG.INFO, (m: MatchInfo) => {
    t.info = m;
    room.send(MSG.READY); // wie der Web-Client, sobald er geladen hat
  });
  const reader = new SnapReader();
  let alive = 0;
  room.onMessage(MSG.SNAP, (m: WireSnap) => {
    t.snap = reader.read(m) ?? t.snap;
    t.snaps++;
    // wie der Web-Client: höchstens 1×/s bestätigen, dass mitgelesen wird
    if (!t.deaf && Date.now() - alive > 1000) {
      alive = Date.now();
      room.send(MSG.ALIVE);
    }
  });
  const roster = new RosterReader();
  room.onMessage(MSG.ROSTER, (m: WireRoster) => (t.roster = roster.read(m) ?? t.roster));
  room.onMessage(MSG.EVENTS, (m: WireEvent[]) => t.events.push(...unpackEvents(m)));
  room.onMessage(MSG.RESULT, (m: unknown) => (t.result = m));
  room.onMessage(MSG.PONG, () => {});
  room.onMessage(MSG.VOICE_CFG, (m: Tracked['voiceCfg']) => (t.voiceCfg = m));
  room.onMessage(MSG.VOICE_PEERS, (m: number[]) => (t.voicePeers = m));
  room.onMessage(MSG.VOICE_SIGNAL, (m: { from: number; d: any }) => t.voiceIn.push(m));
  return t;
}

function sdk(token: string) {
  const c = new Client(URL);
  c.auth.token = token;
  return c;
}

/**
 * Leitung reißt ab, der Client verbindet sich neu und bleibt dabei wieder hängen: Der Server hat ihn schon angenommen,
 * bekommt aber keine Bestätigung des Beitritts. So sieht eine Seite aus, deren Hauptthread beim Laden stockt.
 */
async function dropTwice(room: Room) {
  const conn = room.connection as unknown as { url: string };
  const url = new globalThis.URL(conn.url);
  room.reconnection.enabled = false;
  room.leave(false);
  await wait(150);
  url.searchParams.set('reconnectionToken', room.reconnectionToken.split(':')[1]);
  url.searchParams.set('skipHandshake', '1');
  const ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  const first = await new Promise<number>((res, rej) => {
    ws.onmessage = (e) => res(new Uint8Array(e.data as ArrayBuffer)[0]);
    ws.onerror = () => rej(new Error('Wiederverbindung gescheitert'));
  });
  expect(first).toBe(10); // JOIN_ROOM: angenommen, aber wir bestätigen nicht
  ws.close();
  await wait(150);
}

beforeAll(async () => {
  const r = createGameServer({ store, authBurst: 1000, workers: WORKERS, context: { rankedTeamSize: 1, readyCheckSec: 3, reconnectRanked: 2, reconnectCasual: 3, noShowSec: 600 } });
  server = r.server;
  pool = r.pool;
  await server.listen(PORT, '127.0.0.1');
}, 60_000); // Arbeitsprozesse brauchen beim Start auf ausgelasteten Rechnern länger als die üblichen 10 s

afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('REST-API', () => {
  it('Gast, Registrierung, Login, falsches Passwort, Namensregeln', async () => {
    const g = await api('/api/auth/guest', { name: 'Tester' });
    expect(g.status).toBe(200);
    expect(g.data.user.guest).toBe(true);
    expect(g.data.user.name).toMatch(/^Tester#\d{4}$/);
    const me = await api('/api/me', undefined, g.data.token);
    expect(me.data.user.name).toBe(g.data.user.name);
    expect((await api('/api/me', undefined, 'x'.repeat(40))).status).toBe(401);

    const reg = await api('/api/auth/register', { name: 'Alpha_1', password: 'passwort123' });
    expect(reg.status).toBe(200);
    expect((await api('/api/auth/register', { name: 'alpha_1', password: 'passwort123' })).status).toBe(409);
    expect((await api('/api/auth/register', { name: 'BOT Fake', password: 'passwort123' })).status).toBe(400);
    expect((await api('/api/auth/register', { name: 'Kurz', password: '123' })).status).toBe(400);
    expect((await api('/api/auth/login', { name: 'Alpha_1', password: 'falsch12345' })).status).toBe(401);
    const login = await api('/api/auth/login', { name: 'Alpha_1', password: 'passwort123' });
    expect(login.status).toBe(200);
    expect(login.data.token).not.toBe(reg.data.token);
    const me2 = await api('/api/me', undefined, login.data.token);
    expect(me2.data.rank).toMatch(/Platzierung 0\/5/);
    // Leaderboard zeigt nur Spieler nach Platzierung, keine erfundenen Einträge
    const lb = await api('/api/leaderboard');
    expect(lb.data.entries).toEqual([]);
    const cfg = await api('/api/config');
    expect(cfg.data.bombMaps).toHaveLength(5);
  });
});

describe('Unranked-Raum', () => {
  it.each(['deathmatch', 'armsrace'] as const)('%s: eigener Raum, Bots füllen auf, Funk nur fürs eigene Team', async (mode) => {
    const u = await api('/api/auth/guest', { name: 'Dana' });
    const r = track(await sdk(u.data.token).joinOrCreate(mode, { mapId: 'neon' }));
    await until(() => r.info && r.roster?.length === 10 && r.snap?.r.phase === 'live', 9000, 'Start');
    expect(r.info!.mode).toBe(mode);
    expect(r.snap!.r.frag!.limit).toBeGreaterThan(10);
    expect(r.snap!.r.canBuy).toBe(mode === 'deathmatch');
    const mine = r.roster!.find((p) => p.id === r.info!.you)!.team;
    await until(() => r.events.some((e) => e.e === 'radio'), 25000, 'Funkspruch');
    for (const e of r.events) if (e.e === 'radio') expect(r.roster!.find((p) => p.id === e.p)!.team).toBe(mine);
    const list = await api(`/api/servers?mode=${mode}`);
    expect(list.data.servers.map((x: any) => x.roomId)).toContain(r.room.roomId);
    await r.room.leave();
  }, 45000);

  it('„fertig geladen“ meldet der Client in jedem Modus, ohne getrennt zu werden', async () => {
    const { data } = await api('/api/auth/guest', { name: 'Lader' });
    for (const mode of ['casual', 'deathmatch', 'armsrace', 'zombie', 'hub', 'curfew', 'shift']) {
      const room = await sdk(data.token).joinOrCreate(mode);
      let left = 0;
      room.onLeave((c) => (left = c || 1));
      const t = track(room);
      await until(() => t.info && t.snaps > 10, 8000, mode);
      expect(left, mode).toBe(0);
      await room.leave(true);
    }
  });

  it('zwei Clients: Snapshots, BOT-Auffüllung, serverseitige Bewegung, Team-Chat nur fürs Team', async () => {
    const a = await api('/api/auth/guest', { name: 'Anna' });
    const b = await api('/api/auth/guest', { name: 'Ben' });
    const ra = track(await sdk(a.data.token).joinOrCreate('casual', { mapId: 'dustfront' }));
    const rb = track(await sdk(b.data.token).joinOrCreate('casual', { mapId: 'dustfront' }));
    expect(ra.room.roomId).toBe(rb.room.roomId);
    await until(() => ra.info && rb.info && ra.snap && rb.roster, 5000, 'Info/Snapshot');
    expect(ra.info!.mode).toBe('casual');
    expect(ra.info!.ranked).toBe(false);
    const roster = rb.roster!;
    const humans = roster.filter((p) => !p.bot);
    const bots = roster.filter((p) => p.bot);
    expect(humans).toHaveLength(2);
    expect(bots).toHaveLength(8); // 5v5 aufgefüllt
    for (const bt of bots) expect(bt.name.startsWith('BOT ')).toBe(true);
    const myA = roster.find((p) => p.id === ra.info!.you)!;
    const myB = roster.find((p) => p.id === rb.info!.you)!;
    expect(myA.team).not.toBe(myB.team); // ausgeglichen verteilt

    // Bewegung: nur Eingaben senden, Position kommt vom Server
    await until(() => ra.snap?.me && ra.snap.me.hp > 0, 5000, 'Spawn');
    const start = [...ra.snap!.me!.pos];
    const yaw = 0;
    let seq = 0;
    for (let i = 0; i < 96; i++) {
      ra.room.send(MSG.CMD, [{ seq: seq++, buttons: BTN.FORWARD, yaw, pitch: 0, viewTick: ra.snap!.t, sw: 0 }]);
      await wait(1000 / 64);
    }
    await until(() => Math.hypot(ra.snap!.me!.pos[0] - start[0], ra.snap!.me!.pos[2] - start[2]) > 1, 3000, 'Bewegung');
    expect(ra.snap!.ack).toBeGreaterThan(50);

    // Müll-Eingaben werden ignoriert
    ra.room.send(MSG.CMD, [{ seq: 'x' }, null, { seq: 1e12, buttons: 1, yaw: NaN, pitch: 0, viewTick: 0 }]);
    ra.room.send(MSG.CMD, Array.from({ length: 50 }, (_, i) => ({ seq: 10_000 + i, buttons: 0, yaw: 0, pitch: 0, viewTick: 0, sw: 0 })));

    // Team-Chat: Gegner (anderes Team) sieht ihn nicht, Allgemein-Chat sehen alle
    ra.room.send(MSG.CHAT, { text: 'geheim', team: true });
    ra.room.send(MSG.CHAT, { text: 'hallo <b>alle</b>' });
    await until(() => rb.events.some((e) => e.e === 'msg' && e.text.includes('hallo')), 3000, 'Chat');
    await wait(200);
    expect(rb.events.some((e) => e.e === 'msg' && e.text === 'geheim')).toBe(false);
    expect(ra.events.some((e) => e.e === 'msg' && e.text === 'geheim')).toBe(true);

    // Server-Liste listet Unranked-Raum mit echter Spielerzahl
    const list = await api('/api/servers?mode=casual');
    const entry = list.data.servers.find((s: any) => s.roomId === ra.room.roomId);
    await until(async () => true);
    expect(entry.humans).toBe(2);
    expect(entry.bots).toBe(8);

    await ra.room.leave();
    await until(() => rb.roster && rb.roster.filter((p) => !p.bot).length === 1 && rb.roster.length === 10, 4000, 'Bot ersetzt Abgang');
    await rb.room.leave();
  });

  it('Melden: speichert Meldung mit Grund, lehnt Selbst-/Bot-/Doppelmeldungen ab', async () => {
    const a = await api('/api/auth/guest', { name: 'Melder' });
    const b = await api('/api/auth/guest', { name: 'Ziel' });
    const ra = track(await sdk(a.data.token).joinOrCreate('casual', { mapId: 'ironworks' }));
    const rb = track(await sdk(b.data.token).joinOrCreate('casual', { mapId: 'ironworks' }));
    await until(() => ra.info && rb.info && ra.roster && ra.roster.some((p) => p.bot), 5000, 'Info/Roster');
    const target = rb.info!.you;
    const bot = ra.roster!.find((p) => p.bot)!;
    const msgs = () => ra.events.filter((e) => e.e === 'msg').map((e) => (e as { text: string }).text);
    ra.room.send(MSG.REPORT, { target, reason: 'aim' });
    await until(() => msgs().some((t) => t.includes('wurde gemeldet')), 3000, 'Bestätigung');
    const rows = await store.reports(10);
    expect(rows[0]).toMatchObject({ reason: 'aim', auto: false, targetId: b.data.user.id, reporterId: a.data.user.id });
    expect(rows[0].targetName.startsWith('Ziel')).toBe(true);
    ra.room.send(MSG.REPORT, { target, reason: 'wall' });
    ra.room.send(MSG.REPORT, { target: bot.id, reason: 'aim' });
    ra.room.send(MSG.REPORT, { target: ra.info!.you, reason: 'aim' });
    ra.room.send(MSG.REPORT, { target, reason: 'quatsch' });
    await until(() => msgs().some((t) => t.includes('bereits gemeldet')) && msgs().some((t) => t.includes('Bots können nicht')) && msgs().some((t) => t.includes('nicht selbst')) && msgs().some((t) => t.includes('ungültig')), 3000, 'Ablehnungen');
    expect((await store.reports(10)).filter((r) => r.targetId === b.data.user.id)).toHaveLength(1);
    await ra.room.leave();
    await rb.room.leave();
  });

  it('Waffen-Skins: werden geprüft und erscheinen in der Spielerliste der Mitspieler', async () => {
    const a = await api('/api/auth/guest', { name: 'Skinner' });
    const b = await api('/api/auth/guest', { name: 'Zuschauer' });
    const ra = track(await sdk(a.data.token).joinOrCreate('casual', { mapId: 'frostline' }));
    const rb = track(await sdk(b.data.token).joinOrCreate('casual', { mapId: 'frostline' }));
    await until(() => ra.info && rb.info, 5000, 'Info');
    // gültige Einträge bleiben, unbekannte Waffen/Skins und Granaten fallen weg
    ra.room.send(MSG.SKINS, { ak: 'tiger', m4: 'signal', frag: 'urban', nope: 'urban', awm: 'gibtsnicht' });
    const me = () => rb.roster?.find((p) => p.id === ra.info!.you);
    await until(() => !!me()?.sk, 4000, 'Skins in der Spielerliste');
    expect(me()!.sk).toEqual({ ak: 'tiger', m4: 'signal' });
    expect(rb.roster!.filter((p) => p.bot).every((p) => p.sk === undefined)).toBe(true);
    // Freischaltbares: ohne Laufbahn verworfen, mit passender Laufbahn sichtbar
    ra.room.send(MSG.FRAME, { id: 'f_steel' });
    await new Promise((r) => setTimeout(r, 300));
    ra.room.send(MSG.SKINS, { ak: 'gold', m4: 'signal' });
    await until(() => me()?.sk?.ak === undefined, 4000, 'gesperrter Skin entfernt');
    expect(me()!.sk).toEqual({ m4: 'signal' });
    expect(me()!.fr).toBeUndefined();
    for (let i = 0; i < 10; i++)
      await store.saveMatch(
        { matchId: `lauf-${i}`, mode: 'casual', ranked: false, mapId: 'neon', winner: 1, score: [8, 2], rounds: 10, durationSec: 600, players: [{ id: 1, name: 'Skinner', team: 1, bot: false, kills: 20, deaths: 5, assists: 1, hs: 15, shots: 100, hits: 60, damage: 2000, mvps: 1, abandoned: false }] },
        new Map([[1, { userId: a.data.user.id }]]),
      );
    expect((await api('/api/me', undefined, a.data.token)).data.career).toMatchObject({ matches: 10, hs: 150 });
    await ra.room.leave();
    const rc = track(await sdk(a.data.token).joinOrCreate('casual', { mapId: 'frostline' }));
    await until(() => rc.info, 5000, 'Info');
    rc.room.send(MSG.SKINS, { ak: 'gold', m4: 'r_apex' });
    rc.room.send(MSG.FRAME, { id: 'f_steel' });
    const again = () => rb.roster?.find((p) => p.id === rc.info!.you);
    await until(() => !!again()?.sk && !!again()?.fr, 4000, 'freigeschalteter Skin');
    expect(again()!.sk).toEqual({ ak: 'gold' });
    expect(again()!.fr).toBe('f_steel');
    ra.room = rc.room;
    const meNow = again;
    // zurücksetzen: leere Auswahl → kein Feld mehr
    ra.room.send(MSG.SKINS, {});
    await until(() => meNow() !== undefined && meNow()!.sk === undefined, 4000, 'Skins entfernt');
    await ra.room.leave();
    await rb.room.leave();
  });

  it('Voice-Signalisierung: nur zwischen Teammitgliedern, Partnerliste folgt Teamwechsel, ungültige Signale verworfen', async () => {
    const toks = await Promise.all(['Vox', 'Gegner', 'Funk'].map((n) => api('/api/auth/guest', { name: n })));
    const rs: Tracked[] = [];
    for (const t of toks) rs.push(track(await sdk(t.data.token).joinOrCreate('casual', { mapId: 'neon' })));
    await until(() => rs.every((r) => r.info && r.roster && r.voicePeers && r.voiceCfg), 5000, 'Info/Voice');
    expect(rs[0].voiceCfg!.ice[0].urls[0]).toMatch(/^stun:/);
    const teamOf = (r: Tracked) => r.roster!.find((p) => p.id === r.info!.you)!.team;
    await until(() => rs.every((r) => r.roster!.filter((p) => !p.bot).length === 3), 4000, 'Roster');
    // zwei im selben Team suchen, einer im anderen
    const [x, y, z] = rs[0] && teamOf(rs[0]) === teamOf(rs[1]) ? [rs[0], rs[1], rs[2]] : teamOf(rs[0]) === teamOf(rs[2]) ? [rs[0], rs[2], rs[1]] : [rs[1], rs[2], rs[0]];
    expect(teamOf(x)).toBe(teamOf(y));
    expect(teamOf(z)).not.toBe(teamOf(x));
    await until(() => x.voicePeers!.join() === String(y.info!.you) && z.voicePeers!.length === 0, 3000, 'Partnerlisten');

    const sdp = 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\n';
    x.room.send(MSG.VOICE_SIGNAL, { to: y.info!.you, d: { t: 'offer', sdp } });
    x.room.send(MSG.VOICE_SIGNAL, { to: z.info!.you, d: { t: 'offer', sdp } }); // Gegner: wird nicht zugestellt
    x.room.send(MSG.VOICE_SIGNAL, { to: y.info!.you, d: { t: 'offer', sdp: '<script>' } }); // ungültig
    x.room.send(MSG.VOICE_SIGNAL, { to: y.info!.you, d: { t: 'ice', c: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0, extra: 'x' } } });
    await until(() => y.voiceIn.length >= 2, 3000, 'Signal an Teamkamerad');
    await wait(300);
    expect(y.voiceIn).toHaveLength(2);
    expect(y.voiceIn[0]).toEqual({ from: x.info!.you, d: { t: 'offer', sdp } });
    expect(y.voiceIn[1].d).toEqual({ t: 'ice', c: { candidate: 'candidate:1 1 udp 1 1.2.3.4 5 typ host', sdpMid: '0', sdpMLineIndex: 0 } });
    expect(z.voiceIn).toHaveLength(0);

    // Teamwechsel des Gegners → Partnerlisten werden aktualisiert, danach darf er signalisieren
    z.room.send(MSG.TEAM, { team: teamOf(x) });
    await until(() => x.voicePeers!.includes(z.info!.you) && z.voicePeers!.length === 2, 3000, 'Teamwechsel');
    z.room.send(MSG.VOICE_SIGNAL, { to: x.info!.you, d: { t: 'answer', sdp } });
    await until(() => x.voiceIn.some((m) => m.from === z.info!.you && m.d.t === 'answer'), 3000, 'Signal nach Teamwechsel');
    for (const r of rs) await r.room.leave();
  });

  it('Betreiber-Endpunkt für Meldungen existiert nur mit ADMIN_TOKEN', async () => {
    const r = await fetch(URL + '/api/admin/reports');
    expect(r.status).toBe(404);
  });

  it('Reconnect nach Verbindungsabbruch übernimmt denselben Spieler', async () => {
    const a = await api('/api/auth/guest', { name: 'Reco' });
    const client = sdk(a.data.token);
    const ra = track(await client.joinOrCreate('casual', { mapId: 'ironworks' }));
    await until(() => ra.info && ra.snap, 5000, 'Info');
    const pid = ra.info!.you;
    // 1) Abbruch ohne Zustimmung → SDK verbindet automatisch neu
    let reconnected = false;
    ra.room.reconnection.minUptime = 0;
    ra.room.onReconnect(() => (reconnected = true));
    ra.room.leave(false);
    await until(() => reconnected, 8000, 'Auto-Reconnect');
    ra.info = undefined;
    ra.room.send(MSG.RESYNC);
    await until(() => ra.info, 4000, 'Info nach Reconnect');
    expect(ra.info!.you).toBe(pid);
    // 2) Kompletter Neustart (z. B. Browser-Reload): /api/me nennt das laufende Match
    const me = await api('/api/me', undefined, a.data.token);
    expect(me.data.activeMatch.roomId).toBe(ra.room.roomId);
    await ra.room.leave();
  });

  it('Abbruch mitten im Wiederverbinden: Platz bleibt frei, erneuter Beitritt bringt denselben Spieler zurück', async () => {
    const a = await api('/api/auth/guest', { name: 'Stocker' });
    const ra = track(await sdk(a.data.token).create('casual', { mapId: 'ironworks' }));
    await until(() => ra.info && ra.snap, 5000, 'Info');
    const pid = ra.info!.you;
    // allein im Raum: Er darf trotz „niemand da“ nicht geschlossen werden
    await dropTwice(ra.room);
    expect((await api('/api/me', undefined, a.data.token)).data.activeMatch?.roomId).toBe(ra.room.roomId);
    const back = track(await sdk(a.data.token).joinById(ra.room.roomId));
    await until(() => back.info && back.roster, 5000, 'Info nach erneutem Beitritt');
    expect(back.info!.you).toBe(pid);
    expect(back.roster!.find((p) => p.id === pid)).toMatchObject({ connected: true, bot: false });
    // Das Fenster (3 s) von vorhin darf den Zurückgekehrten nicht mehr treffen
    await wait(3300);
    expect(back.roster!.some((p) => p.id === pid && p.connected)).toBe(true);
    expect((await api('/api/me', undefined, a.data.token)).data.activeMatch?.roomId).toBe(ra.room.roomId);
    await back.room.leave();
  });

  it('Abbruch mitten im Wiederverbinden ohne Rückkehr: Platz wird nach Ablauf frei, der Raum schließt', async () => {
    const a = await api('/api/auth/guest', { name: 'Fort' });
    const ra = track(await sdk(a.data.token).create('casual', { mapId: 'ironworks' }));
    await until(() => ra.info, 5000, 'Info');
    await dropTwice(ra.room);
    await wait(3000);
    let me: any;
    for (let i = 0; i < 40 && (me = (await api('/api/me', undefined, a.data.token)).data.activeMatch); i++) await wait(50);
    expect(me).toBeNull();
    await wait(1300);
    await expect(sdk(a.data.token).joinById(ra.room.roomId)).rejects.toThrow(/not found/);
  });

  it('Sendepause: Wer nicht mitliest, bekommt nichts mehr, bleibt aber im Match und steigt mit vollem Stand wieder ein', async () => {
    const ctx = getContext();
    const limit = ctx.unreadMax,
      stall = ctx.stallMax;
    tune({ unreadMax: 8 * 1024 });
    try {
      const a = await api('/api/auth/guest', { name: 'Lader' });
      const b = await api('/api/auth/guest', { name: 'Zeuge' });
      const ra = track(await sdk(a.data.token).create('casual', { mapId: 'ironworks' }));
      const rb = track(await sdk(b.data.token).joinById(ra.room.roomId));
      await until(() => ra.snap && rb.snap && ra.info, 5000, 'Snapshots');
      ra.deaf = true;
      let last = -1;
      await until(() => {
        const still = ra.snaps === last;
        last = ra.snaps;
        return still;
      }, 12000, 'Sendepause', 400);
      const n = rb.snaps;
      await wait(600);
      expect(ra.snaps).toBe(last); // Pause hält an …
      expect(rb.snaps).toBeGreaterThan(n + 5); // … aber nur für ihn
      expect(rb.roster!.find((p) => p.id === ra.info!.you)?.connected).toBe(true);
      const pid = ra.info!.you;
      ra.info = ra.roster = undefined;
      ra.deaf = false;
      ra.room.send(MSG.ALIVE);
      await until(() => ra.info && ra.roster && ra.snaps > last + 5, 3000, 'Wiedereinstieg');
      expect(ra.info!.you).toBe(pid);
      expect(Math.abs(ra.snap!.t - rb.snap!.t)).toBeLessThan(30);

      // Kommt eine Seite gar nicht mehr zurück, bleibt ihr Platz nicht ewig besetzt (stallMax)
      tune({ stallMax: 1 });
      let dropped = 0;
      ra.room.onDrop(() => dropped++);
      ra.deaf = true;
      await until(() => dropped, 12000, 'Trennung nach stallMax');
      expect(dropped).toBe(1);
      await until(() => rb.events.some((e) => e.e === 'msg' && /^Lader.* hat die Verbindung verloren/.test(e.text ?? '')), 3000, 'Meldung an die Mitspieler');
      tune({ stallMax: stall });
      ra.deaf = false;
      await until(() => rb.roster!.find((p) => p.id === pid)?.connected, 5000, 'wieder da');
      await Promise.all([ra.room.leave(), rb.room.leave()]);
    } finally {
      tune({ unreadMax: limit, stallMax: stall });
    }
  });

  it('Zweiter Tab übernimmt den Spieler: der erste wird beim Wiederverbinden abgewiesen statt ohne Daten hängen zu bleiben', async () => {
    const a = await api('/api/auth/guest', { name: 'Zweitab' });
    const ra = track(await sdk(a.data.token).create('casual', { mapId: 'ironworks' }));
    await until(() => ra.info, 5000, 'Info');
    ra.room.reconnection.minUptime = 0;
    ra.room.reconnection.minDelay = 900; // Zeit für den zweiten Tab
    ra.room.reconnection.delay = 900;
    let code = 0;
    ra.room.onLeave((c) => (code = c));
    ra.room.leave(false);
    await wait(100);
    const rb = track(await sdk(a.data.token).joinById(ra.room.roomId));
    await until(() => rb.info, 5000, 'Info im zweiten Tab');
    expect(rb.info!.you).toBe(ra.info!.you);
    await until(() => code, 5000, 'erster Tab beendet');
    expect(code).toBe(4000);
    const n = rb.snaps;
    await until(() => rb.snaps > n + 5, 3000, 'zweiter Tab spielt weiter');
    await rb.room.leave();
  });

  it('Zombie-Server erscheinen in der Liste, private nicht', async () => {
    const a = await api('/api/auth/guest', { name: 'Zed' });
    const pub = track(await sdk(a.data.token).create('zombie', { serverName: 'Mein ZE Server', mapId: 'ze_outbreak', maxClients: 12 }));
    const b = await api('/api/auth/guest', { name: 'Zed2' });
    const priv = track(await sdk(b.data.token).create('zombie', { serverName: 'Privat', private: true }));
    await until(() => pub.info && priv.info, 5000, 'Info');
    const list = await api('/api/servers?mode=zombie');
    const names = list.data.servers.map((s: any) => s.name);
    expect(names).toContain('Mein ZE Server');
    expect(names).not.toContain('Privat');
    const s = list.data.servers.find((x: any) => x.name === 'Mein ZE Server');
    expect(s.max).toBe(12);
    expect(s.mapId).toBe('ze_outbreak');
    // Beitreten per Raum-ID (auch privat möglich, wenn man die ID kennt)
    const c = await api('/api/auth/guest', { name: 'Zed3' });
    const join = track(await sdk(c.data.token).joinById(priv.room.roomId));
    await until(() => join.info, 5000, 'Join privat');
    expect(join.info!.mode).toBe('zombie');
    await Promise.all([pub.room.leave(), priv.room.leave(), join.room.leave()]);
  });
});

describe('Ranked', () => {
  async function account(name: string) {
    const r = await api('/api/auth/register', { name, password: 'passwort123' });
    return r.data.token as string;
  }

  it('Gäste dürfen nicht in die Ranked-Queue; Fremde nicht in Ranked-Räume', async () => {
    const g = await api('/api/auth/guest', { name: 'Gasti' });
    await expect(sdk(g.data.token).joinOrCreate('ranked_queue')).rejects.toThrow(/registriertes Konto/);
    const t = await account('Hacker_1');
    await expect(sdk(t).create('ranked', {})).rejects.toThrow();
  });

  it('Queue → Ready-Check → Match; Abbruch führt zu Niederlage, Strafe und gespeichertem Ergebnis', async () => {
    const t1 = await account('Rang_A');
    const t2 = await account('Rang_B');
    const q1 = await sdk(t1).joinOrCreate('ranked_queue');
    const q2 = await sdk(t2).joinOrCreate('ranked_queue');
    const got: Record<string, any> = {};
    for (const [k, q] of [['a', q1], ['b', q2]] as const) {
      q.onMessage('status', () => {});
      q.onMessage('queued', () => {});
      q.onMessage('ready_status', () => {});
      q.onMessage('ready_check', (m) => {
        got[k + 'check'] = m;
        q.send('accept');
      });
      q.onMessage('match', (m) => (got[k + 'match'] = m));
    }
    await until(() => got.amatch && got.bmatch, 8000, 'Match gefunden');
    expect(got.acheck.total).toBe(2);
    const ca = sdk(t1),
      cb = sdk(t2);
    const ra = track(await ca.consumeSeatReservation(got.amatch.reservation));
    const rb = track(await cb.consumeSeatReservation(got.bmatch.reservation));
    await Promise.all([q1.leave(), q2.leave()]);
    await until(() => ra.info && rb.info && rb.roster, 5000, 'Ranked-Info');
    expect(ra.info!.ranked).toBe(true);
    expect(ra.info!.mode).toBe('competitive');
    expect(rb.roster!.every((p) => !p.bot)).toBe(true); // nie Bots im Ranked
    expect(new Set(rb.roster!.map((p) => p.team)).size).toBe(2);

    // Erneut in die Queue während laufendem Match ist nicht möglich
    await expect(sdk(t1).joinOrCreate('ranked_queue')).rejects.toThrow(/laufendes Ranked-Match/);

    // Spieler A verlässt endgültig → A verliert (Aufgabe), Ergebnis gespeichert, Sperre aktiv
    await ra.room.leave();
    await until(() => rb.result, 8000, 'Ergebnis');
    const youB = rb.info!.you;
    const teamB = rb.roster!.find((p) => p.id === youB)!.team;
    expect(rb.result.result.winner).toBe(teamB);
    expect(rb.result.saved).toBe(true);
    expect(rb.result.mmrChange).toBe('up');
    expect(rb.result.result.players.some((p: any) => p.abandoned)).toBe(true);
    expect(JSON.stringify(rb.result)).not.toMatch(/mmr"?\s*:\s*\d/i); // MMR bleibt verborgen

    const meA = await api('/api/me', undefined, t1);
    expect(meA.data.penalty).not.toBeNull();
    expect(meA.data.abandons).toBe(1);
    await expect(sdk(t1).joinOrCreate('ranked_queue')).rejects.toThrow(/Sperre/);
    const hist = await api('/api/history', undefined, t2);
    expect(hist.data.history[0].won).toBe(true);
    expect(hist.data.history[0].ranked).toBe(true);
    const stats = await api('/api/stats?mode=ranked', undefined, t2);
    expect(stats.data.stats.matches).toBe(1);
    expect(stats.data.stats.wins).toBe(1);
    const meB = await api('/api/me', undefined, t2);
    expect(meB.data.placement.played).toBe(1);
    await rb.room.leave();
  });

  it('Abbruch mitten im Wiederverbinden: keine sofortige Sperre, erst wenn das Fenster abläuft', async () => {
    const tokens = [await account('Stock_A'), await account('Stock_B')];
    const got: any[] = [{}, {}];
    const queues = await Promise.all(tokens.map((t) => sdk(t).joinOrCreate('ranked_queue')));
    queues.forEach((q, i) => {
      for (const m of ['status', 'queued', 'ready_status']) q.onMessage(m, () => {});
      q.onMessage('ready_check', () => q.send('accept'));
      q.onMessage('match', (m) => (got[i] = m));
    });
    await until(() => got.every((g) => g.reservation), 8000, 'Match gefunden');
    const [ra, rb] = await Promise.all(tokens.map(async (t, i) => track(await sdk(t).consumeSeatReservation(got[i].reservation))));
    await Promise.all(queues.map((q) => q.leave()));
    await until(() => ra.info && rb.info && rb.roster, 5000, 'Ranked-Info');
    const pid = ra.info!.you;

    await dropTwice(ra.room);
    expect((await api('/api/me', undefined, tokens[0])).data.penalty).toBeNull();
    expect(rb.result).toBeUndefined();
    const back = track(await sdk(tokens[0]).joinById(ra.room.roomId));
    await until(() => back.info, 5000, 'Info nach erneutem Beitritt');
    expect(back.info!.you).toBe(pid);
    await wait(2300); // Fenster (2 s) ist vorbei, er ist aber wieder da
    expect((await api('/api/me', undefined, tokens[0])).data.penalty).toBeNull();
    expect(rb.result).toBeUndefined();

    // Kommt er nicht zurück, gilt das Match weiterhin als verlassen
    await dropTwice(back.room);
    await until(() => rb.result, 6000, 'Aufgabe nach Ablauf');
    expect((await api('/api/me', undefined, tokens[0])).data.penalty).not.toBeNull();
    await rb.room.leave();
  });

  it('Ready-Check abgelehnt: Ablehner wird gesperrt, der andere bleibt in der Queue', async () => {
    const t1 = await account('Dodge_A');
    const t2 = await account('Dodge_B');
    const q1 = await sdk(t1).joinOrCreate('ranked_queue');
    const q2 = await sdk(t2).joinOrCreate('ranked_queue');
    const got: Record<string, any> = {};
    for (const q of [q1, q2]) {
      q.onMessage('status', () => {});
      q.onMessage('queued', () => {});
      q.onMessage('ready_status', () => {});
      q.onMessage('match', () => {});
    }
    q1.onMessage('ready_check', () => q1.send('decline'));
    q2.onMessage('ready_check', () => q2.send('accept'));
    q1.onMessage('ready_failed', (m) => (got.a = m));
    q2.onMessage('ready_failed', (m) => (got.b = m));
    await until(() => got.a && got.b, 8000, 'Ready-Check gescheitert');
    expect(got.a.you).toBe(true);
    expect(got.a.penaltySec).toBe(60);
    expect(got.b.you).toBe(false);
    await expect(sdk(t1).joinOrCreate('ranked_queue')).rejects.toThrow(/Sperre/);
    await q2.leave();
  });
});
