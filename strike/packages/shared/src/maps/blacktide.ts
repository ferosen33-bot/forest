import type { ClimbPoint, MaterialId, RigDef, RigPiece, SpawnPoint } from '../world/types';
import type { Vec3 } from '../math';
import { MapBuilder } from './builder';

/**
 * BLACKTIDE – eine sinkende Bohrinsel im Sturm (LETZTE SCHICHT). Norden ist −z.
 *
 * Drei Ebenen: Kellerdeck (−5 m, Gitterroste über dem offenen Meer), Hauptdeck (0 m) und der obere Rundweg (4 m) aus
 * Galerie, Bohrdeck und Hallendach; über dem Wohnblock im Westen das Hubschrauberdeck (8 m). Der Rand ist überall das
 * Meer hinter einem Geländer, es gibt keine unsichtbaren Wände. Von Welle zu Welle steigt das Wasser (`sim/shift.ts`).
 *
 * Kollision und Böden stehen hier; die Bauten zeichnet der Client nach `rig.pieces` in denselben Maßen.
 */
export const RIG_SEA = -12;
export const CELLAR = -5;
const UP = 4,
  PAD = 8;
const PI = Math.PI;
const V = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
type Rect = [x0: number, z0: number, x1: number, z1: number];

/** Rechteck ohne die Löcher, in Streifen zerlegt */
export function cut(r: Rect, holes: readonly Rect[]): Rect[] {
  let out: Rect[] = [r];
  for (const h of holes)
    out = out.flatMap((q) => {
      const x0 = Math.max(q[0], h[0]),
        z0 = Math.max(q[1], h[1]),
        x1 = Math.min(q[2], h[2]),
        z1 = Math.min(q[3], h[3]);
      if (x0 >= x1 || z0 >= z1) return [q];
      return ([[q[0], q[1], q[2], z0], [q[0], z1, q[2], q[3]], [q[0], z0, x0, z1], [x1, z0, q[2], z1]] as Rect[]).filter((p) => p[2] - p[0] > 1e-6 && p[3] - p[1] > 1e-6);
    });
  return out;
}

