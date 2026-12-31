import { hash32 } from '../math';
import { GROUND, type TerrainDef } from '../world/terrain';

/**
 * LOWTIDE – die natürliche Hälfte von SIGNAL BAY, westlich der künstlichen Insel: Strand, Wiesen, der Funkhügel und
 * die Buchten. Hier steht nur die Form des Bodens; Stege, Hütten und Leute setzt lowtide.ts.
 *
 * Alles aus Grundrechenarten und einem ganzzahligen Rauschen, damit Server und Browser dieselben Höhen bekommen.
 */
export const TIDE = -2.4;
const X0 = -200,
  Z0 = -50,
  X1 = -60,
  Z1 = 130,
  CELL = 1;

type P2 = readonly [number, number];
type P3 = readonly [number, number, number];

/** Wege: Stützpunkte x, z und wahlweise Höhe (sonst folgt der Weg dem Boden), `w` = halbe Breite */
const ROUTES: { name: string; w: number; pts: (P2 | P3)[] }[] = [
  { name: 'main', w: 1.7, pts: [[-70, 51, -1.55], [-75, 51, -1.25], [-82, 51.6], [-89, 49.8], [-98, 49.6], [-107, 46]] },
  { name: 'fire', w: 1, pts: [[-98, 49.6], [-101, 55], [-99, 61], [-95, 66]] },
  { name: 'hill', w: 1.2, pts: [[-107, 46], [-111, 38], [-117, 31], [-124, 26.5, 4.2], [-135, 25, 6.3], [-146, 23, 8.6], [-154, 18.5, 10.6], [-152.5, 13, 12.2], [-144, 12.5, 13.8], [-133, 11.5, 15.8], [-126.5, 7, 17.4], [-130, 2, 18.6], [-139, 1, 19.6]] },
  { name: 'clan', w: 1.25, pts: [[-111, 38], [-106, 29], [-103, 20], [-102, 11], [-102, 3]] },
  { name: 'glow', w: 0.85, pts: [[-102, 3], [-104, -2], [-108, -6]] },
  { name: 'west', w: 1.35, pts: [[-107, 46], [-116, 49], [-127, 54], [-139, 52], [-151, 47.5], [-162, 46], [-171, 44.6], [-177, 44.2, -1.6]] },
  { name: 'luna', w: 1.6, pts: [[-116, 49], [-119, 58], [-121, 67], [-120, 76, -1.1], [-120, 81, -1.45]] },
  { name: 'shore', w: 0.9, pts: [[-95, 66], [-104, 70], [-113, 71.5], [-121, 67]] },
];
/** Ebene Plätze: Mitte, Halbmesser, wahlweise Höhe */
const SPOTS: { name: string; at: P2; r: number; y?: number; ground?: number }[] = [
  { name: 'landing', at: [-79, 51.4], r: 4, ground: GROUND.sand },
  { name: 'green', at: [-107, 46], r: 5, ground: GROUND.path },
  { name: 'fire', at: [-95, 67], r: 4.6, ground: GROUND.sand },
  { name: 'mast', at: [-143, 0], r: 6, y: 20 },
  { name: 'clan', at: [-100, 9], r: 7 },
  { name: 'tea', at: [-153, 57], r: 8 },
  { name: 'cinema', at: [-131, 41], r: 8 },
];

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const rnd = (i: number, j: number, k: number) => (hash32(i, j, k) % 65536) / 65536;
/** Glattes Rauschen, −1 … 1 */
function noise(x: number, z: number, size: number, seed: number) {
  const u = x / size,
    v = z / size,
    i = Math.floor(u),
    j = Math.floor(v),
    a = smooth(0, 1, u - i),
    b = smooth(0, 1, v - j);
  return mix(mix(rnd(i, j, seed), rnd(i + 1, j, seed), a), mix(rnd(i, j + 1, seed), rnd(i + 1, j + 1, seed), a), b) * 2 - 1;
}
/** weiches Maximum */
const join = (a: number, b: number, k: number) => {
  const h = Math.max(0, k - Math.abs(a - b)) / k;
  return Math.max(a, b) + (h * h * k) / 4;
};
const blob = (x: number, z: number, cx: number, cz: number, rx: number, rz: number) => {
  const u = (x - cx) / rx,
    v = (z - cz) / rz;
  return (1 - Math.sqrt(u * u + v * v)) * Math.min(rx, rz);
};

