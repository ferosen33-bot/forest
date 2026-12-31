import * as THREE from 'three';
import { hash32, worldBounds, type MapDef } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';
import { MOVING_ALPHA } from './blending';
import { WET_RMAT } from './textures';

/**
 * Offenes Meer rund um die Basis: eine Scheibe bis zum Horizont. Wellen kommen aus einer selbst gerechneten, kachelbaren
 * Neigungskarte in vier Maßstäben; gespiegelt wird der Himmel (Foto) und auf hoher Stufe zusätzlich die echte Insel
 * (PlanarReflection). Dazu die Glitzerbahn der tiefen Sonne, Schaum an Kaimauern und eine Brandung am Strand.
 */

const N = 256;
/** Neigung (rg), Höhe (b) und Neigungsquadrat (a) einer kachelbaren Welligkeit: Summe gerichteter Wellen mit ganzen Wellenzahlen */
export function waveTexture(): THREE.DataTexture {
  const waves: [number, number, number, number][] = [];
  for (let i = 0; waves.length < 46 && i < 600; i++) {
    const r = (k: number) => (hash32(i, k, 71) % 10000) / 10000;
    const len = 1.6 + Math.pow(r(1), 1.7) * 26,
      a = (r(2) - 0.5) * 2.5 + 0.5;
    const kx = Math.round(Math.cos(a) * len),
      ky = Math.round(Math.sin(a) * len);
    if (!kx && !ky) continue;
    waves.push([kx, ky, r(3) * Math.PI * 2, 1 / Math.pow(Math.hypot(kx, ky), 1.35)]);
  }
  const f = new Float32Array(N * N * 3);
  const w = (2 * Math.PI) / N;
  for (const [kx, ky, ph, amp] of waves) {
    // sin/cos je Achse einmal, danach nur noch Additionstheorem
    const cx = new Float32Array(N),
      sx = new Float32Array(N);
    for (let x = 0; x < N; x++) (cx[x] = Math.cos(kx * x * w + ph)), (sx[x] = Math.sin(kx * x * w + ph));
    for (let y = 0; y < N; y++) {
      const c = Math.cos(ky * y * w),
        s = Math.sin(ky * y * w);
      for (let x = 0, o = y * N * 3; x < N; x++, o += 3) {
        const co = cx[x] * c - sx[x] * s,
          si = sx[x] * c + cx[x] * s;
        f[o] += amp * kx * co;
        f[o + 1] += amp * ky * co;
        f[o + 2] += amp * si;
      }
    }
  }
  let v = 0;
  for (let i = 0; i < f.length; i += 3) v += f[i] * f[i] + f[i + 1] * f[i + 1];
  const k = 1 / Math.sqrt(v / (2 * N * N)); // Neigung mit Streuung 1 je Achse
  let hm = 0;
  for (let i = 2; i < f.length; i += 3) hm = Math.max(hm, Math.abs(f[i]));
  const px = new Uint16Array(N * N * 4),
    H = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < N * N; i++) {
    const a = f[i * 3] * k,
      b = f[i * 3 + 1] * k;
    px[i * 4] = H(a);
    px[i * 4 + 1] = H(b);
    px[i * 4 + 2] = H(f[i * 3 + 2] / hm);
    px[i * 4 + 3] = H((a * a + b * b) / 2);
  }
  const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export interface ShoreMap {
  size: number;
  /** Weltkoordinate der linken oberen Ecke und Kantenlänge in m */
  x: number;
  z: number;
  span: number;
  /** r: Abstand zur Insel (0…16 m), g: Wassertiefe (0…3 m, daneben tief) */
  data: Uint8Array;
}

