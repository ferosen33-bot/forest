/**
 * Berechnet das indirekte Licht der Maps voraus: npx tsx tools/gi/bake.ts [map …]
 * Strahlen von jedem Messpunkt gegen die Map-Quader; Himmel, besonnte Flächen, Lampen und Leuchtschilder,
 * mehrere Rückwürfe. Ergebnis: apps/web/public/assets/gi/<map>.json (Format: apps/web/src/game/render/gi/format.ts).
 * Neu rechnen, sobald sich eine Map ändert – `gi.test.ts` meldet veraltete Dateien.
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { getMap, MAPS, type MapDef, type MaterialId } from '../../packages/shared/src/index';
import { PANEL_COLOR, planDressing } from '../../apps/web/src/game/render/dressing';
import { facadePlan } from '../../apps/web/src/game/render/facades';
import { hasPhotoSky, lightSetup, skyKey, themeFor } from '../../apps/web/src/game/render/themes';
import { isWall, planWall, WALL_SKINS } from '../../apps/web/src/game/render/walls';
import { SolidIndex } from '../../apps/web/src/game/render/bevel';
import { encodeGi, GI_CELL, GI_CELL_Y, giHash, giSize, type GiData, type GiFile } from '../../apps/web/src/game/render/gi/format';

const ROOT = fileURLToPath(new URL('../../apps/web/public/assets/', import.meta.url));
const RAYS = Number(process.env.GI_RAYS ?? 320);
/** Rückwürfe: Die ersten Durchgänge liefern nur Licht für den nächsten und kommen mit weniger Strahlen aus */
const PASS_RAYS = [RAYS * 0.3, RAYS * 0.3, RAYS].map(Math.round);
/** Rückwurf stärker als die (dunkel fotografierten) Texturen: Putz und Sandstein werfen in Wirklichkeit gut die Hälfte zurück */
const ALBEDO_GAIN = 1.9;
/** Lampenfarben zur Hälfte entsättigt: Mehrfach zurückgeworfen färben sie sonst ganze Räume ein */
const LAMP_WHITE = 0.5;
/** Hellste Himmelsstelle für die Strahlen (die Sonne selbst ist eine eigene Lichtquelle) */
const SKY_MAX = 4;
/** Stärke der Map-Lampen wie im Spiel (× 2,2), abzüglich der 30 %, die dort als echte Lichtquelle bleiben (`LAMP_REST`) */
const LAMP_SHARE = 2.2 * 0.7;
/** Untergrenze der Helligkeit im Verhältnis zum Freien */
const MIN_LIGHT = 0.2;

/** Mittlere Farbe der Foto-Texturen (linear), gemessen an public/assets/textures; Metall wirft weniger diffus zurück */
const ALBEDO: Partial<Record<MaterialId, [number, number, number]>> = {
  sandstone: [0.261, 0.191, 0.122], sandstone_dark: [0.25, 0.14, 0.049], plaster: [0.34, 0.262, 0.188], plaster_white: [0.272, 0.244, 0.199],
  concrete: [0.266, 0.237, 0.161], concrete_dark: [0.093, 0.094, 0.089], asphalt: [0.105, 0.102, 0.091], tile: [0.182, 0.184, 0.174],
  brick: [0.275, 0.137, 0.084], wood: [0.119, 0.073, 0.043], crate: [0.154, 0.132, 0.106], metal: [0.12, 0.11, 0.1], metal_dark: [0.09, 0.075, 0.065],
  container_red: [0.2, 0.03, 0.02], container_blue: [0.02, 0.07, 0.17], container_green: [0.03, 0.12, 0.04], container_yellow: [0.35, 0.22, 0.03],
  snow: [0.6, 0.6, 0.61], ice: [0.4, 0.5, 0.55], dirt: [0.177, 0.107, 0.05], sand: [0.379, 0.305, 0.161], rubber: [0.014, 0.015, 0.018],
  pavement: [0.215, 0.176, 0.134], hazard: [0.25, 0.2, 0.03],
};

interface Lamp {
  x: number; y: number; z: number;
  rgb: [number, number, number];
  dist: number;
  decay: number;
  /** nur nach vorn (Schilder, Wandleuchten) */
  n?: [number, number, number];
}

