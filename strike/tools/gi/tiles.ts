/**
 * Berechnet das feine Licht auf Wänden, Böden und Decken voraus: npx tsx tools/gi/tiles.ts [map …]
 * Braucht das Lichtvolumen (bake.ts, ruft dieses Werkzeug am Ende selbst auf) und python3 mit Pillow für das JPEG.
 * Je Messpunkt (14 cm) Strahlen in die Halbkugel vor der Fläche und zu jeder Lampe; ein Weichzeichner je Ebene nimmt das
 * Rauschen heraus. Ergebnis: Verhältnis zum Volumen, angehängt an public/assets/gi/<map>.json (Format: gi/tiles.ts im Web-Paket).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { getMap, MAPS } from '../../packages/shared/src/index';
import { decodeGi, fromFile, GI_CELL_Y, GI_SOLID_W, giEval, giFloors, giHash, type GiData, type GiFile } from '../../apps/web/src/game/render/gi/format';
import { encodeTable, packRatio, TILE, TILE_FRONT, TILE_LAYER, TILE_NEAR, TILE_PITCH, TILE_SLOTS, TILE_TEX, tileDim, tileSlot, TILES_PER_LAYER, type TileTable } from '../../apps/web/src/game/render/gi/tiles';
import { buildScene, gridAt, ROOT, Tracer, type Scene } from './scene';

const RAYS = Number(process.env.GI_TILE_RAYS ?? 64);
/** Mindesthelligkeit der Flächen im Verhältnis zur Mindesthelligkeit des Volumens: Ecken dürfen etwas dunkler werden */
const FLOOR = 0.6;

export interface Plane {
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  at: number;
  /** Rechtecke in der Ebene: u0, v0, u1, v1 */
  rects: [number, number, number, number][];
}
/** Achsen in der Ebene, wie im Shader: x-Flächen (z, y), y-Flächen (x, z), z-Flächen (x, y) */
export const UV = [[2, 1], [0, 2], [0, 1]] as const;

export function planesOf(s: Scene): Plane[] {
  const by = new Map<string, Plane>();
  for (let i = 0; i < s.flat.length; i++) {
    if (!s.flat[i]) continue;
    const B = s.box.subarray(i * 6, i * 6 + 6);
    for (const axis of [0, 1, 2] as const)
      for (const sign of [-1, 1] as const) {
        const at = Math.round(B[axis + (sign > 0 ? 3 : 0)] * 200) / 200;
        const key = `${axis}${sign}${at}`;
        let p = by.get(key);
        if (!p) by.set(key, (p = { axis, sign, at, rects: [] }));
        const [u, v] = UV[axis];
        p.rects.push([B[u], B[v], B[u + 3], B[v + 3]]);
      }
  }
  return [...by.values()];
}

/** Einstrahlung laut Volumen, Punkt für Punkt wie im Shader (giFetch + giIrradiance) */
const G = [0, 0, 0];
function volumeAt(g: GiData, x: number, y: number, z: number, n: readonly number[], out: Float64Array) {
  const cl = (v: number, m: number) => Math.min(m - 1, Math.max(0, v));
  gridAt(g, x + n[0] * 0.65, y + n[1] * 0.65, z + n[2] * 0.65, G);
  const gx = cl(G[0], g.nx), gy = cl(G[1], g.ny), gz = cl(G[2], g.nz);
  const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
  let W = 0;
  const e = [0, 0, 0], d = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (let k = 0; k < 8; k++) {
    const xi = Math.min(g.nx - 1, x0 + (k & 1)), yi = Math.min(g.ny - 1, y0 + ((k >> 1) & 1)), zi = Math.min(g.nz - 1, z0 + (k >> 2));
    const i = (yi * g.nz + zi) * g.nx + xi;
    const w = (k & 1 ? gx - x0 : 1 - gx + x0) * ((k >> 1) & 1 ? gy - y0 : 1 - gy + y0) * (k >> 2 ? gz - z0 : 1 - gz + z0) * (g.valid[i] ? 1 : GI_SOLID_W);
    if (w <= 0) continue;
    W += w;
    for (let c = 0; c < 3; c++) {
      const v = g.e[c][i] * w;
      e[c] += v;
      for (let a = 0; a < 3; a++) d[c][a] += g.d[a][c][i] * v;
    }
  }
  for (let c = 0; c < 3; c++) {
    const m = Math.max(1e-5, e[c] / W);
    out[c] = giEval(m, [d[c][0] / W / m, d[c][1] / W / m, d[c][2] / W / m], n as [number, number, number]);
  }
}

