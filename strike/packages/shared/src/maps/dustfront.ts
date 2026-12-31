import type { DecorKind } from '../world/types';
import { MapBuilder, type Area } from './builder';

/**
 * DUSTFRONT – moderne Wüstenstadt auf zwei Ebenen. Norden (−z) = Verteidiger, Süden (+z) = Angreifer.
 *
 * Nach A: Long (Straße im Osten) · Catwalk (von der Mitte) · Karawanserei (Obergeschoss, endet auf dem Balkon über A).
 * Nach B: Basar (Halle) · Galerie (Obergeschoss des Basars, endet auf der Terrasse über B) · Werkhof und Connector (Mitte).
 * Mitte: Balkon der Karawanserei im Süden gegen das Torhaus im Norden, das als Brücke über dem Weg steht.
 */
const UP = 4; // Fußboden der Obergeschosse
const ROOM = 3.4; // Raumhöhe oben

export function buildDustfront() {
  const b = new MapBuilder({ id: 'dustfront', name: 'DUSTFRONT', subtitle: 'Modern Desert City', mode: 'bomb', theme: 'desert', half: 64 });
  const upper = (x0: number, z0: number, x1: number, z1: number, base: Area['base'] = 'plaster', mat: Area['mat'] = 'tile'): Area => ({ x0, z0, x1, z1, y: UP, roof: ROOM, mat, base, roofMat: 'sandstone_dark', rise: 2 });
  /** Treppenhaus von Höhe y bis ins Obergeschoss (Decke auf gleicher Höhe wie oben) */
  const stairwell = (x0: number, z0: number, x1: number, z1: number, y = 0): Area => ({ x0, z0, x1, z1, y, roof: UP + ROOM - y, mat: 'tile', base: 'plaster', roofMat: 'sandstone_dark', rise: 2 });
  const areas: Area[] = [
    { x0: -22, z0: 44, x1: 22, z1: 60, mat: 'sand' }, // T-Spawn
    { x0: -6, z0: -30, x1: 6, z1: 44, mat: 'asphalt' }, // Mid
    { x0: -10, z0: 22, x1: 10, z1: 34, mat: 'tile' }, // Top Mid Plaza
    { x0: 14, z0: 36, x1: 30, z1: 46 }, // T → A Ausgang
    { x0: 30, z0: 36, x1: 46, z1: 46 },
    { x0: 46, z0: -16, x1: 58, z1: 46, mat: 'asphalt' }, // Long A
    { x0: 34, z0: -44, x1: 58, z1: -16, y: 1.2, mat: 'tile' }, // A-Platz (Terrasse)
    { x0: 6, z0: -14, x1: 34, z1: -8, y: 1.2, mat: 'sandstone_dark' }, // Catwalk
    { x0: 34, z0: -16, x1: 38, z1: -8, y: 1.2, mat: 'sandstone_dark' }, // Catwalk → A
    { x0: -18, z0: -60, x1: 18, z1: -46, mat: 'tile' }, // CT-Spawn
    { x0: 18, z0: -56, x1: 36, z1: -44 }, // CT → A
    { x0: -34, z0: -56, x1: -18, z1: -44 }, // CT → B
    { x0: -6, z0: -46, x1: 6, z1: -30 }, // CT-Mid
    { x0: -32, z0: 36, x1: -14, z1: 46 }, // T → B Ausgang
    { x0: -44, z0: -12, x1: -32, z1: 8, mat: 'sand' }, // B Lower
    { x0: -58, z0: -44, x1: -30, z1: -12, mat: 'tile' }, // B-Platz
    { x0: -30, z0: -22, x1: -6, z1: -16, roof: 3.4, roofMat: 'sandstone_dark', mat: 'tile' }, // Connector
    // Basar: zweigeschossige Halle mit offenem Lichthof
    { x0: -44, z0: 24, x1: -32, z1: 46, roof: UP + ROOM, roofMat: 'sandstone_dark', mat: 'tile', base: 'sandstone', rise: 2 },
    { x0: -44, z0: 18, x1: -32, z1: 24, mat: 'tile', noSidewalk: true },
    { x0: -44, z0: 8, x1: -32, z1: 18, roof: UP + ROOM, roofMat: 'sandstone_dark', mat: 'tile', base: 'sandstone', rise: 2 },
    // Werkhof zwischen Mitte und B Lower: Werkstatt, Hof, Lager
    { x0: -16, z0: -2, x1: -6, z1: 6, roof: 3.6, roofMat: 'sandstone_dark', mat: 'tile' },
    { x0: -26, z0: -6, x1: -16, z1: 8, mat: 'sand', noSidewalk: true },
    { x0: -32, z0: -2, x1: -26, z1: 4, roof: 3.6, roofMat: 'sandstone_dark', mat: 'tile' },
    // Karawanserei (Obergeschoss Ost)
    stairwell(24, 26, 28, 36), // Treppe vom T-Ausgang
    upper(18, 12, 34, 26, 'plaster'), // Saal
    upper(6, 14, 18, 20, 'plaster_white'), // Zimmer mit Balkon zur Mitte
    upper(28, -2, 34, 12, 'plaster'), // Flur nach Norden
    upper(34, -6, 46, 2, 'sandstone'), // Zimmer über Long
    upper(38, -16, 46, -6, 'plaster_white'), // Balkonzimmer über A
    stairwell(20, -8, 24, 2, 1.2), // Treppe Catwalk → Saal
    upper(20, 2, 24, 12, 'plaster'),
    { x0: 40, z0: 18, x1: 46, z1: 26, roof: 3.4, roofMat: 'sandstone_dark', mat: 'tile' }, // Garage an Long
    stairwell(34, 20, 40, 24), // Treppe Garage → Saal
    // Torhaus (Obergeschoss Mitte)
    stairwell(-12, -46, -8, -30), // Treppe vom CT-Spawn
    upper(-12, -30, -6, -24, 'sandstone'),
    upper(6, -30, 12, -24, 'sandstone'),
    stairwell(8, -24, 12, -14, 1.2), // Treppe Catwalk → Torhaus
    // Galerie (Obergeschoss West)
    upper(-52, 8, -44, 14, 'plaster'),
    upper(-52, -4, -46, 8, 'plaster'),
    upper(-58, -12, -46, -4, 'plaster_white'),
  ];
  b.layout(areas, { mats: ['sandstone', 'plaster', 'sandstone', 'plaster_white'], hMin: 8, hMax: 12, trim: 'sandstone_dark', sidewalk: { mat: 'pavement', curb: 'sandstone_dark' } }, 'sand');

  // --- Engstellen / Türen ---
  b.wallX(46, 58, 12, 5.5, 0.8, 'sandstone_dark', [{ from: 50, to: 54.4, top: 3.2 }]); // Long Doors
  // Schwere Vorhänge (sim/controls.ts): nehmen nur die Sicht, Spieler und Kugeln gehen hindurch
  b.def.gates = [
    {
      id: 'long',
      name: 'East Gate Curtain',
      kind: 'veil',
      axis: 'x',
      a0: 50,
      a1: 54.4,
      c: 12,
      t: 0.1,
      y0: 0,
      y1: 3.2,
      switches: [
        { pos: { x: 49, y: 1.25, z: 12.45 }, yaw: 0 },
        { pos: { x: 49, y: 1.25, z: 11.55 }, yaw: Math.PI },
      ],
    },
    {
      id: 'connector',
      name: 'Corridor Curtain',
      kind: 'veil',
      axis: 'z',
      a0: -22,
      a1: -16,
      c: -29.7,
      t: 0.1,
      y0: 0,
      y1: 3.2,
      switches: [
        { pos: { x: -26.25, y: 1.25, z: -16.05 }, yaw: Math.PI },
        { pos: { x: -30.05, y: 1.25, z: -15.3 }, yaw: -Math.PI / 2 },
      ],
    },
  ];
  // Rampe Long → A, Treppe CT → A, Treppe Mid → Catwalk
  b.ramp(46, -16, 58, -8, 0, 1.2, 'z', -1, 'sandstone_dark');
  b.stairs(30, -50, 36, -44, 0, 1.2, 'z', 1, 'sandstone_dark', 4);
  b.stairs(0, -14, 6, -8, 0, 1.2, 'x', 1, 'sandstone_dark', 4);

  // --- Torhaus: Brücke über den Mid Doors, Fenster nach Süden (Mid) und Norden (CT) ---
  b.wallX(-6, 6, -26, UP - 0.35, 0.8, 'sandstone_dark', [{ from: -2.2, to: 2.2, top: 3.2 }]); // Mid Doors
  b.deck(-6, -30, 6, -24, UP, 'tile', 0.35, 'sandstone_dark');
  b.facadeWall('x', -6, 6, -24.15, ROOM, 0.3, 'sandstone', [
    { from: -4.4, to: -2.6, bottom: 1.05, top: 2.3 },
    { from: -0.9, to: 0.9, bottom: 1.05, top: 2.3 },
    { from: 2.6, to: 4.4, bottom: 1.05, top: 2.3 },
  ], UP);
  b.facadeWall('x', -6, 6, -29.85, ROOM, 0.3, 'sandstone', [
    { from: -3.6, to: -1.8, bottom: 1.05, top: 2.3 },
    { from: 1.8, to: 3.6, bottom: 1.05, top: 2.3 },
  ], UP);
  b.block(-6, -30, 6, -24, 0.6, 'sandstone_dark', UP + ROOM);
  b.block(-6, -30, 6, -24, 1.2, 'sandstone', UP + ROOM + 0.6);
  b.box(-6.12, UP + ROOM + 1.8, -30.12, 6.12, UP + ROOM + 2.15, -23.88, 'sandstone_dark', { style: 'trim', noCollide: true });
  b.facadeWall('z', -30, -24, -6, ROOM, 0.3, 'plaster', [{ from: -28.2, to: -26.2, top: 2.4 }], UP);
  b.facadeWall('z', -30, -24, 6, ROOM, 0.3, 'plaster', [{ from: -27.8, to: -25.8, top: 2.4 }], UP);
  // Treppen zum Torhaus: vom CT-Spawn und vom Catwalk
  b.stairs(-12, -42, -8, -32, 0, UP, 'z', 1, 'sandstone_dark', 14);
  b.block(-12, -32, -8, -30, UP, 'sandstone_dark');
  b.facadeWall('x', -12, -8, -45.8, UP + ROOM, 0.4, 'sandstone', [{ from: -11.2, to: -8.8, top: 2.7 }]);
  b.stairs(8, -24, 12, -14.4, 1.2, UP, 'z', -1, 'sandstone_dark', 10);
  b.facadeWall('x', 8, 12, -14.2, UP + ROOM - 1.2, 0.4, 'plaster', [{ from: 8.8, to: 11.2, top: 2.7 }], 1.2);

  // --- Karawanserei: Treppen, Saal, Balkone ---
  b.facadeWall('x', 24, 28, 35.8, UP + ROOM, 0.4, 'plaster', [{ from: 24.7, to: 27.3, top: 2.8 }]); // Eingang am T-Ausgang
  b.stairs(24, 26, 28, 35.4, 0, UP, 'z', -1, 'sandstone_dark', 14);
  b.stairs(20, -7.6, 24, 2, 1.2, UP, 'z', 1, 'sandstone_dark', 10);
  b.facadeWall('x', 20, 24, -7.8, UP + ROOM - 1.2, 0.4, 'plaster', [{ from: 20.8, to: 23.2, top: 2.7 }], 1.2);
  // Zimmer zur Mitte: Tür zum Saal, Balkon über der Straße
  b.facadeWall('z', 14, 20, 17.85, ROOM, 0.3, 'plaster_white', [{ from: 16, to: 18.2, top: 2.5 }], UP);
  b.facadeWall('z', 14, 20, 6.15, ROOM, 0.3, 'plaster_white', [
    { from: 14.6, to: 15.6, bottom: 1.05, top: 2.4 },
    { from: 16, to: 18, top: 2.5 },
    { from: 18.4, to: 19.4, bottom: 1.05, top: 2.4 },
  ], UP);
  b.deck(3.2, 14.2, 6, 19.8, UP, 'tile', 0.35, 'sandstone_dark');
  b.parapet('z', 14.2, 19.8, 3.29, UP, 'plaster_white');
  b.parapet('x', 3.38, 6, 14.29, UP, 'plaster_white');
  b.parapet('x', 3.38, 6, 19.71, UP, 'plaster_white');
  // Saal: Pfeiler, Flurtüren
  for (const [x, z] of [[22, 16.5], [22, 21.5], [30, 16.5], [30, 21.5]]) {
    b.block(x - 0.35, z - 0.35, x + 0.35, z + 0.35, ROOM, 'sandstone_dark', UP);
  }
  b.facadeWall('x', 28, 34, 12.15, ROOM, 0.3, 'plaster', [{ from: 29.8, to: 32, top: 2.5 }], UP);
  b.facadeWall('x', 20, 24, 12.15, ROOM, 0.3, 'plaster', [{ from: 21, to: 23, top: 2.5 }], UP);
  // Zimmer über Long: Fenster zur Straße
  b.facadeWall('z', -6, 2, 34.15, ROOM, 0.3, 'plaster', [{ from: -1.6, to: 0.6, top: 2.5 }], UP);
  b.facadeWall('z', -6, 2, 45.85, ROOM, 0.3, 'sandstone', [
    { from: -4.6, to: -3, bottom: 1.05, top: 2.4 },
    { from: -0.8, to: 0.8, bottom: 1.05, top: 2.4 },
  ], UP);
  // Balkonzimmer über A: breite Öffnung, Balkon mit Lücke zum Hinunterspringen, Fenster zum Catwalk
  b.facadeWall('x', 38, 46, -6.15, ROOM, 0.3, 'plaster_white', [{ from: 41, to: 43.2, top: 2.5 }], UP);
  b.facadeWall('x', 38, 46, -15.85, ROOM, 0.3, 'plaster_white', [
    { from: 38.7, to: 40, bottom: 1.05, top: 2.4 },
    { from: 40.8, to: 43.2, top: 2.6 },
    { from: 44, to: 45.3, bottom: 1.05, top: 2.4 },
  ], UP);
  b.facadeWall('z', -16, -6, 38.15, ROOM, 0.3, 'plaster_white', [{ from: -12, to: -10.4, bottom: 1.05, top: 2.4 }], UP);
  b.deck(39.6, -18.6, 45.4, -16, UP, 'tile', 0.35, 'sandstone_dark');
  b.parapet('x', 39.6, 43.6, -18.51, UP, 'plaster_white');
  b.parapet('z', -18.42, -16, 39.69, UP, 'plaster_white');
  b.parapet('z', -18.42, -16, 45.31, UP, 'plaster_white');
  // Garage an Long und Treppe in den Saal
  b.facadeWall('z', 18, 26, 45.8, 3.4, 0.4, 'sandstone', [{ from: 19.4, to: 24.6, top: 2.8 }], 0, 'metal_dark');
  b.stairs(34, 20, 39.6, 24, 0, UP, 'x', -1, 'sandstone_dark', 14);

  // --- Basar: Galerie auf der Westseite, Treppe innen rechts vom Eingang ---
  b.stairs(-34.6, 30, -32, 41, 0, UP, 'z', -1, 'wood', 14);
  b.deck(-44, 26, -32, 30, UP, 'wood', 0.3);
  b.deck(-44, 8, -40.8, 26, UP, 'wood', 0.3);
  b.parapet('x', -44, -34.7, 29.91, UP, 'wood', 'metal_dark', 1, 0.1);
  b.parapet('x', -40.75, -32, 26.09, UP, 'wood', 'metal_dark', 1, 0.1);
  b.parapet('z', 8, 26.04, -40.89, UP, 'wood', 'metal_dark', 1, 0.1);
  b.parapet('z', 30, 34.4, -34.66, UP - 0.4, 'wood', 'metal_dark', 1.1, 0.1);
  for (const z of [10, 14, 18, 22, 26.3]) b.block(-41.1, z - 0.15, -40.8, z + 0.15, UP - 0.3, 'wood');
  for (const x of [-37.4]) b.block(x - 0.15, 26.05, x + 0.15, 26.35, UP - 0.3, 'wood');
  // Galerie → Obergeschoss → Terrasse über B
  b.facadeWall('z', 8, 14, -44.15, ROOM, 0.3, 'plaster', [{ from: 9.6, to: 11.8, top: 2.5 }], UP);
  b.facadeWall('x', -52, -46, -4.15, ROOM, 0.3, 'plaster', [{ from: -50.4, to: -48.2, top: 2.5 }], UP);
  b.facadeWall('x', -58, -46, -11.85, ROOM, 0.3, 'plaster_white', [
    { from: -57, to: -54.8, top: 2.6 },
    { from: -53, to: -51.4, bottom: 1.05, top: 2.4 },
    { from: -49.6, to: -48, bottom: 1.05, top: 2.4 },
  ], UP);
  b.deck(-58, -15, -47.4, -12, UP, 'tile', 0.35, 'sandstone_dark');
  b.stairs(-58, -25, -55.2, -15, 0, UP, 'z', 1, 'sandstone_dark', 14);
  b.parapet('x', -55.2, -47.4, -14.91, UP, 'plaster_white');
  b.parapet('z', -14.82, -12, -47.49, UP, 'plaster_white');
  for (const x of [-54.6, -48]) b.block(x - 0.25, -14.9, x + 0.25, -14.4, UP - 0.35, 'sandstone_dark');

  // --- Werkhof: Türen versetzt, damit keine Sichtlinie von der Mitte bis B Lower reicht ---
  b.facadeWall('z', -2, 6, -6.2, 3.6, 0.4, 'plaster', [{ from: -1.2, to: 1, top: 2.6 }, { from: 2.8, to: 4.6, bottom: 1.05, top: 2.4 }]);
  b.facadeWall('z', -2, 6, -15.8, 3.6, 0.4, 'plaster', [{ from: 3.2, to: 5.4, top: 2.6 }]);
  b.facadeWall('z', -2, 4, -26.2, 3.6, 0.4, 'sandstone', [{ from: -1.4, to: 0.8, top: 2.6 }]);
  b.facadeWall('z', -2, 4, -31.8, 3.6, 0.4, 'sandstone', [{ from: 1.2, to: 3.4, top: 2.6 }]);

  // --- A-Platz Deckung ---
  b.crateStack(42, -30, 1.4, 2);
  b.crate(43.6, -28.2, 1.2, 1.2);
  b.crateStack(52, -36, 1.4, 2);
  b.block(38, -22, 41, -19, 1.1, 'sandstone_dark', 1.2); // niedrige Mauer
  b.block(48, -26, 50, -24, 0.9, 'sandstone', 1.2, { style: 'proxy' }); // Sockel der Pharaonenstatue
  b.crate(55, -22, 1.2, 1.2);
  // Podest in der Nordostecke: überblickt Platz und Long-Rampe, aber ohne Rückendeckung vom Balkon
  b.block(53, -44, 58, -38.6, 1.2, 'sandstone_dark', 1.2);
  b.stairs(50.6, -44, 53, -41.4, 1.2, 2.4, 'x', 1, 'sandstone_dark', 4);
  b.parapet('x', 53, 56.2, -38.69, 2.4, 'sandstone', 'sandstone_dark', 0.95);
  b.parapet('z', -41.4, -38.6, 53.09, 2.4, 'sandstone', 'sandstone_dark', 0.95);
  // Long-Deckung
  b.crateStack(56.5, 26, 1.3, 2);
  b.crate(48, 4, 1.2);
  b.barrels(56.8, -4);
  b.barrels(41.2, 25);
  // Sichtschutz in CT-Mid: keine durchgehende Linie von Top Mid durch die Mid Doors bis in den CT-Spawn
  b.block(-2.6, -40.4, 2.6, -39.8, 2.4, 'sandstone');
  b.box(-2.75, 2.4, -40.55, 2.75, 2.55, -39.65, 'sandstone_dark', { style: 'trim' });
  // Mid
  b.crateStack(0, 8, 1.4, 2); // „Xbox“
  b.crate(4.6, -20, 1.2);
  b.barrels(-4.8, 18);
  // B-Platz
  b.crateStack(-46, -30, 1.4, 2);
  b.crateStack(-40, -36, 1.3, 1);
  b.block(-50, -22, -46, -19.6, 1.2, 'sandstone_dark');
  b.crate(-36, -16, 1.2);
  // Säulengang an der Nordwestecke von B
  b.deck(-58, -44, -50, -39, 3.6, 'sandstone_dark', 0.4);
  for (const [x, z] of [[-50.3, -39.3], [-54, -39.3], [-50.3, -43.6]]) b.block(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 3.2, 'sandstone');
  // B Lower, Basar (Marktstände), Werkhof
  b.crateStack(-35, -2, 1.2, 2);
  b.barrels(-42.6, 4);
  b.crateStack(-37, 21.4, 1.3, 1);
  b.crateStack(-34.2, 13, 1.2, 2);
  b.crate(-37.8, 36, 1.2);
  b.barrels(-42.8, 33);
  b.crateStack(-21, 1, 1.3, 2);
  b.barrels(-24.8, 6.4);
  b.crate(-17.2, -4.8, 1.2);
  b.crate(-9.6, 4.6, 1.1);
  // Obergeschosse
  b.crate(26, 19, 1.2, UP);
  b.crate(32.9, 13.4, 1.1, UP);
  b.barrels(19, 25, UP);
  b.crate(35.2, -5, 1.1, UP);
  b.crate(39.2, -8, 1.1, UP);
  b.crate(-46.9, 6.9, 1.1, UP);
  b.crate(-47, -10.6, 1.1, UP);
  b.crate(-11.2, -24.9, 1, UP);
  // Einrichtung: Möbel mit dem Rücken zur Wand (Vorderseite lokal +z), Marktstände mit der Auslage zum Weg (lokal −z)
  const N = 0,
    S = Math.PI,
    W = Math.PI / 2,
    E = -Math.PI / 2;
  const put = (y: number, items: [DecorKind, number, number, number][]) => {
    for (const [kind, x, z, yaw] of items) b.decor(kind, x, y, z, { yaw });
  };
  const rug = (x: number, y: number, z: number, w: number, l: number, color: number, yaw = 0) => b.decor('rug', x, y, z, { yaw, size: { x: w, y: 0.012, z: l }, color });
  /** Wandteppich: hängt mit der Oberkante auf Höhe y + h, yaw zeigt in den Raum */
  const wallRug = (x: number, y: number, z: number, w: number, h: number, color: number, yaw: number) => b.decor('rug', x, y, z, { yaw, size: { x: w, y: h, z: 0.03 }, color });
  const RED = 0x8c2f22,
    BLUE = 0x2f5568,
    OCHRE = 0xa8742c;
  for (const [x, z, yaw, color] of [
    [-43.1, 12, E, 0xa8422e],
    [-43.1, 16, E, 0x2e6a8a],
    [-43.1, 20, E, 0xc08a2a],
    [-43.1, 38.5, E, 0x3c7a52],
    [-32.9, 18, W, 0xc08a2a],
    [-32.9, 27.8, W, 0xa8422e],
    [-9.1, 28.5, E, 0x2e6a8a],
    [-27, 45.1, N, 0x3c7a52],
  ])
    b.decor('stall', x, x < -30 ? 0 : 0.12, z, { yaw, color }); // außerhalb des Basars auf dem Gehweg
  put(0.12, [['basket', -9.7, 30.6, N]]);

  // --- Unverwechselbare Orte ---------------------------------------------------------------------------------------
  // Brunnenplatz mit Café (Top Mid)
  b.decor('mosaic', 0, 0, 30, { size: { x: 6.8, y: 0, z: 3.1 } });
  b.decor('fountain', 0, 0, 30);
  b.decor('cafefront', 10, 3.5, 27, { yaw: E, size: { x: 5.6, y: 1, z: 0.3 } });
  for (const z of [25.2, 28.6]) {
    b.decor('cafeset', 8.42, 0.12, z, { yaw: N });
    b.decor('parasol', 8.86, 0.12, z, { color: z < 27 ? 0xb5432c : 0x2f6a72 });
  }
  b.decor('chalkboard', 8.6, 0.12, 22.9, { yaw: E });
  // Tankstelle an der Long A: Dach über zwei Zapfsäulen, Laden, Preistafel
  b.decor('gasroof', 52, 0, 33, { yaw: N });
  b.decor('fuelpump', 52, 0, 31.7, { yaw: W });
  b.decor('fuelpump', 52, 0, 34.3, { yaw: W });
  b.decor('shop_fuel', 46.3, 0.12, 31, { yaw: W });
  b.decor('pricesign', 57, 0.12, 29, { yaw: N });
  // Tempelruine und Pharaonenstatue (A-Platz)
  b.decor('ruins', 37.7, 1.2, -36.9, { yaw: W });
  b.decor('pharaoh', 49, 2.1, -25, { yaw: N });
  // Färberhof: Becken, Tücher auf Leinen (Unterkante über Kopfhöhe)
  b.decor('dyeworks', -20.9, 0, -3.95, { yaw: N });
  b.decor('clothline', -26, 5, -5, { to: { x: -16, y: 5, z: -4.6 } });
  b.decor('clothline', -26, 5, -2.8, { to: { x: -16, y: 5, z: -3.1 } });
  b.decor('clothline', -26, 5, 6.6, { to: { x: -16, y: 5, z: 6.2 } });
  // Töpferei (B-Platz): Brennofen und Vorratskrüge
  b.decor('kiln', -45, 0, -41, { yaw: S });
  b.decor('jars', -47.7, 0.12, -42.9, { yaw: N });
  b.decor('jars', -31.2, 0.12, -41, { yaw: E });
  // Stadttor hinter dem CT-Spawn
  b.decor('citygate', 0, 0.12, -59.65, { yaw: N });
  // Laternen im Basar, Garwagen und Rikscha am T-Spawn, Wasserpfeifen im Saal
  for (const [x, y, z, l] of [
    [-37.6, 3.1, 33, 3.8],
    [-36.2, 3.4, 36.4, 3.5],
    [-38.2, 3.2, 39.6, 3.7],
    [-36.6, 3.3, 43, 3.6],
    [-37.4, 3.3, 10.6, 3.6],
    [-36, 3.1, 14, 3.8],
    [-37.8, 3.4, 16.8, 3.5],
  ])
    b.decor('mlantern', x, y, z, { size: { x: 0, y: l, z: 0 } });
  b.decor('foodcart', 9, 0.12, 59.2, { yaw: S });
  b.decor('tuktuk', -17, 0.12, 58.6, { yaw: W });
  b.decor('hookah', 19.9, UP, 19.8, { yaw: N });
  put(0, [
    ['basket', -42.2, 14, W],
    ['pot', -43.6, 14, N],
    ['basket', -43.5, 18, S],
    ['winebarrel', -43.5, 22.2, N],
    ['pot', -32.6, 20.1, N],
    ['pot', -32.7, 16, N],
    ['winebarrel', -39.6, 45.4, N],
    ['winebarrel', -38.8, 45.3, N],
    ['bench', -32.6, 42.8, E],
    // Garage, Werkstatt und Lager
    ['desk', 43, 18.55, N],
    ['milcrate', 44.4, 25.4, S],
    ['desk', -11, -1.45, N],
    ['milcrate', -13.8, 5.4, S],
    ['winebarrel', -31.2, -1.55, N],
    ['winebarrel', -30.4, -1.5, N],
    ['milcrate', -28.4, 3.4, S],
  ]);
  b.decor('toolchest', 42.4, 0.785, 18.4, { yaw: N });
  b.decor('toolchest', -11.5, 0.785, -1.6, { yaw: N });
  put(UP, [
    // Saal
    ['sofa', 18.5, 21, W],
    ['coffeetable', 19.9, 21, N],
    ['armchair', 20.1, 23.2, S],
    ['cabinet', 26, 12.35, N],
    ['pot', 24.9, 12.4, N],
    ['daybed', 33.5, 17.4, E],
    ['table_round', 31.8, 24.8, N],
    ['stool', 31, 24.4, N],
    ['stool', 32.7, 25.3, N],
    ['pot', 23.4, 25.6, N],
    ['pot', 28.6, 25.6, N],
    // Zimmer zur Mitte
    ['desk', 12, 14.55, N],
    ['sofa', 12.5, 19.5, S],
    ['stool', 12.3, 15.4, N],
    ['cabinet', 15.6, 14.4, N],
    // Flur
    ['bench', 33.5, 6, E],
    ['cabinet', 33.6, 9.6, E],
    ['pot', 28.4, 2, N],
    ['winebarrel', 20.5, 4, N],
    ['milcrate', 23.4, 8, E],
    // Zimmer über Long
    ['daybed', 39.6, 1.5, S],
    ['cabinet', 38.4, -5.6, N],
    ['table_round', 44.6, 1.3, N],
    ['stool', 43.8, 1.5, N],
    // Balkonzimmer
    ['sofa', 45.5, -11, E],
    ['coffeetable', 44.1, -11, N],
    ['winebarrel', 38.8, -14.4, N],
    // Galerie und Zimmer an der B-Terrasse
    ['daybed', -51.5, 11, W],
    ['cabinet', -49, 13.65, S],
    ['table_round', -46.6, 13.2, N],
    ['bench', -51.5, 2, W],
    ['milcrate', -46.5, 1.5, E],
    ['sofa', -57.5, -8, W],
    ['coffeetable', -56.1, -8, N],
    ['cabinet', -54, -4.65, S],
    ['desk', -52, -11.15, N],
    // Torhaus
    ['cabinet', -5.5, -25, W],
    ['milcrate', 0, -29.2, N],
    ['pot', 5.5, -24.7, N],
  ]);
  rug(26, UP, 19, 3.4, 5, RED, W);
  rug(20, UP, 21, 2.6, 3.4, BLUE);
  rug(12, UP, 17, 2.2, 4, OCHRE, W);
  rug(31, UP, 5, 1.9, 7.5, RED);
  rug(40, UP, -2, 2.8, 4.2, BLUE, W);
  rug(42, UP, -11, 2.8, 4.4, RED);
  rug(-48.4, UP, 10.7, 2.6, 4, RED, W);
  rug(-49, UP, 2, 1.8, 6, OCHRE);
  rug(-55, UP, -8, 2.8, 4, BLUE);
  rug(-37.4, 0, 28.4, 2.4, 3.6, RED, W);
  // Wandteppiche in Saal, Zimmern und Basar
  wallRug(33.96, UP + 0.7, 14.6, 1.5, 2.3, OCHRE, E);
  wallRug(27.8, UP + 0.7, 12.34, 1.4, 2.2, RED, N);
  wallRug(9.6, UP + 0.7, 19.96, 1.4, 2.1, BLUE, S);
  wallRug(28.04, UP + 0.7, 6, 1.5, 2.3, OCHRE, W);
  wallRug(-51.96, UP + 0.7, 5.4, 1.5, 2.3, RED, W);
  wallRug(-57.96, UP + 0.7, -5.6, 1.5, 2.3, RED, W);
  for (const [z, c] of [[14, RED], [22.4, OCHRE], [35.6, BLUE], [42.6, RED]]) wallRug(-43.96, 1.1, z, 1.5, 2.3, c, W);
  // Teppichhändler: Sichtschutz in CT-Mid beidseitig behängt
  for (const [x, c] of [[-1.7, RED], [0, OCHRE], [1.7, BLUE]]) {
    wallRug(x, 0.3, -39.78, 1.5, 2, c, N);
    wallRug(x, 0.3, -40.42, 1.5, 2, c, S);
  }
  // T-Spawn / CT-Spawn
  b.crateStack(-14, 50, 1.3, 2);
  b.crate(16, 56, 1.2);
  b.crateStack(-12, -50, 1.2, 1);
  b.crateStack(26, -50, 1.2, 2);
  b.barrels(-24, -48);

  // --- Spawns, Plätze, Kaufzonen ---
  b.spawnGrid(1, 0, 52, 0, 5, 2, 1.8);
  b.spawnGrid(2, 0, -54, Math.PI, 5, 2, 1.8);
  b.def.botHold = 0.52; // gemessen, siehe docs/PROGRESS.md
  b.site('A', 38, -42, 56, -20, 1.2);
  b.site('B', -56, -42, -34, -24, 0);
  b.buyzone(1, -22, 44, 22, 60);
  b.buyzone(2, -18, -60, 18, -46);
  // Obere Orte zuerst (gleiche Grundfläche wie die Straße darunter)
  b.callout('A Balcony', 38, -18.6, 46, -6, UP, 3);
  b.callout('Corner Room', 34, -6, 46, 2, UP, 3);
  b.callout('Mid Balcony', 3.2, 14, 18, 20, UP, 3);
  b.callout('Caravanserai', 18, -8, 40, 36, UP, 3);
  b.callout('Gatehouse', -12, -46, 12, -14.4, UP, 3);
  b.callout('B Terrace', -58, -15, -46, -4, UP, 3);
  b.callout('Gallery', -52, -4, -32, 30, UP, 3);
  b.callout('Temple', 34, -40.6, 41.4, -33.4, 1.2);
  b.callout('Gas Station', 46, 26, 58, 38);
  b.callout('Fountain', -10, 24, 10, 36);
  b.callout('Dye Yard', -26, -6, -16, 8);
  b.callout('City Gate', -5, -60, 5, -57);
  b.callout('Attacker Spawn', -22, 44, 22, 60);
  b.callout('Defender Spawn', -18, -60, 18, -46);
  b.callout('East Gate', 46, 8, 58, 16);
  b.callout('A Ramp', 46, -16, 58, -8);
  b.callout('East Street', 46, -8, 58, 46);
  b.callout('Garage', 34, 18, 46, 26, 0, 3.9);
  b.callout('Fountain South', -10, 22, 10, 44);
  b.callout('Mid', -6, -24, 6, 22);
  b.callout('Wall Walk', 0, -16, 38, -8, 1.2);
  b.callout('Stairwell', 8, -24, 28, 36);
  b.callout('Attacker Exit A', 14, 36, 46, 46);
  b.callout('Attacker Exit B', -32, 36, -14, 46);
  b.callout('Bazaar', -44, 8, -32, 46);
  b.callout('B Backyard', -44, -12, -32, 8);
  b.callout('Connector', -30, -22, -6, -16);
  b.callout('Workyard', -32, -6, -6, 8);
  b.callout('Defender Mid', -6, -46, 6, -24);
  b.callout('Defender Stairs', -12, -46, -8, -30);
  b.callout('Defender A', 18, -56, 36, -44);
  b.callout('Defender B', -34, -56, -18, -44);

  // --- Dekoration ---
  for (const [x, z] of [
    [-20, 58],
    [20, 46],
    [57, 40],
    [56, -40],
    [-16, -58],
    [16, -58],
    [-56, -14],
    [8, 32],
    [-8, 24],
  ])
    b.decor('palm', x, 0, z, { size: { x: 1, y: 6 + ((x * z) % 3), z: 1 } });
  // Akazien geben den Plätzen Schatten
  for (const [x, z] of [
    [-32.6, -28.5],
    [-40.5, -19.4],
    [18.6, 55],
    [48.6, 43],
    [-8.4, 33],
    [-17.4, 40.6],
    [17, -47.4],
  ])
    b.decor('acacia', x, 0.12, z, { size: { x: 1, y: 6 + ((x * x + z) % 1), z: 1 } });
  for (const [x, z, yaw] of [
    [52, 20, 0],
    [52, -2, 0],
    [-38, 0, 0],
    [0, -38, 0],
    [-8, 52, 0],
    [8, 52, 0],
    [28, -52, 0],
  ])
    b.decor('lamp', x, 0, z, { yaw });
  b.decor('awning', 57.8, 3, 6, { yaw: -Math.PI / 2, size: { x: 5, y: 0.1, z: 1.6 }, color: 0x2e6aa8 });
  b.decor('awning', -5.8, 3, 14, { yaw: Math.PI / 2, size: { x: 6, y: 0.1, z: 1.6 }, color: 0xd9a43a });
  b.decor('awning', 5.8, 3, -4, { yaw: -Math.PI / 2, size: { x: 5, y: 0.1, z: 1.6 }, color: 0x3c8c5a });
  b.decor('cable', -6, 6, 10, { to: { x: 6, y: 6.5, z: 12 } });
  b.decor('cable', 46, 6, 30, { to: { x: 58, y: 6.2, z: 28 } });
  b.decor('cable', -6, 5.6, -6, { to: { x: 6, y: 5.9, z: -2 } });
  b.decor('ac_unit', 58, 4.5, 18, { yaw: -Math.PI / 2 });
  b.decor('ac_unit', -6, 5.2, 9, { yaw: Math.PI / 2 });
  b.decor('ac_unit', 34, 5, -30, { yaw: Math.PI / 2 });
  b.decor('banner', 0, 6, 43.6, { size: { x: 3, y: 4, z: 0.1 }, color: 0x8a3a1c, yaw: Math.PI });
  b.decor('antenna', 30, 10, 10);
  b.decor('antenna', -50, 9, 0);
  // Licht in Hallen und Obergeschossen
  for (const [x, y, z] of [
    [-36.5, 6.6, 12],
    [-36.5, 6.6, 34],
    [-38, 3.2, 41],
    [-42.4, 3.2, 28],
    [26, 6.8, 19],
    [12, 6.8, 17],
    [31, 6.8, 5],
    [40, 6.8, -2],
    [42, 6.8, -11],
    [22, 6.8, 7],
    [26, 6.8, 31],
    [22, 6.8, -3],
    [0, 6.8, -27],
    [-9, 6.8, -27],
    [9, 6.8, -27],
    [-10, 6.8, -37],
    [10, 6.8, -19],
    [43, 2.9, 22],
    [37, 6.8, 22],
    [-48, 6.8, 11],
    [-49, 6.8, 2],
    [-52, 6.8, -8],
    [-11, 3.1, 2],
    [-29, 3.1, 1],
  ])
    b.light(x, y, z, 0xffb36b, 6, 10, true);
  b.light(-18, 3.0, -19, 0xffc890, 5, 12, true);
  // Müllcontainer an Wänden (Kollision = Modellmaße, siehe builder.ts)
  b.decor('dumpster', 21.4, 0, 49, { yaw: -Math.PI / 2 });
  b.decor('dumpster', 57.4, 0, 18, { yaw: -Math.PI / 2 });
  b.decor('dumpster', -43.4, 0, -7, { yaw: Math.PI / 2 });
  b.decor('dumpster', -14, 0, -59.4, { yaw: 0 });
  // Straßenmobiliar an den Bordsteinkanten (Modelle von Poly Haven, Kollision in Modellgröße)
  b.parkVehicles();
  b.streetFurniture(['trashcan', 'utility_box', 'planter', 'hydrant']);
  b.furnishInteriors();
  return b.def;
}