interface Scene {
  /** je Quader: min xyz, max xyz */
  box: Float32Array;
  alb: Float32Array;
  emi: Float32Array;
  lamps: Lamp[];
  sky: { w: number; h: number; px: Float32Array };
  sun: { dir: [number, number, number]; e: [number, number, number] };
  hemi: { up: [number, number, number]; down: [number, number, number] };
  ground: [number, number, number];
  bounds: [number, number, number, number];
  nx: number; ny: number; nz: number; min: [number, number, number];
}

const lin = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
/** Farbe gleicher Helligkeit, zum Teil entsättigt */
const pale = (hex: number): [number, number, number] => {
  const c = lin(hex),
    y = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
  return [0, 1, 2].map((i) => c[i] + (y - c[i]) * LAMP_WHITE) as [number, number, number];
};
const mul = (a: readonly number[], k: number): [number, number, number] => [a[0] * k, a[1] * k, a[2] * k];

function buildScene(map: MapDef): Scene {
  const T = themeFor(map),
    L = lightSetup(map);
  const box: number[] = [],
    alb: number[] = [],
    emi: number[] = [];
  // Wandverkleidungen (walls.ts): Rückstrahlung in der Farbe des Gebäudes
  const skins = WALL_SKINS[map.theme] ?? {};
  const solid = new SolidIndex(map.brushes.filter((o) => o.style !== 'proxy' && !o.noCollide));
  const add = (mn: { x: number; y: number; z: number }, mx: { x: number; y: number; z: number }, mat: MaterialId, tint?: number, wall?: readonly [number, number, number]) => {
    box.push(mn.x, mn.y, mn.z, mx.x, mx.y, mx.z);
    const a = wall ?? ALBEDO[mat] ?? [0.2, 0.2, 0.2];
    const t = lin(tint ?? 0xffffff);
    alb.push(...a.map((v, i) => Math.min(0.8, v * t[i] * ALBEDO_GAIN)));
    const glow = mat === 'neon_pink' ? 0xff2fa0 : mat === 'neon_cyan' ? 0x29e6ff : mat === 'neon_amber' ? 0xffb02e : 0;
    emi.push(...(glow ? mul(lin(glow), 3) : [0, 0, 0]));
  };
  for (const b of map.brushes) {
    // durchsichtig oder unsichtbar; Tore bewegen sich und bleiben außen vor
    if (b.mat === 'clip' || b.mat === 'glass' || b.mat === 'metal_grate' || b.shootThrough || b.id) continue;
    if (b.max.x - b.min.x < 0.02 || b.max.y - b.min.y < 0.02 || b.max.z - b.min.z < 0.02) continue;
    const skin = skins[b.mat];
    const base = skin && isWall(b) ? planWall(b, skin, solid, map.theme).base : null;
    add(b.min, b.max, b.mat, b.tint, base ? [base.r, base.g, base.b] : undefined);
  }
  for (const r of map.ramps) {
    const N = 8,
      len = r.max[r.axis] - r.min[r.axis];
    for (let i = 0; i < N; i++) {
      const mn = { ...r.min },
        mx = { ...r.max };
      mn[r.axis] = r.min[r.axis] + (len * i) / N;
      mx[r.axis] = r.min[r.axis] + (len * (i + 1)) / N;
      mx.y = r.min.y + (r.max.y - r.min.y) * ((r.dir > 0 ? i : N - 1 - i) + 0.5) / N;
      add(mn, mx, r.mat);
    }
  }
  const lamps: Lamp[] = map.lights.map((l) => ({ x: l.pos.x, y: l.pos.y, z: l.pos.z, rgb: mul(T.night ? lin(l.color) : pale(l.color), l.intensity * LAMP_SHARE), dist: l.distance, decay: 1.6 }));
  const plan = facadePlan(map);
  const at = (c: readonly number[], n: [number, number, number], off: number, rgb: [number, number, number], dist: number): Lamp => ({ x: c[0] + n[0] * off, y: c[1] + n[1] * off, z: c[2] + n[2] * off, rgb, dist, decay: 1.6, n });
  // Wandleuchten in Hallen und Unterführungen
  for (const h of plan.halos) {
    const n: [number, number, number] = [h.u[2] * h.v[1] !== 0 ? 1 : 0, 0, h.u[0] * h.v[1] !== 0 ? 1 : 0];
    // Vorderseite nicht bekannt → in beide Richtungen, die Wand verdeckt die falsche
    for (const s of [1, -1]) lamps.push(at(h.c, mul(n, s), 0.3, mul(h.color, 9), 9));
  }
  // Deckenleuchten der Innenräume: strahlen nach unten
  for (const c of planDressing(map).ceilings) for (const p of c.panels) lamps.push({ x: p.c[0], y: p.c[1] - 0.12, z: p.c[2], rgb: mul(lin(PANEL_COLOR[map.theme]), T.night ? 2.2 : 2), dist: 11, decay: 1.6, n: [0, -1, 0] });
  // Leuchtstreifen an Wänden: alle zwei Meter ein Punkt
  for (const d of map.decor) {
    if (d.kind !== 'light_strip') continue;
    const s = d.size ?? { x: 2, y: 0.08, z: 0.08 },
      long = s.x >= s.y && s.x >= s.z ? 'x' : s.y >= s.z ? 'y' : 'z',
      len = Math.max(s[long], 0.5),
      N = Math.max(1, Math.round(len / 2)),
      yaw = d.yaw ?? 0;
    for (let i = 0; i < N; i++) {
      const t = ((i + 0.5) / N - 0.5) * len;
      const [ox, oy, oz] = long === 'x' ? [Math.cos(yaw) * t, 0, -Math.sin(yaw) * t] : long === 'y' ? [0, t, 0] : [Math.sin(yaw) * t, 0, Math.cos(yaw) * t];
      lamps.push({ x: d.pos.x + ox, y: d.pos.y + oy, z: d.pos.z + oz, rgb: mul(lin(d.color ?? 0x31e6ff), 0.45 * (len / N)), dist: 7, decay: 1.6 });
    }
  }
  if (T.night) {
    const tint = [0xff2fa0, 0x29e6ff, 0xffb02e, 0x7cff6b];
    for (const s of plan.signs) if (s.lit) lamps.push(at(s.c, s.n, 0.35, mul(lin(tint[s.cell % 4]), 3.2), 12));
    for (const d of map.decor) {
      if (d.kind === 'neon_sign') lamps.push(at([d.pos.x, d.pos.y, d.pos.z], [Math.sin(d.yaw ?? 0), 0, Math.cos(d.yaw ?? 0)], 0.4, mul(lin(d.color ?? 0xff3ea8), 2.2 * Math.sqrt((d.size?.x || 3) * (d.size?.y || 1))), 16));
      else if (d.kind === 'lantern') lamps.push({ x: d.pos.x, y: d.pos.y - 0.3, z: d.pos.z, rgb: mul(lin(d.color ?? 0xff4a3a), 2.5), dist: 8, decay: 1.6 });
    }
    for (const b of plan.boxes) {
      if (b.mat !== 'lit') continue;
      const n = ([[-1, 0, 0], [1, 0, 0], null, null, [0, 0, -1], [0, 0, 1]] as const)[b.back];
      if (!n) continue;
      const c = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2);
      const len = Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]);
      const k = b.kind === 'door' ? 1.4 : b.kind === 'led' ? 0.9 * Math.sqrt(Math.max(0.5, len)) : 0;
      if (k) lamps.push(at(c, [...n], 0.3, mul(b.color, k), 9));
    }
  }
  // Himmelsbild auf 64×32 verkleinert (Sonne gekappt); ohne Bild der gerechnete Verlauf
  const w = 64,
    h = 32;
  const px = new Float32Array(w * h * 3);
  if (hasPhotoSky(skyKey(map))) {
    const j = JSON.parse(readFileSync(`${ROOT}sky/${skyKey(map)}_env.json`, 'utf8')) as { width: number; height: number; data: string };
    const raw = Buffer.from(j.data, 'base64');
    const fx = j.width / w,
      fy = j.height / h;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        for (let c = 0; c < 3; c++) {
          let s = 0;
          for (let v = 0; v < fy; v++)
            for (let u = 0; u < fx; u++) {
              const i = ((y * fy + v) * j.width + x * fx + u) * 4;
              s += Math.min(SKY_MAX, raw[i + 3] ? raw[i + c] * 2 ** (raw[i + 3] - 136) : 0);
            }
          px[(y * w + x) * 3 + c] = (s / (fx * fy)) * L.envIntensity * L.giSky;
        }
  } else {
    const top = lin(T.skyTop),
      hor = lin(T.skyHorizon);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) px[(y * w + x) * 3 + c] = (hor[c] + (top[c] - hor[c]) * Math.max(0, Math.sin((0.5 - (y + 0.5) / h) * Math.PI)) ** 0.55) * L.envIntensity * L.giSky;
  }
  const b = map.bounds;
  return {
    box: new Float32Array(box), alb: new Float32Array(alb), emi: new Float32Array(emi), lamps, sky: { w, h, px },
    sun: { dir: L.sunDir, e: mul(lin(T.sunColor), L.sunIntensity) },
    hemi: { up: mul(lin(T.hemiSky), L.hemiIntensity / Math.PI), down: mul(lin(T.hemiGround), L.hemiIntensity / Math.PI) },
    ground: mul(lin(T.ground), 0.6), bounds: [b.min.x, b.min.z, b.max.x, b.max.z], ...giSize(map),
  };
}

