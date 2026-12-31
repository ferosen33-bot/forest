/**
 * Berechnet das indirekte Licht der Maps voraus: npx tsx tools/gi/bake.ts [map …]
 * Strahlen von jedem Messpunkt gegen die Map-Quader; Himmel, besonnte Flächen, Lampen und Leuchtschilder,
 * mehrere Rückwürfe; danach das feine Licht der Flächen (tiles.ts). Ergebnis: apps/web/public/assets/gi/<map>.json (Format: apps/web/src/game/render/gi/format.ts).
 * Neu rechnen, sobald sich eine Map ändert – `gi.test.ts` meldet veraltete Dateien.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { getMap, MAPS } from '../../packages/shared/src/index';
import { encodeGi, GI_CELL, GI_CELL_Y, giHash, type GiData, type GiFile } from '../../apps/web/src/game/render/gi/format';
import { DAY_PARTS, type DayPart } from '../../apps/web/src/game/render/gi/day';
import { buildScene, ROOT, Tracer, type Scene } from './scene';
import { bakeTiles, tilePool } from './tiles';

const RAYS = Number(process.env.GI_RAYS ?? 320);
/** Rückwürfe: Die ersten Durchgänge liefern nur Licht für den nächsten und kommen mit weniger Strahlen aus */
const PASS_RAYS = [RAYS * 0.3, RAYS * 0.3, RAYS].map(Math.round);
/** Untergrenze der Helligkeit im Verhältnis zum Freien */
const MIN_LIGHT = 0.2;

/** Gleichmäßig verteilte Richtungen (Fibonacci-Kugel) */
function directions(n: number): Float32Array {
  const d = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5));
    d[i * 3] = Math.cos(a) * r; d[i * 3 + 1] = y; d[i * 3 + 2] = Math.sin(a) * r;
  }
  return d;
}

/** 12 Werte je Punkt: Mittel RGB, dann Richtungsanteil x/y/z je RGB (absolut, nicht relativ) */
type Field = Float32Array;

function sample(s: Scene, valid: Uint8Array, f: Field, x: number, y: number, z: number, n: [number, number, number], out: Float32Array) {
  // wie im Shader: Messstelle ein Stück vor der Fläche, nur freie Punkte zählen
  const gx = (x + n[0] * 0.65 - s.min[0]) / GI_CELL - 0.5, gy = (y + n[1] * 0.65 - s.min[1]) / GI_CELL_Y - 0.5, gz = (z + n[2] * 0.65 - s.min[2]) / GI_CELL - 0.5;
  const x0 = Math.floor(gx), y0 = Math.floor(gy), z0 = Math.floor(gz);
  const acc = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  let W = 0;
  for (let k = 0; k < 8; k++) {
    const xi = Math.min(s.nx - 1, Math.max(0, x0 + (k & 1))), yi = Math.min(s.ny - 1, Math.max(0, y0 + ((k >> 1) & 1))), zi = Math.min(s.nz - 1, Math.max(0, z0 + (k >> 2)));
    const i = (yi * s.nz + zi) * s.nx + xi;
    if (!valid[i]) continue;
    const w = (k & 1 ? gx - x0 : 1 - gx + x0) * ((k >> 1) & 1 ? gy - y0 : 1 - gy + y0) * (k >> 2 ? gz - z0 : 1 - gz + z0);
    if (w <= 0) continue;
    W += w;
    for (let c = 0; c < 12; c++) acc[c] += f[i * 12 + c] * w;
  }
  out[0] = out[1] = out[2] = 0;
  if (W < 1e-4) return;
  for (let c = 0; c < 3; c++) {
    const e = acc[c] / W;
    if (e <= 0) continue;
    const dx = acc[3 + c] / W, dy = acc[6 + c] / W, dz = acc[9 + c] / W;
    const m = Math.hypot(dx, dy, dz), r = Math.min(0.999, m / e);
    if (r < 1e-4) { out[c] = e; continue; }
    const q = 0.5 + (0.5 * (dx * n[0] + dy * n[1] + dz * n[2])) / m, p = 1 + 2 * r, a = (1 - r) / (1 + r);
    out[c] = e * (a + (1 - a) * (p + 1) * Math.pow(Math.max(0, q), p));
  }
}

