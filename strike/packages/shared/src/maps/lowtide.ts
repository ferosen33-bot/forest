import { hash32, type Vec3 } from '../math';
import { GROUND, Terrain } from '../world/terrain';
import type { DecorKind, HubPiece, HubSpot, MaterialId, SpawnPoint } from '../world/types';
import type { MapBuilder } from './builder';
import { lowtideLand, PADS, TIDE, TRAILS } from './lowtideLand';
import { buildLunaPier } from './lunaPier';
import { ROCKS } from './rocks.gen';

/**
 * LOWTIDE: Was auf der natürlichen Hälfte der Insel steht – Steg hinüber, Feuerstelle, Funkstation, Laternensteg, Felsen
 * und Bäume. Die Form des Bodens kommt aus lowtideLand.ts, gezeichnet wird in render/island/.
 */
const PI = Math.PI;
const V = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
type RockId = keyof typeof ROCKS;
type Piece = (kind: HubPiece['kind'], x: number, y: number, z: number, yaw?: number, extra?: Partial<HubPiece>) => void;

/** Höhe der Stege über dem Wasser, wie am großen Anleger */
const DECK = -1.4;

/** Abstand zum Rand des nächsten Wegs (m) */
export function trailGap(x: number, z: number): number {
  let best = 1e9;
  for (const t of TRAILS)
    for (let i = 1; i < t.pts.length; i++) {
      const [ax, , az] = t.pts[i - 1],
        [bx, , bz] = t.pts[i],
        dx = bx - ax,
        dz = bz - az,
        k = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      best = Math.min(best, Math.sqrt((x - ax - dx * k) ** 2 + (z - az - dz * k) ** 2) - t.w);
    }
  return best;
}

/** Laterne: Arm zur Seite und wie tief sie darunter hängt */
export const LANTERN_ARM = 0.27,
  LANTERN_DROP = 0.64;
export const lampSpot = (p: { pos: { x: number; y: number; z: number }; yaw: number; size?: { y: number } }) => ({
  x: p.pos.x + Math.cos(p.yaw) * LANTERN_ARM,
  y: p.pos.y + p.size!.y - LANTERN_DROP,
  z: p.pos.z - Math.sin(p.yaw) * LANTERN_ARM,
});

