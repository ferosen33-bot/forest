import type { Vec3 } from '../math';
import type { MapDef, MaterialId, Zone } from './types';

/**
 * Gelände als Höhenraster (natürliche Ufer, Hügel, Wege). Jede Zelle besteht aus zwei Dreiecken mit der Kante von
 * (x+1, z) nach (x, z+1); der Client zeichnet genau diese Dreiecke, Füße und Bild passen also zusammen.
 */
export interface TerrainDef {
  x0: number;
  z0: number;
  /** Punkte je Richtung und ihr Abstand (m) */
  nx: number;
  nz: number;
  cell: number;
  h: Float32Array;
  /** Untergrund je Punkt: Nummer in TERRAIN_GROUND */
  ground: Uint8Array;
}
/** Sand, Wiese, Fels, Weg (festgetretene Erde), Kies */
export const TERRAIN_GROUND: readonly MaterialId[] = ['sand', 'forest', 'basalt', 'dirt', 'pavement'];
export const GROUND = { sand: 0, grass: 1, rock: 2, path: 3, gravel: 4 } as const;

/** Steilstes begehbares Gefälle (Höhe je Meter), etwa 45° */
export const MAX_SLOPE = 1;
const BLOCK = 8;

export interface TerrainHit {
  t: number;
  nx: number;
  ny: number;
  nz: number;
}

/** Kartenfläche samt Gelände */
export function worldBounds(map: Pick<MapDef, 'bounds' | 'terrain'>): Zone {
  const { min, max } = map.bounds,
    t = map.terrain;
  if (!t) return map.bounds;
  return {
    min: { x: Math.min(min.x, t.x0), y: min.y, z: Math.min(min.z, t.z0) },
    max: { x: Math.max(max.x, t.x0 + (t.nx - 1) * t.cell), y: max.y, z: Math.max(max.z, t.z0 + (t.nz - 1) * t.cell) },
  };
}

export class Terrain {
  readonly x1: number;
  readonly z1: number;
  /** größte Höhe je Block aus 8 × 8 Zellen: Strahlen darüber überspringen ihn */
  private readonly tops: Float32Array;
  private readonly bx: number;
  readonly top: number;

  constructor(readonly def: TerrainDef) {
    const { nx, nz, cell, h } = def;
    this.x1 = def.x0 + (nx - 1) * cell;
    this.z1 = def.z0 + (nz - 1) * cell;
    this.bx = Math.ceil((nx - 1) / BLOCK);
    const bz = Math.ceil((nz - 1) / BLOCK);
    this.tops = new Float32Array(this.bx * bz).fill(-Infinity);
    let top = -Infinity;
    for (let z = 0; z < nz; z++)
      for (let x = 0; x < nx; x++) {
        const v = h[z * nx + x];
        top = Math.max(top, v);
        for (const j of [Math.floor((z - 1) / BLOCK), Math.floor(z / BLOCK)])
          for (const i of [Math.floor((x - 1) / BLOCK), Math.floor(x / BLOCK)]) if (i >= 0 && j >= 0 && i < this.bx && j < bz) this.tops[j * this.bx + i] = Math.max(this.tops[j * this.bx + i], v);
      }
    this.top = top;
  }

  inside(x: number, z: number) {
    return x >= this.def.x0 && z >= this.def.z0 && x < this.x1 && z < this.z1;
  }

  /** Höhe an einer Stelle; außerhalb −∞ */
  height(x: number, z: number): number {
    if (!this.inside(x, z)) return -Infinity;
    const { x0, z0, nx, cell, h } = this.def,
      fx = (x - x0) / cell,
      fz = (z - z0) / cell,
      i = Math.floor(fx),
      j = Math.floor(fz),
      u = fx - i,
      v = fz - j,
      k = j * nx + i,
      b = h[k + 1],
      c = h[k + nx];
    if (u + v <= 1) return h[k] + u * (b - h[k]) + v * (c - h[k]);
    const d = h[k + nx + 1];
    return d + (1 - u) * (c - d) + (1 - v) * (b - d);
  }

  normal(x: number, z: number, out: Vec3): Vec3 {
    out.x = 0;
    out.y = 1;
    out.z = 0;
    if (!this.inside(x, z)) return out;
    const { x0, z0, nx, cell, h } = this.def,
      fx = (x - x0) / cell,
      fz = (z - z0) / cell,
      i = Math.floor(fx),
      j = Math.floor(fz),
      k = j * nx + i,
      low = fx - i + (fz - j) <= 1,
      gx = (low ? h[k + 1] - h[k] : h[k + nx + 1] - h[k + nx]) / cell,
      gz = (low ? h[k + nx] - h[k] : h[k + nx + 1] - h[k + 1]) / cell,
      l = Math.sqrt(gx * gx + gz * gz + 1);
    out.x = -gx / l;
    out.y = 1 / l;
    out.z = -gz / l;
    return out;
  }