function pass(s: Scene, tr: Tracer, valid: Uint8Array, prev: Field, out: Field, y0: number, y1: number, first: boolean, rays: number) {
  const D = directions(rays);
  const [sx, sy, sz] = s.sun.dir;
  const E = new Float32Array(3);
  const S = s.sky;
  const groundLit = [0, 1, 2].map((c) => {
    let sky = 0;
    for (let i = 0; i < S.w * (S.h / 2); i++) sky += S.px[i * 3 + c] / (S.w * (S.h / 2));
    return (s.ground[c] / Math.PI) * (s.sun.e[c] * Math.max(0, sy) + sky * Math.PI);
  });
  for (let iy = y0; iy < y1; iy++)
    for (let iz = 0; iz < s.nz; iz++)
      for (let ix = 0; ix < s.nx; ix++) {
        const i = (iy * s.nz + iz) * s.nx + ix;
        if (!valid[i]) continue;
        const px = s.min[0] + (ix + 0.5) * GI_CELL, py = s.min[1] + (iy + 0.5) * GI_CELL_Y, pz = s.min[2] + (iz + 0.5) * GI_CELL;
        const o = i * 12;
        const add = (r: number, g: number, b: number, dx: number, dy: number, dz: number) => {
          out[o] += r; out[o + 1] += g; out[o + 2] += b;
          out[o + 3] += r * dx; out[o + 4] += g * dx; out[o + 5] += b * dx;
          out[o + 6] += r * dy; out[o + 7] += g * dy; out[o + 8] += b * dy;
          out[o + 9] += r * dz; out[o + 10] += g * dz; out[o + 11] += b * dz;
        };
        for (const l of s.lamps) {
          const dx = l.x - px, dy = l.y - py, dz = l.z - pz;
          const d = Math.hypot(dx, dy, dz);
          if (d >= l.dist) continue;
          const u = 1 / Math.max(1e-3, d);
          let k = Math.pow(Math.max(0.6, d), -l.decay) * Math.max(0, 1 - (d / l.dist) ** 4) ** 2 * 0.25;
          if (l.n) k *= Math.max(0, -(dx * l.n[0] + dy * l.n[1] + dz * l.n[2]) * u) * 2;
          if (k <= 0 || tr.cast(px, py, pz, dx * u, dy * u, dz * u, d - 0.05, true)) continue;
          add(l.rgb[0] * k, l.rgb[1] * k, l.rgb[2] * k, dx * u, dy * u, dz * u);
        }
        const w = Math.PI / rays;
        for (let k = 0; k < rays; k++) {
          const dx = D[k * 3], dy = D[k * 3 + 1], dz = D[k * 3 + 2];
          let r: number, g: number, b: number;
          if (tr.cast(px, py, pz, dx, dy, dz, 400, false)) {
            const h = tr.hit * 3, t = tr.t;
            const n: [number, number, number] = [0, 0, 0];
            n[tr.axis] = tr.sign;
            const hx = px + dx * t + n[0] * 0.01, hy = py + dy * t + n[1] * 0.01, hz = pz + dz * t + n[2] * 0.01;
            let sun = n[0] * sx + n[1] * sy + n[2] * sz;
            if (sun > 0 && tr.cast(hx, hy, hz, sx, sy, sz, 400, true)) sun = 0;
            sun = Math.max(0, sun);
            if (first) E[0] = E[1] = E[2] = 0;
            else sample(s, valid, prev, hx, hy, hz, n, E);
            r = s.emi[h] + (s.alb[h] / Math.PI) * (s.sun.e[0] * sun + E[0]);
            g = s.emi[h + 1] + (s.alb[h + 1] / Math.PI) * (s.sun.e[1] * sun + E[1]);
            b = s.emi[h + 2] + (s.alb[h + 2] / Math.PI) * (s.sun.e[2] * sun + E[2]);
          } else if (dy < 0) {
            // jenseits der Map: ebener Boden in Themenfarbe
            r = groundLit[0]; g = groundLit[1]; b = groundLit[2];
          } else {
            const u = Math.floor((Math.atan2(dz, dx) / (2 * Math.PI) + 0.5) * S.w) % S.w, v = Math.min(S.h - 1, Math.floor((0.5 - Math.asin(dy) / Math.PI) * S.h));
            const q = (v * S.w + u) * 3;
            r = S.px[q] + s.hemi.up[0]; g = S.px[q + 1] + s.hemi.up[1]; b = S.px[q + 2] + s.hemi.up[2];
          }
          add(r * w, g * w, b * w, dx, dy, dz);
        }
      }
}

