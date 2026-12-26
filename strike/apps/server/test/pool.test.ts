/** Matches auf mehrere Prozesse verteilt: Verteilung, Übergabe der Verbindung, Absturz eines Prozesses, geordnetes Beenden. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { matchMaker } from '@colyseus/core';
import { Client, type Room } from '@colyseus/sdk';
import { MSG } from '@strike/shared';
import { createGameServer } from '../src/app';
import { MemoryStore } from '../src/store';

const PORT = 28000 + Math.floor(Math.random() * 2000);
const URL = `http://127.0.0.1:${PORT}`;
let game: ReturnType<typeof createGameServer>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T | Promise<T>, ms = 8000, label = 'Bedingung'): Promise<NonNullable<T>> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v as NonNullable<T>;
    if (Date.now() - t0 > ms) throw new Error(`Timeout: ${label}`);
    await wait(25);
  }
}
async function api<T = any>(path: string, body?: unknown, token?: string): Promise<T> {
  const r = await fetch(URL + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await r.json()) as T;
}
async function play(mapId: string) {
  const { token } = await api<{ token: string }>('/api/auth/guest', { name: 'Kern' });
  const c = new Client(URL);
  c.auth.token = token;
  const room: Room = await c.joinOrCreate('casual', { mapId });
  const p = { token, room, snaps: 0, closed: 0 };
  room.reconnection.enabled = false;
  // Wie ein echter Spieler ab und zu melden, sonst legt der Server nach 64 KB eine Sendepause ein
  room.onMessage(MSG.SNAP, () => ++p.snaps % 32 || room.send(MSG.ALIVE));
  room.onMessage('*', () => {});
  room.onLeave((code) => (p.closed = code || 1));
  return p;
}
/** Prozess-Kennung aus der Adresse der Verbindung */
const processOf = (r: Room) => new globalThis.URL((r.connection as unknown as { url: string }).url).pathname.split('/')[1];

beforeAll(async () => {
  game = createGameServer({ store: new MemoryStore(), authBurst: 1000, metrics: true, workers: 2 });
  await game.server.listen(PORT, '127.0.0.1');
}, 60_000);
afterAll(() => game.server.gracefullyShutdown(false));

describe('Arbeitsprozesse', () => {
  it('verteilt Matches auf verschiedene Prozesse, ein zweiter Spieler landet im selben Match', async () => {
    expect((await api('/api/health')).workers).toBe(2);
    const a = await play('dustfront');
    const b = await play('neon');
    const c = await play('dustfront');
    expect(processOf(a.room)).not.toBe(processOf(b.room));
    expect(c.room.roomId).toBe(a.room.roomId);
    await until(() => a.snaps > 20 && b.snaps > 20 && c.snaps > 20, 8000, 'Snapshots aus beiden Prozessen');

    // Raumliste, laufendes Match und Messwerte kommen aus allen Prozessen zusammen
    const list = await until(async () => {
      const { servers } = await api<{ servers: { roomId: string; mapId: string; humans: number }[] }>('/api/servers?mode=casual');
      return servers.find((s) => s.roomId === a.room.roomId)?.humans === 2 && servers;
    });
    expect((list as { mapId: string }[]).map((s) => s.mapId).sort()).toEqual(['dustfront', 'neon']);
    expect((await api('/api/me', undefined, b.token)).activeMatch).toMatchObject({ roomId: b.room.roomId, mode: 'casual' });
    const m = await api<{ rooms: unknown[]; processes: { rooms: number }[] }>('/api/metrics');
    expect(m.processes.map((p) => p.rooms)).toEqual([0, 1, 1]); // der Hauptprozess führt selbst kein Match aus
    expect(m.rooms).toHaveLength(2);
    await Promise.all([a, b, c].map((p) => p.room.leave(true)));
    await until(async () => !(await api('/api/servers?mode=casual')).servers.length, 8000, 'Räume geschlossen');
    expect((await api('/api/me', undefined, b.token)).activeMatch).toBeNull();
  }, 30_000);

  it('stürzt ein Prozess ab, laufen die Matches der anderen weiter; er wird ersetzt', async () => {
    const hit = await play('ironworks');
    let ok = await play('frostline');
    for (const id of ['neon', 'dustfront', 'terrarium']) {
      if (processOf(ok.room) !== processOf(hit.room)) break; // je nach Auslastung landet der zweite im selben Prozess
      await ok.room.leave(true);
      ok = await play(id);
    }
    await until(() => hit.snaps && ok.snaps);
    const pid = game.pool!.pids.get(processOf(hit.room))!;
    expect(game.pool!.pids.get(processOf(ok.room))).not.toBe(pid);
    process.kill(pid, 'SIGKILL');
    await until(() => hit.closed, 5000, 'Verbindung des abgestürzten Prozesses endet');
    const n = ok.snaps;
    await until(() => ok.snaps > n + 30, 5000, 'das andere Match läuft weiter');
    expect(ok.closed).toBe(0);
    await until(async () => !(await api('/api/me', undefined, hit.token)).activeMatch, 3000, 'Spieler ist wieder frei');
    expect((await api('/api/servers?mode=casual')).servers.map((s: { roomId: string }) => s.roomId)).toEqual([ok.room.roomId]);
    await until(() => game.pool!.alive === 2, 30_000, 'Ersatzprozess');
    expect([...game.pool!.pids.values()]).not.toContain(pid);
    // Der Ersatz nimmt Matches an
    const c = await play('ironworks');
    await until(() => c.snaps > 5, 8000, 'Match nach dem Absturz');
    expect(game.pool!.pids.has(processOf(c.room))).toBe(true);
    await Promise.all([ok, c].map((p) => p.room.leave(true)));
  }, 60_000);

  it('fallen alle Prozesse zugleich aus, laufen neue Matches so lange im Hauptprozess', async () => {
    for (const pid of game.pool!.pids.values()) process.kill(pid, 'SIGKILL');
    await until(() => game.pool!.alive === 0, 3000, 'alle Prozesse weg');
    const a = await play('neon');
    expect(processOf(a.room)).toBe(matchMaker.processId);
    await until(() => a.snaps > 5, 8000, 'Match im Hauptprozess');
    await until(() => game.pool!.alive === 2, 30_000, 'Ersatzprozesse');
    const n = a.snaps;
    await until(() => a.snaps > n + 5, 5000, 'Match läuft weiter');
    await a.room.leave(true);
  }, 60_000);

  it('beendet beim Herunterfahren auch die Arbeitsprozesse und schließt die Verbindungen', async () => {
    const a = await play('terrarium');
    await until(() => a.snaps);
    const pids = game.pool!.pids;
    await game.server.gracefullyShutdown(false);
    await until(() => a.closed, 5000, 'Verbindung geschlossen');
    expect(pids.size).toBe(2);
    for (const pid of pids.values()) expect(() => process.kill(pid, 0)).toThrow();
  }, 30_000);
});
