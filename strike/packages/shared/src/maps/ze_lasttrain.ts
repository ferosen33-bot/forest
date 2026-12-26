import { MapBuilder, zone, type Area } from './builder';
import type { SpawnPoint } from '../world/types';

const sp = (x: number, z: number, yaw = 0, y = 0): SpawnPoint => ({ pos: { x, y, z }, yaw });

/** So viel Schaden hält jedes Hoftor aus, bis die Horde durchbricht (gemessen eingestellt) */
const HP = 800;
/** Container am Kran (Kran bei −20/−60, Laufkatze 20 m weit draußen): Seil reißt nach `start`, Aufschlag bei `lead` */
const DROP = { yaw: 1.67, x: -39.9, z: -58, y: 8.4, start: 2.3, lead: 3.6 };
/**
 * Losgerissener Kesselwagen auf dem östlichen Gleis. Der Hebel im Stellwerk öffnet das Brückentor nach 10 s; genau dann
 * ist der Wagen mit der Pufferbohle dort und schlägt durch, kurz dahinter kippt er um.
 */
const RUN = { x: 24, from: -52, to: 46.5, start: 1.5, lead: 10.58 };

/**
 * ZE LAST TRAIN – Industriestadt: Lagerhalle → Containerhof (halten) → Gleistrasse → Stellwerk (Schalter)
 * → Brücke (halten) → Bahnsteig mit dem letzten Zug (Evakuierung).
 *
 * Unverwechselbare Orte: Signalbrücken und Wasserturm über der Gleistrasse, Fachwerkbrücke über den Fluss und der alte
 * Bahnhof mit Empfangsgebäude, Bahnsteigdächern und der Dampflok, die unter Dampf auf die Abfahrt wartet.
 *
 * Ereignisse: Am Kran reißt das Seil und der Container stürzt in den Hof; der Hebel im Stellwerk löst einen Kesselwagen,
 * der die Gleistrasse hinunterrollt und das Brückentor sprengt; die Lok pfeift zur Abfahrt.
 */
