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
};

export const GARDEN_KINDS = Object.keys(GARDEN_PARTS) as GardenPlaceKind[];