/** Abstand zur Wasserlinie (m, innen positiv), grob */
function coast(x: number, z: number) {
  let d = blob(x, z, -128, 38, 50, 32);
  d = join(d, blob(x, z, -142, 2, 33, 31), 12);
  d = join(d, blob(x, z, -97, 48, 27, 19), 10);
  d = join(d, blob(x, z, -102, 10, 19, 25), 10);
  d = join(d, blob(x, z, -159, 52, 22, 19), 10);
  d = join(d, blob(x, z, -118, 66, 24, 15), 8);
  d = join(d, blob(x, z, -86, 62, 11, 15), 8);
  d = join(d, blob(x, z, -97, -17, 8, 16), 7);
  // Buchten: Lagerfeuer im Süden, Leuchtbucht im Norden, eine kleine im Westen
  d = -join(-d, blob(x, z, -97, 85, 13, 14), 6);
  d = -join(-d, blob(x, z, -110, -22, 9.5, 15), 6);
  d = -join(-d, blob(x, z, -184, 26, 15, 11), 8);
  return d + noise(x, z, 37, 2) * 2.4 + noise(x, z, 17, 3) * 2.6 + noise(x, z, 6.5, 4) * 0.8;
}
/** Wo die Küste felsig ist (0 … 1): Norden und Westen des Hügels, die Landzunge vor der Leuchtbucht */
const rocky = (x: number, z: number) => Math.min(1, smooth(16, -2, z) * smooth(-114, -124, x) + smooth(22, 6, z) * smooth(-152, -162, x) + smooth(-9, -17, z) * smooth(-106, -100, x) * 0.8);

/** Hügel aus Kuppe, Schulter zur Leuchtbucht und Rücken nach Westen */
function hill(x: number, z: number) {
  const w = noise(x, z, 15, 9) * 2.2 + noise(x, z, 6, 10) * 0.8;
  const k = blob(x, z, -141, 3, 36, 31) + w,
    s = blob(x, z, -128, -8, 17, 15) + w * 0.7,
    r = blob(x, z, -157, 7, 15, 17) + w * 0.7;
  // unten laufen die Buckel aus, ohne die Ebene anzuheben
  const over = (a: number, b: number) => join(a, b, Math.min(5, Math.max(a, b)) + 1e-6);
  return over(over(smooth(0, 27, k) * 19.6, smooth(0, 13, s) * 10.5), smooth(0, 14, r) * 11);
}

/** Felsstufen im Hang: Absätze, auf denen etwas wächst, und Wände dazwischen; `k` = wie deutlich (0 … 1) */
function ledges(x: number, z: number, y: number, k: number) {
  if (k <= 0) return y;
  const T = 3.1,
    p = y / T + noise(x, z, 19, 21) * 0.55 + noise(x, z, 5, 22) * 0.12,
    f = p - Math.floor(p);
  return y + (mix(f * 0.35, 1, smooth(0.42, 0.94, f)) - f) * T * k;
}

function nearest(pts: readonly P3[], x: number, z: number): { d: number; y: number } {
  let best = 1e9,
    y = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay, az] = pts[i - 1],
      [bx, by, bz] = pts[i],
      dx = bx - ax,
      dz = bz - az,
      t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))),
      ex = x - ax - dx * t,
      ez = z - az - dz * t,
      d = Math.sqrt(ex * ex + ez * ez);
    if (d < best) (best = d), (y = ay + (by - ay) * t);
  }
  return { d: best, y };
}
function raw(x: number, z: number) {
  const d = coast(x, z),
    r = rocky(x, z);
  // Strand: flach ins Wasser und flach an Land; Fels: steil
  const beach = d < 0 ? TIDE + Math.max(-6, d * 0.15 - d * d * 0.007) : TIDE + d * 0.12 + smooth(7, 19, d) * 1.5 - smooth(16, 40, d) * 2,
    cliff = d < 0 ? TIDE + Math.max(-6, d * 0.9) : TIDE + smooth(0, 4.5, d) * 3.4 + d * 0.05;
  let h = mix(beach, cliff, r) + hill(x, z);
  h += smooth(5, 16, d) * (noise(x, z, 23, 5) * 0.7 + noise(x, z, 9, 6) * 0.25) + r * smooth(0, 6, d) * noise(x, z, 5, 7) * 0.9;
  return h;
}
/** Mittlere Höhe rund um eine Stelle: danach richten sich Wege und Plätze */
function around(x: number, z: number, r: number) {
  let s = raw(x, z);
  for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) s += raw(x + a * r, z + b * r);
  return s / 9;
}
/** Runde Linie durch alle Stützpunkte (Catmull-Rom), alle 1–2 m ein Punkt */
function bend(pts: readonly P3[]): P3[] {
  const out: P3[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const q = [pts[Math.max(0, i - 2)], pts[i - 1], pts[i], pts[Math.min(pts.length - 1, i + 1)]];
    for (let k = 1; k <= 6; k++) {
      const t = k / 6,
        c = (n: number) => 0.5 * (2 * q[1][n] + (q[2][n] - q[0][n]) * t + (2 * q[0][n] - 5 * q[1][n] + 4 * q[2][n] - q[3][n]) * t * t + (3 * q[1][n] - q[0][n] - 3 * q[2][n] + q[3][n]) * t * t * t);
      out.push([c(0), mix(q[1][1], q[2][1], t), c(2)]);
    }
  }
  return out;
}

