import { MapBuilder, zone, type Area } from './builder';
import type { SpawnPoint } from '../world/types';

const sp = (x: number, z: number, yaw = 0, y = 0): SpawnPoint => ({ pos: { x, y, z }, yaw });

/**
 * ZE OUTBREAK – Flucht aus der Quarantänezone: Unterschlupf → Straßensperre (halten) → U-Bahn (Schalter)
 * → Platz (halten) → Brücke → Helikopter-Evakuierung.
 */
export function buildZeOutbreak() {
  const b = new MapBuilder({ id: 'ze_outbreak', name: 'ZE OUTBREAK', subtitle: 'Flucht durch die Quarantänezone', mode: 'zombie', theme: 'outbreak', half: 80 });
  const areas: Area[] = [
    { x0: -72, z0: 48, x1: -52, z1: 72, roof: 4.5, roofMat: 'concrete_dark', mat: 'tile' }, // Unterschlupf
    { x0: -52, z0: 50, x1: 40, z1: 68, mat: 'asphalt' }, // Straße
    { x0: 40, z0: 28, x1: 72, z1: 68, mat: 'asphalt' }, // Parkplatz
    { x0: 56, z0: -30, x1: 72, z1: 28, roof: 4.6, roofMat: 'concrete', mat: 'tile' }, // U-Bahn
    { x0: 48, z0: -10, x1: 56, z1: 2, roof: 3.4, roofMat: 'concrete_dark', mat: 'metal_grate' }, // Stellwerk
    { x0: -12, z0: -72, x1: 72, z1: -30, mat: 'tile' }, // Platz
    { x0: -70, z0: -64, x1: -12, z1: -52, mat: 'concrete' }, // Brücke
    { x0: -78, z0: -78, x1: -66, z1: -40, mat: 'concrete_dark' }, // Helipad
  ];
  b.layout(areas, { mats: ['brick', 'concrete', 'plaster', 'concrete_dark'], hMin: 10, hMax: 22, trim: 'metal_dark', sidewalk: { mat: 'pavement', curb: 'concrete' } }, 'asphalt');

  // Tore
  b.door('gate1', 40.1, 0, 50, 41, 6, 68, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.door('gate2', 56, 0, -29.6, 72, 5, -28.8, 'hazard', { x: 0, y: 5.2, z: 0 });
  b.door('gate3', -11.8, 0, -64, -11, 6, -52, 'hazard', { x: 0, y: 6.2, z: 0 });

  // Barrikaden & Deckung
  b.crateStack(-40, 54, 1.3, 2);
  b.block(-20, 60, -14, 62, 1.1, 'concrete'); // Betonsperre
  b.block(4, 52, 8, 56, 1.4, 'metal_dark'); // Autowrack
  b.block(20, 62, 26, 65, 1.4, 'metal'); // Autowrack
  b.crateStack(34, 58, 1.3, 1);
  b.block(50, 40, 54, 46, 1.5, 'metal_dark');
  b.container(64, 50, 'z', 'container_red');
  // U-Bahn: abgestellter Zug (als Hindernis) und Bahnsteigkante
  b.block(66, -22, 70, 18, 3.2, 'metal', 0, { style: 'container' });
  b.crateStack(60, 10, 1.2, 2);
  b.crate(58, -18, 1.2);
  // Platz: Brunnen, Kioske
  b.block(26, -54, 34, -46, 0.8, 'concrete');
  b.block(29, -51, 31, -49, 2.6, 'concrete');
  b.block(4, -42, 8, -38, 2.4, 'plaster', 0);
  b.block(50, -66, 56, -62, 2.4, 'plaster', 0);
  b.crateStack(16, -66, 1.3, 2);
  // Brücke: Geländer (durchschießbar, nicht begehbar)
  b.box(-66, 0, -64.2, -12, 1.1, -64, 'metal_grate', { shootThrough: true });
  b.box(-66, 0, -52, -12, 1.1, -51.8, 'metal_grate', { shootThrough: true });
  b.block(-40, -60, -36, -56, 1.3, 'metal_dark');

  // Spawns
  for (let i = 0; i < 16; i++) b.spawn(1, -68 + (i % 4) * 3.5, 52 + Math.floor(i / 4) * 4.5, -Math.PI / 2);
  for (let i = 0; i < 6; i++) b.spawn(2, -46 + i * 2, 66, -Math.PI / 2);

  b.def.ze = {
    stages: [
      {
        id: 's1',
        label: 'Straßensperre',
        trigger: zone(24, -1, 50, 40, 6, 68),
        action: { kind: 'hold', seconds: 25, opens: ['gate1'] },
        zombieSpawns: [sp(-60, 60, -Math.PI / 2), sp(-46, 64, -Math.PI / 2)],
      },
      {
        id: 's2',
        label: 'U-Bahn-Stellwerk',
        trigger: zone(56, -1, -12, 72, 6, 8),
        action: { kind: 'switch', switchPos: { x: 50, y: 0, z: -4 }, opens: ['gate2'], delay: 8 },
        closes: ['gate1'],
        zombieSpawns: [sp(62, 24, Math.PI), sp(70, 26, Math.PI)],
      },
      {
        id: 's3',
        label: 'Marktplatz',
        // Haltepunkt am Westrand vor Tor 3: erst den Platz queren, dann mit dem Rücken zum Ausgang verteidigen
        trigger: zone(-9, -1, -68, 14, 6, -44),
        action: { kind: 'hold', seconds: 24, opens: ['gate3'] },
        closes: ['gate2'],
        zombieSpawns: [sp(66, -68, Math.PI / 2), sp(60, -36, Math.PI / 2), sp(44, -70, Math.PI / 2)],
      },
      {
        id: 's4',
        label: 'Helikopter',
        trigger: zone(-60, -1, -64, -40, 6, -52),
        action: { kind: 'evac', seconds: 18, zone: zone(-78, -2, -78, -66, 8, -40) },
        // Schleuse: Tor 3 schließt 8 s nach Erreichen der Brücke – wer bis dahin nicht durch ist (Mensch oder Zombie), bleibt draußen
        seal: { door: 'gate3', after: 8 },
        zombieSpawns: [sp(-4, -58, -Math.PI / 2), sp(-2, -62, -Math.PI / 2)],
      },
    ],
    npcSpawns: [sp(-44, 66), sp(-24, 52), sp(-2, 66), sp(16, 52), sp(60, 62), sp(70, 32), sp(62, 24), sp(60, 0), sp(70, -26), sp(62, -70), sp(22, -70), sp(2, -34), sp(42, -34), sp(-6, -70)],
  };

  // Atmosphäre
  for (const [x, z] of [
    [-30, 58],
    [0, 60],
    [30, 60],
    [56, 40],
    [40, -40],
    [10, -60],
    [-40, -58],
  ])
    b.decor('lamp', x, 0, z, { color: 0xffb070 });
  for (const [x, z] of [
    [-10, 64],
    [46, 50],
    [20, -44],
    [-24, -60],
  ]) {
    b.barrels(x, z);
    b.light(x, 1.8, z, 0xff6a1a, 6, 10, true);
  }
  for (let z = -24; z <= 24; z += 12) b.light(62, 4.2, z, 0xd8ffd0, 5, 12, true);
  b.light(52, 3, -4, 0xff3030, 4, 8, true);
  // Bug zur Hauswand (+z), Heck Richtung Landemarkierung – der Rotor (Ø 11,3 m) passt zwischen die Wände
  b.decor('vehicle', -72, 0, -45.5, { color: 0x2c3e50, text: 'heli', yaw: Math.PI });
  b.decor('site_marker', -72, 0.02, -60, { text: 'H', size: { x: 4, y: 0, z: 0 } });
  b.decor('banner', 40.6, 6.8, 59, { yaw: -Math.PI / 2, size: { x: 8, y: 1.2, z: 0.05 }, color: 0xb0281c, text: 'QUARANTÄNE' });
  b.callout('Unterschlupf', -72, 48, -52, 72);
  b.callout('Straße', -52, 50, 40, 68);
  b.callout('Parkplatz', 40, 28, 72, 68);
  b.callout('U-Bahn', 56, -30, 72, 28);
  b.callout('Marktplatz', -12, -72, 72, -30);
  b.callout('Brücke', -70, -64, -12, -52);
  b.callout('Helipad', -78, -78, -66, -40);
  // Straßenmobiliar an den Bordsteinkanten (Modelle von Poly Haven, Kollision in Modellgröße)
  b.streetFurniture(['trashcan', 'utility_box', 'hydrant', 'barrier']);
  b.furnishInteriors();
  return b.def;
}
