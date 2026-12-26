/** Anmeldung aus der Steam-Fassung: Schein prüfen, Konto anlegen und wiederfinden, Name säubern, Konto löschen */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createGameServer } from '../src/app';
import { HttpError, steamName } from '../src/auth';
import { steamVerifier, type SteamVerify } from '../src/steam';
import { MemoryStore } from '../src/store';

const PORT = 29000 + Math.floor(Math.random() * 2000);
/** Steht für Steam: Der Schein nennt die Steam-ID */
const steam: SteamVerify = async (t) => {
  if (typeof t !== 'string' || !/^\d{17}$/.test(t)) throw new HttpError(401, 'Steam hat die Anmeldung nicht bestätigt');
  return t;
};
let server: ReturnType<typeof createGameServer>['server'];
beforeAll(async () => {
  server = createGameServer({ store: new MemoryStore(), authBurst: 1000, context: { steam }, corsOrigins: ['https://spiel.example'] }).server;
  await server.listen(PORT, '127.0.0.1');
});
afterAll(() => server.gracefullyShutdown(false));
async function api(path: string, body?: unknown, token?: string) {
  const r = await fetch(`http://127.0.0.1:${PORT}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'app://strike', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: r.status, cors: r.headers.get('access-control-allow-origin'), data: (await r.json()) as any };
}
const A = '76561198000000001',
  B = '76561198000000002',
  C = '76561198000000003';

describe('Steam-Anmeldung', () => {
  it('erste Anmeldung legt ein Konto mit dem Steam-Namen an, die nächste findet es wieder', async () => {
    expect((await api('/config')).data.steam).toBe(true);
    const a = await api('/auth/steam', { ticket: A, name: 'Nachteule' });
    expect(a).toMatchObject({ status: 200, cors: 'app://strike', data: { user: { name: 'Nachteule', guest: false, steam: true } } });
    const again = await api('/auth/steam', { ticket: A, name: 'Inzwischen anders' });
    expect(again.data.user).toEqual(a.data.user);
    expect((await api('/me', undefined, again.data.token)).data).toMatchObject({ user: { steam: true }, recovery: false, supply: { tokens: 2 } });
    // gleicher Name auf Steam: eigenes Konto mit Zusatz
    const b = await api('/auth/steam', { ticket: B, name: 'nachteule' });
    expect(b.data.user.name).toMatch(/^nachteule-\d{4}$/);
    expect(b.data.user.id).not.toBe(a.data.user.id);
    expect((await api('/auth/steam', { ticket: 'gefälscht', name: 'X' })).status).toBe(401);
    expect((await api('/auth/login', { name: 'Nachteule', password: '' })).status).toBe(401);
  });

  it('das Windows-Programm darf immer mit dem Server sprechen, fremde Seiten nur, wenn sie eingetragen sind', async () => {
    const origin = async (Origin: string, path: string) => (await fetch(`http://127.0.0.1:${PORT}${path}`, { headers: { Origin } })).headers.get('access-control-allow-origin');
    for (const path of ['/api/health', '/matchmake/joinOrCreate/hub']) {
      expect(await origin('app://strike', path)).toBe('app://strike');
      expect(await origin('https://spiel.example', path)).toBe('https://spiel.example');
      expect(await origin('https://fremd.example', path)).toBe('https://spiel.example');
    }
  });

  it('zwei Anmeldungen zur selben Zeit ergeben ein Konto', async () => {
    const r = await Promise.all(Array.from({ length: 6 }, () => api('/auth/steam', { ticket: C, name: 'Doppelt' })));
    expect(new Set(r.map((x) => x.data.user.id)).size).toBe(1);
  });

  it('Daten enthalten die Steam-ID; Löschen verlangt einen frischen Schein desselben Steam-Kontos', async () => {
    const { token } = (await api('/auth/steam', { ticket: A, name: '' })).data;
    expect((await api('/account/data', undefined, token)).data.konto.steamId).toBe(A);
    expect((await api('/account/password', { old: 'x', password: 'neuesPasswort1' }, token)).status).toBe(400);
    expect((await api('/account/delete', {}, token)).status).toBe(400);
    expect((await api('/account/delete', { ticket: B }, token)).status).toBe(400);
    expect((await api('/account/delete', { ticket: A }, token)).status).toBe(200);
    expect((await api('/me', undefined, token)).status).toBe(401);
  });

  it('Steam-Namen werden zu gültigen Spielnamen', () => {
    expect(steamName('Max Mustermann')).toBe('Max_Mustermann');
    expect(steamName('★ xX_Pro_Xx ★')).toBe('xX_Pro_Xx');
    expect(steamName('Ｆｕｌｌ')).toBe('Full');
    for (const bad of ['', '龍', 'BOT Alpha', 'ab', null, 7, 'Admin']) expect(steamName(bad)).toBe('Spieler');
    expect(steamName('x'.repeat(60))).toHaveLength(16);
  });
});

describe('Prüfung bei Steam', () => {
  const env = { STEAM_APP_ID: '480', STEAM_WEB_KEY: 'nur-ein-testwert' };
  const T = 'ab'.repeat(100);
  const answer = (body: unknown, status = 200) => vi.fn(async (_url: unknown) => new Response(JSON.stringify(body), { status }));
  const ok = { response: { params: { result: 'OK', steamid: A, ownersteamid: A, vacbanned: false, publisherbanned: false } } };

  it('ohne Einrichtung abgeschaltet; sonst gehen Schein, App und Kennung an Steam', async () => {
    expect(steamVerifier({})).toBeNull();
    expect(steamVerifier({ STEAM_APP_ID: '480' })).toBeNull();
    const get = answer(ok);
    expect(await steamVerifier(env, get as unknown as typeof fetch)!(T)).toBe(A);
    const u = new URL(String(get.mock.calls[0][0]));
    expect(u.host).toBe('partner.steam-api.com');
    expect(Object.fromEntries(u.searchParams)).toEqual({ key: 'nur-ein-testwert', appid: '480', ticket: T, identity: 'project-strike' });
  });

  it('lehnt Unsinn, falsche Scheine und gesperrte Konten ab; der Schlüssel steht in keinem Protokoll', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const run = (body: unknown, status?: number, t: unknown = T) => steamVerifier(env, answer(body, status) as unknown as typeof fetch)!(t).then(() => 200, (e: HttpError) => e.status);
    expect(await run(ok, 200, 'zz')).toBe(400);
    expect(await run(ok, 200, null)).toBe(400);
    expect(await run({ response: { error: { errorcode: 101, errordesc: 'Invalid ticket' } } })).toBe(401);
    expect(await run({ response: { params: { ...ok.response.params, publisherbanned: true } } })).toBe(403);
    expect(await run('kaputt', 502)).toBe(503);
    expect(await run('Forbidden', 403)).toBe(503);
    const fail = (async () => {
      throw new Error(`fetch https://…?key=${env.STEAM_WEB_KEY} failed`);
    }) as unknown as typeof fetch;
    expect(await steamVerifier(env, fail)!(T).catch((e: HttpError) => e.status)).toBe(503);
    expect(log.mock.calls.length).toBe(3);
    expect(JSON.stringify(log.mock.calls)).not.toContain(env.STEAM_WEB_KEY);
    log.mockRestore();
  });
});
