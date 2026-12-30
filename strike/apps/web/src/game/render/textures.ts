import * as THREE from 'three';
import type { MapDef, MaterialId, ThemeId } from '@strike/shared';
import { WALL_SKINS, type WallSkin } from './walls';
import { PHOTO_TEXTURES } from './assetManifest.gen';
import { DETAIL_SHEET } from './surfaceDetail';
import { loadTexture } from './assets';
import { oneArm } from './armMap';

/**
 * Oberflächen-Materialien.
 * - Die meisten Materialien nutzen gescannte PBR-Foto-Texturen (Poly Haven, CC0; siehe CREDITS.md):
 *   Albedo, Normal-Map und ARM (Ambient Occlusion / Rauheit / Metallizität).
 * - Sonderfälle (Gitter, Glas, Eis, Neon, Warnstreifen) bleiben prozedural – zur Laufzeit erzeugt, kachelbar.
 */

/**
 * Foto-Textur je Material; `tint` färbt neutrale Texturen ein (z. B. Container), `dielectric` erzwingt Lack statt Metall.
 * `light` hellt dunkel fotografierte Böden auf: im Schatten und in Räumen wirkten Schiefer, Asphalt und Dunkelbeton fast schwarz.
 */
const PHOTO: Partial<Record<MaterialId, { key: string; light?: number; metal?: number; tint?: number; dielectric?: boolean; normal?: number }>> = {
  sandstone: { key: 'sandstone' },
  sandstone_dark: { key: 'sandstone_dark' },
  plaster: { key: 'plaster' },
  plaster_white: { key: 'plaster_white' },
  concrete: { key: 'concrete' },
  concrete_dark: { key: 'concrete_dark', light: 1.4 },
  asphalt: { key: 'asphalt', light: 1.25 },
  tile: { key: 'tile', light: 1.4 },
  brick: { key: 'brick' },
  wood: { key: 'wood', light: 1.4 },
  crate: { key: 'crate' },
  // Trittbleche nur zu einem Drittel metallisch: reines Metall zeigt allein Spiegelungen und wird in Räumen schwarz
  metal: { key: 'metal', metal: 0.35 },
  metal_dark: { key: 'metal_dark', light: 0.8, metal: 0.3 },
  deck: { key: 'metal', tint: 0x7c8a86, dielectric: true, normal: 1.3 },
  container_red: { key: 'container', tint: 0xb8382a, dielectric: true, normal: 1.4 },
  container_blue: { key: 'container', tint: 0x2f6aa6, dielectric: true, normal: 1.4 },
  container_green: { key: 'container', tint: 0x3b8a4c, dielectric: true, normal: 1.4 },
  container_yellow: { key: 'container', tint: 0xe0ae2a, dielectric: true, normal: 1.4 },
  snow: { key: 'snow' },
  dirt: { key: 'dirt', light: 1.4 },
  sand: { key: 'sand' },
  rubber: { key: 'rubber' },
  pavement: { key: 'pavement' },
  basalt: { key: 'basalt' },
  forest: { key: 'forest' },
  larch: { key: 'larch' },
  terrazzo: { key: 'terrazzo' },
  oak: { key: 'oak' },
};

/** Meter pro Texturkachel (für Weltkoordinaten-UVs) */
export function matScale(id: MaterialId): number {
  const p = PHOTO[id];
  const t = p ? PHOTO_TEXTURES[p.key] : undefined;
  return t ? t.tile[0] : MAT_SPECS[id].scale;
}

type Pattern = 'noise' | 'bricks' | 'tiles' | 'planks' | 'panels' | 'corrugated' | 'grate' | 'hazard' | 'snow' | 'asphalt' | 'concrete' | 'sand' | 'stucco' | 'glass' | 'emissive' | 'crate';

interface MatSpec {
  color: [number, number, number];
  color2?: [number, number, number];
  pattern: Pattern;
  /** Meter pro Texturkachel */
  scale: number;
  roughness: number;
  metalness: number;
  bump: number;
  emissive?: number;
  transparent?: boolean;
}

const C = (hex: number): [number, number, number] => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

export const MAT_SPECS: Record<MaterialId, MatSpec> = {
  sandstone: { color: C(0xd2b48a), color2: C(0xb89870), pattern: 'bricks', scale: 3, roughness: 0.92, metalness: 0, bump: 1.2 },
  sandstone_dark: { color: C(0xa88a64), color2: C(0x8f7454), pattern: 'stucco', scale: 4, roughness: 0.95, metalness: 0, bump: 0.8 },
  plaster: { color: C(0xd9c7a6), color2: C(0xc4ae8a), pattern: 'stucco', scale: 4, roughness: 0.9, metalness: 0, bump: 0.6 },
  plaster_white: { color: C(0xe6e2da), color2: C(0xcfc9be), pattern: 'stucco', scale: 4, roughness: 0.88, metalness: 0, bump: 0.5 },
  concrete: { color: C(0x9a9a96), color2: C(0x80807c), pattern: 'concrete', scale: 4, roughness: 0.9, metalness: 0, bump: 0.7 },
  concrete_dark: { color: C(0x5e6064), color2: C(0x4a4c50), pattern: 'concrete', scale: 4, roughness: 0.9, metalness: 0, bump: 0.7 },
  asphalt: { color: C(0x3a3b3e), color2: C(0x2c2d30), pattern: 'asphalt', scale: 5, roughness: 0.96, metalness: 0, bump: 0.5 },
  tile: { color: C(0xc9c3b6), color2: C(0x8a857c), pattern: 'tiles', scale: 2, roughness: 0.55, metalness: 0, bump: 0.8 },
  brick: { color: C(0x9a4d38), color2: C(0x7a3a2a), pattern: 'bricks', scale: 2, roughness: 0.9, metalness: 0, bump: 1.4 },
  wood: { color: C(0x8a6440), color2: C(0x6c4c2e), pattern: 'planks', scale: 2.5, roughness: 0.8, metalness: 0, bump: 0.9 },
  crate: { color: C(0x9c7a4c), color2: C(0x7a5c36), pattern: 'crate', scale: 1.2, roughness: 0.82, metalness: 0, bump: 1.1 },
  metal: { color: C(0x8c939a), color2: C(0x6f767d), pattern: 'panels', scale: 2, roughness: 0.45, metalness: 0.85, bump: 0.6 },
  metal_dark: { color: C(0x4a4f56), color2: C(0x3a3e44), pattern: 'panels', scale: 2, roughness: 0.5, metalness: 0.8, bump: 0.6 },
  metal_grate: { color: C(0x5b6168), color2: C(0x1a1c1f), pattern: 'grate', scale: 1, roughness: 0.5, metalness: 0.8, bump: 1.2 },
  deck: { color: C(0x5d6a66), color2: C(0x47524f), pattern: 'panels', scale: 2, roughness: 0.55, metalness: 0.1, bump: 0.6 },
  container_red: { color: C(0x9e2f25), color2: C(0x7c241c), pattern: 'corrugated', scale: 2.4, roughness: 0.6, metalness: 0.55, bump: 1.4 },
  container_blue: { color: C(0x24527e), color2: C(0x1b3f62), pattern: 'corrugated', scale: 2.4, roughness: 0.6, metalness: 0.55, bump: 1.4 },
  container_green: { color: C(0x2e6b3c), color2: C(0x22532e), pattern: 'corrugated', scale: 2.4, roughness: 0.6, metalness: 0.55, bump: 1.4 },
  container_yellow: { color: C(0xc79a22), color2: C(0xa07a18), pattern: 'corrugated', scale: 2.4, roughness: 0.6, metalness: 0.55, bump: 1.4 },
  snow: { color: C(0xeef3f8), color2: C(0xd2dce8), pattern: 'snow', scale: 6, roughness: 0.75, metalness: 0, bump: 0.5 },
  ice: { color: C(0xaed4ea), color2: C(0x8cbcd8), pattern: 'noise', scale: 5, roughness: 0.15, metalness: 0.1, bump: 0.3 },
  glass: { color: C(0x8fb4c8), color2: C(0x6f94a8), pattern: 'glass', scale: 3, roughness: 0.08, metalness: 0.2, bump: 0.1, transparent: true },
  dirt: { color: C(0x6e5a44), color2: C(0x56442f), pattern: 'noise', scale: 5, roughness: 0.98, metalness: 0, bump: 1 },
  sand: { color: C(0xd8c296), color2: C(0xc2a878), pattern: 'sand', scale: 6, roughness: 0.98, metalness: 0, bump: 0.7 },
  rubber: { color: C(0x2a2c2e), color2: C(0x1e2022), pattern: 'noise', scale: 2, roughness: 0.9, metalness: 0, bump: 0.4 },
  pavement: { color: C(0xa8a49c), color2: C(0x8c8880), pattern: 'tiles', scale: 1.8, roughness: 0.85, metalness: 0, bump: 0.8 },
  basalt: { color: C(0x55584c), color2: C(0x3f4238), pattern: 'noise', scale: 3, roughness: 0.92, metalness: 0, bump: 1.2 },
  larch: { color: C(0xb08a62), color2: C(0x8a6844), pattern: 'planks', scale: 2.5, roughness: 0.75, metalness: 0, bump: 0.7 },
  terrazzo: { color: C(0xd1cec6), color2: C(0xb4b1a8), pattern: 'tiles', scale: 2, roughness: 0.4, metalness: 0, bump: 0.3 },
  oak: { color: C(0xa17e57), color2: C(0x8a6a46), pattern: 'planks', scale: 1.83, roughness: 0.6, metalness: 0, bump: 0.4 },
  forest: { color: C(0x5c5a36), color2: C(0x453f28), pattern: 'noise', scale: 3, roughness: 0.97, metalness: 0, bump: 1 },
  neon_pink: { color: C(0xff3ea8), pattern: 'emissive', scale: 2, roughness: 0.3, metalness: 0, bump: 0, emissive: 2.6 },
  neon_cyan: { color: C(0x31e6ff), pattern: 'emissive', scale: 2, roughness: 0.3, metalness: 0, bump: 0, emissive: 2.6 },
  neon_amber: { color: C(0xffb02e), pattern: 'emissive', scale: 2, roughness: 0.3, metalness: 0, bump: 0, emissive: 2.4 },
  hazard: { color: C(0xe8b21c), color2: C(0x1c1c1c), pattern: 'hazard', scale: 1.5, roughness: 0.6, metalness: 0.3, bump: 0.3 },
  clip: { color: C(0xffffff), pattern: 'noise', scale: 4, roughness: 1, metalness: 0, bump: 0 },
};