/** Wirkliche Einstrahlung auf einen Flächenpunkt: Himmel, besonnte und beschienene Flächen, Lampen mit weichem Schatten */
function gather(s: Scene, tr: Tracer, g: GiData, p: readonly number[], axis: number, sign: number, floor: number, seed: number, out: Float64Array) {
  const [ua, va] = UV[axis];
  const n = [0, 0, 0];
  n[axis] = sign;
  const o = [p[0] + n[0] * 0.012, p[1] + n[1] * 0.012, p[2] + n[2] * 0.012];
  const E = new Float64Array(3), hn: [number, number, number] = [0, 0, 0];
  let r = 0, gr = 0, b = 0;
  const [sx, sy, sz] = s.sun.dir, S = s.sky, w = Math.PI / RAYS;
  // Zufall je Messpunkt, damit statt Stufen feines Rauschen entsteht (nimmt der Weichzeichner heraus)
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)), (h ^= h >>> 12), (h >>> 0) / 4294967296);
  const ru = rnd(), rv = rnd();
  const d = [0, 0, 0];
  for (let k = 0; k < RAYS; k++) {
    const q = ((k + 0.5) / RAYS + ru) % 1, a = 2 * Math.PI * ((k * 0.6180339887 + rv) % 1), sr = Math.sqrt(q);
    d[axis] = sign * Math.sqrt(1 - q);
    d[ua] = Math.cos(a) * sr;
    d[va] = Math.sin(a) * sr;
    if (tr.cast(o[0], o[1], o[2], d[0], d[1], d[2], 400, false)) {
      const m = tr.hit * 3, t = tr.t;
      hn[0] = tr.n[0]; hn[1] = tr.n[1]; hn[2] = tr.n[2];
      const hx = o[0] + d[0] * t + hn[0] * 0.01, hy = o[1] + d[1] * t + hn[1] * 0.01, hz = o[2] + d[2] * t + hn[2] * 0.01;
      let sun = Math.max(0, hn[0] * sx + hn[1] * sy + hn[2] * sz);
      if (sun > 0 && tr.cast(hx, hy, hz, sx, sy, sz, 400, true)) sun = 0;
      volumeAt(g, hx, hy, hz, hn, E);
      r += s.emi[m] + (s.alb[m] / Math.PI) * (s.sun.e[0] * sun + E[0]);
      gr += s.emi[m + 1] + (s.alb[m + 1] / Math.PI) * (s.sun.e[1] * sun + E[1]);
      b += s.emi[m + 2] + (s.alb[m + 2] / Math.PI) * (s.sun.e[2] * sun + E[2]);
    } else if (d[1] < 0) {
      r += s.ground[0]; gr += s.ground[1]; b += s.ground[2];
    } else {
      const u = Math.floor((Math.atan2(d[2], d[0]) / (2 * Math.PI) + 0.5) * S.w) % S.w, v = Math.min(S.h - 1, Math.floor((0.5 - Math.asin(d[1]) / Math.PI) * S.h));
      const i = (v * S.w + u) * 3;
      r += S.px[i] + s.hemi.up[0]; gr += S.px[i + 1] + s.hemi.up[1]; b += S.px[i + 2] + s.hemi.up[2];
    }
  }
  r *= w; gr *= w; b *= w;
  for (const l of s.lamps) {
    if ((l.x - p[0]) ** 2 + (l.y - p[1]) ** 2 + (l.z - p[2]) ** 2 >= l.dist * l.dist) continue;
    for (let j = 0; j < 3; j++) {
      const dx = l.x + (rnd() - 0.5) * 0.3 - o[0], dy = l.y + (rnd() - 0.5) * 0.2 - o[1], dz = l.z + (rnd() - 0.5) * 0.3 - o[2];
      const len = Math.hypot(dx, dy, dz), u = 1 / Math.max(1e-3, len);
      const cos = (dx * n[0] + dy * n[1] + dz * n[2]) * u;
      if (cos <= 0 || len >= l.dist) continue;
      let k = Math.pow(Math.max(0.6, len), -l.decay) * Math.max(0, 1 - (len / l.dist) ** 4) ** 2 * cos;
      if (l.n) k *= Math.max(0, -(dx * l.n[0] + dy * l.n[1] + dz * l.n[2]) * u) * 2;
      if (k <= 0 || tr.cast(o[0], o[1], o[2], dx * u, dy * u, dz * u, len - 0.06, true)) continue;
      r += (l.rgb[0] * k) / 3; gr += (l.rgb[1] * k) / 3; b += (l.rgb[2] * k) / 3;
    }
  }
  out[0] = Math.hypot(r, floor); out[1] = Math.hypot(gr, floor); out[2] = Math.hypot(b, floor);
}

