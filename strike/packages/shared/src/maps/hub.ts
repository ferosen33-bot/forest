import type { HubFolk, HubPiece, HubStation, MaterialId, SpawnPoint } from '../world/types';
import type { Vec3 } from '../math';
import { MapBuilder, zone } from './builder';
import { buildLowtide } from './lowtide';

/**
 * SIGNAL BAY – die begehbare Basis: eine künstliche Insel vor der Küste. Hier wählt man den Modus, indem man hingeht,
 * und trifft andere Spieler. Norden (−z) Arena, Osten Terminal mit Toren zu den Karten, Westen Quarantäne,
 * Südosten Arsenal (Waffen, Kisten, Kleidung), Süden Hafen, Südwesten Strand und Bar.
 *
 * Kollision und große Flächen stehen hier; die Bauten zeichnet der Client nach `hub.pieces` in denselben Maßen.
 */
export const SEA = -2.4;
const PI = Math.PI;
const V = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Farben der Bereiche: Lichtlinien im Boden, Tore und Karte */
export const HUB_COLOR = { ranked: 0xff6a1a, unranked: 0x2fb8ff, zombie: 0x6dff5a, shift: 0xff4a34, training: 0xffc83a, arsenal: 0xc46bff, fame: 0xffe2a8, bar: 0xff7ab0, info: 0x19d3ff } as const;

