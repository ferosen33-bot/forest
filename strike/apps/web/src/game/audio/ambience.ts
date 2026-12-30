import type { ThemeId } from '@strike/shared';

/**
 * Umgebungsatmo je Map-Thema: durchgehende Flächen („Beds“, CC0-Aufnahmen als nahtlose Schleifen),
 * ein prozedurales Windpfeifen und zufällig platzierte Einzelgeräusche (Möwen, ferne Sirenen, dunkle Drones).
 * Reine Daten + reine Funktionen – die Wiedergabe steckt in AudioEngine (audio.ts).
 */

export interface AmbienceBedMix {
  /** Name aus AMBIENCE_MANIFEST.beds */
  bed: string;
  gain: number;
  /** Tiefpass in Hz (Entfernung/Dämpfung), optional */
  lp?: number;
}

export interface AmbienceEvent {
  /** Name aus AMBIENCE_MANIFEST.sprites */
  sprite: string;
  gain: number;
  /** Abstand zwischen zwei Ereignissen (s) */
  every: [number, number];
  /** horizontale Entfernung vom Hörer (m) */
  dist: [number, number];
  /** Höhe über dem Hörer (m) */
  height: [number, number];
  /** Tonhöhe/Abspielrate */
  rate: [number, number];
  /** Tiefpass in Hz (ferne Quelle) */
  lp?: number;
}

export interface AmbiencePreset {
  beds: AmbienceBedMix[];
  /** Pegel des prozeduralen Windpfeifens (0 = aus) */
  whistle: number;
  /** Pegel des prozeduralen Regenrauschens (0/fehlend = kein Regen) */
  rain?: number;
  events: AmbienceEvent[];
}

const gulls: AmbienceEvent = { sprite: 'gull', gain: 0.32, every: [7, 18], dist: [18, 45], height: [8, 22], rate: [0.92, 1.08] };
const siren: AmbienceEvent = { sprite: 'siren', gain: 0.16, every: [35, 80], dist: [120, 200], height: [0, 10], rate: [0.96, 1.04], lp: 1600 };
const drone: AmbienceEvent = { sprite: 'drone', gain: 0.22, every: [14, 30], dist: [30, 70], height: [0, 6], rate: [0.7, 0.9], lp: 1800 };

export const AMBIENCE_PRESETS: Record<ThemeId, AmbiencePreset> = {
  // Bohrinsel im Orkan: tiefes Tosen, Pfeifen im Stahl, Regen; Seegang, Gasflamme und Donner klingen aus render/rig… und game/rigAudio.ts
  ocean: { beds: [{ bed: 'wind', gain: 0.4 }, { bed: 'hum', gain: 0.09, lp: 320 }], whistle: 0.9, rain: 0.2, events: [] },
  // Wüstenstadt am Tag: offene Luft, leichter Wind, vereinzelte Vögel
  desert: { beds: [{ bed: 'outdoor', gain: 0.2 }, { bed: 'wind', gain: 0.14, lp: 2500 }, { bed: 'birds', gain: 0.07 }], whistle: 0.25, events: [] },
  ruins: { beds: [{ bed: 'outdoor', gain: 0.2 }, { bed: 'wind', gain: 0.17, lp: 2500 }, { bed: 'birds', gain: 0.06 }], whistle: 0.3, events: [] },
  // Hafen/Industrie: Wind vom Wasser, ferner Verkehr, Möwen
  industrial: { beds: [{ bed: 'wind', gain: 0.3, lp: 3000 }, { bed: 'traffic', gain: 0.14, lp: 900 }, { bed: 'hum', gain: 0.06, lp: 400 }], whistle: 0.35, events: [gulls] },
  // Großstadt bei Nacht: Verkehr, elektrisches Brummen, ferne Sirenen
  neon: { beds: [{ bed: 'traffic', gain: 0.16, lp: 2200 }, { bed: 'hum', gain: 0.07 }, { bed: 'outdoor', gain: 0.06 }], whistle: 0, rain: 0.25, events: [siren] },
  // Insel am Abend: Luft, etwas Seewind und Möwen; das Meer klingt von den Kaimauern her (emitters.ts)
  harbor: { beds: [{ bed: 'outdoor', gain: 0.16 }, { bed: 'wind', gain: 0.09, lp: 1600 }], whistle: 0, events: [gulls] },
  // Forschungsgarten: warme Luft, viele Vögel; der Regenwald unter der Kuppel hat eigene Klangquellen (emitters.ts)
  garden: { beds: [{ bed: 'outdoor', gain: 0.2 }, { bed: 'birds', gain: 0.13 }, { bed: 'wind', gain: 0.07, lp: 2000 }], whistle: 0, events: [] },
  // Arktis: kräftiger Wind mit Pfeifen
  arctic: { beds: [{ bed: 'wind', gain: 0.44 }], whistle: 1, events: [] },
  // Trainingsgelände: ruhig, Vögel
  training: { beds: [{ bed: 'outdoor', gain: 0.18 }, { bed: 'birds', gain: 0.1 }], whistle: 0, events: [] },
  // Quarantänezone: Wind, dumpfe Stadt, Drones und ferne Sirenen
  outbreak: { beds: [{ bed: 'wind', gain: 0.32, lp: 2500 }, { bed: 'traffic', gain: 0.1, lp: 500 }, { bed: 'hum', gain: 0.08, lp: 600 }], whistle: 0.45, events: [drone, { ...siren, every: [25, 55] }] },
};

