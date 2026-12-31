import type { Vec3 } from '../math';
import type { Decor, RoomStyle } from '../world/types';
import { MapBuilder, type Area } from './builder';

/**
 * TERRARIUM – Forschungsgarten unter Glas, zwei Ebenen. Süden = Angreifer (Bahnhof), Norden = Verteidiger (Zentrale).
 *
 * Mitte: Glaskuppel mit Regenwald, Basaltfelsen mit Wasserfall und Höhlengang dahinter, darüber der Baumwipfelpfad.
 * A (Wasserwerk, außen): Promenade · Schott West aus der Kuppel · Rohrsteg vom Baumwipfelpfad.
 * B (Hydrokultur, Halle): Samenarchiv und Lichtgang · Schott Ost aus der Kuppel · Galerie vom Baumwipfelpfad.
 * Verteidiger: Leitstand mit Fenstern über A, Labor mit Zugang zum Baumwipfelpfad.
 * Eigenheiten: zwei schaltbare Schotts und die Bewässerung der Kuppel (sim/controls.ts).
 */
const UP = 4.2; // Fußboden der Obergeschosse
const ROOM = 3.2; // Raumhöhe oben

/** Glaskuppel über der Mitte: Halbmesser am Ring, Höhe des Rings, Höhe der Kuppel darüber (Zeichnung: placesGarden.ts) */
export const DOME = { r: 26, y: 8.5, h: 13.5 } as const;
/** Glastonnen über Palmenhaus und Wüstenhaus: Höhe der Traufe, Stich des Bogens */
export const VAULT = { y: 4.4, h: 3 } as const;
/** Höhe der Kuppelhaut im Abstand d von der Mitte */
export const domeHeight = (d: number, D: { r: number; y: number; h: number } = DOME) => {
  const R = (D.r * D.r + D.h * D.h) / (2 * D.h);
  return D.y + D.h - R + Math.sqrt(Math.max(0, R * R - d * d));
};

