import { placeLamps } from '../placeLamps';
import { unzlibSync, zlibSync } from 'three/examples/jsm/libs/fflate.module.js';
import { fromText } from '../bytes';
import { Terrain, worldBounds, type MapDef } from '@strike/shared';
import { lightSetup } from '../themes';

/**
 * Lichtvolumen einer Map: vorberechnetes indirektes Licht auf einem Raster aus Messpunkten.
 * Je Punkt mittlere Einstrahlung (RGB) und deren Richtung je Farbe (L1-Kugelfunktionen). Erzeugt von
 * `tools/gi/bake.ts`, gelesen von `volume.ts`. Ohne DOM und WebGL, damit Werkzeug und Tests dasselbe Format nutzen.
 */

/** Erhöhen, wenn sich Rechenweg oder Format ändern – ältere Dateien gelten dann als veraltet */
export const GI_VERSION = 5;
/** Rasterweite: waagerecht und senkrecht (m) */
export const GI_CELL = 1;
export const GI_CELL_Y = 1.1;
/** Höhe des Volumens über y = 0; darüber gilt die oberste Schicht */
export const GI_TOP = 11;
/** Gewicht von Punkten in festen Körpern: Sie füllen nur Lücken und verfälschen freie Nachbarn nicht */
export const GI_SOLID_W = 0.01;

export interface GiData {
  nx: number;
  ny: number;
  nz: number;
  min: [number, number, number];
  hash: number;
  /** Boden unter dem Raster je Spalte (x, dann z), wenn zur Map Gelände gehört: Das Raster folgt ihm (giFloors) */
  floor?: Float32Array | null;
  /** 1 = freier Messpunkt */
  valid: Uint8Array;
  /** mittlere Einstrahlung (Reihenfolge x, dann z, dann y) */
  e: [Float32Array, Float32Array, Float32Array];
  /** Richtung × Stärke relativ zu `e` (−1 … 1): [Achse][Farbe] */
  d: [Float32Array, Float32Array, Float32Array][];
}

/** Erhöhen, wenn sich die Anteile des Tageslichts ändern (day.ts) */
const DAY_LIGHT = 1;
const LOG_K = 48;

/** Kennung von Geometrie, Lampen und Himmelslicht, aus denen das Licht berechnet wurde */
export function giHash(map: MapDef): number {
  let h = 2166136261 ^ GI_VERSION;
  const add = (v: number) => {
    h = Math.imul(h ^ Math.round(v * 100), 16777619);
  };
  const str = (s: string) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  };
  const box = (b: { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number }; mat: string; tint?: number }) => {
    add(b.min.x), add(b.min.y), add(b.min.z), add(b.max.x), add(b.max.y), add(b.max.z);
    str(b.mat);
    add(b.tint ?? 0);
  };
  map.brushes.forEach(box);
  map.ramps.forEach(box);
  for (const l of map.lights) add(l.pos.x), add(l.pos.y), add(l.pos.z), add(l.color), add(l.intensity), add(l.distance);
  for (const d of map.decor) {
    for (const l of placeLamps(d)) l.p.forEach(add), add(l.color), add(l.k), add(l.dist);
    if (d.kind !== 'light_strip' && d.kind !== 'neon_sign' && d.kind !== 'lantern') continue;
    add(d.pos.x), add(d.pos.y), add(d.pos.z), add(d.yaw ?? 0), add(d.color ?? 0);
    if (d.size) add(d.size.x), add(d.size.y), add(d.size.z);
  }
  if (map.terrain) {
    const t = map.terrain;
    add(t.x0), add(t.z0), add(t.nx), add(t.cell);
    for (let i = 0; i < t.h.length; i++) h = Math.imul(h ^ (Math.round(t.h[i] * 20) * 8 + t.ground[i]), 16777619);
  }
  // Insel: Licht in Anteilen für den ganzen Tag (day.ts); zählt deren Rechenweg mit
  if (map.hub) add(DAY_LIGHT);
  const L = lightSetup(map);
  add(L.sunIntensity), add(L.envIntensity), add(L.hemiIntensity), add(L.giSky);
  return h >>> 0;
}

