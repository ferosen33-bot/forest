import { RARITIES } from '../items';

/**
 * SPERRSTUNDE: Fundstücke. Seltenheit und Farben sind dieselben wie bei den Skins (`RARITIES`). Die Beute zählt nur für das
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
  row('duck', 'Quietscheente', 0, 8),
  row('clock', 'Wecker', 0, 10),
  row('glasses', 'Runde Brille', 0, 10),
  row('walkman', 'Kassettenspieler', 0, 12),
  row('gamepad', 'Gamepad', 0, 14),
  row('lighter', 'Sturmfeuerzeug', 0, 14),
  row('watch', 'Digitaluhr', 0, 16),
  row('tea', 'Teeservice', 0, 18),
  row('ukulele', 'Ukulele', 1, 30),
  row('candles', 'Messingleuchter', 1, 32),
  row('radio', 'Funkgerät', 1, 34),
  row('camera', 'Fotoapparat', 1, 36),
  row('board', 'Schaltplatine', 1, 38),
  row('laptop', 'Alter Laptop', 1, 40),
  row('chess', 'Schachspiel', 1, 42),
  row('elephant', 'Geschnitzter Elefant', 2, 72),
  row('pocketwatch', 'Taschenuhr', 2, 78),
  row('mantelclock', 'Kaminuhr', 2, 84),
  row('vase', 'Alte Vase', 2, 90),
  row('ship', 'Schiffsmodell', 2, 96),
  row('horse', 'Porzellanpferd', 3, 165),
  row('bust', 'Marmorbüste', 3, 180),
  row('katana', 'Schwert des Meisters', 3, 195),
  row('chest', 'Schatztruhe', 3, 220),
  row('nighteye', 'Das Nachtauge', 4, 400),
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
