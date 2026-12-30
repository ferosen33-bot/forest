import { expect } from 'vitest';
import { nightStats, SHIFT, type CurfewResult, type ShiftResult } from '@strike/shared';
import { bookEdit, type Settle } from '../src/books';
import type { Store } from '../src/store';

/** Fortschritt in SPERRSTUNDE und LETZTE SCHICHT: läuft gegen den Speicher im RAM und gegen PostgreSQL */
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
  const both = await Promise.all([store.settle(u.id, `${tag}-n1`, night), store.settle(u.id, `${tag}-n1`, night)]);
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
  const s = (await store.settle(u.id, `${tag}-s1`, { mode: 'shift', res: shift, id: 1, up: [] }))!;
  expect(s.shift).toBeDefined();
  expect(s.books.shift.wins[0]).toBe(1);
  expect(s.books.night.fame).toBeGreaterThan(after.night.fame);
  expect((await store.inventory(u.id)).supply.tokens).toBe(tokens + s.tokens);
  expect(s.tokens).toBeGreaterThan(0);

  // Von Hand: nur Erlaubtes ändert etwas
  expect((await store.editBooks(u.id, { tier: 1 })).shift.tier).toBe(1);
  expect((await store.editBooks(u.id, { tier: 3 })).shift.tier).toBe(1);
  expect((await store.editBooks(u.id, { tool: 9 })).night.tool).toBe(0);
  const jobs = (await store.books(u.id)).night.jobs.map((j) => j.id);
  const swapped = (await store.editBooks(u.id, { swap: 1 })).night;
  expect(swapped.jobs[1].id).not.toBe(jobs[1]);
  expect(swapped.jobs.map((j) => j.id).filter((_, i) => i !== 1)).toEqual(jobs.filter((_, i) => i !== 1));
  for (const bad of [null, {}, { tier: 'x' }, { swap: -1 }, { tool: 1.5 }, { fame: 9999 }]) expect(bookEdit(bad)).toBeNull();
  expect(bookEdit({ tier: 2, fame: 9999 })).toEqual({ tier: 2 });

  // Auskunft enthält es, Löschen nimmt es mit, Nachzügler legen nichts an
  expect((await store.userData(u.id))!.fortschritt).toEqual(await store.books(u.id));
  expect(await store.deleteUser(u.id)).toBe(true);
  expect(await store.settle(u.id, `${tag}-n2`, night)).toBeNull();
  expect((await store.books(u.id)).night.fame).toBe(0);
}
