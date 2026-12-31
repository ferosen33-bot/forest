import type { Zone } from '@strike/shared';
import { sunAt, type V3 } from '../island/dayCycle';
import { decodeCompact, fullLight, isCompact, type Light } from './compact';
import { decodePlanes, fromFile, GI_CELL, GI_SOLID_W, type GiData, type GiFile } from './format';

/**
 * Indirektes Licht über den ganzen Tag. Gerechnet sind sieben Anteile, jeder für Licht der Stärke 1 (tools/gi/bake.ts):
 * der freie Himmel, die Rückwürfe der Sonne an fünf Stellen ihrer Bahn und alle Lampen. Daraus mischt das Spiel laufend
 * das Licht der Uhrzeit, Scheibe für Scheibe über einige Sekunden verteilt (volume.ts). Der Mond zieht fast dieselbe Bahn
 * wie die Sonne und nutzt deren Anteile mit.
 */

/** Uhrzeiten der fünf Sonnenstände: an den Rändern so tief, wie das Schattenlicht steht (dayCycle.ts) */
export const DAY_SUNS = [6.95, 9.3, 13.1, 16.9, 19.25];
export type DayPart = 'sky' | 'lamps' | `s${number}`;
export const DAY_PARTS: DayPart[] = ['sky', 'lamps', ...DAY_SUNS.map((_, i): DayPart => `s${i}`)];
export const partSun = (p: DayPart): V3 | null => (p[0] === 's' && p !== 'sky' ? sunAt(DAY_SUNS[Number(p.slice(1))]) : null);
/** So viel später am Tag steht die Sonne dort, wo nachts der Mond steht */
export const MOON_SHIFT = 10.6;

/** Zwischen welchen beiden Sonnenständen, und Anteil des zweiten */
export function sunSpan(h: number): [number, number, number] {
  const n = DAY_SUNS.length;
  if (h <= DAY_SUNS[0]) return [0, 0, 0];
  if (h >= DAY_SUNS[n - 1]) return [n - 1, n - 1, 0];
  let i = 1;
  while (DAY_SUNS[i] < h) i++;
  return [i - 1, i, (h - DAY_SUNS[i - 1]) / (DAY_SUNS[i] - DAY_SUNS[i - 1])];
}

/** Farbe mal Stärke je Anteil */
export interface DayMix {
  sky: V3;
  lamps: V3;
  /** Licht mit Schatten (Sonne oder Mond), senkrecht gemessen */
  sun: V3;
  /** Uhrzeit, zu der die Sonne dort steht, wo das Licht herkommt */
  at: number;
}

type Grid = Pick<GiData, 'nx' | 'ny' | 'nz' | 'min' | 'hash' | 'valid'>;

interface Part extends Light {
  /** übliche Farbe im Freien */
  open: V3;
}

export class DayParts {
  private parts = new Map<DayPart, Part>();
  readonly data: GiData;

  /** `town`: Fläche (m), auf der die übliche Helligkeit im Freien gemessen wird; ohne Angabe das ganze Raster */
  constructor(f: GiFile, town?: Zone) {
    let grid: Grid | null = null;
    for (const k of DAY_PARTS) {
      const text = k === 'sky' ? f.data : f.parts?.[k];
      if (!text) throw new Error(`Lichtanteil ${k} fehlt`);
      const buf = fromFile({ data: text });
      let g: Grid, l: Light;
      if (isCompact(buf)) ({ light: l, ...g } = decodeCompact(buf));
      else {
        const p = decodePlanes(buf);
        (g = p), (l = fullLight(p));
      }
      grid ??= g;
      if (g.hash !== grid.hash || g.nx !== grid.nx || g.nz !== grid.nz) throw new Error(`Lichtanteil ${k} passt nicht zu den anderen`);
      this.parts.set(k, { ...l, open: openOf(g, l, town) });
    }
    const { nx, ny, nz, min, hash, valid } = grid!,
      n = nx * ny * nz,
      three = () => [0, 1, 2].map(() => new Float32Array(n)) as GiData['e'];
    this.data = { nx, ny, nz, min, hash, valid, e: three(), d: [three(), three(), three()] };
  }