// ------------------------------------------------------------------ kachelbares Rauschen

function makeNoise(seed: number, period: number) {
  const g = new Float32Array(period * period);
  let s = seed >>> 0 || 1;
  for (let i = 0; i < g.length; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    g[i] = (s >>> 0) / 4294967296;
  }
  return (x: number, y: number) => {
    const xi = Math.floor(x),
      yi = Math.floor(y);
    const fx = x - xi,
      fy = y - yi;
    const ux = fx * fx * (3 - 2 * fx),
      uy = fy * fy * (3 - 2 * fy);
    const m = (v: number) => ((v % period) + period) % period;
    const a = g[m(yi) * period + m(xi)],
      b = g[m(yi) * period + m(xi + 1)],
      c = g[m(yi + 1) * period + m(xi)],
      d = g[m(yi + 1) * period + m(xi + 1)];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}

function fbm(n: (x: number, y: number) => number, x: number, y: number, oct: number, base: number) {
  let v = 0,
    amp = 0.5,
    f = base,
    norm = 0;
  for (let o = 0; o < oct; o++) {
    v += amp * n(x * f, y * f);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return v / norm;
}

interface TexSet {
  map: THREE.Texture;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture;
  spec: MatSpec;
}

const cache = new Map<string, TexSet>();

/** Erzeugt Höhen-, Farb- und Rauheitsfeld für ein Muster (Werte 0..1). */
function generate(id: MaterialId, spec: MatSpec, size: number) {
  const N = size;
  const h = new Float32Array(N * N);
  const tint = new Float32Array(N * N); // 0 = color, 1 = color2
  const rough = new Float32Array(N * N);
  const seed = [...id].reduce((s, c) => s * 31 + c.charCodeAt(0), 7);
  const P = 16;
  const n1 = makeNoise(seed, P);
  const n2 = makeNoise(seed * 7 + 3, P * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const u = x / N,
        v = y / N;
      const i = y * N + x;
      const fine = fbm(n2, u * P * 4, v * P * 4, 3, 1);
      const coarse = fbm(n1, u * P, v * P, 4, 0.25);
      let height = 0.5,
        t = coarse,
        r = spec.roughness;
      switch (spec.pattern) {
        case 'noise':
          height = 0.3 + coarse * 0.5 + fine * 0.2;
          t = coarse;
          break;
        case 'stucco':
          height = 0.5 + (fine - 0.5) * 0.6 + (coarse - 0.5) * 0.3;
          t = Math.pow(coarse, 1.5);
          break;
        case 'concrete': {
          height = 0.5 + (fine - 0.5) * 0.4;
          // Schalungsfugen
          const sx = (u * 2) % 1,
            sy = (v * 4) % 1;
          if (sx < 0.006 || sy < 0.01) height -= 0.25;
          // Poren
          if (fine > 0.82) height -= 0.3;
          t = coarse * 0.8 + fine * 0.2;
          break;
        }
        case 'asphalt':
          height = 0.4 + fine * 0.4 + (fine > 0.75 ? 0.2 : 0);
          t = coarse * 0.6 + (fine > 0.8 ? 0.4 : 0);
          r = spec.roughness - (fine > 0.8 ? 0.15 : 0);
          break;
        case 'sand':
          height = 0.5 + Math.sin((u * 6 + coarse * 2) * Math.PI * 2) * 0.12 + (fine - 0.5) * 0.3;
          t = coarse;
          break;
        case 'snow':
          height = 0.5 + (coarse - 0.5) * 0.5 + (fine - 0.5) * 0.15;
          t = coarse * 0.5;
          r = spec.roughness - (fine > 0.9 ? 0.4 : 0);
          break;
        case 'bricks': {
          const rows = 8,
            cols = 4;
          const row = Math.floor(v * rows);
          const off = row % 2 ? 0.5 / cols : 0;
          const bx = ((u + off) * cols) % 1,
            by = (v * rows) % 1;
          const mortar = bx < 0.04 || by < 0.08;
          const bid = Math.floor((u + off) * cols) + row * 13;
          height = mortar ? 0.15 : 0.6 + (fine - 0.5) * 0.3;
          t = mortar ? 1 : ((bid * 0.618) % 1) * 0.6 + coarse * 0.4;
          r = mortar ? 1 : spec.roughness;
          break;
        }
        case 'tiles': {
          const k = 4;
          const tx = (u * k) % 1,
            ty = (v * k) % 1;
          const grout = tx < 0.03 || ty < 0.03;
          height = grout ? 0.2 : 0.65 + (fine - 0.5) * 0.08;
          t = grout ? 1 : coarse * 0.3;
          r = grout ? 0.95 : spec.roughness;
          break;
        }
        case 'planks': {
          const rows = 6;
          const row = Math.floor(v * rows);
          const py = (v * rows) % 1;
          const grain = Math.sin((u * 40 + n1(u * 8, row * 3) * 6) * Math.PI) * 0.5 + 0.5;
          const gap = py < 0.04;
          const endJoint = ((u + row * 0.37) % 1) < 0.006;
          height = gap || endJoint ? 0.1 : 0.55 + grain * 0.15;
          t = gap ? 1 : grain * 0.5 + ((row * 0.37) % 1) * 0.5;
          break;
        }
        case 'crate': {
          // Rahmen + diagonale Strebe + Bretter
          const edge = Math.min(u, v, 1 - u, 1 - v);
          const diag = Math.abs(u - v) < 0.06;
          const frame = edge < 0.08 || diag;
          const board = (v * 5) % 1 < 0.03;
          height = frame ? 0.85 : board ? 0.2 : 0.5 + (fine - 0.5) * 0.2;
          t = frame ? 0.2 + fine * 0.2 : 0.6 + coarse * 0.4;
          break;
        }
        case 'panels': {
          const k = 2;
          const px = (u * k) % 1,
            py = (v * k) % 1;
          const seam = px < 0.01 || py < 0.01;
          const rivet = (Math.hypot(px - 0.05, py - 0.05) < 0.015 || Math.hypot(px - 0.95, py - 0.05) < 0.015 || Math.hypot(px - 0.05, py - 0.95) < 0.015 || Math.hypot(px - 0.95, py - 0.95) < 0.015);
          height = seam ? 0.2 : rivet ? 0.9 : 0.55 + (fine - 0.5) * 0.05;
          t = coarse * 0.7 + (fine > 0.85 ? 0.3 : 0);
          r = spec.roughness + (coarse - 0.5) * 0.3;
          break;
        }
        case 'corrugated': {
          const ridge = Math.sin(u * 24 * Math.PI) * 0.5 + 0.5;
          height = 0.3 + ridge * 0.5;
          const rust = fbm(n1, u * P * 2, v * P * 2, 3, 0.5);
          t = rust > 0.62 ? 1 : coarse * 0.4;
          r = rust > 0.62 ? 0.9 : spec.roughness;
          // Rahmen oben/unten
          if (v < 0.04 || v > 0.96) height = 0.9;
          break;
        }
        case 'grate': {
          const k = 8;
          const gx = (u * k) % 1,
            gy = (v * k) % 1;
          const bar = gx < 0.22 || gy < 0.22;
          height = bar ? 0.8 : 0;
          t = bar ? coarse * 0.3 : 1;
          break;
        }
        case 'hazard': {
          const s = ((u + v) * 4) % 1;
          t = s < 0.5 ? 0 : 1;
          height = 0.5 + (fine - 0.5) * 0.1;
          if (fine > 0.8) t = Math.min(1, t + 0.4);
          break;
        }
        case 'glass':
          height = 0.5;
          t = coarse * 0.3;
          break;
        case 'emissive':
          height = 0.5;
          t = 0;
          break;
      }
      h[i] = height;
      tint[i] = Math.max(0, Math.min(1, t));
      rough[i] = Math.max(0.02, Math.min(1, r + (fine - 0.5) * 0.08));
    }
  return { h, tint, rough, N };
}

function toCanvas(N: number, fill: (data: Uint8ClampedArray) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(N, N);
  fill(img.data);
  ctx.putImageData(img, 0, 0);
  return c;
}

export function getTextures(id: MaterialId, size = 256, anisotropy = 4): TexSet {
  const key = `${id}:${size}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const spec = MAT_SPECS[id];
  const { h, tint, rough, N } = generate(id, spec, size);
  const c1 = spec.color,
    c2 = spec.color2 ?? spec.color;
  const albedo = toCanvas(N, (d) => {
    for (let i = 0; i < N * N; i++) {
      const t = tint[i];
      const shade = 0.82 + h[i] * 0.3;
      d[i * 4] = Math.min(255, (c1[0] + (c2[0] - c1[0]) * t) * shade * 255);
      d[i * 4 + 1] = Math.min(255, (c1[1] + (c2[1] - c1[1]) * t) * shade * 255);
      d[i * 4 + 2] = Math.min(255, (c1[2] + (c2[2] - c1[2]) * t) * shade * 255);
      d[i * 4 + 3] = 255;
    }
  });
  const normal =
    spec.bump > 0
      ? toCanvas(N, (d) => {
          const s = spec.bump * 4;
          for (let y = 0; y < N; y++)
            for (let x = 0; x < N; x++) {
              const at = (xx: number, yy: number) => h[((yy + N) % N) * N + ((xx + N) % N)];
              const dx = (at(x + 1, y) - at(x - 1, y)) * s;
              const dy = (at(x, y + 1) - at(x, y - 1)) * s;
              const l = Math.hypot(dx, dy, 1);
              const i = (y * N + x) * 4;
              d[i] = (-dx / l) * 127.5 + 127.5;
              d[i + 1] = (dy / l) * 127.5 + 127.5;
              d[i + 2] = (1 / l) * 127.5 + 127.5;
              d[i + 3] = 255;
            }
        })
      : null;
  const roughC = toCanvas(N, (d) => {
    for (let i = 0; i < N * N; i++) {
      const v = rough[i] * 255;
      d[i * 4] = 255;
      d[i * 4 + 1] = v; // three.js liest Rauheit aus dem G-Kanal
      d[i * 4 + 2] = spec.metalness * 255;
      d[i * 4 + 3] = 255;
    }
  });
  const mk = (cv: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const set: TexSet = { map: mk(albedo, true), normalMap: normal ? mk(normal, false) : null, roughnessMap: mk(roughC, false), spec };
  cache.set(key, set);
  return set;
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * Verwitterung für Foto-Materialien (Shader-Ergänzung, keine Zusatztexturen):
 * - großflächige Helligkeitsvariation in Weltkoordinaten (bricht das sichtbare Kachelmuster auf großen Flächen),
 * - Schmutz-/Feuchtekante unten an senkrechten Flächen (dunkler, rauer), mit unregelmäßiger Oberkante.
 * Bezugshöhe ist y = 0 (Straßenniveau der Maps); erhöhte Flächen bekommen die Kante dadurch nicht.
 */
/** Nässe der Böden (0 trocken … 1 Regen); geteilt von allen Foto-Materialien, gesetzt beim Laden der Map */
export const WET = { value: 0 };
/** Höhenkarte der obersten Flächen (rain.ts): nass ist nur, was unter freiem Himmel liegt */
export const WET_H: { value: THREE.Texture | null } = { value: null };
export const WET_MIN = { value: new THREE.Vector2() };
export const WET_SIZE = { value: new THREE.Vector2(1, 1) };
/** Echte Spiegelung nasser Böden (reflection.ts): Textur, Projektionsmatrix, Ebenenhöhe, an/aus; Zeit für Regenkräusel */
export const WET_REFL: { value: THREE.Texture | null } = { value: null };
export const WET_RMAT = { value: new THREE.Matrix4() };
export const WET_RY = { value: 0 };
export const WET_RON = { value: 0 };
export const WET_TIME = { value: 0 };
/** Zweite Bodenschicht (drift.ts): 0 aus, 1 Sand/Erde, 2 Schnee; Wandabstand + Höhe, Texturen, Werte der Umgebung */
export const DRIFT = {
  on: { value: 0 },
  field: { value: null as THREE.Texture | null },
  min: { value: new THREE.Vector2() },
  size: { value: new THREE.Vector2(1, 1) },
  map: { value: null as THREE.Texture | null },
  nrm: { value: null as THREE.Texture | null },
  scale: { value: 1 },
  tint: { value: new THREE.Color() },
  trod: { value: new THREE.Color() },
  par: { value: new THREE.Vector4() },
  height: { value: 0 },
};

/**
 * Boden-Optionen je Material (nur nach oben zeigende Flächen):
 * anti – zweite, gedrehte Texturprobe per Rauschen eingeblendet (bricht sichtbare Kachelwiederholung; nur bei
 *        Materialien ohne Fugenraster, sonst kreuzen sich die Fugen);
 * dirt – Stärke großflächiger Schmutzflecken und heller Laufspuren;
 * joints – Raster der Schnittfugen in Metern (Betonböden), 0 = keine.
 */
interface FloorOpts {
  anti: boolean;
  dirt: number;
  joints: number;
}
const FLOOR: Partial<Record<MaterialId, FloorOpts>> = {
  concrete: { anti: true, dirt: 1, joints: 6 },
  concrete_dark: { anti: true, dirt: 1, joints: 6 },
  asphalt: { anti: true, dirt: 0.8, joints: 0 },
  sand: { anti: true, dirt: 0.5, joints: 0 },
  dirt: { anti: true, dirt: 0.5, joints: 0 },
  snow: { anti: true, dirt: 0.25, joints: 0 },
  tile: { anti: false, dirt: 0.8, joints: 0 },
  terrazzo: { anti: false, dirt: 0.25, joints: 0 },
  pavement: { anti: false, dirt: 0.8, joints: 0 },
};

/** Zweite Schicht einer Wand (walls.ts): Farbe, gepackte Normale/Rauheit, Verhältnis der Kachelgrößen */
export interface UnderLayer {
  map: THREE.Texture;
  nr: THREE.Texture;
  ratio: number;
  soft: boolean;
  /** Putz: zweite, größer verlegte Probe in Flecken, damit sich das Bild auf großen Fassaden nicht sichtbar wiederholt */
  anti?: boolean;
}

const LAYER_VERT = /* glsl */ `
attribute vec4 wlay;
attribute vec4 wedge;
attribute vec3 wband;
varying vec4 vWLay;
varying vec4 vWEdge;
varying vec3 vWBand;`;

/** Schadstellen einer Wand: wM = Anteil Untergrund, wRim = heller Bruchrand davor, wPit = Schatten dahinter */
const LAYER_GLSL = /* glsl */ `
varying vec4 vWLay;
varying vec4 vWEdge;
varying vec3 vWBand;
uniform sampler2D wUMap;
uniform sampler2D wUNr;
uniform float wRatio;
float wM = 0.0;
float wRim = 0.0;
float wPit = 0.0;
vec2 wUv2 = vec2(0.0);
vec2 wDx = vec2(0.0);
vec2 wDy = vec2(0.0);`;

/** Boden: wF = Anteil der losen Schicht (Sand, Erde, Schnee) */
const DRIFT_GLSL = /* glsl */ `
uniform float wDrOn;
uniform sampler2D wDrField;
uniform vec2 wDrMin;
uniform vec2 wDrSize;
uniform sampler2D wDrMap;
uniform sampler2D wDrNrm;
uniform float wDrScale;
uniform vec3 wDrTint;
uniform vec3 wDrTrod;
uniform vec4 wDrPar;
uniform float wDrH;
float wF = 0.0;`;

const RELIEF_GLSL = /* glsl */ `
float wHgt = 0.0;
vec3 wRelief(vec3 pos, vec3 n, float h, float face) {
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}`;

/** Stahl (nicht die Trittflächen): Lack bzw. Verzinkung aus dem Oberflächen-Blatt */
const STEEL_GLSL = /* glsl */ `
uniform sampler2DArray uSdMap;
#if W_STEEL == 1
#define W_SKIND 4.0
#define W_STILE (1.0 / 1.1)
#else
#define W_SKIND 0.0
#define W_STILE (1.0 / 1.3)
#endif
vec4 wSd = vec4(0.5);
vec2 wSdx = vec2(0.0);
vec2 wSdy = vec2(0.0);
vec2 wSide(vec3 p) {
  vec3 a = abs(vWNrm);
  return a.y > max(a.x, a.z) ? p.xz : a.x > a.z ? p.zy : p.xy;
}`;

function weathering(m: THREE.MeshStandardMaterial, id?: MaterialId, quality: 'low' | 'high' = 'high', under?: UnderLayer) {
  // Bodendetails nur ab hoher Effektstufe (niedrige Stufe = schwache Hardware: keine zusätzliche Texturprobe/Rauschen)
  // Wände brauchen keine Bodendetails: alle Verkleidungen teilen sich so höchstens zwei Shader (weich/hart)
  const fl: FloorOpts = quality === 'high' && !under ? (id && FLOOR[id]) || { anti: false, dirt: 0.4, joints: 0 } : { anti: false, dirt: 0, joints: 0 };
  const drift = quality === 'high' && !under;
  const steel = under ? 0 : id === 'metal' ? 1 : id === 'metal_dark' ? 2 : 0;
  m.onBeforeCompile = (sh) => {
    if (drift)
      Object.assign(sh.uniforms, {
        wDrOn: DRIFT.on,
        wDrField: DRIFT.field,
        wDrMin: DRIFT.min,
        wDrSize: DRIFT.size,
        wDrMap: DRIFT.map,
        wDrNrm: DRIFT.nrm,
        wDrScale: DRIFT.scale,
        wDrTint: DRIFT.tint,
        wDrTrod: DRIFT.trod,
        wDrPar: DRIFT.par,
        wDrH: DRIFT.height,
      });
    if (under) {
      sh.uniforms.wUMap = { value: under.map };
      sh.uniforms.wUNr = { value: under.nr };
      sh.uniforms.wRatio = { value: under.ratio };
    }
    if (steel) sh.uniforms.uSdMap = DETAIL_SHEET;
    sh.uniforms.wWet = WET;
    sh.uniforms.wHTex = WET_H;
    sh.uniforms.wHMin = WET_MIN;
    sh.uniforms.wHSize = WET_SIZE;
    sh.uniforms.wRefl = WET_REFL;
    sh.uniforms.wRmat = WET_RMAT;
    sh.uniforms.wRy = WET_RY;
    sh.uniforms.wRon = WET_RON;
    sh.uniforms.wTime = WET_TIME;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 wext;\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\nvarying vec2 vWExt;' + (under ? LAYER_VERT : ''))
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);\nvWExt = wext;' + (under ? '\nvWLay = wlay;\nvWEdge = wedge;\nvWBand = wband;' : ''),
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${fl.anti ? '#define W_ANTI' : ''}
${fl.dirt > 0 || fl.joints > 0 ? '#define W_FLOOR' : ''}
${under ? `#define W_LAYER` : ''}
${under?.soft ? '#define W_SOFT' : ''}
${under?.anti ? '#define W_WALLANTI' : ''}
${steel ? `#define W_STEEL ${steel}` : ''}
#define W_DIRT ${fl.dirt.toFixed(2)}
#define W_JOINTS ${fl.joints.toFixed(1)}
varying vec3 vWPos;
varying vec3 vWNrm;
varying vec2 vWExt;
uniform float wWet;
uniform sampler2D wHTex;
uniform vec2 wHMin;
uniform vec2 wHSize;
uniform sampler2D wRefl;
uniform mat4 wRmat;
uniform float wRy;
uniform float wRon;
uniform float wTime;
float wHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1,0,0)), f.x), mix(wHash(i + vec3(0,1,0)), wHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0,0,1)), wHash(i + vec3(1,0,1)), f.x), mix(wHash(i + vec3(0,1,1)), wHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
${under ? LAYER_GLSL : ''}${drift ? `#define W_DRIFT\n${id === 'sand' || id === 'snow' || id === 'dirt' ? '#define W_LOOSE\n' : ''}${DRIFT_GLSL}` : ''}${under || drift ? RELIEF_GLSL : ''}${steel ? STEEL_GLSL : ''}`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
vec4 sampledDiffuseColor = texture2D(map, vMapUv);
#ifdef W_ANTI
// Kachelwiederholung brechen: gedrehte, anders skalierte zweite Probe in großen Rauschflecken
if (vWNrm.y > 0.7) {
  float wAb = smoothstep(0.38, 0.62, wNoise(vWPos * vec3(0.085, 0.0, 0.085) + 3.7));
  if (wAb > 0.002) {
    vec2 wRuv = mat2(0.8, -0.6, 0.6, 0.8) * vMapUv * 0.73 + vec2(0.37, 0.11);
    sampledDiffuseColor = mix(sampledDiffuseColor, texture2D(map, wRuv), wAb);
  }
}
#endif
#ifdef W_STEEL
// Riffelblech und Blechplatten nur, wo man darauf steht; Rahmen, Rohre und Träger sind glatter Stahl:
// das helle Metall verzinkt, das dunkle lackiert, beide mit Gebrauchsspuren aus dem Oberflächenblatt
float wSteel = 1.0 - smoothstep(0.5, 0.8, vWNrm.y);
float wSp = max(length(dFdx(vWPos)), length(dFdy(vWPos)));
float wSn = wNoise(vWPos * 1.7) * 0.5 + mix(0.5, wNoise(vWPos * 13.0), 1.0 - smoothstep(0.015, 0.05, wSp)) * 0.3 + mix(0.5, wNoise(vWPos * 61.0), 1.0 - smoothstep(0.003, 0.01, wSp)) * 0.2;
#if W_STEEL == 1
vec3 wSc = vec3(0.19, 0.196, 0.201) * (0.72 + 0.56 * wSn);
#else
vec3 wSc = vec3(0.135, 0.138, 0.143) * (0.85 + 0.3 * wSn);
#endif
if (wSteel > 0.0) {
  // Kratzer, Wischspuren und Narben aus dem Oberflächen-Blatt (surfaceDetail.ts), dazu großflächige Schmutzspuren
  vec2 wSuv = wSide(vWPos) * W_STILE;
  wSdx = wSide(dFdx(vWPos)) * W_STILE;
  wSdy = wSide(dFdy(vWPos)) * W_STILE;
  wSd = textureGrad(uSdMap, vec3(wSuv, W_SKIND), wSdx, wSdy);
  vec2 wSb = textureGrad(uSdMap, vec3(wSuv.yx * 0.19 + 0.41, W_SKIND), wSdx.yx * 0.19, wSdy.yx * 0.19).rg;
  float wSv = wSd.r * 2.0 - 1.0;
#if W_STEEL == 1
  wSc *= max(0.0, 1.0 + wSv * 1.3);
#else
  wSc = mix(wSc, vec3(0.2, 0.194, 0.185), clamp((wSv - 0.09) * 1.5, 0.0, 0.6)) * (1.0 + min(wSv, 0.09) * 1.6);
#endif
  wSc *= max(0.3, 1.0 + (wSb.r + wSb.g - 1.0) * 0.9);
#if W_STEEL == 2
  // Blechstöße alle zwei Meter: Spalt mit heller Kante daneben
  float wSj = abs(fract((vWPos.x * abs(vWNrm.z) + vWPos.z * abs(vWNrm.x)) * 0.5 + 0.23) - 0.5) * 2.0;
  float wSw = 0.0025 + wSp, wSk = min(1.0, 0.0045 / wSw) * step(abs(vWNrm.y), 0.3);
  wSc *= 1.0 - 0.75 * wSk * (1.0 - smoothstep(wSw * 0.5, wSw * 1.5, wSj));
  wSc *= 1.0 + 0.5 * wSk * smoothstep(wSw * 1.5, wSw * 2.2, wSj) * (1.0 - smoothstep(wSw * 2.2, wSw * 3.6, wSj));
#endif
}
sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, wSc, wSteel);
#endif
#ifdef W_WALLANTI
{
  float wAb = smoothstep(0.36, 0.64, wNoise(vWPos * 0.23 + 11.3));
  vec2 wAk = vec2(-0.67, 0.67);
  sampledDiffuseColor = mix(sampledDiffuseColor, textureGrad(map, vMapUv * wAk + vec2(0.31, 0.47), dFdx(vMapUv) * wAk, dFdy(vMapUv) * wAk), wAb);
}
#endif
#ifdef W_LAYER
// frisch gestrichener Innenraum: Fotofarbe fast ganz auf ihren Mittelwert ziehen
float wTidy = clamp(vWEdge.w - 1.0, 0.0, 1.0);
sampledDiffuseColor = mix(sampledDiffuseColor, texture2D(map, vMapUv, 12.0), 0.82 * wTidy);
#endif
diffuseColor *= sampledDiffuseColor;
#endif
// Breite eines Bildpunkts auf der Fläche (m). Muster, die feiner sind, würden bei jeder Kamerabewegung flimmern:
// Sie werden ausgeblendet, Kanten mindestens so breit gezeichnet wie ein Bildpunkt.
float wPix = max(length(dFdx(vWPos)), length(dFdy(vWPos)));
float wMacro = wNoise(vWPos * 0.13) * 0.6 + wNoise(vWPos * 0.47 + 7.3) * 0.4;
float wVert = 1.0 - smoothstep(0.35, 0.65, abs(vWNrm.y));
// Bauteile mit bekannter Unter-/Oberkante (Attribut wext): Schmutzkante ab ihrer Unterkante, Regenspuren von der Oberkante
float wTall = step(vWExt.x + 2.5, vWExt.y);
float wBase = wTall > 0.5 ? vWExt.x : 0.0;
#ifdef W_LAYER
if (vWLay.x > 0.0) wBase = vWLay.w;
#endif
float wGrime = wVert * (1.0 - smoothstep(0.0, 0.7 + 0.45 * wNoise(vWPos * vec3(1.3, 0.0, 1.3)), vWPos.y - wBase));
float wU = vWPos.x * abs(vWNrm.z) + vWPos.z * abs(vWNrm.x);
float wD = vWExt.y - vWPos.y;
float wStreak = wNoise(vec3(wU * 4.2, wD * 0.18, 2.3)) * wNoise(vec3(wU * 0.85 + 3.1, wD * 0.08, 7.7));
float wReach = 1.5 + 5.5 * wNoise(vec3(wU * 0.37, 0.0, 11.0));
float wRain = wVert * wTall * max(smoothstep(0.1, 0.36, wStreak) * (1.0 - smoothstep(0.1, wReach, wD)), 0.55 * (1.0 - smoothstep(0.05, 0.45, wD)));
#ifdef W_LAYER
wRain *= 1.0 - 0.9 * min(vWEdge.w, 1.0); // keine Regenspuren in Räumen
wMacro = mix(wMacro, 0.6, wTidy);
wGrime *= 1.0 - 0.9 * wTidy;
#endif
diffuseColor.rgb *= mix(0.84, 1.1, wMacro) * (1.0 - 0.38 * wGrime);
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.5, 0.48, 0.45), wRain);
#ifdef W_LAYER
wUv2 = vMapUv * wRatio + vWLay.x * vec2(3.7, 1.3);
wDx = dFdx(wUv2);
wDy = dFdy(wUv2);
float wAbove = max(vWPos.y - vWLay.w, 0.0), wN = 0.0, wN3 = 0.5, wK3 = 0.0, wK4 = 0.0;
if (vWLay.x > 0.0 && wVert > 0.0) {
  vec3 wQ = vWPos + vWLay.x * vec3(37.0, 11.0, 53.0);
  wK3 = 1.0 - smoothstep(0.03, 0.09, wPix);
  wK4 = 1.0 - smoothstep(0.01, 0.032, wPix);
  wN3 = mix(0.5, wNoise(wQ * 6.1), wK3);
  wN = wNoise(wQ * 0.42) * 0.44 + wNoise(wQ * 1.55) * 0.28 + wN3 * 0.18 + mix(0.5, wNoise(wQ * 17.0), wK4) * 0.1;
}
// Anstieg des Rauschens je Meter: damit werden aus Rauschwerten Abstände zur Bruchkante, überall gleich scharf
float wGr = length(vec2(dFdx(wN) / max(length(dFdx(vWPos)), 1e-5), dFdy(wN) / max(length(dFdy(vWPos)), 1e-5)));
if (vWLay.x > 0.0 && wVert > 0.0) {
  float wFar = length(vViewPosition);
  // so stark ändert sich das Rauschen von einem Bildpunkt zum nächsten
  float wStep = wPix * (0.45 + 0.7 * wK3 + 1.0 * wK4);
  float wCorner = min(vWEdge.x, vWEdge.y);
  // öfter kaputt: am Sockel (Spritzwasser), an freien Ecken (Stöße) und unter der Dachkante
  float wBias = 0.13 * exp(-wAbove * 1.3) + 0.24 * exp(-wCorner * 4.5) + 0.09 * exp(-vWEdge.z * 2.2);
  float wT = mix(0.9, 0.655, vWLay.y) - wBias * mix(0.45, 1.0, vWLay.y);
  // Farbband: an der Oberkante leicht unruhig, vor den Schadstellen abgerieben
  if (vWLay.z > 0.0) {
    float wEdge = vWLay.z + (wN3 - 0.5) * 0.012;
    float wAa = 0.002 + wPix;
    float wIn = 1.0 - smoothstep(wEdge - wAa, wEdge + wAa, wAbove);
    float wWear = smoothstep(wT - 0.085 - wStep, wT - 0.06 + wStep, wN + (wN3 - 0.5) * 0.05);
    diffuseColor.rgb *= mix(vec3(1.0), vWBand, wIn * (1.0 - 0.85 * wWear));
    diffuseColor.rgb *= 1.0 - 0.35 * wIn * (1.0 - smoothstep(0.0, 0.03 + wAa, wEdge - wAbove));
  }
#ifdef W_SOFT
  // Rost: weicher Rand, darunter Laufspuren
  float wRun = wNoise(vec3(wU * 7.0, wAbove * 0.35, 4.0)) * 0.05;
  wM = smoothstep(wT - 0.035, wT + 0.05, wN + wRun) * 0.92;
#else
  // Abstand zur Bruchkante in Metern (innen positiv)
  float wDist = (wN - wT) / max(wGr, 0.15);
  float wAw = 0.001 + 0.75 * wPix;
  wM = smoothstep(-wAw, wAw, wDist);
  float wClose = 1.0 - smoothstep(18.0, 45.0, wFar);
  // Bruchkante: rund 1 cm rohes Material, dahinter der Schatten der überstehenden Putzschicht
  wRim = smoothstep(-0.011 - wAw, -0.004, wDist) * (1.0 - wM) * wClose * min(1.0, 0.01 / wAw);
  wPit = wM * (1.0 - smoothstep(0.004, 0.03 + wAw, wDist)) * wClose * min(1.0, 0.03 / wAw);
  // Tiefe als Rampe über mindestens drei Bildpunkte: Das Relief entsteht aus dem Unterschied zum Nachbarpunkt
  float wRamp = max(0.005, 1.6 * wPix);
  wHgt = -0.011 * smoothstep(-wRamp, wRamp, wDist) * wClose * (1.0 - smoothstep(0.006, 0.02, wPix));
#endif
  wM *= wVert;
  if (wM > 0.002) {
    vec3 wUc = textureGrad(wUMap, wUv2, wDx, wDy).rgb;
    // Gebäudefarbe (Vertexfarbe) gilt nur für die Oberfläche
    wUc *= mix(0.86, 1.08, wMacro) * (1.0 - 0.3 * wGrime) * (1.0 - 0.55 * wPit) / max(vColor.rgb, vec3(0.04));
    diffuseColor.rgb = mix(diffuseColor.rgb, wUc, wM);
  }
  diffuseColor.rgb *= 1.0 + 0.14 * wRim;
}
#endif
// Regen: nach oben zeigende Flächen dunkler und glänzend, in Pfützen fast spiegelnd
float wUp = smoothstep(0.75, 0.95, vWNrm.y) * wWet;
if (wUp > 0.0) {
  vec2 wHuv = (vWPos.xz - wHMin) / wHSize;
  float wTop = (wHuv.x < 0.0 || wHuv.y < 0.0 || wHuv.x > 1.0 || wHuv.y > 1.0) ? -0.25 : texture2D(wHTex, wHuv).r;
  wUp *= step(wTop - 0.08, vWPos.y);
}
// Boden: großflächige Schmutzflecken (bräunlich-dunkel) und hellere, abgelaufene Stellen; Schnittfugen im Beton
#ifdef W_FLOOR
float wFloor = smoothstep(0.75, 0.95, vWNrm.y);
if (wFloor > 0.0) {
  float wDn = wNoise(vWPos * vec3(0.045, 0.0, 0.045) + 1.3) * 0.65 + wNoise(vWPos * vec3(0.23, 0.0, 0.23) + 5.1) * 0.35;
  float wDirt = smoothstep(0.52, 0.78, wDn) * W_DIRT * wFloor;
  float wWorn = smoothstep(0.6, 0.85, wNoise(vWPos * vec3(0.07, 0.0, 0.07) + 9.4)) * W_DIRT * wFloor * (1.0 - wDirt);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.74, 0.7, 0.64), wDirt);
  diffuseColor.rgb *= 1.0 + 0.1 * wWorn;
  if (W_JOINTS > 0.0) {
    vec2 wJg = abs(fract(vWPos.xz / W_JOINTS + 0.5) - 0.5) * W_JOINTS;
    float wJl = min(wJg.x, wJg.y);
    float wJa = fwidth(wJl) * 1.5;
    // Fugenbreite leicht unregelmäßig (ausgebrochene Kanten)
    float wJw = 0.008 + 0.008 * wNoise(vWPos * vec3(3.1, 0.0, 3.1));
    float wJ = (1.0 - smoothstep(wJw, wJw + wJa + 0.004, wJl)) * wFloor;
    diffuseColor.rgb *= 1.0 - 0.5 * wJ;
  }
#ifdef W_DRIFT
  if (wDrOn > 0.5) {
    // lose Schicht: an Wänden und Deckungen dicht, auf freier Fläche nur Flecken, im Trockenen (unter Dächern) keine
    vec2 wDf = texture2D(wDrField, (vWPos.xz - wDrMin) / wDrSize).rg;
    float wOpen = smoothstep(wDf.g - 0.5, wDf.g - 0.3, vWPos.y) * wFloor;
    // Kistendeckel und Brüstungen: Schnee bleibt liegen, Sand kaum
    if (wDrOn < 1.5 && vWExt.y - vWExt.x > 0.5 && vWPos.y > 0.4) wOpen *= 0.3;
    // Bewegliche Teile (controlsFx.ts): auf einem eben umgefallenen Tor liegt noch nichts
    if (vWExt.y < -5.0) wOpen = 0.0;
    if (wOpen > 0.0) {
      float wLum = dot(sampledDiffuseColor.rgb, vec3(0.333));
      float wDv = wNoise(vWPos * vec3(0.31, 0.0, 0.31) + 21.0) * 0.45 + wNoise(vWPos * vec3(1.05, 0.0, 1.05) + 4.0) * 0.3 + mix(0.5, wNoise(vWPos * vec3(3.7, 0.0, 3.7)), 1.0 - smoothstep(0.05, 0.14, wPix)) * 0.17 + mix(0.5, wNoise(vWPos * vec3(13.0, 0.0, 13.0)), 1.0 - smoothstep(0.013, 0.04, wPix)) * 0.08;
      float wDe = wDv + wDrPar.y * exp(-wDf.r / wDrPar.z) + (0.35 - wLum) * 0.12;
      wF = smoothstep(wDrPar.x - wDrPar.w, wDrPar.x + wDrPar.w, wDe) * wOpen;
      wHgt = wDrH * smoothstep(wDrPar.x - wDrPar.w, wDrPar.x + wDrPar.w * 2.0, wDe) * wOpen;
#ifdef W_LOOSE
      diffuseColor.rgb *= mix(vec3(1.0), wDrTrod, (1.0 - wF) * smoothstep(0.6, 2.0, wDf.r));
      wF *= wDrOn > 1.5 ? 0.85 : 0.0;
#endif
      if (wF > 0.002) {
        vec3 wDc = texture2D(wDrMap, vWPos.xz * wDrScale).rgb * wDrTint * mix(0.9, 1.08, wMacro);
        diffuseColor.rgb = mix(diffuseColor.rgb, wDc / max(vColor.rgb, vec3(0.04)), wF);
      }
    }
  }
#endif
}
#endif
float wPud = smoothstep(0.5, 0.72, wNoise(vWPos * vec3(0.32, 0.0, 0.32)) * 0.7 + wNoise(vWPos * vec3(1.6, 0.0, 1.6) + 3.0) * 0.3);
diffuseColor.rgb *= mix(1.0, mix(0.66, 0.42, wPud), wUp);`,
      )
      .replace(
        '#include <opaque_fragment>',
        `if (wRon > 0.5 && wUp > 0.01 && abs(vWPos.y - wRy) < 0.08) {
  // Spiegelbild der Szene: Fresnel, in Pfützen klar, auf nassem Belag verschwommen; Regentropfen kräuseln die Oberfläche
  vec3 wV = normalize(cameraPosition - vWPos);
  float wF = 0.04 + 0.96 * pow(1.0 - clamp(wV.y, 0.0, 1.0), 5.0);
  vec2 wRip = vec2(wNoise(vec3(vWPos.xz * 5.0, wTime * 2.2)), wNoise(vec3(vWPos.xz * 5.0 + 9.1, wTime * 2.2))) - 0.5;
  vec4 wRp = wRmat * vec4(vWPos.x, wRy, vWPos.z, 1.0);
  vec2 wRuv = wRp.xy / wRp.w + wRip * mix(0.014, 0.004, wPud);
  vec3 wRc = textureLod(wRefl, wRuv, mix(2.4, 0.0, wPud)).rgb;
  float wK = wUp * mix(wF * 0.8, max(wF, 0.6), wPud);
  outgoingLight = mix(outgoingLight, wRc, clamp(wK, 0.0, 0.92));
}
#include <opaque_fragment>`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 1.0, wGrime * 0.6) * (1.0 - 0.15 * wRain), mix(0.34, 0.06, wPud), wUp);');
    if (steel)
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, clamp(0.38 + 0.24 * wSn + (wSd.g * 2.0 - 1.0) * 0.45, 0.12, 1.0), wSteel);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, W_STEEL == 1 ? 0.35 : 0.0, wSteel);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(mix(normal, nonPerturbedNormal, wSteel));
if (wSteel > 0.0) {
  vec3 wSq0 = dFdx(-vViewPosition), wSq1 = dFdy(-vViewPosition);
  vec3 wSp1 = cross(wSq1, normal), wSp0 = cross(normal, wSq0);
  vec3 wSt = wSp1 * wSdx.x + wSp0 * wSdy.x, wSi = wSp1 * wSdx.y + wSp0 * wSdy.y;
  float wSe = max(dot(wSt, wSt), dot(wSi, wSi));
  vec2 wSm = (wSd.ba * 2.0 - 1.0) * 1.5 * wSteel;
  if (wSe > 0.0) normal = normalize(normal + (wSt * wSm.x + wSi * wSm.y) * inversesqrt(wSe));
}`)
        .replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace(/(float ambientOcclusion = )(.*);/, '$1mix($2, 1.0, wSteel);'));
    if (drift)
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
if (wDrOn > 0.5) {
  if (wF > 0.002) {
    vec3 wDn2 = vec3(texture2D(wDrNrm, vWPos.xz * wDrScale).xy * 2.0 - 1.0, 0.0);
    wDn2.z = sqrt(max(1.0 - dot(wDn2.xy, wDn2.xy), 0.0));
    normal = normalize(mix(normal, normalize((viewMatrix * vec4(wDn2.x, wDn2.z, -wDn2.y, 0.0)).xyz), wF));
    roughnessFactor = mix(roughnessFactor, 0.93, wF * (1.0 - wUp));
  }
  if (wHgt > 0.0) normal = wRelief(-vViewPosition, normal, wHgt * (1.0 - smoothstep(14.0, 40.0, length(vViewPosition))) * (1.0 - smoothstep(0.015, 0.05, wPix)), faceDirection);
}`,
        )
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - wF;');
    if (under)
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
vec4 wUn = vec4(0.5, 0.5, 0.9, 1.0);
if (wM > 0.002) {
  wUn = textureGrad(wUNr, wUv2, wDx, wDy);
  vec3 wNn = vec3(wUn.xy * 2.0 - 1.0, 0.0);
  wNn.z = sqrt(max(1.0 - dot(wNn.xy, wNn.xy), 0.0));
  normal = normalize(mix(normal, normalize(tbn * wNn), wM));
  roughnessFactor = mix(roughnessFactor, wUn.b, wM);
}
#ifndef W_SOFT
normal = wRelief(-vViewPosition, normal, wHgt, faceDirection);
#endif`,
        )
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - wM;');
  };
  m.customProgramCacheKey = () => `weathering16:m${steel}${drift ? 1 : 0}${id === 'sand' || id === 'snow' || id === 'dirt' ? 'l' : ''}:${fl.anti ? 1 : 0}:${fl.dirt}:${fl.joints}:${under ? (under.soft ? 's' : 'h') + (under.anti ? 'a' : '') : ''}`;
}