/** Quader in einem 2-m-Raster (x/z); Strahlen laufen Zelle für Zelle. */
class Tracer {
  private readonly cell = 2;
  private readonly gx: number;
  private readonly gz: number;
  private readonly lists: Uint16Array[];
  private readonly stamp: Uint32Array;
  private tick = 0;
  /** Treffer des letzten Strahls: Entfernung, Quader, Achse (0..2), Vorzeichen der Flächennormale */
  t = 0; hit = -1; axis = 0; sign = 1;
  constructor(readonly s: Scene) {
    const [x0, z0, x1, z1] = s.bounds;
    this.gx = Math.ceil((x1 - x0) / this.cell);
    this.gz = Math.ceil((z1 - z0) / this.cell);
    const lists: number[][] = Array.from({ length: this.gx * this.gz }, () => []);
    const n = s.box.length / 6;
    for (let i = 0; i < n; i++) {
      const b = i * 6;
      const ax = Math.max(0, Math.floor((s.box[b] - x0) / this.cell)), bx = Math.min(this.gx - 1, Math.floor((s.box[b + 3] - x0 - 1e-6) / this.cell));
      const az = Math.max(0, Math.floor((s.box[b + 2] - z0) / this.cell)), bz = Math.min(this.gz - 1, Math.floor((s.box[b + 5] - z0 - 1e-6) / this.cell));
      for (let z = az; z <= bz; z++) for (let x = ax; x <= bx; x++) lists[z * this.gx + x].push(i);
    }
    this.lists = lists.map((l) => Uint16Array.from(l));
    this.stamp = new Uint32Array(n);
  }
  /** Punkt in einem Quader? */
  solid(x: number, y: number, z: number): boolean {
    const [x0, z0] = this.s.bounds, B = this.s.box;
    const cx = Math.floor((x - x0) / this.cell), cz = Math.floor((z - z0) / this.cell);
    if (cx < 0 || cz < 0 || cx >= this.gx || cz >= this.gz) return false;
    for (const i of this.lists[cz * this.gx + cx]) {
      const b = i * 6;
      if (x > B[b] && y > B[b + 1] && z > B[b + 2] && x < B[b + 3] && y < B[b + 4] && z < B[b + 5]) return true;
    }
    return false;
  }
  cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, any: boolean): boolean {
    const [x0, z0] = this.s.bounds, B = this.s.box, C = this.cell;
    const ix = 1 / (dx || 1e-12), iy = 1 / (dy || 1e-12), iz = 1 / (dz || 1e-12);
    let cx = Math.floor((ox - x0) / C), cz = Math.floor((oz - z0) / C);
    if (cx < 0 || cz < 0 || cx >= this.gx || cz >= this.gz) return false;
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    let tx = (x0 + (cx + (dx > 0 ? 1 : 0)) * C - ox) * ix, tz = (z0 + (cz + (dz > 0 ? 1 : 0)) * C - oz) * iz;
    const ux = Math.abs(C * ix), uz = Math.abs(C * iz);
    let best = max;
    this.hit = -1;
    const tick = ++this.tick;
    for (;;) {
      const L = this.lists[cz * this.gx + cx];
      for (let k = 0; k < L.length; k++) {
        const i = L[k];
        if (this.stamp[i] === tick) continue;
        this.stamp[i] = tick;
        const b = i * 6;
        let a0 = (B[b] - ox) * ix, a1 = (B[b + 3] - ox) * ix;
        let near = a0, far = a1, ax = 0;
        if (a0 > a1) (near = a1), (far = a0);
        a0 = (B[b + 1] - oy) * iy; a1 = (B[b + 4] - oy) * iy;
        if (a0 > a1) { const t = a0; a0 = a1; a1 = t; }
        if (a0 > near) (near = a0), (ax = 1);
        if (a1 < far) far = a1;
        a0 = (B[b + 2] - oz) * iz; a1 = (B[b + 5] - oz) * iz;
        if (a0 > a1) { const t = a0; a0 = a1; a1 = t; }
        if (a0 > near) (near = a0), (ax = 2);
        if (a1 < far) far = a1;
        if (near > far || near < 1e-4 || near >= best) continue;
        best = near; this.hit = i; this.axis = ax;
        if (any) return true;
      }
      const next = Math.min(tx, tz);
      if (next >= best) break;
      if (tx < tz) { cx += sx; tx += ux; if (cx < 0 || cx >= this.gx) break; }
      else { cz += sz; tz += uz; if (cz < 0 || cz >= this.gz) break; }
    }
    if (this.hit < 0) return false;
    this.t = best;
    this.sign = (this.axis === 0 ? dx : this.axis === 1 ? dy : dz) > 0 ? -1 : 1;
    return true;
  }
}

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

