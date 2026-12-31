import * as THREE from 'three';
import { hash32, type MapDef, type TerrainDef } from '@strike/shared';
import { AMBIENT_TIME } from '../ambient';
import { assetTexture } from '../assets';
import { LAND_NOISE } from './land';
import { MEADOW } from './meadow.gen';

/**
 * Wiese und Strandhafer auf LOWTIDE aus fotografierten Halmen (land/meadow_*). Jedes Büschel steht als eine Instanz auf dem
 * Gelände, in Kacheln von 12 m, damit nur gezeichnet wird, was man sieht. Mit der Entfernung werden es weniger und dafür
 * breitere Büschel; einzelne gebogene Halme gibt es nur nah an der Kamera. Halme schwingen in Böen und weichen aus, wenn
 * jemand hindurchläuft.
 */
const TILE = 12;
/** So weit reichen einzelne Halme und Büschel (m) */
const NEAR = 20,
  FAR = 95;

export interface Clump {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** 0 … 1: hohe Werte fallen in der Ferne zuerst weg */
  rank: number;
  /** Neigung des Bodens */
  nx: number;
  nz: number;
  /** trockenes, hohes Dünengras statt Wiese */
  dune: boolean;
}

const rnd = (a: number, b: number, c: number) => (hash32(a, b, c) % 100000) / 100000;

/** Wo Büschel stehen: auf Wiese dicht, am Übergang zum Sand als lockerer Strandhafer; nie im Weg, unter Bauten oder im Fels */
export function planGrass(map: Pick<MapDef, 'brushes'>, t: TerrainDef, lay: ArrayLike<number>, sea: number, dense = 1): Clump[] {
  const out: Clump[] = [],
    step = 0.3 / Math.sqrt(dense),
    W = (t.nx - 1) * t.cell,
    D = (t.nz - 1) * t.cell;
  const solid = map.brushes.filter((b) => b.min.x < t.x0 + W && b.max.x > t.x0 && b.mat !== 'clip');
  // Raster der Bauten und Felsen, damit nicht jedes Büschel alle prüft
  const cells = new Map<number, typeof solid>();
  for (const b of solid)
    for (let i = Math.floor((b.min.x - t.x0) / 4); i <= Math.floor((b.max.x - t.x0) / 4); i++)
      for (let j = Math.floor((b.min.z - t.z0) / 4); j <= Math.floor((b.max.z - t.z0) / 4); j++) {
        const k = i * 1000 + j;
        cells.get(k)?.push(b) ?? cells.set(k, [b]);
      }
  for (let j = 0; j * step < D; j++)
    for (let i = 0; i * step < W; i++) {
      const u = Math.min(t.nx - 1.001, ((i + rnd(i, j, 1)) * step) / t.cell),
        v = Math.min(t.nz - 1.001, ((j + rnd(i, j, 2)) * step) / t.cell),
        a = Math.floor(u),
        b = Math.floor(v),
        p = u - a,
        q = v - b,
        k = b * t.nx + a;
      const H = t.h,
        h00 = H[k],
        h10 = H[k + 1],
        h01 = H[k + t.nx],
        h11 = H[k + t.nx + 1];
      if (Math.max(h00, h11) < sea + 0.6) continue;
      const mix = (c: number) => (lay[k * 4 + c] * (1 - p) + lay[k * 4 + 4 + c] * p) * (1 - q) + (lay[(k + t.nx) * 4 + c] * (1 - p) + lay[(k + t.nx) * 4 + 4 + c] * p) * q;
      const grass = mix(0) / 255,
        path = mix(1) / 255,
        rock = mix(2) / 255,
        petals = mix(3) / 255;
      const r = rnd(i, j, 3);
      const x = t.x0 + u * t.cell,
        z = t.z0 + v * t.cell;
      let dune = false;
      const want = Math.min(1, Math.max(0, grass * 1.5 - 0.35)) * (1 - rock) * (1 - path) + petals * 0.16;
      if (r > want) {
        // Strandhafer in Gruppen auf dem Sand zwischen Wiese und Wasser
        const sand = 1 - grass - path - rock - petals,
          patch = Math.sin(x * 0.31 + 2) * Math.sin(z * 0.27 + 1) + 0.5 * Math.sin(x * 0.93) * Math.cos(z * 0.81);
        if (sand < 0.35 || path > 0.03 || h00 < sea + 1.15 || patch < 0.42 || r > want + 0.2) continue;
        dune = true;
      }
      // dieselben zwei Dreiecke wie Kollision und Zeichnung
      const y = p + q <= 1 ? h00 + (h10 - h00) * p + (h01 - h00) * q : h11 + (h01 - h11) * (1 - p) + (h10 - h11) * (1 - q);
      const near = cells.get(Math.floor((x - t.x0) / 4) * 1000 + Math.floor((z - t.z0) / 4));
      if (near?.some((s) => x > s.min.x - 0.12 && x < s.max.x + 0.12 && z > s.min.z - 0.12 && z < s.max.z + 0.12 && y > s.min.y - 1.6 && y < s.max.y)) continue;
      const gx = (h10 - h00 + h11 - h01) / (2 * t.cell),
        gz = (h01 - h00 + h11 - h10) / (2 * t.cell),
        l = Math.hypot(gx, gz, 1);
      // am Rand der Wiese niedriger
      out.push({ x, y, z, yaw: rnd(i, j, 4) * Math.PI * 2, scale: (0.75 + 0.5 * rnd(i, j, 5)) * (dune ? 1 : 0.55 + 0.45 * Math.min(1, want * 1.3)), rank: rnd(i, j, 6), nx: -gx / l, nz: -gz / l, dune });
    }
  return out;
}