/** PBR-Material für eine Oberflächenart (geteilt; Farbvariation über Vertex-Farben). */
export function surfaceMaterial(id: MaterialId, quality: 'low' | 'high'): THREE.MeshStandardMaterial {
  const key = `${id}:${quality}`;
  let m = matCache.get(key);
  if (m) return m;
  const photo = PHOTO[id];
  if (photo && PHOTO_TEXTURES[photo.key]) {
    const an = quality === 'high' ? 8 : 4;
    const arm = loadTexture(`textures/${photo.key}_arm.jpg`, false, an);
    m = new THREE.MeshStandardMaterial({
      map: loadTexture(`textures/${photo.key}_col.webp`, true, an),
      normalMap: loadTexture(`textures/${photo.key}_nrm.jpg`, false, an),
      normalScale: new THREE.Vector2(photo.normal ?? 1, photo.normal ?? 1),
      roughnessMap: arm,
      metalnessMap: photo.dielectric ? null : arm,
      aoMap: arm,
      aoMapIntensity: 0.8,
      roughness: 1,
      metalness: photo.dielectric ? 0.15 : (photo.metal ?? 1),
      color: photo.tint !== undefined ? new THREE.Color(photo.tint).multiplyScalar(1.9) : new THREE.Color(0xffffff).multiplyScalar(photo.light ?? 1),
      vertexColors: true,
      envMapIntensity: 1,
    });
    oneArm(m);
    m.userData.scale = matScale(id);
    weathering(m, id, quality);
    matCache.set(key, m);
    return m;
  }
  const size = quality === 'high' ? 512 : 256;
  const tx = getTextures(id, size, quality === 'high' ? 8 : 4);
  const spec = tx.spec;
  m = new THREE.MeshStandardMaterial({
    map: tx.map,
    normalMap: tx.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: tx.roughnessMap,
    metalnessMap: spec.metalness > 0 ? tx.roughnessMap : null,
    roughness: 1,
    metalness: spec.metalness > 0 ? 1 : 0,
    vertexColors: true,
    transparent: !!spec.transparent,
    opacity: spec.transparent ? 0.35 : 1,
    depthWrite: !spec.transparent,
    envMapIntensity: 0.8,
  });
  if (spec.emissive) {
    m.emissive = new THREE.Color(spec.color[0], spec.color[1], spec.color[2]);
    m.emissiveIntensity = spec.emissive;
    m.toneMapped = true;
  }
  oneArm(m);
  m.userData.scale = spec.scale;
  matCache.set(key, m);
  return m;
}