/** Abstand zu allem, was aus dem Wasser ragt, und Tiefe über dem Strand */
export function shoreMap(map: Pick<MapDef, 'brushes' | 'ramps' | 'bounds' | 'terrain'>, sea: number, size = map.terrain ? 640 : 256): ShoreMap {
  const { min, max } = worldBounds(map),
    span = Math.max(max.x - min.x, max.z - min.z) + 40;
  const x0 = (min.x + max.x - span) / 2,
    z0 = (min.z + max.z - span) / 2,
    c = span / size;
  const d = new Float32Array(size * size).fill(1e6),
    depth = new Float32Array(size * size).fill(3);
  const at = (v: number, o: number) => Math.min(size - 1, Math.max(0, Math.round((v - o) / c - 0.5)));
  for (const b of map.brushes) {
    if (b.min.y > sea || b.max.y < sea || b.mat === 'clip') continue;
    for (let j = at(b.min.z, z0); j <= at(b.max.z, z0); j++) for (let i = at(b.min.x, x0); i <= at(b.max.x, x0); i++) d[j * size + i] = 0;
  }
  for (const r of map.ramps) {
    if (r.min.y >= sea || r.max.y <= sea) continue;
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = x0 + (i + 0.5) * c,
          z = z0 + (j + 0.5) * c;
        if (x < r.min.x || x > r.max.x || z < r.min.z || z > r.max.z) continue;
        const t = (r.axis === 'x' ? x - r.min.x : z - r.min.z) / (r.max[r.axis] - r.min[r.axis]);
        const y = r.min.y + (r.max.y - r.min.y) * (r.dir > 0 ? t : 1 - t);
        if (y >= sea) d[j * size + i] = 0;
        else depth[j * size + i] = Math.min(3, sea - y);
      }
  }
  if (map.terrain) {
    const t = map.terrain;
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const u = (x0 + (i + 0.5) * c - t.x0) / t.cell,
          v = (z0 + (j + 0.5) * c - t.z0) / t.cell,
          a = Math.floor(u),
          b = Math.floor(v);
        if (a < 0 || b < 0 || a >= t.nx - 1 || b >= t.nz - 1) continue;
        const k = b * t.nx + a,
          p = u - a,
          q = v - b,
          y = (t.h[k] * (1 - p) + t.h[k + 1] * p) * (1 - q) + (t.h[k + t.nx] * (1 - p) + t.h[k + t.nx + 1] * p) * q;
        if (y >= sea) d[j * size + i] = 0;
        // am Rand des Geländes fällt der Grund weich ab, sonst stünde dort eine Kante im Wasser
        const rim = Math.min(u, v, t.nx - 1 - u, t.nz - 1 - v) * t.cell,
          deep = 3 * Math.max(0, 1 - rim / 14) ** 2;
        depth[j * size + i] = Math.min(depth[j * size + i], Math.max(0, Math.min(3, sea - y + deep)));
      }
  }
  // zwei Durchgänge mit Nachbarabständen: auf wenige Prozent genau
  const s2 = Math.SQRT2;
  const pass = (from: number, step: number, nb: [number, number, number][]) => {
    for (let n = 0, k = from; n < size * size; n++, k += step) {
      const i = k % size,
        j = (k / size) | 0;
      for (const [di, dj, w] of nb) {
        const a = i + di,
          b = j + dj;
        if (a >= 0 && b >= 0 && a < size && b < size) d[k] = Math.min(d[k], d[b * size + a] + w);
      }
    }
  };
  pass(0, 1, [[-1, 0, 1], [0, -1, 1], [-1, -1, s2], [1, -1, s2]]);
  pass(size * size - 1, -1, [[1, 0, 1], [0, 1, 1], [1, 1, s2], [-1, 1, s2]]);
  const data = new Uint8Array(size * size * 4);
  for (let k = 0; k < size * size; k++) {
    data[k * 4] = Math.min(255, (d[k] * c * 255) / 16);
    data[k * 4 + 1] = Math.min(255, (depth[k] * 255) / 3);
    data[k * 4 + 3] = 255;
  }
  return { size, x: x0, z: z0, span, data };
}

