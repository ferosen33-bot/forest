import type { CoverPropKind, MaterialId, PlaceKind } from '../world/types';
import { GARDEN_KINDS, GARDEN_MAT, GARDEN_PARTS } from './coverGarden';
import { ZOMBIE_KINDS, ZOMBIE_MAT, ZOMBIE_PARTS } from './coverZombie';

/** Kollisionskörper eines Fahrzeugs in lokalen Achsen: Front nach −Z, Ursprung unten mittig, Maße in Metern. */
export interface VehiclePart {
  hx: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  /** Mitte quer zur Front (Teile, die nicht mittig stehen: Pfosten, Säulen) */
  x?: number;
  /** Bewegt sich bei einem Ereignis der Fluchtroute (Karussellpferd, Gondel) und verliert dann seine Kollision */
  spin?: boolean;
}

/** Zwei gleiche Teile links und rechts der Mitte */
const pair = (x: number, p: VehiclePart): VehiclePart[] => [
  { ...p, x: -x },
  { ...p, x },
];

/** Ladenfront: Schaufenster mit Tür, darüber das Vordach */
const SHOP: VehiclePart[] = [
  { hx: 3.1, y0: 0, y1: 3.2, z0: -0.3, z1: 0.3 },
  { hx: 3.1, y0: 2.58, y1: 2.68, z0: 0.3, z1: 0.73 },
];

/**
 * Große Modelle als Deckung. Die Körper folgen der Silhouette der Modelle
 * (apps/web/public/assets/props/<id>.gltf.json, asset.extras.profile aus tools/assets/convert_props.mjs);
 * apps/web/test/vehicle.test.ts prüft, dass sie nirgends über das Modell hinausragen und es abdecken.
 * Freie Räume unter Eisenbahnwagen bleiben frei (Kugeln gehen darunter durch, so wie man es sieht).
 */
