/** Konto verwalten: Passwort vergessen und ändern, Code erneuern, Daten herunterladen, löschen; Angaben fürs Impressum */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGameServer } from '../src/app';
import { newRecoveryCode, normalizeCode, RateLimiter, recoveryHash } from '../src/auth';
import { getContext } from '../src/ctx';
import { legalInfo } from '../src/legal';
import { MemoryStore } from '../src/store';
import { accountScenario } from './accountScenario';

const PORT = 25000 + Math.floor(Math.random() * 2000);
const store = new MemoryStore();
const TOKEN = 'nur-ein-testwert-fuer-konten-0000';
let server: ReturnType<typeof createGameServer>['server'];
beforeAll(async () => {
  process.env.ADMIN_TOKEN = TOKEN;
  server = createGameServer({ store, authBurst: 1000 }).server;
  await server.listen(PORT, '127.0.0.1');
});
afterAll(() => server.gracefullyShutdown(false));

async function api(path: string, body?: unknown, token?: string) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: r.status, data: (await r.json()) as any };
}
const reg = async (name: string) => (await api('/auth/register', { name, password: 'passwort123' })).data as { token: string; recovery: string };

describe('Wiederherstellungscode', () => {
  it('ist zufällig, gut lesbar und verzeiht Tippvarianten', () => {
    const codes = new Set(Array.from({ length: 500 }, newRecoveryCode));
    expect(codes.size).toBe(500);
    for (const c of codes) expect(c).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){3}[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(new Set([...codes].join('').replace(/-/g, '')).size).toBe(32); // alle Zeichen kommen vor
    const h = recoveryHash('01AB2-CD3EF-GH4JK-MN5PQ');
    for (const v of ['01ab2cd3efgh4jkmn5pq', ' O1AB2 CD3EF GH4JK MN5PQ ', 'olab2-cd3ef-gh4jk-mn5pq']) expect(recoveryHash(v)).toBe(h);
    for (const v of ['', '01AB2-CD3EF-GH4JK-MN5P', null, 5, 'x'.repeat(5000)]) expect(normalizeCode(v)).toBe('');
  });
});

