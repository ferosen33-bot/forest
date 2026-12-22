import { MapBuilder, zone, type Area } from './builder';
import type { SpawnPoint } from '../world/types';

const sp = (x: number, z: number, yaw = 0, y = 0): SpawnPoint => ({ pos: { x, y, z }, yaw });

/**
 * ZE WHITEOUT – Polarstation im Schneesturm: Wohnmodul → Frachtfeld (halten) → zwei Wege (Versorgungstunnel oder
 * Eisschlucht) → Generatorhalle (Schalter) → Windgasse → Innenhof (halten) → Rampe zum erhöhten Landeplatz (Evakuierung).
 */
export function buildZeWhiteout() {
  const b = new MapBuilder({ id: 'ze_whiteout', name: 'ZE WHITEOUT', subtitle: 'Schneesturm über der Polarstation', mode: 'zombie', theme: 'arctic', half: 80 });
  b.def.storm = true;
  b.def.look = 'station';
  const areas: Area[] = [
    { x0: 50, z0: -74, x1: 74, z1: -52, roof: 4.4, roofMat: 'concrete_dark', mat: 'tile' }, // Wohnmodul
    { x0: -4, z0: -74, x1: 50, z1: -52, mat: 'snow' }, // Frachtfeld
    { x0: -42, z0: -74, x1: -4, z1: -46, mat: 'snow' }, // Weggabelung
    { x0: -18, z0: -46, x1: -8, z1: 4, roof: 3.6, roofMat: 'concrete_dark', mat: 'metal_dark' }, // Versorgungstunnel
    { x0: -42, z0: -46, x1: -30, z1: 4, mat: 'snow' }, // Eisschlucht
    { x0: -42, z0: 4, x1: -8, z1: 26, roof: 5.4, roofMat: 'metal_dark', mat: 'concrete' }, // Generatorhalle
    { x0: -54, z0: 8, x1: -42, z1: 18, roof: 3.4, roofMat: 'concrete_dark', mat: 'metal_dark' }, // Schaltraum
    { x0: -28, z0: 26, x1: -20, z1: 32, mat: 'concrete' }, // Schleuse
    { x0: -28, z0: 32, x1: 4, z1: 42, mat: 'snow' }, // Windgasse
    { x0: 4, z0: -24, x1: 46, z1: 42, mat: 'snow' }, // Innenhof
    { x0: 46, z0: -24, x1: 56, z1: -8, mat: 'concrete' }, // Rampe
    { x0: 56, z0: -24, x1: 74, z1: 36, y: 2, mat: 'concrete' }, // Landeplatz
  ];
  b.layout(areas, { mats: ['container_red', 'metal', 'container_blue', 'container_red'], hMin: 5.5, hMax: 9.5, trim: 'snow' }, 'snow');
  b.ramp(48, -24, 56, -8, 0, 2, 'x', 1, 'concrete');

  // Tore
  b.door('w_gate1', -4.9, 0, -74, -4.1, 6, -52, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.door('w_gate2', -28, 0, 26.1, -20, 5.4, 26.9, 'hazard', { x: 0, y: 5.6, z: 0 });
  b.door('w_gate3', 46.1, 0, -24, 46.9, 6, -8, 'hazard', { x: 0, y: 6.2, z: 0 });

  // Frachtfeld: Container und Paletten
  b.container(38, -58, 'z', 'container_blue');
  b.container(26, -69, 'x', 'container_red');
  b.container(26, -69, 'x', 'container_yellow', 2.6);
  b.container(16, -57, 'x', 'container_green');
  b.crateStack(3, -56, 1.3, 2);
  b.block(4, -67, 8, -65, 1.1, 'concrete');
  // Weggabelung
  b.container(-24, -58, 'z', 'container_red');
  b.crateStack(-38, -70, 1.3, 2);
  // Eisschlucht: Eisblöcke zwingen zum Slalom
  b.block(-42, -34, -37, -31, 2.2, 'ice');
  b.block(-35, -18, -30, -15, 2.2, 'ice');
  b.block(-42, -6, -38, -4, 1.0, 'ice');
  for (const [x0, z0, x1, z1, y] of [
    [-42, -34, -37, -31, 2.2],
    [-35, -18, -30, -15, 2.2],
    [-42, -6, -38, -4, 1.0],
  ])
    b.box(x0 + 0.05, y, z0 + 0.05, x1 - 0.05, y + 0.05, z1 - 0.05, 'snow', { noCollide: true });
  // Versorgungstunnel
  b.crateStack(-16.8, -28, 1.2, 2);
  b.crateStack(-9.2, -10, 1.2, 2);
  // Generatorhalle: zwei Aggregate
  b.block(-32, 11, -25, 14, 2.2, 'metal_dark');
  b.block(-20, 17, -14, 20, 2.2, 'metal_dark');
  b.crateStack(-39, 23, 1.2, 2);
  // Windgasse und Innenhof: Deckung auf dem Weg, Sperren zum Halten vor Tor 3
  b.container(-10, 34, 'x', 'container_green');
  b.container(18, 10, 'z', 'container_yellow');
  b.container(34, 22, 'x', 'container_blue');
  b.container(34, 22, 'x', 'container_red', 2.6);
  b.crateStack(10, -4, 1.3, 2);
  b.crateStack(43, 6, 1.3, 2);
  b.block(26, -20, 27, -15, 1.1, 'concrete');
  b.block(33, -7, 38, -6, 1.1, 'concrete');
  // Radarkuppel auf Betonsockel, Tanklager, Aggregate, Schneemobile
  b.block(16, -15, 22, -9, 1.2, 'concrete');
  b.decor('dome', 19, 1.2, -12, { size: { x: 2.9, y: 0, z: 0 } });
  b.decor('snowmobile', 8.4, 0, 13, { yaw: 0 });
  b.decor('snowmobile', 10.2, 0, 14.2, { yaw: 0 });
  b.decor('ambulance', 38, 0, 12, { yaw: Math.PI / 2 });
  b.decor('tank', 29, 0, 1.4, { yaw: 0 });
  b.decor('tankpair', 28, 0, 35, { yaw: Math.PI / 2 });
  b.decor('generator', 32.2, 0, 2.6, { yaw: 0 });
  b.decor('generator', 32.2, 0, 0.6, { yaw: 0 });
  b.decor('tank', -36, 0, -55, { yaw: Math.PI });
  b.decor('ambulance', 34, 0, -66.4, { yaw: Math.PI / 2 });
  b.decor('snowmobile', 45.2, 0, -62.6, { yaw: Math.PI / 2 });
  b.decor('snowmobile', -8.4, 0, -70.6, { yaw: Math.PI / 2 });
  b.decor('tyres', 13.2, 0, -53, { yaw: 0 });
  b.barrels(24, 2);
  b.barrels(25.4, 2);
  b.barrels(24, 3.4);
  b.decor('snowbank', 14, 0, -20, { size: { x: 4.5, y: 1, z: 2.4 } });
  b.decor('snowbank', 37, 0, 30, { size: { x: 5, y: 1.1, z: 2.6 } });
  // Fluter, Rohrbrücken an den Wänden, Fahrspuren im Schnee
  for (const [x, z, yaw] of [
    [5, -8, -Math.PI / 2],
    [45, 34, Math.PI / 2],
    [5, 28, -Math.PI / 2],
    [12, -53, 0],
    [-41, -58, -Math.PI / 2],
  ])
    b.decor('floodlight', x, 0, z, { yaw });
  b.decor('pipe', 45.6, 3.3, -6, { to: { x: 45.6, y: 3.3, z: 40 }, color: 0x9aa4ac });
  b.decor('pipe', 45.6, 3.9, -6, { to: { x: 45.6, y: 3.9, z: 40 }, color: 0xb0502a });
  b.decor('pipe', -3, 3.4, -73.6, { to: { x: 48, y: 3.4, z: -73.6 }, color: 0x9aa4ac });
  for (const [x0, z0, x1, z1] of [
    [48, -62, -2, -62.5],
    [-6, -62.5, -34, -62],
    [-36, -48, -36, 2],
    [2, 37, 12, 36],
    [12, 36, 13, -4],
    [13, -4, 30, -17],
    [30, -17, 47, -16],
    [24, 40, 24.5, 12],
  ])
    b.decor('marking', x0, 0, z0, { to: { x: x1, y: 0, z: z1 }, text: 'tyre', size: { x: 1.9, y: 0, z: 0 } });
  // Fähnchen markieren den Weg bei schlechter Sicht
  for (const [x, z] of [
    [44, -59.4],
    [32, -65],
    [22, -61],
    [10, -61.5],
    [0.6, -64.6],
    [-10, -60],
    [-21, -64.5],
    [-31, -52],
    [-40.6, -40],
    [-31.4, -26],
    [-40.6, -13],
    [-22, 38],
    [-4, 38.5],
    [6.4, 34],
    [10.6, 22],
    [10.6, 4],
    [24, -19.6],
    [37, -14],
  ])
    b.decor('flag', x, 0, z, { yaw: 0.6 + ((x * 7 + z * 3) % 10) * 0.05 });
  // Windräder auf den Dächern
  b.decor('turbine', -2, 5, 14, { size: { x: 3.2, y: 9, z: 0 } });
  b.decor('turbine', 51, 5, 2, { size: { x: 3.2, y: 10, z: 0 } });
  b.decor('turbine', 20, 5, -40, { size: { x: 3.2, y: 9, z: 0 } });
  // Landeplatz
  b.block(60, -4, 64, -3, 1.1, 'concrete', 2);
  b.crate(72.5, -10, 1.3, 2);
  b.crate(72.6, -8.5, 1.2, 2);

  for (let i = 0; i < 16; i++) b.spawn(1, 71 - (i % 4) * 3.5, -71 + Math.floor(i / 4) * 5, Math.PI / 2);
  for (let i = 0; i < 6; i++) b.spawn(2, 46 - i * 2, -72, Math.PI / 2);

  b.def.ze = {
    // lange, offene Wege: Große Gruppen ziehen sich auseinander, kleine bleiben zusammen (gemessen)
    horde: [1.02, 0.76],
    stages: [
      {
        id: 'w1',
        label: 'Frachtfeld',
        trigger: zone(-4, -1, -74, 12, 6, -52),
        action: { kind: 'hold', seconds: 25, opens: ['w_gate1'] },
        zombieSpawns: [sp(62, -64, Math.PI / 2), sp(47, -54, Math.PI / 2)],
      },
      {
        id: 'w2',
        label: 'Generatorhalle',
        trigger: zone(-42, -1, 4, -8, 5, 26),
        action: { kind: 'switch', switchPos: { x: -51, y: 0, z: 13 }, opens: ['w_gate2'], delay: 8 },
        closes: ['w_gate1'],
        zombieSpawns: [sp(-38, -66, 0), sp(-8, -70, 0)],
      },
      {
        id: 'w3',
        label: 'Innenhof',
        trigger: zone(28, -1, -24, 46, 6, -8),
        action: { kind: 'hold', seconds: 25, opens: ['w_gate3'] },
        closes: ['w_gate2'],
        // Die Punkte gelten, sobald Tor 2 aufgeht: hinter der Gruppe, damit ihr im Hof niemand entgegenkommt
        zombieSpawns: [sp(-36, -40, 0), sp(-13, -40, 0)],
      },
      {
        id: 'w4',
        label: 'Landeplatz',
        trigger: zone(54, 1, -24, 74, 8, -8),
        action: { kind: 'evac', seconds: 22, zone: zone(56, 1, 10, 74, 9, 36) },
        // Schleuse wie auf den anderen Maps: Das Tor am Fuß der Rampe schließt 8 s nach Erreichen des Landeplatzes
        seal: { door: 'w_gate3', after: 8 },
        zombieSpawns: [sp(42, -20, -Math.PI / 2), sp(42, -12, -Math.PI / 2)],
      },
    ],
    npcSpawns: [sp(44, -56), sp(20, -72), sp(8, -72), sp(-14, -70), sp(-38, -50), sp(-13, -36), sp(-36, -24), sp(-13, -2), sp(-22, 24), sp(-38, 8), sp(-2, 38), sp(8, -20), sp(43, 38)],
  };

  for (const [x, z] of [
    [44, -73],
    [10, -73],
    [-20, -73],
    [-40, -48],
    [-31, -10],
    [-14, 41],
    [6, -22],
    [44.4, 20],
    [6, 20],
  ])
    b.decor('lamp', x, 0, z, { color: 0xffc98a });
  for (const [x, z] of [
    [73, -22],
    [57, 6],
    [73, 34],
  ])
    b.decor('lamp', x, 2, z, { color: 0xffc98a });
  for (const [x, z, s] of [
    [49, -56, 1.8],
    [34, -73, 2],
    [-6, -48, 1.6],
    [-41, -20, 1.8],
    [-31, -40, 1.5],
    [6, 6, 2.2],
    [44, 40, 1.9],
    [-26, 40, 1.6],
  ])
    b.decor('snowbank', x, 0, z, { size: { x: s * 1.6, y: s * 0.45, z: s } });
  for (const [x, z] of [
    [-41, -73],
    [24, 40],
  ])
    b.decor('pine', x, 0, z, { size: { x: 1, y: 7, z: 1 } });
  for (let z = -42; z <= 0; z += 10) b.light(-13, 3.3, z, 0xff5a3a, 5, 10, true); // Notlicht im Tunnel
  for (const [x, z] of [
    [-34, 18],
    [-18, 10],
  ])
    b.light(x, 5, z, 0xffa858, 8, 15, true);
  b.light(-48, 3, 13, 0xff3030, 5, 9, true);
  for (const [x, z] of [
    [57, -58],
    [66, -68],
  ])
    b.light(x, 4, z, 0xffe2bc, 7, 13, true);
  b.decor('antenna', -60, 7, 30);
  b.decor('vehicle', 65, 2, 28, { color: 0x2c3e50, text: 'heli', yaw: Math.PI });
  b.decor('site_marker', 65, 2.02, 14, { text: 'H', size: { x: 4, y: 0, z: 0 } });
  b.decor('banner', 46, 7, -16, { yaw: -Math.PI / 2, size: { x: 8, y: 1.2, z: 0.05 }, color: 0xb0481c, text: 'LANDEPLATZ' });
  b.callout('Wohnmodul', 50, -74, 74, -52);
  b.callout('Frachtfeld', -4, -74, 50, -52);
  b.callout('Weggabelung', -42, -74, -4, -46);
  b.callout('Versorgungstunnel', -18, -46, -8, 4);
  b.callout('Eisschlucht', -42, -46, -30, 4);
  b.callout('Generatorhalle', -42, 4, -8, 26);
  b.callout('Schaltraum', -54, 8, -42, 18);
  b.callout('Windgasse', -28, 26, 4, 42);
  b.callout('Innenhof', 4, -24, 46, 42);
  b.callout('Landeplatz', 46, -24, 74, 36, 2);
  b.furnishInteriors();
  return b.def;
}
