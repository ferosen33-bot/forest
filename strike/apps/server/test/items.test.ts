/** Kisten über die Schnittstelle: Der Server zieht, zählt und lehnt ab; Getragenes sehen die anderen nur, wenn man es besitzt */
import { Client } from '@colyseus/sdk';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { itemOf, MSG, RosterReader, type RosterEntry, type WireRoster } from '@strike/shared';
import { createGameServer } from '../src/app';
import { MemoryStore } from '../src/store';
import { bookScenario } from './bookScenario';
import { itemScenario } from './itemScenario';

const PORT = 27000 + Math.floor(Math.random() * 2000);
const store = new MemoryStore();
let server: ReturnType<typeof createGameServer>['server'];
beforeAll(async () => {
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
const until = async (f: () => unknown, what: string) => {
  for (let i = 0; i < 100; i++) {
    if (f()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Zeit abgelaufen: ${what}`);
};

describe('Kisten', () => {
  it('Regeln im Speicher', () => itemScenario(new MemoryStore(), 'Mem'));
  it('Buch der Nächte und Schichtbuch im Speicher', () => bookScenario(new MemoryStore(), 'Mem'));

  it('öffnen, bauen und Fehler über HTTP', async () => {
    const a = (await api('/auth/guest', { name: 'Kistenfan' })).data;
    expect((await api('/me', undefined, a.token)).data.supply).toMatchObject({ tokens: 2, opened: 0 });
    expect((await api('/cases/open', { case: 'harbor' })).status).toBe(401);
    for (const bad of [undefined, 'gold', '__proto__', 5]) expect((await api('/cases/open', { case: bad }, a.token)).status).toBe(400);
    const one = await api('/cases/open', { case: 'night' }, a.token);
    expect(one.status).toBe(200);
    expect(itemOf(one.data.drop.item)?.case).toBe('night');
    expect(one.data).toMatchObject({ items: [one.data.drop.item], supply: { tokens: 1, opened: 1 } });
    // Ein mitgeschicktes Wunschergebnis zählt nicht
    await api('/cases/open', { case: 'night', item: 'p_prisma', tokens: 99 }, a.token);
    const none = await api('/cases/open', { case: 'night' }, a.token);
    expect(none.status).toBe(409);
    expect(none.data.error).toMatch(/Kistenmarke/);
    expect((await api('/cases/craft', { item: 'p_koi' }, a.token)).status).toBe(409);
    expect((await api('/cases/craft', { item: 'gold' }, a.token)).status).toBe(400);
    const me = (await api('/me', undefined, a.token)).data;
    expect(me.supply).toMatchObject({ tokens: 0, opened: 2 });
    expect(me.career.items).toHaveLength(2);
  });

  it('Handschuhe und Kleidung: andere sehen nur, was man besitzt', async () => {
    const [a, b] = await Promise.all(['Modisch', 'Blick'].map(async (name) => (await api('/auth/guest', { name })).data));
    await store.saveMatch(
      { matchId: 'mode-1', mode: 'casual', ranked: false, mapId: 'neon', winner: 1, score: [8, 2], rounds: 10, durationSec: 600, players: [{ id: 1, name: 'Modisch', team: 1, bot: false, kills: 1, deaths: 0, assists: 0, hs: 0, shots: 1, hits: 1, damage: 100, mvps: 0, abandoned: false }] },
      new Map([[1, { userId: a.user.id, supply: 9000 }]]),
    );
    // Hafenkiste, bis die Lederhandschuhe dabei sind
    let items: string[] = [];
    for (let i = 0; i < 90 && !items.includes('g_leather'); i++) items = (await store.openCase(a.user.id, 'harbor', (n) => i % n))!.items;
    expect(items).toContain('g_leather');
    const join = async (token: string) => {
      const c = new Client(`http://127.0.0.1:${PORT}`),
        reader = new RosterReader();
      c.auth.token = token;
      const room = await c.joinOrCreate('hub', {});
      const s = { room, you: 0, roster: [] as RosterEntry[] };
      room.onMessage(MSG.INFO, (m: { you: number }) => (s.you = m.you));
      room.onMessage(MSG.ROSTER, (r: WireRoster) => (s.roster = reader.read(r) ?? s.roster));
      room.onMessage('*', () => {});
      await until(() => s.you && s.roster.length, 'Basis');
      return s;
    };
    const ra = await join(a.token),
      rb = await join(b.token);
    const seen = () => rb.roster.find((p) => p.id === ra.you);
    ra.room.send(MSG.WEAR, { glove: 'g_leather', outfit: 'o_hazard' });
    await until(() => seen()?.gl, 'Handschuhe');
    expect(seen()).toMatchObject({ gl: 'g_leather' });
    expect(seen()!.of).toBeUndefined();
    rb.room.send(MSG.WEAR, { glove: 'g_leather' });
    await new Promise((r) => setTimeout(r, 400));
    expect(rb.roster.find((p) => p.id === rb.you)!.gl).toBeUndefined();
    ra.room.send(MSG.WEAR, {});
    await until(() => seen() && !seen()!.gl, 'ausgezogen');
    await ra.room.leave();
    await rb.room.leave();
  });
});