/** Himmel und Dunst: gemeinsam für Meer und ferne Küste, damit beide am Horizont dieselbe Farbe haben */
export const HAZE_GLSL = /* glsl */ `
uniform sampler2D tSky;
uniform float uSkyOn, uHaze;
uniform vec3 uSkyTop, uSkyLow;
vec3 skyAt(vec3 d, float lod) {
  if (uSkyOn < 0.5) return mix(uSkyLow, uSkyTop, smoothstep(0.0, 0.6, d.y));
  vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
  return textureLod(tSky, uv, lod).rgb;
}
vec3 haze(vec3 col, vec3 toEye, float dist) {
  float k = 1.0 - exp(-pow(dist * uHaze, 1.6));
  return mix(col, skyAt(normalize(vec3(-toEye.x, 0.012, -toEye.z)), 3.0), k);
}`;
export interface HazeUniforms {
  [k: string]: THREE.IUniform;
  tSky: THREE.IUniform<THREE.Texture | null>;
  uSkyOn: THREE.IUniform<number>;
  uHaze: THREE.IUniform<number>;
  uSkyTop: THREE.IUniform<THREE.Color>;
  uSkyLow: THREE.IUniform<THREE.Color>;
}
export const hazeUniforms = (top: THREE.Color, low: THREE.Color, haze: number): HazeUniforms => ({ tSky: { value: null }, uSkyOn: { value: 0 }, uHaze: { value: haze }, uSkyTop: { value: top }, uSkyLow: { value: low } });