interface Quads {
  pos: number[];
  uv: number[];
  /** x: Höhe 0 … 1 über der Wurzel, y: eigene Zufallszahl des Blatts, z: Seite */
  tip: number[];
  idx: number[];
}

/** Büschel: gekreuzte Fotos ganzer Grasbüschel */
function tufts(q: Quads, dune: boolean, seed: number) {
  const n = 3;
  for (let i = 0; i < n; i++) {
    const r = MEADOW.tuft[hash32(seed, i, 7) % MEADOW.tuft.length],
      a = (i / n) * Math.PI + rnd(seed, i, 8) * 0.5,
      h = (dune ? 0.3 : 0.25) * (0.85 + 0.35 * rnd(seed, i, 9)),
      w = h * r[4],
      ox = (rnd(seed, i, 10) - 0.5) * 0.16,
      oz = (rnd(seed, i, 11) - 0.5) * 0.16,
      lean = (rnd(seed, i, 12) - 0.5) * 0.5,
      c = Math.cos(a),
      s = Math.sin(a),
      b = q.pos.length / 3,
      flip = rnd(seed, i, 13) < 0.5;
    for (let k = 0; k < 4; k++) {
      const side = k % 2 ? 0.5 : -0.5,
        up = k > 1 ? 1 : 0;
      q.pos.push(ox + side * w * c - lean * h * up * s, up * h * 0.97 - 0.015, oz + side * w * s + lean * h * up * c);
      q.uv.push(k % 2 !== +flip ? r[2] : r[0], up ? r[1] : r[3]);
      q.tip.push(up, rnd(seed, i, 14), side * 2);
    }
    q.idx.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
  }
}

