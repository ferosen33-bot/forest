/**
 * Uhr der Insel: Ein Inseltag dauert 48 echte Minuten (zwei Minuten je Stunde) und läuft für alle gleich, weil sie nur aus
 * der Weltzeit gerechnet wird. Morgendämmerung 5:30–7:00, Abenddämmerung 19:30–21:00.
 */
export const ISLAND_HOUR_MS = 120_000;
export const DAWN = [5.5, 7] as const;
export const DUSK = [19.5, 21] as const;

/** Uhrzeit auf der Insel in Stunden, 0 … 24 */
export const islandHour = (ms: number) => {
  const h = (ms / ISLAND_HOUR_MS) % 24;
  return h < 0 ? h + 24 : h;
};
/** Laufende Nummer des Inseltags (wechselt um Mitternacht) */
export const islandDay = (ms: number) => Math.floor(ms / (ISLAND_HOUR_MS * 24));

const ramp = (h: number, [a, b]: readonly [number, number]) => {
  const t = Math.min(1, Math.max(0, (h - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 1 = heller Tag, 0 = Nacht, dazwischen Dämmerung */
export const daylight = (h: number) => ramp(h, DAWN) * (1 - ramp(h, DUSK));
/** Abend und Nacht: Lichter an, Bar voll, Nachtprogramm im Radio */
export const isNight = (h: number) => h >= (DUSK[0] + DUSK[1]) / 2 || h < (DAWN[0] + DAWN[1]) / 2;
/** „07:42“ */
export const clockText = (h: number) => {
  const m = Math.floor(h * 60 + 1e-6);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
