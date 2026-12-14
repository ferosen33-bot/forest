// Wetter für alle Spieler gleich: Es hängt nur von der gemeinsamen Spielzeit ab (wie die Uhrzeit).
// Alle paar Spielstunden zieht ein neues Wetter auf – klar, bewölkt, Regen, Gewitter oder Morgennebel –
// mit weichem Übergang. Die Nässe am Boden folgt dem Regen und trocknet danach langsam ab.
// Blitze fallen in festen Zeitfenstern der echten Uhr, damit alle sie gleichzeitig sehen.

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog';

export interface WeatherState {
  kind: WeatherKind;
  /** Bewölkung 0..1 */
  cloud: number;
  /** Regenstärke 0..1 */
  rain: number;
  /** Gewitter 0..1 */
  storm: number;
  /** Nebel 0..1 */
  fog: number;
  /** Nässe am Boden 0..1 (bleibt nach dem Regen eine Weile) */
  wet: number;
}

/** Spielstunden je Wetterabschnitt */
export const BLOCK = 4;
/** Übergang (Spielstunden) */
const BLEND = 0.7;

const PROFILE: Record<WeatherKind, [number, number, number, number]> = {
  //          Wolken Regen Gewitter Nebel
  clear: [0.08, 0, 0, 0],
  cloudy: [0.72, 0, 0, 0.05],
  rain: [0.9, 0.85, 0, 0.25],
  storm: [1, 1, 1, 0.2],
  fog: [0.45, 0, 0, 1],
};

export const WEATHER_NAME: Record<WeatherKind, string> = {
  clear: 'Sonnig', cloudy: 'Bewölkt', rain: 'Regen', storm: 'Gewitter', fog: 'Nebel',
};
export const WEATHER_ICON: Record<WeatherKind, string> = {
  clear: '☀️', cloudy: '☁️', rain: '🌧️', storm: '⛈️', fog: '🌫️',
};

export function whash(a: number, b = 0): number {
  let h = (Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul((b | 0) + 0x165667b1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Wetterart des Abschnitts `block` (Abschnitte zählen ab der Epoche) */
export function kindOf(block: number): WeatherKind {
  const r = whash(block, 11);
  const hour = (((block * BLOCK) % 24) + 24) % 24;
  if (r < 0.42) return 'clear';
  if (r < 0.66) return 'cloudy';
  if (r < 0.83) return 'rain';
  if (r < 0.91) return 'storm';
  // Nebel nur am frühen Morgen, sonst bewölkt
  return hour >= 2 && hour < 9 ? 'fog' : 'cloudy';
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Wolken/Regen/Gewitter/Nebel zur absoluten Spielzeit (ohne Nässe) */
function sample(abs: number): [number, number, number, number, WeatherKind] {
  const block = Math.floor(abs / BLOCK);
  const k = kindOf(block);
  const p = PROFILE[k];
  const t = smooth(Math.min(1, (abs - block * BLOCK) / BLEND));
  const q = PROFILE[kindOf(block - 1)];
  const out: [number, number, number, number, WeatherKind] = [0, 0, 0, 0, k];
  for (let i = 0; i < 4; i++) out[i] = q[i] + (p[i] - q[i]) * t;
  // Regen kommt in Schauern: langsam schwankend
  const g = Math.sin(abs * 7.3 + block) * 0.5 + Math.sin(abs * 17.1) * 0.25;
  out[1] *= Math.max(0.35, Math.min(1, 0.8 + g * 0.35));
  return out;
}

/** Wetter zur absoluten Spielzeit `abs` (Spielstunden seit der Epoche) */
export function weatherAt(abs: number): WeatherState {
  const [cloud, rain, storm, fog, kind] = sample(abs);
  // Nässe: der stärkste Regen der letzten ~2,4 Spielstunden, abklingend
  let wet = rain;
  for (let k = 1; k <= 24; k++) wet = Math.max(wet, sample(abs - k * 0.1)[1] * (1 - k / 25));
  return { kind, cloud, rain, storm, fog, wet: Math.min(1, wet * 1.15) };
}

/** Blitz im Zeitfenster `slot` (echte Zeit in 1,6-s-Schritten)? Liefert den Versatz im Fenster oder -1 */
export function lightningIn(slot: number, storm: number): number {
  if (storm <= 0.05) return -1;
  return whash(slot, 3) < 0.3 * storm ? whash(slot, 4) * 1.6 : -1;
}

/** Feste Kennungen für Tests/Testläufe: ?weather=rain erzwingt ein Wetter */
export function forced(kind: WeatherKind): WeatherState {
  const [cloud, rain, storm, fog] = PROFILE[kind];
  return { kind, cloud, rain, storm, fog, wet: rain > 0 ? 1 : 0 };
}
