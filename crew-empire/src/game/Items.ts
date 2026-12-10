// Gegenstände: in Läden kaufen, im Rucksack (Handy) tragen, benutzen oder anderen Spielern geben.

export type ItemId = 'drink' | 'burger' | 'medkit' | 'lockpick' | 'flowers' | 'coffee';

export interface ItemDef {
  id: ItemId;
  name: string;
  icon: string;
  price: number;
  text: string;
  /** Leben, das Benutzen zurückgibt (0 = keins) */
  heal: number;
}

/** Reihenfolge = Nummer im Netz (nicht umsortieren, nur hinten anhängen) */
export const ITEM_IDS: readonly ItemId[] = ['drink', 'burger', 'medkit', 'lockpick', 'flowers', 'coffee'];

export const ITEMS: Record<ItemId, ItemDef> = {
  drink: { id: 'drink', name: 'Energydrink', icon: '🥤', price: 15, text: '+25 Leben', heal: 25 },
  burger: { id: 'burger', name: 'Burger', icon: '🍔', price: 25, text: '+50 Leben', heal: 50 },
  coffee: { id: 'coffee', name: 'Kaffee', icon: '☕', price: 8, text: '+10 Leben, gut für die Laune', heal: 10 },
  medkit: { id: 'medkit', name: 'Verbandskasten', icon: '🩹', price: 120, text: 'Volle Gesundheit', heal: 9999 },
  lockpick: { id: 'lockpick', name: 'Dietrich', icon: '🪛', price: 200, text: 'Nächstes geparktes Auto leise knacken – kein Zeuge ruft die Polizei', heal: 0 },
  flowers: { id: 'flowers', name: 'Blumenstrauß', icon: '💐', price: 40, text: 'Zum Verschenken', heal: 0 },
};

/** Was die Läden führen (Juwelier & Pfandhaus haben auch Werkzeug) */
export const SHOP_ITEMS: readonly ItemId[] = ['coffee', 'drink', 'burger', 'medkit', 'flowers', 'lockpick'];

export const MAX_STACK = 10;

export type Bag = Partial<Record<ItemId, number>>;

export function count(bag: Bag, id: ItemId): number {
  return bag[id] ?? 0;
}

/** Hinzufügen bis zum Stapel-Maximum. Gibt zurück, wie viele wirklich dazukamen. */
export function addItem(bag: Bag, id: ItemId, n = 1): number {
  const have = count(bag, id);
  const add = Math.max(0, Math.min(n, MAX_STACK - have));
  if (add) bag[id] = have + add;
  return add;
}

/** Eins herausnehmen. false = nicht vorhanden. */
export function takeItem(bag: Bag, id: ItemId): boolean {
  const have = count(bag, id);
  if (have <= 0) return false;
  if (have === 1) delete bag[id];
  else bag[id] = have - 1;
  return true;
}

/** Netz-Nummer → Gegenstand (null bei ungültiger Nummer) */
export function itemByIndex(n: number): ItemId | null {
  return Number.isInteger(n) && n >= 0 && n < ITEM_IDS.length ? ITEM_IDS[n] : null;
}

/** Gespeicherten Rucksack prüfen: nur bekannte Gegenstände, ganze Zahlen 1..MAX_STACK */
export function cleanBag(raw: unknown): Bag {
  const bag: Bag = {};
  if (!raw || typeof raw !== 'object') return bag;
  for (const id of ITEM_IDS) {
    const v = (raw as Record<string, unknown>)[id];
    if (typeof v === 'number' && Number.isFinite(v)) {
      const n = Math.max(0, Math.min(MAX_STACK, Math.floor(v)));
      if (n) bag[id] = n;
    }
  }
  return bag;
}

/** Haftzeit in Sekunden: 45 s plus 30 s pro Fahndungsstern, höchstens 3 Minuten */
export function jailTime(stars: number): number {
  return Math.min(180, 45 + 30 * Math.max(0, Math.min(5, Math.round(stars))));
}

/** Kaution für vorzeitige Freilassung: teurer, je mehr Haft übrig ist */
export function bailFor(secondsLeft: number, stars: number): number {
  return Math.round((60 + stars * 60 + secondsLeft * 2) / 10) * 10;
}