  private active(m: DayMix): { p: Part; w: V3 }[] {
    const [a, b, k] = sunSpan(m.at),
      s = (q: number): V3 => [m.sun[0] * q, m.sun[1] * q, m.sun[2] * q];
    return ([['sky', m.sky], ['lamps', m.lamps], [`s${a}`, s(1 - k)], [`s${b}`, s(k)]] as [DayPart, V3][]).filter(([, w]) => w[0] + w[1] + w[2] > 1e-5).map(([id, w]) => ({ p: this.parts.get(id)!, w }));
  }

  /** Helligkeit im Freien für diese Mischung */
  open(m: DayMix): number {
    let l = 0;
    for (const { p, w } of this.active(m)) l += p.open[0] * w[0] * 0.2126 + p.open[1] * w[1] * 0.7152 + p.open[2] * w[2] * 0.0722;
    return l;
  }

  /** Mischt die Scheiben z0 … z1−1 nach `data`; mit `px` gleich in das Bild der Grafikkarte (`half` = Umrechnung, Aufbau siehe volume.ts) */
  mix(m: DayMix, z0: number, z1: number, px?: Uint16Array, half?: (v: number) => number) {
    const { nx, ny, nz, valid, e, d } = this.data,
      list = this.active(m),
      step = (nz + 2) * ny * nx * 4;
    const sum = new Float64Array(12);
    for (let y = 0; y < ny; y++)
      for (let z = z0; z < z1; z++)
        for (let x = 0; x < nx; x++) {
          const i = (y * nz + z) * nx + x;
          sum.fill(0);
          for (const { p, w } of list) {
            for (let c = 0; c < 3; c++) {
              const v = p.e[c][i] * w[c];
              sum[c] += v;
              for (let a = 0; a < 3; a++) sum[3 + a * 3 + c] += (p.d[a][c][i] / 127) * v;
            }
          }
          for (let c = 0; c < 3; c++) {
            const v = Math.max(1e-5, sum[c]);
            e[c][i] = v;
            for (let a = 0; a < 3; a++) d[a][c][i] = sum[3 + a * 3 + c] / v;
          }
          if (!px || !half) continue;
          const w = valid[i] ? 1 : GI_SOLID_W;
          for (let l = z === 0 ? 0 : z + 1; l <= (z === nz - 1 ? nz + 1 : z + 1); l++) {
            const o = ((l * ny + y) * nx + x) * 4;
            for (let c = 0; c < 3; c++) {
              px[o + c] = half(sum[c] * w);
              px[o + step + c] = half(sum[3 + c] * w);
              px[o + 2 * step + c] = half(sum[6 + c] * w);
              px[o + 3 * step + c] = half(sum[9 + c] * w);
            }
          }
        }
  }
}

/** Mittlere Farbe des hellsten Fünftels der Punkte in Augenhöhe */
function openOf(g: Grid, l: Light, town?: Zone): V3 {
  const list: { l: number; c: V3 }[] = [];
  for (let i = g.nx * g.nz; i < 2 * g.nx * g.nz; i++) {
    if (!g.valid[i]) continue;
    if (town) {
      const x = g.min[0] + ((i % g.nx) + 0.5) * GI_CELL,
        z = g.min[2] + ((Math.floor(i / g.nx) % g.nz) + 0.5) * GI_CELL;
      if (x < town.min.x || z < town.min.z || x > town.max.x || z > town.max.z) continue;
    }
    const c = [0, 1, 2].map((k) => l.e[k][i]) as V3;
    list.push({ l: c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, c });
  }
  list.sort((a, b) => a.l - b.l);
  const at = list.slice(Math.floor(list.length * 0.77), Math.max(1, Math.floor(list.length * 0.83)));
  return [0, 1, 2].map((k) => at.reduce((s, q) => s + q.c[k], 0) / Math.max(1, at.length)) as V3;
}