/** Lackiertes Blech in der Vertexfarbe (Schaltschränke, Kioske): nicht metallisch, sonst ist es nachts schwarz */
export function paintMaterial(quality: 'low' | 'high'): THREE.MeshStandardMaterial {
  const key = `paint:${quality}`;
  let m = matCache.get(key);
  if (m) return m;
  const an = quality === 'high' ? 8 : 4;
  m = new THREE.MeshStandardMaterial({
    color: new THREE.Color(2.6, 2.8, 2.85),
    map: loadTexture('textures/wall_plaster_col.webp', true, an),
    normalMap: loadTexture('textures/wall_plaster_nrm.jpg', false, an),
    normalScale: new THREE.Vector2(0.25, 0.25),
    roughness: 0.48,
    metalness: 0.1,
    vertexColors: true,
  });
  weathering(m, undefined, quality);
  matCache.set(key, m);
  return m;
}

/** Material einer Wandverkleidung (walls.ts); ohne zweite Schicht auf niedriger Texturstufe */
export function wallMaterial(theme: ThemeId, id: MaterialId, skin: WallSkin, quality: 'low' | 'high'): THREE.MeshStandardMaterial {
  const key = `wall:${theme}:${id}:${quality}`;
  let m = matCache.get(key);
  if (m) return m;
  const an = quality === 'high' ? 8 : 4;
  const arm = loadTexture(`textures/${skin.tex}_arm.jpg`, false, an);
  const n = skin.normal ?? 1;
  m = new THREE.MeshStandardMaterial({
    map: loadTexture(`textures/${skin.tex}_col.webp`, true, an),
    normalMap: loadTexture(`textures/${skin.tex}_nrm.jpg`, false, an),
    normalScale: new THREE.Vector2(n, n),
    roughnessMap: arm,
    aoMap: arm,
    aoMapIntensity: 0.8,
    roughness: 1,
    metalness: skin.dielectric ? 0.12 : 0,
    vertexColors: true,
  });
  const scale = PHOTO_TEXTURES[skin.tex].tile[0];
  m.userData.scale = scale;
  const under =
    quality === 'high' && skin.under
      ? {
          map: loadTexture(`textures/${skin.under}_col.webp`, true, an),
          nr: loadTexture(`textures/${skin.under}_nr.jpg`, false, an),
          ratio: scale / PHOTO_TEXTURES[skin.under].tile[0],
          soft: !!skin.soft,
          anti: skin.tex === 'wall_plaster',
        }
      : undefined;
  oneArm(m);
  // hängen nicht am Material, sondern nur am Shader (siehe TexPacker)
  if (under) m.userData.tex = [under.map, under.nr];
  weathering(m, id, quality, under);
  matCache.set(key, m);
  return m;
}

