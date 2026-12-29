import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addSupply, CASE_POINTS, CASES, craftItem, emptyCareer, itemOf, ITEMS, newSupply, oddsOf, openCase, ownedSkins, ownedWear, paintFileOf, PITY, RARITIES, RARITY_BY_ID, sanitizeWear, SKIN_BY_ID, supplyGain, unlocked, type Supply,
} from '../src';

/** Gleichmäßige, wiederholbare Zufallszahlen (mulberry32) */
function seeded(a: number) {
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (n: number) => Math.floor(next() * n);
}
const rich = (p: Partial<Supply> = {}): Supply => ({ ...newSupply(), tokens: 1e9, ...p });

describe('Gegenstände und Kisten', () => {
  it('jede Kiste hat jede Seltenheit, jeder Gegenstand sein Lackbild, IDs sind eindeutig', () => {
    expect(new Set(ITEMS.map((i) => i.id)).size).toBe(ITEMS.length);
    for (const c of CASES) for (const r of RARITIES) expect(ITEMS.some((i) => i.case === c.id && i.rarity === r.id), `${c.id}/${r.id}`).toBe(true);
    for (const i of ITEMS) {
      expect(existsSync(new URL(`../../../apps/web/public/assets/paint/${paintFileOf(i.paint)}.webp`, import.meta.url)), i.paint).toBe(true);
      expect(i.kind === 'skin').toBe(!!SKIN_BY_ID[i.id]);
    }
    expect(RARITIES.reduce((a, r) => a + r.odds, 0)).toBe(10_000);
    // Bauen kostet immer mehr, als ein Doppelter derselben Stufe einbringt
    for (const r of RARITIES) expect(r.craft).toBeGreaterThan(r.shards * 2);
  });

  it('gezogen wird mit den angezeigten Chancen (300.000 Kisten)', () => {
    const rnd = seeded(7),
      n = 300_000;
    const got: Record<string, number> = {};
    for (let i = 0; i < n; i++) {
      const r = openCase(rich(), new Set(), CASES[i % CASES.length].id, rnd)!;
      const item = itemOf(r.drop.item)!;
      expect(item.case).toBe(CASES[i % CASES.length].id);
      got[item.rarity] = (got[item.rarity] ?? 0) + 1;
    }
    oddsOf(0).forEach((o, i) => expect(Math.abs(got[RARITIES[i].id] / n - o / 10_000), RARITIES[i].id).toBeLessThan(0.004));
  });

  it('Garantie: nie mehr als neun Kisten ohne Episch; die Anzeige kippt genau dann', () => {
    const rnd = seeded(3);
    let s = rich(),
      dry = 0;
    for (let i = 0; i < 5000; i++) {
      const sure = oddsOf(s.pity)[0] === 0;
      expect(sure).toBe(dry === PITY - 1);
      const r = openCase(s, new Set(), 'night', rnd)!;
      const good = !['standard', 'selten'].includes(itemOf(r.drop.item)!.rarity);
      if (sure) expect(good).toBe(true);
      dry = good ? 0 : dry + 1;
      s = r.supply;
      expect(s.pity).toBe(dry);
    }
    expect(oddsOf(PITY - 1).reduce((a, b) => a + b, 0)).toBeCloseTo(10_000);
  });

  it('Fehlendes kommt zuerst, Doppeltes wird zu Splittern; ohne Marke geht nichts', () => {
    const rnd = seeded(11);
    let s = rich();
    const have = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const r = openCase(s, have, 'harbor', rnd)!;
      const { rarity } = itemOf(r.drop.item)!;
      const missing = ITEMS.some((x) => x.case === 'harbor' && x.rarity === rarity && !have.has(x.id));
      expect(r.drop.dup).toBe(!missing);
      expect(r.supply.shards - s.shards).toBe(missing ? 0 : RARITY_BY_ID[rarity].shards);
      expect(r.supply.tokens).toBe(s.tokens - 1);
      have.add(r.drop.item);
      s = r.supply;
    }
    expect(have.size).toBe(ITEMS.filter((x) => x.case === 'harbor').length);
    expect(openCase(rich({ tokens: 0 }), have, 'harbor', rnd)).toBeNull();
  });

  it('Bauen: nur Fehlendes und nur mit genug Splittern', () => {
    const cost = RARITY_BY_ID.ikone.craft;
    expect(craftItem(rich({ shards: cost - 1 }), new Set(), 'p_koi')).toBeNull();
    expect(craftItem(rich({ shards: cost + 5 }), new Set(), 'p_koi')?.shards).toBe(5);
    expect(craftItem(rich({ shards: cost }), new Set(['p_koi']), 'p_koi')).toBeNull();
    for (const x of ['gold', '__proto__', '']) expect(craftItem(rich({ shards: 1e6 }), new Set(), x)).toBeNull();
  });

  it('Nachschub: nach Spielzeit und Leistung, gedeckelt; Abbruch und Kurzbesuch bringen nichts', () => {
    const m = { durationSec: 1200, won: false, kills: 0, mvps: 0 };
    expect(supplyGain(m)).toBe(60);
    expect(supplyGain({ ...m, won: true, kills: 12, mvps: 2 })).toBe(60 + 15 + 12 + 6);
    expect(supplyGain({ durationSec: 1e6, won: true, kills: 999, mvps: 99 })).toBe(115);
    expect(supplyGain({ ...m, won: true, abandoned: true })).toBe(0);
    expect(supplyGain({ ...m, durationSec: 59, won: true, kills: 20 })).toBe(0);
    expect(addSupply({ ...newSupply(), points: 90, tokens: 0 }, 115)).toMatchObject({ points: 205 % CASE_POINTS, tokens: 2 });
  });

  it('Tragen darf man nur, was man besitzt', () => {
    const c = { ...emptyCareer(), items: ['p_koi', 'g_serpent'] };
    expect(unlocked('p_koi', c)).toBe(true);
    expect(unlocked('p_magma', c)).toBe(false);
    expect(ownedSkins({ ak: 'p_koi', m4: 'p_magma', awm: 'tiger' }, c)).toEqual({ ak: 'p_koi', awm: 'tiger' });
    expect(ownedWear({ glove: 'g_serpent', outfit: 'o_leaves' }, c)).toEqual({ glove: 'g_serpent' });
    // Handschuhe sind keine Kleidung, Fremdes fällt weg
    for (const x of [null, 5, [], { glove: 'o_leaves', outfit: 'g_serpent', x: 'p_koi' }, { glove: '__proto__' }]) expect(sanitizeWear(x)).toEqual({});
  });
});
