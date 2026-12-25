import type { MaterialId, ZombieModelKind, ZombiePlaceKind } from '../world/types';
import type { VehiclePart } from './coverProps';

/**
 * Unverwechselbare Orte der Zombie-Karten: Kollision (lokale Achsen, Vorderseite +Z, Ursprung unten mittig, Meter).
 * Zeichnung: apps/web/src/game/render/placesZombie.ts.
 */
const pair = (x: number, p: VehiclePart): VehiclePart[] => [
  { ...p, x: -x },
  { ...p, x },
];
/** Schräger Stab in der x/y-Ebene, in n Stufen angenähert */
const strut = (xa: number, ya: number, xb: number, yb: number, w: number, z0: number, z1: number, n: number): VehiclePart[] =>
  Array.from({ length: n }, (_, i) => {
    const x0 = xa + ((xb - xa) * i) / n,
      x1 = xa + ((xb - xa) * (i + 1)) / n;
    return { x: (x0 + x1) / 2, hx: Math.abs(x1 - x0) / 2 + w / 2, y0: ya + ((yb - ya) * i) / n, y1: ya + ((yb - ya) * (i + 1)) / n, z0, z1 };
  });
/** Rundes Bauteil als Achteck aus drei Körpern */
const round = (r: number, y0: number, y1: number, x = 0, z = 0): VehiclePart[] => [
  { x, hx: r * 0.94, y0, y1, z0: z - r * 0.36, z1: z + r * 0.36 },
  { x, hx: r * 0.7, y0, y1, z0: z - r * 0.7, z1: z + r * 0.7 },
  { x, hx: r * 0.36, y0, y1, z0: z - r * 0.94, z1: z + r * 0.94 },
];

/** Riesenrad: Radius bis zu den Gondelachsen, Nabenhöhe, Zahl der Gondeln (die erste steht unten) */
export const FERRIS = { r: 7.4, hub: 10, n: 12, foot: 4.4 } as const;
/** Fachwerkfeld der Brücken: Länge und Höhe */
export const TRUSS = { w: 10, h: 6.1 } as const;