/** Beginnt die Foto-Texturen der Böden und Wände einer Map zu laden, ohne Materialien anzulegen (Vorladen im Menü) */
export function prefetchSurfaces(map: MapDef, quality: 'low' | 'high') {
  const an = quality === 'high' ? 8 : 4, skins = WALL_SKINS[map.theme] ?? {};
  const set = (key: string) => PHOTO_TEXTURES[key] && (loadTexture(`textures/${key}_col.webp`, true, an), loadTexture(`textures/${key}_nrm.jpg`, false, an), loadTexture(`textures/${key}_arm.jpg`, false, an));
  for (const id of new Set(map.brushes.map((b) => b.mat))) {
    const photo = PHOTO[id], skin = skins[id];
    if (photo) set(photo.key);
    if (skin) set(skin.tex);
    if (skin?.under && quality === 'high') loadTexture(`textures/${skin.under}_col.webp`, true, an), loadTexture(`textures/${skin.under}_nr.jpg`, false, an);
  }
}

/** Text-Textur (Schilder, Callouts, Bombsite-Marker). */
export function textTexture(text: string, o: { color?: string; bg?: string; font?: string; w?: number; h?: number; glow?: boolean } = {}) {
  const w = o.w ?? 512,
    h = o.h ?? 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  if (o.bg) {
    ctx.fillStyle = o.bg;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.font = o.font ?? `bold ${Math.floor(h * 0.62)}px "Segoe UI", "Noto Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (o.glow) {
    ctx.shadowColor = o.color ?? '#fff';
    ctx.shadowBlur = h * 0.18;
  }
  ctx.fillStyle = o.color ?? '#fff';
  ctx.fillText(text, w / 2, h / 2 + h * 0.04, w * 0.94);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
