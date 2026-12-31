import * as THREE from 'three';
import { GROUND, type TerrainDef } from '@strike/shared';
import { AMBIENT_TIME } from '../ambient';
import { assetStack } from '../assets';

/**
 * Boden von LOWTIDE: zeichnet genau die Dreiecke, auf denen gelaufen wird (terrain.ts). Sechs fotografierte Böden liegen
 * als Schichten übereinander; an Übergängen entscheidet die Höhe im Foto, welcher oben liegt – Halme wachsen aus dem
 * Sand, statt dass zwei Bilder ineinander verblassen. Steile Stellen bekommen Fels von der Seite, am Wasser ist der Sand
 * nass.
 */

/** Schichten in der Reihenfolge der Textur; Kantenlänge einer Kachel in m, mittlere Farbe bis das Foto da ist */
const LAYERS = [
  { id: 'sand', tile: 2.6, tone: [188, 165, 130] },
  { id: 'damp', tile: 2.4, tone: [146, 129, 101] },
  { id: 'grass', tile: 2.3, tone: [115, 121, 63] },
  { id: 'path', tile: 1.5, tone: [138, 118, 81] },
  { id: 'rock', tile: 4.2, tone: [130, 107, 82] },
  { id: 'petals', tile: 1.9, tone: [112, 91, 68] },
] as const;

const stacks: { col: THREE.DataArrayTexture; nrm: THREE.DataArrayTexture; mix: THREE.DataArrayTexture }[] = [];
function textures() {
  // einmal laden, danach für jeden Besuch der Insel behalten
  stacks[0] ??= {
    col: assetStack(LAYERS.map((l) => `land/${l.id}_c.webp`), { srgb: true, pack: 'color', tones: LAYERS.map((l) => [l.tone[0], l.tone[1], l.tone[2]] as const) }),
    nrm: assetStack(LAYERS.map((l) => `land/${l.id}_n.jpg`), { srgb: false, pack: 'normal', tones: LAYERS.map(() => [128, 128, 255] as const) }),
    mix: assetStack(LAYERS.map((l) => `land/${l.id}_m.jpg`), { srgb: false, pack: 'color', tones: LAYERS.map(() => [230, 215, 128] as const) }),
  };
  return stacks[0];
}

export const LAND_NOISE = /* glsl */ `
float ldHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ldNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ldHash(i), ldHash(i + vec2(1.0, 0.0)), f.x), mix(ldHash(i + vec2(0.0, 1.0)), ldHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`;

const VERT_PARS = /* glsl */ `
attribute vec4 lay;
varying vec4 vLay;
varying vec3 vLdP;
varying vec3 vLdN;`;

const FRAG_PARS = /* glsl */ `
uniform sampler2DArray uLdCol;
uniform sampler2DArray uLdNrm;
uniform sampler2DArray uLdMix;
uniform float uLdSea, uLdT;
varying vec4 vLay;
varying vec3 vLdP;
varying vec3 vLdN;
const float LD_TILE[6] = float[6](${LAYERS.map((l) => (1 / l.tile).toFixed(4)).join(', ')});
${LAND_NOISE}
vec3 ldNormal = vec3(0.0, 1.0, 0.0);
float ldRough = 1.0, ldAo = 1.0;
// Kachelmuster brechen: zwei verschobene Proben desselben Fotos, in Flecken überblendet
vec2 ldOffA, ldOffB;
float ldK;
vec4 ldTap(sampler2DArray t, vec2 uv, vec2 dx, vec2 dy, float l) {
  vec4 a = ldK < 0.995 ? textureGrad(t, vec3(uv + ldOffA, l), dx, dy) : vec4(0.0);
  return ldK > 0.005 ? mix(a, textureGrad(t, vec3(uv + ldOffB, l), dx, dy), ldK) : a;
}
struct LdLayer { vec3 c; vec3 n; vec3 m; };
// eine Schicht von oben: Welt-x nach rechts, Welt-z nach unten im Bild
LdLayer ldTop(float l, vec2 p, vec2 dx, vec2 dy) {
  float s = LD_TILE[int(l)];
  vec2 uv = p * s;
  LdLayer o;
  o.c = ldTap(uLdCol, uv, dx * s, dy * s, l).rgb;
  vec2 n = ldTap(uLdNrm, uv, dx * s, dy * s, l).xy * 2.0 - 1.0;
  float z = sqrt(max(0.0, 1.0 - dot(n, n)));
  o.n = normalize(vec3(ldNormal.x + n.x, ldNormal.y * z, ldNormal.z - n.y));
  o.m = ldTap(uLdMix, uv, dx * s, dy * s, l).rgb;
  return o;
}
// Fels aus drei Richtungen, damit er an keiner Schräge gezogen aussieht
LdLayer ldSide(vec3 p, vec3 dx, vec3 dy, vec3 n) {
  float s = LD_TILE[4];
  vec3 w = pow(abs(n) * vec3(1.0, 0.82, 1.0), vec3(5.0)) + 1e-4;
  w /= w.x + w.y + w.z;
  LdLayer o;
  o.c = o.m = o.n = vec3(0.0);
  if (w.x > 0.02) {
    vec2 uv = vec2(p.z, -p.y) * s, ux = vec2(dx.z, -dx.y) * s, uy = vec2(dy.z, -dy.y) * s;
    o.c += w.x * ldTap(uLdCol, uv, ux, uy, 4.0).rgb;
    o.m += w.x * ldTap(uLdMix, uv, ux, uy, 4.0).rgb;
    vec2 q = ldTap(uLdNrm, uv, ux, uy, 4.0).xy * 2.0 - 1.0;
    o.n += w.x * normalize(vec3(n.x * sqrt(max(0.0, 1.0 - dot(q, q))), n.y + q.y, n.z + q.x));
  }
  if (w.z > 0.02) {
    vec2 uv = vec2(p.x, -p.y) * s, ux = vec2(dx.x, -dx.y) * s, uy = vec2(dy.x, -dy.y) * s;
    o.c += w.z * ldTap(uLdCol, uv, ux, uy, 4.0).rgb;
    o.m += w.z * ldTap(uLdMix, uv, ux, uy, 4.0).rgb;
    vec2 q = ldTap(uLdNrm, uv, ux, uy, 4.0).xy * 2.0 - 1.0;
    o.n += w.z * normalize(vec3(n.x + q.x, n.y + q.y, n.z * sqrt(max(0.0, 1.0 - dot(q, q)))));
  }
  if (w.y > 0.02) {
    vec2 uv = p.xz * s, ux = dx.xz * s, uy = dy.xz * s;
    o.c += w.y * ldTap(uLdCol, uv, ux, uy, 4.0).rgb;
    o.m += w.y * ldTap(uLdMix, uv, ux, uy, 4.0).rgb;
    vec2 q = ldTap(uLdNrm, uv, ux, uy, 4.0).xy * 2.0 - 1.0;
    o.n += w.y * normalize(vec3(n.x + q.x, n.y * sqrt(max(0.0, 1.0 - dot(q, q))), n.z - q.y));
  }
  o.n = normalize(o.n);
  return o;
}`;