export function buildHub() {
  const b = new MapBuilder({ id: 'hub', name: 'SIGNAL BAY', subtitle: 'Your Island', mode: 'hub', theme: 'harbor', half: 66, height: 40 });
  const pieces: HubPiece[] = [];
  const stations: HubStation[] = [];
  const piece = (kind: HubPiece['kind'], x: number, y: number, z: number, yaw = 0, extra: Partial<HubPiece> = {}) => pieces.push({ kind, pos: V(x, y, z), yaw, ...extra });
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId = 'concrete') => b.box(x0, y0, z0, x1, y1, z1, mat, { style: 'proxy' });
  /** Begehbare Platte mit Kaimauer bis unter den Meeresspiegel */
  const plate = (x0: number, z0: number, x1: number, z1: number, y: number, mat: MaterialId, base: MaterialId = 'concrete') => {
    b.box(x0, y - 0.3, z0, x1, y, z1, mat);
    b.box(x0, SEA - 4, z0, x1, y - 0.3, z1, base);
    b.def.floors.push({ x0, z0, x1, z1, y });
  };
  /** Glasgeländer auf Stahlfuß; man kann darüber springen, dahinter liegt das Wasser */
  const rail = (axis: 'x' | 'z', a0: number, a1: number, c: number, y = 0) => {
    const t = 0.07,
      h = 1.06;
    if (axis === 'x') b.box(a0, y, c - t, a1, y + h, c + t, 'glass', { style: 'proxy', shootThrough: true });
    else b.box(c - t, y, a0, c + t, y + h, a1, 'glass', { style: 'proxy', shootThrough: true });
    const m = (a0 + a1) / 2;
    piece('rail', axis === 'x' ? m : c, y, axis === 'x' ? c : m, axis === 'x' ? 0 : PI / 2, { size: V(a1 - a0, h, t * 2) });
  };
  /** Begehbare Ebene über einem anderen Weg */
  const deck = (x0: number, z0: number, x1: number, z1: number, y: number, mat: MaterialId = 'terrazzo') => b.deck(x0, z0, x1, z1, y, mat, 0.4, 'metal_dark');
  /** Schlanke Stützen unter einer Ebene */
  const posts = (y0: number, y1: number, ...at: [number, number][]) => {
    for (const [x, z] of at) {
      solid(x - 0.2, y0, z - 0.2, x + 0.2, y1, z + 0.2, 'metal_dark');
      piece('mast', x, y0, z, 0, { size: V(0.4, y1 - y0, 0.4) });
    }
  };
  const at = (x: number, y: number, z: number, yaw: number): SpawnPoint => ({ pos: V(x, y, z), yaw });
  const station = (s: HubStation) => stations.push(s);

  // ------------------------------------------------------------------ Boden
  plate(-34, -30, 34, 34, 0, 'terrazzo'); // Signalplatz
  plate(-34, 34, 34, 46, 0, 'pavement'); // Promenade
  plate(-26, -38, 26, -30, 0, 'terrazzo'); // Vorplatz der Arena
  plate(-26, -62, 26, -38, 3, 'terrazzo', 'concrete_dark'); // Terrasse der Arena
  plate(26, -48, 54, -30, 0, 'pavement'); // Proving Grounds
  plate(34, -30, 54, -24, 0, 'pavement');
  plate(34, -24, 60, 18, 0, 'terrazzo'); // Terminal
  plate(34, 18, 60, 46, 0, 'terrazzo'); // Arsenal
  plate(-54, -48, -26, -30, 0, 'terrazzo'); // Ruhmeshalle
  plate(-54, -30, -34, -24, 0, 'terrazzo');
  plate(-60, -24, -34, 12, 0, 'asphalt', 'concrete_dark'); // Quarantäne
  // Strand: der Sand läuft flach ins Wasser
  b.ramp(-58, 12, -34, 46, -3.1, 0, 'x', 1, 'sand');
  b.box(-58, SEA - 4, 12, -34, -3.1, 46, 'sand');
  b.def.floors.push({ x0: -53, z0: 12, x1: -34, z1: 46, y: 0 });
  b.stairs(-39.5, 12, -35, 13.2, -0.6, 0, 'z', -1, 'concrete', 3);
  // Steg auf Pfählen, eine Treppe tiefer
  const planks = (x0: number, z0: number, x1: number, z1: number, y: number) => {
    b.box(x0, y - 0.22, z0, x1, y, z1, 'larch');
    b.def.floors.push({ x0, z0, x1, z1, y });
    piece('planks', (x0 + x1) / 2, y, (z0 + z1) / 2, 0, { size: V(x1 - x0, 0.22, z1 - z0) });
  };
  planks(-30, 46, 30, 56, -1.4);
  planks(-4, 56, 4, 65, -1.4);
  b.stairs(-6, 46, 6, 48.6, -1.4, 0, 'z', -1, 'concrete', 5);

  // ------------------------------------------------------------------ Geländer am Rand
  rail('x', -34, -6, 45.9);
  rail('x', 6, 40, 45.9);
  rail('z', -41.5, -24, 53.9);
  rail('x', 54, 60, -23.9);
  rail('z', -24, -22, 59.9);
  rail('z', 14.6, 22, 59.9);
  rail('z', -44, -24, -53.9);
  rail('x', -53, -39.5, 11.9);
  rail('z', -52, -38, -25.9, 3);
  rail('z', -52, -38, 25.9, 3);
  rail('x', -26, -12, -38.1, 3);
  rail('x', 12, 26, -38.1, 3);

  // ------------------------------------------------------------------ Signalplatz: Becken und schwebender Ring
  const R = 8.5,
    RIM = 0.45;
  for (let z = -R; z < R - 1e-6; z += 0.5) {
    const zc = Math.abs(z + 0.25);
    const out = Math.sqrt(Math.max(0, R * R - zc * zc)),
      inn = Math.sqrt(Math.max(0, (R - 0.7) * (R - 0.7) - zc * zc));
    if (inn < 0.3) solid(-out, 0, z, out, RIM, z + 0.5);
    else {
      solid(-out, 0, z, -inn, RIM, z + 0.5);
      solid(inn, 0, z, out, RIM, z + 0.5);
    }
  }
  piece('halo', 0, 0, 0, 0, { size: V(R, 9.2, 5.6) });
  // vier Arme tragen den Ring; die Achsen des Platzes bleiben frei
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2,
      x = Math.cos(a) * 10,
      z = Math.sin(a) * 10;
    solid(x - 0.55, 0, z - 0.55, x + 0.55, 3, z + 0.55, 'metal_dark');
  }

  // Pflanzbeete in den vier Ecken des Platzes, dazwischen bleiben breite Achsen frei
  const bed = (x0: number, z0: number, x1: number, z1: number, trees: [number, number, 'palm' | 'acacia' | 'sakura'][], y = 0, h = 0.45) => {
    solid(x0, y, z0, x1, y + h, z1, 'concrete');
    piece('bed', (x0 + x1) / 2, y, (z0 + z1) / 2, 0, { size: V(x1 - x0, h, z1 - z0) });
    b.decor('fernbed', (x0 + x1) / 2, y + h - 0.06, (z0 + z1) / 2, { size: V(x1 - x0 - 0.5, 0, z1 - z0 - 0.5) });
    for (const [x, z, k] of trees) b.decor(k, x, y + h - 0.06, z);
  };
  bed(-27, -21, -13, -17.5, [[-24, -19.2, 'acacia'], [-16, -19.4, 'palm']]);
  bed(-27, -17.5, -23.5, -8, [[-25.2, -11, 'palm']]);
  bed(13, -21, 27, -17.5, [[16, -19.4, 'palm'], [24, -19.2, 'acacia']]);
  bed(23.5, -17.5, 27, -8, [[25.2, -11, 'palm']]);
  bed(13, 14, 24, 17.5, [[15.5, 15.8, 'palm'], [21.5, 15.6, 'acacia']]);
  bed(-24, 14, -13, 17.5, [[-15.5, 15.8, 'palm'], [-21.5, 15.6, 'acacia']]);
  bed(-26, -37.6, -14, -34.6, [[-23, -36.1, 'palm'], [-17, -36.1, 'palm']], 0, 0.6);
  bed(14, -37.6, 26, -34.6, [[17, -36.1, 'palm'], [23, -36.1, 'palm']], 0, 0.6);
  // Bänke: Sitzfläche 0,45 m
  const bench = (x: number, z: number, yaw: number, y = 0) => {
    const q = Math.abs(Math.sin(yaw)) > 0.5;
    solid(x - (q ? 0.28 : 1.1), y, z - (q ? 1.1 : 0.28), x + (q ? 0.28 : 1.1), y + 0.45, z + (q ? 1.1 : 0.28), 'wood');
    piece('bench', x, y, z, yaw);
  };
  bench(-19, -16.6, 0);
  bench(19, -16.6, 0);
  bench(-22.6, -12, PI / 2);
  bench(22.6, -12, -PI / 2);
  bench(18.5, 13.1, PI);
  bench(-18.5, 13.1, PI);
  for (const x of [-27, -14, 14, 27]) bench(x, 44.6, 0);
  for (const x of [-20, 20]) bench(x, 54.9, 0, -1.4);
  bench(-20, -40.2, PI, 3);
  bench(20.5, -44.5, PI, 3);

  // Lichtlinien im Boden führen vom Platz zu den Bereichen
  const path = (color: number, ...pts: [number, number][]) => {
    for (let i = 1; i < pts.length; i++) piece('path', pts[i - 1][0], 0, pts[i - 1][1], 0, { to: V(pts[i][0], 0, pts[i][1]), color });
  };
  for (const s of [-1, 1]) {
    path(HUB_COLOR.ranked, [s * 1.6, -11.4], [s * 1.6, -32]);
    path(HUB_COLOR.info, [s * 1.6, 11.4], [s * 1.6, 45.6]);
  }
  path(HUB_COLOR.unranked, [11.4, -2], [42.5, -2]);
  path(HUB_COLOR.zombie, [-11.4, -2], [-46, -2]);
  path(HUB_COLOR.arsenal, [10, 5.6], [29.5, 5.6], [29.5, 34], [39.6, 34]);
  path(HUB_COLOR.training, [9.4, -7.4], [30.5, -7.4], [30.5, -42]);
  path(HUB_COLOR.fame, [-9.4, -7.4], [-30.5, -7.4], [-30.5, -40.5]);
  path(HUB_COLOR.bar, [-9.4, 7.4], [-27, 7.4], [-27, 21.6]);

  // ------------------------------------------------------------------ Norden: Signal-Arena (Ranked)
  b.stairs(-12, -38, 12, -32, 0, 3, 'z', -1, 'terrazzo', 10);
  // Treppenwangen mit Lichtband
  for (const s of [-1, 1]) solid(s * 12, 0, -38, s * 13.2, 3.3, -32, 'concrete');
  solid(-26, 3, -62, -5.2, 17, -52, 'plaster_white');
  solid(5.2, 3, -62, 26, 17, -52, 'plaster_white');
  solid(-5.2, 11.4, -62, 5.2, 17, -52, 'plaster_white');
  solid(-5.2, 3, -62, 5.2, 11.4, -54.6, 'metal_dark');
  for (const s of [-1, 1]) for (const x of [7.4, 11.4, 15.4, 19.4, 23.4]) solid(s * x - 0.35, 3, -49.4, s * x + 0.35, 15, -47.8, 'plaster_white');
  piece('arena', 0, 3, -52, 0, { size: V(52, 14, 10), color: HUB_COLOR.ranked });
  piece('gate', 0, 3, -53.6, 0, { size: V(9.6, 7.6, 1.2), color: HUB_COLOR.ranked, text: 'ranked' });
  station({ id: 'ranked', panel: 'ranked', name: 'SIGNAL ARENA', hint: 'Ranked 5v5 – gewertete Spiele mit Rang', pos: V(0, 3, -52.8), yaw: 0, reach: [4.8, 1.8], color: HUB_COLOR.ranked, gate: true, arrive: at(0, 3, -43.5, 0) });

  // ------------------------------------------------------------------ Osten: Terminal (Karten und offene Modi)
  solid(58.4, 0, -22, 60, 7.5, 14.6, 'plaster_white');
  const maps: [string, string][] = [['dustfront', 'DUSTFRONT'], ['ironworks', 'IRONWORKS'], ['neon', 'NEON DISTRICT'], ['frostline', 'FROSTLINE'], ['terrarium', 'TERRARIUM']];
  maps.forEach(([map, name], i) => {
    const z = -18.4 + i * 7.3;
    for (const s of [-1, 1]) solid(56.6, 0, z + s * 2.5 - 0.3, 58.4, 4.4, z + s * 2.5 + 0.3, 'metal_dark');
    solid(56.6, 4.4, z - 2.8, 58.4, 5, z + 2.8, 'metal_dark');
    piece('gate', 57.5, 0, z, -PI / 2, { size: V(4.4, 4.3, 1.8), color: HUB_COLOR.unranked, text: map });
    station({ id: map, panel: 'unranked', name, hint: 'Unranked, Deathmatch, Arms Race oder gegen Bots', pos: V(57.2, 0, z), yaw: -PI / 2, reach: [2.1, 1.3], color: HUB_COLOR.unranked, gate: true, map, arrive: at(51, 0, z, -PI / 2) });
  });
  for (const z of [-20, -8.6, 2.8, 14]) solid(43.6, 0, z - 0.25, 44.1, 8.6, z + 0.25, 'plaster_white');
  b.box(41, 8.6, -23, 60, 8.9, 16, 'glass', { style: 'proxy', shootThrough: true });
  // Auskunft in der Halle
  solid(48.4, 0, -3.6, 50.6, 1.1, 0, 'wood');
  piece('terminal', 50.5, 0, -3.5, -PI / 2, { size: V(39, 8.6, 19), color: HUB_COLOR.unranked });
  station({ id: 'unranked', panel: 'unranked', name: 'TERMINAL', hint: 'Alle offenen Modi und Karten', pos: V(47.6, 0, -1.8), yaw: -PI / 2, reach: [2.2, 1.3], color: HUB_COLOR.unranked, arrive: at(43, 0, -1.8, -PI / 2) });

  // ------------------------------------------------------------------ Westen: Quarantäne (Zombie Escape)
  solid(-60, 0, -24, -56.2, 8, 12, 'concrete_dark');
  const ze: [string, string, string][] = [['ze_outbreak', 'ZE OUTBREAK', 'Flucht durch die Quarantänezone'], ['ze_lasttrain', 'ZE LAST TRAIN', 'Der letzte Zug aus der Industriestadt'], ['ze_whiteout', 'ZE WHITEOUT', 'Schneesturm über der Polarstation']];
  ze.forEach(([map, name, hint], i) => {
    const z = -17 + i * 11;
    piece('gate', -55.4, 0, z, PI / 2, { size: V(5, 4.6, 1.6), color: HUB_COLOR.zombie, text: map });
    station({ id: map, panel: 'zombie', name, hint, pos: V(-55, 0, z), yaw: PI / 2, reach: [2.4, 1.4], color: HUB_COLOR.zombie, gate: true, map, arrive: at(-47, 0, z, PI / 2) });
  });
  for (const [z0, z1] of [[-24, -19.7], [-14.3, -8.7], [-3.3, 2.3], [7.7, 12]]) solid(-56.2, 0, z0, -53, 8, z1, 'concrete_dark');
  for (const z of [-17, -6, 5]) solid(-56.2, 5, z - 2.7, -53, 8, z + 2.7, 'concrete_dark');
  piece('quarantine', -53, 0, -6, PI / 2, { size: V(36, 8, 7), color: HUB_COLOR.zombie });
  b.container(-42, -20.4, 'x', 'container_green');
  b.container(-41.4, -20.2, 'x', 'container_yellow', 2.6);
  b.decor('ambulance', -40.5, 0, 6.2, { yaw: PI / 2 });
  for (const [x, z] of [[-49, -11.4], [-49, -0.6]] as const) b.decor('barrier', x, 0, z, { yaw: PI / 2 });
  b.barrels(-51.8, -11.6);

  // ------------------------------------------------------------------ Nordosten: Proving Grounds
  solid(26, 0, -48, 54, 6.4, -45.4, 'concrete_dark');
  for (const [x0, x1] of [[26, 29.6], [34.4, 37.6], [42.4, 45.6], [50.4, 54]]) solid(x0, 0, -45.4, x1, 6.4, -42.6, 'concrete');
  for (const x of [32, 40, 48]) solid(x - 2.4, 4.2, -45.4, x + 2.4, 6.4, -42.6, 'concrete');
  piece('range', 40, 0, -42.6, 0, { size: V(28, 6.4, 5.4), color: HUB_COLOR.training });
  const training: [string, HubStation['panel'], string, string][] = [
    ['training', 'training', 'RANGE', 'Zielscheiben, Bewegungsstrecke und Bots zum Üben'],
    ['tutorial', 'tutorial', 'BASIC TRAINING', 'Die wichtigsten Griffe in wenigen Minuten'],
    ['nades', 'nades', 'GRENADE LAB', 'Würfe auf den echten Karten lernen'],
  ];
  training.forEach(([id, panel, name, hint], i) => {
    const x = 32 + i * 8;
    piece('gate', x, 0, -44.4, 0, { size: V(4.4, 4, 1.4), color: HUB_COLOR.training, text: id });
    station({ id, panel, name, hint, pos: V(x, 0, -44), yaw: 0, reach: [2.2, 1.2], color: HUB_COLOR.training, gate: true, arrive: at(x, 0, -36.5, 0) });
  });

  // ------------------------------------------------------------------ Nordwesten: Ruhmeshalle
  solid(-54, 0, -48, -26, 7, -46.6, 'plaster_white');
  const fame: [string, HubStation['panel'], string, string][] = [
    ['leaderboard', 'leaderboard', 'LEADERBOARD', 'Die besten Spieler der Saison'],
    ['profile', 'profile', 'PROFILE', 'Dein Rang, dein Emblem, deine Belohnungen'],
    ['stats', 'stats', 'STATS', 'Deine Werte aus allen Spielen'],
    ['replays', 'replays', 'REPLAYS', 'Gespielte Runden noch einmal ansehen'],
  ];
  fame.forEach(([id, panel, name, hint], i) => {
    const x = -30 - i * 6.4;
    solid(x - 2.2, 0, -46.6, x + 2.2, 0.35, -45.2, 'terrazzo');
    piece('board', x, 0.35, -46.4, 0, { size: V(4.2, 5, 0.4), color: HUB_COLOR.fame, text: id });
    station({ id, panel, name, hint, pos: V(x, 0, -44), yaw: 0, reach: [2.2, 1.6], color: HUB_COLOR.fame, arrive: at(x, 0, -39, 0) });
  });
  for (const x of [-52.6, -46, -39.6, -33.2, -27.2]) solid(x - 0.35, 0, -41.35, x + 0.35, 6.4, -40.65, 'plaster_white');
  piece('fame', -40, 0, -44, 0, { size: V(28, 7, 8), color: HUB_COLOR.fame });

  // ------------------------------------------------------------------ Südosten: Arsenal (Waffen, Kisten, Kleidung), Dachterrasse darüber
  const AR = 4.6;
  solid(59, 0, 22, 60, AR - 0.4, 46, 'concrete');
  solid(40, 0, 22, 59, AR - 0.4, 22.4, 'concrete');
  solid(40, 0, 45.6, 59, AR - 0.4, 46, 'concrete');
  deck(40, 22, 60, 46, AR, 'larch');
  for (const z of [30, 38]) {
    solid(49, 0, z - 0.15, 59, AR - 0.4, z + 0.15, 'plaster_white');
    solid(40, 0, z - 0.4, 40.8, AR - 0.4, z + 0.4, 'metal_dark');
  }
  // Schaufenster nach Westen mit drei breiten Eingängen
  for (const [z0, z1] of [[22.4, 24], [28, 29.6], [30.4, 32], [36, 37.6], [38.4, 40], [44, 45.6]]) b.box(40.1, 0, z0, 40.3, 3.4, z1, 'glass', { style: 'proxy', shootThrough: true });
  solid(40, 3.4, 22.4, 40.4, AR - 0.4, 45.6, 'metal_dark');
  piece('arsenal', 50, 0, 34, -PI / 2, { size: V(24, AR, 20), color: HUB_COLOR.arsenal });
  solid(56.4, 0, 23.4, 58.8, 1, 28.6, 'metal_dark'); // Werktisch vor der Waffenwand
  solid(52.6, 0, 32.4, 55.4, 0.5, 35.6, 'metal_dark'); // Sockel der Kiste
  solid(54.6, 0, 40.2, 57.4, 0.25, 43.8, 'terrazzo'); // Podest vor dem Spiegel
  // Schaufenster: Sockel mit Waffen (z 23,2 / 28,8 / 31,2 / 36,8) und zwei Puppen (39,2 / 44,8)
  for (const z of [23.2, 28.8, 31.2, 36.8]) solid(41.29, 0, z - 0.31, 41.91, 1.04, z + 0.31, 'metal_dark');
  for (const z of [39.2, 44.8]) solid(41.15, 0, z - 0.45, 42.05, 0.24, z + 0.45, 'metal_dark'), solid(41.35, 0.24, z - 0.25, 41.85, 2.05, z + 0.25, 'metal_dark');
  station({ id: 'weapons', panel: 'weapons', name: 'ARMORY', hint: 'Waffen ansehen und Skins anlegen', pos: V(55, 0, 26), yaw: -PI / 2, reach: [2.6, 1.7], color: HUB_COLOR.arsenal, arrive: at(47, 0, 26, -PI / 2) });
  station({ id: 'cases', panel: 'cases', name: 'DEPOT', hint: 'Verdiente Kisten öffnen', pos: V(51.4, 0, 34), yaw: -PI / 2, reach: [2, 1.6], color: HUB_COLOR.arsenal, arrive: at(45, 0, 34, -PI / 2) });
  station({ id: 'outfit', panel: 'outfit', name: 'ATELIER', hint: 'Kleidung, Handschuhe und Figur wählen', pos: V(53.4, 0, 42), yaw: -PI / 2, reach: [2, 1.6], color: HUB_COLOR.arsenal, arrive: at(47, 0, 42, -PI / 2) });

  // ------------------------------------------------------------------ Südwesten: Hafenbar und Strand
  solid(-32, 0, 21, -18, 3.1, 21.4, 'wood');
  solid(-31, 0, 23.6, -19, 1.1, 24.3, 'wood');
  for (const x of [-31.8, -28, -22, -18.2]) solid(x - 0.12, 0, 28.7, x + 0.12, 3.2, 28.94, 'metal_dark');
  b.box(-32.6, 3.3, 20.6, -17.4, 3.5, 29.6, 'larch', { style: 'proxy' });
  piece('bar', -25, 0, 25, 0, { size: V(14.4, 3.3, 8.4), color: HUB_COLOR.bar });
  station({ id: 'friends', panel: 'friends', name: 'HARBOR BAR', hint: 'Mit Freunden treffen und zusammen spielen', pos: V(-25, 0, 25.4), yaw: 0, reach: [5, 1.2], color: HUB_COLOR.bar, arrive: at(-25, 0, 32, 0) });
  for (const x of [-29.5, -27, -23, -20.5]) solid(x - 0.18, 0, 24.67, x + 0.18, 0.78, 25.03, 'wood'); // Hocker
  for (const [x, z] of [[-29, 32.2], [-21, 32.2]]) solid(x - 0.35, 0, z - 0.35, x + 0.35, 0.74, z + 0.35, 'wood');
  const lounger = (x: number, z: number, y: number) => {
    piece('sunbed', x, y, z, -PI / 2);
    solid(x - 1, y - 0.2, z - 0.35, x + 1, y + 0.36, z + 0.35, 'wood');
    solid(x + 1.54, y, z + 1.34, x + 1.66, y + 2.4, z + 1.46, 'wood');
    piece('parasol', x + 1.6, y + 0.15, z + 1.4, 0, { color: z % 12 === 9 ? HUB_COLOR.ranked : 0xf2ede2 });
  };
  for (const [x, z] of [[-41, 21], [-41, 27], [-41, 33], [-41, 39]] as const) lounger(x, z, (-3.1 * (-34 - x)) / 24);
  // Dachterrasse: Beete, Liegen und Bänke zum Sonnenuntergang; der Weg der Sprungstrecke (Ecke 42…46 × 43…46 zum Ausguck) bleibt frei
  bed(46.5, 22.7, 53.5, 24.3, [[48.2, 23.5, 'palm'], [51.8, 23.5, 'palm']], AR);
  bed(41.2, 27.5, 42.8, 35.5, [[42, 29.4, 'palm'], [42, 33.6, 'palm']], AR);
  lounger(48.6, 27, AR);
  lounger(48.6, 30.6, AR);
  bench(44, 29.6, PI / 2, AR);
  bench(44, 33.4, PI / 2, AR);
  for (const [x, z] of [[-36.4, 17.6], [-37.6, 24], [-36.2, 30.4], [-37.8, 36.4], [-36, 43]] as const) b.decor('palm', x, (-3.1 * (-34 - x)) / 24 - 0.05, z);

  // ------------------------------------------------------------------ Süden: Anleger mit Fähre, Auskunft
  solid(5, -4, 57, 13, -0.9, 65.8, 'metal_dark');
  solid(6.2, -0.9, 60.4, 11.8, 1.7, 65, 'plaster_white');
  piece('ferry', 9, -0.9, 61.4, 0, { size: V(8, 2.6, 8.8) });
  solid(4.4, 0, 35.4, 5.6, 2.3, 35.9, 'metal_dark');
  piece('board', 5, 0, 35.65, 0, { size: V(1.2, 2.3, 0.4), color: HUB_COLOR.info, text: 'info' });
  station({ id: 'info', panel: 'info', name: 'INFO DESK', hint: 'Was es hier gibt, Einstellungen und Mitwirkende', pos: V(5, 0, 36.6), yaw: 0, reach: [1.4, 1.1], color: HUB_COLOR.info, arrive: at(0, 0, 40, 0) });

  // Tor zur Bohrinsel: steht mit dem Rücken zum Meer auf der Promenade
  for (const x of [17.6, 23.4]) solid(x - 0.5, 0, 44.2, x + 0.5, 6.2, 45.6, 'metal_dark');
  solid(18.1, 4.2, 44.2, 22.9, 6.2, 45.6, 'metal_dark');
  piece('rigGate', 20.5, 0, 44.9, PI, { size: V(6.8, 6.2, 1.4), color: HUB_COLOR.shift });
  piece('gate', 20.5, 0, 45, PI, { size: V(4.4, 4.1, 1.4), color: HUB_COLOR.shift, text: 'blacktide' });
  station({ id: 'blacktide', panel: 'shift', name: 'LAST SHIFT', hint: 'Zehn Wellen auf der Bohrinsel BLACKTIDE überstehen', pos: V(20.5, 0, 44.7), yaw: PI, reach: [2.1, 1.2], color: HUB_COLOR.shift, gate: true, map: 'blacktide', arrive: at(20.5, 0, 37.6, PI) });

  // ------------------------------------------------------------------ Oberer Rundweg: Terrasse → Terminal → Dach des Arsenals
  b.stairs(15, -41.5, 20.4, -38.5, 3, AR, 'x', 1, 'terrazzo', 6);
  deck(20.4, -41.5, 40, -38.5, AR);
  deck(36, -38.5, 40, 22, AR);
  deck(40, 18.5, 44, 22, AR);
  b.stairs(28, 8, 36, 11, 0, AR, 'x', 1, 'terrazzo', 16);
  b.stairs(44, 18.5, 52, 21.5, 0, AR, 'x', -1, 'terrazzo', 16);
  rail('x', 20.4, 40, -41.4, AR);
  rail('x', 20.4, 36, -38.6, AR);
  rail('z', -38.6, 8, 36.1, AR);
  rail('z', 11, 22, 36.1, AR);
  rail('z', -41.4, 18.5, 39.9, AR);
  rail('x', 40, 44, 18.6, AR);
  rail('x', 36, 40, 21.9, AR);
  rail('z', 22, 46, 40.1, AR);
  rail('x', 44, 60, 22.1, AR);
  rail('z', 22, 46, 59.9, AR);
  rail('x', 40.1, 42, 45.9, AR);
  rail('x', 46, 60, 45.9, AR);
  posts(0, AR - 0.4, [38, -34], [38, -24], [38, -13], [38, 2], [38, 14.6], [30, -40]);

  // ------------------------------------------------------------------ Sprungstrecke: vom Steg über Pontons aufs Dach und zum Ausguck
  const pontoons: [number, number, number][] = [[33, -1.45, 51.2], [36.4, -1.2, 52.8], [39.8, -0.9, 51.2], [43.2, -0.5, 52.8], [46.6, -0.05, 51.2], [50, 0.45, 52.4], [53.2, 0.95, 50.8]];
  for (const [x, y, z] of pontoons) {
    solid(x - 1.1, y - 0.5, z - 1.1, x + 1.1, y, z + 1.1, 'metal');
    piece('pontoon', x, y, z, 0, { size: V(2.2, 0.5, 2.2), color: HUB_COLOR.info });
  }
  for (const [x, y] of [[54.4, 1.6], [51.2, 2.35], [48, 3.1], [44.8, 3.85]]) {
    solid(x - 1.3, y - 0.25, 46, x + 1.3, y, 48.2, 'metal');
    piece('pontoon', x, y, 47.1, 0, { size: V(2.6, 0.25, 2.2), color: HUB_COLOR.info });
  }
  for (const [x, z, h] of [[48, 40, 0.75], [51.4, 37.4, 1.5], [54.8, 34.4, 2.25]] as const) solid(x - 1.1, AR, z - 1.1, x + 1.1, AR + h, z + 1.1, 'metal'), piece('pontoon', x, AR + h, z, 0, { size: V(2.2, h, 2.2), color: HUB_COLOR.info });
  // Ausguck
  solid(54.6, AR + 2.7, 27, 59.4, AR + 3, 31.8, 'metal_dark');
  for (const [x, z] of [[55, 27.4], [59, 27.4], [55, 31.4], [59, 31.4]]) solid(x - 0.15, AR, z - 0.15, x + 0.15, AR + 2.7, z + 0.15, 'metal_dark');
  piece('pontoon', 57, AR + 3, 29.4, 0, { size: V(4.8, 0.3, 4.8), color: HUB_COLOR.info, text: 'ausguck' });
  b.def.floors.push({ x0: 54.6, z0: 27, x1: 59.4, z1: 31.8, y: AR + 3 });

  // Wegweiser
  for (const [x, z] of [[-9.4, 33], [30.2, -26]] as const) {
    solid(x - 0.12, 0, z - 0.12, x + 0.12, 3, z + 0.12, 'metal_dark');
    piece('post', x, 0, z);
  }

  // ------------------------------------------------------------------ Lampen
  for (const [x, z] of [[-10, 38], [10, 38], [-24, 38], [24, 38], [-31.4, -27.4], [31.6, -14], [-31.4, 9.4], [12, 28], [-12, 28], [-46, -34], [46, -34], [-37, 3], [50, 16]] as const) b.decor('lamp', x, 0, z, { color: 0xffd9a0 });
  for (const x of [-24, -12, 12, 24]) b.decor('lamp', x, -1.4, 55.3, { color: 0xffd9a0 });
  const L = (x: number, y: number, z: number, c: number, i = 8, d = 14, imp = false) => b.light(x, y, z, c, i, d, imp);
  L(0, 5, 0, 0xffb070, 14, 20, true);
  L(0, 7, -51, HUB_COLOR.ranked, 16, 20, true);
  for (const x of [-16, 16]) L(x, 9, -46, 0xffd0a0, 12, 18);
  for (const z of [-15, -3.5, 8]) L(52, 7.6, z, 0xdcecff, 10, 15);
  for (const z of [-17, -6, 5]) L(-52.6, 2.6, z, HUB_COLOR.zombie, 3, 7, z === -6);
  for (const z of [-11.5, -0.5]) L(-49.5, 7, z, 0xe8f0e4, 7, 15);
  for (const x of [32, 40, 48]) L(x, 3.6, -41.8, 0xffdf9a, 6, 10);
  L(-40, 5, -43, 0xffe2b0, 10, 16);
  for (const z of [26, 34, 42]) L(51, 3.7, z, z === 34 ? 0xd9a0ff : 0xfff0e0, 9, 12, z === 34);
  L(-25, 2.9, 25, 0xffc080, 9, 11, true);
  for (const [x, z] of [[-10, 38], [10, 38], [-31.4, -27.4], [31.6, -14], [-31.4, 9.4], [12, 28], [-12, 28]]) L(x, 3.9, z, 0xffd9a0, 6, 11);

  // ------------------------------------------------------------------ Ankunft: Promenade am Anleger, Blick über den Platz zur Arena
  for (let r = 0; r < 3; r++) for (let c = 0; c < 8; c++) b.spawn(1, (c - 3.5) * 1.5, 38.6 + r * 1.7, 0);
  b.spawn(2, 0, 40, 0);

  const c = (n: string, x0: number, z0: number, x1: number, z1: number, y = 0, h = 8) => b.callout(n, x0, z0, x1, z1, y, h);
  c('Lookout', 54.6, 27, 59.4, 31.8, AR + 3, 4);
  c('Rooftop', 40, 22, 60, 46, AR, 4);
  c('Upper Walk', 20.4, -41.5, 40, 22, AR, 4);
  c('Signal Arena', -26, -62, 26, -32, 0, 20);
  c('Proving Grounds', 26, -48, 54, -24);
  c('Hall of Fame', -54, -48, -26, -24);
  c('Terminal', 34, -24, 60, 18);
  c('Quarantine', -60, -24, -34, 12);
  c('Arsenal', 34, 18, 60, 46);
  c('Harbor Bar', -33, 20, -17, 34);
  c('Beach', -58, 12, -34, 46, -2, 8);
  c('Pier', -30, 46, 60, 66, -1.4);
  c('Promenade', -34, 34, 34, 46);
  c('Signal Square', -34, -32, 34, 34);

  // ------------------------------------------------------------------ Die Leute: neben ihrer Station, nie im Weg zu ihr
  const folk: HubFolk[] = [];
  /** `to` = Richtung, in die jemand schaut (0 = +z) */
  const person = (who: string, x: number, z: number, to: number, y = 0) => {
    folk.push({ who, pos: V(x, y, z), yaw: to + PI });
    solid(x - 0.24, y, z - 0.24, x + 0.24, y + 1.8, z + 0.24, 'plaster_white');
  };
  person('antenne', 7.1, 37.2, -0.3);
  person('kamin', 51.6, -41.7, -0.3);
  person('wespe', 36, -41.8, 0.2);
  person('elster', 50, 36.5, -PI / 2);
  person('uhu', 55.7, -0.15, -PI / 2);
  person('amboss', 54, 29.1, -PI / 2 - 0.3);
  person('prisma', -39.6, -40, 0.2);
  person('bollwerk', 6.2, -50.5, -0.2, 3);
  person('kutter', 16.9, 43.1, PI + 0.3);
  person('hydrant', -52.1, -21, PI / 2 + 0.2);
  person('polar', -19.4, 26.3, 0.3);
  person('rune', 52, 44.6, -PI / 2 - 0.4);

  const spots = buildLowtide(b, piece);

  b.def.hub = {
    sea: SEA,
    // Uferlinien für das Meeresrauschen: Norden, Osten, Steg, Strand, Westen
    shore: [[-26, -62, 26, -62], [60, -24, 60, 46], [-30, 56, 30, 56], [-54, 12, -54, 46], [-60, -24, -60, 12], [-72, 58, -104, 74], [-120, 84, -160, 62], [-180, 36, -178, 60], [-176, 0, -150, -28], [-120, -24, -100, -12]],
    stations,
    spots,
    pieces,
    folk,
    course: {
      name: 'Jump Course',
      gates: [zone(29.2, -1.6, 49.8, 34.1, 1, 52.2), zone(52.1, 0.8, 49.7, 54.3, 3, 51.9), zone(42.4, 4.4, 43, 46, 7, 46.4), zone(54.6, AR + 2.9, 27, 59.4, AR + 6, 31.8)],
    },
  };
  return b.def;
}
