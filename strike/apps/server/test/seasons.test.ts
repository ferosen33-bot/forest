/**
 * Saisons: Soft-Reset (rein), Saisonwechsel im Speicher, Admin-Endpunkt und Anzeige in /api/me und der Rangliste.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RATING, softResetMmr } from '@strike/shared';
import { createGameServer } from '../src/app';
import { MemoryStore } from '../src/store';
import { fullSeason } from './fullSeason';
import { seasonScenario } from './seasonScenario';

describe('Soft-Reset', () => {
  it('zieht das MMR zur Hälfte zur Startwertung', () => {
    expect(softResetMmr(RATING.start)).toBe(RATING.start);
    expect(softResetMmr(2000)).toBe(1500);
    expect(softResetMmr(600)).toBe(800);
    // Reihenfolge bleibt erhalten
    expect(softResetMmr(1801)).toBeGreaterThan(softResetMmr(1799));
  });

  it('MemoryStore: Saisonwechsel archiviert, setzt zurück, neue Spiele zählen neu', async () => {
    await seasonScenario(new MemoryStore(), 'mem');
  });

  it('zwei komplette Saisons mit Spielersuche, Wertung und Belohnungen: Rang folgt der wahren Stärke, das Mittel bleibt stehen', async () => {
    const { one, two } = await fullSeason(new MemoryStore(), 'Ganz', { players: 60, evenings: 20 });
    if (process.env.SEASON_STATS) console.log(JSON.stringify({ one, two }));
    for (const s of [one, two]) {
      expect(s.matches).toBeGreaterThan(100);
      // Rangfolge der Wertung gegen die verborgene Stärke (1 = gleich); allein nach Siegen waren es 0,52
      expect(s.corr).toBeGreaterThan(0.85);
      expect(Math.abs(s.meanMmr - RATING.start)).toBeLessThan(40);
    }
  });
});

const PORT = 26500 + Math.floor(Math.random() * 1500);
const URL = `http://127.0.0.1:${PORT}`;
const TOKEN = 'test-admin-token-season-0123456789';
const store = new MemoryStore();
let srv: ReturnType<typeof createGameServer>;

async function call(path: string, o: { body?: unknown; token?: string } = {}) {
  const r = await fetch(URL + path, {
    method: o.body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) },
    body: o.body === undefined ? undefined : JSON.stringify(o.body),
  });
  return { status: r.status, data: (await r.json().catch(() => null)) as any };
}

describe('Saison-API', () => {
  beforeAll(async () => {
    process.env.ADMIN_TOKEN = TOKEN;
    srv = createGameServer({ store, authBurst: 100, context: { rankedTeamSize: 1 } });
    await srv.server.listen(PORT, '127.0.0.1');
    delete process.env.ADMIN_TOKEN;
  });
  afterAll(async () => {
    await srv.server.gracefullyShutdown(false);
  });

  it('Saisonwechsel nur als Betreiber, nicht während laufender Ranked-Matches (außer erzwungen), sichtbar im Profil', async () => {
    const reg = await call('/api/auth/register', { body: { name: 'Saisonspieler', password: 'passwort123' } });
    const tok = reg.data.token as string;
    const uid = reg.data.user.id as string;
    let me = await call('/api/me', { token: tok });
    expect(me.data.season).toMatchObject({ id: 1, name: 'Saison 1' });
    expect(me.data.pastSeasons).toEqual([]);
    expect((await call('/api/leaderboard')).data).toMatchObject({ season: 1, seasonName: 'Saison 1' });

    expect((await call('/api/admin/season/rollover', { body: {} })).status).toBe(401);
    srv.ctx.activeMatches.set('jemand', { roomId: 'r1', mode: 'competitive', ranked: true });
    const busy = await call('/api/admin/season/rollover', { token: TOKEN, body: {} });
    expect(busy.status).toBe(409);
    expect((await call('/api/admin/season', { token: TOKEN })).data).toMatchObject({ season: { id: 1 }, activeRanked: 1, keep: 0.5 });
    srv.ctx.activeMatches.delete('jemand');

    // Spieler hat eine Ranked-Partie in Saison 1
    await store.saveMatch(
      { matchId: 'api-1', mode: 'competitive', ranked: true, mapId: 'dustfront', winner: 1, score: [13, 2], rounds: 15, durationSec: 1200, players: [{ id: 1, name: 'Saisonspieler', team: 1, bot: false, kills: 12, deaths: 3, assists: 1, hs: 5, shots: 100, hits: 50, damage: 1500, mvps: 2, abandoned: false }] },
      new Map([[1, { userId: uid, mmrBefore: 1000, mmrDelta: 64 }]]),
    );
    const ok = await call('/api/admin/season/rollover', { token: TOKEN, body: { name: 'Saison 2 – Frost' } });
    expect(ok.status).toBe(200);
    expect(ok.data).toMatchObject({ from: { id: 1 }, to: { id: 2, name: 'Saison 2 – Frost' }, archived: 1 });

    me = await call('/api/me', { token: tok });
    expect(me.data.season).toMatchObject({ id: 2, name: 'Saison 2 – Frost' });
    expect(me.data.pastSeasons).toEqual([{ season: 1, name: 'Saison 1', rank: 'Unplatziert', matches: 1 }]);
    expect(me.data.placement).toEqual({ played: 0, of: RATING.placementMatches });
    expect(me.data.rankedMatches).toBe(0);
    expect((await call('/api/leaderboard')).data).toMatchObject({ season: 2, seasonName: 'Saison 2 – Frost', entries: [] });
    // kein MMR in öffentlichen Antworten
    expect(JSON.stringify(me.data.pastSeasons)).not.toMatch(/mmr/i);
  });
});
