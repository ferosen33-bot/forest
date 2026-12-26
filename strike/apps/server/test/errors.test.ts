/** Fehlermeldungen: Bereinigung, Zusammenfassen, Übersetzen der Codestelle, Schnittstelle; ein Match-Fehler trifft nur dieses Match */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Client, type Room } from '@colyseus/sdk';
import { matchMaker } from '@colyseus/core';
import { MSG } from '@strike/shared';
import { createGameServer } from '../src/app';
import { backupState } from '../src/backup';
import { getContext } from '../src/ctx';
import { ErrorLog, browserOf, isRefusal, parseStack, scrub } from '../src/errors';
import { HttpError } from '../src/auth';
import { MemoryStore } from '../src/store';
import { errorScenario } from './moderationScenario';

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';

describe('Bereinigen', () => {
  it('Adressen, E-Mails, Kennungen, Ordner und IPs verschwinden; der Fehlertext bleibt lesbar', () => {
    expect(scrub("TypeError: Cannot read properties of undefined (reading 'pos')")).toBe("TypeError: Cannot read properties of undefined (reading 'pos')");
    expect(scrub('Failed to fetch dynamically imported module: https://spiel.example.org/assets/zombie-Ab12.js?x=geheim#y')).toBe('Failed to fetch dynamically imported module: assets/zombie-Ab12.js');
    expect(scrub('GET https://spiel.example.org/api/replays/casual-aB3dE5gH9-mk2x9f1a?token=xyz')).toBe('GET api/replays/casual');
    expect(scrub('bei https://anderswo.example/pfad/max')).toBe('bei [Adresse]');
    expect(scrub('max.muster@example.org von 192.168.1.20 und 2001:db8:0:0:1:0:0:1')).toBe('[E-Mail] von [IP] und [IP]');
    expect(scrub('Konto 0f8fad5b-d9cb-469f-a165-70867728950e, Token aZ3kd93kfl20fkd93kfl20fk')).toBe('Konto [Kennung], Token [Kennung]');
    expect(scrub('ENOENT C:\\Users\\Max\\spiel.txt, /home/max/x')).toBe('ENOENT [Ordner], [Ordner]');
    expect(scrub('Zeit 12:30:45, WebGLRenderer.renderObjectsWithMaterials')).toBe('Zeit 12:30:45, WebGLRenderer.renderObjectsWithMaterials');
    expect(scrub('x'.repeat(5000))).toHaveLength(300);
  });
  it('vom Browser bleiben Name, Hauptversion und System', () => {
    expect(browserOf(CHROME)).toBe('Chrome 143 · Windows');
    expect(browserOf(`${CHROME} Edg/143.0.1`)).toBe('Edge 143 · Windows');
    expect(browserOf('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe('Firefox 140 · Linux');
    expect(browserOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15')).toBe('Safari 26 · macOS');
    expect(browserOf(CHROME.replace('Chrome/', 'HeadlessChrome/'))).toBe('Chrome 143 · Windows');
    expect(browserOf(undefined)).toBe('unbekannt · unbekannt');
  });
  it('Aufrufverläufe: Chrome, Firefox und Node; fremder Text fällt weg', () => {
    expect(parseStack('TypeError: geheim\n    at Ab.frame (https://x.example/assets/index-Ab1.js:12:345)\n    at https://x.example/assets/index-Ab1.js:1:2\n    at new Promise (<anonymous>)')).toEqual([
      { fn: 'Ab.frame', file: 'index-Ab1.js', line: 12, col: 345 },
      { fn: '', file: 'index-Ab1.js', line: 1, col: 2 },
    ]);
    expect(parseStack('frame@https://x.example/assets/index-Ab1.js:12:345\n@https://x.example/assets/index-Ab1.js:3:4')).toEqual([
      { fn: 'frame', file: 'index-Ab1.js', line: 12, col: 345 },
      { fn: '', file: 'index-Ab1.js', line: 3, col: 4 },
    ]);
    expect(parseStack('Error: x\n    at async MatchRoom.loop (file:///app/apps/server/src/rooms/MatchRoom.ts:10:5)\n    at /home/max/geheim/node_modules/pg/lib/client.js:5:6')).toEqual([
      { fn: 'MatchRoom.loop', file: 'apps/server/src/rooms/MatchRoom.ts', line: 10, col: 5 },
      { fn: '', file: 'node_modules/pg/lib/client.js', line: 5, col: 6 },
    ]);
  });
  it('Absagen beim Beitreten sind keine Fehler', () => {
    expect(isRefusal(new Error('Server voll'))).toBe(true);
    expect(isRefusal(new HttpError(403, 'x'))).toBe(true);
    expect(isRefusal(new TypeError('x'))).toBe(false);
  });
});

it('Speicher im RAM', () => errorScenario(new MemoryStore()));

describe('Codestelle übersetzen und zusammenfassen', () => {
  const dir = mkdtempSync(join(tmpdir(), 'strike-map-'));
  afterAll(() => rmSync(dir, { recursive: true }));
  // Zeile 1: Spalte 0 → Game.ts 41:1; Spalte 10 → Game.ts 42:5 („AAAA…“ sind die Angaben je Abschnitt)
  const map = (mappings: string) => JSON.stringify({ version: 3, sources: ['../../src/game/Game.ts'], names: ['zeichne'], mappings });
  writeFileSync(join(dir, 'index-alt.js.map'), map('AAwCA,UACIA'));
  writeFileSync(join(dir, 'index-neu.js.map'), map('AA6CA,UACIA'));
  const report = (file: string, message = 'TypeError: x ist 5') => ({ kind: 'bild', message, stack: `TypeError: x\n    at a (https://h/assets/${file}:1:11)`, place: 'casual neon', version: '0.9.0' });
  it('Datei und Zeile des Quellcodes; nach einer neuen Fassung bleibt es derselbe Fehler', async () => {
    const store = new MemoryStore();
    const log = new ErrorLog(store, dir);
    expect(await log.client(report('index-alt.js'), CHROME)).toBe(true);
    expect((await store.errors())[0]).toMatchObject({ side: 'client', count: 1, stack: 'zeichne · apps/web/src/game/Game.ts:42:5', place: 'casual neon', version: '0.9.0', browsers: { 'Chrome 143 · Windows': 1 } });
    await log.client(report('index-neu.js', 'TypeError: x ist 7'), CHROME);
    const rows = await store.errors();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 2, message: 'TypeError: x ist 7', stack: 'zeichne · apps/web/src/game/Game.ts:47:5' });
    // Zuordnung nicht vorhanden: bleibt, wie sie kam
    await log.client(report('index-weg.js'), CHROME);
    expect((await store.errors())[0].stack).toBe('a · index-weg.js:1:11');
    expect(await log.client({ ...report('../../geheim.js'), message: 'y' }, CHROME)).toBe(true);
  });
  it('unbrauchbare Meldungen werden abgelehnt, Unbekanntes weggelassen', async () => {
    const store = new MemoryStore();
    const log = new ErrorLog(store);
    for (const b of [null, 'x', {}, { kind: 'raum', message: 'x' }, { kind: 'bild' }, { kind: 'bild', message: { a: 1 } }]) expect(await log.client(b, CHROME)).toBe(false);
    expect(await log.client({ kind: 'webgl', message: 'Error: weg', place: '<b>Max</b>', version: 'x y', gpu: 'NVIDIA', user: 'Max' }, CHROME)).toBe(true);
    const [row] = await store.errors();
    expect(row).toMatchObject({ place: '', version: '', stack: '', browsers: { 'Chrome 143 · Windows · NVIDIA': 1 } });
    expect(JSON.stringify(row)).not.toContain('Max');
  });
});

describe('Stand der Sicherungskopien', () => {
  const file = join(tmpdir(), `strike-stand-${process.pid}.json`);
  const now = Date.now();
  const state = (o: object) => {
    writeFileSync(file, JSON.stringify({ zeit: Math.floor(now / 1000) - 3600, datei: 'x', bytes: 2e6, anzahl: 3, tage: 14, frei: 5e9, fehler: '', ...o }));
    return backupState({ BACKUP_STATUS: file }, now);
  };
  afterAll(() => rmSync(file));
  it('meldet fehlende, alte und fehlgeschlagene Sicherungen und knappen Platz', () => {
    expect(backupState({}, now)).toBeNull();
    expect(backupState({ BACKUP_STATUS: '/gibt/es/nicht' }, now)?.problem).toMatch(/noch keine Sicherung/);
    expect(state({})).toMatchObject({ bytes: 2e6, count: 3, days: 14, problem: null });
    expect(state({ zeit: Math.floor(now / 1000) - 30 * 3600 })?.problem).toMatch(/30 Stunden alt/);
    expect(state({ fehler: 'pg_dump ist fehlgeschlagen' })?.problem).toMatch(/fehlgeschlagen: pg_dump/);
    expect(state({ zeit: 0 })?.problem).toMatch(/noch keine/);
    expect(state({ frei: 1e6 })?.problem).toMatch(/knapp/);
  });
});

describe('am Server', () => {
  const PORT = 31000 + Math.floor(Math.random() * 1500);
  const URL = `http://127.0.0.1:${PORT}`;
  const TOKEN = 'test-admin-token-0123456789abcdef';
  const store = new MemoryStore();
  let server: ReturnType<typeof createGameServer>['server'];
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => fetch(URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': CHROME, ...headers }, body: JSON.stringify(body) });
  const admin = { Authorization: `Bearer ${TOKEN}` };
  async function until(fn: () => unknown, label: string, ms = 6000) {
    const t0 = Date.now();
    while (!(await fn())) {
      if (Date.now() - t0 > ms) throw new Error(`Timeout: ${label}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  beforeAll(async () => {
    process.env.ADMIN_TOKEN = TOKEN;
    server = createGameServer({ store, authBurst: 100 }).server;
    await server.listen(PORT, '127.0.0.1');
    delete process.env.ADMIN_TOKEN;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await server.gracefullyShutdown(false);
  });

  it('melden, ansehen, abhaken; mehr als sechs auf einmal nimmt der Server nicht an', async () => {
    const b = { kind: 'promise', message: 'RangeError: zu groß', stack: '', place: 'menu', version: '0.9.0' };
    expect((await post('/api/errors', { kind: 'nix' })).status).toBe(400);
    for (let i = 0; i < 5; i++) expect((await post('/api/errors', b)).status).toBe(204);
    expect((await post('/api/errors', b)).status).toBe(429);
    expect((await fetch(`${URL}/api/admin/errors`)).status).toBe(401);
    const { errors, backup } = (await (await fetch(`${URL}/api/admin/errors`, { headers: admin })).json()) as { errors: { fp: string; count: number }[]; backup: unknown };
    expect(backup).toBeNull();
    expect(errors).toMatchObject([{ message: 'RangeError: zu groß', count: 5 }]);
    expect((await post('/api/admin/errors/clear', { fp: errors[0].fp })).status).toBe(401);
    expect((await post('/api/admin/errors/clear', { fp: "' OR 1=1" }, admin)).status).toBe(400);
    expect(await (await post('/api/admin/errors/clear', { fp: errors[0].fp }, admin)).json()).toEqual({ cleared: 1 });
    expect(await store.errors()).toEqual([]);
  });

  it('fällt die Datenbank am Match-Ende aus, wird das Ergebnis nachgetragen', async () => {
    const { token, user } = (await (await post('/api/auth/register', { name: 'Zaeh_1', password: 'passwort123' })).json()) as { token: string; user: { id: string } };
    const c = new Client(URL);
    c.auth.token = token;
    const room = await c.create('casual', { mapId: 'neon' });
    let result: { saved?: boolean } | null = null;
    room.onMessage('*', () => void room.send(MSG.ALIVE));
    room.onMessage(MSG.RESULT, (m: { saved?: boolean }) => (result = m));
    const inner = matchMaker.getLocalRoomById(room.roomId) as unknown as { handleMatchEnd(w: number): Promise<void> };
    getContext().saveRetry = { quick: [10], slow: [200, 200] };
    const save = vi.spyOn(store, 'saveMatch');
    for (let i = 0; i < 3; i++) save.mockRejectedValueOnce(new Error('connection refused'));
    await inner.handleMatchEnd(1);
    await until(() => result, 'Ergebnis beim Spieler');
    expect(result!.saved).toBe(false);
    expect(await store.history(user.id, 5)).toEqual([]);
    await until(async () => (await store.history(user.id, 5)).length === 1, 'nachgetragen');
    expect(save).toHaveBeenCalledTimes(4);
    save.mockRestore();
    await room.leave(true);
  });

  it('ein dauerhaft fehlerhaftes Match endet ohne Wertung, das andere läuft weiter; ein einzelner Fehler beendet nichts', async () => {
    const join1 = async (name: string) => {
      const { token } = (await (await post('/api/auth/register', { name, password: 'passwort123' })).json()) as { token: string };
      const c = new Client(URL);
      c.auth.token = token;
      const room = await c.create('casual', { mapId: 'neon' });
      room.onMessage('*', () => void room.send(MSG.ALIVE));
      return room;
    };
    const [a, b]: Room[] = [await join1('Kaputt_1'), await join1('Heil_1')];
    let code = 0;
    a.onLeave((c) => (code = c));
    type Inner = { sim: { step(): void; tick: number }; onMessage: unknown };
    const inner = (r: Room) => matchMaker.getLocalRoomById(r.roomId) as unknown as Inner;
    const [ra, rb] = [inner(a), inner(b)];

    const step = rb.sim.step.bind(rb.sim);
    rb.sim.step = () => {
      rb.sim.step = step;
      throw new RangeError('einmalig');
    };
    await until(async () => (await store.errors()).some((e) => e.message === 'RangeError: einmalig'), 'einzelner Fehler gemeldet');

    ra.sim.step = () => {
      throw new TypeError('dauerhaft');
    };
    await until(() => code !== 0, 'kaputtes Match beendet');
    expect(code).toBe(4002);
    const row = (await store.errors()).find((e) => e.message === 'TypeError: dauerhaft')!;
    expect(row).toMatchObject({ side: 'server', kind: 'raum', place: 'casual neon setTimestep', count: 1 });
    expect(row.stack).toMatch(/errors\.test\.ts/);
    const t = rb.sim.tick;
    await until(() => rb.sim.tick > t + 32, 'das andere Match läuft');
    expect(b.connection.isOpen).toBe(true);
    await b.leave(true);
  }, 20_000);
});
