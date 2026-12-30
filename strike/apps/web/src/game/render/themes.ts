import type { MapDef, MaterialId, ThemeId } from '@strike/shared';
import { SKIES } from './assetManifest.gen';

/** Farben und Licht je Umgebung – ohne three.js, damit `tools/gi/bake.ts` mit denselben Werten rechnet. */

export interface ThemeDef {
  skyTop: number;
  skyHorizon: number;
  ground: number;
  fog: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunDir: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  exposure: number;
  night: boolean;
  stars: boolean;
  snow: boolean;
  dust: boolean;
  backdrop: 'city' | 'harbor' | 'mountains' | 'neon_city' | 'flat' | 'sea';
  /** Regen (Tropfen, Spritzer, nasser Boden) */
  rain?: boolean;
  /** Schneesturm (siehe themeFor) */
  storm?: boolean;
  outerMat: MaterialId;
}

export const THEMES: Record<ThemeId, ThemeDef> = {
  // Sturmnacht auf See: Das Hauptlicht ist die Gasflamme im Nordosten (rig.pieces „flare“), der Rest kommt von Lampen und Blitzen
  ocean: { skyTop: 0x080d13, skyHorizon: 0x1d2a33, ground: 0x0a1216, fog: 0x141e25, fogDensity: 0.0085, sunColor: 0xff9a4e, sunIntensity: 1.5, sunDir: [0.74, 0.36, -0.57], hemiSky: 0x5a7488, hemiGround: 0x141c20, hemiIntensity: 0.55, exposure: 1.1, night: true, stars: false, snow: false, dust: false, backdrop: 'sea', rain: true, outerMat: 'metal_dark' },
  desert: { skyTop: 0x3d7fc4, skyHorizon: 0xe8d6b4, ground: 0xc8ad80, fog: 0xe3cfa8, fogDensity: 0.0045, sunColor: 0xfff0d6, sunIntensity: 3.4, sunDir: [0.45, 0.8, 0.35], hemiSky: 0xbcd4ef, hemiGround: 0xa8865a, hemiIntensity: 0.9, exposure: 1.0, night: false, stars: false, snow: false, dust: true, backdrop: 'city', outerMat: 'sand' },
  industrial: { skyTop: 0x4e6a86, skyHorizon: 0xc9c2b4, ground: 0x6b6b68, fog: 0xa9a9a4, fogDensity: 0.005, sunColor: 0xffd2a0, sunIntensity: 2.7, sunDir: [-0.55, 0.5, 0.45], hemiSky: 0x9fb4c8, hemiGround: 0x5a554e, hemiIntensity: 0.85, exposure: 1.05, night: false, stars: false, snow: false, dust: false, backdrop: 'harbor', outerMat: 'concrete_dark' },
  neon: { skyTop: 0x070816, skyHorizon: 0x2a1a3e, ground: 0x15151c, fog: 0x1c1230, fogDensity: 0.012, sunColor: 0x8aa2ff, sunIntensity: 0.45, sunDir: [0.3, 0.7, -0.4], hemiSky: 0x3a3a7a, hemiGround: 0x1a0f22, hemiIntensity: 0.75, exposure: 1.35, night: true, stars: true, snow: false, dust: false, rain: true, backdrop: 'neon_city', outerMat: 'asphalt' },
  arctic: { skyTop: 0x8fb2d4, skyHorizon: 0xe4eef6, ground: 0xe8eef4, fog: 0xc4d6ea, fogDensity: 0.0045, sunColor: 0xffe9cc, sunIntensity: 1.9, sunDir: [-0.35, 0.55, -0.6], hemiSky: 0xd8e8f8, hemiGround: 0xb8c4d0, hemiIntensity: 1.1, exposure: 0.92, night: false, stars: false, snow: true, dust: false, backdrop: 'mountains', outerMat: 'snow' },
  garden: { skyTop: 0x3f86c8, skyHorizon: 0xdbe8e4, ground: 0x6f7f52, fog: 0xc4d8d2, fogDensity: 0.0042, sunColor: 0xfff2dc, sunIntensity: 3.0, sunDir: [0.5, 0.75, 0.35], hemiSky: 0xc4dcee, hemiGround: 0x5f7048, hemiIntensity: 0.9, exposure: 1.0, night: false, stars: false, snow: false, dust: false, backdrop: 'mountains', outerMat: 'forest' },
  harbor: { skyTop: 0x5f86bd, skyHorizon: 0xf2cfa6, ground: 0x8c867c, fog: 0xd9bfa9, fogDensity: 0.0019, sunColor: 0xffc48a, sunIntensity: 2.7, sunDir: [-0.83, 0.26, -0.48], hemiSky: 0xb4c6e4, hemiGround: 0x8a7460, hemiIntensity: 0.9, exposure: 1.02, night: false, stars: false, snow: false, dust: false, backdrop: 'sea', outerMat: 'concrete' },
  training: { skyTop: 0x5a8cc0, skyHorizon: 0xd8e2ea, ground: 0x7a7a76, fog: 0xc8d2da, fogDensity: 0.004, sunColor: 0xfff4e0, sunIntensity: 3, sunDir: [0.4, 0.75, 0.5], hemiSky: 0xc4d6ea, hemiGround: 0x6a6660, hemiIntensity: 0.9, exposure: 1, night: false, stars: false, snow: false, dust: false, backdrop: 'flat', outerMat: 'concrete' },
  outbreak: { skyTop: 0x2a2436, skyHorizon: 0xb5582e, ground: 0x4a3c34, fog: 0x6e4a3a, fogDensity: 0.011, sunColor: 0xff9a5a, sunIntensity: 1.6, sunDir: [0.75, 0.22, 0.3], hemiSky: 0x8a6a7a, hemiGround: 0x3a2a24, hemiIntensity: 0.7, exposure: 1.15, night: false, stars: false, snow: false, dust: true, backdrop: 'city', outerMat: 'asphalt' },
  ruins: { skyTop: 0x5c6670, skyHorizon: 0xa8a6a0, ground: 0x6a645a, fog: 0x8a8880, fogDensity: 0.008, sunColor: 0xfff0e0, sunIntensity: 1.8, sunDir: [0.3, 0.6, 0.4], hemiSky: 0xa0a8b0, hemiGround: 0x5a544a, hemiIntensity: 0.9, exposure: 1, night: false, stars: false, snow: false, dust: true, backdrop: 'city', outerMat: 'dirt' },
};

