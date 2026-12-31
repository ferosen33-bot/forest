import { RARITIES } from '../items';

/**
 * CURFEW: Fundstücke. Seltenheit und Farben sind dieselben wie bei den Skins (`RARITIES`). Die Beute zählt nur für das
 * Match und für die Vitrine; stärker macht sie niemanden.
 */
export type LootTier = 0 | 1 | 2 | 3 | 4;
export interface Loot {
  id: string;
  name: string;
  tier: LootTier;
  value: number;
}
const row = (id: string, name: string, tier: LootTier, value: number): Loot => ({ id, name, tier, value });

/** Die Reihenfolge ist Teil des Netzformats und der gespeicherten Vitrine: Neues kommt vor das Nachtauge ans Ende einer neuen Version */
export const TREASURE: readonly Loot[] = [
  row('duck', 'Rubber Duck', 0, 8),
  row('clock', 'Alarm Clock', 0, 10),
  row('glasses', 'Round Glasses', 0, 10),
  row('walkman', 'Cassette Player', 0, 12),
  row('gamepad', 'Gamepad', 0, 14),
  row('lighter', 'Storm Lighter', 0, 14),
  row('watch', 'Digital Watch', 0, 16),
  row('tea', 'Tea Set', 0, 18),
  row('ukulele', 'Ukulele', 1, 30),
  row('candles', 'Brass Candlestick', 1, 32),
  row('radio', 'Two-Way Radio', 1, 34),
  row('camera', 'Camera', 1, 36),
  row('board', 'Circuit Board', 1, 38),
  row('laptop', 'Old Laptop', 1, 40),
  row('chess', 'Chess Set', 1, 42),
  row('elephant', 'Carved Elephant', 2, 72),
  row('pocketwatch', 'Pocket Watch', 2, 78),
  row('mantelclock', 'Mantel Clock', 2, 84),
  row('vase', 'Old Vase', 2, 90),
  row('ship', 'Model Ship', 2, 96),
  row('horse', 'Porcelain Horse', 3, 165),
  row('bust', 'Marble Bust', 3, 180),
  row('katana', 'Master’s Blade', 3, 195),
  row('chest', 'Treasure Chest', 3, 220),
  row('nighteye', 'The Night Eye', 4, 400),
];
/** Das Nachtauge: gibt es je Match genau einmal, sein Träger ist für alle sichtbar */
export const NIGHT_EYE = TREASURE.length - 1;
/** Stücke je Fach der Vitrine (ohne das Nachtauge) */
export const LOOT_TIERS = [0, 1, 2, 3].map((t) => TREASURE.flatMap((l, i) => (l.tier === t ? [i] : [])));

export const lootColor = (i: number) => RARITIES[TREASURE[i].tier].color;
export const worth = (items: readonly number[]) => items.reduce((s, i) => s + TREASURE[i].value, 0);
export const bestTier = (items: readonly number[]): LootTier => items.reduce<LootTier>((t, i) => (TREASURE[i].tier > t ? TREASURE[i].tier : t), 0);
/** Wertvollstes zuerst */
export const byWorth = (a: number, b: number) => TREASURE[b].value - TREASURE[a].value || a - b;

/** Chancen je Fundort in Prozent: Standard, Selten, Episch, Legendär */
export type LootOdds = readonly [number, number, number, number];
/** Zieht ein Fundstück; `a` und `b` sind Zufallszahlen 0…1 */
export function drawLoot(odds: LootOdds, a: number, b: number, lift = 0): number {
  let t = 0,
    x = a * 100;
  while (t < 3 && x >= odds[t]) x -= odds[t++];
  t = Math.min(3, t + lift);
  const pool = LOOT_TIERS[t];
  return pool[Math.min(pool.length - 1, Math.floor(b * pool.length))];
}
