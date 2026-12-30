import type { DecorKind } from '../world/types';
import { MapBuilder, type Area } from './builder';

/**
 * NEON DISTRICT – asiatisch inspirierte Großstadt bei Nacht, auf zwei Ebenen. Süden = Angreifer, Norden = Verteidiger.
 *
 * A (Dachterrasse, oben): Arkade und Treppenhof · Hotel (Obergeschoss Ost) · Skybridge von der Mitte bzw. aus dem Karaoke.
 * B (Parkhaus, unten): Hinterhof und Garageneinfahrt · Spielhalle und Karaoke (Obergeschoss West, endet auf einem Steg über B) ·
 * Nudelküche. Zwei Brücken über die Mid-Gasse verbinden Ost und West auf der oberen Ebene.
 */
const UP = 4; // Fußboden der oberen Ebene (Dachterrasse, Hotel, Karaoke, Parkdeck)
const ROOM = 3.4; // Raumhöhe oben

export function buildNeonDistrict() {
  const b = new MapBuilder({ id: 'neon', name: 'NEON DISTRICT', subtitle: 'Großstadt bei Nacht', mode: 'bomb', theme: 'neon', half: 64 });
  const upper = (x0: number, z0: number, x1: number, z1: number, base: Area['base'] = 'concrete', mat: Area['mat'] = 'tile'): Area => ({ x0, z0, x1, z1, y: UP, roof: ROOM, mat, base, roofMat: 'concrete', rise: 5 });
  const areas: Area[] = [
    { x0: -14, z0: 46, x1: 14, z1: 60, mat: 'tile' }, // T-Spawn Nachtmarkt
    { x0: 14, z0: 40, x1: 36, z1: 52, mat: 'asphalt' }, // Main Street
    { x0: 36, z0: -10, x1: 48, z1: 52, roof: 4.6, roofMat: 'concrete', mat: 'tile' }, // Arkade
    { x0: 36, z0: -16, x1: 48, z1: -10, mat: 'tile' }, // Treppenhof
    { x0: 26, z0: -44, x1: 56, z1: -16, y: UP, mat: 'concrete' }, // A Dachterrasse
    { x0: -6, z0: -30, x1: 6, z1: 46, mat: 'asphalt' }, // Mid-Gasse
    { x0: 6, z0: -26, x1: 26, z1: -20, y: UP, mat: 'metal_grate' }, // Skybridge
    { x0: 6, z0: -20, x1: 12, z1: -8, mat: 'asphalt' }, // Skybridge-Treppe (Fuß)
    { x0: -30, z0: 40, x1: -14, z1: 52, mat: 'asphalt' }, // Hintergasse
    { x0: -44, z0: 8, x1: -30, z1: 52, mat: 'concrete_dark' }, // Hinterhof
    { x0: -44, z0: -14, x1: -30, z1: 8, mat: 'asphalt' }, // Garageneinfahrt
    { x0: -56, z0: -44, x1: -30, z1: -14, roof: UP + ROOM, roofMat: 'concrete', mat: 'concrete', rise: 5 }, // B Parkhaus
    { x0: -30, z0: -24, x1: -6, z1: -18, roof: UP + ROOM, roofMat: 'concrete', mat: 'tile', rise: 5 }, // Nudelküche, darüber Karaoke
    { x0: -14, z0: -60, x1: 14, z1: -46, mat: 'tile' }, // CT-Spawn Metro-Platz
    { x0: 14, z0: -56, x1: 44, z1: -44, mat: 'asphalt' }, // CT → A
    { x0: -36, z0: -56, x1: -14, z1: -44, mat: 'asphalt' }, // CT → B
    { x0: -6, z0: -46, x1: 6, z1: -30, mat: 'asphalt' }, // CT-Mid
    // Spielhalle zwischen Hinterhof und Mid-Gasse (zweigeschossig), Flur zum Karaoke
    { x0: -30, z0: 12, x1: -6, z1: 30, roof: UP + ROOM, roofMat: 'concrete', mat: 'tile', rise: 5 },
    { ...upper(-24, -18, -18, 12, 'plaster', 'wood'), smooth: true },
    // Hotel (Obergeschoss Ost)
    { x0: 18, z0: 30, x1: 22, z1: 40, roof: UP + ROOM, roofMat: 'concrete', mat: 'tile', rise: 5 },
    { ...upper(14, 14, 30, 30, 'plaster', 'wood'), smooth: true },
    { ...upper(6, 16, 14, 28, 'plaster_white', 'wood'), smooth: true },
    { ...upper(24, -4, 30, 14, 'plaster', 'wood'), smooth: true },
    { ...upper(20, -16, 34, -4, 'plaster_white', 'wood'), smooth: true },
  ];
  b.layout(areas, { mats: ['concrete', 'brick', 'concrete_dark', 'plaster'], hMin: 14, hMax: 30, trim: 'metal_dark', sidewalk: { mat: 'pavement', curb: 'concrete' } }, 'asphalt');

  // Treppen zur Dachterrasse
  b.stairs(38, -16, 46, -6, 0, UP, 'z', -1, 'concrete', 14); // aus dem Treppenhof
  b.stairs(36, -54, 44, -44, 0, UP, 'z', 1, 'concrete', 14); // von CT
  b.stairs(6, -20, 12, -10, 0, UP, 'z', -1, 'metal_dark', 14); // Mid → Skybridge
  // Geländer Skybridge (niedrig, durchschießbar)
  b.box(6, UP, -26.1, 26, UP + 1.05, -25.95, 'metal_grate', { shootThrough: true });
  b.box(12, UP, -20.05, 26, UP + 1.05, -19.9, 'metal_grate', { shootThrough: true });
  // Skybridge führt über die Mid-Gasse weiter ins Karaoke
  b.deck(-6, -24, 6, -20, UP, 'metal_grate', 0.4, 'metal_dark');
  b.parapet('x', -6, 6, -23.91, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.parapet('x', -6, 6, -20.09, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  // A-Terrasse Deckung
  b.block(32, -36, 34, -30, 1.2, 'concrete', UP);
  b.crateStack(43.4, -24, 1.3, 2, UP);
  // Dachbar mit Vordach, Lounge und Pflanzkübeln
  b.block(51.8, -31, 52, -25, 2.9, 'wood', UP);
  b.block(48, -31.4, 52, -31, 2.9, 'wood', UP);
  b.block(48, -25, 52, -24.6, 2.9, 'wood', UP);
  b.block(47.4, -31.6, 52, -24.4, 0.15, 'metal_dark', UP + 2.9);
  // Lüftungsgeräte und Technikaufbau
  b.block(27, -38.6, 30, -36.6, 1.5, 'metal_dark', UP);
  b.block(27, -35.4, 30, -33.4, 1.5, 'metal_dark', UP);
  b.block(33, -22.4, 36.6, -20.6, 1.1, 'concrete', UP); // Pflanztrog
  b.block(44, -34, 45.8, -30.4, 1.1, 'concrete', UP); // Pflanztrog
  b.block(50, -40, 53, -37, 1.6, 'metal_dark', UP);
  b.block(38, -42, 40, -40, 2.2, 'metal_dark', UP); // Lüftungsblock
  b.crate(52, -20, 1.2, UP);

  // Nudelküche (unten) und Karaoke (oben)
  b.facadeWall('z', -24, -18, -6.15, UP - 0.35, 0.3, 'concrete', [{ from: -23, to: -19, top: 2.8 }], 0, 'metal_dark');
  b.facadeWall('z', -24, -18, -6.15, ROOM, 0.3, 'concrete', [{ from: -23.4, to: -20.6, top: 2.6 }], UP, 'metal_dark');
  b.facadeWall('z', -24, -18, -29.85, UP - 0.35, 0.3, 'concrete', [{ from: -23, to: -19, top: 2.8 }], 0, 'metal_dark');
  b.facadeWall('z', -24, -18, -29.85, ROOM, 0.3, 'concrete', [{ from: -23.4, to: -21.4, top: 2.6 }, { from: -20.6, to: -19, bottom: 1.05, top: 2.4 }], UP, 'metal_dark');
  b.deck(-30, -24, -6, -18, UP, 'tile', 0.35, 'concrete_dark');
  b.facadeWall('x', -24, -18, -17.85, ROOM, 0.3, 'plaster', [{ from: -22.2, to: -20, top: 2.5 }], UP, 'metal_dark');
  b.block(-13.2, -24, -12.9, -21.8, ROOM, 'plaster', UP); // Trennwände der Kabinen
  b.block(-17.2, -20.2, -16.9, -18, ROOM, 'plaster', UP);

  // Spielhalle: Eingänge vom Hinterhof und von der Mid-Gasse, Empore im Norden und Osten
  b.facadeWall('z', 12, 30, -29.85, UP + ROOM, 0.3, 'concrete', [{ from: 26.6, to: 29.2, top: 2.8 }], 0, 'metal_dark');
  b.facadeWall('z', 12, 30, -6.15, UP - 0.35, 0.3, 'concrete', [{ from: 25, to: 28, top: 2.8 }], 0, 'metal_dark');
  b.facadeWall('z', 12, 30, -6.15, ROOM + 0.35, 0.3, 'concrete', [{ from: 19.6, to: 22.4, bottom: 0.35, top: 2.95 }], UP - 0.35, 'metal_dark');
  b.deck(-30, 12, -6, 16, UP, 'tile', 0.35, 'concrete_dark');
  b.deck(-10, 16, -6, 24, UP, 'tile', 0.35, 'concrete_dark');
  b.stairs(-29.7, 16, -26.7, 25.6, 0, UP, 'z', -1, 'concrete_dark', 14);
  b.parapet('x', -26.6, -10, 15.91, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.parapet('z', 16, 24, -9.91, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.parapet('x', -10, -6.3, 23.91, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.parapet('z', 16, 20.4, -26.65, UP - 0.4, 'metal_dark', 'metal_dark', 1.1, 0.1);
  for (const x of [-20, -14.5]) b.block(x - 0.15, 15.6, x + 0.15, 15.95, UP - 0.35, 'metal_dark');
  b.facadeWall('x', -24, -18, 11.85, ROOM, 0.3, 'plaster', [{ from: -22.2, to: -20, top: 2.5 }], UP, 'metal_dark');
  // Brücke zwischen Spielhalle und Hotel
  b.deck(-6, 19, 6, 23, UP, 'metal_grate', 0.4, 'metal_dark');
  b.parapet('x', -6, 6, 19.09, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.parapet('x', -6, 6, 22.91, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.block(-6, 19, 6, 23, 0.25, 'metal_dark', UP + 3); // Vordach
  for (const x of [-3, 3]) for (const z of [19.1, 22.7]) b.block(x - 0.1, z, x + 0.1, z + 0.2, 3, 'metal_dark', UP);

  // Hotel: Eingang an der Main Street, Lobby, Zimmer zur Gasse, Flur, Suite an der Dachterrasse
  b.facadeWall('x', 18, 22, 39.8, UP + ROOM, 0.4, 'plaster', [{ from: 18.7, to: 21.3, top: 2.8 }], 0, 'metal_dark');
  b.stairs(18, 30, 22, 39.4, 0, UP, 'z', -1, 'concrete', 14);
  b.facadeWall('z', 16, 28, 13.85, ROOM, 0.3, 'plaster', [{ from: 20, to: 22.2, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('z', 16, 28, 6.15, ROOM, 0.3, 'plaster_white', [
    { from: 17, to: 18.6, bottom: 1.05, top: 2.4 },
    { from: 19.8, to: 22.2, top: 2.6 },
    { from: 24.4, to: 26.6, bottom: 1.05, top: 2.4 },
  ], UP, 'metal_dark');
  b.facadeWall('x', 24, 30, 13.85, ROOM, 0.3, 'plaster', [{ from: 25.6, to: 27.9, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', 24, 30, -4.15, ROOM, 0.3, 'plaster_white', [{ from: 26, to: 28.2, top: 2.5 }], UP, 'metal_dark');
  b.facadeWall('x', 26, 34, -15.85, ROOM, 0.3, 'plaster_white', [
    { from: 26.7, to: 28.2, bottom: 1.05, top: 2.4 },
    { from: 29, to: 31.4, top: 2.6 },
    { from: 32.2, to: 33.6, bottom: 1.05, top: 2.4 },
  ], UP, 'metal_dark');
  for (const [x, z] of [[18, 18], [26, 18], [18, 26], [26, 26]]) b.block(x - 0.3, z - 0.3, x + 0.3, z + 0.3, ROOM, 'concrete_dark', UP);

  // Parkhaus: oberes Deck im Westen mit Rampe, Steg zum Karaoke
  b.wallX(-44, -30, -14.1, UP + ROOM, 0.4, 'concrete', [{ from: -43, to: -31, top: 3.8 }]);
  b.deck(-56, -44, -46, -23, UP, 'concrete', 0.35, 'concrete_dark');
  b.ramp(-56, -23, -51.2, -14.4, 0, UP, 'z', -1, 'concrete');
  b.parapet('z', -43.9, -24, -46.09, UP, 'concrete', 'metal_dark', 1, 0.18);
  b.parapet('x', -51.2, -46, -23.09, UP, 'concrete', 'metal_dark', 1, 0.18);
  b.deck(-46, -24, -30, -21, UP, 'metal_grate', 0.3, 'metal_dark');
  b.parapet('x', -46, -30.1, -21.09, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.parapet('x', -46, -41, -23.91, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  b.parapet('x', -38.6, -30.1, -23.91, UP, 'metal_dark', 'metal_dark', 1, 0.1);
  for (const [x, z] of [
    [-41.5, -38],
    [-36, -32],
    [-41.5, -28],
  ])
    b.block(x - 0.6, z - 0.6, x + 0.6, z + 0.6, UP + ROOM, 'concrete', 0, { style: 'pillar' });
  for (const [x, z] of [
    [-46.7, -40],
    [-46.7, -30],
    [-52, -35],
  ])
    b.block(x - 0.45, z - 0.45, x + 0.45, z + 0.45, UP - 0.35, 'concrete', 0, { style: 'pillar' });
  b.decor('covered_car', -54, 0, -30, { yaw: 0 });
  b.decor('covered_car', -42, 0, -17.6, { yaw: Math.PI / 2 });
  b.decor('covered_car', -54, UP, -38, { yaw: 0 });
  b.decor('tyres', -47, UP, -42.8, { yaw: 0 });
  b.crateStack(-37, -42, 1.2, 2);
  b.crate(-49, -26, 1.2);
  // Lichtschalter fürs ganze Parkhaus an allen drei Eingängen (sim/controls.ts)
  b.def.darks = [
    {
      id: 'garage',
      name: 'Licht im Parkhaus',
      zone: { min: { x: -56, y: 0, z: -44 }, max: { x: -30, y: UP + ROOM, z: -14.1 } },
      switches: [
        { pos: { x: -44.5, y: 1.3, z: -14.05 }, yaw: Math.PI },
        { pos: { x: -39.6, y: 1.3, z: -43.95 }, yaw: 0 },
        { pos: { x: -30.05, y: 1.3, z: -26 }, yaw: -Math.PI / 2 },
      ],
      lamps: [
        [-44.5, 3.35, -14.05, Math.PI],
        [-30.05, 2.85, -28.4, -Math.PI / 2],
        [-30.05, 2.85, -38, -Math.PI / 2],
        [-55.95, 2.85, -27, Math.PI / 2],
        [-55.95, 2.85, -40, Math.PI / 2],
        [-42.5, 2.85, -43.95, 0],
        [-55.95, 6.6, -32, Math.PI / 2],
        [-55.95, 6.6, -17, Math.PI / 2],
        [-50, 6.6, -43.95, 0],
        [-44, 6.6, -14.35, Math.PI],
        [-34, 6.6, -14.35, Math.PI],
      ].map(([x, y, z, yaw]) => ({ pos: { x, y, z }, yaw })),
    },
  ];
  // Hinterhof
  b.crateStack(-40, 30, 1.3, 2);
  b.barrels(-33, 16);
  b.block(-44, 44, -40, 46, 1.1, 'metal'); // Generator
  // Mid & Arkade
  b.crateStack(4, 12, 1.2, 2);
  b.barrels(-4, -12);
  // Kioske und Sichtschutz: die Gasse ist nicht mehr von Spawn zu Spawn einsehbar
  b.block(-6, 1, -1.2, 4, 2.7, 'metal_dark', 0, { style: 'kiosk' });
  b.block(1.4, -6, 6, -3.2, 2.7, 'metal_dark', 0, { style: 'kiosk' });
  b.block(-2.6, -36.4, 2.6, -35.8, 2.6, 'concrete');
  b.crate(45.4, 27, 1.2);
  b.crate(38, 8, 1.1);
  b.crateStack(-10, 54, 1.2, 1);
  b.crateStack(10, -52, 1.2, 2);

  b.spawnGrid(1, 0, 53, 0, 5, 2, 1.8);
  b.spawnGrid(2, 0, -53, Math.PI, 5, 2, 1.8);
  b.def.botHold = 0.03;
  b.attackVia(1, [-21, UP, 14], [-21, UP, -3], [-28, UP, -22.4], [-40, UP, -22.4]); // Spielhalle → Karaoke → Steg über B
  b.site('A', 30, -42, 54, -18, UP);
  b.site('B', -54, -42, -36, -16, 0);
  b.buyzone(1, -14, 46, 14, 60);
  b.buyzone(2, -14, -60, 14, -46);
  // Obere Orte zuerst (gleiche Grundfläche wie die Wege darunter)
  b.callout('Dachbar', 46.6, -31.4, 52, -24.6, UP);
  b.callout('Dachterrasse', 26, -44, 56, -16, UP);
  b.callout('Suite', 20, -16, 34, -4, UP, 3);
  b.callout('Hotel', 6, -4, 30, 40, UP, 3);
  b.callout('Hotelbrücke', -6, 19, 6, 23, UP, 3);
  b.callout('Himmelsbrücke', -6, -26, 26, -10, UP, 3);
  b.callout('Karaoke', -30, -24, -6, -18, UP, 3);
  b.callout('Flur West', -24, -18, -18, 12, UP, 3);
  b.callout('Empore', -30, 12, -6, 26, UP, 3);
  b.callout('Oberes Parkdeck', -56, -44, -46, -16, UP, 3);
  b.callout('Steg', -46, -24, -30, -21, UP, 3);
  b.callout('Schrein', -44, 35, -36, 42);
  b.callout('Winkekatze', 43, 47, 48, 52);
  b.callout('Nachtmarkt', -14, 46, 14, 60);
  b.callout('Metro-Platz', -14, -60, 14, -46);
  b.callout('Arkade', 36, -10, 48, 52);
  b.callout('Mittelgasse', -6, -30, 6, 46);
  b.callout('Hinterhof', -44, 8, -30, 52);
  b.callout('Einfahrt', -44, -14, -30, 8);
  b.callout('Spielhalle', -30, 12, -6, 30);
  b.callout('Hotel-Eingang', 18, 30, 22, 40);
  b.callout('Hauptstraße', 14, 40, 36, 52);
  b.callout('Hintergasse', -30, 40, -14, 52);
  b.callout('Treppenhof', 36, -16, 48, -10);
  b.callout('Brückentreppe', 6, -20, 12, -8);
  b.callout('AEGIS-Mitte', -6, -46, 6, -30);
  b.callout('AEGIS nach A', 14, -56, 44, -44);
  b.callout('AEGIS nach B', -36, -56, -14, -44);
  b.callout('Parkdeck', -56, -44, -30, -14);
  b.callout('Ramen-Bar', -30, -24, -6, -18);

  // Neon-Schilder (fiktive Schriftzeichen/Marken)
  const signs: [number, number, number, number, number, string][] = [
    [35.8, 3.4, 20, Math.PI / 2, 0xff2fa0, 'KAZE'],
    [48.2, 3.4, 4, -Math.PI / 2, 0x29e6ff, 'NOODLE 24'],
    [48.2, 3.4, 36, -Math.PI / 2, 0xffb02e, 'HOTEL ARA'],
    [47.3, UP + 3.55, -28, -Math.PI / 2, 0xff3fb4, 'WOLKE 12'],
    [41, 10.5, -43.8, 0, 0xff2fa0, 'ARA'],
    [-6.2, 5.5, 36, Math.PI / 2, 0x29e6ff, '電脳'],
    [6.2, 6.5, 10, -Math.PI / 2, 0xff2fa0, 'SAKU BAR'],
    [-6.2, 4.5, -6, Math.PI / 2, 0xffb02e, 'RAMEN'],
    [-30.2, 4.4, 36, -Math.PI / 2, 0xff2fa0, 'KARAOKE'],
    [0, 7, 59.8, Math.PI, 0x29e6ff, 'NIGHT MARKET'],
    [0, 7, -59.8, 0, 0xff2fa0, 'METRO 7'],
    [26.2, 8, -30, Math.PI / 2, 0x7cff6b, 'NEXUS'],
  ];
  for (const [x, y, z, yaw, color, text] of signs) b.decor('neon_sign', x, y, z, { yaw, color, text, size: { x: 0.7 + 0.62 * [...text].reduce((n, c) => n + (c > '\u2e80' ? 1.5 : 1), 0), y: 1.1, z: 0.1 } });
  for (let z = -8; z <= 50; z += 8) {
    b.decor('lantern', 42, 4.1, z, { color: 0xff4a3a });
    b.light(42, 3.8, z, z % 16 === 0 ? 0xff2fa0 : 0x29e6ff, 4, 9, z % 16 === 0);
  }
  for (const [x, z, c, i] of [
    // blasser als die Schilder: Eine reine Schildfarbe direkt über nassem Asphalt sieht aus wie ein Wasserbecken
    [0, 40, 0xf490bc, 5.5],
    [0, 20, 0xb4d2dc, 3.4],
    [0, 0, 0xffc070, 6],
    [0, -20, 0xa6d6e2, 4.6],
    [-37, 30, 0xf490bc, 5.5],
    [-37, 0, 0xbfe0b4, 4.4],
    [0, -53, 0xffffff, 7],
    [0, 53, 0xffc070, 6],
  ] as [number, number, number, number][])
    b.light(x, 4, z, c, i, 16, true);
  for (const [x, z] of [
    [-50, -32],
    [-50, -40],
  ])
    b.light(x, 3.3, z, 0xcfe8ff, 5, 10, true);
  // Innenräume und obere Ebene
  for (const [x, y, z, c] of [
    [50, 6.7, -28, 0xff9a5a],
    [40.5, 7.8, -33.6, 0xffa040],
    [32, 7.6, -24, 0x29e6ff],
    [44, 7.8, -21, 0xffa040],
    [-39, 6.6, -34, 0xcfe8ff],
    [-38, 6.6, -18, 0xcfe8ff],
    [-51, 6.6, -30, 0xcfe8ff],
    [-51, 6.6, -40, 0xcfe8ff],
    [-26, 6.8, -21, 0xff2fa0],
    [-15, 6.8, -21, 0x29e6ff],
    [-9, 6.8, -21, 0xff2fa0],
    [-26, 3.2, -21, 0xffb36b],
    [-12, 3.2, -21, 0xffb36b],
    [-21, 6.8, -10, 0xffb36b],
    [-21, 6.8, 3, 0xffb36b],
    [-20, 6.6, 21, 0xb04aff],
    [-14, 6.6, 27, 0x29e6ff],
    [-22, 3.2, 14, 0xff2fa0],
    [-12, 3.2, 14, 0x29e6ff],
    [-8, 6.8, 20, 0xffb36b],
    [-17, 6.9, 14, 0xffb36b],
    [-26, 6.9, 14, 0xff2fa0],
    [22, 6.8, 22, 0xffc890],
    [18, 6.8, 28, 0xffc890],
    [20, 6.8, 35, 0xffc890],
    [10, 6.8, 22, 0xffb36b],
    [27, 6.8, 5, 0xffb36b],
    [27, 6.8, -10, 0xffc890],
    [0, 6.6, 21, 0xff2fa0],
  ] as [number, number, number, number][])
    b.light(x, y, z, c, 6, 10, true);
  // Einrichtung: Rücken zur Wand (Vorderseite lokal +z), Marktstände mit der Auslage zum Weg (lokal −z)
  const N = 0,
    S = Math.PI,
    W = Math.PI / 2,
    E = -Math.PI / 2;
  const put = (y: number, items: [DecorKind, number, number, number][]) => {
    for (const [kind, x, z, yaw] of items) b.decor(kind, x, y, z, { yaw });
  };
  const rug = (x: number, y: number, z: number, w: number, l: number, color: number, yaw = 0) => b.decor('rug', x, y, z, { yaw, size: { x: w, y: 0.012, z: l }, color });
  b.decor('stall', -42.9, 0.12, 32, { yaw: E, color: 0x2e6a8a });

  // --- Unverwechselbare Orte ---------------------------------------------------------------------------------------
  // Nachtmarkt: Tor zur Mid-Gasse, Garküchen, Lampionketten
  b.decor('marketgate', 0, 0, 45.2, { yaw: N });
  put(0.12, [
    ['yatai', -11, 46.95, N],
    ['yatai', -8, 59.05, S],
    ['yatai', 8.4, 59.05, S],
    ['yatai', 13.05, 55.6, E],
  ]);
  for (const z of [49.5, 53, 56.5]) b.decor('garland', -14, 5.7, z, { to: { x: 14, y: 5.7, z } });
  b.decor('garland', -6, 5.4, 41.5, { to: { x: 6, y: 5.4, z: 38.5 } });
  b.decor('garland', -6, 5.4, 34.5, { to: { x: 6, y: 5.4, z: 37.5 } });
  b.decor('tuktuk', 31, 0, 48.7, { yaw: E });
  // Schrein im Hinterhof: Torii, Steinlaternen, Wächterhunde vor dem Podest
  b.box(-44, 0, 36.2, -39.5, 0.24, 40.8, 'concrete');
  b.decor('shrine', -42.1, 0.24, 38.5, { yaw: W });
  b.decor('komainu', -40.1, 0.24, 36.8, { yaw: W });
  b.decor('komainu', -40.1, 0.24, 40.2, { yaw: W });
  b.decor('torii', -37.2, 0, 38.5, { yaw: W });
  put(0, [
    ['toro', -38.5, 36.2, N],
    ['toro', -38.5, 40.8, N],
    ['toro', -35.6, 36.6, N],
    ['toro', -35.6, 40.4, N],
  ]);
  b.light(-39.4, 2.6, 38.5, 0xffb060, 6, 9, true);
  // Metro: Vorhalle mit Sperren und Fahrkartenautomaten (letzter Zug ist weg, der Abgang geschlossen)
  b.box(-8.4, 0, -60, 8.4, 0.12, -56.8, 'tile');
  b.decor('metrohall', 0, 0.12, -58.4, { yaw: N });
  for (let i = 0; i < 5; i++) b.decor('turnstile', -1.7 + i * 0.86, 0.12, -58.2, { yaw: N });
  b.light(-5, 3.1, -58.3, 0xeaf2ff, 5, 8, true);
  b.light(5, 3.1, -58.3, 0xeaf2ff, 5, 8, true);
  // Ramen-Bar in der Nudelküche
  b.decor('ramenbar', -18, 0, -22.85, { yaw: N });
  b.light(-18, 2.1, -21.6, 0xffa050, 6, 8, true);
  // Dachbar: Tresen, Barregal
  b.decor('barcounter', 48.4, UP, -28.88, { yaw: W });
  b.decor('backbar', 51.56, UP, -28.6, { yaw: E });
  // Winkekatze an der Ecke Arkade/Main Street
  b.box(45.4, 0, 48.8, 48, 0.62, 51.8, 'wood', { style: 'proxy' }); // Podest, places.ts zeichnet es
  b.decor('maneki', 46.7, 0.62, 50.3, { yaw: E });
  b.light(45.2, 3.6, 50.3, 0xffd080, 5, 8, true);
  // Läden in der Arkade
  b.decor('shop_flowers', 36.3, 0, 13.6, { yaw: W });
  b.decor('shop_records', 36.3, 0, 27, { yaw: W });
  b.decor('shop_laundry', 47.7, 0, 11.6, { yaw: E });
  b.decor('shop_pharmacy', 47.7, 0, 44, { yaw: E });
  for (const z of [16.2, 17.3, 18.4]) b.decor('claw', 47.42, 0, z, { yaw: E });
  // Roller
  b.decor('scooter', -31.2, 0.12, 21, { yaw: E });
  b.decor('scooter', -31.2, 0.12, 22, { yaw: E });
  b.decor('scooter', -24.2, 0.12, 50.9, { yaw: S });
  // Spielhalle: Automatenreihen
  for (let i = 0; i < 6; i++) b.decor('arcade', -24 + i * 1.0, 0, 29.4, { yaw: S });
  for (let i = 0; i < 5; i++) {
    b.decor('arcade', -20 + i * 1.0, 0, 21.4, { yaw: N });
    b.decor('arcade', -20 + i * 1.0, 0, 20.5, { yaw: S });
  }
  for (let i = 0; i < 4; i++) b.decor('arcade', -23 + i * 1.0, 0, 12.6, { yaw: N });
  put(0, [
    ['vending', -10.6, 12.6, N],
    ['vending', -9.5, 12.6, N],
    // Nudelküche
    ['vending', -8, -18.6, S],
    ['vending', 47.4, 20, E],
    ['vending', 47.4, 21.1, E],
    ['vending', 36.6, -4, W],
  ]);
  put(0.12, [
    ['vending', -5.6, 41, W],
    ['vending', 5.6, 35, E],
    ['vending', 5.6, 33.9, E],
  ]);
  put(UP, [
    // Karaoke
    ['sofa', -10, -18.6, S],
    ['coffeetable', -10, -20, W],
    ['sofa', -27, -18.6, S],
    ['coffeetable', -27, -20, W],
    ['sofa', -15.5, -23.4, N],
    ['vending', -24.6, -23.6, N],
    // Flur West und Empore
    ['bench', -23.5, -8, W],
    ['cabinet', -18.4, 4, E],
    ['arcade', -9.4, 12.6, N],
    ['arcade', -8.4, 12.6, N],
    ['vending', -14, 12.6, N],
    // Hotel: Lobby, Zimmer, Flur, Suite
    ['desk', 22, 14.6, N],
    ['cabinet', 18.6, 14.5, N],
    ['sofa', 29.4, 20, E],
    ['sofa', 29.4, 24, E],
    ['coffeetable', 27.9, 22, N],
    ['armchair', 15.2, 25.4, W],
    ['armchair', 15.2, 27.2, W],
    ['bench', 26.4, 29.4, S],
    ['daybed', 10, 27.3, S],
    ['cabinet', 11.4, 16.5, N],
    ['bench', 24.6, 6, W],
    ['cabinet', 29.6, 0, E],
    ['daybed', 21.2, -8, W],
    ['sofa', 33.4, -9, E],
    ['coffeetable', 31.9, -9, N],
    ['table_round', 22, -14.6, N],
    ['stool', 23, -14.6, N],
  ]);
  // Dachterrasse
  put(UP, [
    ['sofa', 40.4, -36, N],
    ['sofa', 40.4, -31.6, S],
    ['coffeetable', 40.4, -33.8, W],
    ['planter', 38.4, -36, N],
    ['planter', 42.6, -36, N],
    ['planter', 27.4, -17.1, N],
    ['planter', 34.6, -17.1, N],
    ['planter', 47.2, -17, N],
    ['planter', 54.8, -33, W],
    ['table_round', 54, -34.4, N],
    ['stool', 54, -35.4, N],
  ]);
  for (const [x, z] of [
    [41, -34],
    [47, -34],
    [41, -27],
    [47, -27],
  ])
    b.decor('lantern', x, UP + 4.3, z, { color: 0xffa040 });
  b.decor('cable', 34, UP + 5, -34, { to: { x: 56, y: UP + 5, z: -34 } });
  b.decor('cable', 34, UP + 5, -27, { to: { x: 56, y: UP + 5, z: -27 } });
  rug(22, UP, 22, 4, 6, 0x5a2238, W);
  rug(10, UP, 21, 2.6, 5, 0x2f5568, W);
  rug(27, UP, 5, 1.8, 8, 0x5a2238);
  rug(27.5, UP, -10, 3, 4.6, 0x2f5568, W);
  rug(-21, UP, -3, 1.8, 9, 0x5a2238);
  b.crate(20.6, 24.4, 1.1, UP);
  b.crate(29.2, 10.6, 1.1, UP);
  b.crate(-23.2, 10.4, 1.1, UP);
  b.crate(-6.9, 17, 1, UP);
  for (const [x, z] of [
    [2, 34],
    [-3, 4],
    [20, 46],
    [-38, 20],
    [30, -50],
  ])
    b.decor('puddle', x, 0.015, z, { size: { x: 3, y: 0, z: 2 } });
  b.decor('cable', -6, 9, 20, { to: { x: 6, y: 9.5, z: 22 } });
  b.decor('cable', -6, 11, -2, { to: { x: 6, y: 10, z: 0 } });
  b.decor('cable', 14, 8, 41, { to: { x: 14, y: 9, z: 51 } });
  b.decor('ac_unit', 6, 3.5, 30, { yaw: -Math.PI / 2 });
  b.decor('ac_unit', -6, 2.6, 39, { yaw: Math.PI / 2 });
  b.decor('ac_unit', -30, 3.2, 40, { yaw: -Math.PI / 2 });
  b.decor('antenna', 20, 22, 0);
  // Kirschbäume an den beiden Plätzen und auf dem Dach
  for (const [x, y, z] of [
    [-9.6, 0.12, -57.6],
    [11.2, 0.12, -57.2],
    [-12.6, 0.12, 57.4],
    [11.6, 0.12, 51.6],
    [-32.4, 0.12, 43.4],
    [-42.6, 0.12, 42.4],
    [17.4, 0.12, 50.4],
    [29.2, UP + 0.5, -41],
    [53, UP + 0.5, -41],
  ]) {
    // auf dem Dach in gemauerten Beeten
    if (y > 1) b.box(x - 0.9, UP, z - 0.9, x + 0.9, UP + 0.5, z + 0.9, 'concrete');
    b.decor('sakura', x, y, z, { size: { x: 1, y: 6 + ((x * x + z * z) % 1), z: 1 } });
  }
  // Müllcontainer an Wänden (Kollision = Modellmaße, siehe builder.ts)
  b.decor('dumpster', -43.4, 0, 22, { yaw: Math.PI / 2 });
  b.decor('dumpster', 24, 0, 51.4, { yaw: Math.PI });
  b.decor('dumpster', -26, 0, -55.4, { yaw: 0 });
  // Straßenmobiliar an den Bordsteinkanten (Modelle von Poly Haven, Kollision in Modellgröße)
  b.parkVehicles();
  b.streetFurniture(['trashcan', 'utility_box', 'hydrant', 'planter']);
  b.furnishInteriors();
  return b.def;
}