export function buildBlacktide() {
  const b = new MapBuilder({ id: 'blacktide', name: 'BLACKTIDE', subtitle: 'Bohrinsel im Sturm', mode: 'shift', theme: 'ocean', half: 48, height: 30 });
  b.def.bounds.min.y = -14;
  const pieces: RigPiece[] = [];
  const piece = (kind: RigPiece['kind'], x: number, y: number, z: number, yaw = 0, extra: Partial<RigPiece> = {}) => pieces.push({ kind, pos: V(x, y, z), yaw, ...extra });
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, mat: MaterialId = 'metal_dark') => b.box(x0, y0, z0, x1, y1, z1, mat, { style: 'proxy' });
  const floor = (r: Rect, y: number, mat: MaterialId, t: number, holes: readonly Rect[] = [], tint?: number) => {
    for (const q of cut(r, holes)) {
      b.box(q[0], y - t, q[1], q[2], y, q[3], mat, tint === undefined ? {} : { tint });
      b.def.floors.push({ x0: q[0], z0: q[1], x1: q[2], z1: q[3], y });
    }
    piece('underdeck', (r[0] + r[2]) / 2, y - t, (r[1] + r[3]) / 2, 0, { size: V(r[2] - r[0], t, r[3] - r[1]), text: holes.map((h) => h.join(',')).join(';') });
  };
  /** Rohrgeländer: Kugeln gehen durch, man kann darüber springen – dahinter liegt das Meer */
  const rail = (axis: 'x' | 'z', a0: number, a1: number, c: number, y = 0) => {
    const t = 0.05,
      h = 1.08,
      m = (a0 + a1) / 2;
    if (axis === 'x') b.box(a0, y, c - t, a1, y + h, c + t, 'metal', { style: 'proxy', shootThrough: true });
    else b.box(c - t, y, a0, c + t, y + h, a1, 'metal', { style: 'proxy', shootThrough: true });
    piece('rail', axis === 'x' ? m : c, y, axis === 'x' ? c : m, axis === 'x' ? 0 : PI / 2, { size: V(a1 - a0, h, t * 2) });
  };
  /** Rechteck umzäunen, Lücken je Seite: n, e, s, w */
  const fence = (r: Rect, y: number, gaps: Partial<Record<'n' | 'e' | 's' | 'w', [number, number][]>> = {}) => {
    const run = (axis: 'x' | 'z', a0: number, a1: number, c: number, list: [number, number][] = []) => {
      let at = a0;
      for (const [g0, g1] of [...list].sort((p, q) => p[0] - q[0])) {
        if (g0 - at > 0.2) rail(axis, at, g0, c, y);
        at = g1;
      }
      if (a1 - at > 0.2) rail(axis, at, a1, c, y);
    };
    run('x', r[0], r[2], r[1] + 0.06, gaps.n);
    run('x', r[0], r[2], r[3] - 0.06, gaps.s);
    run('z', r[1], r[3], r[0] + 0.06, gaps.w);
    run('z', r[1], r[3], r[2] - 0.06, gaps.e);
  };
  /** Stahltreppe mit Gitterrosten; `dir` = Richtung, in der es hinaufgeht */
  const stairs = (r: Rect, y0: number, y1: number, axis: 'x' | 'z', dir: 1 | -1, rails: readonly (1 | -1)[] = [1, -1]) => {
    const n = Math.round((y1 - y0) / 0.29),
      from = b.def.brushes.length;
    b.stairs(r[0], r[1], r[2], r[3], y0, y1, axis, dir, 'metal_grate', n);
    // offene Stufen: dünne Roste statt voller Blöcke, damit man darunter durchsieht und das Wasser hindurchsteigt
    for (const s of b.def.brushes.slice(from)) {
      s.style = 'proxy';
      s.min.y = s.max.y - 0.34;
    }
    const L = axis === 'x' ? r[2] - r[0] : r[3] - r[1],
      W = axis === 'x' ? r[3] - r[1] : r[2] - r[0];
    piece('stair', (r[0] + r[2]) / 2, y0, (r[1] + r[3]) / 2, axis === 'z' ? (dir < 0 ? 0 : PI) : dir < 0 ? PI / 2 : -PI / 2, { size: V(W, y1 - y0, L), text: `${n}:${rails.join(',')}` });
    // Handläufe: schräge Reihe kurzer Körper neben den Stufen
    for (const s of rails) {
      const k = 8;
      for (let i = 0; i < k; i++) {
        const f0 = i / k,
          f1 = (i + 1) / k,
          lift = y0 + (y1 - y0) * (dir > 0 ? f0 : 1 - f1),
          t = 0.05;
        const c = axis === 'x' ? (s > 0 ? r[3] - 0.06 : r[1] + 0.06) : s > 0 ? r[2] - 0.06 : r[0] + 0.06;
        if (axis === 'x') b.box(r[0] + L * f0, lift, c - t, r[0] + L * f1, lift + 1.45, c + t, 'metal', { style: 'proxy', shootThrough: true });
        else b.box(c - t, lift, r[1] + L * f0, c + t, lift + 1.45, r[1] + L * f1, 'metal', { style: 'proxy', shootThrough: true });
      }
    }
  };
  const post = (x: number, z: number, y0: number, y1: number, r = 0.2) => {
    solid(x - r, y0, z - r, x + r, y1, z + r);
    piece('post', x, y0, z, 0, { size: V(r * 2, y1 - y0, r * 2) });
  };

  // ------------------------------------------------------------------ Tragwerk: vier Säulen bis ins Meer
  for (const [x, z] of [[-26, -8], [26, -8], [-26, 20], [26, 21]] as const) {
    solid(x - 2.6, -16, z - 2.6, x + 2.6, -0.5, z + 2.6, 'concrete');
    piece('legs', x, -16, z, 0, { size: V(5.6, 15.5, 5.6) });
  }

  // ------------------------------------------------------------------ Hauptdeck
  const MAIN: Rect = [-34, -26, 36, 26];
  const A: Rect = [-30, -21.6, -21.5, -19], // Treppe Nordwest
    B: Rect = [22, 14, 30.5, 16.6], // Treppe Südost
    C: Rect = [-1.3, 14, 1.3, 22.5], // Treppe Süd
    M: Rect = [-3.5, -15.5, 3.5, -9.5]; // Mondpool unter dem Bohrturm
  floor(MAIN, 0, 'deck', 0.5, [A, B, C, M]);
  rail('x', -34, 36, -25.94);
  rail('x', -34, 36, 25.94);
  rail('z', -25.9, 25.9, 35.94);
  rail('z', -25.9, -12, -33.94);
  rail('z', 14, 25.9, -33.94);
  // Schächte: Geländer an drei Seiten, offen am oberen Ende der Treppe
  const well = (r: Rect, open: 'n' | 'e' | 's' | 'w') => fence([r[0] - 0.12, r[1] - 0.12, r[2] + 0.12, r[3] + 0.12], 0, { [open]: [[-99, 99]] });
  well(A, 'w');
  well(B, 'e');
  well(C, 's');
  fence([M[0] - 0.12, M[1] - 0.12, M[2] + 0.12, M[3] + 0.12], 0);
  stairs(A, CELLAR, 0, 'x', -1);
  stairs(B, CELLAR, 0, 'x', 1);
  stairs(C, CELLAR, 0, 'z', 1);

  // ------------------------------------------------------------------ Kellerdeck: Roste über dem Meer
  const K0: Rect = [-12, -20, 12, 14],
    K1: Rect = [-22, -23, -12, -14],
    K2: Rect = [12, 5, 22.5, 18],
    K3: Rect = [12, -20, 23, -10];
  const MK: Rect = [-3.5, -15.5, 3.5, -9.5];
  floor(K0, CELLAR, 'metal_grate', 0.25, [MK]);
  floor(K1, CELLAR, 'metal_grate', 0.25);
  floor(K2, CELLAR, 'metal_grate', 0.25);
  floor(K3, CELLAR, 'deck', 0.25);
  fence(MK, CELLAR);
  // Rand
  rail('x', -12, 12, -19.94, CELLAR);
  rail('x', -21.9, -12, -22.94, CELLAR);
  rail('x', -21.9, -12, -14.06, CELLAR);
  rail('z', -22.9, -21.7, -21.94, CELLAR);
  rail('z', -18.9, -14.1, -21.94, CELLAR);
  rail('z', -22.9, -20, -12.06, CELLAR);
  rail('z', -14, 14, -11.94, CELLAR);
  rail('x', -12, -1.4, 13.94, CELLAR);
  rail('x', 1.4, 12, 13.94, CELLAR);
  rail('z', 14, 17.9, 12.06, CELLAR);
  rail('x', 12, 22.4, 17.94, CELLAR);
  rail('x', 12, 22.4, 5.06, CELLAR);
  rail('z', 5.1, 13.9, 22.44, CELLAR);
  rail('z', 16.7, 17.9, 22.44, CELLAR);
  rail('z', -10, 5, 11.94, CELLAR);
  // Pumpenraum: Wände auf drei Seiten, zwei Zugänge von der Plattform
  b.wallX(12, 23, -19.85, 4.4, 0.3, 'metal', [], CELLAR);
  b.wallX(12, 23, -10.15, 4.4, 0.3, 'metal', [], CELLAR);
  b.wallZ(-19.7, -10.3, 22.85, 4.4, 0.3, 'metal', [], CELLAR);
  b.wallZ(-19.7, -10.3, 12.15, 4.4, 0.3, 'metal', [{ from: -19, to: -16.6, top: 2.6 }, { from: -13.4, to: -11, top: 2.6 }], CELLAR);
  for (const [x, z] of [[17, -15], [20.2, -17.6], [20.2, -12.4]] as const) {
    solid(x - 0.8, CELLAR, z - 1.1, x + 0.8, CELLAR + 1.5, z + 1.1);
    piece('pump', x, CELLAR, z, 0, { size: V(1.6, 1.5, 2.2) });
  }
  // Rohrstränge und Ventilgruppen als Deckung
  for (const [x, z, y] of [[-8.6, -2, 0], [7.6, 1.5, 0], [-7.6, 9.6, PI / 2], [17, 11.8, PI / 2]] as const) {
    const w = y ? 1.7 : 0.55,
      d = y ? 0.55 : 1.7;
    solid(x - w, CELLAR, z - d, x + w, CELLAR + 1.35, z + d);
    piece('manifold', x, CELLAR, z, y, { size: V(1.1, 1.35, 3.4) });
  }
  piece('riser', 0, -16, -12.5, 0, { size: V(1.4, 20, 1.4) });
  for (const [x, z] of [[-10.5, -8], [10.5, -8], [-10.5, 6], [10.5, 6]] as const) post(x, z, CELLAR, -0.5, 0.28);

  // ------------------------------------------------------------------ Bohrdeck mit Turm
  const D: Rect = [-9, -20, 9, -5];
  floor(D, UP, 'deck', 0.4, [], 0xb9b2a6);
  for (const [x, z] of [[-8.4, -19.4], [8.4, -19.4], [-8.4, -5.6], [8.4, -5.6]] as const) solid(x - 0.45, 0, z - 0.45, x + 0.45, UP - 0.4, z + 0.45);
  piece('substructure', 0, 0, -12.5, 0, { size: V(18, UP - 0.4, 15) });
  for (const [x, z] of [[-5, -17.5], [5, -17.5], [-5, -7.5], [5, -7.5]] as const) solid(x - 0.3, UP, z - 0.3, x + 0.3, UP + 6, z + 0.3);
  piece('derrick', 0, UP, -12.5, 0, { size: V(10, 40, 10) });
  // Hebewerk und Fahrstand
  solid(-8.4, UP, -14.9, -5.8, UP + 1.6, -10.4);
  piece('drawworks', -7.1, UP, -12.65, PI / 2, { size: V(4.5, 1.6, 2.6) });
  solid(5.7, UP, -19.6, 8.7, UP + 2.7, -16.6);
  piece('doghouse', 7.2, UP, -18.1, 0, { size: V(3, 2.7, 3) });
  // Drehtisch: flacher Sockel, man läuft darüber
  b.box(-1.3, UP, -13.8, 1.3, UP + 0.12, -11.2, 'metal_dark', { style: 'proxy' });
  const s1: Rect = [3.2, -5, 5.8, 2.6], // vom Hof nach Süden
    s2: Rect = [9, -8.6, 16.6, -6]; // vom Hof nach Osten
  stairs(s1, 0, UP, 'z', -1);
  stairs(s2, 0, UP, 'x', -1);
  fence(D, UP, { s: [[3.2, 5.8]], e: [[-19, -16.4], [-8.6, -6]], w: [[-9, -6.4]] });

  // ------------------------------------------------------------------ Pumpenhalle, begehbares Dach
  const H: Rect = [18, -23, 31, -10];
  b.wallX(H[0], H[2], H[1] + 0.15, UP - 0.4, 0.3, 'metal', [{ from: 20, to: 22.6, top: 2.6 }]);
  b.wallX(H[0], H[2], H[3] - 0.15, UP - 0.4, 0.3, 'metal', [{ from: 23, to: 25.8, top: 2.8 }]);
  b.wallZ(H[1] + 0.3, H[3] - 0.3, H[0] + 0.15, UP - 0.4, 0.3, 'metal', [{ from: -14.6, to: -11.8, top: 2.8 }, { from: -20.5, to: -18.5, bottom: 1.1, top: 2.3 }]);
  b.wallZ(H[1] + 0.3, H[3] - 0.3, H[2] - 0.15, UP - 0.4, 0.3, 'metal', [{ from: -15.2, to: -13.2, bottom: 1.1, top: 2.3 }]);
  floor(H, UP, 'deck', 0.4);
  piece('mudhall', 24.5, 0, -16.5, 0, { size: V(13, UP - 0.4, 13) });
  for (const [x, z] of [[27.9, -19.8], [27.9, -16.4]] as const) {
    solid(x - 1.8, 0, z - 1.3, x + 1.8, 2.3, z + 1.3);
    piece('mudtank', x, 0, z, 0, { size: V(3.6, 2.3, 2.6) });
  }
  solid(20.2, 0, -18.4, 21.8, 1.5, -16.2);
  piece('pump', 21, 0, -17.3, 0, { size: V(1.6, 1.5, 2.2) });
  const s3: Rect = [31, -19, 33.4, -11.4];
  stairs(s3, 0, UP, 'z', -1, [1]);
  floor([31, -21.6, 33.4, -19], UP, 'metal_grate', 0.2);
  rail('x', 31, 33.4, -21.54, UP);
  rail('z', -21.6, -19, 33.34, UP);
  fence(H, UP, { w: [[-19, -16.4]], e: [[-21.6, -19]] });
  post(33.1, -21.3, 0, UP - 0.2, 0.12);
  // Brücke Bohrdeck → Hallendach
  floor([9, -19, 18, -16.4], UP, 'metal_grate', 0.2);
  rail('x', 9, 18, -18.94, UP);
  rail('x', 9, 18, -16.46, UP);
  // Lüfter und Behälter auf dem Dach als Deckung
  for (const [x, z] of [[22, -13.4], [27, -19.6]] as const) {
    solid(x - 0.9, UP, z - 0.9, x + 0.9, UP + 1.25, z + 0.9);
    piece('winch', x, UP, z, 0, { size: V(1.8, 1.25, 1.8), text: 'fan' });
  }

  // ------------------------------------------------------------------ Wohnblock: Kantine und Umkleide, darüber Leitstand und Kojen
  const Q: Rect = [-34, -12, -18, 14];
  const wall = (y0: number, open: { n: Rect2[]; e: Rect2[]; s: Rect2[]; w: Rect2[] }) => {
    const h = UP - 0.4,
      op = (l: Rect2[]) => l.map(([from, to, bottom, top]) => ({ from, to, top, ...(bottom ? { bottom } : null) }));
    b.wallX(Q[0], Q[2], Q[1] + 0.15, h, 0.3, 'metal', op(open.n), y0);
    b.wallX(Q[0], Q[2], Q[3] - 0.15, h, 0.3, 'metal', op(open.s), y0);
    b.wallZ(Q[1] + 0.3, Q[3] - 0.3, Q[0] + 0.15, h, 0.3, 'metal', op(open.w), y0);
    b.wallZ(Q[1] + 0.3, Q[3] - 0.3, Q[2] - 0.15, h, 0.3, 'metal', op(open.e), y0);
    // Scheiben in den Fenstern
    for (const [from, to, bottom, top] of open.n) if (bottom) b.panes('x', from, to, Q[1] + 0.15, y0 + bottom, y0 + top);
    for (const [from, to, bottom, top] of open.s) if (bottom) b.panes('x', from, to, Q[3] - 0.15, y0 + bottom, y0 + top);
    for (const [from, to, bottom, top] of open.w) if (bottom) b.panes('z', from, to, Q[0] + 0.15, y0 + bottom, y0 + top);
    for (const [from, to, bottom, top] of open.e) if (bottom) b.panes('z', from, to, Q[2] - 0.15, y0 + bottom, y0 + top);
  };
  wall(0, {
    n: [[-28, -25.4, 0, 2.5]],
    e: [[-9, -6.4, 0, 2.5], [-0.6, 1.8, 1, 2.3], [4, 6.6, 0, 2.5], [9, 11.4, 1, 2.3]],
    s: [[-24, -21.4, 0, 2.5]],
    w: [[-0.8, 1.6, 1, 2.3]],
  });
  wall(UP, {
    n: [[-32, -29, 0.9, 2.5], [-28, -25.4, 0, 2.5]],
    e: [[-9, -6.4, 0, 2.5], [-5.4, -1.4, 0.9, 2.6], [-0.8, 2.4, 0.9, 2.6], [8, 10, 1, 2.3]],
    s: [[-22.4, -20.4, 0, 2.5]],
    w: [[-8, -4, 0.9, 2.5], [7, 9, 1, 2.3]],
  });
  b.wallX(-33.7, -18.3, -2.2, UP - 0.4, 0.2, 'plaster_white', [{ from: -27, to: -24.4, top: 2.5 }]);
  b.wallX(-33.7, -18.3, 3, UP - 0.4, 0.2, 'plaster_white', [{ from: -26, to: -23.4, top: 2.5 }], UP);
  // Treppe im Haus an der Westwand
  const S4: Rect = [-33.5, 4.2, -31.1, 12.4];
  floor(Q, UP, 'terrazzo', 0.4, [S4], 0xb4bcb4);
  stairs(S4, 0, UP, 'z', -1, []);
  rail('z', 4.2, 12.4, -31.04, UP);
  rail('x', -33.6, -31.1, 12.46, UP);
  // Fußboden innen
  b.box(-33.7, -0.2, -11.7, -18.3, 0.012, 13.7, 'terrazzo', { noCollide: true, tint: 0xb4bcb4 });
  piece('quarters', -26, 0, 1, 0, { size: V(16, PAD - 0.4, 26) });
  // Kantine: zwei Tischreihen, Theke; Umkleide: Spinde
  for (const [x, z] of [[-27.6, 1.6], [-22.4, 1.6], [-27.6, 9.4]] as const) solid(x - 1.3, 0, z - 0.45, x + 1.3, 0.78, z + 0.45, 'wood');
  solid(-29.6, 0, 12.6, -25.4, 1.05, 13.4, 'metal');
  piece('mess', -26, 0, 5.8, 0, { size: V(15.4, 3.6, 15.8) });
  for (const z of [-10.9, -9.9, -8.9, -7.9]) b.decor('locker', -33.45, 0, z, { yaw: PI / 2, size: V(0.9, 1.9, 0.5) });
  // Leitstand: Pult am Fenster, Kartentisch
  solid(-20.2, UP, -5.2, -19, UP + 1.05, 1.8, 'metal_dark');
  solid(-27.6, UP, -6.6, -24.8, UP + 0.92, -4.6, 'metal_dark');
  piece('control', -26, UP, -4.4, 0, { size: V(15.4, 3.6, 14.6) });
  for (const x of [-28.6, -19.6] as const) {
    solid(x - 0.5, UP, 11.2, x + 0.5, UP + 1.8, 13.4, 'metal');
  }
  solid(-19.3, UP, 4, -18.4, UP + 1.8, 7.4, 'metal');
  piece('bunks', -26, UP, 8.4, 0, { size: V(15.4, 3.6, 10.6) });

  // Galerie vor dem Obergeschoss, Brücke zum Bohrdeck
  floor([-18, -14.6, -15.6, 16.4], UP, 'metal_grate', 0.2);
  floor([-22, -14.6, -18, -12], UP, 'metal_grate', 0.2);
  floor([-22, 14, -18, 16.4], UP, 'metal_grate', 0.2);
  floor([-28.2, -14.6, -22, -12], UP, 'metal_grate', 0.2);
  floor([-15.6, -9, -9, -6.4], UP, 'metal_grate', 0.2);
  rail('x', -15.6, -9, -8.94, UP);
  rail('x', -15.6, -9, -6.46, UP);
  rail('z', -12.2, -9, -15.66, UP);
  rail('z', -6.4, 14, -15.66, UP);
  for (const z of [-11.6, -3, 5, 13] as const) post(-15.9, z, 0, UP - 0.2, 0.14);
  // Hof ↔ Galerie
  const s5: Rect = [-15.6, -14.6, -8, -12.2],
    s6: Rect = [-15.6, 14, -8, 16.4];
  stairs(s5, 0, UP, 'x', -1);
  stairs(s6, 0, UP, 'x', -1);
  // Galerie ↔ Hubschrauberdeck
  const s7: Rect = [-30, -17.2, -22.4, -14.8],
    s8: Rect = [-30, 14.2, -22.4, 16.4];
  floor([-22.4, -17.2, -15.6, -14.6], UP, 'metal_grate', 0.2);
  rail('x', -22.4, -15.6, -17.14, UP);
  rail('z', -17.2, -14.6, -15.66, UP);
  rail('x', -28.2, -22.4, -14.66, UP);
  rail('z', -14.6, -12, -28.14, UP);
  stairs(s7, UP, PAD, 'x', -1);
  floor([-33, -17.2, -30, -12], PAD, 'metal_grate', 0.2);
  rail('x', -33, -30, -17.14, PAD);
  rail('z', -17.2, -12, -32.94, PAD);
  rail('z', -14.8, -12, -30.06, PAD);
  rail('x', -22, -15.6, 16.34, UP);
  stairs(s8, UP, PAD, 'x', -1, [1]);
  floor([-33, 14, -30, 16.4], PAD, 'metal_grate', 0.2);
  rail('x', -33, -30, 16.34, PAD);
  rail('z', 14, 16.4, -32.94, PAD);
  for (const [x, z] of [[-22.6, -17], [-32.8, -17], [-15.9, -17], [-22.2, 16.2], [-32.8, 16.2]] as const) post(x, z, 0, x < -30 ? PAD - 0.2 : UP - 0.2, 0.14);

  // ------------------------------------------------------------------ Hubschrauberdeck: Achteck, nach Westen über das Meer hinaus
  const cx = -31,
    cz = 1,
    R = 13,
    K = 7.6;
  const rows: Rect[] = [];
  for (let i = 0; i < 13; i++) {
    const z0 = cz - R + i * 2,
      m = Math.max(Math.abs(z0 - cz), Math.abs(z0 + 2 - cz)),
      hw = R - Math.max(0, m - (R - K));
    rows.push([cx - Math.max(hw, 3), z0, -18, z0 + 2]);
  }
  for (const r of rows) {
    b.box(r[0], PAD - 0.4, r[1], r[2], PAD, r[3], 'deck', { tint: 0x5f7d68 });
    b.def.floors.push({ x0: r[0], z0: r[1], x1: r[2], z1: r[3], y: PAD });
    // Fangnetz am Westrand: eine Stufe tiefer, außen eine Kante
    b.box(r[0] - 1.5, PAD - 0.55, r[1], r[0], PAD - 0.4, r[3], 'metal_grate', { style: 'proxy' });
    b.box(r[0] - 1.6, PAD - 0.55, r[1], r[0] - 1.5, PAD + 0.25, r[3], 'metal', { style: 'proxy', shootThrough: true });
  }
  rail('z', -12, 14, -18.06, PAD);
  rail('x', -30, -18, -11.94, PAD);
  rail('x', -30, -18, 13.94, PAD);
  piece('helideck', cx, PAD, cz, 0, { size: V(R, K, 1.6) });

  // ------------------------------------------------------------------ Hof: Kran, Container, Rohre, Werkstatt
  solid(26.4, 0, 1.4, 29.6, 8, 4.6, 'container_yellow');
  piece('crane', 28, 0, 3, 0, { size: V(3.2, 8, 3.2) });
  b.container(10.4, 8, 'x', 'container_blue');
  b.container(10.4, 10.44, 'x', 'container_red');
  b.container(11, 8.6, 'x', 'container_green', 2.6);
  b.container(-7, 5.4, 'z', 'container_yellow');
  b.container(20.4, 6.6, 'z', 'container_red');
  b.container(33, 9, 'z', 'container_blue');
  b.container(-14.4, -22.8, 'x', 'container_green');
  b.container(13.6, -0.6, 'z', 'container_green');
  for (const [x0, z0, x1, z1] of [[-13, 19.2, -5, 22], [-24, 18.4, -18, 21.2], [6, -24.8, 14, -22.4]] as const) {
    solid(x0, 0, z0, x1, 1.15, z1, 'metal');
    piece('piperack', (x0 + x1) / 2, 0, (z0 + z1) / 2, 0, { size: V(x1 - x0, 1.15, z1 - z0) });
  }
  const W: Rect = [6, 17.6, 18, 24.6];
  b.wallX(W[0], W[2], W[1] + 0.15, 3.4, 0.3, 'metal', [{ from: 11, to: 13.8, top: 2.6 }]);
  b.wallX(W[0], W[2], W[3] - 0.15, 3.4, 0.3, 'metal', [{ from: 8, to: 10, bottom: 1.1, top: 2.2 }]);
  b.wallZ(W[1] + 0.3, W[3] - 0.3, W[0] + 0.15, 3.4, 0.3, 'metal', [{ from: 20, to: 22.6, top: 2.6 }]);
  b.wallZ(W[1] + 0.3, W[3] - 0.3, W[2] - 0.15, 3.4, 0.3, 'metal', [{ from: 19.6, to: 22.2, top: 2.6 }]);
  b.box(W[0], 3.4, W[1], W[2], 3.8, W[3], 'metal_dark');
  b.def.floors.push({ x0: W[0], z0: W[1], x1: W[2], z1: W[3], y: 0, roof: 3.4 });
  piece('workshop', 12, 0, 21.1, 0, { size: V(12, 3.4, 7) });
  solid(14.6, 0, 23.2, 17.4, 0.95, 24.2, 'metal');
  b.decor('toolchest', 7.2, 0, 23.6, { yaw: PI });
  b.barrels(5, 14.6);
  b.barrels(-10.6, 10.4);
  b.barrels(33.8, -5.6);
  b.barrels(-32.6, -23.4);
  for (const [x, z] of [[16.4, 12.4], [21, -4]] as const) {
    solid(x - 1.2, 0, z - 0.9, x + 1.2, 1.3, z + 0.9);
    piece('winch', x, 0, z, 0, { size: V(2.4, 1.3, 1.8), text: 'winch' });
  }
  b.decor('generator', -12.8, 0, 1.2, { yaw: PI / 2 });
  b.crate(24.6, 9.6, 1.2);
  b.crate(24.6, 10.9, 1.2);
  b.crate(24.7, 10.2, 1, 1.2);
  b.crate(-2.6, 8.6, 1.2);
  b.crate(33.4, 21.6, 1.2);
  // Rettungsboote in ihren Davits: hängen außen, ein Fuß steht an Deck
  for (const [x, z, y] of [[-14, 28.4, 0], [38.6, 20, PI / 2]] as const) {
    piece('lifeboat', x, 0.4, z, y, { size: V(7.4, 2.9, 2.9) });
    if (!y) solid(x - 3.7, 0.4, z - 1.45, x + 3.7, 3.3, z + 1.45, 'container_yellow');
    else solid(x - 1.45, 0.4, z - 3.7, x + 1.45, 3.3, z + 3.7, 'container_yellow');
  }
  piece('flare', 35.4, 0, -25.4, 0, { to: V(66, 27, -50) });
  solid(34.2, 0, -25.8, 35.8, 2.2, -24.2);

  // ------------------------------------------------------------------ Flutlichtmasten und Warnlichter
  const mast = (x: number, z: number, yaw: number, h = 7.5) => {
    solid(x - 0.16, 0, z - 0.16, x + 0.16, h, z + 0.16);
    piece('lampmast', x, 0, z, yaw, { size: V(0.32, h, 0.32) });
  };
  mast(-33.2, 24.9, PI * 0.75);
  mast(-3.4, 24.9, PI);
  mast(19.6, 24.9, PI);
  mast(34.9, 13.4, -PI / 2);
  mast(15.6, -24.9, 0);
  mast(-16.6, -24.9, 0);
  mast(-3.8, 12.2, PI);

  // ------------------------------------------------------------------ Vorräte und Einsatzstellen
  const lockers: RigDef['lockers'] = [
    { kind: 'ammo', pos: V(-18.4 + 0.75, 0, 2.9), yaw: PI / 2 }, // Hof, an der Kantine
    { kind: 'ammo', pos: V(7.2, UP, -16.35), yaw: 0 }, // Bohrdeck, am Fahrstand
    { kind: 'ammo', pos: V(24.4, 0, -9.75), yaw: 0 }, // vor der Pumpenhalle
    { kind: 'ammo', pos: V(16.2, 0, 17.35), yaw: PI }, // Werkstatt, Hofseite
    { kind: 'med', pos: V(-20.4, 0, -11.45), yaw: 0 }, // Umkleide
    { kind: 'med', pos: V(29.6, 0, -10.55), yaw: PI }, // Pumpenhalle
    { kind: 'med', pos: V(-29.8, UP, 2.7), yaw: PI }, // Leitstand
  ];
  // Schränke hängen flach an der Wand, sie stehen niemandem im Weg
  lockers[0].pos.x = -17.98;
  lockers[2].pos.x = 27.2;
  for (const l of lockers) piece('locker', l.pos.x, l.pos.y, l.pos.z, l.yaw, { text: l.kind });
  const tasks: RigDef['tasks'] = [
    { name: 'Lenzpumpe starten', done: 'Die Pumpe läuft', pos: V(17, CELLAR, -13.3), yaw: 0 },
    { name: 'Überdruck ablassen', done: 'Der Druck fällt', pos: V(8.7, CELLAR, 1.5), yaw: PI / 2 },
    { name: 'Notruf absetzen', done: 'Der Notruf ist raus', pos: V(-20.75, UP, -1.6), yaw: -PI / 2 },
    { name: 'Bohrgestänge sichern', done: 'Das Gestänge ist fest', pos: V(-5.25, UP, -12.6), yaw: PI / 2 },
    { name: 'Kran verriegeln', done: 'Der Kran steht', pos: V(25.85, 0, 3), yaw: -PI / 2 },
    { name: 'Generator anwerfen', done: 'Der Generator läuft', pos: V(-11.75, 0, 1.2), yaw: PI / 2 },
    { name: 'Landelichter einschalten', done: 'Die Landelichter brennen', pos: V(-19, PAD, -10.8), yaw: 0 },
    { name: 'Rettungsboot sichern', done: 'Das Boot ist fest', pos: V(-14, 0, 25.2), yaw: PI },
  ];
  for (const t of tasks) piece('task', t.pos.x, t.pos.y, t.pos.z, t.yaw, { text: t.name });

  // ------------------------------------------------------------------ Kletterstellen: Die Horde kommt über die Reling
  const climbs: ClimbPoint[] = [];
  const climb = (x: number, z: number, yaw: number, deck: 0 | 1) => climbs.push({ pos: V(x, deck ? 0 : CELLAR, z), yaw, deck });
  // yaw: Blick an Deck (0 = −z, PI = +z, PI/2 = −x, −PI/2 = +x)
  for (const x of [-27, -18.5, -9, -1, 4.6, 23, 30]) climb(x, -25.1, PI, 1);
  for (const z of [-17, -8, 0.4, 14, 23.8]) climb(35.1, z, PI / 2, 1);
  for (const x of [31, 24, 3.4, -4.6, -20.6, -29]) climb(x, 25.1, 0, 1);
  for (const z of [-21, -16, 18.6]) climb(-33.1, z, -PI / 2, 1);
  for (const [x, z, yaw] of [[-8, -19.1, PI], [8, -19.1, PI], [-17, -22.1, PI], [-11.1, -4, -PI / 2], [-11.1, 4, -PI / 2], [11.1, -4, PI / 2], [-6, 13.1, 0], [6, 13.1, 0], [17, 17.1, 0]] as const) climb(x, z, yaw, 0);

  const at = (x: number, y: number, z: number, yaw: number): SpawnPoint => ({ pos: V(x, y, z), yaw });
  const rig: RigDef = {
    sea: RIG_SEA,
    climbs,
    wells: [at(-24.6, -3, -20.3, PI / 2), at(25, -3, 15.3, -PI / 2), at(0, -3, 17.2, PI)],
    lockers,
    tasks,
    pad: { pos: V(cx, PAD, cz), r: 12 },
    arms: [
      at(-9, 0, -30, PI),
      at(9, 0, -30, PI),
      at(24, 0, -30, PI),
      at(40, 0, -10, PI / 2),
      at(40, 0, 7, PI / 2),
      at(26, 0, 30, 0),
      at(4, 0, 30, 0),
      at(-24, 0, 30, 0),
    ],
    stands: [
      V(-13.4, 0, -3), V(-3, 0, 4), V(3.6, 0, 9.6), V(17, 0, 3.6), V(20.4, 0, 1), V(8, 0, 14.4), V(-9, 0, 13), V(-15.4, 0, 20), V(16, 0, -20.4), V(-12.6, 0, -18.4),
      V(0, UP, -7), V(-7, UP, -17.6), V(13, UP, -17.7), V(20, UP, -20), V(29, UP, -12), V(-16.8, UP, 0), V(-16.8, UP, 10), V(-22, 0, 7), V(-24, UP, -8), V(-24, PAD, 1), V(-32, PAD, 8), V(24, 0, 20.4), V(31.4, 0, -4),
    ],
    pieces,
  };
  b.def.rig = rig;

  // ------------------------------------------------------------------ Licht
  const L = (x: number, y: number, z: number, c: number, i = 8, d = 14, imp = false) => b.light(x, y, z, c, i, d, imp);
  const WORK = 0xffc98a,
    COLD = 0xcfe4ff,
    RED = 0xff3b2a;
  for (const [x, z] of [[-33.2, 24], [-3.4, 24], [19.6, 24], [34, 13.4], [15.6, -24], [-16.6, -24], [-3.8, 11.4]] as const) L(x, 7.4, z, WORK, 26, 24, true);
  // unter dem Bohrdeck, an Galerie und Halle
  for (const [x, z] of [[-6, -17], [6, -17], [-6, -8], [6, -8]] as const) L(x, 3.2, z, COLD, 5, 10);
  for (const z of [-7.7, 0, 5.3, 12]) L(-17.5, 3.4, z, WORK, 4, 9);
  for (const [x, z] of [[21, -14], [28, -13], [25, -20.6]] as const) L(x, 3.3, z, 0xd8ffd0, 9, 12, x === 21);
  // Bohrdeck und Turm
  for (const [x, z] of [[-4.6, -8], [4.6, -8], [-4.6, -17], [4.6, -17]] as const) L(x, UP + 5.4, z, COLD, 12, 14, z === -8);
  // Wohnblock
  for (const [x, z] of [[-28, 4], [-22, 4], [-26, 10.6]] as const) L(x, 3.3, z, 0xfff0d8, 13, 12, x === -28);
  for (const x of [-29, -22]) L(x, 3.3, -7, COLD, 11, 12);
  for (const x of [-29, -22]) L(x, UP + 3.3, -5, 0xa8d8ff, 9, 12, x === -22);
  L(-26, UP + 3.3, 8.4, 0xffd0a0, 10, 12);
  // Kellerdeck
  for (const [x, z] of [[-8, -17], [8, -17], [-8, -4], [8, -4], [-8, 9], [6, 9], [-17, -18.5], [17, 11.5]] as const) L(x, -1.1, z, RED, 7, 12, z === -4);
  for (const x of [14.5, 20.5]) L(x, -1.2, -15, 0xffe0a0, 7, 10);
  // Hubschrauberdeck: grüne Randfeuer
  for (const [x, z] of [[-20, -10.6], [-20, 12.6], [-42.6, 1], [-36, -10], [-36, 12]] as const) L(x, PAD + 0.5, z, 0x5dff8a, 3, 8);
  L(-19, PAD + 3, 1, WORK, 10, 18);
  // Werkstatt und Kran
  for (const x of [9, 15]) L(x, 3, 21, 0xfff0d8, 9, 11, x === 9);
  L(28, 9.4, 1, WORK, 10, 16);

  // ------------------------------------------------------------------ Einstiege
  for (const [x, z] of [[-24.6, 5.6], [-24.6, 3.4], [-22.6, 7.6], [-22.8, 4.6]] as const) b.spawn(1, x, z, -PI / 2);
  b.spawn(2, 30, -24, PI);

  const c = (n: string, r: Rect, y = 0, h = 8) => b.callout(n, r[0], r[1], r[2], r[3], y, h);
  c('Hubschrauberdeck', [-46, -17.2, -18, 16.4], PAD, 7);
  c('Bohrdeck', D, UP, 7);
  c('Hallendach', [18, -23, 33.4, -10], UP, 7);
  c('Leitstand', [-34, -12, -18, 3], UP, 3.5);
  c('Kojen', [-34, 3, -18, 14], UP, 3.5);
  c('Galerie', [-30, -17.2, -9, 16.4], UP, 3.5);
  c('Pumpenraum', K3, CELLAR, 4.4);
  c('Mondpool', [-12, -20, 12, -6], CELLAR, 4.4);
  c('Kellerdeck', [-31, -24, 31, 23], CELLAR, 4.4);
  c('Unter dem Bohrturm', D, 0, 3.6);
  c('Kantine', [-34, -2.2, -18, 14], 0, 3.5);
  c('Umkleide', [-34, -12, -18, -2.2], 0, 3.5);
  c('Pumpenhalle', H, 0, 3.5);
  c('Werkstatt', W, 0, 3.5);
  c('Kran', [22, -5, 36, 13]);
  c('Rohrlager', [-34, 14, -3, 26]);
  c('Nordkante', [-34, -26, 36, -20]);
  c('Südkante', [-3, 17, 36, 26]);
  c('Hof', [-18, -20, 36, 26]);
  return b.def;
}
type Rect2 = [from: number, to: number, bottom: number, top: number];