async function bake(id: string, pool: Worker[]): Promise<void> {
  const t0 = Date.now();
  const map = getMap(id);
  const s = buildScene(map);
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
              w.postMessage({ id, valid, prev, out, y, first: p === 0, rays: PASS_RAYS[p] });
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
  const floor = lum[Math.floor(lum.length * 0.8)] * MIN_LIGHT;
  let sum = 0, cnt = 0;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++) {
      const e = cur[i * 12 + c];
      g.e[c][i] = e > 0 ? Math.hypot(e, floor) : 0;
      if (e > 0) for (let a = 0; a < 3; a++) g.d[a][c][i] = cur[i * 12 + 3 + a * 3 + c] / e;
      if (valid[i]) (sum += e / 3), c || cnt++;
    }
  mkdirSync(`${ROOT}gi`, { recursive: true });
  const buf = encodeGi(g);
  writeFileSync(`${ROOT}gi/${id}.json`, JSON.stringify({ data: Buffer.from(buf).toString('base64') } satisfies GiFile));
  console.log(`${id}: ${s.nx}×${s.ny}×${s.nz}, frei ${cnt}, Lampen ${s.lamps.length}, Quader ${s.box.length / 6}, Ø ${(sum / cnt).toFixed(2)}, ${(buf.length / 1024).toFixed(0)} kB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (isMainThread) {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : MAPS.map((m) => m.id);
  const pool = Array.from({ length: Math.max(1, availableParallelism()) }, () => new Worker(new URL(import.meta.url), { workerData: 1, execArgv: ['--import', 'tsx'] }));
  for (const id of ids) await bake(id, pool);
  await Promise.all(pool.map((w) => w.terminate()));
} else if (workerData) {
  let id = '', s: Scene, tr: Tracer;
  parentPort!.on('message', (m: { id: string; valid: Uint8Array; prev: Field; out: Field; y: number; first: boolean; rays: number }) => {
    try {
      if (m.id !== id) {
        s = buildScene(getMap(m.id));
        tr = new Tracer(s);
        id = m.id;
      }
      pass(s, tr, m.valid, m.prev, m.out, m.y, m.y + 1, m.first, m.rays);
      parentPort!.postMessage({});
    } catch (e) {
      parentPort!.postMessage({ error: String((e as Error).stack) });
    }
  });
}
