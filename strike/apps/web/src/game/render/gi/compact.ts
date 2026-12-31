import { unzlibSync, zlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import type { GiPlanes } from './format';

/**
 * Kleine Fassung eines Lichtanteils (day.ts) für den Tester auf der Artefakt-Seite: gröberes Raster, weniger Stufen, eine
 * gemeinsame Richtung für alle Farben. Die volle Datei liegt in der Windows- und in der Server-Fassung; `pack.ts --artefakt`
 * rechnet sie beim Bauen um.
 */
export interface Compact {
  /** Zusammengefasste Punkte je Seite, waagerecht */
  half: number;
  /** Helligkeitsstufen je Verdopplung */
  per: number;
  /** Richtungsstufen je Seite */
  dir: number;
}
/** Himmel und Lampen behalten das volle Raster (Innenräume, Lichtkegel), Rückwürfe der Sonne sind weich genug für 2 m */
export const compactOf = (part: string): Compact => (part === 'sky' ? { half: 1, per: 24, dir: 15 } : part === 'lamps' ? { half: 1, per: 16, dir: 11 } : { half: 2, per: 24, dir: 15 });

/** Ein Anteil im Speicher: Einstrahlung je Farbe, Richtung je Farbe und Achse (−127 … 127) */
export interface Light {
  e: Float32Array[];
  /** [Achse][Farbe] */
  d: Int8Array[][];
}

/** Dunkler als dieser Teil der üblichen Helligkeit wird nicht mehr unterschieden */
const DARK = 64;
const MARK = 'GIK1';

export const isCompact = (b: Uint8Array) => MARK.split('').every((c, i) => b[i] === c.charCodeAt(0));

export function fullLight(g: GiPlanes): Light {
  const n = g.nx * g.ny * g.nz,
    at = (k: number) => g.planes.subarray(k * n, (k + 1) * n);
  return {
    e: [0, 1, 2].map((c) => Float32Array.from(at(c), (v) => g.lut[v])),
    d: [0, 1, 2].map((a) => [0, 1, 2].map((c) => Int8Array.from(at(3 + a * 3 + c), (v) => Math.max(-127, v - 128)))),
  };
}

export function encodeCompact(g: GiPlanes, o: Compact): Uint8Array {
  const { nx, ny, nz, valid } = g,
    L = fullLight(g),
    mx = Math.ceil(nx / o.half),
    mz = Math.ceil(nz / o.half),
    m = mx * ny * mz;
  const lum = Array.from(L.e[1]).filter((_, i) => valid[i]).sort((a, b) => a - b),
    ref = Math.max(1e-4, lum[Math.floor(lum.length * 0.9)] ?? 1);
  let top = 0;
  for (const e of L.e) for (const v of e) top = Math.max(top, v);
  // Stufen so weit strecken, dass auch die hellste Stelle in ein Byte passt
  const per = Math.min(o.per, 255 / Math.log2(1 + (top / ref) * DARK));
  const bits = Math.ceil((nx * ny * nz) / 8),
    out = new Uint8Array(bits + m * 6);
  valid.forEach((v, i) => v && (out[i >> 3] |= 1 << (i & 7)));
  for (let y = 0; y < ny; y++)
    for (let z = 0; z < mz; z++)
      for (let x = 0; x < mx; x++) {
        const s = [0, 0, 0],
          d = [0, 0, 0];
        let W = 0;
        for (let j = 0; j < o.half; j++)
          for (let i = 0; i < o.half; i++) {
            const q = (y * nz + Math.min(nz - 1, z * o.half + j)) * nx + Math.min(nx - 1, x * o.half + i),
              w = valid[q] ? 1 : 0.001;
            W += w;
            for (let c = 0; c < 3; c++) {
              s[c] += L.e[c][q] * w;
              for (let a = 0; a < 3; a++) d[a] += (L.d[a][c][q] / 127) * L.e[c][q] * w;
            }
          }
        const at = bits + (y * mz + z) * mx + x,
          sum = s[0] + s[1] + s[2];
        for (let c = 0; c < 3; c++) out[at + c * m] = Math.min(255, Math.round(Math.log2(1 + (s[c] / W / ref) * DARK) * per));
        for (let a = 0; a < 3; a++) out[at + (3 + a) * m] = 128 + (sum / W < ref / DARK ? 0 : Math.round(Math.max(-1, Math.min(1, d[a] / sum)) * o.dir));
      }
  // Unterschiede statt Werte packen sich besser
  for (let k = 0; k < 6; k++) for (let i = m - 1; i > 0; i--) out[bits + k * m + i] -= out[bits + k * m + i - 1];
  const head = new TextEncoder().encode(MARK + JSON.stringify({ nx, ny, nz, min: g.min, hash: g.hash, half: o.half, ref, per, dir: o.dir })),
    body = zlibSync(out, { level: 9 }),
    buf = new Uint8Array(head.length + 1 + body.length);
  buf.set(head);
  buf.set(body, head.length + 1);
  return buf;
}

export function decodeCompact(buf: Uint8Array): Pick<GiPlanes, 'nx' | 'ny' | 'nz' | 'min' | 'hash' | 'valid'> & { light: Light } {
  const cut = buf.indexOf(0);
  const h = JSON.parse(new TextDecoder().decode(buf.subarray(MARK.length, cut))) as { nx: number; ny: number; nz: number; min: [number, number, number]; hash: number; half: number; ref: number; per: number; dir: number };
  const { nx, ny, nz, half } = h,
    n = nx * ny * nz,
    mx = Math.ceil(nx / half),
    mz = Math.ceil(nz / half),
    m = mx * ny * mz,
    bits = Math.ceil(n / 8),
    b = unzlibSync(buf.subarray(cut + 1));
  if (b.length !== bits + m * 6) throw new Error('Lichtanteil unvollständig');
  for (let k = 0; k < 6; k++) for (let i = 1; i < m; i++) b[bits + k * m + i] += b[bits + k * m + i - 1];
  const valid = Uint8Array.from({ length: n }, (_, i) => (b[i >> 3] >> (i & 7)) & 1),
    lut = Float32Array.from({ length: 256 }, (_, v) => ((2 ** (v / h.per) - 1) / DARK) * h.ref),
    e = [0, 1, 2].map(() => new Float32Array(n)),
    dir = [0, 1, 2].map(() => new Int8Array(n));
  // Stützstellen für das volle Raster: links und rechts je Achse mit Anteil
  const span = (size: number, small: number) =>
    Array.from({ length: size }, (_, i): [number, number, number] => {
      const f = Math.min(small - 1, Math.max(0, (i + 0.5) / half - 0.5)),
        a = Math.floor(f);
      return [a, Math.min(small - 1, a + 1), f - a];
    });
  const X = span(nx, mx),
    Z = span(nz, mz);
  for (let y = 0; y < ny; y++)
    for (let z = 0; z < nz; z++)
      for (let x = 0; x < nx; x++) {
        const i = (y * nz + z) * nx + x,
          [x0, x1, fx] = X[x],
          [z0, z1, fz] = Z[z];
        let sum = 0,
          dx = 0,
          dy = 0,
          dz = 0;
        for (let k = 0; k < (half > 1 ? 4 : 1); k++) {
          const w = (k & 1 ? fx : 1 - fx) * (k & 2 ? fz : 1 - fz);
          if (w <= 0) continue;
          const o = bits + (y * mz + (k & 2 ? z1 : z0)) * mx + (k & 1 ? x1 : x0);
          let s = 0;
          for (let c = 0; c < 3; c++) {
            const v = lut[b[o + c * m]] * w;
            e[c][i] += v;
            s += v;
          }
          sum += s;
          dx += (b[o + 3 * m] - 128) * s;
          dy += (b[o + 4 * m] - 128) * s;
          dz += (b[o + 5 * m] - 128) * s;
        }
        if (sum <= 0) continue;
        const q = 127 / (h.dir * sum);
        dir[0][i] = Math.round(dx * q);
        dir[1][i] = Math.round(dy * q);
        dir[2][i] = Math.round(dz * q);
      }
  return { nx, ny, nz, min: h.min, hash: h.hash, valid, light: { e, d: dir.map((v) => [v, v, v]) } };
}