describe('Konto über die Schnittstelle', () => {
  it('Passwort vergessen: Code setzt es neu, gilt nur einmal und beendet alte Sitzungen', async () => {
    const a = await reg('Vergesslich');
    expect(normalizeCode(a.recovery)).toHaveLength(20);
    expect((await api('/me', undefined, a.token)).data.recovery).toBe(true);
    const bad = await api('/auth/recover', { name: 'Vergesslich', code: newRecoveryCode(), password: 'neuesPasswort1' });
    const nobody = await api('/auth/recover', { name: 'GibtEsNicht', code: a.recovery, password: 'neuesPasswort1' });
    expect([bad.status, nobody.status]).toEqual([401, 401]);
    expect(bad.data).toEqual(nobody.data); // verrät nicht, ob es den Namen gibt
    expect((await api('/auth/recover', { name: 'Vergesslich', code: a.recovery, password: 'kurz' })).status).toBe(400);
    expect((await api('/me', undefined, a.token)).status).toBe(200);

    const r = await api('/auth/recover', { name: 'vergesslich', code: a.recovery.toLowerCase().replace(/-/g, ' '), password: 'neuesPasswort1' });
    expect(r.status).toBe(200);
    expect(r.data.user.name).toBe('Vergesslich');
    expect(r.data.recovery).not.toBe(a.recovery);
    expect((await api('/me', undefined, a.token)).status).toBe(401);
    expect((await api('/me', undefined, r.data.token)).status).toBe(200);
    expect((await api('/auth/login', { name: 'Vergesslich', password: 'passwort123' })).status).toBe(401);
    expect((await api('/auth/login', { name: 'Vergesslich', password: 'neuesPasswort1' })).status).toBe(200);
    expect((await api('/auth/recover', { name: 'Vergesslich', code: a.recovery, password: 'nochEinPasswort' })).status).toBe(401);
  });

  it('Passwort ändern und Code erneuern nur mit dem aktuellen Passwort; andere Geräte werden abgemeldet', async () => {
    const a = await reg('Wechsler');
    const other = (await api('/auth/login', { name: 'Wechsler', password: 'passwort123' })).data.token;
    expect((await api('/account/password', { old: 'falsch', password: 'neuesPasswort1' }, a.token)).status).toBe(403);
    expect((await api('/account/password', { old: 'passwort123', password: 'kurz' }, a.token)).status).toBe(400);
    expect((await api('/account/password', { old: 'passwort123', password: 'neuesPasswort1' })).status).toBe(401);
    expect((await api('/me', undefined, other)).status).toBe(200);
    expect((await api('/account/password', { old: 'passwort123', password: 'neuesPasswort1' }, a.token)).status).toBe(200);
    expect((await api('/me', undefined, a.token)).status).toBe(200);
    expect((await api('/me', undefined, other)).status).toBe(401);

    expect((await api('/account/recovery', { password: 'passwort123' }, a.token)).status).toBe(403);
    const code = (await api('/account/recovery', { password: 'neuesPasswort1' }, a.token)).data.recovery as string;
    expect((await api('/auth/recover', { name: 'Wechsler', code: a.recovery, password: 'passwortDrei' })).status).toBe(401);
    expect((await api('/auth/recover', { name: 'Wechsler', code, password: 'passwortDrei' })).status).toBe(200);
  });

  it('Konto löschen: nur mit Passwort und nicht im laufenden Match, danach ist der Name wieder frei', async () => {
    const a = await reg('Geht_Weg');
    const d = await api('/account/data', undefined, a.token);
    expect(d.data.konto).toMatchObject({ name: 'Geht_Weg', gast: false, wiederherstellungscode: true });
    expect((await api('/account/data')).status).toBe(401);
    expect((await api('/account/delete', {}, a.token)).status).toBe(403);
    expect((await api('/account/delete', { password: 'falsch' }, a.token)).status).toBe(403);
    const id = (await store.userByName('Geht_Weg'))!.id;
    getContext().activeMatches.set(id, { roomId: 'r', mode: 'casual', ranked: false });
    expect((await api('/account/delete', { password: 'passwort123' }, a.token)).status).toBe(409);
    getContext().activeMatches.delete(id);
    expect((await api('/account/delete', { password: 'passwort123' }, a.token)).status).toBe(200);
    expect((await api('/me', undefined, a.token)).status).toBe(401);
    expect((await api('/auth/login', { name: 'Geht_Weg', password: 'passwort123' })).status).toBe(401);
    expect((await api('/auth/register', { name: 'Geht_Weg', password: 'passwort123' })).status).toBe(200);
  });

  it('Gäste haben kein Passwort und keinen Code, können sich aber löschen', async () => {
    const g = (await api('/auth/guest', { name: 'Kurzgast' })).data;
    expect(g.recovery).toBeUndefined();
    expect((await api('/me', undefined, g.token)).data.recovery).toBe(false);
    for (const p of ['/account/password', '/account/recovery']) expect((await api(p, { old: 'x', password: 'neuesPasswort1' }, g.token)).status).toBe(400);
    expect((await api('/account/delete', {}, g.token)).status).toBe(200);
    expect(await store.userByName(g.user.name)).toBeNull();
  });
});

