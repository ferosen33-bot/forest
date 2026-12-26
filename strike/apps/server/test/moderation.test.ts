/** Wortfilter, Chat im Match, Meldung mit Chatverlauf, Chatsperre und Umbenennen durch den Betreiber */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { matchMaker } from '@colyseus/core';
import { MSG, RosterReader, unpackEvents, type RosterEntry, type SimEvent, type WireEvent, type WireRoster } from '@strike/shared';
import { createGameServer } from '../src/app';
import type { MatchRoom } from '../src/rooms/MatchRoom';
import { MemoryStore } from '../src/store';
import { badName, cleanChat, staffName } from '../src/wordfilter';
import { validateName } from '../src/auth';
import { moderationScenario } from './moderationScenario';

describe('Wortfilter', () => {
  const masked = (t: string) => cleanChat(t).text;
  it('Beleidigungen, auch verschleiert, werden ersetzt; der Rest der Nachricht bleibt', () => {
    expect(masked('du Hurensohn, geh B')).toBe('du ***, geh B');
    expect(masked('HURENSOHN!!!')).toMatch(/^\*\*\*!*$/);
    for (const t of ['w1chser', 'Wiiiichser', 'hur3nsohn', 'f i c k', 'h.u.r.e', 'Аrschloch', 'Arschlöcher', 'n1gg3r', 'Nigggger', 'Missgeburt', 'mißgeburt', 'du schwuchtel', 'KYS', 'Sieg  Heil', 'bring dich um', 'fuck you', 'kill yourself', 'dreckskanake', '5chlampe', 'hure1', 'orospu cocugu'])
      expect(cleanChat(t).hits, t).toBeGreaterThan(0);
    expect(masked('los, bring dich um du')).toBe('los, *** du');
  });
  it('gewöhnliche Wörter und Ausrufe bleiben stehen', () => {
    for (const t of ['Scheiße, der war knapp', 'fuck, wieder daneben', 'ich hab vergessen und vergaßen', 'Fagott', 'Niger', 'Grafikkarte', 'Grafickarte', 'traffic', 'Scunthorpe', 'Rapper', 'Klasse Assist', 'Mongolei', 'Bass', 'Spaß', 'Minuten', 'Gewichte', 'Hurra', 'go go go die sind B', 'Schlamperei', 'Dickicht', 'A B C', '1 v 1', 'e z', '5 HP low', 'Essex', 'Kickflip', 'mein Arsenal', 'einer mid, 2 lang A', 'gg wp', '88 hp', 'k', ''])
      expect(cleanChat(t), t).toEqual({ text: t, hits: 0 });
  });
  it('Adressen werden entfernt, ohne als Verstoß zu zählen', () => {
    expect(cleanChat('gratis skins auf https://boese.example/x?y=1 los')).toEqual({ text: 'gratis skins auf [Link] los', hits: 0 });
    expect(masked('schau mal www.abc.de')).toBe('schau mal [Link]');
    expect(masked('discord.gg/abc oder abc.link/xy')).toBe('[Link] oder [Link]');
    expect(masked('Runde 3.5 gut.weiter')).toBe('Runde 3.5 gut.weiter');
  });
  it('Namen: strenger, auch in einem Wort und mit Trennzeichen', () => {
    for (const n of ['Hurensohn', 'xXHurensohnXx', 'Die_Hure', 'DieHure', 'h.u.r.e', 'AdolfHitler', 'H1tler88', 'Nazi_Jaeger', 'F1cker', 'KZ-Wache', 'PornoPeter', 'nigga99', 'Hitl3r']) expect(badName(n), n).toBe(true);
    for (const n of ['Hans', 'Nazir', 'Benazir', 'Jude_B', 'Assassin', 'Klaus-Dieter', 'Ignazio', 'Teichmann', 'Goku.Sa', 'Schwan', 'Bastian', 'Sarah', 'Dicker', 'Badminton', 'Analyst', 'Essen', 'Mustafa']) expect(badName(n), n).toBe(false);
    for (const n of ['Admin', 'admin_1', 'Der-Admin', 'Moderator', 'Betreiber', 'System', 'STRIKE']) expect(staffName(n), n).toBe(true);
    for (const n of ['Badminton', 'Teamplayer', 'Systematisch', 'Modern']) expect(staffName(n), n).toBe(false);
    expect(validateName('Hurensohn')).toMatch(/nicht erlaubt/);
    expect(validateName('Admin')).toMatch(/Betreiber/);
    expect(validateName('Sniper_77')).toBeNull();
  });
});