/** Einzelne Halme, gebogen, und ab und zu eine Rispe */
function blades(q: Quads, dune: boolean, seed: number, count: number) {
  const SEG = 3;
  for (let i = 0; i < count; i++) {
    const kind = rnd(seed, i, 21),
      from = dune ? (kind < 0.55 ? MEADOW.dry : kind < 0.85 ? MEADOW.blade : MEADOW.seed) : kind < 0.9 ? MEADOW.blade : kind < 0.95 ? MEADOW.seed : MEADOW.dry,
      seedHead = from === MEADOW.seed,
      r = from[hash32(seed, i, 22) % from.length],
      h = (dune ? 0.46 : seedHead ? 0.42 : 0.27) * (0.7 + 0.6 * rnd(seed, i, 23)),
      w = Math.min(0.07, h * r[4] * (seedHead ? 1 : 0.75)),
      a = rnd(seed, i, 24) * Math.PI * 2,
      ra = rnd(seed, i, 25) * Math.PI * 2,
      rr = 0.15 * Math.sqrt(rnd(seed, i, 26)),
      bend = (seedHead ? 0.18 : 0.55) * (0.4 + rnd(seed, i, 27)),
      c = Math.cos(a),
      s = Math.sin(a),
      b = q.pos.length / 3;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG,
        out = bend * h * t * t,
        up = h * (t - bend * 0.35 * t * t);
      for (const side of [-0.5, 0.5]) {
        q.pos.push(Math.cos(ra) * rr + side * w * c - s * out, up - 0.01, Math.sin(ra) * rr + side * w * s + c * out);
        q.uv.push(side < 0 ? r[0] : r[2], r[3] + (r[1] - r[3]) * t);
        q.tip.push(t, rnd(seed, i, 28), side * 2);
      }
      if (k < SEG) q.idx.push(b + k * 2, b + k * 2 + 1, b + k * 2 + 2, b + k * 2 + 2, b + k * 2 + 1, b + k * 2 + 3);
    }
  }
}

function base(make: (q: Quads) => void): THREE.InstancedBufferGeometry {
  const q: Quads = { pos: [], uv: [], tip: [], idx: [] };
  make(q);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(q.pos.length), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
  g.setAttribute('tip', new THREE.Float32BufferAttribute(q.tip, 3));
  g.setIndex(q.idx);
  return g;
}

const VERT_PARS = /* glsl */ `
attribute vec3 tip;
attribute vec4 iAt;   // Ort, Drehung
attribute vec4 iHow;  // Größe, Rang, Neigung x/z
uniform float uWT, uReach, uThin;
uniform vec4 uFeet[4]; // Ort, Halbmesser
varying float vTip, vKeep;
varying vec3 vTint;
${LAND_NOISE}
vec3 grP, grN;
void grass() {
  float d = distance(cameraPosition.xz, iAt.xz);
  // weniger, aber breitere Büschel in der Ferne; am Rand der Reichweite wachsen sie aus dem Boden
  float dens = mix(1.0, uThin, smoothstep(uReach * 0.12, uReach * 0.55, d)) * (1.0 - smoothstep(uReach * 0.78, uReach, d + iHow.y * uReach * 0.12));
  float keep = smoothstep(0.0, 0.14, dens - iHow.y * 0.98 + 0.02);
  vKeep = keep;
  float c = cos(iAt.w), s = sin(iAt.w), size = iHow.x * keep;
  vec3 p = vec3(position.x * c - position.z * s, position.y, position.x * s + position.z * c);
  p.xz *= size * mix(1.0, 1.0 / sqrt(max(0.12, dens)), 0.85);
  p.y *= size;
  grN = vec3(iHow.z, sqrt(max(0.0, 1.0 - iHow.z * iHow.z - iHow.w * iHow.w)), iHow.w);
  p.y -= dot(p.xz, grN.xz) / max(0.4, grN.y);
  grP = iAt.xyz + p;
  float up = tip.x * tip.x;
  // Böen laufen als Wellen über die Wiese, dazu ein feines Zittern
  vec2 dir = vec2(0.86, 0.5);
  float gust = ldNoise(iAt.xz * 0.09 - dir * uWT * 0.62), wave = sin(dot(iAt.xz, dir) * 0.55 - uWT * 1.9 + tip.y * 1.4);
  float sway = (0.045 + 0.2 * gust * gust) * (0.75 + 0.35 * wave) + 0.016 * sin(uWT * 5.2 + tip.y * 30.0 + iAt.x * 3.0);
  float high = position.y * iHow.x;
  grP.xz += dir * sway * up * high * 3.2;
  grP.y -= sway * sway * up * high * 3.5;
  for (int i = 0; i < 4; i++) {
    vec2 q = grP.xz - uFeet[i].xz;
    float l = length(q), k = uFeet[i].w > 0.0 ? smoothstep(uFeet[i].w, 0.12, l) * smoothstep(1.2, 0.3, abs(uFeet[i].y - iAt.y)) : 0.0;
    grP.xz += q / max(l, 0.05) * k * high * tip.x * 0.8;
    grP.y -= k * high * tip.x * 0.65;
  }
  vTip = tip.x;
  // dieselben Flecken wie auf dem Boden darunter (land.ts)
  float big = ldNoise(iAt.xz * 0.055 + 9.0), mid = ldNoise(iAt.xz * 0.21 + 41.0);
  vTint = mix(vec3(1.2, 1.06, 0.8), vec3(0.82, 1.0, 0.84), smoothstep(0.3, 0.7, big * 0.65 + mid * 0.35)) * (0.86 + 0.28 * tip.y);
}`;