/** Minimale Welt-Schnittstelle für die Raumerkennung (CollisionWorld erfüllt sie). */
export interface RayWorld {
  raycast(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, maxT: number, opts?: { ignoreShootThrough?: boolean }): { t: number; ny: number } | null;
}

const UP_RAYS: [number, number, number][] = (() => {
  const r: [number, number, number][] = [[0, 1, 0]];
  const s = Math.sin(0.6),
    c = Math.cos(0.6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    r.push([Math.cos(a) * s, c, Math.sin(a) * s]);
  }
  return r;
})();
const SIDE_RAYS: [number, number, number][] = Array.from({ length: 8 }, (_, i) => {
  const a = (i / 8) * Math.PI * 2 + 0.2;
  return [Math.cos(a), 0, Math.sin(a)];
});

/**
 * Wie „drinnen“ ist der Hörer? 0 = freier Himmel, 1 = geschlossener Raum.
 * Strahlen nach oben, die eine Decke treffen (innerhalb 14 m), bestimmen den Wert; seitliche Wände
 * (innerhalb 7 m) verstärken ihn.
 * Gitter/Zäune (shootThrough) dämpfen nicht.
 */
export function enclosure(world: RayWorld, pos: { x: number; y: number; z: number }): number {
  let roof = 0;
  for (const [x, y, z] of UP_RAYS) {
    // nur Decken zählen (Unterseite trifft nach unten zeigend), nicht die Wände einer Gasse
    const h = world.raycast(pos, { x, y, z }, 14, { ignoreShootThrough: true });
    if (h && h.ny < -0.5) roof++;
  }
  let walls = 0;
  for (const [x, y, z] of SIDE_RAYS) if (world.raycast(pos, { x, y, z }, 7, { ignoreShootThrough: true })) walls++;
  const r = roof / UP_RAYS.length,
    w = walls / SIDE_RAYS.length;
  // ohne Dach bleibt man draußen, auch zwischen engen Wänden (Gasse)
  return Math.min(1, r * (0.55 + 0.45 * w) * 1.1);
}

/** Tiefpass und Pegel der Außenatmo abhängig von der Raumerkennung. */
export function enclosureFilter(e: number): { lp: number; gain: number } {
  const k = Math.max(0, Math.min(1, e));
  return { lp: Math.round(14000 * Math.pow(650 / 14000, k)), gain: 1 - 0.55 * k };
}
