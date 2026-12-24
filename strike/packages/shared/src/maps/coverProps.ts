import type { CoverPropKind, MaterialId } from '../world/types';

/** Kollisionskörper eines Fahrzeugs in lokalen Achsen: Front nach −Z, Ursprung unten mittig, Maße in Metern. */
export interface VehiclePart {
  hx: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/**
 * Große Modelle als Deckung. Die Körper folgen der Silhouette der Modelle
 * (apps/web/public/assets/props/<id>.gltf.json, asset.extras.profile aus tools/assets/convert_props.mjs);
 * apps/web/test/vehicle.test.ts prüft, dass sie nirgends über das Modell hinausragen und es abdecken.
 * Freie Räume unter Eisenbahnwagen bleiben frei (Kugeln gehen darunter durch, so wie man es sieht).
 */
export const COVER_PARTS: Record<CoverPropKind, readonly VehiclePart[]> = {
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
};

/** Oberflächenmaterial der Kollisionskörper (Einschläge, Durchschlag, Schritte). */
export const COVER_MAT: Record<CoverPropKind, MaterialId> = {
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
  stall: 'wood',
  arcade: 'metal',
  vending: 'metal',
};

/** Geparkte Autos (siehe MapBuilder.parkVehicles). */
export const CAR_PARTS = { car_sedan: COVER_PARTS.car_sedan, van: COVER_PARTS.van };

export const isCoverProp = (kind: string): kind is CoverPropKind => kind in COVER_PARTS;