  ground(x: number, z: number): MaterialId {
    if (!this.inside(x, z)) return 'sand';
    const { x0, z0, nx, cell, ground } = this.def;
    return TERRAIN_GROUND[ground[Math.round((z - z0) / cell) * nx + Math.round((x - x0) / cell)]];
  }

  /** Erster Treffer eines normierten Strahls von oben oder der Seite; beginnt er im Boden, zählt das als Treffer bei 0 */
  cast(o: Vec3, d: Vec3, maxT: number, out: TerrainHit): boolean {
    const { x0, z0, nx, cell, h } = this.def;
    if (o.y < this.height(o.x, o.z)) {
      out.t = 0;
      out.nx = -d.x;
      out.ny = -d.y;
      out.nz = -d.z;
      return true;
    }
    if (d.y >= 0 && o.y >= this.top) return false;
    // Strecke über dem Gelände
    let t0 = 0,
      t1 = maxT;
    if (Math.abs(d.x) < 1e-12) {
      if (o.x < x0 || o.x >= this.x1) return false;
    } else {
      const a = (x0 - o.x) / d.x,
        b = (this.x1 - o.x) / d.x;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (Math.abs(d.z) < 1e-12) {
      if (o.z < z0 || o.z >= this.z1) return false;
    } else {
      const a = (z0 - o.z) / d.z,
        b = (this.z1 - o.z) / d.z;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (d.y < 0 && o.y > this.top) t0 = Math.max(t0, (this.top - o.y) / d.y);
    if (d.y > 0) t1 = Math.min(t1, (this.top - o.y) / d.y);
    if (t0 >= t1) return false;
    const eps = 1e-6,
      W = nx - 1,
      H = this.def.nz - 1,
      B = BLOCK * cell;
    let t = t0;
    for (let guard = 0; guard < 4096 && t < t1; guard++) {
      const px = o.x + d.x * (t + eps),
        pz = o.z + d.z * (t + eps),
        i = Math.min(W - 1, Math.max(0, Math.floor((px - x0) / cell))),
        j = Math.min(H - 1, Math.max(0, Math.floor((pz - z0) / cell)));
      const bi = (i / BLOCK) | 0,
        bj = (j / BLOCK) | 0;
      // Verlassen des Blocks bzw. der Zelle
      const leave = (lx: number, lz: number, s: number) => {
        const ax = Math.abs(d.x) < 1e-12 ? Infinity : (lx + (d.x > 0 ? s : 0) - o.x) / d.x,
          az = Math.abs(d.z) < 1e-12 ? Infinity : (lz + (d.z > 0 ? s : 0) - o.z) / d.z;
        return Math.max(t + eps, Math.min(ax, az));
      };
      const tb = Math.min(t1, leave(x0 + bi * B, z0 + bj * B, B));
      if (Math.min(o.y + d.y * t, o.y + d.y * tb) > this.tops[bj * this.bx + bi]) {
        t = tb;
        continue;
      }
      const cx = x0 + i * cell,
        cz = z0 + j * cell,
        te = Math.min(t1, leave(cx, cz, cell)),
        k = j * nx + i,
        a = h[k],
        b = h[k + 1],
        c = h[k + nx],
        e = h[k + nx + 1];
      if (Math.min(o.y + d.y * t, o.y + d.y * te) <= Math.max(a, b, c, e)) {
        // zwei Ebenen: y = a + (x−cx)·gx + (z−cz)·gz
        let best = Infinity;
        for (let tri = 0; tri < 2; tri++) {
          const gx = (tri ? e - c : b - a) / cell,
            gz = (tri ? e - b : c - a) / cell,
            y0 = tri ? e - gx * cell - gz * cell : a,
            den = d.y - gx * d.x - gz * d.z;
          if (den >= -1e-12) continue;
          const th = (y0 + (o.x - cx) * gx + (o.z - cz) * gz - o.y) / den;
          if (th < t - 1e-5 || th > te + 1e-5 || th >= best) continue;
          const s = (o.x + d.x * th - cx + o.z + d.z * th - cz) / cell;
          if (tri ? s < 1 - 1e-6 : s > 1 + 1e-6) continue;
          best = th;
          const l = Math.sqrt(gx * gx + gz * gz + 1);
          out.nx = -gx / l;
          out.ny = 1 / l;
          out.nz = -gz / l;
        }
        if (best <= maxT) {
          out.t = Math.max(0, best);
          return true;
        }
      }
      t = te;
    }
    return false;
  }
}