/** Umgebung einer Map; im Schneesturm Polardämmerung mit kurzer Sicht (Berge und Wahrzeichen verschwinden im Dunst). */
export function themeFor(map: Pick<MapDef, 'theme' | 'storm'>): ThemeDef {
  const t = THEMES[map.theme];
  if (!map.storm) return t;
  return { ...t, fog: 0x7f94ad, fogDensity: 0.0165, sunIntensity: 0.88, sunColor: 0xcfe0ff, hemiIntensity: t.hemiIntensity * 0.9, hemiSky: 0xa9c4e8, exposure: t.exposure * 1.02, backdrop: 'flat', storm: true };
}

/** Klarer Sonnenhimmel (HDRI mit deutlicher Sonne): Sonnenlicht-Faktor und Umgebungslicht – mehr Schattenkontrast */
export const SUNNY_SUN = 1.65;
export const SUNNY_ENV = 0.62;

/** Himmel einer Map: im Schneesturm der bedeckte statt des klaren der Umgebung */
export const skyKey = (map: Pick<MapDef, 'theme' | 'storm'>): string => (map.storm ? 'storm' : map.theme);

export const hasPhotoSky = (themeId: string): boolean => themeId in SKIES;

/** Abendsonne: tiefer als sonst erlaubt, lange Schatten sind dort gewollt */
const LOW_SUN: Record<string, number> = { harbor: 0.27 };

/** Sonnenrichtung aus dem HDRI (nur bei klar erkennbarer Sonne), Höhe begrenzt für brauchbare Schatten */
export function photoSun(themeId: string): [number, number, number] | null {
  const s = SKIES[themeId];
  if (!s || s.sunPeak < 8) return null;
  const [phi, raw] = s.sun;
  const theta = Math.min(1.05, Math.max(LOW_SUN[themeId] ?? 0.38, raw));
  // three.js-Equirect-Konvention: u = atan2(z, x) / 2π + 0.5, v = asin(y) / π + 0.5
  return [Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi)];
}

export interface LightSetup {
  sunDir: [number, number, number];
  sunIntensity: number;
  /** Stärke des Umgebungslichts aus dem Himmelsbild */
  envIntensity: number;
  hemiIntensity: number;
  /** Himmelslicht im Lichtvolumen: Dort zählt die Verdeckung mit, deshalb darf der freie Himmel heller sein */
  giSky: number;
}

/** Lichtstärken einer Map – gemeinsam für Darstellung und Vorberechnung */
export function lightSetup(map: Pick<MapDef, 'theme' | 'storm'>): LightSetup {
  const T = themeFor(map);
  const photo = hasPhotoSky(skyKey(map));
  const sun = photoSun(skyKey(map));
  const d = sun ?? T.sunDir;
  const l = Math.hypot(...d);
  return {
    sunDir: [d[0] / l, d[1] / l, d[2] / l],
    // bedeckter Himmel ohne klare Sonne → weicheres, schwächeres Sonnenlicht
    sunIntensity: T.sunIntensity * (photo && !sun ? 0.55 : sun && !T.night ? SUNNY_SUN : 1),
    // Klarer Sonnenhimmel: weniger Umgebungslicht, damit Schatten Kontrast bekommen; bedeckter Himmel bleibt weich
    envIntensity: !photo ? (T.night ? 0.35 : 0.7) : T.night ? 0.85 : T.storm ? 0.95 : sun ? SUNNY_ENV : 1.45,
    // Mit Foto-Himmel liefert das Himmelsbild das indirekte Licht → Hemisphärenlicht nur als leichte Aufhellung
    hemiIntensity: T.hemiIntensity * (photo ? 0.35 : 1),
    giSky: T.night ? 2 : sun ? 3.4 : 1.8,
  };
}