export function buildLowtide(b: MapBuilder, piece: Piece): HubSpot[] {
  const land = new Terrain((b.def.terrain = lowtideLand()));
  const g = (x: number, z: number) => Math.max(land.height(x, z), TIDE - 6);
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId, open = false) => b.box(x0, y0, z0, x1, y1, z1, mat, { style: 'proxy', ...(open ? { shootThrough: true } : null) });
  const L = (x: number, y: number, z: number, c: number, i: number, d: number, imp = false) => b.light(x, y, z, c, i, d, imp);
  const at = (x: number, z: number, yaw: number, y = g(x, z)): SpawnPoint => ({ pos: V(x, y, z), yaw });
  /** Schräg liegender Balken als Kette kleiner Kästen (Kollision ist immer achsparallel) */
  const beam = (x: number, y: number, z: number, yaw: number, len: number, h: number, w: number, mat: MaterialId) => {
    const n = Math.max(1, Math.round((len / w) * Math.min(1, Math.abs(Math.sin(yaw * 2)) + 0.2))),
      c = Math.cos(yaw),
      s = Math.sin(yaw),
      hx = ((len / n) * Math.abs(c) + w * Math.abs(s)) / 2,
      hz = ((len / n) * Math.abs(s) + w * Math.abs(c)) / 2;
    for (let i = 0; i < n; i++) {
      const k = ((i + 0.5) / n - 0.5) * len,
        px = x + c * k,
        pz = z - s * k;
      solid(px - hx, y, pz - hz, px + hx, y + h, pz + hz, mat);
    }
  };

  // ------------------------------------------------------------------ Stege
  const planks = (x0: number, z0: number, x1: number, z1: number, y = DECK) => {
    b.box(x0, y - 0.22, z0, x1, y, z1, 'larch');
    b.def.floors.push({ x0, z0, x1, z1, y });
    piece('planks', (x0 + x1) / 2, y, (z0 + z1) / 2, 0, { size: V(x1 - x0, 0.22, z1 - z0) });
  };
  /** Seilgeländer entlang x oder z */
  const rope = (axis: 'x' | 'z', a0: number, a1: number, c: number, y = DECK) => {
    const m = (a0 + a1) / 2,
      t = 0.06;
    if (axis === 'x') solid(a0, y, c - t, a1, y + 0.95, c + t, 'wood', true);
    else solid(c - t, y, a0, c + t, y + 0.95, a1, 'wood', true);
    piece('rope', axis === 'x' ? m : c, y, axis === 'x' ? c : m, axis === 'x' ? 0 : PI / 2, { size: V(a1 - a0, 0.95, 0.12) });
  };
  const lantern = (x: number, z: number, y = g(x, z), h = 1.9, light = 4) => {
    solid(x - 0.07, y - 0.3, z - 0.07, x + 0.07, y + h, z + 0.07, 'wood');
    const p = { pos: V(x, y, z), yaw: hash32(Math.round(x * 4), Math.round(z * 4), 5) % 7, size: V(0.14, h, 0.14) };
    piece('lantern', x, y, z, p.yaw, { size: p.size });
    const s = lampSpot(p);
    L(s.x, s.y, s.z, 0xffa857, light, 9);
  };

  // Hinüber: drei versetzte Stücke, in der Mitte eine Nische mit Bank zum Stehenbleiben
  planks(-43, 49.8, -30, 52.2);
  planks(-57, 50.5, -43, 52.9);
  planks(-51.6, 47.9, -47.4, 50.5);
  planks(-72, 49.9, -57, 52.3);
  rope('x', -43, -30, 49.86);
  rope('x', -43, -30, 52.14);
  rope('x', -57, -43, 52.84);
  rope('x', -47.4, -43, 50.56);
  rope('x', -57, -51.6, 50.56);
  rope('z', 47.96, 50.5, -47.46);
  rope('z', 47.96, 50.5, -51.54);
  rope('x', -51.6, -47.4, 47.96);
  rope('x', -70.4, -57, 49.96);
  rope('x', -70.4, -57, 52.24);
  piece('bench', -49.5, DECK, 48.5, 0);
  solid(-50.5, DECK, 48.25, -48.5, DECK + 0.45, 48.75, 'wood');
  for (const [x, z, l] of [[-34, 52.05, 4], [-42.9, 49.95, 4], [-50, 52.75, 4], [-56.9, 50.65, 4], [-63.5, 52.15, 4], [-70.3, 50.05, 4], [-70.3, 52.15, 5]] as const) lantern(x, z, DECK, 1.7, l);

  // ------------------------------------------------------------------ Ankunft: Bogen aus Treibholz, Ruderboot, Bake im Wasser
  const ay = g(-76.4, 51);
  for (const s of [-1, 1]) solid(-76.6, ay - 0.4, 51 + s * 2.35 - 0.2, -76.2, ay + 3.5, 51 + s * 2.35 + 0.2, 'wood');
  piece('arch', -76.4, ay, 51, PI / 2, { size: V(4.7, 3.5, 0.4), text: 'LOWTIDE' });
  lantern(-78.4, 48, undefined, 1.8, 5);
  lantern(-79, 54.4);
  const boat = (x: number, z: number, yaw: number, y = g(x, z)) => {
    beam(x, y - 0.1, z, yaw, 3.4, 0.62, 1.25, 'wood');
    piece('dinghy', x, y, z, yaw, { size: V(3.8, 0.6, 1.4) });
  };
  boat(-81.4, 58.4, 0.5);
  piece('buoy', -47, TIDE, 66);
  piece('buoy', -79, TIDE, 96);

  // ------------------------------------------------------------------ Wegkreuz auf der Wiese
  solid(-104.75, g(-104.6, 43.4) - 0.3, 43.25, -104.45, g(-104.6, 43.4) + 2.6, 43.55, 'wood');
  piece('waymark', -104.6, g(-104.6, 43.4), 43.4, 0, { size: V(0.2, 2.6, 0.2), text: 'BEACH FIRE@-95,66|STATION 88,8@-143,0|GLOW COVE@-108,-8|SUNSET JETTY@-184,44|LUNA PIER@-120,90|SIGNAL BAY@-40,51' });
  lantern(-103.2, 42.6, undefined, 2, 6);

  // ------------------------------------------------------------------ Feuerstelle am Strand
  const fy = g(-95, 67);
  solid(-95.55, fy - 0.1, 66.45, -94.45, fy + 0.34, 67.55, 'concrete');
  piece('firepit', -95, fy, 67);
  L(-95, fy + 0.9, 67, 0xff8e42, 16, 15, true);
  const log = (x: number, z: number, yaw: number, len: number) => {
    const y = g(x, z);
    beam(x, y - 0.1, z, yaw, len - 0.1, 0.5, 0.42, 'wood');
    piece('log', x, y, z, yaw, { size: V(len, 0.42, 0.44) });
  };
  // offen zum Meer hin (Süden): dort sitzt niemand im Bild
  for (const [a, len] of [[-2.75, 2.1], [-1.72, 2.3], [-0.62, 1.8], [2.36, 2]] as const) log(-95 + Math.cos(a) * 2.75, 67 + Math.sin(a) * 2.75, -a + PI / 2, len);
  piece('uke', -92.79, g(-92.79, 66.03), 66.03, 2.19);
  lantern(-98.6, 64, undefined, 1.7, 0);
  lantern(-91.6, 70.4, undefined, 1.7, 0);

  // ------------------------------------------------------------------ Funkhügel: Station 88,8, Gittermast, Fernrohr
  const hx = -146.4,
    hz = 1.6,
    HW = 2.5,
    HD = 1.8;
  let hy = -1e9;
  for (let x = hx - HW; x <= hx + HW + 0.01; x += 0.5) for (let z = hz - HD; z <= hz + HD + 1.41; z += 0.4) hy = Math.max(hy, g(x, z));
  hy = Math.round((hy + 0.08) * 100) / 100;
  solid(hx - HW, hy - 1.4, hz - HD, hx + HW, hy + 2.75, hz + HD, 'wood');
  solid(hx - HW - 0.3, hy + 2.75, hz - HD - 0.35, hx + HW + 0.3, hy + 2.95, hz + HD + 1.35, 'metal');
  // Stufe vor der Tür unter dem Vordach; die Tür ist immer zu
  b.box(hx - HW, hy - 1.4, hz + HD, hx + HW, hy, hz + HD + 1.2, 'larch', { style: 'proxy' });
  for (const s of [-1, 1]) solid(hx + s * (HW - 0.1) - 0.06, hy, hz + HD + 1.05, hx + s * (HW - 0.1) + 0.06, hy + 2.75, hz + HD + 1.17, 'wood');
  piece('hut', hx, hy, hz, 0, { size: V(HW * 2, 2.75, HD * 2) });
  L(hx - 0.9, hy + 1.7, hz + HD + 0.5, 0xffb060, 8, 9, true);
  L(hx + 1.35, hy + 2.4, hz + HD + 0.4, 0xff2a1a, 3, 5);
  const mx = -141.5,
    mz = -4.4,
    my = g(mx, mz);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) solid(mx + sx * 0.95 - 0.16, my - 1, mz + sz * 0.95 - 0.16, mx + sx * 0.95 + 0.16, my + 3.2, mz + sz * 0.95 + 0.16, 'metal');
  solid(mx - 0.95, my + 0.2, mz - 0.95, mx + 0.95, my + 3.2, mz + 0.95, 'metal_grate', true);
  piece('lattice', mx, my, mz, 0, { size: V(2.1, 31, 2.1) });
  const tx = -138.6,
    tz = 4.4,
    ty = g(tx, tz);
  solid(tx - 0.22, ty - 0.2, tz - 0.22, tx + 0.22, ty + 1.35, tz + 0.22, 'metal');
  piece('telescope', tx, ty, tz, 0.5);
  log(-141.6, 6.4, 0.12, 2.2);
  lantern(-137.4, -1.4, undefined, 1.7, 0);
  lantern(-139.6, 13.6, undefined, 1.8, 3);
  lantern(-150.6, 16.6, undefined, 1.8, 0);
  lantern(-127, 28.4, undefined, 1.9, 4);

  // ------------------------------------------------------------------ Laternensteg im Westen, Hängematten: Sonnenuntergang
  planks(-191, 43, -175.5, 45.2);
  planks(-197, 40.8, -191, 47.4);
  rope('x', -191, -178, 43.06);
  rope('x', -191, -178, 45.14);
  rope('z', 40.8, 47.4, -196.94);
  piece('bench', -196, DECK, 44.1, PI / 2);
  solid(-196.25, DECK, 43.1, -195.75, DECK + 0.45, 45.1, 'wood');
  for (const [x, z, l] of [[-178, 43.15, 4], [-184.5, 45.05, 0], [-190.9, 43.15, 0], [-196.8, 47.2, 4], [-196.8, 41, 0], [-191.2, 47.2, 0]] as const) lantern(x, z, DECK, 1.6, l);
  const hammock = (x: number, z: number, yaw: number) => {
    const w = 3.5,
      dx = (Math.cos(yaw) * w) / 2,
      dz = (-Math.sin(yaw) * w) / 2,
      y = Math.max(g(x, z), g(x + dx, z + dz), g(x - dx, z - dz)) - 0.05;
    for (const s of [-1, 1]) solid(x + s * dx - 0.09, y - 0.8, z + s * dz - 0.09, x + s * dx + 0.09, y + 1.9, z + s * dz + 0.09, 'wood');
    beam(x, y + 0.42, z, yaw, 2.1, 0.35, 0.7, 'wood');
    piece('hammock', x, y, z, yaw, { size: V(w, 1.9, 0.9) });
  };
  hammock(-172.6, 50.6, 1.15);
  hammock(-171, 55.2, 1.75);
  boat(-174.6, 39.2, -0.35);

  // ------------------------------------------------------------------ Felsen: große Wände an den Steilküsten, Blöcke am Ufer
  const rock = (id: RockId, x: number, z: number, turn: number, k = 1, sink = 0.15, y = g(x, z) - sink * k, skew = 0) => {
    const q = ((turn % 4) + 4) % 4;
    for (const [x0, y0, z0, x1, y1, z1] of ROCKS[id].boxes) {
      const p = [[x0, z0, x1, z1], [z0, -x1, z1, -x0], [-x1, -z1, -x0, -z0], [-z1, x0, -z0, x1]][q];
      solid(x + p[0] * k, y + y0 * k, z + p[1] * k, x + p[2] * k, y + y1 * k, z + p[3] * k, 'concrete');
    }
    piece('rock', x, y, z, (q * PI) / 2 + skew, { text: id, size: V(k, k, k) });
  };
  // Sitzsteine an der Leuchtbucht: hier steht absichtlich keine Laterne
  rock('boulder_c', -109.6, -8.4, 0, 1.1, 0.25);
  rock('boulder_e', -106.2, -9.6, 1, 1.3, 0.1);
  rock('boulder_d', -112.4, -6.2, 2, 1.3, 0.1);

  // ------------------------------------------------------------------ Bäume: von Hand die wichtigen, der Rest gestreut
  const taken: [number, number, number][] = [];
  const tree = (kind: DecorKind, x: number, z: number, h: number, r: number) => {
    taken.push([x, z, r]);
    b.decor(kind, x, g(x, z) - 0.12, z, { size: V(0, h, 0) });
  };
  // Der blühende Baum am Wegkreuz: das Erste, was man vom Steg aus sieht
  tree('jacaranda', -114.6, 43.4, 15, 9);
  tree('jacaranda', -146, 62, 13, 8);
  tree('jacaranda', -94, 16.5, 12.5, 8);
  for (const [x, z] of [[-84.2, 47], [-83, 45.4], [-88.6, 57], [-90.2, 72.6], [-101.4, 71.6], [-110.4, 74.4], [-168.4, 40.8], [-169.6, 57.6], [-165, 60.4], [-124, 73.6], [-116.4, 75]] as const) tree('palm', x, z, 7 + (hash32(x * 10, z * 10, 3) % 10) / 10, 1.6);
  tree('islandtree', -134.6, -1.6, 4.2, 3);
  tree('islandtree', -151.8, 6.6, 3.6, 3);
  tree('islandtree', -97.4, -13, 3.4, 2.6);

  const free = (x: number, z: number, r: number) =>
    trailGap(x, z) > r && PADS.every((p) => Math.hypot(x - p.at[0], z - p.at[1]) > p.r + r) && taken.every(([a, c, q]) => Math.hypot(x - a, z - c) > q + r) && Math.hypot(x - tx, z - tz) > 6;
  const slope = (x: number, z: number) => Math.hypot(g(x + 1, z) - g(x - 1, z), g(x, z + 1) - g(x, z - 1)) / 2;
  const groundAt = (x: number, z: number) => land.def.ground[Math.round(z - land.def.z0) * land.def.nx + Math.round(x - land.def.x0)];
  const scatter = (seed: number, tries: number, r: number, ok: (x: number, z: number, y: number, s: number) => boolean, put: (x: number, z: number, i: number) => void, max = 1e9) => {
    let n = 0;
    for (let i = 0; i < tries && n < max; i++) {
      const x = -186 + (hash32(i, seed, 1) % 12000) / 100,
        z = -40 + (hash32(i, seed, 2) % 13200) / 100;
      if (x > -66 || !free(x, z, r) || !ok(x, z, g(x, z), slope(x, z))) continue;
      put(Math.round(x * 100) / 100, Math.round(z * 100) / 100, hash32(i, seed, 3));
      n++;
    }
  };
  const grass = (x: number, z: number) => groundAt(x, z) === GROUND.grass;
  scatter(11, 900, 2.6, (x, z, y, s) => y > 0.3 && y < 13 && s < 0.55 && grass(x, z), (x, z, i) => tree(i % 5 && i % 3 === 0 ? 'jacaranda' : 'islandtree', x, z, i % 5 === 0 ? 6.4 : i % 3 === 0 ? 9 + (i % 7) / 3 : 4.6 + (i % 11) / 5, i % 3 === 0 ? 5 : 3.2), 34);
  scatter(12, 500, 1.6, (_x, _z, y, s) => y > TIDE + 1.3 && y < 0.4 && s < 0.4, (x, z, i) => tree('palm', x, z, 6.6 + (i % 10) / 7, 2.2), 22);

  // Gewachsener Fels in den Stufen des Hügels: steckt im Hang, zeigt hangabwärts, nie näher als zwei Meter am Weg
  const crags: [number, number, number][] = [];
  for (let i = 0; i < 2600; i++) {
    const x = -176 + (hash32(i, 41, 1) % 6400) / 100,
      z = -30 + (hash32(i, 41, 2) % 6400) / 100,
      s = slope(x, z),
      y = g(x, z);
    if (s < 0.95 || y < 2.2 || y > 18) continue;
    const id: RockId = i % 3 === 0 ? 'boulder_a' : i % 3 === 1 ? 'cliff_b' : 'boulder_b',
      k = id === 'cliff_b' ? 0.5 + ((i >> 3) % 10) / 28 : 1.5 + ((i >> 3) % 10) / 11,
      r = id === 'cliff_b' ? 3.4 * k : 1.3 * k;
    if (trailGap(x, z) < r + 1.4 || PADS.some((p) => Math.hypot(x - p.at[0], z - p.at[1]) < p.r + r + 1) || crags.some(([a, c, q]) => Math.hypot(x - a, z - c) < q + r * 0.8)) continue;
    // Blickrichtung des Modells ist +z: hangabwärts drehen
    const yaw = Math.atan2(g(x - 1.5, z) - g(x + 1.5, z), g(x, z - 1.5) - g(x, z + 1.5)),
      turn = Math.round(yaw / (PI / 2));
    crags.push([x, z, r]);
    taken.push([x, z, r * 0.7]);
    rock(id, Math.round(x * 100) / 100, Math.round(z * 100) / 100, turn, k, 0, y - (id === 'cliff_b' ? 2.2 * k * Math.max(1, s) + 0.2 * k : 1.45 * k * Math.min(s, 1.1) + 0.15 * k), Math.round((yaw - (turn * PI) / 2) * 1000) / 1000);
    if (crags.length > 64) break;
  }

  // Blöcke am Ufer und im Hang, je steiler, desto größer
  const boulders: RockId[] = ['boulder_a', 'boulder_b', 'boulder_c', 'boulder_d', 'boulder_e'];
  scatter(21, 1500, 1.7, (x, z, y, s) => y > TIDE - 1.3 && y < 12 && (groundAt(x, z) === GROUND.rock || (s > 0.35 && y > TIDE - 0.5)), (x, z, i) => {
    const id = boulders[i % 5],
      k = 0.8 + ((i >> 4) % 10) / 12;
    taken.push([x, z, 1.4 * k]);
    rock(id, x, z, (i >> 8) % 4, k, 0.35);
  }, 46);
  // Die Wände stehen vor dem Hang: Rückseite steckt im Boden, Fuß unter Wasser. Nord = Blick nach −z, West = nach −x
  for (const [id, x, y, z, turn, k, skew] of CLIFFS) rock(id, x, z, turn, k, 0, y, skew);

  const luna = buildLunaPier(b, piece, beam);

  // ------------------------------------------------------------------ Namen der Orte (Ansage oben links) und Schnellreise
  const c = (n: string, x0: number, z0: number, x1: number, z1: number, y = -2, h = 14) => b.callout(n, x0, z0, x1, z1, y, h);
  c('Station 88,8', -154, -10, -134, 11, 14, 12);
  c('Beach Fire', -103, 59, -86, 78);
  c('Glow Cove', -118, -36, -96, -1);
  c('Sunset Jetty', -200, 34, -166, 62);
  c('Footbridge', -72, 46, -30, 54);
  c('Lowtide', -200, -50, -60, 130, -4, 40);

  return [
    { id: 'lowtide', name: 'LOWTIDE', hint: { de: 'Über den Steg nach Westen. Hier hört man die Arena nicht mehr.', en: 'West across the footbridge. You can’t hear the arena from here.' }, arrive: at(-79, 51, PI / 2) },
    { id: 'fire', name: 'BEACH FIRE', hint: { de: 'Setz dich dazu. Wer zuletzt kommt, holt Holz.', en: 'Pull up a log. Last one here gets the firewood.' }, arrive: at(-95.3, 61.6, PI) },
    { id: 'station888', name: 'STATION 88,8', hint: { de: 'Hier sendet STATIC. Die Tür war noch nie offen.', en: 'STATIC broadcasts from here. Nobody has ever seen that door open.' }, arrive: at(-139.4, 1.4, PI / 2) },
    { id: 'glowcove', name: 'GLOW COVE', hint: { de: 'Nachts kommen. Steine ins Wasser werfen erlaubt.', en: 'Come at night. Skipping stones is allowed.' }, arrive: at(-107.2, -4.6, 0) },
    { id: 'jetty', name: 'SUNSET JETTY', hint: { de: 'Um acht geht die Sonne genau am Ende vom Steg unter.', en: 'Around eight the sun goes down right off the end of it.' }, arrive: at(-180, 44.1, PI / 2, DECK) },
    ...luna,
  ];
}

/** Felswände: Modell, Fuß (x, y, z), Vierteldrehungen, Maßstab, kleine Verdrehung (nur Bild) */
const CLIFFS: [RockId, number, number, number, number, number, number][] = [
  ['cliff_a', -158, -4, -22.6, 2, 1, 0.05],
  ['cliff_b', -146.5, -3.8, -24.6, 2, 1.2, -0.06],
  ['cliff_a', -134, -4.1, -25.4, 2, 1.06, -0.03],
  ['cliff_b', -122.6, -3.7, -21.6, 2, 1.1, 0.07],
  ['cliff_b', -166.4, -3.8, -14.6, 3, 1.15, 0.06],
  ['cliff_a', -171, -4, -1.6, 3, 1, -0.04],
  ['cliff_b', -169.8, -3.8, 11.4, 3, 1.2, 0.05],
];
