/** Lichtszene einer Map für die Vorberechnung: Quader mit Farben, Lampen, Himmel, Sonne und ein schneller Strahlentest. */
import { placeLamps } from '../../apps/web/src/game/render/placeLamps';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import type { MapDef, MaterialId } from '../../packages/shared/src/index';
import { PANEL_COLOR, planDressing } from '../../apps/web/src/game/render/dressing';
import { facadePlan } from '../../apps/web/src/game/render/facades';
import { hasPhotoSky, lightSetup, skyKey, themeFor } from '../../apps/web/src/game/render/themes';
import { isWall, planWall, WALL_SKINS } from '../../apps/web/src/game/render/walls';
import { SolidIndex } from '../../apps/web/src/game/render/bevel';
import { giSize } from '../../apps/web/src/game/render/gi/format';
import { partSun, type DayPart } from '../../apps/web/src/game/render/gi/day';

export const ROOT = fileURLToPath(new URL('../../apps/web/public/assets/', import.meta.url));
/** Rückwurf stärker als die (dunkel fotografierten) Texturen: Putz und Sandstein werfen in Wirklichkeit gut die Hälfte zurück */
const ALBEDO_GAIN = 1.9;
/** Lampenfarben zur Hälfte entsättigt: Mehrfach zurückgeworfen färben sie sonst ganze Räume ein */
const LAMP_WHITE = 0.5;
/** Hellste Himmelsstelle für die Strahlen (die Sonne selbst ist eine eigene Lichtquelle) */
const SKY_MAX = 4;
/** Stärke der Map-Lampen wie im Spiel (× 2,2), abzüglich der 30 %, die dort als echte Lichtquelle bleiben (`LAMP_REST`) */
const LAMP_SHARE = 2.2 * 0.7;
/** Mittlere Farbe der Foto-Texturen (linear), gemessen an public/assets/textures; Metall wirft weniger diffus zurück */
const ALBEDO: Partial<Record<MaterialId, [number, number, number]>> = {
  sandstone: [0.261, 0.191, 0.122], sandstone_dark: [0.25, 0.14, 0.049], plaster: [0.34, 0.262, 0.188], plaster_white: [0.272, 0.244, 0.199],
  concrete: [0.266, 0.237, 0.161], concrete_dark: [0.13, 0.132, 0.125], asphalt: [0.131, 0.128, 0.114], tile: [0.255, 0.258, 0.244],
  brick: [0.275, 0.137, 0.084], wood: [0.167, 0.102, 0.06], crate: [0.154, 0.132, 0.106], metal: [0.17, 0.18, 0.18], metal_dark: [0.1, 0.1, 0.11],
  container_red: [0.2, 0.03, 0.02], container_blue: [0.02, 0.07, 0.17], container_green: [0.03, 0.12, 0.04], container_yellow: [0.35, 0.22, 0.03],
  snow: [0.6, 0.6, 0.61], ice: [0.4, 0.5, 0.55], dirt: [0.248, 0.15, 0.07], sand: [0.379, 0.305, 0.161], rubber: [0.014, 0.015, 0.018],
  pavement: [0.215, 0.176, 0.134], basalt: [0.15, 0.144, 0.093], forest: [0.279, 0.242, 0.109], larch: [0.21, 0.133, 0.082], terrazzo: [0.43, 0.393, 0.352], oak: [0.36, 0.21, 0.1], hazard: [0.25, 0.2, 0.03],
};

export interface Lamp {
  x: number; y: number; z: number;
  rgb: [number, number, number];
  dist: number;
  decay: number;
  /** nur nach vorn (Schilder, Wandleuchten) */
  n?: [number, number, number];
}