interface Baked {
  /** Kacheln der Ebene: Zelle u, v und je 16 × 16 × 3 Bytes */
  cells: { u: number; v: number; area: number; px: Uint8Array }[];
}

/** Eine Ebene: messen, glätten, Lücken füllen, in Kacheln schneiden */
function bakePlane(s: Scene, tr: Tracer, g: GiData, P: Plane, floor: number): Baked {
  const T = TILE_TEX, step = TILE / T, [ua, va] = UV[P.axis], dim = tileDim(g, GI_CELL_Y);
  const cells = new Set<number>();
  for (const [u0, v0, u1, v1] of P.rects) {
    const a = (k: number, lo: number) => Math.floor((lo - s.min[k]) / TILE + 1e-6), z = (k: number, hi: number) => Math.ceil((hi - s.min[k]) / TILE - 1e-6);
    for (let v = Math.max(0, a(va, v0)); v < Math.min(dim[va], z(va, v1)); v++) for (let u = Math.max(0, a(ua, u0)); u < Math.min(dim[ua], z(ua, u1)); u++) cells.add(v * 4096 + u);
  }
  const out: Baked = { cells: [] };
  if (!cells.size) return out;
  // Bildfläche der ganzen Ebene
  let U0 = 1e9, V0 = 1e9, U1 = -1, V1 = -1;
  for (const c of cells) (U0 = Math.min(U0, c % 4096)), (U1 = Math.max(U1, c % 4096)), (V0 = Math.min(V0, c >> 12)), (V1 = Math.max(V1, c >> 12));
  const W = (U1 - U0 + 1) * T, H = (V1 - V0 + 1) * T;
  const E = new Float32Array(W * H * 3), ok = new Uint8Array(W * H);
  const p = [0, 0, 0], e = new Float64Array(3);
  p[P.axis] = P.at;
  for (const c of cells)
    for (let j = 0; j < T; j++)
      for (let i = 0; i < T; i++) {
        const u = c % 4096, v = c >> 12;
        p[ua] = s.min[ua] + u * TILE + (i + 0.5) * step;
        p[va] = s.min[va] + v * TILE + (j + 0.5) * step;
        if (!P.rects.some((r) => p[ua] >= r[0] - step * 0.5 && p[va] >= r[1] - step * 0.5 && p[ua] <= r[2] + step * 0.5 && p[va] <= r[3] + step * 0.5)) continue;
        // an der Kante der Fläche: Messpunkt hereinziehen
        const f = [...p];
        f[P.axis] += P.sign * 0.015;
        if (tr.solid(f[0], f[1], f[2])) continue;
        const o = ((v - V0) * T + j) * W + (u - U0) * T + i;
        gather(s, tr, g, p, P.axis, P.sign, floor, (o * 31 + P.at * 977 + P.axis * 7 + P.sign) | 0, e);
        ok[o] = 1;
        E.set(e, o * 3);
      }
  // Glätten: Umkreis von zwei Messpunkten; deutlich andere Helligkeit (Schattenkante, Wand dazwischen) zählt kaum
  const lum = (o: number) => E[o * 3] * 0.2126 + E[o * 3 + 1] * 0.7152 + E[o * 3 + 2] * 0.0722;
  let cur = E;
  for (const wide of [1, 2]) {
    const nxt = new Float32Array(E.length);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = y * W + x;
        if (!ok[o]) continue;
        const l0 = Math.max(1e-4, cur[o * 3 + 1]);
        let w = 0, a = 0, b = 0, c = 0;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const X = x + dx * wide, Y = y + dy * wide;
            if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
            const q = Y * W + X;
            if (!ok[q]) continue;
            // nichts über eine Wand hinweg: auf halbem Weg muss die Fläche frei sein
            if (wide === 2 && !ok[(y + dy) * W + x + dx]) continue;
            const k = Math.exp(-(dx * dx + dy * dy) / 3 - (Math.log(Math.max(1e-4, cur[q * 3 + 1]) / l0) / 0.35) ** 2);
            w += k; a += cur[q * 3] * k; b += cur[q * 3 + 1] * k; c += cur[q * 3 + 2] * k;
          }
        nxt[o * 3] = a / w; nxt[o * 3 + 1] = b / w; nxt[o * 3 + 2] = c / w;
      }
    cur = nxt;
  }
  void lum;
  // Verhältnis zum Volumen
  const R = new Float32Array(W * H * 3), n = [0, 0, 0];
  n[P.axis] = P.sign;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = y * W + x;
      if (!ok[o]) continue;
      p[ua] = s.min[ua] + (U0 + (x + 0.5) / T) * TILE;
      p[va] = s.min[va] + (V0 + (y + 0.5) / T) * TILE;
      volumeAt(g, p[0], p[1], p[2], n, e);
      for (let c = 0; c < 3; c++) R[o * 3 + c] = cur[o * 3 + c] / Math.max(1e-4, e[c]);
    }
  // Lücken (Rand, verdeckte Stellen) aus den Nachbarn füllen
  const had = ok.slice();
  for (let round = 0; round < 16; round++) {
    const was = had.slice();
    let any = false;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = y * W + x;
        if (was[o]) continue;
        let w = 0, a = 0, b = 0, c = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const X = x + dx, Y = y + dy;
            if (X < 0 || Y < 0 || X >= W || Y >= H || !was[Y * W + X]) continue;
            const q = (Y * W + X) * 3;
            w++; a += R[q]; b += R[q + 1]; c += R[q + 2];
          }
        if (!w) continue;
        R[o * 3] = a / w; R[o * 3 + 1] = b / w; R[o * 3 + 2] = c / w;
        had[o] = 1;
        any = true;
      }
    if (!any) break;
  }
  for (const c of cells) {
    const u = c % 4096, v = c >> 12;
    let area = 0;
    for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) area += ok[((v - V0) * T + j) * W + (u - U0) * T + i];
    if (area < 6) continue;
    const px = new Uint8Array(TILE_PITCH * TILE_PITCH * 3).fill(128);
    for (let j = 0; j < TILE_PITCH; j++)
      for (let i = 0; i < TILE_PITCH; i++) {
        // Randpunkte aus der Nachbarkachel, am Rand der Fläche wiederholt
        let X = (u - U0) * T + i - 1, Y = (v - V0) * T + j - 1;
        const cx = (u - U0) * T + Math.min(T - 1, Math.max(0, i - 1)), cy = (v - V0) * T + Math.min(T - 1, Math.max(0, j - 1));
        if (X < 0 || Y < 0 || X >= W || Y >= H || !had[Y * W + X]) (X = cx), (Y = cy);
        const o = Y * W + X;
        if (had[o]) for (let k = 0; k < 3; k++) px[(j * TILE_PITCH + i) * 3 + k] = packRatio(R[o * 3 + k]);
      }
    out.cells.push({ u, v, area, px });
  }
  return out;
}

