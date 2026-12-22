import { MapBuilder, zone, type Area } from './builder';
import type { SpawnPoint } from '../world/types';

const sp = (x: number, z: number, yaw = 0, y = 0): SpawnPoint => ({ pos: { x, y, z }, yaw });

/**
 * ZE LAST TRAIN – Industriestadt: Lagerhalle → Containerhof (halten) → Gleistrasse → Stellwerk (Schalter)
 * → Brücke (halten) → Bahnsteig mit dem letzten Zug (Evakuierung).
 */
export function buildZeLastTrain() {
  const b = new MapBuilder({ id: 'ze_lasttrain', name: 'ZE LAST TRAIN', subtitle: 'Der letzte Zug aus der Industriestadt', mode: 'zombie', theme: 'industrial', half: 80 });
  const areas: Area[] = [
    { x0: -74, z0: -74, x1: -50, z1: -50, roof: 6, roofMat: 'metal_dark', mat: 'concrete' }, // Lagerhalle
    { x0: -50, z0: -74, x1: 10, z1: -44, mat: 'asphalt' }, // Containerhof
    { x0: 10, z0: -74, x1: 30, z1: 40, mat: 'dirt' }, // Gleistrasse
    { x0: 30, z0: -20, x1: 40, z1: -8, roof: 3.4, roofMat: 'concrete_dark', mat: 'metal_grate' }, // Stellwerk
    { x0: 10, z0: 40, x1: 30, z1: 74, mat: 'metal_grate' }, // Brücke
    { x0: 30, z0: 56, x1: 74, z1: 74, mat: 'concrete' }, // Bahnsteig
  ];
  b.layout(areas, { mats: ['brick', 'metal', 'metal_dark', 'concrete'], hMin: 9, hMax: 16, trim: 'metal_dark' }, 'concrete');

  b.door('yt1', 10.1, 0, -74, 10.9, 6, -44, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.door('bridge_gate', 10, 0, 40.1, 30, 6, 40.9, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.door('platform_gate', 30.1, 0, 56, 30.9, 6, 74, 'hazard', { x: 0, y: 6.2, z: 0 });

  // Lagerhalle & Hof
  b.crateStack(-62, -62, 1.4, 2);
  b.block(-70, -56, -66, -54, 2.4, 'metal');
  b.container(-36, -66, 'x', 'container_red');
  b.container(-36, -66, 'x', 'container_blue', 2.6);
  b.container(-20, -52, 'z', 'container_green');
  b.container(-6, -66, 'x', 'container_yellow');
  b.crateStack(2, -50, 1.3, 2);
  // Gleistrasse: Waggons
  b.block(22, -60, 26, -44, 3.4, 'metal_dark', 0, { style: 'container' });
  b.block(14, -26, 18, -6, 3.4, 'container_red' as const, 0, { style: 'container' });
  b.block(22, 8, 26, 26, 3.4, 'metal_dark', 0, { style: 'container' });
  b.crateStack(16, 32, 1.2, 1);
  for (let z = -72; z <= 72; z += 2) {
    b.decor('light_strip', 18.5, 0.03, z, { size: { x: 0.12, y: 0, z: 1.6 }, color: 0x5a4a3c });
    b.decor('light_strip', 21.5, 0.03, z, { size: { x: 0.12, y: 0, z: 1.6 }, color: 0x5a4a3c });
  }
  // Brücke: Geländer (durchschießbar)
  b.box(9.8, 0, 42, 10, 1.1, 74, 'metal_grate', { shootThrough: true });
  b.block(16, 50, 20, 54, 1.2, 'concrete');
  // Bahnsteig mit Zug (Evakuierung)
  b.block(40, 70, 74, 74, 3.6, 'metal', 0, { style: 'container' });
  b.crateStack(44, 60, 1.2, 1);

  for (let i = 0; i < 16; i++) b.spawn(1, -71 + (i % 4) * 3.5, -71 + Math.floor(i / 4) * 4.5, -Math.PI / 2);
  for (let i = 0; i < 6; i++) b.spawn(2, -46 + i * 2, -70, -Math.PI / 2);

  b.def.ze = {
    stages: [
      {
        id: 'l1',
        label: 'Containerhof',
        trigger: zone(-8, -1, -74, 10, 6, -44),
        action: { kind: 'hold', seconds: 25, opens: ['yt1'] },
        zombieSpawns: [sp(-66, -66, -Math.PI / 2), sp(-48, -48, -Math.PI / 2)],
      },
      {
        id: 'l2',
        label: 'Stellwerk',
        trigger: zone(10, -1, -30, 30, 6, -8),
        action: { kind: 'switch', switchPos: { x: 36, y: 0, z: -14 }, opens: ['bridge_gate'], delay: 10 },
        closes: ['yt1'],
        zombieSpawns: [sp(20, -70, 0), sp(28, -66, 0)],
      },
      {
        id: 'l3',
        label: 'Brücke',
        trigger: zone(10, -1, 41.5, 30, 6, 52), // Südende: ~22 m Abstand zum Zombie-Spawn am Nordende
        action: { kind: 'hold', seconds: 24, opens: ['platform_gate'] },
        closes: ['bridge_gate'],
        // Verfolger kommen über die Gleistrasse nach (Brücke halten), nicht vom Nordende, an dem der Weg weitergeht
        zombieSpawns: [sp(14, 22, 0), sp(26, 30, 0)],
      },
      {
        id: 'l4',
        label: 'Der letzte Zug',
        trigger: zone(30, -1, 56, 44, 6, 74),
        action: { kind: 'evac', seconds: 24, zone: zone(50, -2, 56, 74, 8, 70) },
        // Schleuse wie am Helikopter: 8 s nach dem ersten Schritt auf den Bahnsteig schließt das Tor
        seal: { door: 'platform_gate', after: 8 },
        zombieSpawns: [sp(20, 70, Math.PI / 2)],
      },
    ],
    npcSpawns: [sp(-56, -46), sp(-30, -46), sp(-10, -72), sp(6, -46), sp(28, -72), sp(12, -40), sp(28, -30), sp(12, 0), sp(28, 20), sp(12, 36)],
  };

  for (const [x, z] of [
    [-40, -48],
    [0, -72],
    [20, -36],
    [20, 0],
    [20, 36],
    [50, 58],
    [70, 58],
  ])
    b.decor('lamp', x, 0, z, { color: 0xffd28a });
  b.decor('crane', -20, 0, -60, { yaw: 0.4, size: { x: 1, y: 28, z: 1 }, color: 0xd9a21c });
  b.light(35, 3, -14, 0xff3030, 4, 8, true);
  for (const [x, z] of [
    [-62, -70],
    [-62, -54],
  ])
    b.light(x, 5.5, z, 0xfff1d6, 8, 14, true);
  b.light(58, 4, 64, 0xd8ffd0, 7, 16, true);
  b.decor('banner', 30.6, 7, 65, { yaw: -Math.PI / 2, size: { x: 8, y: 1.2, z: 0.05 }, color: 0x1c4a7a, text: 'LETZTER ZUG' });
  b.callout('Lagerhalle', -74, -74, -50, -50);
  b.callout('Containerhof', -50, -74, 10, -44);
  b.callout('Gleistrasse', 10, -74, 30, 40);
  b.callout('Stellwerk', 30, -20, 40, -8);
  b.callout('Brücke', 10, 40, 30, 74);
  b.callout('Bahnsteig', 30, 56, 74, 74);
  b.furnishInteriors();
  return b.def;
}
