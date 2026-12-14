// Tank: Autos verbrauchen Sprit nach gefahrener Strecke; getankt wird an den Zapfsäulen.
// Sorten (Super E10, Super Plus, Diesel), Tankgröße je Fahrzeug, Literpreise je Tankstelle und Tageszeit.
// Reine Rechenlogik ohne Three.js (getestet).

/** Reichweite mit vollem Tank in Metern (die Karte ist ~1,7 km breit) */
export const FUEL_RANGE = 7000;
/** Tempo, mit dem ein leeres Auto noch kriecht (m/s, „letzter Tropfen“) */
export const EMPTY_CRAWL = 3;
/** ab diesem Stand warnt die Anzeige */
export const FUEL_LOW = 0.15;

export type FuelGrade = 'super' | 'plus' | 'diesel';
export type Engine = 'petrol' | 'diesel';

export const GRADE_NAME: Record<FuelGrade, string> = { super: 'Super E10', plus: 'Super Plus', diesel: 'Diesel' };
/** Grundpreis in $ je Liter (vor Tankstellen-Aufschlag und Tageszeit) */
export const BASE_PRICE: Record<FuelGrade, number> = { super: 1.05, plus: 1.22, diesel: 0.97 };
/** Super Plus: so viel mehr Beschleunigung bei vollem Plus-Tank */
export const PLUS_BOOST = 0.06;

/** Tankgröße (Liter) und Motor je Fahrzeugart */
export const TANK: Record<string, { liters: number; engine: Engine }> = {
  sedan: { liters: 55, engine: 'petrol' },
  sport: { liters: 60, engine: 'petrol' },
  muscle: { liters: 68, engine: 'petrol' },
  suv: { liters: 72, engine: 'diesel' },
  van: { liters: 80, engine: 'diesel' },
  taxi: { liters: 60, engine: 'diesel' },
  police: { liters: 65, engine: 'petrol' },
};
export const tankOf = (kind: string): { liters: number; engine: Engine } => TANK[kind] ?? { liters: 55, engine: 'petrol' };

/** Welche Sorten ein Motor verträgt */
export function gradesFor(engine: Engine): FuelGrade[] {
  return engine === 'diesel' ? ['diesel'] : ['super', 'plus'];
}

/** Aufschlag je Tankstelle: Autobahn-Raststätte teuer, Land günstig */
export const STATION_FACTOR: Record<string, number> = {
  'Raststätte Route 1': 1.24,
  'Northshore Tankstelle': 1.1,
  'Palmvale Tankstelle': 0.96,
  'Sierra Tankstelle': 0.9,
};

/** Tageszeit-Schwankung: morgens um 7 am teuersten, abends um 19 Uhr am günstigsten (±7 %) */
export function timeFactor(hour: number): number {
  return 1 + 0.07 * Math.cos(((hour - 7) / 24) * Math.PI * 2);
}

/** Literpreis an einer Tankstelle zur Stunde `hour` (auf Cent gerundet) */
export function pricePerLiter(grade: FuelGrade, station: string, hour: number): number {
  return Math.round(BASE_PRICE[grade] * (STATION_FACTOR[station] ?? 1) * timeFactor(hour) * 100) / 100;
}

/** Tankinhalt nach einer Strecke von `meters` (Leerlauf zählt nicht) */
export function burn(fuel: number, meters: number): number {
  return Math.max(0, fuel - Math.abs(meters) / FUEL_RANGE);
}

/** Liter, die von `fuel` bis `target` (0..1) fehlen */
export function litersTo(fuel: number, target: number, liters: number): number {
  return Math.max(0, target - fuel) * liters;
}

/** Preis, um von `fuel` auf `target` zu tanken – angefangene Dollar aufgerundet */
export function fillCost(fuel: number, target: number, liters: number, price: number): number {
  return Math.ceil(Math.round(litersTo(fuel, target, liters) * price * 100) / 100);
}

/** Wie voll der Tank wird, wenn man für `cash` Dollar tankt (bis voll) */
export function affordable(fuel: number, cash: number, liters: number, price: number): number {
  return Math.min(1, fuel + Math.max(0, cash) / price / liters);
}

/** Anteil Super Plus im Tank nach dem Tanken (für den Leistungs-Bonus) */
export function mixPlus(fuel: number, plusShare: number, target: number, grade: FuelGrade): number {
  if (target <= 0) return 0;
  const added = Math.max(0, target - fuel);
  return Math.min(1, (fuel * plusShare + (grade === 'plus' ? added : 0)) / target);
}
