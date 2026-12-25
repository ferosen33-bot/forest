import type { DecorKind } from '../world/types';
import { MapBuilder, type Area } from './builder';

/**
 * IRONWORKS – Industrie- und Hafenareal auf zwei Ebenen. Südwesten = Angreifer, Nordosten = Verteidiger.
 *
 * Nach A (Lagerhalle): Hallentor am Dock · Leitstand (Obergeschoss, endet auf der Galerie) · Rohrgang aus der Werkhalle
 * (endet auf dem Südbalkon) · Maschinenraum von der Mitte.
 * Nach B (Containerhof): Unterführung · Gleisfeld · Lagerbüro (Obergeschoss Süd) · Hafenbüro (Obergeschoss Ost).
 * Mitte: Gleisfeld mit Güterwagen; die Brücke darüber verbindet Werkhalle (West) und Stellwerk (Ost).
 */
const UP = 4; // Fußboden der Obergeschosse
const ROOM = 3.4; // Raumhöhe oben

export function buildIronworks() {
  const b = new MapBuilder({ id: 'ironworks', name: 'IRONWORKS', subtitle: 'Industrie- und Hafenareal', mode: 'bomb', theme: 'industrial', half: 64 });
  const upper = (x0: number, z0: number, x1: number, z1: number, base: Area['base'] = 'brick', mat: Area['mat'] = 'concrete'): Area => ({ x0, z0, x1, z1, y: UP, roof: ROOM, mat, base, roofMat: 'concrete_dark', rise: 2 });
  /** Treppenhaus: Boden unten, Decke auf gleicher Höhe wie in den Obergeschossen */
  const stairwell = (x0: number, z0: number, x1: number, z1: number): Area => ({ x0, z0, x1, z1, roof: UP + ROOM, mat: 'concrete_dark', base: 'brick', roofMat: 'concrete_dark', rise: 2 });
  const areas: Area[] = [
    { x0: -58, z0: 36, x1: -34, z1: 60, mat: 'asphalt' }, // T-Spawn
    { x0: -58, z0: -26, x1: -46, z1: 36, mat: 'concrete_dark' }, // Loading Dock
    { x0: -50, z0: -54, x1: -22, z1: -26, roof: 8, roofMat: 'metal_dark', mat: 'concrete' }, // Halle A
    { x0: -34, z0: 30, x1: -16, z1: 44, mat: 'asphalt' }, // T → Mid
    { x0: -16, z0: -30, x1: 16, z1: 36, mat: 'dirt' }, // Gleisfeld (Mid)
    { x0: -22, z0: -36, x1: -16, z1: -26, roof: 3.4, roofMat: 'metal_dark', mat: 'metal_grate' }, // Maschinenraum
    { x0: -16, z0: 44, x1: 22, z1: 54, roof: 3.4, roofMat: 'concrete_dark', mat: 'concrete' }, // Unterführung
    { x0: -34, z0: 44, x1: -16, z1: 54 }, // Zugang Unterführung
    { x0: 22, z0: 40, x1: 34, z1: 54, mat: 'asphalt' }, // Ausgang Unterführung
    { x0: 22, z0: 10, x1: 54, z1: 40, mat: 'asphalt' }, // B-Containerhof
    { x0: 16, z0: -2, x1: 32, z1: 12 }, // Mid → B
    { x0: 30, z0: -60, x1: 58, z1: -40, mat: 'concrete' }, // CT-Spawn
    { x0: -24, z0: -60, x1: 30, z1: -48, mat: 'concrete_dark' }, // Kai
    { x0: 40, z0: -40, x1: 54, z1: 10, mat: 'asphalt' }, // Kranhof
    { x0: 12, z0: -44, x1: 32, z1: -30, mat: 'concrete' }, // CT → Mid
    // Leitstand über dem Dock (Zugang zur Galerie in Halle A)
    stairwell(-58, -37, -54, -26),
    upper(-58, -46, -54, -37),
    upper(-58, -54, -50, -46),
    // Werkhalle zwischen Dock und Gleisfeld, darüber Galerie und Rohrgang nach A
    { x0: -46, z0: -2, x1: -40, z1: 4, roof: 3.4, roofMat: 'metal_dark', mat: 'concrete_dark' },
    { x0: -40, z0: -14, x1: -22, z1: 10, roof: UP + ROOM, roofMat: 'metal_dark', mat: 'concrete', base: 'brick', rise: 2 },
    { x0: -22, z0: 4, x1: -16, z1: 10, roof: 3.4, roofMat: 'metal_dark', mat: 'concrete_dark' },
    upper(-22, -13, -16, -7),
    upper(-36, -26, -30, -14),
    // Stellwerk östlich der Gleise
    upper(16, -18, 24, -6),
    upper(24, -18, 32, -2),
    stairwell(26, -30, 30, -18),
    // Hafenbüro (Ost) und Lagerbüro (Süd) über dem Containerhof
    stairwell(54, -18, 58, -2),
    upper(54, -2, 60, 12, 'concrete'),
    upper(54, 12, 60, 30, 'concrete'),
    upper(54, 30, 60, 40, 'concrete'),
    upper(46, 40, 60, 50),
    stairwell(34, 46, 46, 50),
  ];
  b.layout(areas, { mats: ['brick', 'metal', 'concrete', 'metal_dark'], hMin: 8, hMax: 14, trim: 'metal_dark' }, 'concrete');
  // Der Frachter liegt hinter der Kaimauer: Bebauung dort nur so hoch wie seine Bordwand
  b.lowerRoofs(-16, -64, 20, -60, 7);

  // Halle A: Säulen, Regale, Kisten
  for (const [x, z] of [
    [-44, -46],
    [-36, -46],
    [-28, -46],
    [-44, -34],
    [-28, -34],
  ])
    b.block(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 8, 'metal_dark', 0, { style: 'pillar' });
  // Gießhalle: Schmelzofen an der Ostwand, Rinne zur Gießpfanne mit Kokillen, darüber der Hallenkran
  b.decor('furnace', -23.25, 0, -43, { yaw: -Math.PI / 2 });
  b.decor('ladle', -40, 0, -40, { yaw: 0 });
  b.decor('meltchannel', -25, 0, -43, { to: { x: -38.7, y: 0, z: -41.1 } });
  b.decor('foundrycrane', -36, 0, -40.8, { yaw: 0 });
  b.decor('cranehook', -40, 4.23, -40.8, { yaw: 0 });
  b.crateStack(-33, -38.6, 1.4, 2);
  b.crateStack(-46, -29, 1.2, 1);
  b.container(-30, -30, 'x', 'container_yellow');
  b.barrels(-24.2, -38.2);
  // Hallentore (Durchgänge mit Sturz)
  // Rolltor am Dock (sim/controls.ts): der breite Weg nach A lässt sich schließen oder halb offen stehen lassen
  b.facadeWall('x', -50, -46, -26.05, 8, 0.9, 'metal_dark', [{ from: -49.8, to: -46.2, top: 4 }], 0, 'container_yellow');
  b.def.gates = [
    {
      id: 'dock',
      name: 'Rolltor Halle A',
      kind: 'roll',
      axis: 'x',
      a0: -49.8,
      a1: -46.2,
      c: -26,
      t: 0.16,
      y0: 0,
      y1: 4,
      switches: [
        { pos: { x: -50.9, y: 1.25, z: -25.95 }, yaw: 0 },
        { pos: { x: -45.1, y: 1.25, z: -26.05 }, yaw: Math.PI },
      ],
    },
  ];
  // Leitstand: Treppe vom Dock, Fenster und Tür zur Galerie
  b.facadeWall('x', -58, -54, -26.2, UP + ROOM, 0.4, 'brick', [{ from: -57.3, to: -54.7, top: 2.7 }], 0, 'metal_dark');
  b.stairs(-58, -36.6, -54, -26.4, 0, UP, 'z', -1, 'metal_dark', 14);
  b.facadeWall('x', -58, -54, -46.15, ROOM, 0.3, 'brick', [{ from: -57, to: -55, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('z', -54, -46, -50.15, ROOM, 0.3, 'brick', [
    { from: -53.6, to: -51.5, top: 2.5 },
    { from: -50.4, to: -47.2, bottom: 1.05, top: 2.4 },
  ], UP, 'metal_dark');
  // Galerie an der Nordwand der Halle, Treppe an der Westwand
  b.deck(-50, -54, -22, -51, UP, 'metal_grate', 0.3, 'metal_dark');
  b.stairs(-50, -51, -47, -40, 0, UP, 'z', -1, 'metal_dark', 14);
  b.parapet('x', -46.9, -22, -51.09, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', -51, -44, -46.95, UP - 0.4, 'metal_dark', 'container_yellow', 1.1, 0.1);
  for (const x of [-44, -36, -28]) b.block(x - 0.15, -51.35, x + 0.15, -51.05, UP - 0.3, 'metal_dark');
  // Rohrgang aus der Werkhalle: Südbalkon in der Halle, Lücke zum Hinunterspringen
  b.facadeWall('x', -36, -30, -26.15, ROOM, 0.3, 'brick', [{ from: -34.6, to: -31.6, top: 2.6 }], UP, 'metal_dark');
  b.deck(-37, -29, -28.6, -26, UP, 'metal_grate', 0.3, 'metal_dark');
  b.parapet('x', -34.6, -28.6, -28.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', -28.86, -26, -28.69, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', -29, -26, -36.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.facadeWall('x', -36, -30, -14.15, ROOM, 0.3, 'brick', [{ from: -34.2, to: -32, top: 2.5 }], UP, 'metal_dark');

  // Werkhalle: Tore zum Dock und zum Gleisfeld, Zwischengeschoss im Norden
  b.facadeWall('z', -2, 4, -40.2, 3.4, 0.4, 'brick', [{ from: -0.6, to: 2.6, top: 2.8 }], 0, 'metal_dark');
  b.facadeWall('z', 4, 10, -21.8, 3.4, 0.4, 'brick', [{ from: 5.4, to: 8.6, top: 2.8 }], 0, 'metal_dark');
  b.deck(-40, -14, -22, -8, UP, 'metal_grate', 0.3, 'metal_dark');
  b.stairs(-25, -8, -22, 2.8, 0, UP, 'z', -1, 'metal_dark', 14);
  b.parapet('x', -40, -25.1, -8.09, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', -8, -3.6, -25.05, UP - 0.4, 'metal_dark', 'container_yellow', 1.1, 0.1);
  for (const x of [-36, -31]) b.block(x - 0.15, -8.35, x + 0.15, -8.05, UP - 0.3, 'metal_dark');
  b.facadeWall('z', -13, -7, -21.85, ROOM, 0.3, 'brick', [{ from: -11.6, to: -9.2, top: 2.5 }], UP, 'metal_dark');

  // Brücke über dem Gleisfeld: verbindet Werkhalle und Stellwerk, darunter fahren die Wagen
  b.deck(-16, -12, 16, -8, UP, 'metal_grate', 0.4, 'metal_dark');
  b.parapet('x', -16, 16, -11.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', -16, 16, -8.09, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  for (const x of [-8, 0, 8]) for (const z of [-11.6, -8.7]) b.block(x - 0.2, z - 0.05, x + 0.2, z + 0.35, UP - 0.4, 'metal_dark');
  b.facadeWall('z', -13, -7, -16.15, ROOM, 0.3, 'brick', [{ from: -11.2, to: -8.8, top: 2.5 }], UP, 'metal_dark');
  // Stellwerk: Fensterband zu den Gleisen, Tür zur Brücke, Außentreppe zum Weg nach B, Treppe vom CT-Hof
  b.facadeWall('z', -18, -6, 16.15, ROOM, 0.3, 'brick', [
    { from: -17.2, to: -13.4, bottom: 1.05, top: 2.4 },
    { from: -11.2, to: -8.8, top: 2.5 },
  ], UP, 'metal_dark');
  b.facadeWall('z', -18, -6, 24.15, ROOM, 0.3, 'brick', [{ from: -15.4, to: -13, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', 24, 32, -2.15, ROOM, 0.3, 'brick', [
    { from: 25, to: 26.8, bottom: 1.05, top: 2.4 },
    { from: 29, to: 31.2, top: 2.5 },
  ], UP, 'metal_dark');
  b.deck(24.6, -2, 32, 0.6, UP, 'metal_grate', 0.3, 'metal_dark');
  b.stairs(29, 0.6, 32, 9.4, 0, UP, 'z', -1, 'metal_dark', 14);
  b.parapet('x', 24.6, 29, 0.51, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', -2, 0.46, 24.69, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.facadeWall('x', 26, 30, -30.2, UP + ROOM, 0.4, 'brick', [{ from: 26.7, to: 29.3, top: 2.7 }], 0, 'metal_dark');
  b.stairs(26, -29.8, 30, -18.4, 0, UP, 'z', 1, 'metal_dark', 14);
  // Gleisfeld: zwei Gleise mit abgestellten Wagen
  for (const x of [-4, 4]) b.decor('track', x, 0, -29.4, { to: { x, y: 0, z: 35.4 } });
  b.decor('shunter', 4, 0, -21, { yaw: 0 }); // Werkslok
  for (const x of [-4, 4]) for (const [z, yaw] of [[-29.45, 0], [35.4, Math.PI]]) b.decor('bufferstop', x, 0, z, { yaw });
  b.decor('wagon', 4, 0, 9, { yaw: Math.PI });
  b.decor('railtank', -4, 0, 21, { yaw: 0 });
  b.container(0, -3, 'x', 'container_green');
  b.container(-10, 8, 'z', 'container_blue');
  b.container(10.5, 23, 'z', 'container_red');
  b.crateStack(-11, -22, 1.3, 2);
  b.barrels(12, 31);
  b.crateStack(12.4, 2, 1.3, 2);
  // Hafenbüro über dem Kranhof und dem Containerhof
  b.facadeWall('z', -18, -2, 54.2, UP + ROOM, 0.4, 'concrete', [{ from: -17.4, to: -15, top: 2.7 }], 0, 'metal_dark');
  b.stairs(54.4, -14, 58, -2.4, 0, UP, 'z', 1, 'metal_dark', 14);
  b.facadeWall('z', -2, 40, 54.15, ROOM, 0.3, 'concrete', [
    { from: 0, to: 2, bottom: 1.05, top: 2.4 },
    { from: 5, to: 7, bottom: 1.05, top: 2.4 },
    { from: 14, to: 16, bottom: 1.05, top: 2.4 },
    { from: 19, to: 21.4, top: 2.6 },
    { from: 25.4, to: 27.4, bottom: 1.05, top: 2.4 },
  ], UP, 'metal_dark');
  b.facadeWall('x', 54, 60, 12.15, ROOM, 0.3, 'plaster_white', [{ from: 56.6, to: 58.8, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', 54, 60, 30.15, ROOM, 0.3, 'plaster_white', [{ from: 55.2, to: 57.4, top: 2.5 }], UP, 'metal_dark');
  b.deck(51.2, 17, 54, 24, UP, 'metal_grate', 0.3, 'metal_dark');
  b.parapet('z', 17, 22, 51.29, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', 51.34, 54, 17.09, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', 51.2, 54, 23.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  // Lagerbüro: Treppe von der Unterführung, Balkon über B
  b.facadeWall('z', 46, 50, 34.2, UP + ROOM, 0.4, 'brick', [{ from: 46.8, to: 49.2, top: 2.7 }], 0, 'metal_dark');
  b.stairs(34.6, 46, 45.6, 50, 0, UP, 'x', 1, 'metal_dark', 14);
  b.facadeWall('x', 46, 60, 40.15, ROOM, 0.3, 'brick', [
    { from: 48, to: 50.4, top: 2.6 },
    { from: 51.4, to: 53.2, bottom: 1.05, top: 2.4 },
    { from: 56, to: 58.2, top: 2.5 },
  ], UP, 'metal_dark');
  b.deck(46, 37.2, 53, 40, UP, 'metal_grate', 0.3, 'metal_dark');
  b.parapet('x', 48.2, 53, 37.29, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', 37.34, 40, 52.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  // B-Containerhof
  b.container(30, 20, 'z', 'container_red');
  b.container(30, 20, 'z', 'container_blue', 2.6);
  b.container(44, 30, 'x', 'container_green');
  b.decor('containerbar', 46, 0, 16, { yaw: -Math.PI / 2 }); // Hafenbar im Container, Tresen nach Westen
  b.crateStack(38, 22, 1.4, 2);
  b.crate(24, 36, 1.2);
  b.barrels(52, 38);
  // Kranhof & Kai
  b.container(47, -20, 'z', 'container_blue');
  b.decor('fisher', 43.4, 0, -3.5, { yaw: 0 }); // Fischkutter zur Reparatur auf Pallhölzern
  b.container(0, -54, 'x', 'container_red');
  b.container(-14, -56, 'x', 'container_green');
  b.crateStack(18, -52, 1.3, 2);
  b.decor('freighter', 1.5, 0, -60, { yaw: 0 });
  b.decor('anchor', -11, 2.92, -58.62, { yaw: 0 });
  b.crateStack(24, -38, 1.2, 1);
  // Einrichtung: Möbel mit dem Rücken zur Wand (Vorderseite lokal +z)
  const N = 0,
    S = Math.PI,
    W = Math.PI / 2,
    E = -Math.PI / 2;
  const put = (y: number, items: [DecorKind, number, number, number][]) => {
    for (const [kind, x, z, yaw] of items) b.decor(kind, x, y, z, { yaw });
  };
  put(0, [
    ['generator', -38.6, 8.6, S],
    ['tyres', -34.8, 8.9, N],
    ['milcrate', -31, 9.3, S],
    ['lathe', -29, -13.45, N],
    ['toolchest', -32, -13.5, N],
    ['milcrate', -36.6, -13.4, N],
    ['milcrate', -48.9, -36, W],
  ]);
  put(UP, [
    // Leitstand
    ['controldesk', -54, -53.5, N],
    ['armchair', -54, -52.1, S],
    ['cabinet', -57.6, -49, W],
    ['stool', -52, -47, N],
    // Rohrgang, Werkhalle oben
    ['milcrate', -30.6, -20, E],
    ['toolchest', -35.7, -18, W],
    ['cabinet', -39.6, -11, W],
    // Stellwerk
    ['leverframe', 16.95, -15.3, W],
    ['desk', 20, -17.4, N],
    ['armchair', 20.4, -15.9, S],
    ['sofa', 23.5, -8.2, E],
    ['coffeetable', 21.9, -8.2, N],
    ['cabinet', 31.6, -12, E],
    ['desk', 31.4, -7, E],
    // Hafenbüro und Lagerbüro
    ['cabinet', 59.6, 3, E],
    ['desk', 59.4, 17, E],
    ['armchair', 57.9, 17, W],
    ['sofa', 59.5, 24, E],
    ['coffeetable', 58, 24, N],
    ['milcrate', 59.4, 35, E],
    ['desk', 53, 49.4, S],
    ['armchair', 53, 48, N],
    ['cabinet', 57, 49.6, S],
    ['table_round', 58.8, 43, N],
    ['stool', 58, 43.6, N],
  ]);
  b.crate(-37.6, 6.2, 1.2);
  b.decor('press', -31, 0, 1, { yaw: N }); // hydraulische Presse
  b.crate(-38.9, -13, 1.1, UP);
  b.crate(-31, -24.6, 1.1, UP);
  b.crate(25.2, -17, 1.1, UP);
  b.crate(59.2, 10.8, 1.1, UP);
  b.crate(55.2, 28.6, 1.1, UP);
  b.crate(47, 49, 1.1, UP);
  b.decor('trackboard', 20, UP + 1.85, -17.99, { yaw: 0 }); // Gleisbild
  // Lichterketten der Hafenbar
  for (const [z0, x1, z1] of [[13.1, 31.2, 18.2], [18.9, 31.2, 21.6]]) b.decor('festoon', 44.9, 4.05, z0, { to: { x: x1, y: 5.1, z: z1 } });
  // T-Spawn & Dock
  b.decor('workgate', -52, 0, 35.6, { yaw: 0 });
  b.decor('gatebooth', -44.9, 0, 36.95, { yaw: 0 });
  b.container(-44, 48, 'z', 'container_yellow');
  b.crateStack(-53, 14, 1.3, 2);
  b.barrels(-50, -4);
  b.crateStack(-56, -18, 1.2, 1);

  // Birken, die sich auf dem alten Werksgelände angesiedelt haben
  for (const [x, z] of [
    [-56.8, 57],
    [-56.6, -23.6],
    [-14.4, 28.2],
    [14.4, -27.6],
    [56, -42.4],
    [-22.4, -58],
    [31.4, -38.2],
    [23.6, 38.4],
    [-31.4, 52],
  ])
    b.decor('birch', x, 0, z, { size: { x: 1, y: 9 + ((x * x + z) % 1), z: 1 } });

  // Fahrzeuge und Ladung an den Rändern: Lkw mit der Front nach +z, Stapler mit der Gabel nach −z (yaw 0)
  b.decor('boxtruck', -55.6, 0, 25, { yaw: 0 });
  b.decor('forklift', -47.4, 0, 21.2, { yaw: 0 });
  b.decor('pallet_load', -47.4, 0, 19.1, { yaw: 0 });
  b.decor('pallet_load', -47.3, 0, 16.4, { yaw: W });
  b.decor('pallets', -47.3, 0, 14.6, { yaw: N });
  b.decor('covered_car', -56, 0, -10.4, { yaw: N });
  b.decor('palletjack', -55.8, 0, 9.4, { yaw: 0 });
  b.decor('boxtruck', 25.4, 0, -58.3, { yaw: E });
  b.decor('van', 56.4, 0, -49, { yaw: N });
  b.decor('car_sedan', 13.6, 0, -39.6, { yaw: N });
  b.decor('pallets', 31, 0, -42.9, { yaw: N });
  b.decor('pallet_load', 33, 0, -40.7, { yaw: N });
  b.decor('forklift', 41.5, 0, -31, { yaw: S });
  b.decor('pallet_load', 41.5, 0, -28.9, { yaw: N });
  b.decor('pallets', 41, 0, -14.4, { yaw: N });
  b.decor('pallet_load', 41, 0, -12.8, { yaw: W });
  b.decor('pallet_load', 53.1, 0, 7.2, { yaw: W });
  b.decor('pallets', 53, 0, 28.4, { yaw: N });
  b.decor('pallet_load', 23.1, 0, 27.6, { yaw: N });
  b.decor('pallets', -14.9, 0, 13.4, { yaw: N });
  b.decor('pallet_load', -14.9, 0, 15, { yaw: N });
  b.decor('palletjack', -13.6, 0, 17.6, { yaw: 0 });
  b.decor('pallet_load', 14.9, 0, 6.2, { yaw: N });
  b.decor('boxtruck', -30, 0, 52.4, { yaw: W });
  b.decor('pallets', -33, 0, 31.4, { yaw: N });
  for (const x of [-17, -15.2]) b.decor('barrier', x, 0, 32.6, { yaw: N });

  b.spawnGrid(1, -46, 56, 0, 5, 2, 1.8);
  b.spawnGrid(2, 44, -56, Math.PI, 5, 2, 1.8);
  b.attackVia(0, [-56, UP, -40], [-52, UP, -50], [-40, UP, -52.4]); // Leitstand → Galerie
  b.attackVia(0, [-32, UP, -11], [-33, UP, -20], [-32, UP, -27.4]); // Werkhalle → Rohrgang → Südbalkon
  b.attackVia(1, [45, UP, 48], [49, UP, 45], [47, UP, 38.6]); // Lagerbüro → Südbalkon
  b.def.botHold = 0.45;
  b.def.botPosts = 0.3; // Anteil der Runden, gemessen (siehe docs/PROGRESS.md)
  b.site('A', -46, -50, -26, -30);
  b.site('B', 26, 14, 50, 36);
  b.buyzone(1, -58, 36, -34, 60);
  b.buyzone(2, 30, -60, 58, -40);
  // Obere Orte zuerst (gleiche Grundfläche wie die Wege darunter)
  b.callout('Leitstand', -58, -54, -50, -26, UP, 3);
  b.callout('Galerie A', -50, -54, -22, -40, UP, 3);
  b.callout('Rohrgang', -37, -29, -28.6, -14, UP, 3);
  b.callout('Werkhalle oben', -40, -14, -16, 3, UP, 3);
  b.callout('Brücke', -16, -12, 16, -8, UP, 3);
  b.callout('Stellwerk', 16, -30, 32, 9, UP, 3);
  b.callout('Hafenbüro', 51, -18, 60, 37, UP, 3);
  b.callout('Lagerbüro', 34, 37, 60, 50, UP, 3);
  b.callout('T-Spawn', -58, 36, -34, 60);
  b.callout('CT-Spawn', 30, -60, 58, -40);
  b.callout('Loading Dock', -58, -26, -48, 36);
  b.callout('Halle A', -50, -54, -22, -26);
  b.callout('Gleisfeld', -16, -30, 16, 36);
  b.callout('Werkhalle', -46, -14, -16, 10);
  b.callout('CT-Hof', 12, -44, 32, -18);
  b.callout('Mid nach B', 16, -2, 32, 12);
  b.callout('B', 22, 10, 54, 40);
  b.callout('Treppenhaus', 34, 40, 60, 54);
  b.callout('Treppenhaus', 54, -18, 60, 0);
  b.callout('Treppenhaus', -58, -46, -54, -26);
  b.callout('Maschinenraum', -22, -36, -16, -28);
  b.callout('Unterführung', -16, 44, 22, 54);
  b.callout('Kai', -24, -60, 30, -48);
  b.callout('Kranhof', 40, -40, 54, 10);

  // Kräne als Landmarken
  b.decor('crane', 36, 0, 26, { yaw: 0.3, size: { x: 1, y: 30, z: 1 }, color: 0xd9a21c });
  b.decor('crane', 10, 0, -56, { yaw: Math.PI / 2, size: { x: 1, y: 34, z: 1 }, color: 0xc0392b });
  b.decor('crane', 50, 0, -30, { yaw: -0.5, size: { x: 1, y: 26, z: 1 }, color: 0xd9a21c });
  for (const [x, z] of [
    [-46, 40],
    [-53, 0],
    [0, 30],
    [0, -26],
    [38, 12],
    [47, -36],
    [10, -50],
  ])
    b.decor('lamp', x, 0, z);
  b.decor('pipe', -16, 5, -30, { to: { x: 16, y: 5, z: -30 } });
  b.decor('pipe', -16, 6, 36, { to: { x: -16, y: 6, z: -28 } });
  b.decor('pipe', 22, 4.5, 10, { to: { x: 54, y: 4.5, z: 10 } });
  b.decor('cable', 22, 7, 40, { to: { x: 54, y: 7.5, z: 40 } });
  for (const [x, z] of [
    [-44, -50],
    [-30, -50],
    [-44, -30],
    [-30, -30],
  ])
    b.light(x, 7.2, z, 0xfff1d6, 9, 16, true);
  for (let x = -12; x <= 18; x += 10) b.light(x, 3, 49, 0xffa45a, 5, 10, true);
  b.light(-19, 3, -32, 0x9fd7ff, 4, 8, true);
  for (const [x, y, z] of [
    [-56, 6.8, -31],
    [-56, 6.8, -41],
    [-54, 6.8, -50],
    [-33, 6.8, -20],
    [-32, 6.8, -11],
    [-34, 6.8, 5],
    [-27, 6.8, 6],
    [-19, 6.8, -10],
    [20, 6.8, -12],
    [28, 6.8, -9],
    [28, 6.8, -24],
    [56, 6.8, -10],
    [57, 6.8, 5],
    [57, 6.8, 21],
    [57, 6.8, 35],
    [53, 6.8, 45],
    [40, 6.8, 48],
    [-43, 3, 1],
    [-19, 3, 7],
  ])
    b.light(x, y, z, 0xffe2b8, 6, 10, true);
  // Müllcontainer an Wänden (Kollision = Modellmaße, siehe builder.ts)
  b.decor('dumpster', -57.4, 0, 4, { yaw: Math.PI / 2 });
  b.decor('dumpster', 40, 0, 39.4, { yaw: Math.PI });
  b.decor('dumpster', -6, 0, -48.6, { yaw: Math.PI });
  b.decor('dumpster', -35.4, 0, 58, { yaw: -Math.PI / 2 });
  b.furnishInteriors();
  return b.def;
}