const FRAG_MAP = /* glsl */ `
{
  vec3 p = vLdP, dx = dFdx(vLdP), dy = dFdy(vLdP);
  ldNormal = normalize(vLdN);
  float pat = ldNoise(p.xz * 0.23 + 17.0) * 8.0, ia = floor(pat);
  ldOffA = sin(vec2(3.0, 7.0) * ia) * 0.5;
  ldOffB = sin(vec2(3.0, 7.0) * (ia + 1.0)) * 0.5;
  ldK = smoothstep(0.25, 0.75, pat - ia);

  float n1 = ldNoise(p.xz * 0.9 + 3.1), n2 = ldNoise(p.xz * 3.7), wob = (n1 * 0.6 + n2 * 0.4 - 0.5);
  float up = p.y - uLdSea;
  float w[6];
  w[2] = vLay.x;
  w[3] = vLay.y;
  w[4] = clamp(vLay.z + smoothstep(0.8, 0.64, ldNormal.y + wob * 0.12), 0.0, 1.0);
  w[5] = vLay.w;
  w[0] = max(0.0, 1.0 - w[2] - w[3] - w[5]);
  // unten am Wasser ist der Sand fest und feucht
  float damp = smoothstep(1.05, 0.3, up + wob * 0.55);
  w[1] = w[0] * damp;
  w[0] -= w[1];
  for (int i = 0; i < 6; i++) if (i != 4) w[i] *= 1.0 - w[4];

  // Höhe im Foto entscheidet am Übergang, wer oben liegt
  float hs[6], top = 0.0;
  for (int i = 0; i < 6; i++) {
    hs[i] = 0.0;
    if (w[i] < 0.02) continue;
    float h = 0.5;
    if (w[i] < 0.98 && i != 4) {
      float s = LD_TILE[i];
      h = ldTap(uLdMix, p.xz * s, dx.xz * s, dy.xz * s, float(i)).b;
    }
    hs[i] = w[i] + (h - 0.5) * 0.55 * min(1.0, w[i] * 4.0) + wob * 0.25 * float(i == 2);
    top = max(top, hs[i]);
  }
  float sum = 0.0;
  for (int i = 0; i < 6; i++) sum += (hs[i] = w[i] < 0.02 ? 0.0 : max(0.0, hs[i] - top + 0.22));

  vec3 col = vec3(0.0), nor = vec3(0.0), mx = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float k = hs[i] / sum;
    if (k < 0.004) continue;
    LdLayer l;
    if (i == 4) l = ldSide(p, dx, dy, ldNormal);
    else l = ldTop(float(i), p.xz, dx.xz, dy.xz);
    // große Flecken: trockenere und sattere Wiese, hellere Sandbänke
    float big = ldNoise(p.xz * 0.055 + 9.0), mid = ldNoise(p.xz * 0.21 + 41.0);
    if (i == 2) l.c *= mix(vec3(1.12, 1.0, 0.82), vec3(0.8, 0.98, 0.86), smoothstep(0.3, 0.7, big * 0.65 + mid * 0.35));
    else l.c *= 0.88 + 0.24 * (big * 0.5 + mid * 0.5);
    // Moos und Flechten auf dem Fels, wo er flacher wird
    if (i == 4) l.c = mix(l.c, l.c * vec3(0.72, 0.86, 0.5), smoothstep(0.45, 0.8, ldNormal.y + n2 * 0.25) * 0.55 * smoothstep(1.2, 3.0, up));
    col += k * l.c;
    nor += k * l.n;
    mx += k * l.m;
  }
  nor = normalize(nor);

  // Nässe: ein Saum über der Wasserlinie, den jede Welle ein Stück höher zieht; Fels bleibt in Mulden länger nass
  float swash = 0.13 + 0.07 * sin(uLdT * 0.42 * 6.2832 + ldNoise(p.xz * 0.12) * 9.0) + wob * 0.16;
  float wet = smoothstep(swash + 0.3, swash, up);
  float film = smoothstep(swash + 0.02, swash - 0.05, up);
  col *= mix(1.0, 0.56, max(wet, damp * 0.25));
  ldRough = mix(mx.g, 0.3, wet * 0.8);
  ldRough = mix(ldRough, 0.07, film * 0.85);
  nor = normalize(mix(nor, ldNormal, film * 0.75));
  ldAo = mix(1.0, mx.r, 0.85);
  ldNormal = nor;
  diffuseColor.rgb *= col * mix(1.0, ldAo, 0.35);
}`;

