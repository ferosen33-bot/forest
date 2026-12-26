import { MapBuilder, zone, type Area } from './builder';
import type { SpawnPoint } from '../world/types';

const sp = (x: number, z: number, yaw = 0, y = 0): SpawnPoint => ({ pos: { x, y, z }, yaw });

/** So viel Schaden halten die Rolltore aus, bis die Horde durchbricht (gemessen eingestellt) */
const HP = { street: 950, metro: 950 };

/**
 * ZE OUTBREAK – Flucht aus der Quarantänezone: Unterschlupf → Entseuchung → Straßensperre (halten) → U-Bahn (Schalter)
 * → verlassener Rummel am Fluss (halten) → Marktbrücke → Helikopter-Evakuierung vor der Klinik.
 *
 * Ereignisse: Der Rummel springt an und lockt Zombies, die Brücke bricht hinter der Gruppe weg, der Helikopter setzt auf.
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
    { x0: -66, z0: -78, x1: -12, z1: -30, pit: 3.2 }, // Fluss
    { x0: -66, z0: -64, x1: -34, z1: -52, mat: 'asphalt' }, // Brücke
    { x0: -34, z0: -64, x1: -24, z1: -52, mat: 'asphalt', part: 'bridge' }, // dieses Feld bricht weg
    { x0: -24, z0: -64, x1: -12, z1: -52, mat: 'asphalt' },
    { x0: -78, z0: -78, x1: -66, z1: -40, mat: 'concrete_dark' }, // Helipad
  ];
  b.layout(areas, { mats: ['brick', 'concrete', 'plaster', 'concrete_dark'], hMin: 10, hMax: 22, trim: 'metal_dark', sidewalk: { mat: 'pavement', curb: 'concrete' } }, 'asphalt');

  // Tore
  b.door('gate1', 40.1, 0, 50, 41, 6, 68, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.door('gate2', 56, 0, -29.6, 72, 5, -28.8, 'hazard', { x: 0, y: 5.2, z: 0 });
  b.door('gate3', -11.8, 0, -64, -11, 6, -52, 'hazard', { x: 0, y: 6.2, z: 0 });
  // Von Hand bedienbare Rolltore: Sperrwand der Quarantäne quer über die Straße, Zugang zur U-Bahn
  b.rollGate('sperre', 'Rolltor Straßensperre', 'z', 50, 68, 25.4, 4.2, 'concrete', 54.9, 60.3, 3.2, HP.street, 1);
  b.rollGate('ubahn', 'Rolltor U-Bahn', 'x', 56, 72, 27.2, 4.6, 'concrete', 61, 66.4, 3.2, HP.metro, -1);

  // Straße: Betonsperren, Autowracks, Sanitätszelt und Ambulanz der Quarantäne
  b.crateStack(-40, 54, 1.3, 2);
  for (let i = 0; i < 4; i++) b.decor('barrier', -20.2 + i * 1.62, 0, 61, { yaw: 0 });
  b.decor('car_sedan', 6, 0, 54.2, { yaw: 0.5 * Math.PI });
  b.decor('fire', 4.35, 0.75, 54.2, { size: { x: 0.55, y: 1.5, z: 0.5 } });
  b.decor('van', 19.6, 0, 63.5, { yaw: Math.PI / 2 });
  b.crateStack(34, 58, 1.3, 1);
  b.decor('tent', -31, 0, 63.6, { yaw: -Math.PI / 2 });
  b.decor('generator', -25.4, 0, 65.2, { yaw: Math.PI / 2 });
  b.decor('ambulance', 30.5, 0, 53.4, { yaw: Math.PI / 2 });
  // Entseuchungsschleuse am Ausgang des Unterschlupfs, Straßenbahn auf halber Strecke
  b.decor('evacboard', -62, 1.95, 48.03);
  b.decor('decon', -47.8, 0, 54.4, { yaw: Math.PI / 2 });
  b.decor('tramline', -51.8, 0, 57.6, { to: { x: 39.9, y: 0, z: 57.6 } });
  b.decor('tram', 15.5, 0, 57.6, { yaw: Math.PI / 2 });
  for (const x of [-38.7, -25.6, -12.5, 0.6, 13.7, 26.8, 38.6]) b.decor('trampole', x, 0.12, 51.3, { size: { x: 0, y: 0, z: 6.3 } });
  b.decor('covered_car', -8, 0, 53.4, { yaw: -Math.PI / 2 });
  // Parkplatz
  b.decor('ambulance', 52, 0, 43, { yaw: 0 });
  b.decor('cinema', 71.98, 0, 48, { yaw: -Math.PI / 2 }); // Kino „Astoria“
  b.container(57.5, 64, 'x', 'container_red');
  b.decor('covered_car', 66.6, 0, 37, { yaw: -Math.PI / 2 });
  b.decor('car_sedan', 66.6, 0, 60.4, { yaw: Math.PI / 2 });
  b.decor('tyres', 43.2, 0, 31.4, { yaw: 0 });
  b.decor('tyres', 44.1, 0, 31.8, { yaw: Math.PI / 2 });
  // U-Bahn: abgestellter Zug (Deckung) am Bahnsteig
  b.decor('metrocar', 68.3, 0, -14.9, { yaw: 0 });
  b.decor('metrocar', 68.3, 0, -2.3, { yaw: Math.PI });
  for (const z of [-18, 6]) b.decor('stationsign', 61.4, 3.6, z);
  b.decor('stationsign', 63.4, 3.6, -26, { text: 'exit' });
  b.decor('metromap', 56.02, 1.85, -20, { yaw: Math.PI / 2 });
  b.decor('metromap', 56.02, 1.85, 14, { yaw: Math.PI / 2 });
  for (const x of [57.3, 58.7, 60.1]) b.decor('turnstile', x, 0, 22);
  b.crateStack(60, 10, 1.2, 2);
  b.crate(58, -18, 1.2);
  b.crateStack(67.4, 13, 1.2, 2);
  // Marktplatz: verlassener Rummel mit Riesenrad, Karussell, Buden und Lichterketten; Sanitätszelte, Sperren
  b.decor('fairgate', 64, 0, -35);
  b.decor('carousel', 30, 0, -50, { ev: 'fair' });
  b.decor('ferris', 33, 0, -68.9, { ev: 'fair' });
  b.decor('ticketbooth', 37.4, 0, -44.6, { yaw: Math.PI / 2 });
  for (const [x, text] of [
    [17, 'shoot'],
    [23, 'lots'],
    [29, 'candy'],
  ] as const)
    b.decor('fairbooth', x, 0, -31.6, { yaw: Math.PI, text });
  for (const [x, y, z] of [
    [16.4, 4.1, -32.6],
    [23, 4.1, -32.6],
    [29.6, 4.1, -32.6],
    [33, 8.6, -67.2],
    [59.2, 6.9, -35],
    [37.4, 3.2, -44.6],
  ])
    b.decor('festoon', x, y, z, { to: { x: 30, y: 7.2, z: -50 } });
  b.decor('tent', 6, 0, -40, { yaw: Math.PI });
  b.decor('tent', 53, 0, -63.6, { yaw: Math.PI / 2 });
  b.decor('generator', 9.2, 0, -37.2, { yaw: 0 });
  b.decor('ambulance', 41, 0, -57, { yaw: 0 });
  b.crateStack(16, -66, 1.3, 2);
  for (let i = 0; i < 3; i++) b.decor('barrier', 16 + i * 1.62, 0, -55, { yaw: 0 });
  for (let i = 0; i < 3; i++) b.decor('barrier', 46, 0, -46 + i * 1.62, { yaw: Math.PI / 2 });
  b.decor('floodlight', 11.6, 0, -34.6, { yaw: -0.6 });
  b.decor('floodlight', 58.6, 0, -68.4, { yaw: 2.4 });
  // Marktbrücke: Fachwerk mit Maschendraht (durchschießbar, nicht begehbar), darunter der Fluss; Autowrack
  for (const s of [-1, 1]) {
    for (const [x0, x1, part] of [[-66, -34], [-34, -24, 'bridge'], [-24, -12]] as [number, number, string?][]) {
      b.meshFence(x0, -58 + s * 6.05, x1, -58 + s * 6.05, 4.4, 0, part);
      b.box(x0, 0, s < 0 ? -64 : -53.6, x1, 0.12, s < 0 ? -62.4 : -52, 'pavement', part ? { part } : {});
    }
    for (let i = 0; i < 5; i++) b.decor('truss', -17 - i * 10 - 2, 0, -58 + s * 6.3, i === 1 ? { ev: 'bridge' } : {});
  }
  // Querträger über Kopf und Pfeiler im Wasser
  for (let i = 0; i <= 5; i++) b.box(-14.15 - i * 10, 5.68, -64.12, -13.85 - i * 10, 6.1, -51.88, 'metal_dark');
  for (const x of [-54, -44, -34.4, -23.6]) b.box(x - 0.8, -3.4, -62, x + 0.8, -0.8, -54, 'concrete');
  b.decor('bridgesign', -13.8, 5.3, -58, { yaw: Math.PI / 2 });
  // Ufer: Zaun zum Fluss
  b.meshFence(-12.05, -72, -12.05, -64);
  b.meshFence(-12.05, -52, -12.05, -30);
  b.meshFence(-65.95, -78, -65.95, -64);
  b.meshFence(-65.95, -52, -65.95, -40);
  b.decor('van', -38, 0, -58.6, { yaw: 0 });
  b.decor('tyres', -50, 0.12, -53.4, { yaw: 0 });
  // Müll an den Hauswänden
  for (const [x, z, yaw] of [
    [-45, 51.3, 0],
    [-12.4, 66.8, 1],
    [18.4, 51.2, 2],
    [37.2, 66.8, 3],
    [41.4, 45, 1],
    [70.8, 30.2, 2],
    [-10.8, -33.4, 0],
    [34.4, -31.2, 1],
    [60, -31.2, 2],
    [-67, -53.4, 3],
  ])
    b.decor('trashbags', x, 0.12, z, { yaw: (yaw * Math.PI) / 2 });
  // Fahrbahnmarkierungen
  b.decor('marking', -50, 0, 59, { to: { x: 39, y: 0, z: 59 }, size: { x: 0.16, y: 0, z: 3 } });
  for (const x of [-43, 35.4]) for (let i = 0; i < 9; i++) b.decor('marking', x - 1.6, 0, 53.2 + i * 1.45, { to: { x: x + 1.6, y: 0, z: 53.2 + i * 1.45 }, size: { x: 0.55, y: 0, z: 0 } });
  for (let i = 0; i < 11; i++) b.decor('marking', 64, 0, 32.4 + i * 3.05, { to: { x: 69.2, y: 0, z: 32.4 + i * 3.05 }, size: { x: 0.13, y: 0, z: 0 } });
  b.decor('marking', 66.2, 0, -28, { to: { x: 66.2, y: 0, z: 26 }, size: { x: 0.22, y: 0, z: 0 }, color: 0xe0b020 });
  b.decor('marking', -64, 0, -58, { to: { x: -35, y: 0, z: -58 }, size: { x: 0.16, y: 0, z: 3 } });
  b.decor('marking', -23, 0, -58, { to: { x: -14, y: 0, z: -58 }, size: { x: 0.16, y: 0, z: 3 } });

  // Spawns
  for (let i = 0; i < 16; i++) b.spawn(1, -68 + (i % 4) * 3.5, 52 + Math.floor(i / 4) * 4.5, -Math.PI / 2);
  for (let i = 0; i < 6; i++) b.spawn(2, -46 + i * 2, 66, -Math.PI / 2);

  b.def.ze = {
    horde: [1.05, 1.22],
    stages: [
      {
        id: 's1',
        label: 'Straßensperre',
        trigger: zone(26, -1, 50, 40, 6, 68),
        tip: 'Schließt das Rolltor hinter euch (E am gelben Kasten) – es hält die Horde eine Weile auf!',
        action: { kind: 'hold', seconds: 25, opens: ['gate1'] },
        zombieSpawns: [sp(-60, 60, -Math.PI / 2), sp(-46, 64, -Math.PI / 2)],
      },
      {
        id: 's2',
        label: 'U-Bahn-Stellwerk',
        trigger: zone(56, -1, -12, 72, 6, 8),
        action: { kind: 'switch', switchPos: { x: 50, y: 0, z: -4 }, opens: ['gate2'], delay: 8 },
        closes: ['gate1'],
        zombieSpawns: [sp(60, 34, Math.PI), sp(70, 33, Math.PI)],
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
        // Statt einer Schleuse bricht 8 s nach Erreichen der Brücke das Feld dahinter weg (Ereignis „bridge“):
        // Wer bis dahin nicht drüben ist (Mensch oder Zombie), kommt nicht mehr hinüber
        zombieSpawns: [sp(-4, -58, -Math.PI / 2), sp(-2, -62, -Math.PI / 2)],
      },
    ],
    npcSpawns: [sp(-44, 66), sp(-24, 52), sp(-2, 66), sp(16, 52), sp(60, 62), sp(70, 32), sp(60, 34), sp(60, 0), sp(70, -26), sp(62, -70), sp(22, -70), sp(2, -34), sp(42, -34), sp(-6, -70)],
    events: [
      {
        id: 'fair',
        kind: 'fair',
        on: [{ zone: zone(-12, -1, -72, 60, 6, -33) }],
        lead: 2.4,
        text: 'Der Rummel springt an – der Lärm lockt sie her!',
        at: { x: 30, y: 2, z: -50 },
        burst: [sp(24, -42), sp(44, -66), sp(20, -58), sp(12, -45), sp(37, -36), sp(49, -52)],
      },
      {
        id: 'bridge',
        kind: 'collapse',
        on: [{ stage: 's4', at: 'start' }],
        lead: 8,
        text: 'Die Brücke bricht! In 8 Sekunden ist der Weg hinter euch weg – alle rüber!',
        at: { x: -29, y: 0, z: -58 },
        deadly: zone(-66, -6, -78, -12, -1.6, -30),
      },
      { id: 'heli', kind: 'heli', on: [{ stage: 's4', at: 'start' }], lead: 17, at: { x: -72, y: 0, z: -45.5 } },
    ],
  };

  // Atmosphäre
  for (const [x, z] of [
    [-36, 66.9],
    [0, 66.9],
    [31, 66.9],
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
    [-20.6, -60],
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
  b.decor('vehicle', -72, 0, -45.5, { color: 0x2c3e50, text: 'heli', yaw: Math.PI, ev: 'heli' });
  b.decor('site_marker', -72, 0.02, -60, { text: 'H', size: { x: 4, y: 0, z: 0 } });
  b.decor('clinic', -72, 0, -77.98); // Klinik: Notaufnahme hinter dem Landeplatz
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
