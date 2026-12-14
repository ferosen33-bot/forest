// Zentrale Einstellungen: Grafikstufen und Spielbalance an einem Ort,
// damit du das Spiel später leicht feinjustieren kannst.

export type QualityLevel = 'low' | 'medium' | 'high' | 'ultra';

export interface QualitySettings {
  /** Obergrenze für devicePixelRatio (Handys haben oft 3 → sehr teuer). */
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Umgebungsverdeckung (N8AO): Kontaktschatten in Ecken und unter Figuren. */
  ambientOcclusion: boolean;
  bloom: boolean;
  /** Kantenglättung per SMAA (Post-Processing). */
  smaa: boolean;
  /** Echte Punktlichter, die mit der Kamera zu den nächsten Laternen wandern. */
  dynamicLights: number;
  rain: boolean;
  rainDrops: number;
  /** Sichtweite in Metern (Kamera-Far + Nebel). */
  viewDistance: number;
  /** Echte Spiegelungen in Pfützen: Anteil der Bildauflösung (0 = aus, nur Umgebungs-Map) */
  reflections: number;
}

export const QUALITY: Record<QualityLevel, QualitySettings> = {
  low: {
    maxPixelRatio: 1, shadows: false, shadowMapSize: 512, ambientOcclusion: false,
    bloom: false, smaa: false, dynamicLights: 2, rain: false, rainDrops: 0, viewDistance: 160, reflections: 0.14,
  },
  medium: {
    maxPixelRatio: 1.5, shadows: true, shadowMapSize: 1024, ambientOcclusion: false,
    bloom: true, smaa: true, dynamicLights: 4, rain: true, rainDrops: 2500, viewDistance: 220, reflections: 0.22,
  },
  high: {
    maxPixelRatio: 2, shadows: true, shadowMapSize: 2048, ambientOcclusion: true,
    bloom: true, smaa: true, dynamicLights: 6, rain: true, rainDrops: 5000, viewDistance: 300, reflections: 0.33,
  },
  ultra: {
    maxPixelRatio: 3, shadows: true, shadowMapSize: 4096, ambientOcclusion: true,
    bloom: true, smaa: true, dynamicLights: 8, rain: true, rainDrops: 9000, viewDistance: 400, reflections: 0.5,
  },
};

export const QUALITY_ORDER: QualityLevel[] = ['low', 'medium', 'high', 'ultra'];

export const QUALITY_LABEL: Record<QualityLevel, string> = {
  low: 'Niedrig',
  medium: 'Mittel',
  high: 'Hoch',
  ultra: 'Ultra',
};

/** Schätzt eine passende Startstufe; danach regelt die FPS-Messung nach. */
export function detectQuality(): QualityLevel {
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
  const cores = navigator.hardwareConcurrency ?? 4;
  if (mobile) return cores >= 8 ? 'high' : 'medium';
  return cores >= 8 ? 'ultra' : 'high';
}

export const BALANCE = {
  player: { maxHp: 100, walkSpeed: 4.2, runSpeed: 7.5, damage: 14, attackRange: 1.9, attackCooldown: 0.45 },
  member: { maxHp: 70, speed: 7.0, damage: 9, attackRange: 1.8, attackCooldown: 0.75, reviveTime: 12 },
  rival: { maxHp: 55, speed: 5.2, damage: 7, attackRange: 1.7, attackCooldown: 0.95, aggroRange: 11, leash: 26 },
  turf: { captureRadius: 4.5, captureTime: 4, guardClearRadius: 16, incomeInterval: 45, respawnGuards: 90 },
  rewards: {
    rivalKo: { xp: 15, cash: 20 },
    capture: { xp: 120, cash: 250 },
    jobBase: { xp: 60, cash: 150 },
  },
  koCashLossPercent: 10,
  /** Bußgeld, wenn ein Rotlichtblitzer auslöst */
  redLightFine: 75,
};