export const COVER_PARTS: Record<CoverPropKind, readonly VehiclePart[]> = {
  ...ZOMBIE_PARTS,
  ...GARDEN_PARTS,
  car_sedan: [
    { hx: 0.9, y0: 0, y1: 0.55, z0: -2.44, z1: -1.63 }, // Front (offener Motorraum)
    { hx: 0.9, y0: 0, y1: 0.76, z0: -1.63, z1: 2.44 }, // Karosserie
    { hx: 0.76, y0: 0.76, y1: 1.12, z0: -0.5, z1: 1.35 }, // Fahrgastzelle
    { hx: 0.74, y0: 0.76, y1: 1.2, z0: -1.22, z1: -0.85 }, // aufgeklappte Motorhaube, unten
    { hx: 0.74, y0: 1.2, y1: 1.66, z0: -1.78, z1: -1.3 }, // aufgeklappte Motorhaube, oben
  ],
  van: [
    { hx: 1.12, y0: 0, y1: 1.3, z0: -2.65, z1: 2.65 }, // Unterbau mit Motorhaube
    { hx: 1.08, y0: 1.3, y1: 2.12, z0: -1.3, z1: 2.43 }, // Laderaum
    { hx: 1.08, y0: 1.3, y1: 1.9, z0: 2.43, z1: 2.65 }, // Hecktüren (abgerundet)
    { hx: 1.08, y0: 1.3, y1: 1.7, z0: -1.77, z1: -1.3 }, // Windschutzscheibe, unten
    { hx: 1.08, y0: 1.7, y1: 1.9, z0: -1.55, z1: -1.3 }, // Windschutzscheibe, oben
  ],
  covered_car: [
    { hx: 0.88, y0: 0, y1: 0.86, z0: -2.26, z1: 2.24 },
    { hx: 0.8, y0: 0.86, y1: 1.12, z0: -1.95, z1: 0.95 },
    { hx: 0.7, y0: 1.12, y1: 1.44, z0: -1.55, z1: 0.5 },
  ],
  ambulance: [
    { hx: 0.98, y0: 0, y1: 1.3, z0: -2.6, z1: 2.45 }, // Unterbau mit Motorhaube
    { hx: 0.92, y0: 1.3, y1: 1.76, z0: -1.27, z1: -1.12 }, // Windschutzscheibe, unten
    { hx: 0.92, y0: 1.3, y1: 2.06, z0: -1.12, z1: -0.9 }, // Windschutzscheibe, oben
    { hx: 0.92, y0: 1.3, y1: 2.34, z0: -0.9, z1: 2.45 }, // Kofferaufbau
  ],
  snowmobile: [
    { hx: 0.3, y0: 0, y1: 0.7, z0: -1.52, z1: -0.3 }, // Heck mit Raupe
    { hx: 0.4, y0: 0, y1: 0.7, z0: -0.3, z1: 1.1 }, // Rumpf
    { hx: 0.34, y0: 0.2, y1: 0.55, z0: 1.1, z1: 1.28 }, // Nase
    { hx: 0.45, y0: 0, y1: 0.2, z0: 0.6, z1: 1.45 }, // Kufen
    { hx: 0.32, y0: 0.7, y1: 0.84, z0: -0.78, z1: -0.2 }, // Sitz
    { hx: 0.4, y0: 0.7, y1: 1.1, z0: 0.28, z1: 0.74 }, // Lenker und Scheibe
    { hx: 0.34, y0: 0.7, y1: 0.9, z0: 0.74, z1: 1.0 }, // Haube
  ],
  railtank: [
    { hx: 1.15, y0: 0, y1: 0.75, z0: -4.95, z1: -2.45 }, // Drehgestell
    { hx: 1.15, y0: 0, y1: 0.75, z0: 2.45, z1: 4.95 },
    { hx: 1.27, y0: 0.75, y1: 1.24, z0: -5.95, z1: 5.95 }, // Rahmen
    { hx: 1.26, y0: 1.24, y1: 3.55, z0: -5.16, z1: 5.14 }, // zwei Tankcontainer
  ],
  wagon: [
    { hx: 1.0, y0: 0, y1: 0.75, z0: -3.55, z1: -2.7 }, // vier Achsen
    { hx: 1.0, y0: 0, y1: 0.75, z0: -1.95, z1: -1.1 },
    { hx: 1.0, y0: 0, y1: 0.75, z0: 0.6, z1: 1.45 },
    { hx: 1.0, y0: 0, y1: 0.75, z0: 2.25, z1: 3.1 },
    { hx: 1.34, y0: 0.75, y1: 3.66, z0: -3.73, z1: 3.18 }, // Wagenkasten (Schiebetüren geschlossen)
  ],
  coach: [
    { hx: 1.55, y0: 0, y1: 2.64, z0: -7.24, z1: 7.24 }, // Wagenkasten
    { hx: 1.25, y0: 2.64, y1: 3.1, z0: -7.0, z1: 7.24 }, // Tonnendach
  ],
  tent: [
    { hx: 2.12, y0: 0, y1: 0.75, z0: -3.2, z1: 1.8 }, // Zeltkörper, nach oben schmaler
    { hx: 1.84, y0: 0.75, y1: 1.4, z0: -3.18, z1: 1.78 },
    { hx: 1.45, y0: 1.4, y1: 1.9, z0: -3.16, z1: 1.78 },
    { hx: 0.9, y0: 1.9, y1: 2.3, z0: -3.16, z1: 1.77 },
    { hx: 0.42, y0: 2.3, y1: 2.66, z0: -3.16, z1: 1.76 },
    { hx: 0.44, y0: 0, y1: 1.5, z0: 1.8, z1: 2.55 }, // Eingang
  ],
  // Rundtank: drei Körper bilden ein Achteck
  tank: [
    { hx: 1.5, y0: 0, y1: 4.4, z0: -0.62, z1: 0.85 },
    { hx: 1.12, y0: 0, y1: 4.4, z0: -1.05, z1: 1.35 },
    { hx: 0.62, y0: 0, y1: 4.4, z0: -1.42, z1: 1.68 },
  ],
  tankpair: [
    { hx: 1.05, y0: 0, y1: 0.3, z0: -2.4, z1: 2.4 }, // Grundrahmen
    { hx: 0.76, y0: 0.3, y1: 3.0, z0: -1.95, z1: -0.75 }, // zwei Behälter
    { hx: 0.45, y0: 0.3, y1: 3.0, z0: -2.1, z1: -0.6 },
    { hx: 0.76, y0: 0.3, y1: 3.0, z0: 0.7, z1: 1.9 },
    { hx: 0.45, y0: 0.3, y1: 3.0, z0: 0.55, z1: 2.05 },
  ],
  // Kofferlastwagen (Front nach +Z): zwischen den Achsen bleibt unten ein Spalt, durch den man sieht und schießt
  boxtruck: [
    { hx: 0.98, y0: 0, y1: 0.75, z0: -2.0, z1: -1.12 }, // Hinterachse
    { hx: 0.98, y0: 0, y1: 0.75, z0: 1.4, z1: 2.1 }, // Vorderachse
    { hx: 0.9, y0: 0.4, y1: 0.75, z0: -0.85, z1: 1.4 }, // Tank und Kästen
    { hx: 1.05, y0: 0.7, y1: 2.82, z0: -2.95, z1: 1.09 }, // Koffer
    { hx: 1.05, y0: 0.44, y1: 1.4, z0: 1.09, z1: 2.8 }, // Fahrerhaus
    { hx: 1.02, y0: 1.4, y1: 2.16, z0: 1.12, z1: 2.52 },
    { hx: 0.95, y0: 0.42, y1: 0.68, z0: 2.8, z1: 2.97 }, // Stoßstange
  ],
  // Gabelstapler (Gabel nach −Z): Kabine und Hubmast sind offen
  forklift: [
    { hx: 0.55, y0: 0, y1: 0.16, z0: -1.7, z1: -0.75 }, // Gabel
    { hx: 0.6, y0: 0, y1: 1.22, z0: -0.75, z1: -0.42 }, // Gabelträger
    { hx: 0.6, y0: 0, y1: 0.64, z0: -0.42, z1: 1.7 },
    { hx: 0.6, y0: 0.64, y1: 1.16, z0: 0.2, z1: 1.68 }, // Sitz und Gegengewicht
    { hx: 0.28, y0: 1.16, y1: 1.46, z0: 1.12, z1: 1.45 }, // Gasflasche
    { hx: 0.5, y0: 2.0, y1: 2.09, z0: -0.1, z1: 0.95 }, // Schutzdach
  ],
  palletjack: [
    { hx: 0.27, y0: 0, y1: 0.08, z0: -0.78, z1: 0.5 },
    { hx: 0.22, y0: 0, y1: 0.36, z0: 0.5, z1: 0.72 },
  ],
  // zusammengesetzt (mapRenderer): beladene Palette, Stapel aus sechs leeren Paletten
  pallet_load: [{ hx: 0.6, y0: 0, y1: 1.16, z0: -0.56, z1: 0.56 }],
  pallets: [{ hx: 0.6, y0: 0, y1: 0.87, z0: -0.58, z1: 0.58 }],
  generator: [{ hx: 0.63, y0: 0, y1: 0.93, z0: -0.42, z1: 0.42 }],
  // zusammengesetzt aus Einzelmodellen (mapRenderer): zwei Reifenstapel, vier Müllsäcke
  tyres: [
    { hx: 0.28, y0: 0, y1: 0.82, z0: -0.6, z1: -0.04 },
    { hx: 0.28, y0: 0, y1: 0.49, z0: 0.04, z1: 0.6 },
  ],
  trashbags: [{ hx: 0.42, y0: 0, y1: 0.42, z0: -0.42, z1: 0.42 }],
  // Einrichtung: Rückenlehnen liegen auf der Seite −Z, Schränke und Tische sind voll
  table_round: [{ hx: 0.38, y0: 0, y1: 0.746, z0: -0.38, z1: 0.38 }],
  stool: [{ hx: 0.15, y0: 0, y1: 0.418, z0: -0.15, z1: 0.15 }],
  bench: [
    { hx: 1.2, y0: 0, y1: 0.56, z0: -0.39, z1: 0.38 },
    { hx: 1.2, y0: 0.56, y1: 1.02, z0: -0.39, z1: -0.28 },
  ],
  daybed: [
    { hx: 0.97, y0: 0, y1: 0.52, z0: -0.42, z1: 0.42 },
    { hx: 0.8, y0: 0.52, y1: 1.02, z0: -0.42, z1: -0.3 },
  ],
  cabinet: [{ hx: 0.59, y0: 0, y1: 1.18, z0: -0.3, z1: 0.3 }],
  pot: [{ hx: 0.23, y0: 0, y1: 0.42, z0: -0.23, z1: 0.23 }],
  basket: [{ hx: 0.17, y0: 0, y1: 0.2, z0: -0.12, z1: 0.12 }],
  winebarrel: [{ hx: 0.34, y0: 0, y1: 0.87, z0: -0.34, z1: 0.34 }],
  desk: [{ hx: 0.99, y0: 0, y1: 0.785, z0: -0.46, z1: 0.46 }],
  armchair: [
    { hx: 0.38, y0: 0, y1: 0.5, z0: -0.45, z1: 0.46 },
    { hx: 0.3, y0: 0.5, y1: 0.96, z0: -0.45, z1: -0.2 },
  ],
  sofa: [
    { hx: 0.88, y0: 0, y1: 0.44, z0: -0.4, z1: 0.38 },
    { hx: 0.8, y0: 0.44, y1: 0.69, z0: -0.4, z1: -0.16 },
  ],
  toolchest: [
    { hx: 0.33, y0: 0, y1: 0.4, z0: -0.2, z1: 0.2 },
    { hx: 0.33, y0: 0.4, y1: 0.63, z0: -0.2, z1: -0.1 },
  ],
  milcrate: [{ hx: 0.88, y0: 0, y1: 0.27, z0: -0.42, z1: 0.42 }],
  sideboard: [{ hx: 1.21, y0: 0, y1: 0.68, z0: -0.25, z1: 0.25 }],
  roundtable: [
    { hx: 0.62, y0: 0, y1: 0.49, z0: -0.24, z1: 0.24 },
    { hx: 0.45, y0: 0, y1: 0.49, z0: -0.45, z1: 0.45 },
    { hx: 0.24, y0: 0, y1: 0.49, z0: -0.62, z1: 0.62 },
  ],
  loungechair: [
    { hx: 0.47, y0: 0, y1: 0.55, z0: -0.44, z1: 0.52 },
    { hx: 0.34, y0: 0.55, y1: 1.1, z0: -0.55, z1: -0.24 },
  ],
  coffeetable: [{ hx: 0.29, y0: 0, y1: 0.39, z0: -0.59, z1: 0.59 }],
  stall: [
    { hx: 1.2, y0: 0, y1: 0.9, z0: -0.44, z1: 0.44 }, // Tisch mit Auslage
    { hx: 1.3, y0: 2.2, y1: 2.42, z0: -0.8, z1: 0.7 }, // Stoffdach
  ],
  arcade: [
    { hx: 0.36, y0: 0, y1: 1.0, z0: -0.4, z1: 0.4 }, // Gehäuse mit Bedienpult
    { hx: 0.36, y0: 1.0, y1: 1.85, z0: -0.4, z1: 0.14 }, // Bildschirm
  ],
  vending: [{ hx: 0.5, y0: 0, y1: 1.9, z0: -0.38, z1: 0.38 }],

  // --- Unverwechselbare Orte (Modelle) ---
  torii: [
    ...pair(1.15, { hx: 0.33, y0: 0, y1: 0.85, z0: -0.33, z1: 0.33 }),
    ...pair(1.15, { hx: 0.18, y0: 0.85, y1: 3.9, z0: -0.18, z1: 0.18 }),
    { hx: 1.9, y0: 2.75, y1: 3.1, z0: -0.16, z1: 0.16 }, // unterer Querbalken
    { hx: 2.5, y0: 3.9, y1: 4.8, z0: -0.4, z1: 0.4 }, // Dachbalken
  ],
  marketgate: [
    ...pair(2.65, { hx: 0.24, y0: 0, y1: 1, z0: -1.03, z1: 1.03 }),
    ...pair(4.93, { hx: 0.21, y0: 0, y1: 1, z0: -1.03, z1: 1.03 }),
    ...pair(2.65, { hx: 0.24, y0: 1, y1: 1.6, z0: -0.6, z1: 0.6 }),
    ...pair(4.93, { hx: 0.21, y0: 1, y1: 1.6, z0: -0.6, z1: 0.6 }),
    ...pair(2.65, { hx: 0.18, y0: 1.6, y1: 5, z0: -0.18, z1: 0.18 }),
    ...pair(4.93, { hx: 0.18, y0: 1.6, y1: 3.2, z0: -0.18, z1: 0.18 }),
    ...pair(3.8, { hx: 0.95, y0: 2.4, y1: 3.2, z0: -0.15, z1: 0.15 }), // Tafeln über den Seitendurchgängen
    ...pair(4.1, { hx: 1.7, y0: 3.2, y1: 4.1, z0: -0.58, z1: 0.58 }), // Seitendächer
    { hx: 2.45, y0: 3.5, y1: 5, z0: -0.18, z1: 0.18 },
    { hx: 3.3, y0: 5, y1: 5.9, z0: -0.55, z1: 0.55 },
  ],
  toro: [
    { hx: 0.38, y0: 0, y1: 0.25, z0: -0.38, z1: 0.38 },
    { hx: 0.27, y0: 0.25, y1: 0.5, z0: -0.27, z1: 0.27 },
    { hx: 0.14, y0: 0.5, y1: 1.05, z0: -0.14, z1: 0.14 },
    { hx: 0.21, y0: 1.05, y1: 1.88, z0: -0.21, z1: 0.21 },
  ],
  shrine: [
    { x: -0.1, hx: 1.22, y0: 0, y1: 0.95, z0: -1.65, z1: 0.98 }, // Sockel mit Umgang und Geländer
    { x: -0.1, hx: 0.42, y0: 0, y1: 0.45, z0: 0.98, z1: 1.55 }, // Treppe
    { x: -0.82, hx: 0.08, y0: 0, y1: 1.78, z0: 1.12, z1: 1.28 },
    { x: 0.62, hx: 0.08, y0: 0, y1: 1.78, z0: 1.12, z1: 1.28 },
    { x: -0.07, hx: 0.73, y0: 0.95, y1: 1.78, z0: -1.15, z1: 0.2 }, // Haus
    { x: -0.07, hx: 1.27, y0: 1.78, y1: 2.3, z0: -1.7, z1: 1.42 }, // Dach
    { hx: 1.35, y0: 2.3, y1: 2.95, z0: -0.95, z1: 0 },
  ],
  komainu: [
    { hx: 0.27, y0: 0, y1: 0.6, z0: -0.5, z1: 0.48 },
    { hx: 0.24, y0: 0.6, y1: 1.12, z0: 0, z1: 0.5 },
  ],
  maneki: [
    { x: -0.05, hx: 1, y0: 0, y1: 1.5, z0: -0.86, z1: 0.84 },
    { x: 0.1, hx: 0.95, y0: 1.5, y1: 2.05, z0: -0.7, z1: 0.6 },
    { x: -0.05, hx: 0.68, y0: 2.05, y1: 2.6, z0: -0.5, z1: 0.35 },
  ],
  claw: [
    { hx: 0.45, y0: 0, y1: 1, z0: -0.55, z1: 0.55 },
    { hx: 0.45, y0: 1, y1: 2.08, z0: -0.55, z1: 0.36 },
  ],
  turnstile: [
    { x: -0.21, hx: 0.17, y0: 0, y1: 1.03, z0: -0.5, z1: 0.5 },
    { x: 0.18, hx: 0.2, y0: 0.45, y1: 0.9, z0: -0.14, z1: 0.14 }, // Sperrarme
  ],
  scooter: [
    { x: 0.05, hx: 0.22, y0: 0, y1: 0.95, z0: -0.88, z1: 0.88 },
    { hx: 0.32, y0: 0.95, y1: 1.12, z0: 0.05, z1: 0.5 },
  ],
  tuktuk: [
    { hx: 0.58, y0: 0, y1: 0.52, z0: -1.28, z1: 1.28 },
    { hx: 0.55, y0: 0.52, y1: 1.05, z0: -1.18, z1: -0.68 }, // Bug
    { hx: 0.55, y0: 1.05, y1: 1.62, z0: -0.95, z1: -0.72 }, // Windschutzscheibe
    { hx: 0.56, y0: 0.52, y1: 1.05, z0: 0.3, z1: 1.25 }, // Rückbank und Heck
    { hx: 0.56, y0: 1.05, y1: 1.6, z0: 0.95, z1: 1.2 },
    { hx: 0.6, y0: 1.6, y1: 1.73, z0: -0.72, z1: 1.15 }, // Dach
  ],
  barcounter: [
    { hx: 2.08, y0: 0, y1: 1.09, z0: -0.33, z1: 0.66 },
    ...pair(1.92, { hx: 0.2, y0: 0, y1: 1.09, z0: 0.66, z1: 0.96 }),
    ...[-1.78, -1.14, -0.45].map((x) => ({ x, hx: 0.18, y0: 0, y1: 0.82, z0: -0.84, z1: -0.46 })), // Hocker
    ...[0.98, 1.54].map((x) => ({ x, hx: 0.21, y0: 0, y1: 1, z0: -0.97, z1: -0.52 })),
  ],
  backbar: [{ hx: 2.22, y0: 0, y1: 2.38, z0: -0.23, z1: 0.17 }],
  fountain: [
    { hx: 1.36, y0: 0, y1: 0.96, z0: -0.62, z1: 0.62 },
    { hx: 0.62, y0: 0, y1: 0.96, z0: -1.33, z1: 1.33 },
    { hx: 1.02, y0: 0, y1: 0.96, z0: -1.0, z1: 1.0 },
    { hx: 0.24, y0: 0.96, y1: 1.5, z0: -0.24, z1: 0.24 },
    { hx: 0.55, y0: 1.5, y1: 1.92, z0: -0.55, z1: 0.55 },
  ],
  fuelpump: [
    { hx: 1.2, y0: 0, y1: 0.09, z0: -0.31, z1: 0.31 },
    { hx: 0.36, y0: 0.09, y1: 1.86, z0: -0.2, z1: 0.2 },
  ],
  ruins: [
    { hx: 2.9, y0: 0, y1: 0.24, z0: -3.4, z1: 3.3 }, // Bodenplatten
    ...pair(2.46, { hx: 0.34, y0: 0.24, y1: 1.1, z0: -2.95, z1: -1.15 }), // Mauerreste
    ...pair(2.46, { hx: 0.34, y0: 0.24, y1: 1.1, z0: -0.65, z1: 1.1 }),
    ...pair(2.46, { hx: 0.32, y0: 1.1, y1: 2.05, z0: -2.5, z1: 0.6 }),
    ...pair(2.46, { hx: 0.31, y0: 2.05, y1: 4, z0: -2.14, z1: -1.52 }), // Säulen
    ...pair(2.46, { hx: 0.31, y0: 2.05, y1: 4, z0: -0.31, z1: 0.31 }),
    ...pair(2.46, { hx: 0.45, y0: 4, y1: 4.55, z0: -2.25, z1: 0.45 }),
    { hx: 2.8, y0: 4.55, y1: 5.3, z0: -1.75, z1: -0.75 }, // Querbalken
    ...pair(1.22, { hx: 0.6, y0: 0.24, y1: 0.95, z0: 2.12, z1: 2.82 }),
    ...pair(0.93, { hx: 0.32, y0: 0.95, y1: 4.3, z0: 2.16, z1: 2.8 }),
  ],
  pharaoh: [
    { hx: 0.56, y0: 0, y1: 0.28, z0: -0.98, z1: 0.94 },
    { x: 0.04, hx: 0.53, y0: 0.28, y1: 1.35, z0: -0.28, z1: 0.98 },
    { x: 0.04, hx: 0.47, y0: 1.35, y1: 2.25, z0: 0.42, z1: 0.98 },
    { x: 0.04, hx: 0.34, y0: 2.25, y1: 2.72, z0: 0.48, z1: 0.95 },
  ],
  jars: [
    { x: 0.8, hx: 0.36, y0: 0, y1: 0.86, z0: -0.08, z1: 0.66 },
    { x: -0.88, hx: 0.28, y0: 0, y1: 0.64, z0: -0.52, z1: -0.02 },
    { x: 0.02, hx: 0.17, y0: 0, y1: 0.88, z0: -0.74, z1: -0.4 },
    { x: -0.4, hx: 0.13, y0: 0, y1: 0.42, z0: 0.5, z1: 0.76 },
  ],
  foodcart: [
    { x: -0.1, hx: 0.8, y0: 0, y1: 1.02, z0: -0.64, z1: 0.48 },
    { x: -0.14, hx: 0.7, y0: 1.02, y1: 1.5, z0: -0.56, z1: 0 }, // Grillhaube
  ],
  cafeset: [
    { hx: 0.33, y0: 0, y1: 0.73, z0: -0.33, z1: 0.33 },
    { x: 0.12, hx: 0.21, y0: 0, y1: 0.82, z0: 0.48, z1: 0.8 },
    { x: 0.02, hx: 0.21, y0: 0, y1: 0.82, z0: -0.82, z1: -0.48 },
  ],
  chalkboard: [
    { hx: 0.44, y0: 0, y1: 0.75, z0: -0.27, z1: 0.27 },
    { hx: 0.44, y0: 0.75, y1: 1.48, z0: -0.1, z1: 0.1 },
  ],
  hookah: [{ hx: 0.1, y0: 0, y1: 0.7, z0: -0.1, z1: 0.1 }],

  fisher: [
    { hx: 0.34, y0: 0, y1: 0.75, z0: -2.7, z1: 2.8 }, // Pallhölzer und Kiel
    ...[-1.7, 1.7].flatMap((z) => pair(1.2, { hx: 0.07, y0: 0, y1: 1.55, z0: z - 0.07, z1: z + 0.07 })), // Stützen
    { hx: 0.6, y0: 0.75, y1: 1.25, z0: -3.2, z1: 3.1 },
    { hx: 1.0, y0: 1.25, y1: 1.6, z0: -3.6, z1: 3.3 },
    { hx: 1.4, y0: 1.6, y1: 2.35, z0: -3.72, z1: 2.6 }, // Rumpf
    { hx: 0.95, y0: 1.6, y1: 2.65, z0: 2.6, z1: 3.5 }, // Bug
    { hx: 0.75, y0: 2.35, y1: 3.95, z0: 0.22, z1: 2.4 }, // Steuerhaus
  ],
  press: [
    { x: -0.1, hx: 1.4, y0: 0, y1: 0.45, z0: -0.4, z1: 1.15 }, // Pressentisch
    { x: 1.12, hx: 0.18, y0: 0.45, y1: 2.4, z0: -0.4, z1: 1.15 },
    { x: -1.32, hx: 0.18, y0: 0.45, y1: 2.4, z0: -0.4, z1: 1.15 },
    { x: -0.1, hx: 1.04, y0: 1.35, y1: 2.4, z0: -0.08, z1: 0.85 }, // Stößel
    { x: -0.1, hx: 1.4, y0: 2.4, y1: 3.75, z0: -1.25, z1: 1.2 },
  ],
  lathe: [
    { hx: 1.18, y0: 0, y1: 0.95, z0: -0.45, z1: 0.45 },
    { x: -0.76, hx: 0.42, y0: 0.95, y1: 1.4, z0: -0.45, z1: 0.42 }, // Spindelkasten
  ],
  anchor: [
    { hx: 0.66, y0: 0, y1: 1.1, z0: -0.2, z1: 0.2 },
    { hx: 0.12, y0: 1.1, y1: 2.55, z0: -0.1, z1: 0.1 },
  ],
  cranehook: [
    { hx: 0.14, y0: 0, y1: 0.45, z0: -0.1, z1: 0.1 },
    { hx: 0.27, y0: 0.45, y1: 1.4, z0: -0.16, z1: 0.16 },
  ],
  bunk: [
    { hx: 1.1, y0: 0.38, y1: 0.76, z0: -0.75, z1: 0.48 },
    { hx: 1.1, y0: 1.42, y1: 1.74, z0: -0.75, z1: 0.48 },
  ],
  mammoth: [
    { hx: 1.05, y0: 0, y1: 1.05, z0: -2.5, z1: 1.2 }, // Podest
    // vier Beine, darüber Rumpf, Schädel und Stoßzähne (alles über Kopfhöhe)
    { x: 0.35, hx: 0.12, y0: 1.05, y1: 2.55, z0: -1.72, z1: -1.45 },
    { x: -0.3, hx: 0.12, y0: 1.05, y1: 2.55, z0: -2.12, z1: -1.8 },
    { x: -0.27, hx: 0.12, y0: 1.05, y1: 2.55, z0: -0.25, z1: 0.02 },
    { x: 0.28, hx: 0.12, y0: 1.05, y1: 2.55, z0: 0.18, z1: 0.48 },
    { hx: 0.5, y0: 2.55, y1: 3.6, z0: -2.1, z1: 0.4 },
    { hx: 0.36, y0: 2.7, y1: 3.95, z0: 0.4, z1: 1.2 },
  ],
  submarine: [
    { hx: 1.1, y0: 0, y1: 0.55, z0: -1.5, z1: -1.2 }, // Gestell
    { hx: 1.1, y0: 0, y1: 0.55, z0: 1.2, z1: 1.5 },
    { hx: 1.22, y0: 0.55, y1: 1.0, z0: -1.72, z1: 1.72 }, // Tauchzellen
    { hx: 1.25, y0: 1.0, y1: 2.2, z0: -2.8, z1: 2.7 },
    { hx: 0.85, y0: 2.2, y1: 2.6, z0: -2.6, z1: 2.6 },
  ],
  oldgen: [
    { hx: 1.0, y0: 0, y1: 0.9, z0: -1.3, z1: 0.78 },
    { hx: 0.92, y0: 0.9, y1: 1.65, z0: -0.85, z1: 0.3 },
    { hx: 0.55, y0: 1.65, y1: 2.05, z0: -0.4, z1: 0.3 },
    { hx: 0.5, y0: 0.42, y1: 1.55, z0: 0.78, z1: 1.38 }, // Riemenscheibe
  ],
  microscope: [{ hx: 0.08, y0: 0, y1: 0.4, z0: -0.1, z1: 0.1 }],

  // --- Unverwechselbare Orte (prozedural, places.ts) ---
  gasroof: [
    { hx: 4, y0: 4.2, y1: 4.78, z0: -4.4, z1: 4.4 },
    { hx: 0.17, y0: 0, y1: 4.2, z0: -3.27, z1: -2.93 },
    { hx: 0.17, y0: 0, y1: 4.2, z0: 2.93, z1: 3.27 },
  ],
  pricesign: [
    { hx: 0.8, y0: 0, y1: 0.3, z0: -0.3, z1: 0.3 },
    { hx: 0.68, y0: 0.3, y1: 4.6, z0: -0.16, z1: 0.16 },
  ],
  dyeworks: [{ hx: 2.7, y0: 0, y1: 0.55, z0: -1.85, z1: 1.85 }],
  kiln: [
    { hx: 1, y0: 0, y1: 1.15, z0: -1, z1: 1 },
    { hx: 0.8, y0: 1.15, y1: 1.7, z0: -0.8, z1: 0.8 },
    { hx: 0.5, y0: 1.7, y1: 2.0, z0: -0.5, z1: 0.5 },
    { hx: 0.24, y0: 2.0, y1: 2.8, z0: -0.24, z1: 0.24 }, // Schlot
  ],
  citygate: [
    { hx: 4.6, y0: 0, y1: 7.4, z0: -0.35, z1: 0.18 },
    ...pair(3.75, { hx: 0.85, y0: 0, y1: 7.4, z0: 0.18, z1: 0.38 }), // Türme
  ],
  parasol: [
    { hx: 0.035, y0: 0, y1: 2.7, z0: -0.035, z1: 0.035 },
    { hx: 1.05, y0: 2.25, y1: 2.5, z0: -1.05, z1: 1.05 },
  ],
  metrohall: [
    // Vordach auf zwei Säulen (die Rückseite liegt an der Hauswand über dem Eingang)
    { hx: 8.2, y0: 3.4, y1: 3.75, z0: -1.6, z1: 1.6 },
    ...pair(7.4, { hx: 0.17, y0: 0, y1: 3.4, z0: 1.1, z1: 1.44 }),
    ...pair(2.6, { hx: 0.17, y0: 0, y1: 3.4, z0: 1.1, z1: 1.44 }),
    ...[4.3, 5.35, 6.4].map((x) => ({ x, hx: 0.42, y0: 0, y1: 1.9, z0: -1.6, z1: -1.02 })), // Fahrkartenautomaten
  ],
  yatai: [
    { hx: 1.3, y0: 0, y1: 1, z0: -0.45, z1: 0.4 },
    { hx: 1.55, y0: 2.3, y1: 2.62, z0: -0.75, z1: 0.95 },
  ],
  ramenbar: [
    { hx: 5.5, y0: 0, y1: 0.92, z0: -1.15, z1: -0.55 }, // Herdzeile an der Wand
    { hx: 5.5, y0: 2.25, y1: 2.95, z0: -1.15, z1: -0.35 }, // Dunstabzug
    { hx: 5.5, y0: 0, y1: 1.06, z0: 0.5, z1: 1.1 }, // Tresen
    { hx: 5.5, y0: 2.36, y1: 2.86, z0: 0.72, z1: 0.92 }, // Leuchttafeln
    ...pair(5.42, { hx: 0.08, y0: 1.06, y1: 2.36, z0: 0.74, z1: 0.9 }),
    ...[-4.2, -2.8, -1.4, 0, 1.4, 2.8, 4.2].map((x) => ({ x, hx: 0.17, y0: 0, y1: 0.72, z0: 1.33, z1: 1.67 })), // Hocker
  ],
  shop_laundry: SHOP,
  shop_flowers: SHOP,
  shop_records: SHOP,
  shop_pharmacy: SHOP,
  shop_fuel: SHOP,

  // Ironworks (placesNord.ts)
  furnace: [
    { hx: 1.5, y0: 0, y1: 0.9, z0: -1.05, z1: 1.05 }, // Sockel
    { hx: 1.15, y0: 0.9, y1: 5.2, z0: -0.5, z1: 0.5 }, // Schacht (Achteck)
    { hx: 0.85, y0: 0.9, y1: 5.2, z0: -0.85, z1: 0.85 },
    { hx: 1.45, y0: 2.05, y1: 2.35, z0: -0.7, z1: 0.7 }, // Windring
    { hx: 0.95, y0: 2.05, y1: 2.35, z0: -1.05, z1: 1.2 },
    { hx: 0.3, y0: 0.5, y1: 0.95, z0: 1.05, z1: 1.6 }, // Abstichrinne
    { hx: 0.5, y0: 5.2, y1: 8, z0: -0.5, z1: 0.5 }, // Kamin
    { x: 2.05, hx: 0.42, y0: 0, y1: 1.9, z0: -1.05, z1: -0.45 }, // Schaltschrank
  ],
  ladle: [
    { hx: 1.0, y0: 0, y1: 0.6, z0: -2.0, z1: 0.35 }, // Pfannenwagen
    { hx: 1.12, y0: 0.6, y1: 2.75, z0: -1.35, z1: -0.25 }, // Gießpfanne (Achteck)
    { hx: 0.8, y0: 0.6, y1: 2.75, z0: -1.75, z1: 0.15 },
    ...pair(1.1, { hx: 0.05, y0: 2.75, y1: 4, z0: -0.88, z1: -0.72 }), // Tragbügel
    { hx: 1.16, y0: 4, y1: 4.22, z0: -0.9, z1: -0.7 },
    { hx: 1.0, y0: 0, y1: 1.15, z0: 0.55, z1: 2.0 }, // Kokillen
  ],
  foundrycrane: [
    { hx: 13.5, y0: 6.5, y1: 7.2, z0: -0.55, z1: 0.55 }, // Kranbrücke
    ...pair(13.7, { hx: 0.15, y0: 6.2, y1: 6.5, z0: -12, z1: 12 }), // Kranbahn
    { x: -4, hx: 0.75, y0: 6.12, y1: 6.5, z0: -0.65, z1: 0.65 }, // Katze
  ],
  freighter: [
    { hx: 18.5, y0: 0, y1: 0.26, z0: 0, z1: 1.45 }, // Kaikante
    { x: 3.75, hx: 14.75, y0: 0.26, y1: 3, z0: 0, z1: 1.12 }, // Rumpf, nach oben ausfallend
    { x: 3.75, hx: 14.75, y0: 3, y1: 7, z0: 0, z1: 1.45 },
    { x: -12.5, hx: 1.5, y0: 0.26, y1: 7, z0: 0, z1: 0.85 }, // Bug
    { x: -15.5, hx: 1.5, y0: 0.26, y1: 7, z0: 0, z1: 0.45 },
    { x: 12.6, hx: 5.4, y0: 7, y1: 13.2, z0: 0, z1: 1.0 }, // Deckshaus
    ...[-9.5, 4.5, 14.5].map((x) => ({ x, hx: 0.2, y0: 0, y1: 0.55, z0: 1.65, z1: 2.05 })), // Poller
  ],
  shunter: [
    ...[-2.7, 0, 2.7].map((z) => ({ hx: 1.0, y0: 0, y1: 0.8, z0: z - 0.5, z1: z + 0.5 })), // drei Achsen
    { hx: 1.35, y0: 0.8, y1: 1.3, z0: -4.6, z1: 4.6 },
    { hx: 0.85, y0: 1.3, y1: 2.75, z0: 0.35, z1: 4.1 }, // Vorbau
    { hx: 1.35, y0: 1.3, y1: 3.75, z0: -2.0, z1: 0.35 }, // Führerhaus
    { hx: 0.85, y0: 1.3, y1: 2.3, z0: -4.1, z1: -2.0 },
  ],
  bufferstop: [{ hx: 1.1, y0: 0, y1: 1.15, z0: -0.35, z1: 0.35 }],
  workgate: [
    ...pair(5.72, { hx: 0.28, y0: 0, y1: 6.6, z0: -0.28, z1: 0.28 }),
    { hx: 5.44, y0: 5.2, y1: 6.6, z0: -0.22, z1: 0.22 },
  ],
  gatebooth: [
    { hx: 0.85, y0: 0, y1: 2.6, z0: -0.85, z1: 0.85 },
    { x: -1.25, hx: 0.14, y0: 0, y1: 1.1, z0: -0.14, z1: 0.14 }, // Schranke
  ],
  containerbar: [
    { hx: 3.03, y0: 0, y1: 2.59, z0: -1.22, z1: -0.4 }, // Rückwand mit Regal
    { hx: 3.03, y0: 0, y1: 0.16, z0: -0.4, z1: 0.85 },
    { hx: 3.03, y0: 2.45, y1: 2.59, z0: -0.4, z1: 1.22 },
    { hx: 1.575, y0: 0, y1: 1.08, z0: 0.7, z1: 1.22, x: -0.175 }, // Tresen, links daneben der Zugang
    { hx: 0.8, y0: 0, y1: 2.45, z0: -0.4, z1: 1.22, x: 2.2 }, // geschlossener Teil
    { hx: 2.2, y0: 2.45, y1: 2.53, z0: 1.22, z1: 2.3, x: -0.8 }, // hochgeklappte Wand als Vordach
    { hx: 2.35, y0: 2.59, y1: 3.31, z0: 1.1, z1: 1.2, x: -0.8 }, // Leuchtschild
    ...[-1.3, -0.3, 0.7].map((x) => ({ x, hx: 0.17, y0: 0, y1: 0.72, z0: 1.5, z1: 1.84 })), // Hocker
  ],
  leverframe: [{ hx: 1.7, y0: 0, y1: 1.0, z0: -0.35, z1: 0.35 }],
  controldesk: [
    { hx: 1.5, y0: 0, y1: 0.78, z0: -0.4, z1: 0.45 },
    { hx: 1.5, y0: 0.78, y1: 1.12, z0: -0.4, z1: 0 },
  ],

  // Frostline (placesNord.ts)
  growrack: [{ hx: 1.3, y0: 0, y1: 2.25, z0: -0.38, z1: 0.38 }],
  growbed: [{ hx: 0.6, y0: 0, y1: 0.8, z0: -2, z1: 2 }],
  icecores: [{ hx: 3, y0: 0, y1: 2.2, z0: -1, z1: 1 }],
  labbench: [
    { hx: 2, y0: 0, y1: 1, z0: -1, z1: 1 },
    { hx: 1.9, y0: 1, y1: 1.5, z0: -0.14, z1: 0.14 }, // Reagenzienbord
  ],
  derrick: [
    ...[-1.9, 1.9].flatMap((z) => pair(1.9, { hx: 0.14, y0: 0, y1: 3.2, z0: z - 0.14, z1: z + 0.14 })),
    { hx: 2.05, y0: 3.2, y1: 3.45, z0: -2.05, z1: 2.05 }, // Arbeitsbühne
    { hx: 0.7, y0: 0, y1: 2.0, z0: -0.7, z1: 0.7 }, // Bohrantrieb
    { hx: 0.12, y0: 2.0, y1: 3.2, z0: -0.12, z1: 0.12 },
    { hx: 1.6, y0: 0, y1: 1.45, z0: 1.0, z1: 1.76 }, // Spülpumpe
  ],
  igloo: [
    { hx: 1.62, y0: 0, y1: 0.8, z0: -0.72, z1: 0.72 },
    { hx: 0.72, y0: 0, y1: 0.8, z0: -1.62, z1: 1.62 },
    { hx: 1.22, y0: 0, y1: 1.25, z0: -1.22, z1: 1.22 },
    { hx: 0.62, y0: 1.25, y1: 1.68, z0: -0.62, z1: 0.62 },
    { hx: 0.6, y0: 0, y1: 1.02, z0: 1.62, z1: 2.4 }, // Eingang
  ],
  snowman: [
    { hx: 0.4, y0: 0, y1: 0.72, z0: -0.4, z1: 0.4 },
    { hx: 0.28, y0: 0.72, y1: 1.22, z0: -0.28, z1: 0.28 },
    { hx: 0.19, y0: 1.22, y1: 1.9, z0: -0.19, z1: 0.19 },
  ],
  snowfort: [
    { hx: 2, y0: 0, y1: 1.0, z0: 0.35, z1: 1.0 },
    ...pair(1.7, { hx: 0.3, y0: 0, y1: 1.0, z0: -1, z1: 0.35 }),
  ],
  signpost: [{ hx: 0.08, y0: 0, y1: 3.9, z0: -0.08, z1: 0.08 }],
  bunkerdoor: [
    { hx: 3.4, y0: 0, y1: 6.4, z0: 0, z1: 0.45 },
    ...pair(3.95, { hx: 0.55, y0: 0, y1: 6.4, z0: 0, z1: 0.9 }),
    { hx: 3.4, y0: 5.2, y1: 6.4, z0: 0.45, z1: 0.9 },
  ],
  polarbar: [
    { hx: 2.15, y0: 0, y1: 2.2, z0: -0.95, z1: -0.6 }, // Rückwandregal
    { hx: 2.15, y0: 0, y1: 1.05, z0: 0.35, z1: 0.95 }, // Tresen
    { hx: 2.15, y0: 2.3, y1: 2.8, z0: 0.55, z1: 0.75 }, // Leuchtschild
    ...pair(2.09, { hx: 0.06, y0: 1.05, y1: 2.3, z0: 0.59, z1: 0.71 }),
    ...[-1.4, -0.4, 0.6, 1.5].map((x) => ({ x, hx: 0.17, y0: 0, y1: 0.72, z0: 1.18, z1: 1.52 })), // Hocker
  ],
  radarconsole: [
    { hx: 1.5, y0: 0, y1: 0.8, z0: -0.45, z1: 0.45 },
    { hx: 1.5, y0: 0.8, y1: 1.35, z0: -0.45, z1: 0.05 },
  ],
};

