import type { DecorKind } from '../world/types';
import { MapBuilder, type Area } from './builder';

/**
 * FROSTLINE – verschneite Forschungs- und Militäranlage auf zwei Ebenen. Südwesten = Angreifer, Nordosten = Verteidiger.
 *
 * A (Radarplateau, außen): Gratweg und Auffahrt · Quartier (Obergeschoss, Balkon über dem Plateau) · Generatorraum vom Innenhof.
 * B (Labor, innen): Servicetunnel und Gewächshaus · Korridor vom Innenhof · Brücke über den Innenhof auf die Laborgalerie.
 * Verteidiger: Radarkontrolle mit Fenstern auf A, Funkraum mit Gang zur Laborgalerie.
 */
const UP = 4.2; // Fußboden der Obergeschosse
const ROOM = 3.2; // Raumhöhe oben

export function buildFrostline() {
  const b = new MapBuilder({ id: 'frostline', name: 'FROSTLINE', subtitle: 'Arktische Forschungsanlage', mode: 'bomb', theme: 'arctic', half: 64 });
  const upper = (x0: number, z0: number, x1: number, z1: number, mat: Area['mat'] = 'tile', smooth = false): Area => ({ x0, z0, x1, z1, y: UP, roof: ROOM, mat, base: 'concrete', roofMat: 'concrete', rise: 2, smooth });
  const stairwell = (x0: number, z0: number, x1: number, z1: number): Area => ({ x0, z0, x1, z1, roof: UP + ROOM, mat: 'concrete', base: 'concrete', roofMat: 'concrete', rise: 2 });
  const areas: Area[] = [
    { x0: -58, z0: 30, x1: -30, z1: 58, mat: 'snow' }, // T-Spawn Landeplatz
    { x0: -58, z0: -22, x1: -44, z1: 30, mat: 'snow' }, // Gratweg
    { x0: -54, z0: -50, x1: -28, z1: -22, y: 1.8, mat: 'concrete' }, // A Radarplateau
    { x0: -30, z0: 18, x1: -16, z1: 40, mat: 'snow' }, // T → Innenhof
    { x0: -16, z0: -24, x1: 16, z1: 24, mat: 'snow' }, // Innenhof (Mid)
    { x0: -28, z0: -32, x1: -16, z1: -20, roof: 4.4, roofMat: 'metal_dark', mat: 'metal_grate' }, // Generatorraum
    { x0: -30, z0: 40, x1: -16, z1: 48, mat: 'snow' }, // Tunnelzugang
    { x0: -16, z0: 40, x1: 46, z1: 48, roof: 3.2, roofMat: 'concrete_dark', mat: 'concrete' }, // Servicetunnel
    { x0: 34, z0: 20, x1: 46, z1: 40, roof: 4.2, roofMat: 'concrete_dark', mat: 'tile' }, // Gewächshaus
    { x0: 26, z0: -8, x1: 54, z1: 20, roof: UP + ROOM, roofMat: 'concrete', mat: 'tile', base: 'concrete', rise: 2 }, // B Labor
    { x0: 16, z0: -4, x1: 26, z1: 6, roof: UP + ROOM, roofMat: 'concrete_dark', mat: 'concrete', base: 'concrete', rise: 2 }, // Korridor, darüber der Zugang zur Laborgalerie
    { x0: 28, z0: -58, x1: 56, z1: -40, mat: 'concrete' }, // CT-Spawn Kommandobunker-Vorplatz
    { x0: 40, z0: -40, x1: 52, z1: -8, roof: 6, roofMat: 'metal', mat: 'concrete_dark' }, // Hangar
    { x0: -32, z0: -58, x1: 28, z1: -50, mat: 'snow' }, // Ringstraße
    { x0: 8, z0: -50, x1: 20, z1: -24, mat: 'snow' }, // CT → Innenhof
    // Quartier zwischen Gratweg und Innenhof
    stairwell(-42, 20, -30, 24),
    upper(-44, 4, -30, 20, 'wood', true),
    upper(-44, -10, -30, 4, 'tile', true),
    upper(-44, -22, -32, -10),
    upper(-30, -6, -16, 0),
    // Radarkontrolle über dem Plateau
    stairwell(-20, -50, -16, -37),
    upper(-28, -48, -20, -34),
    // Funkraum und Gang zur Laborgalerie
    stairwell(20, -38, 32, -34),
    upper(24, -34, 38, -20),
    upper(25, -20, 31, -8),
  ];
  b.layout(areas, { mats: ['concrete', 'concrete_dark', 'metal'], hMin: 6, hMax: 10, trim: 'snow', sidewalk: { mat: 'pavement', curb: 'concrete_dark' } }, 'snow');

  // Auffahrt Grat → Plateau, Treppe Ringstraße → Plateau
  b.ramp(-58, -22, -44, -12, 0, 1.8, 'z', -1, 'concrete');
  b.stairs(-32, -54, -28, -50, 0, 1.8, 'z', 1, 'concrete', 7);
  b.stairs(-28, -30, -23, -22, 0, 1.8, 'x', -1, 'metal', 6); // Generatorraum → Plateau
  // Plateau: Radarkuppel-Sockel und Deckung
  b.block(-44, -42, -38, -36, 2.4, 'metal', 1.8);
  b.crateStack(-50, -30, 1.3, 2, 1.8);
  b.block(-34, -46, -32, -40, 1.2, 'concrete', 1.8);
  b.crate(-33.4, -28, 1.2, 1.8);
  // Deckung gegen die Treppe der Ringstraße: zwei Mauerstücke
  b.block(-40.4, -49.2, -39.2, -45, 2.2, 'concrete', 1.8);
  b.block(-50, -45.4, -46, -44.2, 1.2, 'concrete', 1.8);
  b.block(-37, -33, -33, -31.8, 1.4, 'metal_dark', 1.8);
  // schützt gelegte Bomben vor der Treppe der Ringstraße
  b.container(-34.5, -47.4, 'x', 'container_green', 1.8);
  // Quartier: Treppe vom Weg zum Innenhof, Schlafsaal, Kantine, Nordraum mit Balkon über dem Plateau
  b.facadeWall('z', 20, 24, -30.2, UP + ROOM, 0.4, 'concrete', [{ from: 20.7, to: 23.3, top: 2.7 }], 0, 'metal_dark');
  b.stairs(-39.4, 20, -30.4, 24, 0, UP, 'x', -1, 'metal_dark', 15);
  b.block(-42, 20, -39.4, 24, UP, 'concrete'); // Treppenabsatz
  b.facadeWall('x', -44, -30, 19.85, ROOM, 0.3, 'concrete', [{ from: -41.8, to: -39.6, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', -44, -30, 3.85, ROOM, 0.3, 'concrete', [{ from: -38.4, to: -35.8, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', -44, -32, -10.15, ROOM, 0.3, 'concrete', [{ from: -41.4, to: -39, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('z', -10, 4, -30.15, ROOM, 0.3, 'concrete', [{ from: -4.4, to: -1.8, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('z', -10, 20, -43.85, ROOM, 0.3, 'concrete', [
    { from: -7.6, to: -5.8, bottom: 1.05, top: 2.3 },
    { from: -0.6, to: 1.2, bottom: 1.05, top: 2.3 },
    { from: 8, to: 9.8, bottom: 1.05, top: 2.3 },
    { from: 14.4, to: 16.2, bottom: 1.05, top: 2.3 },
  ], UP, 'metal_dark');
  b.facadeWall('x', -44, -32, -21.85, ROOM, 0.3, 'concrete', [
    { from: -43, to: -41, bottom: 1.05, top: 2.3 },
    { from: -39.4, to: -36.8, top: 2.5 },
    { from: -35.4, to: -33.4, bottom: 1.05, top: 2.3 },
  ], UP, 'metal_dark');
  b.deck(-42, -25, -33, -22, UP, 'metal_grate', 0.3, 'metal_dark');
  b.parapet('x', -39.6, -33, -24.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', -25, -22, -41.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', -24.86, -22, -33.09, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  // Brücke über den Innenhof zum oberen Korridor und zur Laborgalerie
  b.facadeWall('z', -6, 0, -16.15, ROOM, 0.3, 'concrete', [{ from: -4.2, to: -1.8, top: 2.5 }], UP, 'metal_dark');
  b.deck(-16, -5, 16, -1, UP, 'metal_grate', 0.4, 'metal_dark');
  b.parapet('x', -16, 16, -4.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', -16, 16, -1.09, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  for (const x of [-8, 0, 8]) for (const z of [-4.8, -1.4]) b.block(x - 0.2, z, x + 0.2, z + 0.4, UP - 0.4, 'metal_dark');
  b.facadeWall('z', -4, 6, 16.15, UP - 0.35, 0.3, 'concrete', [{ from: -2.6, to: 3.6, top: 2.9 }], 0, 'metal_dark');
  // Schleusenwand mit versetztem Durchgang: kein freier Blick mehr vom Labor durch den Korridor in den Innenhof
  // (dort fielen vorher die meisten Angreifer; gemessene Wirkung siehe docs/PROGRESS.md)
  b.facadeWall('z', -4, 6, 20.7, UP - 0.35, 0.4, 'concrete', [{ from: -3.8, to: 0.2, top: 2.9 }], 0, 'metal_dark');
  // Schleuse zwischen beiden Wänden (sim/controls.ts): einmal in Betrieb, ist immer genau eine Tür zu
  b.def.gates = [
    {
      id: 'aussen',
      lock: 'innen',
      name: 'Schleuse',
      axis: 'z',
      a0: -2.6,
      a1: 3.6,
      c: 16.15,
      t: 0.26,
      y0: 0,
      y1: 2.9,
      switches: [
        { pos: { x: 15.95, y: 1.25, z: 4.2 }, yaw: -Math.PI / 2 },
        { pos: { x: 16.35, y: 1.25, z: 4.6 }, yaw: Math.PI / 2 },
      ],
    },
    {
      id: 'innen',
      lock: 'aussen',
      name: 'Schleuse',
      axis: 'z',
      a0: -3.8,
      a1: 0.2,
      c: 20.7,
      t: 0.26,
      y0: 0,
      y1: 2.9,
      switches: [
        { pos: { x: 20.45, y: 1.25, z: 1.2 }, yaw: -Math.PI / 2 },
        { pos: { x: 20.95, y: 1.25, z: 1.2 }, yaw: Math.PI / 2 },
      ],
    },
  ];
  b.facadeWall('z', -4, 6, 16.15, ROOM, 0.3, 'concrete', [
    { from: -3.6, to: -1.4, top: 2.5 },
    { from: 1.6, to: 4.4, bottom: 1.05, top: 2.3 },
  ], UP, 'metal_dark');
  b.deck(16, -4, 26, 6, UP, 'tile', 0.35, 'concrete_dark');
  // Laborgalerie mit Glasbrüstung, Treppe an der Nordwand
  b.facadeWall('z', -4, 6, 25.85, ROOM, 0.3, 'concrete', [{ from: 1, to: 3.6, top: 2.5 }], UP, 'metal_dark');
  b.deck(26, -8, 30, 20, UP, 'metal_grate', 0.35, 'metal_dark');
  b.stairs(30, -8, 40, -5, 0, UP, 'x', -1, 'metal_dark', 15);
  b.parapet('z', -4.9, 14, 29.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('z', 16.4, 20, 29.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', 30, 34.4, -5.05, UP - 0.4, 'metal_dark', 'container_yellow', 1.1, 0.1);
  for (const z of [3, 10]) b.block(29.5, z - 0.15, 29.8, z + 0.15, UP - 0.35, 'metal_dark');
  // Radarkontrolle: Treppe von der Ringstraße, Fenster und Balkon zum Plateau
  b.facadeWall('x', -20, -16, -49.8, UP + ROOM, 0.4, 'concrete', [{ from: -19.3, to: -16.7, top: 2.7 }], 0, 'metal_dark');
  b.stairs(-20, -49.6, -16, -40, 0, UP, 'z', 1, 'metal_dark', 15);
  b.block(-20, -40, -16, -37, UP, 'concrete'); // Treppenabsatz
  b.facadeWall('z', -48, -37, -20.15, ROOM, 0.3, 'concrete', [{ from: -39.8, to: -37.6, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('z', -48, -34, -27.85, ROOM, 0.3, 'concrete', [
    { from: -47, to: -44.8, bottom: 1.05, top: 2.3 },
    { from: -42.6, to: -40.2, top: 2.5 },
    { from: -38, to: -35.6, bottom: 1.05, top: 2.3 },
  ], UP, 'metal_dark');
  b.deck(-30.6, -44, -28, -36, UP, 'metal_grate', 0.3, 'metal_dark');
  b.stairs(-30.6, -36, -28, -29.6, 1.8, UP, 'z', -1, 'metal_dark', 9);
  b.parapet('z', -44, -36, -30.51, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  b.parapet('x', -30.46, -28, -43.91, UP, 'metal_dark', 'container_yellow', 1, 0.1);
  // Funkraum: Treppe vom CT-Hof, Gang zur Laborgalerie
  b.facadeWall('z', -38, -34, 20.2, UP + ROOM, 0.4, 'concrete', [{ from: -37.3, to: -34.7, top: 2.7 }], 0, 'metal_dark');
  b.stairs(20.4, -38, 30, -34, 0, UP, 'x', 1, 'metal_dark', 15);
  b.block(30, -38, 32, -34, UP, 'concrete'); // Treppenabsatz
  b.facadeWall('x', 24, 32, -33.85, ROOM, 0.3, 'concrete', [{ from: 30.1, to: 31.8, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', 24, 38, -20.15, ROOM, 0.3, 'concrete', [{ from: 26.8, to: 29.2, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', 25, 31, -8.15, ROOM, 0.3, 'concrete', [{ from: 26.8, to: 29.2, top: 2.5 }], UP, 'metal_dark');
  // Gratweg: Container und Mauer teilen die lange Sicht
  b.container(-48, -5, 'z', 'container_blue');
  b.block(-56, 2, -53, 3.2, 1.2, 'concrete');
  // Innenhof: Generatoren, Container, Schneewehen
  b.container(-6, 8, 'z', 'container_red');
  b.decor('derrick', 6, 0, -12, { yaw: 0 }); // Bohrturm
  b.crateStack(10, 14, 1.3, 2);
  b.crate(-12, -18, 1.2);
  b.decor('snowfort', -12, 0, 19, { yaw: Math.PI });
  b.decor('snowman', -8.7, 0, 18.9, { yaw: 0.4 });
  // Labor: Labortische, Eiskernlager, Mammutskelett auf dem Podest, Glaswand
  for (const x of [34, 46]) b.decor('labbench', x, 0, 5, { yaw: 0 });
  for (const [x, z, yaw] of [[33.1, 5.62, 0.3], [47.1, 4.4, 3.4], [35.35, 4.45, 2.9]]) b.decor('microscope', x, 1, z, { yaw });
  b.decor('icecores', 39, 0, -1, { yaw: Math.PI / 2 });
  b.decor('mammoth', 40.65, 0, 8.2, { yaw: Math.PI / 2 });
  // Gewächshaus zwischen Servicetunnel und Labor
  for (const z of [23.2, 26.1, 29, 31.9, 34.8]) b.decor('growrack', 45.55, 0, z, { yaw: -Math.PI / 2 });
  b.decor('growrack', 34.45, 0, 24, { yaw: Math.PI / 2 });
  for (const z of [26.4, 33.4]) b.decor('growbed', 40, 0, z, { yaw: 0 });
  // Glaswand des Labors: acht Scheiben zwischen schlanken Pfosten
  b.box(30, 3.1, 12.02, 42, 3.2, 12.18, 'metal_dark');
  b.box(30, 0, 12.02, 42, 0.08, 12.18, 'metal_dark');
  for (let k = 0; k <= 8; k++) b.box(30 + k * 1.49, 0.08, 12.05, 30.08 + k * 1.49, 3.1, 12.15, 'metal_dark');
  for (let k = 0; k < 8; k++) b.panes('x', 30.08 + k * 1.49, 31.49 + k * 1.49, 12.1, 0.08, 3.1);
  b.crateStack(50, 16, 1.2, 1);
  // Hangar & Spawn
  b.decor('submarine', 46, 0, -26, { yaw: 0 }); // Forschungstauchboot
  b.decor('bunkerdoor', 42, 0.12, -58, { yaw: 0 }); // Tor des Kommandobunkers
  b.crateStack(34, -46, 1.3, 2);
  b.crateStack(-55, 55, 1.3, 2);
  b.crate(-52, 10, 1.2);
  b.container(0, -54, 'x', 'container_blue');
  b.crateStack(-20, -52, 1.2, 1);

  b.spawnGrid(1, -44, 50, 0, 5, 2, 1.8);
  b.spawnGrid(2, 42, -50, Math.PI, 5, 2, 1.8);
  b.site('A', -52, -48, -30, -26, 1.8, 2);
  b.def.botHold = 0.12;
  b.attackVia(0, [-37, UP, 12], [-38, UP, -16], [-40.6, UP, -23.4]); // Quartier → Balkon über dem Plateau
  b.attackVia(1, [-37, UP, 12], [-23, UP, -3], [0, UP, -3], [28, UP, 3]); // Quartier → Brücke → Laborgalerie
  b.site('B', 28, -6, 52, 18, 0);
  b.buyzone(1, -58, 30, -30, 58);
  b.buyzone(2, 28, -58, 56, -40);
  // Obere Orte zuerst (gleiche Grundfläche wie die Wege darunter)
  b.callout('Schlafsaal', -44, 4, -30, 24, UP, 3);
  b.callout('Kantine', -44, -10, -30, 4, UP, 3);
  b.callout('Balkon A', -44, -25, -32, -10, UP, 3);
  b.callout('Brücke', -30, -6, 16, 0, UP, 3);
  b.callout('Korridor oben', 16, -4, 26, 6, UP, 3);
  b.callout('Laborgalerie', 25, -20, 40, 20, UP, 3);
  b.callout('Radarkontrolle', -31, -50, -16, -30, UP, 3);
  b.callout('Funkraum', 20, -38, 38, -20, UP, 3);
  b.callout('Landeplatz', -58, 30, -30, 58);
  b.callout('Kommandobunker', 28, -58, 56, -40);
  b.callout('Gratweg', -58, -22, -44, 30);
  b.callout('Radarplateau', -54, -50, -28, -22, 1.8);
  b.callout('Innenhof', -16, -24, 16, 24);
  b.callout('Generatorraum', -28, -32, -16, -20);
  b.callout('Servicetunnel', -16, 40, 46, 48);
  b.callout('Tunnelzugang', -30, 40, -16, 48);
  b.callout('Weg zum Innenhof', -42, 18, -16, 40);
  b.callout('Gewächshaus', 34, 20, 46, 40);
  b.callout('Korridor', 16, -4, 26, 6);
  b.callout('CT-Hof', 8, -50, 32, -24);
  b.callout('Labor', 26, -8, 54, 20);
  b.callout('Hangar', 40, -40, 52, -8);
  b.callout('Ringstraße', -32, -58, 28, -50);

  // Licht und Einrichtung der oberen Räume: Rücken zur Wand (Vorderseite lokal +z)
  for (const [x, y, z, c] of [
    [-37, 7, 12, 0xffd9a8],
    [-37, 7, -3, 0xffd9a8],
    [-38, 7, -16, 0xdff4ff],
    [-23, 7, -3, 0xdff4ff],
    [-36, 7, 22, 0xdff4ff],
    [-24, 7, -41, 0x9fd7ff],
    [-18, 7, -44, 0xdff4ff],
    [31, 7, -27, 0x9fd7ff],
    [26, 7, -36, 0xdff4ff],
    [28, 7, -14, 0xdff4ff],
    [21, 7, 1, 0xdff4ff],
    [18.4, 3.4, 1, 0xdff4ff],
    [23.4, 3.4, 1, 0xdff4ff],
    [28, 7, 8, 0xdff4ff],
  ] as [number, number, number, number][])
    b.light(x, y, z, c, 6, 10, true);
  const N = 0,
    S = Math.PI,
    W = Math.PI / 2,
    E = -Math.PI / 2;
  const put = (y: number, items: [DecorKind, number, number, number][]) => {
    for (const [kind, x, z, yaw] of items) b.decor(kind, x, y, z, { yaw });
  };
  put(UP, [
    // Schlafsaal
    ['bunk', -31.1, 17.4, E],
    ['bunk', -31.1, 13.6, E],
    ['bunk', -31.1, 9.8, E],
    ['milcrate', -30.7, 15.5, E],
    ['milcrate', -30.7, 11.7, E],
    ['cabinet', -43.4, 11.8, W],
    ['cabinet', -43.4, 13.1, W],
    // Kantine
    ['table_round', -41, -1.6, N],
    ['stool', -42, -1.6, N],
    ['stool', -40, -1.6, N],
    ['table_round', -41, -6.6, N],
    ['stool', -42, -6.6, N],
    ['stool', -40, -6.6, N],
    ['table_round', -36.6, -2.9, N],
    ['stool', -37.6, -2.9, N],
    ['stool', -35.6, -2.9, N],
    ['bunk', -42.95, 6.5, W],
    ['bunk', -42.95, 17.6, W],
    ['vending', -34, -9.5, N],
    ['vending', -32.9, -9.5, N],
    ['polarbar', -32.5, 2.72, S], // Bar „Zum Eisbären“
    // Nordraum und Gang
    ['milcrate', -32.6, -18, E],
    ['toolchest', -43.4, -14, W],
    ['bench', -23, -5.5, N],
    // Radarkontrolle
    ['radarconsole', -24, -47.35, N],
    ['armchair', -24, -46, S],
    ['desk', -21, -46.2, E],
    ['cabinet', -23, -34.4, S],
    // Funkraum und Gang
    ['radarconsole', 37.4, -30.6, E],
    ['armchair', 36, -30.6, W],
    ['desk', 37.2, -27, E],
    ['armchair', 35.8, -27, W],
    ['cabinet', 24.5, -30, W],
    ['cabinet', 24.5, -28.7, W],
    ['sofa', 33, -21, S],
    ['coffeetable', 33, -22.6, W],
    ['bench', 30.6, -14, E],
    // oberer Korridor und Galerie
    ['desk', 21, 5.4, S],
    ['milcrate', 17.2, 5.4, S],
    ['toolchest', 26.5, 16, W],
    ['desk', 26.8, 9, W],
  ]);
  put(0, [
    ['desk', 53.2, 12, E],
    ['desk', 53.2, 8, E],
    ['cabinet', 53.5, 1, E],
    ['armchair', 51.8, 8, W],
    ['sofa', 35, 34, W],
    ['coffeetable', 36.6, 34, N],
    ['vending', 34.5, 30, W],
    ['toolchest', 51.6, -14, E],
    ['milcrate', 51.4, -18, E],
    ['tyres', 41, -36, N],
    ['oldgen', -18.2, -30.5, N],
  ]);
  b.decor('rug', -36.4, UP, 12, { yaw: 0, size: { x: 2.6, y: 0.012, z: 6 }, color: 0x2f4a68 });
  // Pfeiler gliedern die großen Räume und geben Deckung
  for (const [x, z] of [
    [-37.4, 9],
    [-37.4, 15.4],
    [-36.6, -6.4],
    [-36.6, 0.6],
    [31.6, -30],
    [31.6, -24.4],
  ])
    b.block(x - 0.25, z - 0.25, x + 0.25, z + 0.25, ROOM, 'concrete_dark', UP);
  b.crate(-40.6, 5.2, 1.1, UP);
  b.crate(-34.5, -13, 1.1, UP);
  b.crate(-27, -46.6, 1.1, UP);
  b.crate(27, -24, 1.1, UP);
  b.crate(24.6, -3, 1.1, UP);
  // Radarkuppel auf dem Plateau, drehendes Suchradar auf dem Dach der Radarkontrolle
  b.decor('dome', -41, 4.2, -39, { size: { x: 2.8, y: 0, z: 0 } });
  b.decor('radar', -24, 9.6, -41, { size: { x: 4, y: 4, z: 4 } });
  b.decor('situation', -24, UP + 2.05, -47.98, { yaw: 0 });
  // Landeplatz mit abgestelltem Rettungshubschrauber, Wegweiser an der Gabelung, Iglu
  b.decor('helipad', -51.4, 0, 39.6, { size: { x: 5.9, y: 0, z: 0 } });
  b.decor('vehicle', -51.4, 0, 39.2, { yaw: 0, text: 'parked' });
  b.decor('signpost', -28.4, 0, 40.2, { yaw: 0 });
  b.decor('igloo', -20.6, 0, 35, { yaw: -Math.PI / 2 });
  b.decor('antenna', 0, 10, 30);
  b.decor('antenna', 50, 8, -50);
  for (const [x, z] of [
    [-57, 45.4],
    [-52, 0],
    [-36, -34],
    [0, 20],
    [0, -20],
    [10, -54],
    [-20, -54],
  ])
    b.decor('lamp', x, 0, z, { color: 0xbfe0ff });
  for (const [x, z, s] of [
    [-57, 20, 2],
    [-45, -6, 1.6],
    [15, -22, 1.8],
    [-15, 22, 2.2],
    [26, -51, 2],
    [-31, 57, 2.4],
  ])
    b.decor('snowbank', x, 0, z, { size: { x: s * 1.8, y: s * 0.45, z: s } });
  for (const [x, z] of [
    [-56.6, 51],
    [-56.6, 31.4],
    [14, -40],
    [-24, -56],
    [-45.4, 13],
    [12.6, 20.6],
  ])
    b.decor('pine', x, 0, z, { size: { x: 1, y: 7, z: 1 } });
  // Nachschub: Stapler und Ladung im Hangar, Lkw an der Ringstraße, Paletten am Landeplatz
  b.decor('forklift', 44, 0, -36.6, { yaw: 0 });
  b.decor('pallet_load', 47, 0, -38.8, { yaw: 0 });
  b.decor('pallets', 48.8, 0, -39, { yaw: 0 });
  b.decor('boxtruck', 20.4, 0, -56.3, { yaw: Math.PI / 2 });
  b.decor('pallet_load', -31.2, 0, 46.6, { yaw: 0 });
  b.decor('palletjack', -10.4, 0, -21.2, { yaw: Math.PI / 2 });
  for (let x = -12; x <= 42; x += 9) b.light(x, 2.9, 44, 0xbfd9ff, 5, 10, true);
  b.light(-22, 3.1, -26, 0xffa040, 5, 9, true);
  for (const [x, z] of [
    [32, 0],
    [46, 12],
    [40, 26],
    [46, -28],
  ])
    b.light(x, 4, z, 0xdff4ff, 7, 14, true);
  b.decor('pipe', 26, 3.8, -8, { to: { x: 54, y: 3.8, z: -8 } });
  // Müllcontainer an Wänden (Kollision = Modellmaße, siehe builder.ts)
  b.decor('dumpster', 12, 0, -57.4, { yaw: 0 });
  b.decor('dumpster', -31.4, 0, 54, { yaw: -Math.PI / 2 });
  // Straßenmobiliar an den Bordsteinkanten (Modelle von Poly Haven, Kollision in Modellgröße)
  b.parkVehicles();
  b.streetFurniture(['trashcan', 'utility_box', 'hydrant']);
  b.furnishInteriors();
  return b.def;
}