describe('Betreiber', () => {
  it('Betreiber hilft: neuer Wiederherstellungscode und Konto löschen, nur mit Token und nicht im laufenden Match', async () => {
    const reg = await api('/auth/register', { name: 'Hilfe_Bitte', password: 'passwort123' });
    const uid = reg.data.user.id as string;
    for (const p of ['recovery', 'delete']) {
      expect((await api(`/admin/account/${p}`, { name: 'Hilfe_Bitte' })).status).toBe(401);
      expect((await api(`/admin/account/${p}`, { name: 'Hilfe_Bitte' }, reg.data.token)).status).toBe(401);
      expect((await api(`/admin/account/${p}`, { name: 'gibt es nicht' }, TOKEN)).status).toBe(404);
    }
    const r = await api('/admin/account/recovery', { name: ' hilfe_bitte ' }, TOKEN);
    expect(r.data.name).toBe('Hilfe_Bitte');
    expect((await api('/auth/recover', { name: 'Hilfe_Bitte', code: reg.data.recovery, password: 'neuesPasswort1' })).status).toBe(401);
    expect((await api('/auth/recover', { name: 'Hilfe_Bitte', code: r.data.recovery, password: 'neuesPasswort1' })).status).toBe(200);
    getContext().activeMatches.set(uid, { roomId: 'r', mode: 'casual', ranked: false });
    expect((await api('/admin/account/delete', { name: 'Hilfe_Bitte' }, TOKEN)).status).toBe(409);
    getContext().activeMatches.delete(uid);
    expect((await api('/admin/account/delete', { name: 'Hilfe_Bitte' }, TOKEN)).data).toEqual({ name: 'Hilfe_Bitte' });
    expect(await store.userByName('Hilfe_Bitte')).toBeNull();
  });
});

describe('Speicher im RAM', () => {
  it('Konto löschen, Daten herunterladen, alte Gastkonten aufräumen', async () => {
    const s = new MemoryStore();
    const raw = s as unknown as { created: Map<string, number>; matches: { m: { matchId: string; createdAt: string } }[] };
    await accountScenario(
      s,
      'Mem',
      async (id, h) => void raw.created.set(id, Date.now() - h * 3600_000),
      async (id, d) => void (raw.matches.find((x) => x.m.matchId === id)!.m.createdAt = new Date(Date.now() - d * 86_400_000).toISOString()),
    );
  });
});

describe('Angaben für Impressum und Datenschutz', () => {
  const full = { OPERATOR_NAME: 'Erika Beispiel', OPERATOR_ADDRESS: 'Musterweg 1; 12345 Musterstadt;', OPERATOR_EMAIL: 'post@example.org' };
  it('Betreiber gilt erst mit Name, Anschrift und E-Mail als angegeben', () => {
    expect(legalInfo(full).operator).toEqual({ name: 'Erika Beispiel', address: ['Musterweg 1', '12345 Musterstadt'], email: 'post@example.org', phone: '' });
    for (const k of Object.keys(full)) expect(legalInfo({ ...full, [k]: '' }).operator).toBeNull();
    expect(legalInfo({ ...full, OPERATOR_EMAIL: 'keine-adresse' }).operator).toBeNull();
    expect(legalInfo({}).operator).toBeNull();
  });
  it('nennt die Rechner für den Sprachchat ohne Zugangsdaten', async () => {
    expect(legalInfo({}).voiceHosts).toEqual(['stun.l.google.com']);
    const own = legalInfo({ VOICE_STUN_URLS: 'stun:spiel.example.org:3478', TURN_URLS: 'turn:spiel.example.org:3478?transport=udp', TURN_SECRET: 'geheim-geheim-geheim' });
    expect(own.voiceHosts).toEqual(['spiel.example.org']);
    expect(JSON.stringify(own)).not.toContain('geheim');
    const r = await api('/legal');
    expect(r.data).toMatchObject({ sessionDays: 30, guestDays: 2, replayDays: 30 });
  });
});

it('Anfragen-Begrenzung vergisst IP-Adressen nach 10 Minuten', () => {
  const l = new RateLimiter(2, 0.1);
  l.take('1.2.3.4', 1, 0);
  l.take('5.6.7.8', 1, 500_000);
  l.prune(601_000);
  expect([...(l as unknown as { buckets: Map<string, unknown> }).buckets.keys()]).toEqual(['5.6.7.8']);
});
