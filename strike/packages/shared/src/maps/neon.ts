import { MapBuilder, type Area } from './builder';

/**
 * NEON DISTRICT – asiatisch inspirierte Großstadt bei Nacht. A-Platz auf einer erhöhten Dachterrasse
 * (über Treppen und eine Skybridge erreichbar), B-Platz im niedrigen Parkdeck (Innenraum, Säulen).
 * Überdachte Arkade als Hauptweg nach A, Hinterhof und Garageneinfahrt nach B.
 */
export function buildNeonDistrict() {
  const b = new MapBuilder({ id: 'neon', name: 'NEON DISTRICT', subtitle: 'Großstadt bei Nacht', mode: 'bomb', theme: 'neon', half: 64 });
  const areas: Area[] = [
    { x0: -14, z0: 46, x1: 14, z1: 60, mat: 'tile' }, // T-Spawn Nachtmarkt
    { x0: 14, z0: 40, x1: 36, z1: 52, mat: 'asphalt' }, // Main Street
    { x0: 36, z0: -10, x1: 48, z1: 52, roof: 4.6, roofMat: 'concrete_dark', mat: 'tile' }, // Arkade
    { x0: 36, z0: -16, x1: 48, z1: -10, mat: 'tile' }, // Treppenhof
    { x0: 26, z0: -44, x1: 56, z1: -16, y: 3, mat: 'concrete' }, // A Dachterrasse
    { x0: -6, z0: -30, x1: 6, z1: 46, mat: 'asphalt' }, // Mid-Gasse
    { x0: 6, z0: -28, x1: 26, z1: -22, y: 3, mat: 'metal_grate' }, // Skybridge
    { x0: 6, z0: -22, x1: 12, z1: -16, mat: 'asphalt' }, // Skybridge-Treppe (Fuß)
    { x0: -30, z0: 40, x1: -14, z1: 52, mat: 'asphalt' }, // Hintergasse
    { x0: -44, z0: 8, x1: -30, z1: 52, mat: 'concrete_dark' }, // Hinterhof
    { x0: -44, z0: -14, x1: -30, z1: 8, mat: 'asphalt' }, // Garageneinfahrt
    { x0: -56, z0: -44, x1: -30, z1: -14, roof: 3.6, roofMat: 'concrete', mat: 'concrete' }, // B Parkdeck
    { x0: -30, z0: -24, x1: -6, z1: -18, roof: 3.2, roofMat: 'concrete_dark', mat: 'tile' }, // Nudelküche
    { x0: -14, z0: -60, x1: 14, z1: -46, mat: 'tile' }, // CT-Spawn Metro-Platz
    { x0: 14, z0: -56, x1: 44, z1: -44, mat: 'asphalt' }, // CT → A
    { x0: -36, z0: -56, x1: -14, z1: -44, mat: 'asphalt' }, // CT → B
    { x0: -6, z0: -46, x1: 6, z1: -30, mat: 'asphalt' }, // CT-Mid
  ];
  b.layout(areas, { mats: ['concrete', 'brick', 'concrete_dark', 'plaster'], hMin: 14, hMax: 30, trim: 'metal_dark', sidewalk: { mat: 'pavement', curb: 'concrete' } }, 'asphalt');

  // Treppen zur Dachterrasse (y=3)
  b.stairs(38, -16, 46, -10, 0, 3, 'z', -1, 'concrete', 10); // aus dem Treppenhof
  b.stairs(36, -50, 44, -44, 0, 3, 'z', 1, 'concrete', 10); // von CT
  b.stairs(6, -22, 12, -16, 0, 3, 'z', -1, 'metal', 10); // Mid → Skybridge
  // Geländer Skybridge (niedrig, durchschießbar)
  b.box(6, 3, -28.1, 26, 4.05, -27.95, 'metal_grate', { shootThrough: true });
  b.box(12, 3, -22.05, 26, 4.05, -21.9, 'metal_grate', { shootThrough: true });
  // A-Terrasse Deckung
  b.block(32, -36, 34, -30, 1.2, 'concrete', 3);
  b.crateStack(44, -26, 1.3, 2);
  b.block(50, -40, 53, -37, 1.6, 'metal', 3);
  b.block(38, -42, 40, -40, 2.2, 'metal_dark', 3); // Lüftungsblock
  b.crate(52, -20, 1.2, 3);
  // B Parkdeck: Säulen, Autos (als Blöcke)
  for (const [x, z] of [
    [-50, -38],
    [-42, -38],
    [-50, -26],
    [-42, -26],
    [-36, -32],
  ])
    b.block(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 3.6, 'concrete', 0, { style: 'pillar' });
  b.block(-54, -34, -52, -30, 1.4, 'metal', 0); // Auto
  b.block(-46, -20, -42, -18, 1.4, 'metal_dark', 0); // Auto
  b.crateStack(-38, -42, 1.2, 1);
  // Hinterhof
  b.crateStack(-40, 30, 1.3, 2);
  b.barrels(-33, 16);
  b.block(-44, 44, -40, 46, 1.1, 'metal'); // Generator
  // Mid & Arkade
  b.crateStack(4, 12, 1.2, 2);
  b.barrels(-4, -8);
  b.crate(46, 28, 1.2);
  b.crate(38, 8, 1.1);
  b.crateStack(-10, 54, 1.2, 1);
  b.crateStack(10, -52, 1.2, 2);

  b.spawnGrid(1, 0, 53, 0, 5, 2, 1.8);
  b.spawnGrid(2, 0, -53, Math.PI, 5, 2, 1.8);
  b.def.botHold = 0;
  b.site('A', 30, -42, 54, -18, 3);
  b.site('B', -54, -42, -36, -16, 0);
  b.buyzone(1, -14, 46, 14, 60);
  b.buyzone(2, -14, -60, 14, -46);
  b.callout('Nachtmarkt', -14, 46, 14, 60);
  b.callout('Metro-Platz', -14, -60, 14, -46);
  b.callout('Arkade', 36, -10, 48, 52);
  b.callout('Dachterrasse', 26, -44, 56, -16, 3);
  b.callout('Skybridge', 6, -28, 26, -22, 3);
  b.callout('Mid-Gasse', -6, -30, 6, 46);
  b.callout('Hinterhof', -44, 8, -30, 52);
  b.callout('Parkdeck', -56, -44, -30, -14);
  b.callout('Nudelküche', -30, -24, -6, -18);

  // Neon-Schilder (fiktive Schriftzeichen/Marken)
  const signs: [number, number, number, number, number, string][] = [
    [35.8, 3.4, 20, Math.PI / 2, 0xff2fa0, 'KAZE'],
    [48.2, 3.4, 4, -Math.PI / 2, 0x29e6ff, 'NOODLE 24'],
    [48.2, 3.4, 36, -Math.PI / 2, 0xffb02e, 'HOTEL ARA'],
    [-6.2, 5.5, 30, Math.PI / 2, 0x29e6ff, '電脳'],
    [6.2, 6.5, 10, -Math.PI / 2, 0xff2fa0, 'SAKU BAR'],
    [-6.2, 4.5, -6, Math.PI / 2, 0xffb02e, 'RAMEN'],
    [-30.2, 4.2, 30, -Math.PI / 2, 0xff2fa0, 'KARAOKE'],
    [0, 7, 59.8, Math.PI, 0x29e6ff, 'NIGHT MARKET'],
    [0, 7, -59.8, 0, 0xff2fa0, 'METRO 7'],
    [26.2, 8, -30, Math.PI / 2, 0x7cff6b, 'NEXUS'],
  ];
  for (const [x, y, z, yaw, color, text] of signs) b.decor('neon_sign', x, y, z, { yaw, color, text });
  for (let z = -8; z <= 50; z += 8) {
    b.decor('lantern', 42, 4.1, z, { color: 0xff4a3a });
    b.light(42, 3.8, z, z % 16 === 0 ? 0xff2fa0 : 0x29e6ff, 4, 9, z % 16 === 0);
  }
  for (const [x, z, c] of [
    [0, 40, 0xff2fa0],
    [0, 20, 0x29e6ff],
    [0, 0, 0xffb02e],
    [0, -20, 0x29e6ff],
    [-37, 30, 0xff2fa0],
    [-37, 0, 0x7cff6b],
    [40, -30, 0x29e6ff],
    [0, -53, 0xffffff],
    [0, 53, 0xffb02e],
  ] as [number, number, number][])
    b.light(x, 4, z, c, 7, 16, true);
  for (const [x, z] of [
    [-50, -32],
    [-42, -32],
    [-48, -20],
  ])
    b.light(x, 3.3, z, 0xcfe8ff, 5, 10, true);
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
  b.decor('ac_unit', -6, 2.6, 16, { yaw: Math.PI / 2 });
  b.decor('ac_unit', -30, 3.2, 40, { yaw: -Math.PI / 2 });
  b.decor('antenna', 20, 22, 0);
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
