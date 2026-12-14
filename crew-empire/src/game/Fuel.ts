// Tank: Autos verbrauchen Sprit nach gefahrener Strecke; getankt wird an den Zapfsäulen.
// Reine Rechenlogik ohne Three.js (getestet).

/** Reichweite mit vollem Tank in Metern (die Karte ist ~1,7 km breit) */
export const FUEL_RANGE = 7000;
/** Preis für einen vollen Tank (leer → voll) */
export const FULL_TANK_PRICE = 60;
/** Tempo, mit dem ein leeres Auto noch kriecht (m/s, „letzter Tropfen“) */
export const EMPTY_CRAWL = 3;
/** ab diesem Stand warnt die Anzeige */
export const FUEL_LOW = 0.15;

/** Tankinhalt nach einer Strecke von `meters` (Leerlauf zählt nicht) */
export function burn(fuel: number, meters: number): number {
  return Math.max(0, fuel - Math.abs(meters) / FUEL_RANGE);
}

/** Preis, um von `fuel` auf `target` (0..1) aufzutanken – angefangene Dollar aufgerundet */
export function fillCost(fuel: number, target = 1): number {
  return Math.ceil(Math.max(0, target - fuel) * FULL_TANK_PRICE);
}

/** Wie viel man für `cash` Dollar tanken kann (bis voll) */
export function affordable(fuel: number, cash: number): number {
  return Math.min(1, fuel + Math.max(0, cash) / FULL_TANK_PRICE);
}
