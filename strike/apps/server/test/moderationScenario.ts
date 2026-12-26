import { expect } from 'vitest';
import { ERROR_MAX, REPORT_CHAT_DAYS, type ErrorEntry, type Store } from '../src/store';

/** Chatsperre, Umbenennen und Aufbewahrung der Chatzeilen: gegen den Speicher im RAM und gegen PostgreSQL */
export async function moderationScenario(store: Store, tag: string) {
  const a = await store.createUser(`Laut${tag}`, 'hash', false);
  const b = await store.createUser(`Leise${tag}`, 'hash', false);
  expect(a.chatUntil).toBeNull();
  expect(await store.chatBans([a.id, b.id])).toEqual([]);
  const until = Date.now() + 3600_000;
  expect(await store.setChatBan(a.id, until)).toBe(true);
  expect(await store.setChatBan('00000000-0000-0000-0000-000000000000', until)).toBe(false);
  const [ban, ...rest] = await store.chatBans([a.id, b.id]);
  expect(rest).toEqual([]);
  expect(ban.id).toBe(a.id);
  expect(Math.abs(ban.until - until)).toBeLessThan(5);
  expect(Date.parse((await store.userData(a.id))!.chatsperre!)).toBeCloseTo(until, -1);
  expect((await store.userData(b.id))!.chatsperre).toBeNull();
  await store.setChatBan(a.id, Date.now());
  expect(await store.chatBans([a.id])).toEqual([]);

  // Chatzeilen an einer Meldung verschwinden nach der Frist, die Meldung selbst bleibt
  const line = { at: 1, team: false, text: 'böse' };
  const rep = { matchId: `${tag}-chat`, reporterId: b.id, targetId: a.id, targetName: a.name, reason: 'abuse' as const, auto: false, metrics: { chat: [line] } };
  await store.saveReport({ ...rep, at: Date.now() - (REPORT_CHAT_DAYS + 1) * 86_400_000 });
  await store.saveReport({ ...rep, metrics: { chat: [line] }, at: Date.now() });
  await store.purge(new Set([a.id, b.id]));
  const mine = (await store.reports(500)).filter((r) => r.matchId === rep.matchId);
  expect(mine.map((r) => (r.metrics as { chat?: unknown }).chat)).toEqual([[line], undefined]);

  // Umbenennen: überall der neue Name; der alte führt nur noch bei der Anmeldung zum Konto
  expect(await store.rename(a.id, b.name)).toBe(false);
  expect(await store.rename(a.id, `Neu${tag}`)).toBe(true);
  expect(await store.userByName(a.name)).toBeNull();
  expect((await store.userByFormerName(a.name.toUpperCase()))?.name).toBe(`Neu${tag}`);
  expect((await store.reports(500)).filter((r) => r.matchId === rep.matchId).every((r) => r.targetName === `Neu${tag}`)).toBe(true);
  await store.deleteUser(a.id);
  await store.deleteUser(b.id);
  expect(await store.userByFormerName(a.name)).toBeNull();
}

/** Fehler zusammenfassen, zählen, abhaken, begrenzen */
export async function errorScenario(store: Store) {
  const e = (fp: string, browser: string | null = null): ErrorEntry => ({ fp, side: 'client', kind: 'fehler', message: `m ${fp}`, stack: 's', place: 'menu', version: '1', browser });
  await store.clearErrors();
  await store.saveError(e('a', 'Chrome 1 · Windows'));
  await store.saveError(e('b'));
  await store.saveError(e('a', 'Chrome 1 · Windows'));
  await store.saveError({ ...e('a', 'Firefox 2 · Linux'), place: 'casual neon' });
  const [a, b, ...rest] = await store.errors();
  expect(rest).toEqual([]);
  expect(a).toMatchObject({ fp: 'a', count: 3, place: 'casual neon', browsers: { 'Chrome 1 · Windows': 2, 'Firefox 2 · Linux': 1 } });
  expect(b).toMatchObject({ fp: 'b', count: 1, browsers: {} });
  expect(a.lastAt).toBeGreaterThanOrEqual(a.firstAt);
  for (let i = 0; i < 20; i++) await store.saveError(e('b', `Chrome ${i} · Windows`));
  expect(Object.keys((await store.errors())[0].browsers)).toHaveLength(12);
  expect(await store.clearErrors('b')).toBe(1);
  expect(await store.clearErrors('b')).toBe(0);
  for (let i = 0; i < ERROR_MAX; i++) await store.saveError(e(`n${i}`));
  const all = await store.errors();
  expect(all).toHaveLength(ERROR_MAX);
  expect(all.some((x) => x.fp === 'a')).toBe(false); // der am längsten nicht mehr aufgetretene fällt weg
  expect(await store.clearErrors()).toBe(ERROR_MAX);
}