/** Oberflächenmaterial der Kollisionskörper (Einschläge, Durchschlag, Schritte). */
export const COVER_MAT: Record<CoverPropKind, MaterialId> = {
  ...ZOMBIE_MAT,
  ...GARDEN_MAT,
  car_sedan: 'metal',
  van: 'metal',
  covered_car: 'metal',
  ambulance: 'metal',
  snowmobile: 'metal',
  railtank: 'metal',
  wagon: 'wood',
  coach: 'metal',
  tent: 'rubber',
  tank: 'metal',
  tankpair: 'metal',
  generator: 'metal',
  boxtruck: 'metal',
  forklift: 'metal',
  palletjack: 'metal',
  pallet_load: 'wood',
  pallets: 'wood',
  tyres: 'rubber',
  trashbags: 'rubber',
  table_round: 'wood',
  stool: 'wood',
  bench: 'wood',
  daybed: 'wood',
  cabinet: 'wood',
  pot: 'brick',
  basket: 'wood',
  winebarrel: 'wood',
  desk: 'metal',
  armchair: 'wood',
  sofa: 'wood',
  toolchest: 'metal',
  milcrate: 'wood',
  coffeetable: 'wood',
  sideboard: 'wood',
  roundtable: 'wood',
  loungechair: 'wood',
  stall: 'wood',
  arcade: 'metal',
  vending: 'metal',
  torii: 'wood',
  marketgate: 'wood',
  toro: 'concrete',
  shrine: 'wood',
  komainu: 'concrete',
  maneki: 'plaster_white',
  claw: 'metal',
  turnstile: 'metal',
  scooter: 'metal',
  tuktuk: 'metal',
  barcounter: 'wood',
  backbar: 'wood',
  fountain: 'sandstone',
  fuelpump: 'metal',
  ruins: 'sandstone',
  pharaoh: 'sandstone_dark',
  jars: 'brick',
  foodcart: 'metal',
  cafeset: 'wood',
  chalkboard: 'wood',
  hookah: 'metal',
  fisher: 'wood',
  press: 'metal',
  lathe: 'metal',
  anchor: 'metal',
  cranehook: 'metal',
  bunk: 'metal',
  mammoth: 'concrete',
  submarine: 'metal',
  oldgen: 'metal',
  microscope: 'metal',
  gasroof: 'metal',
  pricesign: 'metal',
  dyeworks: 'plaster',
  kiln: 'brick',
  citygate: 'sandstone',
  parasol: 'wood',
  metrohall: 'metal',
  yatai: 'wood',
  ramenbar: 'wood',
  shop_laundry: 'metal',
  shop_flowers: 'metal',
  shop_records: 'metal',
  shop_pharmacy: 'metal',
  shop_fuel: 'metal',
  furnace: 'metal',
  ladle: 'metal',
  foundrycrane: 'metal',
  freighter: 'metal',
  shunter: 'metal',
  bufferstop: 'metal',
  workgate: 'metal',
  gatebooth: 'metal',
  containerbar: 'metal',
  leverframe: 'metal',
  controldesk: 'metal',
  growrack: 'metal',
  growbed: 'wood',
  icecores: 'metal',
  labbench: 'metal',
  derrick: 'metal',
  igloo: 'snow',
  snowman: 'snow',
  snowfort: 'snow',
  signpost: 'wood',
  bunkerdoor: 'metal',
  polarbar: 'wood',
  radarconsole: 'metal',
};

/** Geparkte Autos (siehe MapBuilder.parkVehicles). */
export const CAR_PARTS = { car_sedan: COVER_PARTS.car_sedan, van: COVER_PARTS.van };

export const isCoverProp = (kind: string): kind is CoverPropKind => kind in COVER_PARTS;

/** prozedural gezeichnete Orte (apps/web/src/game/render/places.ts) */
export const PLACE_KINDS: readonly PlaceKind[] = ['gasroof', 'pricesign', 'dyeworks', 'kiln', 'citygate', 'parasol', 'metrohall', 'yatai', 'ramenbar', 'shop_laundry', 'shop_flowers', 'shop_records', 'shop_pharmacy', 'shop_fuel',
  'furnace', 'ladle', 'foundrycrane', 'freighter', 'shunter', 'bufferstop', 'workgate', 'gatebooth', 'containerbar', 'leverframe', 'controldesk',
  'growrack', 'growbed', 'icecores', 'labbench', 'derrick', 'igloo', 'snowman', 'snowfort', 'signpost', 'bunkerdoor', 'polarbar', 'radarconsole', ...GARDEN_KINDS, ...ZOMBIE_KINDS];