export interface Scene {
  /** je Quader: Fläche ist als glatte Wand oder Boden zu sehen (keine Schrägen, keine unsichtbaren Körper) */
  flat: Uint8Array;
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

/** `part`: nur dieser Anteil des Tageslichts, Himmel und Sonne in Weiß und Stärke 1 (gi/day.ts) */
export function buildScene(map: MapDef, part?: DayPart): Scene {
  const T = themeFor(map),
    L = lightSetup(map),
    dark = !!T.night || part === 'lamps';
  const box: number[] = [],
    alb: number[] = [],
    emi: number[] = [],
    flat: number[] = [];
  // Wandverkleidungen (walls.ts): Rückstrahlung in der Farbe des Gebäudes
  const skins = WALL_SKINS[map.theme] ?? {};
  const solid = new SolidIndex(map.brushes.filter((o) => o.style !== 'proxy' && !o.noCollide));
  const add = (mn: { x: number; y: number; z: number }, mx: { x: number; y: number; z: number }, mat: MaterialId, tint?: number, wall?: readonly [number, number, number], plane = false) => {
    flat.push(+plane);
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
    add(b.min, b.max, b.mat, b.tint, base ? [base.r, base.g, base.b] : undefined, b.style !== 'proxy');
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
  const lamps: Lamp[] = map.lights.map((l) => ({ x: l.pos.x, y: l.pos.y, z: l.pos.z, rgb: mul(dark ? lin(l.color) : pale(l.color), l.intensity * LAMP_SHARE), dist: l.distance, decay: 1.6 }));
  const plan = facadePlan(map);
  const at = (c: readonly number[], n: [number, number, number], off: number, rgb: [number, number, number], dist: number): Lamp => ({ x: c[0] + n[0] * off, y: c[1] + n[1] * off, z: c[2] + n[2] * off, rgb, dist, decay: 1.6, n });
  // Wandleuchten in Hallen und Unterführungen
  for (const h of plan.halos) {
    const n: [number, number, number] = [h.u[2] * h.v[1] !== 0 ? 1 : 0, 0, h.u[0] * h.v[1] !== 0 ? 1 : 0];
    // Vorderseite nicht bekannt → in beide Richtungen, die Wand verdeckt die falsche
    for (const s of [1, -1]) lamps.push(at(h.c, mul(n, s), 0.3, mul(h.color, 9), 9));
  }
  // Deckenleuchten der Innenräume: strahlen nach unten
  for (const c of planDressing(map).ceilings) for (const p of c.panels) lamps.push({ x: p.c[0], y: p.c[1] - 0.12, z: p.c[2], rgb: mul(lin(PANEL_COLOR[map.theme]), dark ? 2.2 : 2), dist: 11, decay: 1.6, n: [0, -1, 0] });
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
  for (const d of map.decor) for (const l of placeLamps(d)) lamps.push({ x: l.p[0], y: l.p[1], z: l.p[2], rgb: mul(lin(l.color), l.k), dist: l.dist, decay: 1.6, ...(l.n && { n: l.n }) });
  if (dark) {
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
  if (part) px.fill(part === 'sky' ? 1 / Math.PI : 0);
  else if (hasPhotoSky(skyKey(map))) {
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
    flat: Uint8Array.from(flat), box: new Float32Array(box), alb: new Float32Array(alb), emi: new Float32Array(part && part !== 'lamps' ? emi.map(() => 0) : emi), lamps: part && part !== 'lamps' ? [] : lamps, sky: { w, h, px },
    sun: part ? { dir: partSun(part) ?? [0, 1, 0], e: partSun(part) ? [1, 1, 1] : [0, 0, 0] } : { dir: L.sunDir, e: mul(lin(T.sunColor), L.sunIntensity) },
    hemi: part ? { up: [0, 0, 0], down: [0, 0, 0] } : { up: mul(lin(T.hemiSky), L.hemiIntensity / Math.PI), down: mul(lin(T.hemiGround), L.hemiIntensity / Math.PI) },
    ground: mul(lin(T.ground), 0.6), bounds: [b.min.x, b.min.z, b.max.x, b.max.z], ...giSize(map),
  };
}

/** Quader in einem 2-m-Raster (x/z); Strahlen laufen Zelle für Zelle. */
export class Tracer {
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
