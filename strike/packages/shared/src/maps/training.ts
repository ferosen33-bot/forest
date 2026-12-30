import { MapBuilder, type Area } from './builder';
import type { TrainingTarget } from '../world/types';

/**
 * PROVING GROUNDS – Trainingsarena: Schießstand (10–60 m, bewegliche Ziele), Movement-Parcours
 * (Beschleunigungsgerade mit Distanzmarken, Slalom, Sprung-/Crouch-Jump-Tests, Treppe & Rampe)
 * und eine Bot-Arena mit Deckung.
 */
export function buildTraining() {
  const b = new MapBuilder({ id: 'training', name: 'PROVING GROUNDS', subtitle: 'Trainingsarena', mode: 'training', theme: 'training', half: 52 });
  const areas: Area[] = [
    { x0: -16, z0: 18, x1: 16, z1: 46, mat: 'concrete' }, // Hub
    { x0: -16, z0: -46, x1: 16, z1: 18, mat: 'concrete_dark' }, // Schießstand
    { x0: 20, z0: -46, x1: 46, z1: 46, mat: 'asphalt' }, // Movement
    { x0: -46, z0: -46, x1: -20, z1: 46, mat: 'concrete' }, // Bot-Arena
    { x0: 16, z0: 24, x1: 20, z1: 32 }, // Durchgänge
    { x0: -20, z0: 24, x1: -16, z1: 32 },
  ];
  b.layout(areas, { mats: ['concrete', 'concrete_dark'], hMin: 7, hMax: 9, trim: 'metal_dark' }, 'concrete');

  // Schießstand: Theke und Distanzmarken
  b.block(-16, 14, -2, 15, 1.05, 'wood');
  b.block(2, 14, 16, 15, 1.05, 'wood');
  for (const d of [10, 20, 30, 45, 58]) {
    b.decor('banner', -15.8, 3.2, 14 - d, { yaw: Math.PI / 2, size: { x: 1.6, y: 0.9, z: 0.05 }, color: 0x20262e, text: `${d} m` });
  }
  const targets: TrainingTarget[] = [];
  const add = (t: TrainingTarget) => targets.push(t);
  add({ id: 't10a', pos: { x: -6, y: 0, z: 4 }, yaw: 0, label: '10 m' });
  add({ id: 't10b', pos: { x: 6, y: 0, z: 4 }, yaw: 0, label: '10 m' });
  add({ id: 't20a', pos: { x: -8, y: 0, z: -6 }, yaw: 0, label: '20 m' });
  add({ id: 't20b', pos: { x: 0, y: 0, z: -6 }, yaw: 0, label: '20 m' });
  add({ id: 't20c', pos: { x: 8, y: 0, z: -6 }, yaw: 0, label: '20 m' });
  add({ id: 't30m', pos: { x: -12, y: 0, z: -16 }, yaw: 0, move: { x: 24, y: 0, z: 0 }, speed: 3.2, label: '30 m bewegt' });
  add({ id: 't45a', pos: { x: -5, y: 0, z: -31 }, yaw: 0, label: '45 m' });
  add({ id: 't45b', pos: { x: 5, y: 0, z: -31 }, yaw: 0, label: '45 m' });
  add({ id: 't58m', pos: { x: -10, y: 0, z: -44 }, yaw: 0, move: { x: 20, y: 0, z: 0 }, speed: 5.2, label: '58 m schnell' });
  // Hindernisse im Schießstand für Durchschuss-Tests
  b.block(-14, -12, -10, -11.6, 2.4, 'wood');
  b.block(10, -12, 14, -11.2, 2.4, 'metal');
  for (const t of targets) b.decor('target_stand', t.pos.x, 0, t.pos.z, { text: t.label });

  // Movement: Beschleunigungsgerade (x 20–26) mit Marken alle 5 m
  b.block(26, -46, 26.4, 40, 0.3, 'hazard');
  for (let z = 40; z >= -40; z -= 5) b.decor('light_strip', 23, 0.02, z, { size: { x: 6, y: 0, z: 0.08 }, color: z % 10 === 0 ? 0xffc23a : 0x6c7a89 });
  // Slalom-Säulen
  for (let i = 0; i < 8; i++) b.block(31 + (i % 2) * 6, 30 - i * 7, 32.2 + (i % 2) * 6, 31.2 - i * 7, 3, 'concrete_dark');
  // Sprungtests: Kisten 0.5 / 0.9 / 1.3 (Crouch-Jump) m
  b.block(40, 30, 44, 34, 0.45, 'metal', 0);
  b.block(40, 22, 44, 26, 0.9, 'metal', 0);
  b.block(40, 14, 44, 18, 1.3, 'metal', 0);
  b.decor('banner', 44.2, 2.6, 30 - 8, { yaw: -Math.PI / 2, size: { x: 4.6, y: 1, z: 0.05 }, color: 0x2b2f36, text: '0.45 / 0.9 / 1.3 m' });
  // Lücken-Sprung zwischen Plattformen (1.2 m hoch)
  b.block(28, -4, 44, 2, 1.2, 'concrete_dark');
  b.block(28, -12, 44, -7, 1.2, 'concrete_dark'); // Lücke 2 m
  b.block(28, -21, 44, -15, 1.2, 'concrete_dark'); // Lücke 3 m
  b.stairs(28, 2, 44, 8, 0, 1.2, 'z', -1, 'metal', 4);
  // Rampe und Treppe zu einer Galerie
  b.ramp(28, -40, 36, -26, 0, 2.4, 'z', 1, 'concrete');
  b.stairs(38, -40, 44, -26, 0, 2.4, 'z', 1, 'concrete', 8);
  b.block(28, -26, 44, -22, 2.4, 'concrete_dark');

  // Bot-Arena Deckung
  b.crateStack(-33, 0, 1.4, 2);
  b.crateStack(-26, 20, 1.3, 2);
  b.crateStack(-40, -20, 1.3, 2);
  b.block(-36, 30, -30, 31, 1.2, 'concrete');
  b.block(-36, -31, -30, -30, 1.2, 'concrete');
  b.container(-38, 10, 'z', 'container_blue');
  b.container(-28, -10, 'z', 'container_red');
  b.barrels(-24, 38);
  b.barrels(-42, -40);

  // Spawns: Spieler im Hub; Bots (Team 2) in der Arena
  b.spawnGrid(1, 0, 32, 0, 5, 2, 1.8);
  for (let i = 0; i < 10; i++) b.spawn(2, -40 + (i % 2) * 10, -40 + i * 8, Math.PI / 2);
  b.buyzone(1, -16, 18, 16, 46);
  b.buyzone(2, -46, -46, -20, 46);
  b.callout('Verteiler', -16, 18, 16, 46);
  b.callout('Schießstand', -16, -46, 16, 18);
  b.callout('Laufparcours', 20, -46, 46, 46);
  b.callout('Bot-Arena', -46, -46, -20, 46);
  for (const [x, z] of [
    [0, 40],
    [-30, 40],
    [-30, -40],
    [33, 40],
    [33, -40],
  ])
    b.decor('lamp', x, 0, z);
  b.light(0, 6, 30, 0xdfe8ff, 6, 20, true);
  b.def.targets = targets;
  return b.def;
}