export function buildZeLastTrain() {
  const b = new MapBuilder({ id: 'ze_lasttrain', name: 'ZE LAST TRAIN', subtitle: 'Der letzte Zug aus der Industriestadt', mode: 'zombie', theme: 'industrial', half: 80 });
  const areas: Area[] = [
    { x0: -74, z0: -74, x1: -50, z1: -50, roof: 6, roofMat: 'metal_dark', mat: 'concrete' }, // Lagerhalle
    { x0: -50, z0: -74, x1: 10, z1: -44, mat: 'asphalt' }, // Containerhof
    { x0: 10, z0: -74, x1: 30, z1: 40, mat: 'dirt' }, // Gleistrasse
    { x0: 30, z0: -20, x1: 40, z1: -8, roof: 3.4, roofMat: 'concrete_dark', mat: 'concrete_dark' }, // Stellwerk
    { x0: -46, z0: 42, x1: 30, z1: 72, pit: 3.2 }, // Fluss westlich der Brücke und darunter
    { x0: 30, z0: 42, x1: 56, z1: 54, pit: 3.2 }, // Fluss östlich der Brücke
    { x0: 10, z0: 40, x1: 30, z1: 74, mat: 'concrete_dark' }, // Brücke
    { x0: 30, z0: 56, x1: 74, z1: 74, mat: 'concrete' }, // Bahnsteig
  ];
  b.layout(areas, { mats: ['brick', 'metal', 'metal_dark', 'concrete'], hMin: 9, hMax: 16, trim: 'metal_dark' }, 'concrete');

  b.door('yt1', 10.1, 0, -74, 10.9, 6, -44, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.door('bridge_gate', 10, 0, 40.1, 30, 6, 40.9, 'hazard', { x: 0, y: 6.2, z: 0 });
  b.def.dynamics[b.def.dynamics.length - 1].bursts = true;
  b.door('platform_gate', 30.1, 0, 56, 30.9, 6, 74, 'hazard', { x: 0, y: 6.2, z: 0 });

  // Hoftore: Sperrwand quer durch den Containerhof mit zwei Rolltoren, beide von Hand bedienbar
  b.rollGate('hof_nord', 'Hoftor Nord', 'z', -74, -59.5, -11.2, 4.3, 'metal_dark', -71.6, -67, 3.2, HP, 1);
  b.rollGate('hof_sued', 'Hoftor Süd', 'z', -59.5, -44, -11.2, 4.3, 'metal_dark', -55.6, -51, 3.2, HP, 1, 0);
  // Lagerhalle & Hof
  b.crateStack(-62, -62, 1.4, 2);
  b.block(-70, -56, -66, -54, 2.4, 'metal');
  b.container(-36, -66, 'x', 'container_red');
  b.container(-36, -66, 'x', 'container_blue', 2.6);
  b.container(-20, -52, 'z', 'container_green');
  b.container(-20, -52, 'z', 'container_blue', 2.6);
  b.container(-40.5, -46.02, 'x', 'container_blue');
  b.container(4.2, -72.6, 'x', 'container_green');
  b.container(4.2, -72.6, 'x', 'container_red', 2.6);
  b.container(-6, -66, 'x', 'container_yellow');
  b.crateStack(2, -50, 1.3, 2);
  b.decor('tankpair', -28, 0, -46.2, { yaw: Math.PI / 2 });
  b.decor('ambulance', -44.6, 0, -53, { yaw: 0 });
  b.decor('tyres', -13.6, 0, -45.2, { yaw: Math.PI / 2 });
  b.decor('tyres', -12.8, 0, -45.9, { yaw: 0 });
  b.decor('generator', -16.4, 0, -72.9, { yaw: 0 });
  b.decor('floodlight', -48.6, 0, -73, { yaw: 2.4 });
  // Fahrspuren und Stellflächen auf dem Asphalt
  b.decor('marking', -49, 0, -58.5, { to: { x: 9, y: 0, z: -58.5 }, size: { x: 0.16, y: 0, z: 2 }, color: 0xe0b020 });
  for (const x of [-34, -31.4, -28.8, -26.2]) b.decor('marking', x, 0, -57, { to: { x, y: 0, z: -49.4 }, size: { x: 0.12, y: 0, z: 0 } });
  for (const [x, z, yaw] of [
    [-49.2, -46, 0],
    [9.2, -45, 1],
    [-24.8, -73.2, 2],
  ])
    b.decor('trashbags', x, 0, z, { yaw: (yaw * Math.PI) / 2 });
  // Gleistrasse: zwei Gleise mit abgestellten Wagen, das westliche führt über die Brücke
  b.decor('track', 16, 0, -73.4, { to: { x: 16, y: 0, z: 73.4 } });
  b.decor('track', 24, 0, -73.4, { to: { x: 24, y: 0, z: 39.6 } });
  b.decor('railtank', RUN.x, 0, RUN.from, { yaw: 0, ev: 'runaway:go' });
  b.late('runaway', () => {
    // das Wrack liegt neben dem Gleis, links und rechts bleibt Platz
    b.box(RUN.x - 1.7, 0, RUN.to - 4.9, RUN.x + 1.5, 2.5, RUN.to + 4.9, 'metal', { style: 'proxy' });
  });
  b.decor('wagon', 16, 0, -20.3, { yaw: 0 });
  b.decor('wagon', 16, 0, -12.6, { yaw: Math.PI });
  b.decor('railtank', 16, 0, 15, { yaw: 0 });
  b.crateStack(19.8, 32, 1.2, 1);
  b.crateStack(28.7, -45, 1.3, 2);
  b.decor('floodlight', 29, 0, 3, { yaw: Math.PI / 2 });
  b.decor('floodlight', 11, 0, -29, { yaw: -Math.PI / 2 });
  for (const z of [-34, 25]) b.decor('signalbridge', 20, 0, z);
  b.decor('watertower', 28.3, 0, -38.5, { yaw: -Math.PI / 2 });
  b.decor('bufferstop', 24, 0, 39.3, { yaw: Math.PI, ev: 'runaway' });
  // Stellwerk: Hebelbank am Fenster zur Trasse, Stellpult und Gleisbild an der Rückwand
  b.decor('leverframe', 34.4, 0, -19.3, { yaw: 0 });
  b.decor('controldesk', 35, 0, -8.9, { yaw: Math.PI });
  b.decor('trackboard', 39.96, 1.85, -14, { yaw: -Math.PI / 2 });
  b.decor('tyres', 28.9, 0, 34.4, { yaw: 0 });
  // Eisenbahnbrücke: Fachwerk mit Maschendraht (durchschießbar, nicht begehbar), Querträger, Pfeiler im Fluss
  b.meshFence(9.95, 42, 9.95, 72);
  b.meshFence(30.05, 42, 30.05, 54);
  for (const z of [47, 57, 67]) b.decor('truss', 9.7, 0, z, { yaw: Math.PI / 2 });
  b.decor('truss', 30.3, 0, 48, { yaw: Math.PI / 2 });
  for (const z of [43, 48, 53]) b.box(9.88, 5.68, z - 0.15, 30.12, 6.1, z + 0.15, 'metal_dark');
  for (const z of [52, 62]) b.box(8.8, -3.4, z - 0.9, 31, -0.8, z + 0.9, 'concrete');
  for (let i = 0; i < 3; i++) b.decor('barrier', 19.8 + i * 1.62, 0, 52, { yaw: 0 });
  b.decor('freighter', -18, -3.1, 72, { yaw: Math.PI }); // liegt am Südufer vertäut
  // Bahnsteig mit Zug (Evakuierung)
  b.decor('track', 31, 0, 72.2, { to: { x: 73.6, y: 0, z: 72.2 } });
  b.decor('steamloco', 46.7, 0, 72.2, { yaw: -Math.PI / 2 });
  b.decor('coach', 65.2, 0, 72.2, { yaw: Math.PI / 2 });
  b.decor('bufferstop', 73.3, 0, 72.2, { yaw: -Math.PI / 2 });
  // Alter Bahnhof: Empfangsgebäude, drei Bahnsteigdächer, Uhr und Abfahrtstafel
  b.decor('stationfront', 52, 0, 56, { yaw: 0 });
  for (const x of [40, 52, 64]) b.decor('canopy', x, 0, 64.4);
  b.decor('depboard', 46, 3.4, 64.4, { yaw: Math.PI / 2 });
  b.decor('stationclock', 58, 3.55, 64.4, { yaw: Math.PI / 2 });
  for (const x of [47.3, 56.7]) b.decor('bench', x, 0, 56.85, { yaw: 0 });
  b.decor('marking', 32, 0, 70, { to: { x: 73, y: 0, z: 70 }, size: { x: 0.22, y: 0, z: 0 }, color: 0xe0b020 });
  b.crateStack(44, 60, 1.2, 1);
  b.decor('generator', 71.6, 0, 57.4, { yaw: 0 });

  for (let i = 0; i < 16; i++) b.spawn(1, -71 + (i % 4) * 3.5, -71 + Math.floor(i / 4) * 4.5, -Math.PI / 2);
  for (let i = 0; i < 6; i++) b.spawn(2, -46 + i * 2, -70, -Math.PI / 2);

  b.def.ze = {
    horde: [1.05, 1.18],
    stages: [
      {
        id: 'l1',
        label: 'Containerhof',
        trigger: zone(-8, -1, -74, 10, 6, -44),
        tip: 'Schließt die beiden Hoftore hinter euch (E am gelben Kasten) – sie halten die Horde eine Weile auf!',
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
    npcSpawns: [sp(-56, -46), sp(-30, -46), sp(-16, -70), sp(6, -46), sp(28, -72), sp(12, -40), sp(28, -30), sp(12, 0), sp(28, 20), sp(12, 36)],
    events: [
      {
        id: 'crane',
        kind: 'drop',
        // trifft die Verfolger: Der Mutterzombie läuft kurz nach dem Erwachen darunter durch
        on: [{ stage: 'l1', at: 'start' }],
        wait: 2,
        lead: DROP.lead,
        text: 'Das Kranseil reißt – Container stürzt in den Hof!',
        at: { x: DROP.x, y: 0, z: DROP.z },
        path: { from: { x: DROP.x, y: DROP.y, z: DROP.z }, to: { x: DROP.x, y: 0, z: DROP.z }, start: DROP.start, half: { x: 1.22, y: 1.3, z: 3.05 } },
      },
      {
        id: 'runaway',
        kind: 'runaway',
        on: [{ stage: 'l2', at: 'switch' }],
        lead: RUN.lead,
        text: 'Ein Kesselwagen hat sich gelöst – runter vom Gleis!',
        at: { x: RUN.x, y: 1.5, z: RUN.to },
        path: { from: { x: RUN.x, y: 0, z: RUN.from }, to: { x: RUN.x, y: 0, z: RUN.to }, start: RUN.start, half: { x: 1.35, y: 1.8, z: 5.95 } },
        blast: 7.5,
      },
      { id: 'whistle', kind: 'whistle', on: [{ stage: 'l4', at: 'start' }], wait: 1, lead: 0.2, at: { x: 42.6, y: 3.6, z: 72.2 } },
      { id: 'depart', kind: 'whistle', on: [{ stage: 'l4', at: 'start' }], wait: 19, lead: 0.2, text: 'Der Zug fährt ab – einsteigen!', at: { x: 42.6, y: 3.6, z: 72.2 } },
    ],
  };

  for (const [x, z] of [
    [-40, -48],
    [0, -72],
    [20, -42],
    [20, 0],
    [20, 37.6],
    [42.6, 57],
    [66, 57],
  ])
    b.decor('lamp', x, 0, z, { color: 0xffd28a });
  // hängende Last und, nach dem Sturz, derselbe Container am Boden
  const load = (y: number, part?: string) => b.box(DROP.x - 1.22, y, DROP.z - 3.05, DROP.x + 1.22, y + 2.6, DROP.z + 3.05, 'container_yellow', { style: 'proxy', ...(part ? { part } : null) });
  load(DROP.y, 'crane:go');
  b.late('crane', () => load(0));
  b.decor('crane', -20, 0, -60, { yaw: DROP.yaw, size: { x: 1, y: 28, z: 1 }, color: 0xd9a21c });
  b.light(35, 3, -14, 0xff3030, 4, 8, true);
  for (const [x, z] of [
    [-62, -70],
    [-62, -54],
  ])
    b.light(x, 5.5, z, 0xfff1d6, 8, 14, true);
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