export function giSize(map: MapDef): { nx: number; ny: number; nz: number; min: [number, number, number] } {
  const b = worldBounds(map);
  return {
    nx: Math.round((b.max.x - b.min.x) / GI_CELL),
    ny: Math.round(GI_TOP / GI_CELL_Y),
    nz: Math.round((b.max.z - b.min.z) / GI_CELL),
    min: [b.min.x, 0, b.min.z],
  };
}

/** So weit (m) geht der Boden des Rasters vom Rand der Map ins Gelände über */
const FLOOR_BLEND = 6;
/**
 * Boden des Rasters je Spalte: im Gelände die Oberfläche (oder der Meeresspiegel), auf der Map selbst 0. So reichen
 * elf Meter Höhe für den Strand wie für die Kuppe des Hügels. Null = Map ohne Gelände.
 */
export function giFloors(map: MapDef): Float32Array | null {
  if (!map.terrain) return null;
  const land = new Terrain(map.terrain),
    { nx, nz, min } = giSize(map),
    b = map.bounds,
    sea = map.hub?.sea ?? -Infinity,
    out = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const x = min[0] + (i + 0.5) * GI_CELL,
        z = min[2] + (j + 0.5) * GI_CELL,
        away = Math.max(b.min.x - x, x - b.max.x, b.min.z - z, z - b.max.z);
      if (away <= 0) continue;
      const k = Math.min(1, away / FLOOR_BLEND);
      out[j * nx + i] = Math.max(land.height(x, z), sea) * k * k * (3 - 2 * k);
    }
  return out;
}
/** Boden des Rasters an einer Stelle; `gx`, `gz` in Zellen ab der ersten Zellenmitte */
export function floorAt(g: Pick<GiData, 'nx' | 'nz' | 'floor'>, gx: number, gz: number): number {
  const f = g.floor;
  if (!f) return 0;
  const x = Math.min(g.nx - 1, Math.max(0, gx)),
    z = Math.min(g.nz - 1, Math.max(0, gz)),
    i = Math.min(g.nx - 2, Math.floor(x)),
    j = Math.min(g.nz - 2, Math.floor(z)),
    u = x - i,
    v = z - j,
    o = j * g.nx + i;
  return (f[o] * (1 - u) + f[o + 1] * u) * (1 - v) + (f[o + g.nx] * (1 - u) + f[o + g.nx + 1] * u) * v;
}

/** Dateiform: Bytes als Text in JSON (`bytes.ts`) – lädt überall, auch dort, wo nur Textdateien ausgeliefert werden (Artefakt) */
export interface GiFile {
  data: string;
  /** Tageslicht in Anteilen (day.ts); `data` ist dann der freie Himmel */
  parts?: Record<string, string>;
  /** feines Licht auf den Flächen (tiles.ts): Tabelle, Bild mit allen Kacheln (JPEG) und Kennung der Map dazu */
  tiles?: string;
  light?: string;
  lit?: number;
}
export const fromFile = (f: Pick<GiFile, 'data'>): Uint8Array => fromText(f.data);

