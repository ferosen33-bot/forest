import { hash32 } from '@strike/shared';
import { sunThroughAir } from './atmosphere';

/**
 * Tageslauf der Insel als reine Rechnung: Stand von Sonne, Mond und Sternen, Farbe und Stärke des Lichts, Wolken und wie
 * weit die Lampen an sind. Alles folgt nur aus der Inselzeit, deshalb sehen alle Spieler denselben Himmel.
 *
 * Achsen: x Osten, y oben, z Süden. Die Insel liegt auf 38° Nord, es ist immer Hochsommer: Sonnenaufgang gegen 6 Uhr im
 * Nordosten, Sonnenuntergang gegen 20:10 Uhr im Nordwesten über dem offenen Meer.
 */
export type V3 = [number, number, number];

const RAD = Math.PI / 180;
const LAT = 38 * RAD;
const SUN = { decl: 20 * RAD, noon: 13.1 };
/** Fast voll und hoch: Er geht auf, wenn die Sonne sinkt, und steht nachts über der Bucht */
const MOON = { decl: 12 * RAD, noon: 2.5 };
/** Sternzeit so, dass die Mitte der Milchstraße (Rektaszension 17,76 h) um halb eins genau im Süden steht */
const STAR_AT = { hour: 0.5, ra: 17.76 };

/** Richtung zu einem Punkt des Himmels: Deklination und Stundenwinkel (0 = im Süden, wächst nach Westen) */
const toWorld = (decl: number, H: number): V3 => [
  -Math.cos(decl) * Math.sin(H),
  Math.sin(decl) * Math.sin(LAT) + Math.cos(decl) * Math.cos(LAT) * Math.cos(H),
  Math.sin(LAT) * Math.cos(decl) * Math.cos(H) - Math.cos(LAT) * Math.sin(decl),
];
export const sunAt = (h: number): V3 => toWorld(SUN.decl, (h - SUN.noon) * 15 * RAD);
export const moonAt = (h: number): V3 => toWorld(MOON.decl, (h - MOON.noon) * 15 * RAD);
/** Drehung vom Sternkatalog (x zum Frühlingspunkt, z zum Himmelspol) in die Welt, zeilenweise */
export function starMatrix(h: number): number[] {
  const t = ((h - STAR_AT.hour) * 15 + STAR_AT.ra * 15) * RAD,
    c = Math.cos(t),
    s = Math.sin(t),
    sl = Math.sin(LAT),
    cl = Math.cos(LAT);
  return [-s, c, 0, cl * c, cl * s, sl, sl * c, sl * s, -cl];
}
export const elevation = (d: V3) => Math.asin(Math.max(-1, Math.min(1, d[1]))) / RAD;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const NOON = sunThroughAir(72);
/** Farbe und Stärke der Sonne in einer Höhe (Grad), mittags weiß; tief steht sie kräftiger, als die Luft erlaubt, sonst wäre die goldene Stunde trüb */
export function sunColor(el: number): V3 {
  const c = sunThroughAir(el).map((v, i) => v / NOON[i]),
    k = 1 / Math.sqrt(Math.max(1e-4, c[0]));
  return c.map((v) => v * k) as V3;
}

export const SUN_POWER = 3.3;
const MOON_POWER = 0.34;
const MOON_COLOR: V3 = [0.6, 0.74, 1];
/** Tiefer steht das Licht für die Schatten nie: sonst wären sie unendlich lang */
const LOWEST = 11;

/** Helligkeit des Himmels (Einstrahlung auf eine waagerechte Fläche) nach Sonnenstand: im Spiel fällt sie langsamer als in echt, wie für ein angepasstes Auge */
const SKY_E: [number, number][] = [[-16, 0.0015], [-12, 0.01], [-9, 0.034], [-6, 0.1], [-3, 0.23], [0, 0.42], [3, 0.57], [8, 0.74], [20, 0.95], [45, 1.15], [75, 1.25]];
export function skyLight(el: number): number {
  if (el <= SKY_E[0][0]) return SKY_E[0][1] * smooth(-19, -16, el);
  let i = 1;
  while (i < SKY_E.length - 1 && SKY_E[i][0] < el) i++;
  const [a, x] = SKY_E[i - 1],
    [b, y] = SKY_E[i],
    k = Math.min(1, (el - a) / (b - a));
  return Math.exp(Math.log(x) * (1 - k) + Math.log(y) * k);
}
/** Vom Mond erhellter Himmel, Mond hoch am Himmel */
const MOON_SKY = 0.045;

export interface DayState {
  h: number;
  sun: V3;
  /** wahre Höhe der Sonne in Grad, nachts negativ */
  sunEl: number;
  moon: V3;
  moonEl: number;
  /** Licht mit Schatten: tags die Sonne, nachts der Mond */
  light: { dir: V3; color: V3; power: number; moon: boolean };
  /** Helligkeit des Himmels durch die Sonne und durch den Mond */
  sky: { sun: number; moon: number };
  /** 0 = Tag, 1 = Lampen, Fenster und Schilder voll an */
  lamps: number;
  /** 0 … 1 */
  stars: number;
  /** Bedeckung mit Haufenwolken und Schleierwolken, 0 … 1 */
  clouds: { low: number; high: number };
}

const rnd = (i: number, k: number) => (hash32(i, k, 0x15a) % 10000) / 10000;
/** weicher Zufall über die laufenden Inselstunden */
const drift = (t: number, k: number) => {
  const i = Math.floor(t),
    f = t - i,
    s = f * f * (3 - 2 * f);
  return rnd(i, k) * (1 - s) + rnd(i + 1, k) * s;
};

/** `h` Uhrzeit 0 … 24, `day` laufender Inseltag (für das Wetter) */
export function dayState(h: number, day: number): DayState {
  const sun = sunAt(h),
    moon = moonAt(h),
    sunEl = elevation(sun),
    moonEl = elevation(moon);
  const day1 = SUN_POWER * smooth(-0.8, 6, sunEl),
    night = MOON_POWER * smooth(-3, -9, sunEl) * smooth(1, 12, moonEl);
  const atMoon = night > 0;
  const src = atMoon ? moon : sun,
    el = Math.max(LOWEST, atMoon ? moonEl : sunEl) * RAD,
    flat = Math.hypot(src[0], src[2]) || 1;
  const t = day * 8 + h / 3;
  const evening = smooth(16, 18.5, h) * (1 - smooth(21, 22.5, h)),
    dark = smooth(-2, -12, sunEl);
  return {
    h,
    sun,
    sunEl,
    moon,
    moonEl,
    light: {
      dir: [(src[0] / flat) * Math.cos(el), Math.sin(el), (src[2] / flat) * Math.cos(el)],
      color: atMoon ? MOON_COLOR : sunColor(Math.max(sunEl, 0.6)),
      power: atMoon ? night : day1,
      moon: atMoon,
    },
    sky: { sun: skyLight(sunEl), moon: MOON_SKY * smooth(-2, 14, moonEl) },
    lamps: smooth(5, -4, sunEl),
    stars: smooth(-5, -13, sunEl),
    clouds: {
      low: (0.3 + 0.32 * drift(t, 1)) * (1 - 0.45 * dark),
      high: Math.min(1, 0.15 + 0.6 * drift(t * 0.7, 2) + 0.35 * evening) * (1 - 0.7 * dark),
    },
  };
}