export const ZOMBIE_PARTS: Record<ZombieModelKind | ZombiePlaceKind, readonly VehiclePart[]> = {
  // --- Outbreak ---
  tram: [
    { hx: 1.0, y0: 0.08, y1: 0.55, z0: -2.45, z1: 2.45 }, // Fahrgestell
    { hx: 1.18, y0: 0.55, y1: 1.5, z0: -4.0, z1: 4.0 }, // Kasten bis zur Fensterkante; Kugeln gehen durch die Fenster
    { hx: 1.0, y0: 0.55, y1: 1.5, z0: -4.86, z1: 4.86 },
    { hx: 1.18, y0: 2.5, y1: 3.05, z0: -4.0, z1: 4.0 }, // Dach
    { hx: 1.0, y0: 2.5, y1: 3.0, z0: -4.86, z1: 4.86 },
    { hx: 0.65, y0: 3.05, y1: 3.3, z0: -3.6, z1: 3.6 },
    ...[-4.0, 4.0].flatMap((z) => pair(1.1, { hx: 0.07, y0: 1.5, y1: 2.5, z0: z - 0.07, z1: z + 0.07 })), // Türsäulen
    ...[-3.05, 3.05].flatMap((z) => pair(1.12, { hx: 0.07, y0: 1.5, y1: 2.5, z0: z - 0.07, z1: z + 0.07 })),
  ],
  metrocar: [
    { hx: 0.95, y0: 0, y1: 0.7, z0: -5.4, z1: -3.6 }, // Drehgestelle
    { hx: 0.95, y0: 0, y1: 0.7, z0: 3.6, z1: 5.4 },
    { hx: 1.05, y0: 0.3, y1: 0.7, z0: -1.7, z1: 1.7 },
    { hx: 1.28, y0: 0.7, y1: 1.85, z0: -5.7, z1: 5.7 }, // Kasten bis zur Fensterkante
    // Wandfelder zwischen Türen und Fenstern; durch Scheiben und Türfenster kann man schießen
    ...[-3.3, 3.3].flatMap((z) => pair(1.28, { hx: 0.06, y0: 1.85, y1: 3.05, z0: z - 0.84, z1: z + 0.84 })),
    ...[-1.08, 1.08].flatMap((z) => pair(1.28, { hx: 0.06, y0: 1.85, y1: 3.05, z0: z - 0.22, z1: z + 0.22 })),
    { hx: 1.25, y0: 3.05, y1: 3.6, z0: -5.4, z1: 5.4 }, // Dach
    ...[-5.45, 5.45].map((z) => ({ hx: 1.2, y0: 1.85, y1: 3.05, z0: z - 0.25, z1: z + 0.25 })),
  ],
  carousel: [
    ...round(2.95, 0, 0.5),
    ...round(0.78, 0.5, 4.7),
    // vier Pferde
    { x: -2.3, hx: 0.42, y0: 1.0, y1: 3.4, z0: -0.45, z1: 0.8, spin: true },
    { x: -1.7, hx: 0.48, y0: 1.0, y1: 3.4, z0: -1.6, z1: -0.45, spin: true },
    { x: 0.9, hx: 0.4, y0: 1.0, y1: 3.4, z0: -3.2, z1: -0.6, spin: true },
    { x: 1.4, hx: 0.42, y0: 1.0, y1: 3.4, z0: 0.95, z1: 1.7, spin: true },
    { x: 2.3, hx: 0.62, y0: 1.0, y1: 3.4, z0: -0.1, z1: 0.95, spin: true },
    { x: -1.75, hx: 0.68, y0: 1.0, y1: 3.4, z0: 1.45, z1: 2.2, spin: true },
    { x: -0.45, hx: 0.6, y0: 1.0, y1: 3.4, z0: 1.75, z1: 2.4, spin: true },
    ...round(3.35, 4.7, 6.1), // Dachkranz
    ...round(1.7, 6.1, 7.0),
  ],
  ferris: [
    // vier Beine eines A-Gestells, nach oben zur Nabe
    ...[-1, 1].flatMap((s) => [-1, 1].flatMap((q) => strut(s * FERRIS.foot, 0, s * 0.35, FERRIS.hub, 0.34, q * 1.55 - 0.32, q * 1.55 + 0.32, 9))),
    ...pair(FERRIS.foot, { hx: 0.45, y0: 0, y1: 0.35, z0: -2.1, z1: -1.2 }),
    ...pair(FERRIS.foot, { hx: 0.45, y0: 0, y1: 0.35, z0: 1.2, z1: 2.1 }),
    { hx: 0.55, y0: FERRIS.hub - 0.55, y1: FERRIS.hub + 0.55, z0: -1.35, z1: 1.35 }, // Nabe
    // Gondeln: Wanne, bei den unteren auch das Dach
    ...Array.from({ length: FERRIS.n }, (_, i) => {
      const a = (i / FERRIS.n) * Math.PI * 2,
        x = Math.sin(a) * FERRIS.r,
        y = FERRIS.hub - Math.cos(a) * FERRIS.r;
      return [
        { x, hx: 0.66, y0: y - 2.05, y1: y - 1.2, z0: -0.5, z1: 0.5, spin: true },
        { x, hx: 0.72, y0: y - 0.26, y1: y - 0.02, z0: -0.56, z1: 0.56, spin: true },
      ];
    }).flat(),
    { hx: 2.3, y0: 0, y1: 0.4, z0: -1.0, z1: 2.9 }, // Einstieg
    ...pair(2.25, { hx: 0.05, y0: 0.4, y1: 1.4, z0: 0.75, z1: 2.9 }),
    { x: 3.55, hx: 0.6, y0: 0, y1: 2.45, z0: 2.2, z1: 3.4 }, // Kassenhaus
  ],
  fairgate: [
    ...pair(5, { hx: 0.34, y0: 0, y1: 6.5, z0: -0.34, z1: 0.34 }),
    { hx: 4.66, y0: 4.5, y1: 6.3, z0: -0.2, z1: 0.2 },
  ],
  fairbooth: [
    { hx: 2.3, y0: 0, y1: 2.95, z0: -1.3, z1: -1.16 }, // Rückwand
    ...pair(2.24, { hx: 0.06, y0: 0, y1: 2.8, z0: -1.16, z1: 1.0 }),
    { hx: 2.18, y0: 0, y1: 0.95, z0: -1.16, z1: 0.9 }, // Auslage
    { hx: 2.3, y0: 0, y1: 1.05, z0: 0.9, z1: 1.3 }, // Tresen
    { hx: 2.42, y0: 2.8, y1: 3.0, z0: -1.36, z1: 1.5 }, // Dach
    { hx: 2.2, y0: 3.0, y1: 3.86, z0: 1.2, z1: 1.36 }, // Leuchtschild
  ],
  ticketbooth: [
    { hx: 0.74, y0: 0, y1: 2.45, z0: -0.74, z1: 0.74 },
    { hx: 0.86, y0: 2.45, y1: 2.95, z0: -0.86, z1: 0.86 },
  ],
  decon: [
    ...pair(1.72, { hx: 0.16, y0: 0, y1: 2.35, z0: -3, z1: 3 }),
    { hx: 1.4, y0: 2.45, y1: 2.8, z0: -3, z1: 3 },
  ],
  cinema: [
    { hx: 5.2, y0: 0, y1: 7.4, z0: 0, z1: 0.36 },
    { hx: 4.7, y0: 3.45, y1: 4.35, z0: 0.36, z1: 2.5 }, // Vordach mit Leuchtband
    { x: -4.55, hx: 0.17, y0: 4.35, y1: 10.2, z0: 0.36, z1: 1.55 }, // senkrechtes Leuchtschild
  ],
  clinic: [
    { hx: 4.6, y0: 0, y1: 5.2, z0: 0, z1: 0.3 },
    { hx: 3.2, y0: 3.15, y1: 3.4, z0: 0.3, z1: 2.1 },
  ],
  trampole: [{ hx: 0.09, y0: 0, y1: 6.4, z0: -0.09, z1: 0.09 }],
  truss: [
    { hx: TRUSS.w / 2, y0: 0, y1: 0.6, z0: -0.16, z1: 0.16 }, // Untergurt
    { hx: TRUSS.w / 2, y0: TRUSS.h - 0.42, y1: TRUSS.h, z0: -0.18, z1: 0.18 }, // Obergurt
    ...[-TRUSS.w / 2 + 0.14, 0, TRUSS.w / 2 - 0.14].map((x) => ({ x, hx: 0.14, y0: 0.6, y1: TRUSS.h - 0.42, z0: -0.13, z1: 0.13 })),
    ...strut(-TRUSS.w / 2 + 0.2, 0.6, -0.1, TRUSS.h - 0.42, 0.2, -0.09, 0.09, 8),
    ...strut(TRUSS.w / 2 - 0.2, 0.6, 0.1, TRUSS.h - 0.42, 0.2, -0.09, 0.09, 8),
  ],

  // --- Last Train ---
  steamloco: [
    { hx: 1.25, y0: 0, y1: 1.1, z0: -10.2, z1: -2.6 }, // Tender: Drehgestelle, Wasserkasten, Kohle
    { hx: 1.36, y0: 1.1, y1: 2.5, z0: -10.0, z1: -2.35 },
    { hx: 0.9, y0: 2.5, y1: 3.6, z0: -6.3, z1: -2.4 },
    { hx: 1.35, y0: 0.9, y1: 3.4, z0: -2.35, z1: 0.45 }, // Führerhaus
    { hx: 0.95, y0: 3.4, y1: 3.8, z0: -2.35, z1: 0.45 },
    { hx: 1.18, y0: 0, y1: 1.3, z0: -2.0, z1: 10.2 }, // Räder und Rahmen
    { hx: 1.36, y0: 1.3, y1: 2.1, z0: 0.45, z1: 7.7 }, // Umlauf
    { hx: 0.95, y0: 1.3, y1: 3.55, z0: 0.45, z1: 9.9 }, // Kessel
    ...pair(1.36, { hx: 0.05, y0: 1.95, y1: 3.4, z0: 7.8, z1: 9.9 }), // Windleitbleche
    { hx: 0.27, y0: 3.55, y1: 4.03, z0: 7.9, z1: 8.4 }, // Schornstein
    { hx: 1.2, y0: 0.6, y1: 1.2, z0: 10.2, z1: 10.7 }, // Pufferbohle
  ],
  watertower: [
    { hx: 1.1, y0: 0, y1: 5.3, z0: -1.6, z1: 0.7 },
    { hx: 1.2, y0: 5.3, y1: 8.7, z0: -1.5, z1: 0.6 },
  ],
  canopy: [
    ...pair(3, { hx: 0.15, y0: 0, y1: 4.4, z0: -0.15, z1: 0.15 }),
    { hx: 6, y0: 4.4, y1: 4.75, z0: -2, z1: 2 },
    { hx: 6, y0: 4.6, y1: 5.1, z0: -4, z1: -2 },
    { hx: 6, y0: 4.6, y1: 5.1, z0: 2, z1: 4 },
  ],
  stationfront: [
    { hx: 7, y0: 0, y1: 6.6, z0: 0, z1: 0.4 },
    { hx: 2.6, y0: 6.6, y1: 9.4, z0: 0, z1: 0.45 },
    { hx: 2.9, y0: 3.7, y1: 3.95, z0: 0.4, z1: 2.0 },
  ],
  signalbridge: [
    ...pair(9.3, { hx: 0.32, y0: 0, y1: 7.3, z0: -0.32, z1: 0.32 }),
    { hx: 9, y0: 6.2, y1: 7.3, z0: -0.4, z1: 0.4 },
  ],

  // --- Whiteout ---
  wreck: [
    { hx: 0.6, y0: 0, y1: 0.4, z0: -2.0, z1: 8.0 }, // Rumpf liegt auf dem Bauch
    { hx: 1.25, y0: 0.4, y1: 2.7, z0: -2.4, z1: 8.6 },
    { hx: 0.8, y0: 2.7, y1: 3.2, z0: -2.5, z1: 8.0 },
    { hx: 0.9, y0: 0.6, y1: 2.6, z0: 8.6, z1: 9.7 },
    { hx: 0.5, y0: 1.1, y1: 2.0, z0: 9.7, z1: 10.4 },
    { x: 1.85, hx: 0.6, y0: 0.5, y1: 1.7, z0: -1.0, z1: 3.6 }, // Flügelwurzeln und Motorgondeln
    { x: 3.85, hx: 0.68, y0: 0, y1: 2.0, z0: -0.6, z1: 3.9 },
    { x: -2.2, hx: 0.95, y0: 0.4, y1: 1.6, z0: -1.0, z1: 4.0 },
    { x: -3.7, hx: 0.66, y0: 0, y1: 1.95, z0: -0.5, z1: 5.0 },
    { x: -0.6, hx: 1.15, y0: 0.2, y1: 2.35, z0: -5.2, z1: -3.9 }, // abgerissenes Heck, leicht verdreht
    { x: -1.0, hx: 1.1, y0: 0.2, y1: 2.35, z0: -7.4, z1: -5.2 },
    { x: -1.5, hx: 0.9, y0: 0.3, y1: 2.35, z0: -9.6, z1: -7.4 },
    { x: -1.95, hx: 0.42, y0: 0.6, y1: 2.3, z0: -11.6, z1: -9.6 },
    { x: -1.6, hx: 0.22, y0: 2.4, y1: 5.2, z0: -11.3, z1: -9.4 }, // Seitenleitwerk
    { x: -3.4, hx: 1.0, y0: 1.1, y1: 1.75, z0: -11.0, z1: -9.2 }, // Höhenleitwerk
    { x: -5.4, hx: 1.0, y0: 1.6, y1: 2.25, z0: -10.7, z1: -9.0 },
    { x: -0.5, hx: 0.9, y0: 0.8, y1: 1.4, z0: -11.4, z1: -9.8 },
    { x: 1.3, hx: 1.0, y0: 0.35, y1: 0.95, z0: -11.4, z1: -10.2 },
  ],
  wreckwing: [
    { hx: 6.6, y0: 0.05, y1: 0.75, z0: -1.4, z1: 0.8 },
    { x: -2.7, hx: 4.0, y0: 0.15, y1: 1.0, z0: -3.1, z1: -1.4 },
    { x: -5.25, hx: 0.75, y0: 0, y1: 1.5, z0: 0.8, z1: 3.4 },
  ],
  genset: [
    { hx: 3.2, y0: 0, y1: 0.42, z0: -1.0, z1: 1.0 }, // Grundrahmen
    { x: 0.7, hx: 1.5, y0: 0.42, y1: 2.05, z0: -0.8, z1: 0.8 }, // Motor
    { x: -1.6, hx: 0.8, y0: 0.42, y1: 1.75, z0: -0.66, z1: 0.66 }, // Generator
    { x: 2.75, hx: 0.36, y0: 0.42, y1: 2.3, z0: -1.0, z1: 1.0 }, // Kühler
    { x: -2.85, hx: 0.3, y0: 0.42, y1: 2.0, z0: -0.6, z1: 0.6 }, // Schaltkasten
  ],
  iceblock: [
    { hx: 2.4, y0: 0, y1: 1.5, z0: -1.4, z1: 1.4 },
    { hx: 2.1, y0: 1.5, y1: 2.45, z0: -1.2, z1: 1.2 },
  ],
  snowcat: [
    ...pair(1.0, { hx: 0.32, y0: 0, y1: 0.95, z0: -2.1, z1: 2.0 }), // Ketten
    { hx: 0.68, y0: 0.35, y1: 1.2, z0: -2.1, z1: 2.0 },
    { hx: 1.15, y0: 0.95, y1: 1.3, z0: -2.2, z1: 1.9 },
    { hx: 1.05, y0: 1.3, y1: 2.65, z0: -0.4, z1: 1.55 }, // Kabine
    { hx: 1.05, y0: 1.3, y1: 1.7, z0: -2.15, z1: -0.4 }, // Ladefläche
    { hx: 1.45, y0: 0.1, y1: 1.0, z0: 2.35, z1: 2.65 }, // Schild
  ],
  polemarker: [
    { hx: 0.42, y0: 0, y1: 0.3, z0: -0.42, z1: 0.42 },
    { hx: 0.09, y0: 0.3, y1: 1.35, z0: -0.09, z1: 0.09 },
    { hx: 0.24, y0: 1.35, y1: 1.85, z0: -0.24, z1: 0.24 },
    { hx: 0.64, y0: 0, y1: 1.02, z0: 0.58, z1: 0.65 }, // Tafel
    // sechs Fahnenmasten im Halbkreis dahinter
    ...[-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((i) => {
      const a = Math.PI + (i / 5) * Math.PI * 0.9;
      return { x: Math.sin(a) * 2.6, hx: 0.04, y0: 0, y1: 4.1, z0: Math.cos(a) * 2.6 - 0.04, z1: Math.cos(a) * 2.6 + 0.04 };
    }),
  ],
  switchgear: [{ hx: 2.1, y0: 0, y1: 2.2, z0: -0.35, z1: 0.35 }],
};

export const ZOMBIE_MAT: Record<ZombieModelKind | ZombiePlaceKind, MaterialId> = {
  tram: 'metal',
  metrocar: 'metal',
  carousel: 'wood',
  ferris: 'metal',
  fairgate: 'wood',
  fairbooth: 'wood',
  ticketbooth: 'wood',
  decon: 'rubber',
  cinema: 'tile',
  clinic: 'plaster_white',
  trampole: 'metal',
  truss: 'metal',
  steamloco: 'metal',
  watertower: 'metal',
  canopy: 'metal',
  stationfront: 'brick',
  signalbridge: 'metal',
  wreck: 'metal',
  wreckwing: 'metal',
  genset: 'metal',
  iceblock: 'ice',
  snowcat: 'metal',
  polemarker: 'metal',
  switchgear: 'metal',
};

export const ZOMBIE_KINDS: readonly ZombiePlaceKind[] = ['ferris', 'fairgate', 'fairbooth', 'ticketbooth', 'decon', 'cinema', 'clinic', 'trampole', 'truss', 'canopy', 'stationfront', 'signalbridge', 'genset', 'iceblock', 'snowcat', 'polemarker', 'switchgear'];