async function bake(id: string, pool: Worker[], part?: DayPart): Promise<string> {
  const t0 = Date.now();
  const map = getMap(id);
  const s = buildScene(map, part);
  const n = s.nx * s.ny * s.nz;
  const tr = new Tracer(s);
  const valid = new Uint8Array(new SharedArrayBuffer(n));
  // frei = nicht in einem Körper und nicht in einem abgeschlossenen Hohlraum unter der Map
  for (let i = 0; i < n; i++) {
    const ix = i % s.nx, iz = Math.floor(i / s.nx) % s.nz, iy = Math.floor(i / (s.nx * s.nz));
    valid[i] = tr.solid(s.min[0] + (ix + 0.5) * GI_CELL, s.min[1] + (iy + 0.5) * GI_CELL_Y, s.min[2] + (iz + 0.5) * GI_CELL) ? 0 : 1;
  }
  let prev = new Float32Array(new SharedArrayBuffer(n * 48));
  for (let p = 0; p < PASS_RAYS.length; p++) {
    const out = new Float32Array(new SharedArrayBuffer(n * 48));
    // Schichten reihum verteilen: untere kosten mehr
    let next = 0;
    await Promise.all(
      pool.map(
        (w) =>
          new Promise<void>((res, rej) => {
            const step = () => {
              if (next >= s.ny) return res();
              const y = next++;
              w.once('message', (m: { error?: string }) => (m.error ? rej(new Error(m.error)) : step()));
              w.postMessage({ id, part, valid, prev, out, y, first: p === 0, rays: PASS_RAYS[p] });
            };
            step();
          }),
      ),
    );
    prev = out;
  }
  const g: GiData = { nx: s.nx, ny: s.ny, nz: s.nz, min: s.min, hash: giHash(map), valid: Uint8Array.from(valid), e: [0, 1, 2].map(() => new Float32Array(n)) as GiData['e'], d: [0, 1, 2].map(() => [0, 1, 2].map(() => new Float32Array(n))) as GiData['d'] };
  // Punkte in Körpern: Mittel der freien Nachbarn, damit auch Flächen in engen Ecken etwas finden
  let cur = prev;
  const has = Uint8Array.from(valid);
  for (let round = 0; round < 2; round++) {
    const nxt = cur.slice(), had = has.slice();
    for (let i = 0; i < n; i++) {
      if (had[i]) continue;
      const ix = i % s.nx, iz = Math.floor(i / s.nx) % s.nz, iy = Math.floor(i / (s.nx * s.nz));
      let c = 0;
      const acc = new Float32Array(12);
      for (let k = 0; k < 27; k++) {
        const x = ix + (k % 3) - 1, z = iz + (Math.floor(k / 3) % 3) - 1, y = iy + Math.floor(k / 9) - 1;
        if (x < 0 || z < 0 || y < 0 || x >= s.nx || z >= s.nz || y >= s.ny) continue;
        const j = (y * s.nz + z) * s.nx + x;
        if (!had[j]) continue;
        c++;
        for (let q = 0; q < 12; q++) acc[q] += cur[j * 12 + q];
      }
      if (!c) continue;
      for (let q = 0; q < 12; q++) nxt[i * 12 + q] = acc[q] / c;
      has[i] = 1;
    }
    cur = nxt;
  }
  // Mindesthelligkeit: Gegner müssen auch in der dunkelsten Ecke erkennbar bleiben
  const lum: number[] = [];
  for (let i = s.nx * s.nz; i < 2 * s.nx * s.nz; i++) if (valid[i]) lum.push(cur[i * 12] * 0.2126 + cur[i * 12 + 1] * 0.7152 + cur[i * 12 + 2] * 0.0722);
  lum.sort((a, b) => a - b);
  // (bei Licht in Anteilen genügt sie im Himmelslicht)
  const floor = part && part !== 'sky' ? 1e-4 : lum[Math.floor(lum.length * 0.8)] * MIN_LIGHT;
  let sum = 0, cnt = 0;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) {
      const e = cur[i * 12 + c];
      g.e[c][i] = e > 0 ? Math.hypot(e, floor) : 0;
      if (e > 0) for (let a = 0; a < 3; a++) g.d[a][c][i] = cur[i * 12 + 3 + a * 3 + c] / e;
      if (valid[i]) (sum += e / 3), c || cnt++;
    }
  const buf = encodeGi(g);
  console.log(`${id}${part ? ` ${part}` : ''}: ${s.nx}×${s.ny}×${s.nz}, frei ${cnt}, Lampen ${s.lamps.length}, Quader ${s.box.length / 6}, Ø ${(sum / cnt).toFixed(2)}, ${(buf.length / 1024).toFixed(0)} kB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return Buffer.from(buf).toString('base64');
}

if (isMainThread) {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : MAPS.map((m) => m.id);
  const pool = Array.from({ length: Math.max(1, availableParallelism()) }, () => new Worker(new URL(import.meta.url), { workerData: 1, execArgv: ['--import', 'tsx'] }));
  mkdirSync(`${ROOT}gi`, { recursive: true });
  for (const id of ids) {
    const f: GiFile = { data: '' };
    if (getMap(id).hub) {
      const all: Record<string, string> = {};
      for (const p of DAY_PARTS) all[p] = await bake(id, pool, p);
      const { sky, ...parts } = all;
      Object.assign(f, { data: sky, parts });
    } else f.data = await bake(id, pool);
    writeFileSync(`${ROOT}gi/${id}.json`, JSON.stringify(f));
  }
  await Promise.all(pool.map((w) => w.terminate()));
  const fine = tilePool();
  for (const id of ids) await bakeTiles(id, fine);
  await Promise.all(fine.map((w) => w.terminate()));
} else if (workerData) {
  let id = '', s: Scene, tr: Tracer;
  parentPort!.on('message', (m: { id: string; part?: DayPart; valid: Uint8Array; prev: Field; out: Field; y: number; first: boolean; rays: number }) => {
    try {
      const key = `${m.id}:${m.part}`;
      if (key !== id) {
        s = buildScene(getMap(m.id), m.part);
        tr = new Tracer(s);
        id = key;
      }
      pass(s, tr, m.valid, m.prev, m.out, m.y, m.y + 1, m.first, m.rays);
      parentPort!.postMessage({});
    } catch (e) {
      parentPort!.postMessage({ error: String((e as Error).stack) });
    }
  });
}