export function buildTerrarium() {
  const b = new MapBuilder({ id: 'terrarium', name: 'TERRARIUM', subtitle: 'Rainforest Under Glass', mode: 'bomb', theme: 'garden', half: 64 });
  const upper = (x0: number, z0: number, x1: number, z1: number, room: RoomStyle, mat: Area['mat'] = 'terrazzo'): Area => ({ x0, z0, x1, z1, y: UP, roof: ROOM, mat, base: 'plaster_white', roofMat: 'plaster_white', rise: 1.5, room });
  const stairwell = (x0: number, z0: number, x1: number, z1: number, room: RoomStyle): Area => ({ x0, z0, x1, z1, roof: UP + ROOM, mat: 'terrazzo', base: 'plaster_white', roofMat: 'plaster_white', rise: 1.5, room });
  const hall = (x0: number, z0: number, x1: number, z1: number, roof: number, room?: RoomStyle, cap = 1.2, mat: Area['mat'] = room ? 'terrazzo' : 'tile'): Area => ({ x0, z0, x1, z1, roof, mat, base: 'plaster_white', roofMat: 'plaster_white', cap, rise: 1.5, room });
  const areas: Area[] = [
    { x0: -16, z0: 44, x1: 16, z1: 62, mat: 'pavement' }, // Angreifer: Bahnhof der Magnetbahn
    { x0: -10, z0: 30, x1: 10, z1: 44, mat: 'pavement' }, // Vorplatz
    hall(-10, 18, 10, 30, 4.4, 'foyer', 2.6), // Foyer
    { x0: -22, z0: -12, x1: 22, z1: 12, mat: 'forest', noSidewalk: true, rise: 7 }, // Kuppel
    { x0: -16, z0: -18, x1: 16, z1: 18, mat: 'forest', noSidewalk: true, rise: 7 },
    { x0: -52, z0: 48, x1: -16, z1: 58, mat: 'pavement' }, // Westweg
    { x0: -52, z0: 2, x1: -38, z1: 48, mat: 'pavement' }, // Promenade
    { x0: -56, z0: -28, x1: -28, z1: 2, mat: 'concrete', noSidewalk: true }, // A Wasserwerk
    hall(-38, 4, -22, 12, 3.8, 'cafe', 1.2, 'larch'), // Café zwischen Promenade und Kuppel
    { x0: -38, z0: 20, x1: -10, z1: 30, mat: 'pavement', noSidewalk: true, rise: 4.5 }, // Palmenhaus: vom Foyer zur Promenade
    { x0: 20, z0: 14, x1: 42, z1: 24, mat: 'sand', noSidewalk: true, rise: 4.5 }, // Wüstenhaus: vom Foyer zum Lichtgang
    hall(-24, -34, -12, -30, 3.4, 'lab', 3), // Rohrgang: Innenhof → Pumpenraum
    hall(16, -34, 20, -30, 3.4, 'lab', 3), // Kühlgang: Innenhof → B, mit Knick
    hall(20, -34, 26, -24, 3.4, 'lab', 3),
    hall(-28, -12, -22, -4, UP + ROOM, 'lab'), // Schleuse West, darüber der Übergang
    hall(16, 48, 40, 56, 3.4, 'lab', 2), // Samenarchiv
    hall(40, 24, 52, 56, 4.6, 'lab', 1.6), // Keimhalle
    { x0: 42, z0: -4, x1: 52, z1: 24, mat: 'pavement' }, // Lichtgang
    hall(26, -34, 56, -4, UP + ROOM + 0.6), // B Hydrokultur
    hall(22, -12, 26, -4, UP + ROOM, 'lab'), // Schleuse Ost
    hall(-6, -30, 6, -18, 4.4, 'lab', 2.6), // Nordschleuse
    { x0: -12, z0: -46, x1: 12, z1: -30, mat: 'pavement' }, // Innenhof
    { x0: -18, z0: -62, x1: 18, z1: -46, mat: 'pavement' }, // Verteidiger: Zentrale
    { x0: -48, z0: -58, x1: -18, z1: -50, mat: 'pavement' }, // Nordweg
    { x0: -48, z0: -50, x1: -38, z1: -28, mat: 'pavement' },
    { x0: 18, z0: -58, x1: 50, z1: -50, mat: 'pavement' }, // Anlieferung
    { x0: 40, z0: -50, x1: 50, z1: -34, mat: 'pavement' },
    // Ausstellung über dem Foyer-Flügel, Zugang zum Baumwipfelpfad
    stairwell(10, 28, 14, 44, 'expo'),
    hall(10, 18, 20, 28, UP + ROOM, 'expo', 1.2, 'larch'), // unten der Durchgang zum Wüstenhaus
    // Leitstand der Verteidiger über A
    stairwell(-24, -38, -12, -34, 'lab'),
    hall(-36, -38, -24, -28, UP + ROOM, 'lab'), // unten der Pumpenraum
    // Labor der Verteidiger, Zugang zum Baumwipfelpfad
    stairwell(12, -46, 16, -30, 'lab'),
    upper(10, -30, 20, -18, 'lab'),
  ];
  b.layout(areas, { mats: ['plaster_white', 'concrete', 'plaster_white', 'larch'], hMin: 7, hMax: 9.5, trim: 'concrete', sidewalk: { mat: 'pavement', curb: 'concrete_dark', minWidth: 14 } }, 'pavement');

  const F = 'metal_dark' as const;
  const rail = (axis: 'x' | 'z', a0: number, a1: number, c: number) => b.parapet(axis, a0, a1, c, UP, 'glass', 'larch', 1, 0.08);
  const post = (x: number, z: number, h = UP - 0.35) => b.block(x - 0.18, z - 0.18, x + 0.18, z + 0.18, h, 'larch');

  // --- Foyer: Drehsperren, Glasfront zum Vorplatz, drei Durchgänge in die Kuppel ---
  b.facadeWall('x', -10, 10, 29.85, 4.4, 0.3, 'plaster_white', [
    { from: -8.6, to: -5.4, bottom: 0.7, top: 3.2 },
    { from: -3.4, to: 3.4, top: 3.2 },
    { from: 5.4, to: 8.6, bottom: 0.7, top: 3.2 },
  ], 0, F);
  b.facadeWall('x', -10, 10, 18.15, 4.4, 0.3, 'plaster_white', [
    { from: -9, to: -5.6, top: 3.2 },
    { from: -2.8, to: 2.8, bottom: 0.7, top: 3.2 },
    { from: 5.6, to: 9, top: 3.2 },
  ], 0, F);
  b.facadeWall('z', 18, 30, 9.85, 4.4, 0.3, 'plaster_white', [{ from: 23.8, to: 27, top: 3 }], 0, F);
  b.facadeWall('z', 18, 30, -9.85, 4.4, 0.3, 'plaster_white', [{ from: 20.6, to: 23.8, bottom: 0.7, top: 3.2 }, { from: 25.2, to: 28.6, top: 3.2 }], 0, F);

  // --- Palmenhaus: vom Foyer nach Westen zur Promenade, an der Kuppel vorbei ---
  b.facadeWall('z', 20, 30, -37.85, VAULT.y, 0.3, 'plaster_white', [{ from: 20.9, to: 23.7, top: 3 }, { from: 24.8, to: 29.3, bottom: 0.7, top: 3.2 }], 0, F);
  b.decor('glassvault', -24, VAULT.y, 25, { size: { x: 28, y: VAULT.h, z: 10 } });
  // --- Wüstenhaus: vom Foyer unter der Ausstellung hindurch nach Osten zum Lichtgang ---
  b.deck(10, 18, 20, 28, UP, 'terrazzo', 0.35, 'plaster_white');
  b.facadeWall('x', 10, 20, 18.15, UP - 0.35, 0.3, 'plaster_white', [], 0, F);
  b.facadeWall('z', 18, 28, 19.85, UP - 0.35, 0.3, 'plaster_white', [{ from: 18.9, to: 22.3, top: 3 }], 0, F);
  b.facadeWall('z', 14, 24, 41.85, VAULT.y, 0.3, 'plaster_white', [{ from: 14.7, to: 17.7, top: 3 }, { from: 18.8, to: 23.3, bottom: 0.7, top: 3.2 }], 0, F);
  b.decor('glassvault', 31, VAULT.y, 19, { size: { x: 22, y: VAULT.h, z: 10 } });
  for (const [x0, x1, z] of [[-38, -10, 25], [20, 42, 19]])
    for (const [w, y0, y1] of [[5, VAULT.y, VAULT.y + 1.7], [3.4, VAULT.y + 1.7, VAULT.y + 2.6]])
      for (const s of [-1, 1]) b.box(x0, y0, z + s * w - 0.12, x1, y1, z + s * w + 0.12, 'glass', { style: 'proxy', shootThrough: true });
  for (const [x0, x1, z] of [[-38, -10, 25], [20, 42, 19]]) b.box(x0, VAULT.y + 2.8, z - 3.4, x1, VAULT.y + 3, z + 3.4, 'glass', { style: 'proxy', shootThrough: true });

  b.decor('infodesk', 0, 0, 22.6);

  // --- Kuppel: Basaltfelsen mit Höhlengang (versetzt, kein gerader Durchblick) ---
  const H = 8.2;
  const rock = (x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0) => {
    b.box(x0, y0, z0, x1, h, z1, 'basalt', { style: 'proxy' });
    b.decor('basalt', (x0 + x1) / 2, y0, (z0 + z1) / 2, { size: { x: x1 - x0, y: h - y0, z: z1 - z0 } });
  };
  rock(-8, -5, -4.6, 5, H - 1.6);
  rock(-4.6, -5, -1.6, 5, H);
  rock(1.6, 1.6, 4.8, 5, H);
  rock(4.8, 1.6, 8, 5, H - 1.2);
  rock(5.6, -5, 8, 1.6, H - 0.6);
  rock(-1.6, -5, 2.4, -1.6, H + 0.8);
  rock(-1.6, -1.6, 1.6, 5, H + 0.4, 2.8);
  rock(1.6, -1.6, 5.6, 1.6, H + 1, 2.8);
  rock(2.4, -5, 5.6, -1.6, H - 0.2, 2.8);
  // Leuchtpilze zeigen den Weg durch die Höhle (x, z, Blickrichtung vom Fels weg)
  for (const [x, z, yaw] of [[-1.55, 2.6, Math.PI / 2], [-0.6, -1.55, 0], [5.55, -0.4, -Math.PI / 2], [2.45, -3.6, Math.PI / 2], [1.55, 3.9, -Math.PI / 2]]) b.decor('glowcaps', x, 0, z, { yaw });
  // Stufen am Fuß: Deckung in Brust- und Mannshöhe
  rock(-10, -2.4, -8, 2.2, 1.25);
  rock(-9.4, 2.2, -8, 4.6, 2.2);
  rock(8, -4.4, 9.6, -1.2, 2.2);
  rock(8, -1.2, 10, 2.4, 1.25);
  rock(-5.4, -6.6, -2.6, -5, 1.25);
  b.decor('waterfall', 0, H + 0.45, 5.35, { size: { x: 4.4, y: H + 0.3, z: 0 } });
  b.decor('waterfall', 4, 2.75, -5.25, { size: { x: 1.4, y: 2.6, z: 0 }, yaw: Math.PI });
  b.decor('pond', -5.6, 0.16, 5, { to: { x: 5.6, y: 0.16, z: 9.6 } });
  // Beckenrand (Stufe)
  for (const [x0, z0, x1, z1] of [[-6, 9.6, 6, 10], [-6, 5, -5.6, 9.6], [5.6, 5, 6, 9.6]]) b.box(x0, 0, z0, x1, 0.28, z1, 'basalt');
  // Pflanzinseln mit Urwaldbäumen
  const island = (x0: number, z0: number, x1: number, z1: number, h = 0.5) => {
    b.box(x0, 0, z0, x1, h, z1, 'forest');
    b.decor('fernbed', (x0 + x1) / 2, h, (z0 + z1) / 2, { size: { x: x1 - x0, y: 1, z: z1 - z0 } });
  };
  const bed = (x0: number, z0: number, x1: number, z1: number, h: number) => {
    b.box(x0, 0, z0, x1, h, z1, 'concrete', { style: 'proxy' });
    b.decor('palmbed', (x0 + x1) / 2, 0, (z0 + z1) / 2, { size: { x: x1 - x0, y: h, z: z1 - z0 } });
  };
  const boulder = (x0: number, z0: number, x1: number, z1: number, h: number) => {
    b.box(x0, 0, z0, x1, h, z1, 'sandstone', { style: 'proxy' });
    b.decor('boulder', (x0 + x1) / 2, 0, (z0 + z1) / 2, { size: { x: x1 - x0, y: h, z: z1 - z0 } });
  };
  const trunk = (x0: number, z0: number, x1: number, z1: number) => {
    // Stamm rund: drei Körper folgen dem Kreis
    for (const [w, y0, y1] of [[1, 0.25, 0.95], [0.83, 0.05, 1.16], [0.5, 0, 1.3]]) b.box(x0, y0, (z0 + z1) / 2 - ((z1 - z0) / 2) * w, x1, y1, (z0 + z1) / 2 + ((z1 - z0) / 2) * w, 'wood', { style: 'proxy' });
    b.decor('trunk', (x0 + x1) / 2, 0, (z0 + z1) / 2, { size: { x: x1 - x0, y: 1.3, z: z1 - z0 } });
  };
  island(-21.8, -3.4, -17, 3.4);
  island(17, -3, 21.8, 7);
  island(-15.8, 14.4, -10.4, 17.8);
  island(-15.8, -17.8, -9, -13.4);
  island(9.2, 4.6, 11.6, 9.4);
  for (const [x, z] of [[-19.6, -0.4], [19.6, 3.6], [-14, 16.2], [-13.4, -15.8]]) b.decor('jungletree', x, 0.5, z, { yaw: x * 0.7 });
  // Palmenhaus: Beete an den Längswänden, drei hohe Pflanztröge versetzt in der Mitte
  island(-34, 20, -13, 21.1);
  island(-36, 28.9, -15, 30);
  for (const [x0, z0, x1, z1] of [[-32.6, 24.4, -28.6, 26.8], [-25.4, 22.9, -21.4, 25.1], [-18.6, 24.8, -15, 27]]) bed(x0, z0, x1, z1, 1.15);
  // Wüstenhaus: Beete am Rand, Sandsteinblöcke als Deckung
  for (const [x0, z0, x1, z1] of [[21, 14, 40, 15.1], [24.4, 22.9, 41, 24]]) {
    b.box(x0, 0, z0, x1, 0.4, z1, 'sandstone');
    b.decor('cactusbed', (x0 + x1) / 2, 0.4, (z0 + z1) / 2, { size: { x: x1 - x0, y: 1, z: z1 - z0 } });
  }
  for (const [x, y, z] of [[22.3, 0.4, 14.5], [28.4, 0.4, 14.6], [38.6, 0.4, 14.5], [27.2, 0.4, 23.4], [34.4, 0.4, 23.4], [40.2, 0.4, 23.3], [32.6, 0, 18.8], [27.4, 0, 20.4]]) b.decor('saguaro', x, y, z, { yaw: x });
  boulder(24, 16.4, 26.8, 18.8, 1.25);
  boulder(29.4, 18.2, 31.8, 21.4, 2.3);
  boulder(34.6, 15.4, 36.8, 17.6, 1.7);
  boulder(36.2, 20.2, 39, 22.4, 1.25);
  // Umgestürzter Urwaldriese und Felsstufen: Deckung auf dem Weg durch die Kuppel
  trunk(-16.6, 7.1, -10.6, 8.5);
  rock(9.6, 10.6, 12, 12, 1.9);
  rock(-3.4, 11.4, 0.4, 12.8, 1.25);
  rock(11.4, -8.4, 14, -6.8, 1.25);
  rock(-17.4, -11.6, -15.2, -10, 1.9);

  // --- Baumwipfelpfad: vom Ausstellungsflügel im Osten entlang, vor dem Wasserfall nach Westen ---
  const W = 'larch' as const;
  b.facadeWall('x', 10, 20, 18.15, ROOM, 0.3, 'plaster_white', [{ from: 11.4, to: 14.6, top: 2.5 }], UP, F);
  b.facadeWall('x', 10, 20, -18.15, ROOM, 0.3, 'plaster_white', [{ from: 11.4, to: 14.6, top: 2.5 }], UP, F);
  b.deck(10.4, 13, 16, 18, UP, W, 0.35, W);
  b.deck(10.4, -18, 16, -13, UP, W, 0.35, W);
  b.deck(12, -13, 15, 13, UP, W, 0.35, W);
  b.deck(-15, 10, 12, 13, UP, W, 0.35, W);
  b.deck(-15, -9.5, -12, 10, UP, W, 0.35, W);
  b.deck(-22, -9.5, -15, -6.5, UP, W, 0.35, W);
  b.deck(15, -9.5, 22, -6.5, UP, W, 0.35, W);
  rail('x', -12, 12, 10.04);
  rail('x', -15, 10.4, 12.96);
  rail('z', 13, 18, 10.44);
  rail('z', 13, 18, 15.96);
  rail('x', 15, 16, 13.04);
  rail('z', -13, 10, 12.04);
  rail('z', -6.5, 13, 14.96);
  rail('z', -13, -9.5, 14.96);
  rail('x', 15, 22, -6.54);
  rail('x', 15, 22, -9.46);
  rail('z', -18, -13, 10.44);
  rail('z', -18, -13, 15.96);
  rail('x', 10.4, 12, -13.04);
  rail('x', 15, 16, -13.04);
  rail('z', -9.5, 13, -14.96);
  rail('z', -6.5, 10, -12.04);
  rail('x', -14.96, -12, -9.46);
  rail('x', -22, -15, -9.46);
  rail('x', -22, -15, -6.54);
  for (const [x, z] of [[10.7, 17.6], [15.7, 13.3], [12.3, 5], [14.7, -4], [12.3, -12.6], [15.7, -17.6], [-14.7, 12.7], [-12.3, 2], [-14.7, -9.2], [-6.6, 12.7], [6.6, 12.7], [19.4, -9.2], [-19.4, -9.2]]) post(x, z);

  // --- Schleusen mit Schotts, darüber die Übergänge ---
  for (const s of [-1, 1] as const) {
    const id = s < 0 ? 'west' : 'ost';
    const x = s < 0 ? -25 : 24;
    const [x0, x1] = s < 0 ? [-28, -22] : [22, 26];
    b.deck(x0, -12, x1, -4, UP, W, 0.35, 'plaster_white');
    // Rahmen des Schotts
    b.facadeWall('z', -12, -4, x, UP - 0.35, 0.7, 'plaster_white', [{ from: -10.4, to: -5.6, top: 3.1 }], 0, 'hazard');
    (b.def.gates ??= []).push({
      id,
      name: s < 0 ? 'Schott West' : 'Schott Ost',
      axis: 'z',
      a0: -10.4,
      a1: -5.6,
      c: x,
      t: 0.3,
      y0: 0,
      y1: 3.1,
      switches: [
        { pos: { x: x - 0.4, y: 1.25, z: -4.85 }, yaw: -Math.PI / 2 },
        { pos: { x: x + 0.4, y: 1.25, z: -4.85 }, yaw: Math.PI / 2 },
      ],
    });
    // Wand der Kuppel über dem Durchgang unten, Tür oben
    b.facadeWall('z', -12, -4, s < 0 ? -22.15 : 22.15, ROOM, 0.3, 'plaster_white', [{ from: -9.3, to: -6.7, top: 2.5 }], UP, F);
    b.facadeWall('z', -12, -4, s < 0 ? -27.85 : 25.85, ROOM, 0.3, 'plaster_white', [{ from: -9.3, to: -6.7, top: 2.5 }], UP, F);
  }

  // --- Café ---
  b.facadeWall('z', 4, 12, -37.85, 3.8, 0.3, 'larch', [{ from: 4.8, to: 7.2, top: 2.8 }, { from: 8.2, to: 11.2, bottom: 0.9, top: 2.8 }], 0, F);
  b.facadeWall('z', 4, 12, -22.15, 3.8, 0.3, 'plaster_white', [{ from: 8.4, to: 11.4, top: 2.8 }, { from: 4.8, to: 7.4, bottom: 0.9, top: 2.8 }], 0, F);

  // --- A Wasserwerk: Rohrsteg an der Ostseite, Treppe am Südrand, Algenreaktoren als Deckung ---
  b.deck(-31, -28, -28, -4, UP, 'metal_grate', 0.3, F);
  b.stairs(-40, -6.4, -31, -4, 0, UP, 'x', 1, 'concrete', 15);
  b.parapet('z', -28, -6.4, -30.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', -31, -28, -4.09, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  for (const z of [-26, -20, -14, -7.4]) b.block(-30.9, z - 0.15, -30.6, z + 0.15, UP - 0.3, 'metal_dark');
  b.decor('algaetower', -48, 0, -19, { yaw: 0 });
  b.decor('algaetower', -37, 0, -13, { yaw: 0.4 });
  b.decor('algaerow', -43.4, 0, -9.2, { yaw: 0 });
  b.decor('algaerow', -40.6, 0, -21.4, { yaw: Math.PI / 2 });
  b.block(-51.6, -11, -48.4, -8.6, 1.2, 'concrete');
  b.crateStack(-33.6, -24.6, 1.3, 2);
  b.decor('planterbig', -51.4, 0, -1.6);

  // --- Pumpenraum unter dem Leitstand: kurzer Weg der Verteidiger nach A ---
  b.deck(-36, -38, -24, -28, UP, 'terrazzo', 0.35, 'plaster_white');
  b.facadeWall('z', -34, -30, -12.15, 3.4, 0.3, 'plaster_white', [{ from: -33.4, to: -30.6, top: 2.8 }], 0, F);
  b.facadeWall('z', -34, -28, -24.15, UP - 0.35, 0.3, 'plaster_white', [{ from: -33.4, to: -30.6, top: 2.8 }], 0, F);
  b.facadeWall('x', -36, -24, -28.15, UP - 0.35, 0.3, 'plaster_white', [{ from: -35, to: -32, top: 2.8 }], 0, F);
  // --- Kühlgang unter der Labortreppe hindurch: kurzer Weg der Verteidiger nach B ---
  b.deck(12.3, -34, 16, -30, UP, 'terrazzo', 0.35, 'plaster_white');
  b.facadeWall('z', -34, -24, 25.85, 3.4, 0.3, 'plaster_white', [{ from: -28.4, to: -25.4, top: 2.8 }], 0, F);

  // --- Leitstand: Treppe vom Innenhof, Tür auf den Rohrsteg, Fenster nach A ---
  b.facadeWall('z', -38, -34, -12.15, UP + ROOM, 0.3, 'plaster_white', [{ from: -37.3, to: -34.7, top: 2.7 }], 0, F);
  b.stairs(-22, -38, -12.4, -34, 0, UP, 'x', -1, 'metal_dark', 15);
  b.block(-24, -38, -22, -34, UP, 'plaster_white');
  b.facadeWall('z', -38, -28, -24.15, ROOM, 0.3, 'plaster_white', [{ from: -37.2, to: -34.8, top: 2.5 }], UP, F);
  b.facadeWall('x', -36, -24, -28.15, ROOM, 0.3, 'plaster_white', [{ from: -35.4, to: -32.4, bottom: 0.95, top: 2.4 }, { from: -30.7, to: -28.3, top: 2.5 }], UP, F);

  // --- Ausstellung: Treppe vom Vorplatz ---
  b.facadeWall('z', 28, 44, 10.15, UP + ROOM, 0.3, 'plaster_white', [{ from: 41.6, to: 43.8, top: 2.6 }], 0, F);
  b.stairs(10.3, 32, 14, 41.4, 0, UP, 'z', -1, 'larch', 15);
  b.block(10.3, 28, 14, 32, UP, 'plaster_white');
  b.facadeWall('x', 10, 20, 28.15, ROOM, 0.3, 'plaster_white', [{ from: 10.8, to: 13.4, top: 2.5 }], UP, F);

  // --- Labor: Treppe vom Innenhof ---
  b.facadeWall('z', -46, -30, 12.15, UP + ROOM, 0.3, 'plaster_white', [{ from: -45.8, to: -43.6, top: 2.6 }, { from: -33.4, to: -30.6, top: 2.8 }], 0, F);
  b.stairs(12.3, -43.4, 16, -34, 0, UP, 'z', 1, 'metal_dark', 15);
  b.facadeWall('x', 10, 20, -30.15, ROOM, 0.3, 'plaster_white', [{ from: 12.8, to: 15.4, top: 2.5 }], UP, F);

  // --- Nordschleuse ---
  b.facadeWall('x', -6, 6, -18.15, 4.4, 0.3, 'plaster_white', [{ from: -4.8, to: -0.8, top: 3.2 }, { from: 1.4, to: 4.8, bottom: 0.8, top: 3.2 }], 0, F);
  b.facadeWall('x', -6, 6, -29.85, 4.4, 0.3, 'plaster_white', [{ from: 0.4, to: 4.6, top: 3.2 }], 0, F);

  // --- Samenarchiv, Keimhalle, Lichtgang ---
  b.facadeWall('z', 48, 56, 16.15, 3.4, 0.3, 'plaster_white', [{ from: 50, to: 54.4, top: 2.8 }], 0, F);
  b.facadeWall('z', 48, 56, 39.85, 3.4, 0.3, 'plaster_white', [{ from: 51.4, to: 55.2, top: 2.8 }], 0, F);
  for (const [x, z] of [[21, 48.4], [25, 48.4], [29, 48.4], [33, 48.4], [23, 55.6], [31, 55.6], [35, 55.6]]) b.decor('seedshelf', x, 0, z, { yaw: z < 50 ? 0 : Math.PI });
  b.block(27.4, 51.4, 28.6, 52.6, 3.4, 'plaster_white');
  b.facadeWall('x', 40, 52, 24.15, 4.6, 0.3, 'plaster_white', [{ from: 42.6, to: 45.2, bottom: 0.9, top: 3 }, { from: 46.8, to: 51, top: 3 }], 0, F);
  b.decor('hydrobed', 44, 0, 44, { yaw: Math.PI / 2 });
  b.decor('hydrobed', 48.4, 0, 36, { yaw: Math.PI / 2 });
  b.decor('hydrorack', 44.4, 0, 30.4, { yaw: 0 });
  b.decor('planterbig', 47, 0, 12.6);
  b.block(42, 3.6, 45.4, 4.6, 1.25, 'concrete');

  // --- B Hydrokultur: Galerie an der Westwand, Treppe an der Südwand, Reihen von Pflanzregalen ---
  b.deck(26, -34, 30, -4, UP, 'metal_grate', 0.35, F);
  b.stairs(30, -7, 39.4, -4, 0, UP, 'x', -1, 'metal_dark', 15);
  b.parapet('z', -34, -7, 29.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', 30, 34, -6.95, UP - 0.4, 'metal_dark', 'container_yellow', 1.1, 0.1);
  for (const z of [-30, -23, -16]) b.block(29.5, z - 0.15, 29.8, z + 0.15, UP - 0.35, F);
  b.facadeWall('x', 26, 56, -4.15, UP + ROOM + 0.6, 0.3, 'plaster_white', [{ from: 43.4, to: 50.6, top: 3.2 }], 0, F);
  b.facadeWall('x', 26, 56, -33.85, UP + ROOM + 0.6, 0.3, 'plaster_white', [{ from: 41, to: 48.6, top: 3.2 }], 0, F);
  for (const [x, z] of [[35.6, -12], [42.6, -12.6], [50.8, -12], [35.6, -26.4], [51.2, -26.4], [44, -27.4]]) b.decor('hydrorack', x, 0, z, { yaw: 0 });
  for (const [x, z] of [[38.4, -19.4], [48.6, -18.4]]) b.decor('hydrobed', x, 0, z, { yaw: 0 });
  b.decor('harvester', 43.4, 0, -21.4, { yaw: 0 });

  // Pflanzenleuchten unter der Hallendecke, über den Regalreihen
  for (const z of [-12.2, -19.2, -26.8]) for (const x of [36, 43.4, 50.6]) b.decor('growlight', x, 6.7, z, { size: { x: 5.2, y: 1.2, z: 1.3 } });
  b.decor('seeddoor', 27.1, 1.62, 55.94, { yaw: Math.PI });

  // --- Magnetbahn: Fahrweg quer über Promenade und Wasserwerk, auf Rahmen, die auf den Häusern stehen ---
  const TR = { x: -44.5, y: 12.4 };
  b.box(TR.x - 0.55, TR.y - 1.1, -63, TR.x + 0.55, TR.y, 63, 'concrete');
  b.decor('monorail', TR.x, TR.y, -63, { to: { x: TR.x, y: TR.y, z: 63 } });
  for (const [z, x0, x1] of [[59.2, -53.4, -36], [38, -53.4, -36.6], [19, -53.4, -36.6], [2.9, -53.4, -36.9], [-28.9, -49.4, -36.9], [-47, -49.4, -36.6]]) {
    for (const x of [x0, x1]) b.box(x - 0.4, 6.8, z - 0.4, x + 0.4, TR.y - 1.1, z + 0.4, 'concrete');
    b.box(x0 - 0.4, TR.y - 1.9, z - 0.35, x1 + 0.4, TR.y - 1.1, z + 0.35, 'concrete');
  }

  // --- Ranken: über die Felskanten und von den Dachkanten der Kuppelwände ---
  const vines = (x: number, y: number, z: number, w: number, h: number, yaw: number) => b.decor('vines', x, y, z, { size: { x: w, y: h, z: 0 }, yaw });
  const [S_, N_, E_, W_] = [0, Math.PI, Math.PI / 2, -Math.PI / 2]; // Blickrichtung +z, −z, +x, −x
  for (const [x, w, h] of [[-7.4, 1.8, 3], [-13.4, 4.2, 2.6], [8.6, 1.6, 2.2]]) vines(x, 7, 17.98, w, h, N_);
  for (const [x, w, h] of [[-12.6, 4.6, 3.2], [-7.2, 2, 2.4], [7.6, 2.4, 2.2]]) vines(x, 7, -17.98, w, h, S_);
  for (const [z, w, h] of [[2.6, 5, 3.4], [-2.8, 2.6, 2.6], [9.6, 3, 2.4]]) vines(-21.98, 7, z, w, h, E_), vines(21.98, 7, z - 0.6, w, h, W_);
  for (const s of [-1, 1]) for (const z of [12.02, -12.02]) vines(s * 19, 7, z, 4.6, 2.8 + 0.5 * s, z > 0 ? N_ : S_);
  vines(-6.6, 6.5, 5.08, 2.4, 2.4, S_);
  vines(6.6, 6.9, 5.08, 2.4, 2.8, S_);
  vines(-8.08, 6.5, -2, 4.6, 2.6, W_);
  vines(8.08, 7.5, -1.6, 4.4, 2.7, E_);
  vines(-6.2, 6.5, -5.08, 2.6, 2.2, N_);
  vines(0.6, 8.9, -5.08, 3, 3.1, N_);

  // --- Vorplatz, Bahnhof, Wege ---
  b.decor('monotrain', 0, 0, 60, { yaw: 0 });
  b.decor('planterbig', -5.4, 0, 37);
  b.decor('planterbig', 5.4, 0, 39);
  b.decor('planterbig', -45, 0, 38.6);
  b.decor('planterbig', -46.4, 0, 20);
  b.decor('planterbig', -48, 0, 28);
  const hedge = (x0: number, z0: number, x1: number, z1: number) => {
    const along = x1 - x0 > z1 - z0;
    b.box(x0, 0, z0, x1, 2.6, z1, 'rubber', { style: 'proxy' });
    b.decor('greenwall', (x0 + x1) / 2, 0, (z0 + z1) / 2, { size: { x: along ? x1 - x0 : z1 - z0, y: 2.6, z: along ? z1 - z0 : x1 - x0 }, ...(along ? {} : { yaw: Math.PI / 2 }) });
    b.box(x0 - (along ? 0 : 0.12), 0, z0 - (along ? 0.12 : 0), x1 + (along ? 0 : 0.12), 0.45, z1 + (along ? 0.12 : 0), 'concrete');
  };
  // Heckenwände gliedern die Promenade: in der Mitte bleibt eine schmale, lange Schusslinie
  for (const [x0, x1, z] of [[-52, -46.4, 31.4], [-43.4, -38, 14.6]]) hedge(x0, z, x1, z + 1.1);
  b.crateStack(-34, 55, 1.3, 2);
  // Verteidiger
  b.decor('planterbig', -6, 0, -39);
  b.decor('planterbig', 6.4, 0, -37);
  b.crateStack(-41, -44, 1.3, 2);
  b.crateStack(47, -44, 1.3, 2);
  hedge(-8.4, -34, -7.3, -30.6);
  b.decor('boxtruck', 30, 0, -56, { yaw: Math.PI / 2 });


  // --- Einrichtung (Name der Richtung = Wand, an der das Möbel steht) ---
  const N = 0, S = Math.PI, E = -Math.PI / 2, W2 = Math.PI / 2;
  const put = (y: number, list: [Decor['kind'], number, number, number][]) => {
    for (const [kind, x, z, yaw] of list) b.decor(kind, x, y, z, { yaw });
  };
  put(0, [
    // Café: Theke vor der Rückwand, Tische an den Fenstern
    ['cafeback', -31.6, 11.72, S],
    ['cafebar', -31.6, 9.7, S],
    ['cafeset', -36.4, 10, N],
    ['cafeset', -24.2, 5.6, N],
    ['slatbench', -29.6, 4.28, N],
    ['chalkboard', -38.9, 7.8, E],
    ['planttub', -22.75, 7.9, N],
    // Foyer: Wartebereiche beiderseits der Theke
    ['loungesofa', -9.1, 22.2, W2],
    ['roundtable', -7.3, 22.2, N],
    ['loungechair', -5.6, 21.4, E],
    ['loungesofa', 9.1, 21.6, E],
    ['roundtable', 7.3, 21.6, N],
    ['vending', 9.2, 28.4, E],
    ['planttub', -9.2, 29.3, N],
    ['planttub', -9.2, 18.8, N],
    // Nordschleuse
    ['slatbench', 5.7, -24, E],
    ['vending', -5.6, -21.4, W2],
  ]);
  put(UP, [
    // Leitstand über A
    ['controldesk', -33.9, -28.8, S],
    ['officechair', -33.9, -29.75, N],
    ['workdesk', -35.6, -33.6, W2],
    ['officechair', -34.7, -33.6, E],
    ['sideboard', -29.4, -37.72, N],
    ['labcabinet', -34.6, -37.74, N],
    ['planttub', -35.6, -37.6, N],
    // Labor
    ['labbench', 16.6, -24, W2],
    ['labcabinet', 19.74, -28.4, E],
    ['labcabinet', 19.74, -27.1, E],
    ['sideboard', 19.72, -24.4, E],
    ['workdesk', 19.6, -21.4, E],
    ['officechair', 18.7, -21.4, W2],
    ['sideboard', 10.28, -25.4, W2],
    ['planttub', 19.5, -18.8, N],
    // Ausstellung
    ['seedshelf', 19.6, 20.8, E],
    ['seedshelf', 19.6, 25.2, E],
    ['seedshelf', 17.5, 18.68, N],
    ['slatbench', 13.4, 25.6, N],
    ['vitrine', 15.6, 23, W2],
    ['vitrine', 12.4, 21.6, W2],
    ['planttub', 19.4, 27.3, N],
  ]);
  for (const [x, z, yaw] of [[16.15, -22.9, 2], [17.1, -25.2, -1.2]]) b.decor('microscope', x, UP + 1, z, { yaw });

  // --- Wände und Leuchten der Innenräume (ohne Kollision, höchstens 6 cm tief oder über Kopfhöhe) ---
  const onWall = (kind: Decor['kind'], x: number, y: number, z: number, yaw: number, w: number, h: number, text?: string) => b.decor(kind, x, y, z, { yaw, size: { x: w, y: h, z: 0 }, ...(text ? { text } : {}) });
  const hang = (kind: 'pendant' | 'ringlamp', x: number, y: number, z: number, r: number, drop: number) => b.decor(kind, x, y, z, { size: { x: r, y: drop, z: 0 } });
  // Foyer
  onWall('slatwall', -9.7, 0.1, 19.35, W2, 2, 4.2);
  onWall('mosswall', -9.7, 3.42, 22.2, W2, 3.4, 0.86);
  onWall('slatwall', 9.7, 0.1, 21, E, 5.1, 4.2);
  onWall('slatwall', 9.7, 0.1, 28.45, E, 2.4, 4.2);
  onWall('wallart', 9.66, 2.05, 21.6, E, 2.6, 1.62, 'lit:plan');
  onWall('wallart', 9.66, 1.95, 19.2, E, 1.2, 0.74, 'lit:climate');
  hang('ringlamp', 0, 3.3, 22.8, 2.3, 1.1);
  hang('ringlamp', 0, 3.75, 22.8, 1.2, 0.65);
  // Café
  onWall('slatwall', -30.2, 0.1, 4, N, 13.4, 3.6);
  onWall('wallart', -27.2, 2.2, 4.04, N, 0.96, 1.44, 'board');
  onWall('wallart', -32.4, 2.2, 4.04, N, 0.8, 1.06, 'herb0');
  onWall('wallart', -33.6, 2.2, 4.04, N, 0.8, 1.06, 'herb1');
  for (const x of [-33.4, -32.2, -31, -29.8]) hang('pendant', x, 2.35, 9.7, 0.17, 1.4);
  hang('pendant', -36.4, 2.2, 10, 0.24, 1.55);
  hang('pendant', -24.2, 2.2, 5.6, 0.24, 1.55);
  // Ausstellung: Pflanzenblätter an der Wand, Leuchten über den Schaukästen
  [0, 1, 2, 3].forEach((i) => onWall('wallart', 10, UP + 1.62, 19.8 + i * 1.5, W2, 1.05, 1.4, `herb${i}`));
  onWall('wallart', 16.6, UP + 1.7, 28, S, 3.2, 1.5, 'plan');
  for (const [x, z] of [[15.6, 23], [12.4, 21.6]]) hang('pendant', x, UP + 2.25, z, 0.24, 0.9);
  // Leitstand
  onWall('wallart', -36, UP + 1.95, -33.6, W2, 3.4, 1.9, 'lit:plan');
  onWall('wallart', -36, UP + 1.95, -36.2, W2, 1.3, 0.8, 'lit:climate');
  onWall('wallart', -36, UP + 1.95, -31, W2, 1.3, 0.8, 'lit:algaeScreen');
  onWall('wallshelf', -29.4, UP + 1.5, -38, N, 2, 0.4);
  // Labor
  onWall('wallart', 10, UP + 1.6, -21.6, W2, 2.6, 1.3, 'white');
  onWall('wallshelf', 10, UP + 1.5, -25.4, W2, 2, 0.4);
  onWall('wallart', 10, UP + 1.65, -28.4, W2, 0.9, 1.2, 'herb2');
  onWall('wallart', 20, UP + 1.95, -21.4, E, 1.5, 0.93, 'lit:trend');
  onWall('wallshelf', 20, UP + 1.55, -24.4, E, 2.2, 0.4);
  // Nordschleuse und Durchgänge
  onWall('mosswall', 6, 1.1, -24, E, 4, 2.1);
  onWall('wallart', -6, 1.9, -25.4, W2, 2.2, 1.4, 'plan');

  b.spawnGrid(1, 0, 56, 0, 5, 2, 1.8); // 4 m hinter der Mitte des Bahnhofs: gleicht die kurzen Wege durch die Kuppel aus
  b.spawnGrid(2, 0, -52, Math.PI, 5, 2, 1.8);
  b.site('A', -51, -24, -34, -6.6, 0, 3);
  b.site('B', 32, -29, 54, -9, 0, 3);
  b.buyzone(1, -16, 44, 16, 62);
  b.buyzone(2, -18, -62, 18, -46);
  b.def.botHold = 0.45; // gemessen, siehe docs/PROGRESS.md
  b.attackVia(0, [-9.8, 0, 27], [-24, 0, 26.6], [-37.8, 0, 22.4]); // Palmenhaus
  b.attackVia(0, [13, UP, 24], [0, UP, 11.5], [-13.5, UP, 0], [-25, UP, -8], [-29.5, UP, -8]);
  b.attackVia(1, [13, UP, 24], [13.5, UP, 0], [24, UP, -8], [28, UP, -8]);

  (b.def.mists ??= []).push({
    id: 'dome',
    name: 'Irrigation',
    nozzles: [[-12.6, 0.1, 6.6], [12, 0.1, -2.2], [-11.4, 0.1, -7.4], [7.4, 0.1, 12]].map(([x, y, z]): Vec3 => ({ x, y, z })),
    switches: [
      { pos: { x: 3.9, y: 1.2, z: 17.85 }, yaw: Math.PI },
      { pos: { x: 0.2, y: 1.2, z: -17.85 }, yaw: 0 },
    ],
  });
  // Kuppelhaut: Granaten prallen am Glas ab, Kugeln gehen hindurch (dort oben kommt niemand hin)
  b.decor('glassdome', 0, DOME.y, 0, { size: { x: DOME.r, y: DOME.h, z: 0 } });
  const C = 4;
  for (let z = -DOME.r; z < DOME.r; z += C) {
    let run: { x0: number; lo: number; hi: number } | null = null;
    const flush = (x1: number) => {
      if (run) b.box(run.x0, run.lo, z, x1, run.hi, z + C, 'glass', { style: 'proxy', shootThrough: true });
      run = null;
    };
    for (let x = -DOME.r; x <= DOME.r; x += C) {
      const near = Math.hypot(Math.max(0, x, -x - C), Math.max(0, z, -z - C)),
        far = Math.min(DOME.r, Math.hypot(Math.max(Math.abs(x), Math.abs(x + C)), Math.max(Math.abs(z), Math.abs(z + C))));
      if (near >= DOME.r || x >= DOME.r) {
        flush(x);
        continue;
      }
      // Innenseite lieber etwas zu hoch als zu tief: die Mitte der Zelle zählt
      const mid = Math.min(DOME.r, (near + far) / 2);
      const lo = Math.round(domeHeight(mid) * 2) / 2 - 0.25,
        hi = Math.max(lo + 0.5, Math.round(domeHeight(near) * 2) / 2 + 0.25);
      if (run && run.lo === lo && run.hi === hi) continue;
      flush(x);
      run = { x0: x, lo, hi };
    }
    flush(DOME.r);
  }

  // Obere Orte zuerst
  b.callout('Exhibition', 10, 18, 20, 44, UP, 3);
  b.callout('Lab', 10, -46, 20, -18, UP, 3);
  b.callout('West Crossing', -28, -12, -22, -4, UP, 3);
  b.callout('East Crossing', 22, -12, 26, -4, UP, 3);
  b.callout('Canopy Walk', -22, -18, 22, 18, UP, 3);
  b.callout('Pipe Walk', -31, -28, -28, -4, UP, 3);
  b.callout('Control Room', -36, -38, -12, -28, UP, 3);
  b.callout('Gallery', 26, -34, 30, -4, UP, 3);
  b.callout('Station', -16, 44, 16, 62);
  b.callout('Central', -18, -62, 18, -46);
  b.callout('Forecourt', -10, 30, 14, 44);
  b.callout('Lobby', -10, 18, 10, 30);
  b.callout('Palm House', -38, 20, -10, 30);
  b.callout('Desert House', 10, 14, 42, 28, 0, 4);
  b.callout('Pump Room', -36, -38, -12, -28, 0, 4);
  b.callout('Cold Storage', 16, -34, 26, -24, 0, 4);
  b.callout('Cave', -1.6, -5, 5.6, 5, 0, 3);
  b.callout('Waterfall', -6, 5, 6, 10, 0, 3);
  b.callout('West Airlock', -28, -12, -22, -4, 0, 3);
  b.callout('East Airlock', 22, -12, 26, -4, 0, 3);
  b.callout('Rainforest', -22, -18, 22, 18);
  b.callout('Café', -38, 4, -22, 12);
  b.callout('West Path', -52, 48, -16, 58);
  b.callout('Promenade', -52, 2, -38, 48);
  b.callout('Waterworks', -56, -28, -28, 2);
  b.callout('Seed Vault', 16, 48, 40, 56);
  b.callout('Nursery', 40, 24, 52, 56);
  b.callout('Skylight', 42, -4, 52, 24);
  b.callout('Hydroponics', 26, -34, 56, -4);
  b.callout('North Airlock', -6, -30, 6, -18);
  b.callout('Courtyard', -12, -46, 16, -30);
  b.callout('North Path', -48, -58, -18, -28);
  b.callout('Delivery', 18, -58, 50, -34);

  b.streetFurniture(['trashcan', 'utility_box']);
  // Spinde und Regale nur in der Keimhalle
  b.furnishInteriors({ kinds: ['shelf', 'locker'], rooms: (a) => a.x0 >= 40 });
  return b.def;
}
