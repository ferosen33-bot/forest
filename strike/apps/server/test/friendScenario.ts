import { expect } from 'vitest';
import { LINKS } from '../src/friends';
import type { Store } from '../src/store';

/** Freundesliste: läuft gegen den Speicher im RAM und gegen PostgreSQL */
export async function friendScenario(store: Store, tag: string) {
  const make = (n: string) => store.createUser(`${n}${tag}`, 'scrypt$x$y', false);
  const [a, b, c] = [await make('Fa'), await make('Fb'), await make('Fc')];
  const list = async (id: string) => (await store.links(id)).map((l) => [l.name, l.state]);

  // Anfragen, doppelt anfragen, annehmen
  expect(await store.relate(a.id, b.id, 'ask')).toBeNull();
  expect(await list(a.id)).toEqual([[b.name, 'out']]);
  expect(await list(b.id)).toEqual([[a.name, 'in']]);
  expect(await store.relate(a.id, b.id, 'ask')).toMatch(/schon unterwegs/);
  expect(await store.relate(a.id, b.id, 'accept')).toMatch(/nicht mehr/); // die eigene Anfrage nimmt man nicht selbst an
  const before = (await store.links(b.id))[0];
  expect(await store.relate(b.id, a.id, 'accept')).toBeNull();
  expect(await list(a.id)).toEqual([[b.name, 'friend']]);
  expect(await store.relate(b.id, a.id, 'ask')).toMatch(/schon befreundet/);
  const [row] = await store.links(b.id);
  expect(row).toMatchObject({ id: before.id, userId: a.id, mmr: a.mmr, rankedMatches: 0 });
  expect(row.at).toBeGreaterThanOrEqual(before.at);

  // Beide fragen im selben Augenblick: Freundschaft, keine zwei hängenden Anfragen
  expect((await Promise.all([store.relate(a.id, c.id, 'ask'), store.relate(c.id, a.id, 'ask')])).filter(Boolean)).toEqual([]);
  expect((await list(a.id)).map((l) => l[1])).toEqual(['friend', 'friend']);
  expect(await list(c.id)).toEqual([[a.name, 'friend']]);

  // Entfernen gilt für beide
  expect(await store.relate(c.id, a.id, 'drop')).toBeNull();
  expect(await store.relate(c.id, a.id, 'drop')).toMatch(/schon weg/);
  expect(await list(a.id)).toEqual([[b.name, 'friend']]);

  // Blockieren beendet die Freundschaft, der andere erfährt den Grund nicht und kann nicht mehr anfragen
  expect(await store.relate(b.id, a.id, 'block')).toBeNull();
  expect(await list(a.id)).toEqual([]);
  expect(await list(b.id)).toEqual([[a.name, 'blocked']]);
  expect(await store.relate(a.id, b.id, 'ask')).toBe('Dieses Konto nimmt gerade keine Anfragen an');
  expect(await store.relate(b.id, a.id, 'ask')).toMatch(/hebe das zuerst auf/);
  expect(await store.relate(b.id, a.id, 'drop')).toMatch(/schon weg/);
  // Beide blockieren sich: Hebt einer auf, bleibt die Sperre des anderen
  expect(await store.relate(a.id, b.id, 'block')).toBeNull();
  expect(await store.relate(b.id, a.id, 'unblock')).toBeNull();
  expect(await list(a.id)).toEqual([[b.name, 'blocked']]);
  expect(await list(b.id)).toEqual([]);

  // Grenze für offene Anfragen
  const many = [];
  for (let i = 0; i <= LINKS.out; i++) many.push(await make(`Fz${String.fromCharCode(97 + i)}`));
  for (const m of many.slice(0, LINKS.out)) expect(await store.relate(c.id, m.id, 'ask')).toBeNull();
  expect(await store.relate(c.id, many[LINKS.out].id, 'ask')).toMatch(/offene Anfragen/);

  // Auskunft, eigene und unbekannte Konten
  expect((await store.userData(a.id))!.freundesliste).toMatchObject([{ name: b.name, stand: 'blockiert' }]);
  expect(await store.relate(a.id, a.id, 'ask')).toMatch(/gibt es nicht/);
  expect(await store.relate(a.id, '00000000-0000-4000-8000-000000000000', 'ask')).toMatch(/gibt es nicht/);

  // Gelöschtes Konto verschwindet aus allen Listen
  await store.relate(b.id, c.id, 'ask');
  expect(await list(b.id)).toEqual([[c.name, 'out']]);
  await store.deleteUser(c.id);
  expect(await list(b.id)).toEqual([]);
  expect(await list(many[0].id)).toEqual([]);
}