const VERT = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */ `
${HAZE_GLSL}
uniform float uT, uReflOn;
uniform sampler2D tWave, tShore, tRefl;
uniform vec4 uShore; // x, z, 1/span
uniform vec3 uSun, uSunCol, uDeep, uShallow, uSand, uDay, uFoam;
uniform vec4 uGlow;
varying vec3 vW;
uniform mat4 uReflM;
#define PI 3.14159265

vec4 wave(vec2 p, float scale, vec2 drift) { return texture2D(tWave, p / scale + drift * uT); }

void main() {
  vec3 toEye = cameraPosition - vW;
  float dist = length(toEye);
  vec3 v = toEye / dist;
  vec2 p = vW.xz;
  vec2 suv = (p - uShore.xy) * uShore.z;
  vec4 sh = all(greaterThan(suv, vec2(0.0))) && all(lessThan(suv, vec2(1.0))) ? texture2D(tShore, suv) : vec4(1.0);
  float shore = sh.r * 16.0, depth = sh.g * 3.0;

  // vier Maßstäbe, gegeneinander verdreht: das Kachelmuster ist auch von oben nicht zu sehen
  vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * p, r = mat2(0.36, -0.93, 0.93, 0.36) * p;
  vec4 a = wave(p, 47.0, vec2(-0.012, -0.007)), b = wave(q, 17.0, vec2(-0.026, 0.011)), c = wave(r, 6.3, vec2(0.045, -0.03)), e = wave(q.yx, 2.1, vec2(-0.09, 0.07));
  float calm = mix(0.45, 1.0, smoothstep(0.0, 9.0, shore)) * mix(0.35, 1.0, smoothstep(0.0, 1.2, depth));
  vec4 amp = vec4(0.06, 0.085, 0.085, 0.06) * calm;
  vec2 sb = mat2(0.8, -0.6, 0.6, 0.8) * b.xy, sc = mat2(0.36, 0.93, -0.93, 0.36) * c.xy, se = mat2(0.8, -0.6, 0.6, 0.8) * e.yx;
  vec2 slope = a.xy * amp.x + sb * amp.y + sc * amp.z + se * amp.w;
  // was die Mipmaps an Neigung wegmitteln, kommt als Rauheit zurück
  vec4 lost = max(vec4(0.0), vec4(a.a - dot(a.xy, a.xy) * 0.5, b.a - dot(b.xy, b.xy) * 0.5, c.a - dot(c.xy, c.xy) * 0.5, e.a - dot(e.xy, e.xy) * 0.5));
  float var = dot(lost, amp * amp) + 0.00022;
  float total = var + dot(slope, slope) * 0.25;

  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float nv = max(0.001, dot(n, v));
  float sig = sqrt(var);
  float F = 0.02 + 0.98 * pow(1.0 - nv, 5.0 * exp(-2.69 * sig)) / (1.0 + 22.7 * pow(sig, 1.5));

  // Spiegelung: raue Ferne sieht im Mittel höhere Stellen des Himmels
  vec3 R = reflect(-v, n);
  R.y = abs(R.y) + sig * 0.9;
  R = normalize(R);
  float lod = clamp(log2(1.0 + sig * 60.0) + 1.0, 1.0, 6.0);
  vec3 refl = skyAt(R, lod);
  if (uReflOn > 0.5) {
    // wohin der gespiegelte Strahl nach einigen Metern kommt, und wo diese Stelle im Spiegelbild liegt
    vec4 m = uReflM * vec4(vW + R * (14.0 + dist * 0.5), 1.0);
    vec2 ruv = m.xy / m.w;
    float in01 = step(0.0, m.w) * smoothstep(0.0, 0.03, ruv.x) * smoothstep(1.0, 0.97, ruv.x) * smoothstep(0.0, 0.03, ruv.y) * smoothstep(1.0, 0.97, ruv.y);
    refl = mix(refl, textureLod(tRefl, ruv, clamp(log2(1.0 + sig * 22.0), 0.0, 4.0)).rgb, in01);
  }

  // Wasserkörper: Streulicht heller, wo die Welle zur Sonne steht; über Sand türkis
  float up = 0.5 + 0.5 * clamp(a.b * 0.6 + b.b * 0.4, -1.0, 1.0);
  float back = pow(max(0.0, dot(-v.xz, normalize(uSun.xz)) * 0.5 + 0.5), 2.0);
  vec3 body = uDeep * (0.75 + 0.5 * up) + uShallow * 0.12 * up * back;
  float clear = exp(-depth * 1.7);
  vec3 floorCol = uSand * (0.8 + 0.35 * smoothstep(0.35, 1.0, c.b * 0.5 + e.b * 0.5 + 0.5));
  body = mix(mix(uShallow * 0.55, body, smoothstep(0.7, 2.9, depth)), floorCol, clear);
  body = mix(body, uShallow * 0.42, 0.35 * exp(-shore * 0.5) * step(2.9, depth));
  body *= uDay;

  vec3 col = mix(body, refl, F);

  // Glitzerbahn der Sonne: Verteilung der Wellenneigungen (Cox-Munk), mit der Reststreuung der Mipmaps
  vec3 h = normalize(v + uSun);
  vec2 d2 = h.xz / max(h.y, 1e-3) + slope;
  float s2 = max(var, 0.0016);
  float pd = exp(-dot(d2, d2) / (2.0 * s2)) / (2.0 * PI * s2);
  float Fs = 0.02 + 0.98 * pow(1.0 - max(0.0, dot(h, v)), 5.0);
  col += uSunCol * min(7.0, 0.22 * Fs * pd / (4.0 * pow(h.y, 4.0) * max(0.2, v.y)));

  // Schaum: Saum an Mauern, laufende Brandung am Strand, ein paar Schaumkronen draußen
  float fz = texture2D(tWave, p / 3.1 + vec2(uT * 0.02, -uT * 0.013)).b * 0.6 + texture2D(tWave, p.yx / 1.13 - vec2(uT * 0.03, 0.0)).b * 0.4;
  float wall = smoothstep(1.5, 0.0, shore + fz * 0.9) * step(2.9, depth) * 0.55;
  // jede Welle läuft anders weit auf und bricht nur auf einem Teil ihrer Länge; hinter dem Kamm bleiben Schaumfetzen
  float n1 = texture2D(tWave, p / 41.0 + uT * 0.004).b, n2 = texture2D(tWave, p.yx / 17.0 - uT * 0.006).b;
  float run = depth * 1.55 + uT * 0.17 + n1 * 0.55, phase = fract(run), wid = floor(run);
  float brk = smoothstep(-0.25, 0.55, n2 + sin(wid * 2.4 + dot(p, vec2(0.071, 0.053))) * 0.55);
  float front = smoothstep(0.86, 0.985, phase) * smoothstep(1.0, 0.99, phase), lace = smoothstep(0.25, 0.9, phase) * smoothstep(0.1, 0.75, fz) * 0.55;
  float crest = max(front, lace) * brk * smoothstep(1.75, 0.35, depth) * step(depth, 2.89);
  float edge = smoothstep(0.11 + 0.07 * sin(uT * 1.07 + n1 * 5.0), 0.0, depth) * smoothstep(-0.55, 0.35, fz + 0.25) * step(depth, 2.89);
  float foam = clamp(wall * smoothstep(-0.25, 0.55, fz) + max(crest * smoothstep(-0.35, 0.5, fz + 0.2), edge) * 0.92, 0.0, 1.0);
  float cap = smoothstep(1.55, 2.1, a.b + b.b * 0.8 + c.b * 0.5) * smoothstep(12.0, 16.0, shore) * exp(-dist * 0.006);
  foam = max(foam, cap * 0.5 * smoothstep(0.0, 0.5, fz + 0.2));
  col = mix(col, uFoam, foam);

  // Meeresleuchten: Algen blitzen dort auf, wo das Wasser sich bewegt – in Brandung und Wellenkämmen, dazwischen einzelne Funken
  if (uGlow.w > 0.0) {
    float in1 = smoothstep(1.0, 0.3, length(p - uGlow.xy) / uGlow.z + n1 * 0.16) * uGlow.w;
    if (in1 > 0.001) {
      float veil = smoothstep(0.35, 1.5, a.b * 0.7 + b.b * 0.8 + fz * 0.5) * exp(-depth * 0.5);
      vec2 q = p * 3.1 + vec2(sin(uT * 0.21 + p.y * 0.4), cos(uT * 0.17 + p.x * 0.4)) * 0.5, id = floor(q);
      float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5453), tw = fract(uT * (0.12 + 0.2 * h) + h * 17.0);
      vec2 o = fract(q) - 0.5 - (vec2(fract(h * 71.0), fract(h * 113.0)) - 0.5) * 0.6;
      float spark = step(0.55, h) * exp(-dot(o, o) * 90.0) * smoothstep(0.0, 0.08, tw) * smoothstep(0.4, 0.1, tw) * exp(-dist * 0.03);
      col += vec3(0.012, 0.34, 0.62) * in1 * (max(crest, edge) * 1.7 + veil * 0.5 + 0.035 * exp(-depth * 0.7)) + vec3(0.12, 0.9, 1.1) * in1 * spark * 1.6;
    }
  }

  // Dunst: in jeder Richtung genau die Himmelsfarbe über dem Horizont
  col = haze(col, toEye, dist);
  gl_FragColor = vec4(col, ${MOVING_ALPHA.toFixed(1)});
}`;