function floorOf(g: GiData): number {
  // bake.ts hebt das Volumen auf 20 % der üblichen Helligkeit im Freien; dieselbe Bezugsgröße
  const lum: number[] = [];
  for (let i = g.nx * g.nz; i < 2 * g.nx * g.nz; i++) if (g.valid[i]) lum.push(g.e[0][i] * 0.2126 + g.e[1][i] * 0.7152 + g.e[2][i] * 0.0722);
  lum.sort((a, b) => a - b);
  return lum[Math.floor(lum.length * 0.8)] * 0.2 * FLOOR;
}

export async function bakeTiles(id: string, pool: Worker[]): Promise<void> {
  const t0 = Date.now(), file = `${ROOT}gi/${id}.json`;
  const json = JSON.parse(readFileSync(file, 'utf8')) as GiFile;
  const g = decodeGi(fromFile(json)), map = getMap(id);
  g.floor = giFloors(map);
  if (g.hash !== giHash(map)) throw new Error(`${id}: Lichtvolumen veraltet, zuerst tools/gi/bake.ts`);
  const s = buildScene(map, map.hub && 'sky'), planes = planesOf(s);
  const done: Baked[] = new Array(planes.length);
  // große Ebenen zuerst
  const size = (P: Plane) => P.rects.reduce((a, r) => a + (r[2] - r[0]) * (r[3] - r[1]), 0);
  const order = planes.map((_, i) => i).sort((a, b) => size(planes[b]) - size(planes[a]));
  let next = 0;
  await Promise.all(
    pool.map(
      (w) =>
        new Promise<void>((res, rej) => {
          const go = () => {
            if (next >= order.length) return res();
            const i = order[next++];
            w.once('message', (m: { error?: string; baked: Baked }) => (m.error ? rej(new Error(m.error)) : ((done[i] = m.baked), go())));
            w.postMessage({ id, plane: i });
          };
          go();
        }),
    ),
  );
  // Tabelle: je Zelle und Richtung die beiden größten Flächen; nahe Zellgrenzen auch in der Nachbarzelle eintragen
  const dim = tileDim(g, GI_CELL_Y), n = dim[0] * dim[1] * dim[2] * 6 * TILE_SLOTS;
  const table: TileTable = { dim, tile: new Uint16Array(n), depth: new Float32Array(n), count: 0 };
  const area = new Float32Array(n), who: (Uint8Array | null)[] = new Array(n).fill(null);
  let lost = 0;
  planes.forEach((P, i) => {
    const [ua, va] = UV[P.axis];
    const a = (P.at + P.sign * TILE_FRONT - s.min[P.axis]) / TILE, c0 = Math.floor(a), f = a - c0;
    const spots = [[c0, f]];
    if (f * TILE < TILE_NEAR) spots.push([c0 - 1, f + 1]);
    if ((1 - f) * TILE < TILE_NEAR) spots.push([c0 + 1, f - 1]);
    for (const c of done[i].cells)
      for (const [k, depth] of spots) {
        if (k < 0 || k >= dim[P.axis]) continue;
        const at = [0, 0, 0];
        at[P.axis] = k; at[ua] = c.u; at[va] = c.v;
        const e = tileSlot(dim, at[0], at[1], at[2], P.axis, P.sign > 0);
        // schwächster Platz; eigene Zelle geht vor Nachbarzelle
        const rank = c.area * (k === c0 ? 1 : 0.5);
        const j = area[e] <= area[e + 1] ? e : e + 1;
        if (area[j] > 0) lost++;
        if (rank <= area[j]) continue;
        area[j] = rank; who[j] = c.px; table.depth[j] = depth;
      }
  });
  const num = new Map<Uint8Array, number>();
  for (let i = 0; i < n; i++) {
    const px = who[i];
    if (!px) continue;
    if (!num.has(px)) num.set(px, num.size);
    table.tile[i] = num.get(px)! + 1;
  }
  table.count = num.size;
  if (table.count > 65000) throw new Error(`${id}: zu viele Lichtkacheln`);
  const layers = Math.ceil(table.count / TILES_PER_LAYER), L = TILE_LAYER, per = L / TILE_PITCH;
  const img = Buffer.alloc(L * L * layers * 3, 128);
  for (const [px, k] of num) {
    const x0 = (k % per) * TILE_PITCH, y0 = Math.floor(k / per) * TILE_PITCH;
    for (let y = 0; y < TILE_PITCH; y++) img.set(px.subarray(y * TILE_PITCH * 3, (y + 1) * TILE_PITCH * 3), ((y0 + y) * L + x0) * 3);
  }
  const py = spawnSync('python3', ['-I', '-c', `import sys\nfrom PIL import Image\nim=Image.frombytes('RGB',(${L},${L * layers}),sys.stdin.buffer.read())\nim.save(sys.stdout.buffer,'JPEG',quality=88,optimize=True,subsampling=2)`], { input: img, maxBuffer: 1 << 28 });
  if (py.status !== 0) throw new Error(`JPEG: ${py.stderr}`);
  json.tiles = Buffer.from(encodeTable(table)).toString('base64');
  json.light = py.stdout.toString('base64');
  json.lit = giHash(map);
  writeFileSync(file, JSON.stringify(json));
  let dark = 0;
  for (let i = 0; i < img.length; i += 3) if (img[i + 1] < 84) dark++;
  console.log(`${id}: ${planes.length} Ebenen, ${table.count} Kacheln, ${layers} Lagen, verdrängt ${lost}, dunkler als halb ${((dark / img.length) * 300).toFixed(1)} %, Tabelle ${(json.tiles.length / 1024).toFixed(0)} kB, Bild ${(json.light.length / 1024).toFixed(0)} kB, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
}

export const tilePool = () => Array.from({ length: Math.max(1, availableParallelism()) }, () => new Worker(new URL(import.meta.url), { workerData: 'tiles', execArgv: ['--import', 'tsx'] }));

if (isMainThread && process.argv[1]?.endsWith('tiles.ts')) {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : MAPS.map((m) => m.id);
  const pool = tilePool();
  for (const id of ids) await bakeTiles(id, pool);
  await Promise.all(pool.map((w) => w.terminate()));
} else if (workerData === 'tiles') {
  let id = '', s: Scene, tr: Tracer, g: GiData, planes: Plane[], floor = 0;
  parentPort!.on('message', (m: { id: string; plane: number }) => {
    try {
      if (m.id !== id) {
        s = buildScene(getMap(m.id), getMap(m.id).hub && 'sky');
        tr = new Tracer(s);
        g = decodeGi(fromFile(JSON.parse(readFileSync(`${ROOT}gi/${m.id}.json`, 'utf8')) as GiFile));
        g.floor = giFloors(getMap(m.id));
        planes = planesOf(s);
        floor = floorOf(g);
        id = m.id;
      }
      parentPort!.postMessage({ baked: bakePlane(s, tr, g, planes[m.plane], floor) });
    } catch (e) {
      parentPort!.postMessage({ error: String((e as Error).stack) });
    }
  });
}
