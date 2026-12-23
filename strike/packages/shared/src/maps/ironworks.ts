import { MapBuilder, type Area } from './builder';

/**
 * IRONWORKS – Industrie- und Hafenareal. A-Platz in einer Lagerhalle (Innenraum, Säulen),
 * B-Platz im offenen Containerhof, Mid als Gleisfeld mit erhöhtem Laufsteg, Unterführung als Flankenweg.
 * Südwesten = Angreifer, Nordosten = Verteidiger.
 */
export function buildIronworks() {
  const b = new MapBuilder({ id: 'ironworks', name: 'IRONWORKS', subtitle: 'Industrie- und Hafenareal', mode: 'bomb', theme: 'industrial', half: 64 });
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
    { x0: 16, z0: -2, x1: 26, z1: 12 }, // Mid → B
    { x0: 30, z0: -60, x1: 58, z1: -40, mat: 'concrete' }, // CT-Spawn
    { x0: -24, z0: -60, x1: 30, z1: -48, mat: 'concrete_dark' }, // Kai
    { x0: 40, z0: -40, x1: 54, z1: 10, mat: 'asphalt' }, // Kranhof
    { x0: 12, z0: -44, x1: 32, z1: -30, mat: 'concrete' }, // CT → Mid
  ];
  b.layout(areas, { mats: ['brick', 'metal', 'concrete', 'metal_dark'], hMin: 8, hMax: 14, trim: 'metal_dark' }, 'concrete');

  // Halle A: Säulen, Regale, Kisten
  for (const [x, z] of [
    [-44, -46],
    [-36, -46],
    [-28, -46],
    [-44, -34],
    [-28, -34],
  ])
    b.block(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 8, 'metal_dark', 0, { style: 'pillar' });
  b.block(-41, -42, -39, -38, 3.2, 'metal', 0); // Regal
  b.crateStack(-33, -40, 1.4, 2);
  b.crateStack(-46, -29, 1.2, 1);
  b.container(-30, -30, 'x', 'container_yellow');
  b.barrels(-24.2, -44);
  // Hallentore (Durchgänge mit Sturz)
  b.box(-50, 4.2, -26.5, -46, 8, -25.6, 'metal_dark', { noCollide: true });
  // Laufsteg über dem Gleisfeld (y=2.4) mit Treppen
  b.block(-8, -12, 8, -8, 2.4, 'metal_grate');
  b.stairs(-14, -12, -8, -8, 0, 2.4, 'x', 1, 'metal', 8);
  b.stairs(8, -12, 14, -8, 0, 2.4, 'x', -1, 'metal', 8);
  // Gleisfeld-Deckung
  b.container(-8, 16, 'z', 'container_blue');
  b.container(8, 22, 'z', 'container_red');
  b.container(0, 2, 'x', 'container_green');
  b.crateStack(-11, -22, 1.3, 2);
  b.barrels(12, 30);
  for (let z = -28; z <= 34; z += 2) b.decor('light_strip', -3, 0.03, z, { size: { x: 0.12, y: 0, z: 1.6 }, color: 0x6b5a48 });
  for (let z = -28; z <= 34; z += 2) b.decor('light_strip', 3, 0.03, z, { size: { x: 0.12, y: 0, z: 1.6 }, color: 0x6b5a48 });
  // B-Containerhof
  b.container(30, 20, 'z', 'container_red');
  b.container(30, 20, 'z', 'container_blue', 2.6);
  b.container(44, 30, 'x', 'container_green');
  b.container(46, 16, 'z', 'container_yellow');
  b.crateStack(38, 22, 1.4, 2);
  b.crate(24, 36, 1.2);
  b.barrels(52, 38);
  // Kranhof & Kai
  b.container(47, -20, 'z', 'container_blue');
  b.crateStack(43, -4, 1.3, 2);
  b.container(0, -54, 'x', 'container_red');
  b.container(-14, -56, 'x', 'container_green');
  b.crateStack(18, -52, 1.3, 2);
  b.crateStack(24, -38, 1.2, 1);
  // T-Spawn & Dock
  b.container(-44, 48, 'z', 'container_yellow');
  b.crateStack(-53, 14, 1.3, 2);
  b.barrels(-50, -4);
  b.crateStack(-56, -18, 1.2, 1);

  b.spawnGrid(1, -46, 56, 0, 5, 2, 1.8);
  b.spawnGrid(2, 44, -56, Math.PI, 5, 2, 1.8);
  b.def.botHold = 0.35;
  b.site('A', -46, -50, -26, -30);
  b.site('B', 26, 14, 50, 36);
  b.buyzone(1, -58, 36, -34, 60);
  b.buyzone(2, 30, -60, 58, -40);
  b.callout('T-Spawn', -58, 36, -34, 60);
  b.callout('CT-Spawn', 30, -60, 58, -40);
  b.callout('Loading Dock', -58, -26, -48, 36);
  b.callout('Halle A', -50, -54, -22, -26);
  b.callout('Gleisfeld', -16, -30, 16, 36);
  b.callout('Laufsteg', -14, -12, 14, -8, 2.4);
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
  // Müllcontainer an Wänden (Kollision = Modellmaße, siehe builder.ts)
  b.decor('dumpster', -57.4, 0, 4, { yaw: Math.PI / 2 });
  b.decor('dumpster', 40, 0, 39.4, { yaw: Math.PI });
  b.decor('dumpster', 8, 0, -59.4, { yaw: 0 });
  b.decor('dumpster', -35.4, 0, 58, { yaw: -Math.PI / 2 });
  b.furnishInteriors();
  return b.def;
}
