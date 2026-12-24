/** Aufzeichnung am echten Server: entsteht beim Matchende, nur Beteiligte dürfen sie laden. */
import { inflateRawSync } from 'node:zlib';
import { matchMaker } from '@colyseus/core';
import { Client } from '@colyseus/sdk';
import { GAME, ReplayFile } from '@strike/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MatchRoom } from '../src/rooms/MatchRoom';
import { createGameServer } from '../src/app';
import { MemoryStore } from '../src/store';

const PORT = 25000 + Math.floor(Math.random() * 1900);
const URL = `http://127.0.0.1:${PORT}`;
let server: ReturnType<typeof createGameServer>['server'];

async function guest(name: string) {
  const r = await fetch(`${URL}/api/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
  return ((await r.json()) as { token: string }).token;
}
const get = (path: string, token?: string) => fetch(URL + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

beforeAll(async () => {
  server = createGameServer({ store: new MemoryStore(), authBurst: 1000 }).server;
  await server.listen(PORT, '127.0.0.1');
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
});

describe('Aufzeichnung auf dem Server', () => {
  it('liegt nach dem Match im Verlauf, enthält keine Benutzer-IDs und ist für Unbeteiligte gesperrt', async () => {
    const token = await guest('Zuschauer');
    const other = await guest('Fremder');
    const c = new Client(URL);
    c.auth.token = token;
    const room = await c.create('casual', { mapId: 'dustfront' });
    room.onMessage('*', () => {});
    const local = matchMaker.getLocalRoomById(room.roomId) as unknown as MatchRoom & { sendSnapshots(): void; sim: MatchRoom['sim'] };
    // 25 s Spielzeit im Zeitraffer, dann Matchende
    for (let i = 0; i < 25 * GAME.tickRate; i++) {
      local.sim.step();
      if (local.sim.tick % GAME.snapshotEvery === 0) local.sendSnapshots();
    }
    local.sim.onMatchEnd!(1);
    type Row = { matchId: string; replay: boolean };
    let row: Row | undefined;
    for (let i = 0; i < 100 && !row?.replay; i++) {
      await new Promise((r) => setTimeout(r, 30));
      row = ((await (await get('/api/history', token)).json()) as { history: Row[] }).history[0];
    }
    expect(row?.replay).toBe(true);
    const path = `/api/replays/${encodeURIComponent(row!.matchId)}`;
    expect((await get(path)).status).toBe(401);
    expect((await get(path, other)).status).toBe(404);
    expect((await get('/api/replays/gibt-es-nicht', token)).status).toBe(404);
    const res = await get(path, token);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toContain('private');
    const f = new ReplayFile(new Uint8Array(await res.arrayBuffer()), (b) => new Uint8Array(inflateRawSync(b)));
    expect(f.head).toMatchObject({ map: 'dustfront', mode: 'casual', matchId: row!.matchId });
    expect(f.head.to - f.head.from).toBeGreaterThan(24 * GAME.tickRate);
    expect(f.head.result!.players.filter((p) => !p.bot).map((p) => p.name).join()).toContain('Zuschauer');
    expect(JSON.stringify(f.head)).not.toContain('userId');
    expect((await f.block(1)).filter((x) => 'snap' in x).length).toBeGreaterThan(100);
    await room.leave();
  });
});
