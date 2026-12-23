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
    { x0: 48, z0: -10, x1: 56, z1: 2, roof: 3.4, roofMat: 'concrete_dark', mat: 'concrete_dark' }, // Stellwerk
    { x0: -12, z0: -72, x1: 72, z1: -30, mat: 'tile' }, // Platz
    { x0: -70, z0: -64, x1: -12, z1: -52, mat: 'concrete' }, // Brücke
    { x0: -78, z0: -78, x1: -66, z1: -40, mat: 'concrete_dark' }, // Helipad
  ];
  b.layout(areas, { mats: ['brick', 'concrete', 'plaster', 'concrete_dark'], hMin: 10, hMax: 22, trim: 'metal_dark', sidewalk: { mat: 'pavement', curb: 'concrete' } }, 'asphalt');

  // Tore
  b.door('gate1', 40.1, 0, 50, 41, 6, 68, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.door('gate2', 56, 0, -29.6, 72, 5, -28.8, 'hazard', { x: 0, y: 5.2, z: 0 });
  b.door('gate3', -11.8, 0, -64, -11, 6, -52, 'hazard', { x: 0, y: 6.2, z: 0 });

  // Straße: Betonsperren, Autowracks, Sanitätszelt und Ambulanz der Quarantäne
  b.crateStack(-40, 54, 1.3, 2);
  for (let i = 0; i < 4; i++) b.decor('barrier', -20.2 + i * 1.62, 0, 61, { yaw: 0 });
  b.decor('car_sedan', 6, 0, 54.2, { yaw: 0.5 * Math.PI });
  b.decor('fire', 4.35, 0.75, 54.2, { size: { x: 0.55, y: 1.5, z: 0.5 } });
  b.decor('van', 23, 0, 63.5, { yaw: Math.PI / 2 });
  b.crateStack(34, 58, 1.3, 1);
  b.decor('tent', -31, 0, 63.6, { yaw: -Math.PI / 2 });
  b.decor('generator', -25.4, 0, 65.2, { yaw: Math.PI / 2 });
  b.decor('ambulance', 30.5, 0, 53.4, { yaw: Math.PI / 2 });
  b.decor('covered_car', -8, 0, 53.4, { yaw: -Math.PI / 2 });
  // Parkplatz
  b.decor('ambulance', 52, 0, 43, { yaw: 0 });
  b.container(64, 50, 'z', 'container_red');
  b.decor('covered_car', 66.6, 0, 37, { yaw: -Math.PI / 2 });
  b.decor('car_sedan', 66.6, 0, 60.4, { yaw: Math.PI / 2 });
  b.decor('tyres', 43.2, 0, 31.4, { yaw: 0 });
  b.decor('tyres', 44.1, 0, 31.8, { yaw: Math.PI / 2 });
  // U-Bahn: abgestellter Zug (Deckung) am Bahnsteig
  b.decor('coach', 68.3, 0, -14.7, { yaw: 0 });
  b.decor('coach', 68.3, 0, 0, { yaw: Math.PI });
  b.crateStack(60, 10, 1.2, 2);
  b.crate(58, -18, 1.2);
  b.crateStack(67.4, 13, 1.2, 2);
  // Platz: Brunnen, Sanitätszelte, Sperren
  for (const [x0, z0, x1, z1] of [
    [26, -54, 34, -53.4],
    [26, -46.6, 34, -46],
    [26, -53.4, 26.6, -46.6],
    [33.4, -53.4, 34, -46.6],
  ])
    b.block(x0, z0, x1, z1, 0.8, 'concrete');
  b.block(26.6, -53.4, 33.4, -46.6, 0.45, 'concrete_dark');
  b.decor('water', 26.6, 0.6, -53.4, { to: { x: 33.4, y: 0.6, z: -46.6 } });
  b.block(29, -51, 31, -49, 2.6, 'concrete');
  b.decor('tent', 6, 0, -40, { yaw: Math.PI });
  b.decor('tent', 53, 0, -63.6, { yaw: Math.PI / 2 });
  b.decor('generator', 9.2, 0, -37.2, { yaw: 0 });
  b.decor('ambulance', 41, 0, -57, { yaw: 0 });
  b.crateStack(16, -66, 1.3, 2);
  for (let i = 0; i < 3; i++) b.decor('barrier', 16 + i * 1.62, 0, -55, { yaw: 0 });
  for (let i = 0; i < 3; i++) b.decor('barrier', 46, 0, -46 + i * 1.62, { yaw: Math.PI / 2 });
  b.decor('floodlight', 11.6, 0, -34.6, { yaw: -0.6 });
  b.decor('floodlight', 58.6, 0, -68.4, { yaw: 2.4 });
  // Brücke: Geländer (durchschießbar, nicht begehbar), Autowrack
  b.box(-66, 0, -64.2, -12, 1.1, -64, 'metal_grate', { shootThrough: true });
  b.box(-66, 0, -52, -12, 1.1, -51.8, 'metal_grate', { shootThrough: true });
  b.decor('van', -38, 0, -58.6, { yaw: 0 });
  b.decor('tyres', -50, 0, -53.4, { yaw: 0 });
  // Müll an den Hauswänden
  for (const [x, z, yaw] of [
    [-45, 51.3, 0],
    [-12.4, 66.8, 1],
    [14, 51.2, 2],
    [37.2, 66.8, 3],
    [41.4, 45, 1],
    [70.8, 30.2, 2],
    [-10.8, -33.4, 0],
    [24, -31.2, 1],
    [60, -31.2, 2],
    [-55, -53, 3],
  ])
    b.decor('trashbags', x, 0.12, z, { yaw: (yaw * Math.PI) / 2 });
  // Fahrbahnmarkierungen
  b.decor('marking', -50, 0, 59, { to: { x: 39, y: 0, z: 59 }, size: { x: 0.16, y: 0, z: 3 } });
  for (const x of [-48.6, 35.4]) for (let i = 0; i < 9; i++) b.decor('marking', x - 1.6, 0, 53.2 + i * 1.45, { to: { x: x + 1.6, y: 0, z: 53.2 + i * 1.45 }, size: { x: 0.55, y: 0, z: 0 } });
  for (let i = 0; i < 11; i++) b.decor('marking', 64, 0, 32.4 + i * 3.05, { to: { x: 69.2, y: 0, z: 32.4 + i * 3.05 }, size: { x: 0.13, y: 0, z: 0 } });
  b.decor('marking', 66.2, 0, -28, { to: { x: 66.2, y: 0, z: 26 }, size: { x: 0.22, y: 0, z: 0 }, color: 0xe0b020 });
  b.decor('marking', -64, 0, -58, { to: { x: -14, y: 0, z: -58 }, size: { x: 0.16, y: 0, z: 3 } });

  // Spawns
  for (let i = 0; i < 16; i++) b.spawn(1, -68 + (i % 4) * 3.5, 52 + Math.floor(i / 4) * 4.5, -Math.PI / 2);
  for (let i = 0; i < 6; i++) b.spawn(2, -46 + i * 2, 66, -Math.PI / 2);

  b.def.ze = {
    horde: [0.87, 1],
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
        action: { kind: 'hold', seconds: 26, opens: ['gate3'] },
        closes: ['gate2'],
        zombieSpawns: [sp(66, -68, Math.PI / 2), sp(60, -36, Math.PI / 2), sp(44, -70, Math.PI / 2)],
      },
      {
        id: 's4',
        label: 'Helikopter',
        trigger: zone(-60, -1, -64, -40, 6, -52),
        action: { kind: 'evac', seconds: 22, zone: zone(-78, -2, -78, -66, 8, -40) },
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
    b.decor('fire', x - 0.3, 0.86, z + 0.3, { size: { x: 0.3, y: 1.05, z: 0.3 } });
    b.decor('fire', x + 0.3, 0.86, z - 0.3, { size: { x: 0.3, y: 0.9, z: 0.3 } });
    b.light(x, 1.8, z, 0xff6a1a, 6, 10, true);
  }
  b.light(4.4, 1.9, 54.2, 0xff6a1a, 6, 10, true);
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