export class Sea {
  readonly mesh: THREE.Mesh;
  readonly y: number;
  private mat: THREE.ShaderMaterial;
  private tex: THREE.Texture[] = [];

  constructor(map: Pick<MapDef, 'brushes' | 'ramps' | 'bounds' | 'terrain'>, y: number, o: { sun: THREE.Vector3; sunCol: THREE.Color; haze: HazeUniforms }) {
    this.y = y;
    const sm = shoreMap(map, y),
      shore = new THREE.DataTexture(sm.data, sm.size, sm.size);
    shore.minFilter = shore.magFilter = THREE.LinearFilter;
    shore.needsUpdate = true;
    const wave = waveTexture();
    this.tex.push(shore, wave);
    const C = (h: number) => new THREE.Color(h);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uT: AMBIENT_TIME,
        tWave: { value: wave },
        tShore: { value: shore },
        uShore: { value: new THREE.Vector4(sm.x, sm.z, 1 / sm.span, 0) },
        ...o.haze,
        uReflM: WET_RMAT,
        tRefl: { value: null },
        uReflOn: { value: 0 },
        uSun: { value: o.sun.clone().normalize() },
        uSunCol: { value: o.sunCol.clone() },
        // Tageslicht im Wasser (1 = wie auf den Farben unten gemalt) und beschienener Schaum
        uDay: { value: C(0xffffff) },
        uFoam: { value: o.haze.uSkyTop.value.clone().multiplyScalar(0.32).add(o.sunCol.clone().multiplyScalar(0.09)).addScalar(0.2) },
        uDeep: { value: C(0x0a3340) },
        uShallow: { value: C(0x2fa79f) },
        uSand: { value: C(0xb59a72) },
        // Leuchtbucht: Mitte (x, z), Halbmesser, Stärke
        uGlow: { value: new THREE.Vector4(-110, -23, 25, 0) },
      },
    });
    // Ringe, die nach außen größer werden
    const g = new THREE.RingGeometry(1, 1400, 96, 24);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getY(i),
        r = Math.hypot(x, z),
        t = (r - 1) / 1399,
        q = r < 1.01 ? 0 : 1400 * Math.pow(t, 2.2);
      p.setXYZ(i, (x / r) * q, 0, (z / r) * q);
    }
    g.setIndex([...(g.index!.array as Uint16Array)].reverse());
    g.computeBoundingSphere();
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'sea';
    const { min, max } = worldBounds(map);
    this.mesh.position.set((min.x + max.x) / 2, y, (min.z + max.z) / 2);
  }

  /** Licht der Uhrzeit: Richtung des Glitzerns, Farbe von Sonne oder Mond, Einstrahlung des Himmels */
  setDaylight(glint: readonly number[], sun: THREE.Color, amb: THREE.Color, down: number, lamps = 0) {
    const u = this.mat.uniforms;
    (u.uGlow.value as THREE.Vector4).w = THREE.MathUtils.smoothstep(lamps, 0.55, 1);
    (u.uSun.value as THREE.Vector3).set(glint[0], glint[1], glint[2]);
    (u.uSunCol.value as THREE.Color).copy(sun);
    const all = (u.uFoam.value as THREE.Color).copy(sun).multiplyScalar(down).add(amb);
    (u.uDay.value as THREE.Color).copy(all).multiplyScalar(0.3);
    all.multiplyScalar(0.25);
  }

  setReflection(t: THREE.Texture | null) {
    this.mat.uniforms.tRefl.value = t;
    this.mat.uniforms.uReflOn.value = t ? 1 : 0;
  }

  dispose() {
    this.mat.dispose();
    for (const t of this.tex) t.dispose();
  }
}

