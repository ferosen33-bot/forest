import type { GardenPlaceKind, MaterialId } from '../world/types';
import type { VehiclePart } from './coverProps';

/**
 * Unverwechselbare Orte auf Terrarium: Kollision (lokale Achsen, Vorderseite +Z, Ursprung unten mittig, Meter).
 * Zeichnung: apps/web/src/game/render/placesGarden.ts.
 */
/** Rundes Bauteil als Achteck aus drei Körpern */
const round = (r: number, y0: number, y1: number, x = 0, z = 0): VehiclePart[] => [
  { x, hx: r * 0.94, y0, y1, z0: z - r * 0.36, z1: z + r * 0.36 },
  { x, hx: r * 0.7, y0, y1, z0: z - r * 0.7, z1: z + r * 0.7 },
  { x, hx: r * 0.36, y0, y1, z0: z - r * 0.94, z1: z + r * 0.94 },
];
/** Glasröhren der Algenreihe: Abstand und Halbmesser */
export const ALGAE_TUBES = { x: [-1.5, -0.5, 0.5, 1.5], r: 0.34 } as const;

/** Barhocker vor der Theke des Cafés (x) */
export const CAFE_STOOLS = [-1.55, -0.6, 0.35, 1.3] as const;

export const GARDEN_PARTS: Record<GardenPlaceKind, readonly VehiclePart[]> = {
  algaetower: [...round(1.45, 0, 0.7), ...round(1.2, 0.7, 4.6), ...round(1.35, 4.6, 5.2)],
  // zwischen den Röhren sieht und schießt man hindurch
  algaerow: [
    { hx: 2.1, y0: 0, y1: 0.55, z0: -0.5, z1: 0.5 },
    ...ALGAE_TUBES.x.map((x) => ({ x, hx: ALGAE_TUBES.r, y0: 0.55, y1: 2.55, z0: -ALGAE_TUBES.r, z1: ALGAE_TUBES.r })),
    { hx: 2.1, y0: 2.55, y1: 2.8, z0: -0.36, z1: 0.36 },
  ],
  hydrorack: [{ hx: 2.5, y0: 0, y1: 2.55, z0: -0.55, z1: 0.55 }],
  hydrobed: [{ hx: 2.5, y0: 0, y1: 1.02, z0: -0.7, z1: 0.7 }],
  harvester: [
    { hx: 1.3, y0: 0, y1: 0.35, z0: -0.7, z1: 0.7 },
    { hx: 0.62, y0: 0.35, y1: 1.3, z0: -0.62, z1: 0.62 },
    { hx: 0.24, y0: 1.3, y1: 2.6, z0: -0.24, z1: 0.24 },
  ],
  planterbig: round(1.7, 0, 0.62),
  seedshelf: [{ hx: 1.5, y0: 0, y1: 2.4, z0: -0.36, z1: 0.36 }],
  infodesk: [
    { hx: 1.6, y0: 0, y1: 1.08, z0: -0.42, z1: 0.42 },
    { x: -2.0, hx: 0.42, y0: 0, y1: 1.08, z0: -1.1, z1: 0.3 },
    { x: 2.0, hx: 0.42, y0: 0, y1: 1.08, z0: -1.1, z1: 0.3 },
  ],
  monotrain: [
    { hx: 8.2, y0: 0.35, y1: 3.5, z0: -1.3, z1: 1.3 },
    { hx: 9.4, y0: 0.35, y1: 2.3, z0: -1.2, z1: 1.2 },
    { hx: 9.6, y0: 0, y1: 0.35, z0: -0.6, z1: 0.6 },
  ],
  jungletree: [...round(0.95, 0, 0.7), ...round(0.62, 0.7, 7)],
  // Möbel: Rückseite bei −Z
  loungesofa: [
    { hx: 1.08, y0: 0, y1: 0.45, z0: -0.44, z1: 0.44 },
    { hx: 1.08, y0: 0.45, y1: 0.78, z0: -0.44, z1: -0.18 },
    ...[-0.98, 0.98].map((x) => ({ x, hx: 0.1, y0: 0.45, y1: 0.6, z0: -0.18, z1: 0.42 })),
  ],
  slatbench: [{ hx: 0.95, y0: 0, y1: 0.46, z0: -0.22, z1: 0.22 }],
  cafebar: [
    { hx: 2.3, y0: 0, y1: 1.1, z0: -0.36, z1: 0.36 },
    { x: 1.45, hx: 0.7, y0: 1.1, y1: 1.5, z0: -0.32, z1: 0.24 }, // Kuchenvitrine
    { x: -1.55, hx: 0.42, y0: 1.1, y1: 1.54, z0: -0.32, z1: 0.14 }, // Kaffeemaschine
    ...CAFE_STOOLS.map((x) => ({ x, hx: 0.17, y0: 0, y1: 0.77, z0: 0.6, z1: 0.94 })),
  ],
  cafeback: [
    { hx: 2.3, y0: 0, y1: 0.95, z0: -0.24, z1: 0.24 },
    { hx: 2.3, y0: 0.95, y1: 2.4, z0: -0.24, z1: 0.06 },
  ],
  workdesk: [
    { hx: 0.8, y0: 0, y1: 0.75, z0: -0.38, z1: 0.38 },
    { hx: 0.32, y0: 0.75, y1: 1.2, z0: -0.26, z1: -0.1 },
  ],
  officechair: [
    { hx: 0.27, y0: 0, y1: 0.5, z0: -0.27, z1: 0.27 },
    { hx: 0.23, y0: 0.5, y1: 1.02, z0: -0.3, z1: -0.17 },
  ],
  labcabinet: [{ hx: 0.6, y0: 0, y1: 2.05, z0: -0.24, z1: 0.24 }],
  vitrine: [{ hx: 0.9, y0: 0, y1: 1.32, z0: -0.38, z1: 0.38 }],
  saguaro: round(0.235, 0, 3.05),
  planttub: round(0.34, 0, 0.52),
};

export const GARDEN_MAT: Record<GardenPlaceKind, MaterialId> = {
  algaetower: 'ice',
  algaerow: 'ice',
  hydrorack: 'metal',
  hydrobed: 'metal',
  harvester: 'metal',
  planterbig: 'concrete',
  seedshelf: 'metal',
  infodesk: 'wood',
  monotrain: 'metal',
  jungletree: 'wood',
  loungesofa: 'wood',
  slatbench: 'wood',
  cafebar: 'wood',
  cafeback: 'wood',
  workdesk: 'wood',
  officechair: 'metal',
  labcabinet: 'metal',
  vitrine: 'wood',
  saguaro: 'rubber',
  planttub: 'concrete',
};

export const GARDEN_KINDS = Object.keys(GARDEN_PARTS) as GardenPlaceKind[];