it('Speicher im RAM: Chatsperre, Umbenennen, Aufbewahrung', () => moderationScenario(new MemoryStore(), 'Mem'));

describe('im Match', () => {
  const PORT = 29000 + Math.floor(Math.random() * 2000);
  const URL = `http://127.0.0.1:${PORT}`;
  const TOKEN = 'test-admin-token-0123456789abcdef';
  const store = new MemoryStore();
  let server: ReturnType<typeof createGameServer>['server'];
  async function call(path: string, body?: unknown, token?: string) {
    const r = await fetch(URL + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: r.status, data: (await r.json()) as any };
  }
  async function until(fn: () => unknown, label: string, ms = 5000) {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error(`Timeout: ${label}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  interface P {
    id: string;
    name: string;
    token: string;
    room: Room;
    pid: number;
    roster: RosterEntry[];
    events: SimEvent[];
    peers: number[];
  }
  async function join(name: string, roomId?: string): Promise<P> {
    const { data } = await call('/api/auth/register', { name, password: 'passwort123' });
    const c = new Client(URL);
    c.auth.token = data.token;
    const room = roomId ? await c.joinById(roomId) : await c.joinOrCreate('casual', { serverName: 'Hurensohn Server' });
    const p: P = { ...data.user, token: data.token, room, pid: 0, roster: [], events: [], peers: [] };
    const roster = new RosterReader();
    room.onMessage(MSG.INFO, (m: { you: number }) => (p.pid = m.you));
    room.onMessage(MSG.ROSTER, (m: WireRoster) => (p.roster = roster.read(m) ?? p.roster));
    room.onMessage(MSG.EVENTS, (m: WireEvent[]) => p.events.push(...unpackEvents(m)));
    room.onMessage(MSG.VOICE_PEERS, (m: number[]) => (p.peers = m));
    room.onMessage('*', () => void room.send(MSG.ALIVE));
    return p;
  }
  const lines = (p: P) => p.events.flatMap((e) => (e.e === 'msg' && e.kind === 'chat' ? [e] : []));
  const warned = (p: P, re: RegExp) => p.events.some((e) => e.e === 'msg' && e.kind === 'warn' && re.test(e.text));

  beforeAll(async () => {
    process.env.ADMIN_TOKEN = TOKEN;
    server = createGameServer({ store, authBurst: 100 }).server;
    await server.listen(PORT, '127.0.0.1');
    delete process.env.ADMIN_TOKEN;
  });
  afterAll(async () => {
    await server.gracefullyShutdown(false);
  });

  it('gefiltert mit Absender-ID, nach drei Verstößen ist der Chat aus; Meldung enthält den Verlauf; Sperre und neuer Name', async () => {
    const a = await join('Laut_1');
    const b = await join('Leise_1', a.room.roomId);
    expect((matchMaker.getLocalRoomById(a.room.roomId) as unknown as MatchRoom).serverName).toBe('Unranked 5v5');
    for (const p of [a, b]) p.room.send(MSG.TEAM, { team: 1 });
    await until(() => a.pid && b.peers.includes(a.pid), 'Sprachpartner');

    a.room.send(MSG.CHAT, { text: 'hallo zusammen' });
    await until(() => lines(b).length === 1, 'erste Nachricht');
    expect(lines(b)[0]).toMatchObject({ text: 'hallo zusammen', from: 'Laut_1', p: a.pid });
    a.room.send(MSG.CHAT, { text: 'du wichser' });
    await until(() => lines(b).length === 2, 'gefilterte Nachricht');
    expect(lines(b)[1].text).toBe('du ***');
    await until(() => warned(a, /Noch 2 solche/), 'Warnung');
    expect(warned(b, /fair/)).toBe(false);
    a.room.send(MSG.CHAT, { text: 'hurensohn' });
    await until(() => warned(a, /Noch eine solche/), 'zweite Warnung');
    await new Promise((r) => setTimeout(r, 1500)); // Mengenbegrenzung
    a.room.send(MSG.CHAT, { text: 'fotze' });
    await until(() => warned(a, /ist jetzt für dieses Match aus/), 'Chat aus');
    const n = 4;
    await until(() => lines(b).length === n, 'auch die dritte kommt gefiltert an');
    await new Promise((r) => setTimeout(r, 1800));
    a.room.send(MSG.CHAT, { text: 'ganz freundlich' });
    await until(() => warned(a, /ist für dieses Match aus/), 'keine weitere Nachricht');
    expect(lines(b)).toHaveLength(n);

    // Meldung: der Prüfer sieht den ungefilterten Text dieser Person, sonst niemand
    b.room.send(MSG.REPORT, { target: a.pid, reason: 'abuse' });
    await until(() => b.events.some((e) => e.e === 'msg' && /wurde gemeldet/.test(e.text)), 'gemeldet');
    const { reports } = (await call('/api/admin/reports', undefined, TOKEN)).data;
    expect(reports).toHaveLength(1);
    expect(reports[0].metrics.chat.map((c: { text: string }) => c.text)).toEqual(['hallo zusammen', 'du wichser', 'hurensohn', 'fotze']);
    expect(JSON.stringify([...a.events, ...b.events])).not.toMatch(/wichser|fotze/);

    // Chatsperre: gilt spätestens nach einer Minute auch im laufenden Match, Text und Sprache
    expect((await call('/api/admin/chatban', { userId: a.id, hours: 24 })).status).toBe(401);
    expect((await call('/api/admin/chatban', { userId: 'x', hours: 24 }, TOKEN)).status).toBe(404);
    expect((await call('/api/admin/chatban', { userId: a.id, hours: -1 }, TOKEN)).status).toBe(400);
    expect((await call('/api/admin/chatban', { userId: a.id, hours: 24 }, TOKEN)).status).toBe(200);
    expect((await call('/api/admin/reports', undefined, TOKEN)).data.chatBans[a.id]).toBeGreaterThan(Date.now() + 23 * 3600_000);
    expect((await call('/api/me', undefined, a.token)).data.chatBan).toBeGreaterThan(Date.now());
    await (matchMaker.getLocalRoomById(a.room.roomId) as unknown as { loadChatBans(): Promise<void> }).loadChatBans();
    await until(() => !b.peers.includes(a.pid), 'keine Sprachverbindung mehr');
    await new Promise((r) => setTimeout(r, 1800));
    a.room.send(MSG.CHAT, { text: 'hallo?' });
    await until(() => warned(a, /gesperrt, noch 24 Stunden/), 'Hinweis auf die Sperre');
    expect(lines(b)).toHaveLength(n);
    expect((await call('/api/admin/chatban', { userId: a.id, hours: 0 }, TOKEN)).status).toBe(200);
    expect((await call('/api/me', undefined, a.token)).data.chatBan).toBeNull();

    const re = await call('/api/admin/rename', { userId: a.id }, TOKEN);
    expect(re.data.name).toMatch(/^Spieler\d{5}$/);
    // Anmelden geht mit dem alten und dem neuen Namen
    for (const name of ['Laut_1', re.data.name]) expect((await call('/api/auth/login', { name, password: 'passwort123' })).data.user).toMatchObject({ id: a.id, name: re.data.name });
    expect((await call('/api/auth/login', { name: 'Laut_1', password: 'falsch123' })).status).toBe(401);
    await Promise.all([a, b].map((p) => p.room.leave(true)));
  }, 40_000);

  it('anstößige Namen: Registrierung abgelehnt, Gäste heißen dann „Gast“', async () => {
    expect((await call('/api/auth/register', { name: 'Hurensohn', password: 'passwort123' })).status).toBe(400);
    expect((await call('/api/auth/guest', { name: 'Hurensohn' })).data.user.name).toMatch(/^Gast#\d{4}$/);
  });
});
