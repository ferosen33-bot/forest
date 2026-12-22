import { MapBuilder, type Area } from './builder';

/**
 * DUSTFRONT – moderne Wüstenstadt. Drei Hauptrouten (Long A, Mid/Catwalk, B-Tunnel),
 * A-Platz erhöht auf einer Terrasse, B-Platz als ummauerter Innenhof.
 * Norden (−z) = Verteidiger, Süden (+z) = Angreifer.
 */
export function buildDustfront() {
  const b = new MapBuilder({ id: 'dustfront', name: 'DUSTFRONT', subtitle: 'Moderne Wüstenstadt', mode: 'bomb', theme: 'desert', half: 64 });
  const areas: Area[] = [
    { x0: -22, z0: 44, x1: 22, z1: 60, mat: 'sand' }, // T-Spawn
    { x0: -6, z0: -30, x1: 6, z1: 44, mat: 'asphalt' }, // Mid
    { x0: -10, z0: 22, x1: 10, z1: 34, mat: 'tile' }, // Top Mid Plaza
    { x0: 14, z0: 36, x1: 30, z1: 46 }, // T → A Ausgang
    { x0: 30, z0: 36, x1: 46, z1: 46 },
    { x0: 46, z0: -16, x1: 58, z1: 46, mat: 'asphalt' }, // Long A
    { x0: 34, z0: -44, x1: 58, z1: -16, y: 1.2, mat: 'tile' }, // A-Platz (Terrasse)
    { x0: 6, z0: -14, x1: 34, z1: -8, y: 1.2, mat: 'sandstone_dark' }, // Catwalk
    { x0: -18, z0: -60, x1: 18, z1: -46, mat: 'tile' }, // CT-Spawn
    { x0: 18, z0: -56, x1: 36, z1: -44 }, // CT → A
    { x0: -34, z0: -56, x1: -18, z1: -44 }, // CT → B
    { x0: -6, z0: -46, x1: 6, z1: -30 }, // CT-Mid
    { x0: -32, z0: 36, x1: -14, z1: 46 }, // T → B Ausgang
    { x0: -44, z0: 8, x1: -32, z1: 46, roof: 3.6, roofMat: 'sandstone_dark', mat: 'tile' }, // B-Tunnel
    { x0: -44, z0: -12, x1: -32, z1: 8, mat: 'sand' }, // B Lower
    { x0: -58, z0: -44, x1: -30, z1: -12, mat: 'tile' }, // B-Platz
    { x0: -30, z0: -22, x1: -6, z1: -16, roof: 3.4, roofMat: 'sandstone_dark', mat: 'tile' }, // Connector
  ];
  b.layout(areas, { mats: ['sandstone', 'plaster', 'sandstone', 'plaster_white'], hMin: 6, hMax: 11, trim: 'sandstone_dark', sidewalk: { mat: 'pavement', curb: 'sandstone_dark' } }, 'sand');

  // --- Engstellen / Türen ---
  b.wallX(46, 58, 12, 5.5, 0.8, 'sandstone_dark', [{ from: 50, to: 54.4, top: 3.2 }]); // Long Doors
  b.wallX(-6, 6, -26, 5.5, 0.8, 'sandstone_dark', [{ from: -2.2, to: 2.2, top: 3.2 }]); // Mid Doors
  // Rampe Long → A, Treppe CT → A, Treppe Mid → Catwalk
  b.ramp(46, -16, 58, -8, 0, 1.2, 'z', -1, 'sandstone_dark');
  b.stairs(30, -50, 36, -44, 0, 1.2, 'z', 1, 'sandstone_dark', 4);
  b.stairs(0, -14, 6, -8, 0, 1.2, 'x', 1, 'sandstone_dark', 4);

  // --- A-Platz Deckung ---
  b.crateStack(42, -30, 1.4, 2);
  b.crate(43.6, -28.2, 1.2, 1.2);
  b.crateStack(52, -36, 1.4, 2);
  b.block(38, -22, 41, -19, 1.1, 'sandstone_dark', 1.2); // niedrige Mauer
  b.block(48, -26, 50, -24, 1.8, 'sandstone', 1.2); // Säule
  b.crate(55, -22, 1.2, 1.2);
  // Long-Deckung
  b.crateStack(56.5, 26, 1.3, 2);
  b.crate(48, 4, 1.2);
  b.barrels(56.8, -4);
  b.crateStack(47.5, 34, 1.2, 1);
  // Mid
  b.crateStack(0, 8, 1.4, 2); // „Xbox“
  b.crate(4.6, -20, 1.2);
  b.barrels(-4.8, 18);
  // B-Platz
  b.crateStack(-48, -30, 1.4, 2);
  b.crateStack(-40, -36, 1.3, 1);
  b.block(-54, -22, -50, -18, 1.2, 'sandstone_dark');
  b.crate(-36, -16, 1.2);
  b.block(-46, -42, -44, -40, 2.2, 'sandstone');
  // B Lower
  b.crateStack(-35, -2, 1.2, 2);
  b.barrels(-42.6, 4);
  // T-Spawn / CT-Spawn
  b.crateStack(-14, 50, 1.3, 2);
  b.crate(16, 56, 1.2);
  b.crateStack(-12, -50, 1.2, 1);
  b.crateStack(26, -50, 1.2, 2);
  b.barrels(-24, -48);

  // --- Spawns, Plätze, Kaufzonen ---
  b.spawnGrid(1, 0, 52, 0, 5, 2, 1.8);
  b.spawnGrid(2, 0, -54, Math.PI, 5, 2, 1.8);
  b.site('A', 38, -42, 56, -20, 1.2);
  b.def.botPosts = true;
  b.site('B', -56, -42, -34, -24, 0);
  b.buyzone(1, -22, 44, 22, 60);
  b.buyzone(2, -18, -60, 18, -46);
  b.callout('T-Spawn', -22, 44, 22, 60);
  b.callout('CT-Spawn', -18, -60, 18, -46);
  b.callout('Long A', 46, -8, 58, 46);
  b.callout('Long Doors', 46, 8, 58, 16);
  b.callout('Mid', -6, -26, 6, 22);
  b.callout('Top Mid', -10, 22, 10, 44);
  b.callout('Catwalk', 6, -14, 34, -8, 1.2);
  b.callout('B-Tunnel', -44, 8, -32, 46);
  b.callout('B Lower', -44, -12, -32, 8);
  b.callout('Connector', -30, -22, -6, -16);
  b.callout('CT-Mid', -6, -46, 6, -26);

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
  for (const [x, z, yaw] of [
    [0, 30, 0],
    [52, 20, 0],
    [52, -2, 0],
    [-38, 0, 0],
    [0, -38, 0],
    [-8, 52, 0],
    [8, 52, 0],
    [28, -52, 0],
  ])
    b.decor('lamp', x, 0, z, { yaw });
  b.decor('awning', 46.2, 3, 26, { yaw: Math.PI / 2, size: { x: 6, y: 0.1, z: 1.8 }, color: 0xa8422e });
  b.decor('awning', 57.8, 3, 6, { yaw: -Math.PI / 2, size: { x: 5, y: 0.1, z: 1.6 }, color: 0x2e6aa8 });
  b.decor('awning', -5.8, 3, 14, { yaw: Math.PI / 2, size: { x: 6, y: 0.1, z: 1.6 }, color: 0xd9a43a });
  b.decor('awning', 5.8, 3, -4, { yaw: -Math.PI / 2, size: { x: 5, y: 0.1, z: 1.6 }, color: 0x3c8c5a });
  b.decor('cable', -6, 6, 10, { to: { x: 6, y: 6.5, z: 12 } });
  b.decor('cable', 46, 6, 30, { to: { x: 58, y: 6.2, z: 28 } });
  b.decor('cable', -6, 5.6, -6, { to: { x: 6, y: 5.9, z: -2 } });
  b.decor('ac_unit', 58, 4.5, 18, { yaw: -Math.PI / 2 });
  b.decor('ac_unit', -6, 4.2, 2, { yaw: Math.PI / 2 });
  b.decor('ac_unit', 34, 5, -30, { yaw: Math.PI / 2 });
  b.decor('banner', 0, 6, -29.6, { size: { x: 3, y: 4, z: 0.1 }, color: 0x1f4f7a });
  b.decor('banner', 0, 6, 43.6, { size: { x: 3, y: 4, z: 0.1 }, color: 0x8a3a1c, yaw: Math.PI });
  b.decor('antenna', 30, 10, 10);
  b.decor('antenna', -50, 9, 0);
  // Tunnel-Lampen
  for (let z = 12; z <= 44; z += 8) b.light(-38, 3.2, z, 0xffb36b, 6, 11, true);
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