/** Kopf (JSON) + verkettete, gepackte Ebenen mit je einem Byte pro Messpunkt */
export function encodeGi(g: GiData): Uint8Array {
  const n = g.nx * g.ny * g.nz;
  let top = 0.01;
  for (let i = 0; i < n; i++) if (g.valid[i]) top = Math.max(top, g.e[0][i], g.e[1][i], g.e[2][i]);
  const planes = new Uint8Array(n * 13);
  const L = Math.log2(1 + top * LOG_K);
  let o = 0;
  const put = (f: (i: number) => number) => {
    let last = 0;
    for (let i = 0; i < n; i++) {
      // Punkte ohne Daten wiederholen den Vorgänger; gespeichert werden Unterschiede – beides packt sich besser
      const v = f(i);
      const q = v < 0 ? last : v;
      planes[o++] = (q - last) & 255;
      last = q;
    }
  };
  put((i) => g.valid[i]);
  const used = (i: number) => g.e[0][i] + g.e[1][i] + g.e[2][i] > 0;
  for (let c = 0; c < 3; c++) put((i) => (used(i) ? Math.round((255 * Math.log2(1 + Math.min(top, g.e[c][i]) * LOG_K)) / L) : -1));
  for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) put((i) => (used(i) ? Math.round(Math.max(-1, Math.min(1, g.d[a][c][i])) * 127) + 128 : -1));
  const head = new TextEncoder().encode(JSON.stringify({ v: GI_VERSION, nx: g.nx, ny: g.ny, nz: g.nz, min: g.min, hash: g.hash, top }));
  const body = zlibSync(planes, { level: 9 });
  const out = new Uint8Array(4 + head.length + body.length);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  out.set(body, 4 + head.length);
  return out;
}

/** Entpackte Datei: je Punkt ein Byte und Ebene (3 Farben, dann 3 Achsen × 3 Farben), `lut` = Einstrahlung je Farbbyte */
export interface GiPlanes extends Pick<GiData, 'nx' | 'ny' | 'nz' | 'min' | 'hash' | 'valid'> {
  planes: Uint8Array;
  lut: Float32Array;
}
export function decodePlanes(buf: Uint8Array): GiPlanes {
  const hl = new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(0, true);
  if (hl > 4096) throw new Error('kein Lichtvolumen');
  const h = JSON.parse(new TextDecoder().decode(buf.subarray(4, 4 + hl))) as { v: number; nx: number; ny: number; nz: number; min: [number, number, number]; hash: number; top: number };
  if (h.v !== GI_VERSION) throw new Error(`Lichtvolumen Version ${h.v}, erwartet ${GI_VERSION}`);
  const n = h.nx * h.ny * h.nz;
  const all = unzlibSync(buf.subarray(4 + hl));
  if (all.length !== n * 13) throw new Error('Lichtvolumen unvollständig');
  for (let k = 0; k < 13; k++) for (let i = k * n, last = 0, end = i + n; i < end; i++) all[i] = last = (last + all[i]) & 255;
  const L = Math.log2(1 + h.top * LOG_K);
  const lut = Float32Array.from({ length: 256 }, (_, i) => (2 ** ((i / 255) * L) - 1) / LOG_K);
  return { nx: h.nx, ny: h.ny, nz: h.nz, min: h.min, hash: h.hash, valid: all.slice(0, n), planes: all.subarray(n), lut };
}

export function decodeGi(buf: Uint8Array): GiData {
  const { planes, lut, ...g } = decodePlanes(buf),
    n = g.nx * g.ny * g.nz,
    at = (k: number) => planes.subarray(k * n, (k + 1) * n);
  const e = [0, 1, 2].map((c) => Float32Array.from(at(c), (v) => lut[v])) as GiData['e'];
  const d = [0, 1, 2].map((a) => [0, 1, 2].map((c) => Float32Array.from(at(3 + a * 3 + c), (v) => (v - 128) / 127))) as GiData['d'];
  return { ...g, e, d };
}

/**
 * Einstrahlung für eine Flächenrichtung aus Mittelwert und Richtung (nichtlineare L1-Auswertung nach Geomerics):
 * nie negativ, und eine einzelne Lichtrichtung ergibt genau den richtigen Wert. Dieselbe Formel steht im Shader.
 */
export function giEval(e: number, d: [number, number, number], n: [number, number, number]): number {
  const r = Math.min(0.999, Math.hypot(d[0], d[1], d[2]));
  if (r < 1e-4) return e;
  const q = 0.5 + (0.5 * (d[0] * n[0] + d[1] * n[1] + d[2] * n[2])) / r;
  const p = 1 + 2 * r,
    a = (1 - r) / (1 + r);
  return e * (a + (1 - a) * (p + 1) * Math.pow(Math.max(0, q), p));
}
