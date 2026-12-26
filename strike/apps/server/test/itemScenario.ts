import { expect } from 'vitest';
import { itemOf, ITEMS, RARITY_BY_ID, type MatchResult } from '@strike/shared';
import type { Store } from '../src/store';

/** Kisten und Gegenstände: läuft gegen den Speicher im RAM und gegen PostgreSQL */
export async function itemScenario(store: Store, tag: string) {
  const u = await store.createUser(`Sammler${tag}`, null, true);
  const other = await store.createUser(`Andere${tag}`, null, true);
  expect(await store.inventory(u.id)).toEqual({ supply: { points: 0, tokens: 2, shards: 0, pity: 0, opened: 0 }, items: [] });

  // Fünf Klicks gleichzeitig bei zwei Marken: genau zwei Kisten, zwei verschiedene Gegenstände
  const zero = () => 0;
  const many = await Promise.all(Array.from({ length: 5 }, () => store.openCase(u.id, 'harbor', zero)));
  const drops = many.filter((x) => x !== null).map((x) => x.drop.item);
  expect(drops).toHaveLength(2);
  expect(new Set(drops).size).toBe(2);
  const bag = await store.inventory(u.id);
  expect([...bag.items].sort()).toEqual([...drops].sort());
  expect(bag.supply).toMatchObject({ tokens: 0, pity: 2, opened: 2 });
  expect((await store.career(u.id)).items?.sort()).toEqual([...drops].sort());
  expect(await store.openCase(u.id, 'harbor', zero)).toBeNull();

  // Ein Match füllt den Nachschub, aber nur bei dem, der dabei war – und nur einmal
  const m: MatchResult = {
    matchId: `${tag}-kiste`, mode: 'casual', ranked: false, mapId: 'neon', winner: 1, score: [8, 2], rounds: 10, durationSec: 600,
    players: [{ id: 1, name: u.name, team: 1, bot: false, kills: 9, deaths: 1, assists: 0, hs: 1, shots: 10, hits: 5, damage: 500, mvps: 1, abandoned: false }],
  };
  await store.saveMatch(m, new Map([[1, { userId: u.id, supply: 930 }]]), null);
  expect((await store.inventory(u.id)).supply).toMatchObject({ points: 30, tokens: 9 });
  expect((await store.inventory(other.id)).supply).toMatchObject({ points: 0, tokens: 2 });

  // Alle neun: Standard geht aus, danach gibt es Splitter; die zehnte Kiste in Folge ist mindestens episch
  for (let i = 0; i < 7; i++) expect(await store.openCase(u.id, 'harbor', zero)).not.toBeNull();
  const nine = await store.inventory(u.id);
  expect(nine.supply).toMatchObject({ tokens: 2, pity: 9, opened: 9 });
  expect(nine.supply.shards).toBeGreaterThan(0);
  const tenth = (await store.openCase(u.id, 'harbor', zero))!;
  expect(itemOf(tenth.drop.item)!.rarity).toBe('episch');
  expect(tenth.supply.pity).toBe(0);

  // Bauen: gleichzeitig nur einmal, Splitter reichen nie doppelt
  const want = ITEMS.find((i) => i.case === 'night' && i.rarity === 'standard' && i.kind === 'skin')!;
  const cost = RARITY_BY_ID.standard.craft;
  const had = tenth.supply.shards;
  const built = await Promise.all([store.craft(u.id, want.id), store.craft(u.id, want.id)]);
  const ok = had >= cost;
  expect(built.filter(Boolean)).toHaveLength(ok ? 1 : 0);
  const now = await store.inventory(u.id);
  expect(now.supply.shards).toBe(ok ? had - cost : had);
  expect(now.items.includes(want.id)).toBe(ok);
  expect(await store.craft(u.id, 'gold')).toBeNull();

  // Auskunft enthält alles, Löschen nimmt alles mit
  const data = (await store.userData(u.id))!.ausruestung;
  expect(data.nachschub).toEqual(now.supply);
  expect(data.gegenstaende.map((g) => g.id).sort()).toEqual([...now.items].sort());
  expect(data.kisten).toHaveLength(10);
  expect(await store.deleteUser(u.id)).toBe(true);
  expect((await store.inventory(u.id)).items).toEqual([]);
  // Nachzügler: Match nach dem Löschen legt keinen Nachschub an
  await store.saveMatch({ ...m, matchId: `${tag}-kiste2` }, new Map([[1, { userId: u.id, supply: 500 }]]), null);
  expect((await store.inventory(u.id)).supply).toMatchObject({ points: 0, tokens: 2 });
}