/** Plätze mit fertiger Höhe */
export const PADS = SPOTS.map((s) => ({ ...s, y: s.y ?? around(s.at[0], s.at[1], s.r * 0.8) }));
/** Wege mit fertiger Höhe (x, y, z); Stützpunkte auf einem Platz übernehmen dessen Höhe */
export const TRAILS = ROUTES.map(({ name, w, pts }) => ({
  name,
  w,
  pts: bend(pts.map(([x, z, y]): P3 => [x, y ?? PADS.find((p) => (x - p.at[0]) ** 2 + (z - p.at[1]) ** 2 < 4)?.y ?? around(x, z, 3), z])),
}));

let made: TerrainDef | null = null;
/** Gelände von LOWTIDE (einmal gerechnet) */
export function lowtideLand(): TerrainDef {
  if (made) return made;
  const nx = (X1 - X0) / CELL + 1,
    nz = (Z1 - Z0) / CELL + 1,
    h = new Float32Array(nx * nz),
    ground = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = X0 + i * CELL,
        z = Z0 + j * CELL,
        // Ränder unregelmäßig: nichts hier ist mit dem Zirkel gezogen
        wob = noise(x, z, 6, 13) * 1.3 + noise(x, z, 2.7, 14) * 0.45;
      // Wege schneiden sich in den Hang; Kehren liegen weit genug auseinander, dass sich keine zwei in die Quere kommen
      let w = 0,
        wy = 0,
        near = 1e9;
      for (const t of TRAILS) {
        const n = nearest(t.pts, x, z),
          k = smooth(t.w + 4.6, t.w + 0.2, n.d + wob * 0.4);
        w += k * k;
        wy += k * k * n.y;
        near = Math.min(near, n.d - t.w + wob * 0.45);
      }
      let y = raw(x, z);
      const hh = hill(x, z);
      y = ledges(x, z, y, smooth(2, 5, hh) * smooth(20.5, 17.5, hh) * smooth(3, 7, near) * smooth(-0.55, 0.05, noise(x, z, 21, 23)));
      for (const p of PADS) {
        const ex = x - p.at[0],
          ez = z - p.at[1];
        y = mix(p.y, y, smooth(p.r * 0.7, p.r * 1.9 + 2, Math.sqrt(ex * ex + ez * ez) + wob));
      }
      if (w > 0) y = mix(y, wy / w, Math.min(1, w));
      h[j * nx + i] = Math.round(y * 256) / 256;
      ground[j * nx + i] = near < 0 ? GROUND.path : 255;
    }
  // Untergrund aus Neigung und Höhe
  const at = (i: number, j: number) => h[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i,
        x = X0 + i * CELL,
        z = Z0 + j * CELL,
        gx = (at(i + 1, j) - at(i - 1, j)) / (2 * CELL),
        gz = (at(i, j + 1) - at(i, j - 1)) / (2 * CELL),
        steep = Math.sqrt(gx * gx + gz * gz) + noise(x, z, 5, 11) * 0.12;
      if (steep > 0.82) ground[k] = GROUND.rock;
      else if (ground[k] === GROUND.path) ground[k] = h[k] < TIDE + 1.3 ? GROUND.sand : GROUND.path;
      else {
        const pad = PADS.find((p) => p.ground !== undefined && (x - p.at[0]) ** 2 + (z - p.at[1]) ** 2 < (p.r + noise(x, z, 4, 15) * 1.4) ** 2);
        ground[k] = pad ? pad.ground! : h[k] < TIDE + 2 + noise(x, z, 8, 12) * 0.5 ? GROUND.sand : GROUND.grass;
      }
    }
  return (made = { x0: X0, z0: Z0, nx, nz, cell: CELL, h, ground });
}
