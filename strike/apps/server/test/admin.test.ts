/**
 * Prüf-Oberfläche (Admin-API): Zugriff nur mit ADMIN_TOKEN, Meldungen prüfen, Ranked-Sperre setzen/aufheben,
 * Kalibrierungstabelle aus geprüften Fällen.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@colyseus/sdk';
import { createGameServer } from '../src/app';
import { calibrationTable } from '../src/anticheat';
import { MemoryStore } from '../src/store';

const PORT = 24000 + Math.floor(Math.random() * 2000);
const URL = `http://127.0.0.1:${PORT}`;
const TOKEN = 'test-admin-token-0123456789abcdef';
const store = new MemoryStore();
let server: ReturnType<typeof createGameServer>['server'];

async function call(path: string, o: { body?: unknown; token?: string } = {}) {
  const r = await fetch(URL + path, {
    method: o.body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) },
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
  return { status: r.status, data: (await r.json().catch(() => null)) as any };
}

beforeAll(async () => {
  process.env.ADMIN_TOKEN = TOKEN;
  const r = createGameServer({ store, authBurst: 100, context: { rankedTeamSize: 1 } });
  server = r.server;
  // die Express-Routen entstehen erst beim Start – Token bis dahin gesetzt lassen
  await server.listen(PORT, '127.0.0.1');
  delete process.env.ADMIN_TOKEN;
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('Admin-API', () => {
  it('Meldungen prüfen, sperren, entsperren, kalibrieren', async () => {
    const reg = await call('/api/auth/register', { body: { name: 'Verdacht_1', password: 'passwort123' } });
    const uid = reg.data.user.id as string;
    await store.saveReport({ matchId: 'm1', reporterId: null, targetId: uid, targetName: 'Verdacht_1', reason: 'auto_aim', auto: true, metrics: { score: 75, kills: 20 }, at: Date.now() - 2000 });
    await store.saveReport({ matchId: 'm2', reporterId: null, targetId: uid, targetName: 'Verdacht_1', reason: 'auto_aim', auto: true, metrics: { score: 62 }, at: Date.now() - 1000 });
    await store.saveReport({ matchId: 'm3', reporterId: null, targetId: uid, targetName: 'Verdacht_1', reason: 'abuse', auto: false, metrics: null, at: Date.now() });

    expect((await call('/api/admin/reports')).status).toBe(401);
    expect((await call('/api/admin/reports', { token: 'x'.repeat(TOKEN.length) })).status).toBe(401);
    const list = await call('/api/admin/reports', { token: TOKEN });
    expect(list.status).toBe(200);
    expect(list.data.reports).toHaveLength(3);
    expect(list.data.reports.every((r: any) => r.status === 'open' && typeof r.id === 'number')).toBe(true);
    expect(list.data.penalties[uid]).toBeNull();

    const [abuse, r62, r75] = list.data.reports;
    expect((await call(`/api/admin/reports/${r75.id}/review`, { token: TOKEN, body: { status: 'confirmed', note: 'Demo geprüft' } })).status).toBe(200);
    expect((await call(`/api/admin/reports/${r62.id}/review`, { token: TOKEN, body: { status: 'dismissed' } })).status).toBe(200);
    expect((await call(`/api/admin/reports/99999/review`, { token: TOKEN, body: { status: 'dismissed' } })).status).toBe(404);
    expect((await call(`/api/admin/reports/${abuse.id}/review`, { token: TOKEN, body: { status: 'gelöscht' } })).status).toBe(400);
    const open = await call('/api/admin/reports?status=open', { token: TOKEN });
    expect(open.data.reports.map((r: any) => r.id)).toEqual([abuse.id]);
    const conf = await call('/api/admin/reports?status=confirmed', { token: TOKEN });
    expect(conf.data.reports[0]).toMatchObject({ id: r75.id, note: 'Demo geprüft' });
    expect(conf.data.reports[0].reviewedAt).toBeGreaterThan(0);

    const cal = await call('/api/admin/calibration', { token: TOKEN });
    expect(cal.data).toMatchObject({ confirmed: 1, dismissed: 1 });
    const at60 = cal.data.table.find((r: any) => r.threshold === 60);
    expect(at60).toMatchObject({ hits: 1, falseAlarms: 1, missed: 0 });
    expect(cal.data.table.find((r: any) => r.threshold === 70)).toMatchObject({ hits: 1, falseAlarms: 0 });

    // Ranked-Sperre greift in der Warteschlange und lässt sich aufheben
    expect((await call('/api/admin/penalty', { token: TOKEN, body: { userId: uid, hours: 24, reason: 'Zielhilfe bestätigt' } })).data.ok).toBe(true);
    const c = new Client(URL);
    c.auth.token = reg.data.token;
    await expect(c.joinOrCreate('ranked_queue')).rejects.toThrow(/Sperre/);
    expect((await call('/api/admin/reports', { token: TOKEN })).data.penalties[uid].reason).toBe('Zielhilfe bestätigt');
    expect((await call('/api/admin/penalty', { token: TOKEN, body: { userId: uid, hours: 0, reason: 'aufgehoben' } })).data.ok).toBe(true);
    const q = await c.joinOrCreate('ranked_queue');
    await q.leave();
    expect((await call('/api/admin/penalty', { token: TOKEN, body: { userId: 'nicht-da', hours: 1, reason: 'x' } })).status).toBe(404);
  });

  it('Kalibrierungstabelle zählt Treffer, Fehlalarme und Übersehene je Schwelle', () => {
    const t = calibrationTable(
      [
        { score: 80, verdict: 'confirmed' },
        { score: 45, verdict: 'confirmed' },
        { score: 65, verdict: 'dismissed' },
        { score: 10, verdict: 'dismissed' },
      ],
      [40, 60, 70],
    );
    expect(t[0]).toMatchObject({ threshold: 40, hits: 2, falseAlarms: 1, missed: 0, recall: 1 });
    expect(t[1]).toMatchObject({ threshold: 60, hits: 1, falseAlarms: 1, missed: 1, precision: 0.5, recall: 0.5 });
    expect(t[2]).toMatchObject({ threshold: 70, hits: 1, falseAlarms: 0, precision: 1 });
    expect(calibrationTable([], [50])[0]).toMatchObject({ precision: null, recall: null });
  });
});