export class Meadow {
  readonly group = new THREE.Group();
  readonly count: number;
  private readonly tiles: { x: number; y: number; z: number; near: THREE.Mesh; far: THREE.Mesh; n: number }[] = [];
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly feet = Array.from({ length: 4 }, () => new THREE.Vector4());
  private readonly own: THREE.BufferGeometry[] = [];

  constructor(clumps: Clump[], dense = 1) {
    this.group.name = 'meadow';
    this.count = clumps.length;
    const map = assetTexture('land/meadow_c.webp', { srgb: true, pack: 'color', tone: [115, 117, 67], flipY: false }),
      alpha = assetTexture('land/meadow_a.jpg', { srgb: false, pack: 'color', tone: [0, 0, 0], flipY: false });
    for (const t of [map, alpha]) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    const m = (this.mat = new THREE.MeshStandardMaterial({ name: 'meadow', map, alphaMap: alpha, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.82, metalness: 0, userData: { smooth: true, sways: true } }));
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, { uWT: AMBIENT_TIME, uFeet: { value: this.feet }, uReach: { value: FAR }, uThin: { value: 0.34 } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\ngrass();')
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(grN + vec3(sin(iAt.w + tip.z), 0.0, cos(iAt.w + tip.z)) * 0.22);')
        .replace('#include <begin_vertex>', 'vec3 transformed = grP;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTip, vKeep;\nvarying vec3 vTint;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
if (vKeep < 0.02) discard;
// unten im Büschel ist es dunkel, die Spitzen bekommen Licht
diffuseColor.rgb *= vTint * mix(0.42, 1.18, smoothstep(0.0, 0.75, vTip));`,
        )
        .replace(
          '#include <alphatest_fragment>',
          `vec2 ld = vAlphaMapUv * vec2(textureSize(alphaMap, 0));
float lmip = max(0.0, 0.5 * log2(max(dot(dFdx(ld), dFdx(ld)), dot(dFdy(ld), dFdy(ld))) + 1e-8));
diffuseColor.a *= 1.0 + lmip * 0.32;
#include <alphatest_fragment>`,
        )
        // beide Seiten wie der Boden beleuchten
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{
  // gegen die Sonne leuchten die Halme durch (nur wo sie nicht im Schatten stehen)
  float lit = clamp(reflectedLight.directDiffuse.g / max(1e-4, diffuseColor.g * directionalLights[0].color.g * 0.3183 * max(0.08, dot(normal, directionalLights[0].direction))), 0.0, 1.0);
  float through = pow(max(0.0, dot(-geometryViewDir, directionalLights[0].direction)), 3.0) * vTip;
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.05, 1.15, 0.5) * directionalLights[0].color * through * lit * 0.42;
}
#endif`,
        );
    };
    m.customProgramCacheKey = () => 'meadow';

    const shapes = { far: [false, true].map((d) => base((q) => tufts(q, d, d ? 90 : 17))), near: [false, true].map((d) => base((q) => blades(q, d, d ? 91 : 18, d ? 11 : 13))) };
    this.own.push(...shapes.far, ...shapes.near);
    const by = new Map<string, Clump[]>();
    for (const c of clumps) {
      const k = `${Math.floor(c.x / TILE)} ${Math.floor(c.z / TILE)} ${+c.dune}`;
      by.get(k)?.push(c) ?? by.set(k, [c]);
    }
    for (const [k, list] of by) {
      const dune = +k.split(' ')[2];
      list.sort((a, b) => a.rank - b.rank);
      const at = new Float32Array(list.length * 4),
        how = new Float32Array(list.length * 4),
        box = new THREE.Box3();
      list.forEach((c, i) => {
        at.set([c.x, c.y, c.z, c.yaw], i * 4);
        how.set([c.scale, c.rank, c.nx, c.nz], i * 4);
        box.expandByPoint(new THREE.Vector3(c.x, c.y, c.z));
      });
      const iAt = new THREE.InstancedBufferAttribute(at, 4),
        iHow = new THREE.InstancedBufferAttribute(how, 4),
        ball = box.expandByScalar(0.8).getBoundingSphere(new THREE.Sphere());
      const mesh = (shape: THREE.InstancedBufferGeometry, name: string) => {
        const g = new THREE.InstancedBufferGeometry();
        g.setIndex(shape.index);
        for (const [n, a] of Object.entries(shape.attributes)) g.setAttribute(n, a);
        g.setAttribute('iAt', iAt);
        g.setAttribute('iHow', iHow);
        g.instanceCount = list.length;
        g.boundingSphere = ball;
        g.boundingBox = box;
        this.own.push(g);
        const o = new THREE.Mesh(g, m);
        o.name = `meadow:${name}`;
        o.receiveShadow = true;
        o.userData.dynamic = true;
        o.matrixAutoUpdate = false;
        this.group.add(o);
        return o;
      };
      this.tiles.push({ x: ball.center.x, y: ball.center.y, z: ball.center.z, n: list.length, far: mesh(shapes.far[dune], 'far'), near: mesh(shapes.near[dune], 'near') });
    }
    this.near = dense >= 0.75 ? NEAR : dense >= 0.4 ? 12 : 0;
  }
  private readonly near: number;

  /** `feet`: wer durch die Wiese läuft (bis zu vier, eigener Spieler zuerst) */
  update(cam: THREE.Vector3, feet: readonly { x: number; y: number; z: number }[] = []) {
    for (const t of this.tiles) {
      const d = Math.max(0, Math.hypot(t.x - cam.x, t.z - cam.z) - TILE * 0.71);
      t.far.visible = d < FAR;
      t.near.visible = d < this.near;
      // sortiert nach Rang: Was in der Ferne wegfällt, muss gar nicht erst gerechnet werden
      const k = THREE.MathUtils.smoothstep(d, FAR * 0.12, FAR * 0.55);
      (t.far.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(t.n * Math.min(1, 1.03 - 0.66 * k + 0.02));
      if (t.near.visible) (t.near.geometry as THREE.InstancedBufferGeometry).instanceCount = Math.ceil(t.n * 0.62);
    }
    this.feet.forEach((f, i) => (feet[i] ? f.set(feet[i].x, feet[i].y, feet[i].z, 0.62) : f.set(0, 0, 0, 0)));
  }

  dispose() {
    this.mat.dispose();
    for (const g of this.own) g.dispose();
  }
}
