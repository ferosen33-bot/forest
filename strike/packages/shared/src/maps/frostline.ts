import { MapBuilder, type Area } from './builder';

/**
 * FROSTLINE – verschneite Forschungs- und Militäranlage. A-Platz auf einem Radarplateau (außen, erhöht),
 * B-Platz im Labor (Innenraum). Langer Servicetunnel als Flanke, Generatorraum und Korridor aus dem Innenhof.
 */
export function buildFrostline() {
  const b = new MapBuilder({ id: 'frostline', name: 'FROSTLINE', subtitle: 'Arktische Forschungsanlage', mode: 'bomb', theme: 'arctic', half: 64 });
  const areas: Area[] = [
    { x0: -58, z0: 30, x1: -30, z1: 58, mat: 'snow' }, // T-Spawn Landeplatz
    { x0: -58, z0: -22, x1: -44, z1: 30, mat: 'snow' }, // Gratweg
    { x0: -54, z0: -50, x1: -28, z1: -22, y: 1.8, mat: 'concrete' }, // A Radarplateau
    { x0: -30, z0: 18, x1: -16, z1: 40, mat: 'snow' }, // T → Innenhof
    { x0: -16, z0: -24, x1: 16, z1: 24, mat: 'snow' }, // Innenhof (Mid)
    { x0: -28, z0: -32, x1: -16, z1: -20, roof: 4.4, roofMat: 'metal_dark', mat: 'metal_grate' }, // Generatorraum
    { x0: -30, z0: 40, x1: -16, z1: 48, mat: 'snow' }, // Tunnelzugang
    { x0: -16, z0: 40, x1: 46, z1: 48, roof: 3.2, roofMat: 'concrete_dark', mat: 'concrete' }, // Servicetunnel
    { x0: 34, z0: 20, x1: 46, z1: 40, roof: 4.2, roofMat: 'concrete_dark', mat: 'tile' }, // B-Lobby
    { x0: 26, z0: -8, x1: 54, z1: 20, roof: 4.6, roofMat: 'concrete', mat: 'tile' }, // B Labor
    { x0: 16, z0: -4, x1: 26, z1: 6, roof: 3.2, roofMat: 'concrete_dark', mat: 'concrete' }, // Korridor
    { x0: 28, z0: -58, x1: 56, z1: -40, mat: 'concrete' }, // CT-Spawn Kommandobunker-Vorplatz
    { x0: 40, z0: -40, x1: 52, z1: -8, roof: 6, roofMat: 'metal', mat: 'concrete_dark' }, // Hangar
    { x0: -32, z0: -58, x1: 28, z1: -50, mat: 'snow' }, // Ringstraße
    { x0: 8, z0: -50, x1: 20, z1: -24, mat: 'snow' }, // CT → Innenhof
  ];
  b.layout(areas, { mats: ['concrete', 'concrete_dark', 'metal'], hMin: 6, hMax: 10, trim: 'snow', sidewalk: { mat: 'pavement', curb: 'concrete_dark' } }, 'snow');

  // Auffahrt Grat → Plateau, Treppe Ringstraße → Plateau
  b.ramp(-58, -22, -44, -12, 0, 1.8, 'z', -1, 'concrete');
  b.stairs(-32, -54, -28, -50, 0, 1.8, 'z', 1, 'concrete', 6);
  b.stairs(-28, -30, -23, -22, 0, 1.8, 'x', -1, 'metal', 6); // Generatorraum → Plateau
  // Plateau: Radarkuppel-Sockel und Deckung
  b.block(-44, -42, -38, -36, 2.4, 'metal', 1.8);
  b.crateStack(-50, -30, 1.3, 2);
  b.block(-34, -46, -32, -40, 1.2, 'concrete', 1.8);
  b.crate(-30, -26, 1.2, 1.8);
  // Deckung gegen die Treppe der Ringstraße: zwei Mauerstücke
  b.block(-40.4, -49.2, -39.2, -45, 2.2, 'concrete', 1.8);
  b.block(-50, -45.4, -46, -44.2, 1.2, 'concrete', 1.8);
  b.block(-37, -33, -33, -31.8, 1.4, 'metal_dark', 1.8);
  // Gratweg: Container und Mauer teilen die lange Sicht
  b.container(-48, -5, 'z', 'container_blue');
  b.block(-56, 2, -53, 3.2, 1.2, 'concrete');
  // Innenhof: Generatoren, Container, Schneewehen
  b.container(-6, 8, 'z', 'container_red');
  b.block(4, -14, 8, -10, 1.6, 'metal_dark'); // Generator
  b.crateStack(10, 14, 1.3, 2);
  b.crate(-12, -18, 1.2);
  b.block(-14, 18, -10, 20, 0.9, 'concrete');
  // Labor: Tische, Geräte, Glaswand
  b.block(32, 4, 36, 6, 1.0, 'metal');
  b.block(44, 4, 48, 6, 1.0, 'metal');
  b.block(38, -4, 40, 2, 2.2, 'metal_dark');
  b.box(30, 0, 12, 42, 3.2, 12.2, 'glass', { shootThrough: true, style: 'window' });
  b.crateStack(50, 16, 1.2, 1);
  // Hangar & Spawn
  b.block(43, -30, 49, -22, 1.8, 'metal_dark'); // Schneemobil-Kiste
  b.crateStack(34, -46, 1.3, 2);
  b.crateStack(-55, 55, 1.3, 2);
  b.crate(-52, 10, 1.2);
  b.container(0, -54, 'x', 'container_blue');
  b.crateStack(-20, -52, 1.2, 1);

  b.spawnGrid(1, -44, 50, 0, 5, 2, 1.8);
  b.spawnGrid(2, 42, -50, Math.PI, 5, 2, 1.8);
  b.site('A', -52, -48, -30, -26, 1.8);
  b.def.botPosts = true;
  b.site('B', 28, -6, 52, 18, 0);
  b.buyzone(1, -58, 30, -30, 58);
  b.buyzone(2, 28, -58, 56, -40);
  b.callout('Landeplatz', -58, 30, -30, 58);
  b.callout('Kommandobunker', 28, -58, 56, -40);
  b.callout('Gratweg', -58, -22, -44, 30);
  b.callout('Radarplateau', -54, -50, -28, -22, 1.8);
  b.callout('Innenhof', -16, -24, 16, 24);
  b.callout('Generatorraum', -28, -32, -16, -20);
  b.callout('Servicetunnel', -16, 40, 46, 48);
  b.callout('Labor', 26, -8, 54, 20);
  b.callout('Hangar', 40, -40, 52, -8);
  b.callout('Ringstraße', -32, -58, 28, -50);

  b.decor('radar', -41, 4.2, -39, { size: { x: 4, y: 4, z: 4 } });
  b.decor('antenna', 0, 10, 30);
  b.decor('antenna', 50, 8, -50);
  for (const [x, z] of [
    [-50, 40],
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
    [-55, 44],
    [-56, 32],
    [14, -40],
    [-24, -56],
  ])
    b.decor('pine', x, 0, z, { size: { x: 1, y: 7, z: 1 } });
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
