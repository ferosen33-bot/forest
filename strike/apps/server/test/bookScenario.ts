import { expect } from 'vitest';
import { nightStats, rungOf, SHIFT, type CurfewResult, type FileTally, type ShiftResult } from '@strike/shared';
import { bookEdit, type Settle } from '../src/books';
import type { Store } from '../src/store';

/** Akte und Fortschritt in SPERRSTUNDE und LETZTE SCHICHT: läuft gegen den Speicher im RAM und gegen PostgreSQL */
export async function bookScenario(store: Store, tag: string) {
  const u = await store.createUser(`Nacht${tag}`, null, true);
  const first = await store.books(u.id);
  expect(first.night).toMatchObject({ fame: 0, tool: 0 });
  expect(first.night.jobs).toHaveLength(3);
  expect(first.shift).toMatchObject({ tier: 0, runs: 0 });
  // Die gezogenen Aufträge bleiben beim zweiten Lesen dieselben
  expect(await store.books(u.id)).toEqual(first);

  const res: CurfewResult = { win: 0, night: 0, squads: [[300, 0, 1], [100, 0, 1], [0, 0, 0], [0, 0, 0]], players: [[1, 0, 300, 0, 1, []], [2, 1, 100, 0, 1, []]] };
  const night: Settle = { mode: 'curfew', res, id: 1, stats: { ...nightStats(), crates: 5, seat: 1, won: 1 }, tool: 0 };
  // Dieselbe Runde zweimal gleichzeitig abgerechnet: zählt einmal
  const both = await Promise.all([store.settle(u.id, `${tag}-n1`, night, null), store.settle(u.id, `${tag}-n1`, night, null)]);
  expect(both.filter(Boolean)).toHaveLength(1);
  const r = both.find(Boolean)!;
  expect(r.night!.fame.map((f) => f[0])).toContain('Sieg mit dem Trupp');
  const after = await store.books(u.id);
  expect(after).toEqual(r.books);
  const gained = r.night!.fame.reduce((n, f) => n + f[1], 0);
  expect(gained).toBeGreaterThan(50);
  expect(after.night.fame).toBeGreaterThanOrEqual(gained);

  // Schicht: Ruf gilt gemeinsam, Kistenmarken landen im Nachschub, die nächste Stufe geht auf
  const tokens = (await store.inventory(u.id)).supply.tokens;
  const shift: ShiftResult = { win: true, wave: SHIFT.waves, tier: 0, time: 900, crew: [[1, 'x', 0, 60, 9000, 2, 0, 1]], bosses: 2, storms: 1, tasks: 2 };
  const s = (await store.settle(u.id, `${tag}-s1`, { mode: 'shift', res: shift, id: 1, up: [] }, null))!;
  expect(s.shift).toBeDefined();
  expect(s.books.shift.wins[0]).toBe(1);
  expect(s.books.night.fame).toBeGreaterThan(after.night.fame);
  expect((await store.inventory(u.id)).supply.tokens).toBe(tokens + s.tokens);
  expect(s.tokens).toBeGreaterThan(0);

  // Die Akte: zählt in jedem Modus, auch hier jede Runde nur einmal; Lohn geht in den Nachschub, die Stufe in die Laufbahn
  const t: FileTally = { mode: 'casual', map: 'neon', won: true, secs: 1200, kills: 24, hs: 9, assists: 3, damage: 2600, mvps: 4, guns: { ak: 20, p9: 4 }, waves: 0, value: 0, seat: false };
  expect((await store.editBooks(u.id, { take: 'antenne' })).file.jobs).toEqual({ antenne: 0 });
  expect((await store.editBooks(u.id, { take: 'rune' })).file.jobs).toEqual({ antenne: 0 });
  const bag = (await store.inventory(u.id)).supply;
  const [f1, f2] = await Promise.all([store.settle(u.id, `${tag}-c1`, null, t), store.settle(u.id, `${tag}-c1`, null, t)]);
  expect([f1, f2].filter(Boolean)).toHaveLength(1);
  const f = (f1 ?? f2)!;
  expect(f.night).toBeUndefined();
  expect(f.books.file).toMatchObject({ guns: { ak: 20, p9: 4 }, jobs: { antenne: 1 } });
  expect(f.books.night).toEqual(s.books.night);
  const end = (await store.settle(u.id, `${tag}-c2`, null, t))!;
  expect(end.file!.jobs).toEqual([{ who: 'antenne', ch: 0, from: 1, to: 2, done: true }]);
  expect(end.books.file.bonds).toEqual({ antenne: 1 });
  const paid = (await store.inventory(u.id)).supply;
  expect([paid.tokens - bag.tokens, paid.shards - bag.shards]).toEqual([f.tokens + end.tokens, f.shards + end.shards]);
  expect((await store.career(u.id)).level).toBe(rungOf(end.books.file.xp).level);
  expect((await store.editBooks(u.id, { title: 't100', card: 'c4' })).file).toMatchObject({ title: '', card: rungOf(end.books.file.xp).level >= 4 ? 'c4' : '' });

  // Von Hand: nur Erlaubtes ändert etwas
  expect((await store.editBooks(u.id, { tier: 1 })).shift.tier).toBe(1);
  expect((await store.editBooks(u.id, { tier: 3 })).shift.tier).toBe(1);
  expect((await store.editBooks(u.id, { tool: 9 })).night.tool).toBe(0);
  const jobs = (await store.books(u.id)).night.jobs.map((j) => j.id);
  const swapped = (await store.editBooks(u.id, { swap: 1 })).night;
  expect(swapped.jobs[1].id).not.toBe(jobs[1]);
  expect(swapped.jobs.map((j) => j.id).filter((_, i) => i !== 1)).toEqual(jobs.filter((_, i) => i !== 1));
  for (const bad of [null, {}, { tier: 'x' }, { swap: -1 }, { tool: 1.5 }, { fame: 9999 }, { take: 5 }, { title: "x'; --" }]) expect(bookEdit(bad)).toBeNull();
  expect(bookEdit({ tier: 2, fame: 9999 })).toEqual({ tier: 2 });

  // Auskunft enthält es, Löschen nimmt es mit, Nachzügler legen nichts an
  expect((await store.userData(u.id))!.fortschritt).toEqual(await store.books(u.id));
  expect(await store.deleteUser(u.id)).toBe(true);
  expect(await store.settle(u.id, `${tag}-n2`, night, null)).toBeNull();
  expect((await store.books(u.id)).night.fame).toBe(0);
}
