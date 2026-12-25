import { expect } from 'vitest';
import type { MatchResult } from '@strike/shared';
import { GONE, type Store } from '../src/store';

const match = (matchId: string, names: [string, boolean][]): MatchResult => ({
  matchId,
  mode: 'competitive',
  ranked: true,
  mapId: 'dustfront',
  winner: 1,
  score: [13, 7],
  rounds: 20,
  durationSec: 1800,
  players: names.map(([name, bot], i) => ({ id: i + 1, name, team: i % 2 ? 2 : 1, bot, kills: 5 + i, deaths: 3, assists: 1, hs: 1, shots: 50, hits: 20, damage: 700, mvps: 1, abandoned: false })),
});

/** Konto löschen, Daten herunterladen, Aufräumen: läuft gegen den Speicher im RAM und gegen PostgreSQL. `age` macht ein Konto älter. */
export async function accountScenario(store: Store, tag: string, age: (id: string, hours: number) => Promise<void>, ageMatch: (id: string, days: number) => Promise<void>) {
  const a = await store.createUser(`Weg${tag}`, 'scrypt$x$y', false, 'code-a');
  const b = await store.createUser(`Bleibt${tag}`, 'scrypt$x$y', false);
  expect((await store.userById(a.id))?.recoveryHash).toBe('code-a');
  expect((await store.userById(b.id))?.recoveryHash).toBeNull();
  for (const [h, id] of [['a1', a.id], ['a2', a.id], ['b1', b.id]]) await store.createSession(tag + h, id, 600);

  const both = new Map([
    [1, { userId: a.id, mmrBefore: 1000, mmrDelta: 20 }],
    [2, { userId: b.id, mmrBefore: 1000, mmrDelta: -20 }],
  ]);
  await store.saveMatch(match(`${tag}-m1`, [[a.name, false], [b.name, false], ['BOT Kilo', true]]), both, null);
  await store.saveReplay(`${tag}-m1`, new Uint8Array([1, 2, 3]));
  await store.saveMatch(match(`${tag}-m2`, [[b.name, false]]), new Map([[1, { userId: b.id }]]), null);
  await store.saveReplay(`${tag}-m2`, new Uint8Array([4, 5]));
  await store.setPenalty(a.id, Date.now() + 60_000, 'Test');
  const rep = { matchId: `${tag}-m1`, reason: 'aim' as const, auto: false, metrics: null, at: Date.now() };
  await store.saveReport({ ...rep, reporterId: b.id, targetId: a.id, targetName: a.name });
  await store.saveReport({ ...rep, reporterId: a.id, targetId: b.id, targetName: b.name });
  const mine = async () => (await store.reports(500)).filter((r) => r.matchId === `${tag}-m1`);
  expect(await mine()).toHaveLength(2);

  // Auskunft: vollständig, aber ohne Passwort- oder Code-Hash und ohne fremde Namen
  const data = (await store.userData(a.id))!;
  expect(data.konto).toMatchObject({ name: a.name, gast: false, mmr: 1020, rankedMatches: 1, wiederherstellungscode: true });
  expect(Date.now() - Date.parse(data.konto.erstellt)).toBeLessThan(60_000);
  expect(data.sitzungen).toHaveLength(2);
  expect(data.sperre?.grund).toBe('Test');
  expect(data.matches.map((m) => m.matchId)).toEqual([`${tag}-m1`]);
  expect(data.meldungen).toMatchObject({ abgegeben: [{ match: `${tag}-m1`, grund: 'aim' }], erhalten: 1 });
  for (const secret of ['scrypt', 'code-a', b.name, `${tag}a1`]) expect(JSON.stringify(data)).not.toContain(secret);

  // Passwort und Sitzungen
  await store.setPassword(b.id, 'neu');
  await store.setRecovery(b.id, 'code-b');
  expect(await store.userById(b.id)).toMatchObject({ passHash: 'neu', recoveryHash: 'code-b' });
  await store.deleteSessions(a.id, `${tag}a2`);
  expect(await store.sessionUser(`${tag}a1`)).toBeNull();
  expect((await store.sessionUser(`${tag}a2`))?.id).toBe(a.id);

  // Löschen: Name überall weg, Mitspieler behält sein Match
  expect(await store.deleteUser(a.id)).toBe(true);
  expect(await store.deleteUser(a.id)).toBe(false);
  expect(await store.userById(a.id)).toBeNull();
  expect(await store.userByName(a.name)).toBeNull();
  expect(await store.sessionUser(`${tag}a2`)).toBeNull();
  expect((await store.sessionUser(`${tag}b1`))?.id).toBe(b.id);
  expect(await store.getPenalty(a.id)).toBeNull();
  expect(await store.userData(a.id)).toBeNull();
  expect(await store.history(a.id, 10)).toEqual([]);
  expect((await store.history(b.id, 10)).map((h) => [h.matchId, h.replay]).sort()).toEqual([[`${tag}-m1`, false], [`${tag}-m2`, true]]);
  expect(await mine()).toMatchObject([{ reporterId: null, targetId: b.id }]);

  // Nachzügler nach dem Löschen: Match wird trotzdem gespeichert, ohne Namen und ohne Aufzeichnung; Strafe und Meldung verpuffen
  await store.saveMatch(match(`${tag}-m3`, [[a.name, false], [b.name, false]]), both, null);
  await store.saveReplay(`${tag}-m3`, new Uint8Array([6]));
  expect((await store.history(b.id, 10)).find((h) => h.matchId === `${tag}-m3`)).toMatchObject({ kills: 6, replay: false });
  expect(await store.setPenalty(a.id, Date.now() + 1000, 'zu spät')).toBe(0);
  await store.saveReport({ ...rep, reporterId: b.id, targetId: a.id, targetName: a.name });
  await store.saveReport({ ...rep, reporterId: a.id, targetId: b.id, targetName: b.name });
  expect((await mine()).map((r) => r.targetId)).toEqual([b.id, b.id]);

  // Aufräumen: nur alte Gäste ohne gültige Sitzung und nicht im Match
  const guest = async (n: string, hours: number, ttl?: number) => {
    const g = await store.createUser(`${n}${tag}`, null, true);
    if (ttl !== undefined) await store.createSession(`${tag}${n}`, g.id, ttl);
    await age(g.id, hours);
    return g.id;
  };
  const old = await guest('Alt', 72, -10),
    out = await guest('Aus', 30),
    fresh = await guest('Neu', 1),
    on = await guest('An', 47, 600),
    busy = await guest('Spielt', 72);
  await store.saveMatch(match(`${tag}-m4`, [[`Alt${tag}`, false], [b.name, false]]), new Map([[1, { userId: old }], [2, { userId: b.id }]]), null);
  await store.saveReplay(`${tag}-m4`, new Uint8Array([7]));
  await age(b.id, 24 * 400);
  await ageMatch(`${tag}-m2`, 31);
  const r = await store.purge(new Set([busy]));
  expect(r.guests).toBeGreaterThanOrEqual(2);
  expect(r.sessions).toBeGreaterThanOrEqual(1);
  expect(await Promise.all([old, out, fresh, on, busy, b.id].map(async (id) => !!(await store.userById(id))))).toEqual([false, false, true, true, true, true]);
  // Aufzeichnungen mit Gästen bleiben bis zu ihrem eigenen Ablauf
  const replay = async (m: string) => (await store.history(b.id, 10)).find((h) => h.matchId === `${tag}-${m}`)?.replay;
  expect(await replay('m4')).toBe(true);
  expect(await replay('m2')).toBe(false); // 31 Tage alt
  return { gone: a.name, GONE };
}