/** Hafenbecken als Kulisse (Ironworks, Last Train): gewöhnliches Material mit zwei laufenden Wellenbildern statt einer glatten Platte */
export function harborWater(): { material: THREE.MeshStandardMaterial; animate: (t: number) => void } {
  const wave = waveTexture(),
    uT = { value: 0 };
  const material = new THREE.MeshStandardMaterial({ name: 'harborWater', color: 0x16323a, roughness: 0.14, metalness: 0, envMapIntensity: 1.2, userData: { smooth: true } });
  material.onBeforeCompile = (sh) => {
    sh.uniforms.tWave = { value: wave };
    sh.uniforms.uT = uT;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSea;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSea = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSea;\nuniform sampler2D tWave;\nuniform float uT;\nfloat seaFar = 0.0;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nseaFar = smoothstep(30.0, 320.0, length(vSea - cameraPosition));\nroughnessFactor = mix(roughnessFactor, 0.4, seaFar);')
      .replace(
        '#include <normal_fragment_maps>',
        `vec2 seaS = texture2D(tWave, vSea.xz / 7.0 + vec2(0.021, 0.013) * uT).xy * 0.55 + texture2D(tWave, vSea.zx / 23.0 - vec2(0.011, 0.007) * uT).xy * 0.75;
seaS *= 0.13 * (1.0 - 0.7 * seaFar);
normal = normalize((viewMatrix * vec4(normalize(vec3(-seaS.x, 1.0, -seaS.y)), 0.0)).xyz);`,
      );
  };
  material.customProgramCacheKey = () => 'harborWater';
  material.addEventListener('dispose', () => wave.dispose());
  return { material, animate: (t) => (uT.value = t) };
}