export function landMaterial(sea: number): THREE.MeshStandardMaterial {
  const t = textures();
  const m = new THREE.MeshStandardMaterial({ name: 'land', color: 0xffffff, roughness: 1, metalness: 0, userData: { smooth: true, tex: [t.col, t.nrm, t.mix] } });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uLdCol: { value: t.col }, uLdNrm: { value: t.nrm }, uLdMix: { value: t.mix }, uLdSea: { value: sea }, uLdT: AMBIENT_TIME });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLay = lay;\nvLdP = (modelMatrix * vec4(position, 1.0)).xyz;\nvLdN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = ldRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(ldNormal, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= ldAo;\nreflectedLight.indirectSpecular *= ldAo;');
  };
  m.customProgramCacheKey = () => 'land';
  return m;
}

/** Netz des Geländes über Wasser, samt weichen Schichtgewichten je Eckpunkt. `petals`: Bäume, die ihre Blüten verlieren */
export function landGeometry(t: TerrainDef, sea: number, petals: { x: number; z: number; r: number }[] = []): THREE.BufferGeometry {
  const { nx, nz, cell, h } = t,
    n = nx * nz,
    pos = new Float32Array(n * 3),
    nor = new Float32Array(n * 3),
    lay = new Uint8Array(n * 4);
  const H = (i: number, j: number) => h[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  const G = (i: number, j: number) => t.ground[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i,
        x = t.x0 + i * cell,
        z = t.z0 + j * cell;
      pos.set([x, h[k], z], k * 3);
      const gx = (H(i + 1, j) - H(i - 1, j)) / (2 * cell),
        gz = (H(i, j + 1) - H(i, j - 1)) / (2 * cell),
        l = Math.hypot(gx, gz, 1);
      nor.set([-gx / l, 1 / l, -gz / l], k * 3);
      // Nachbarn zählen mit: die Grenze läuft weich über gut einen Meter, der Shader rauht sie wieder auf
      const w = [0, 0, 0, 0, 0];
      let sum = 0;
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const q = a && b ? 0.35 : a || b ? 0.6 : 1.4;
          w[G(i + a, j + b)] += q;
          sum += q;
        }
      for (let a = 0; a < 5; a++) w[a] /= sum;
      let pet = 0;
      for (const p of petals) pet = Math.max(pet, 1 - Math.hypot(x - p.x, z - p.z) / p.r);
      pet = Math.min(1, Math.max(0, pet * 1.9)) * (1 - w[GROUND.sand]);
      const path = w[GROUND.path] + w[GROUND.gravel];
      lay.set([w[GROUND.grass] * (1 - pet) * 255, path * (1 - pet) * 255, w[GROUND.rock] * 255, pet * (w[GROUND.grass] + path) * 255], k * 4);
    }
  const idx: number[] = [];
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i,
        b = a + 1,
        c = a + nx,
        d = c + 1;
      if (Math.max(h[a], h[b], h[c]) > sea - 0.6) idx.push(a, c, b);
      if (Math.max(h[d], h[b], h[c]) > sea - 0.6) idx.push(b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('lay', new THREE.BufferAttribute(lay, 4, true));
  g.setIndex(idx);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function buildLand(t: TerrainDef, sea: number, petals?: { x: number; z: number; r: number }[]): THREE.Mesh {
  const m = new THREE.Mesh(landGeometry(t, sea, petals), landMaterial(sea));
  m.name = 'land';
  m.receiveShadow = m.castShadow = true;
  return m;
}
