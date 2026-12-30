import * as THREE from 'three';
import type { MapDef } from '@strike/shared';
import { FLASH_U } from './stormFlash';
import { WET_TIME } from './textures';

/**
 * Regen (nur Optik): Tropfen als kurze Schlieren und Spritzer auf dem Boden, vollständig auf der Grafikkarte
 * animiert (keine CPU-Arbeit pro Bild außer zwei Uniforms). Eine Höhenkarte der Map (oberste feste Fläche je
 * 0,5-m-Zelle) sorgt dafür, dass Regen auf Dächern endet und es unter Dächern, in Hallen und Garagen nicht regnet.
 */

export interface HeightField {
  data: Float32Array;
  nx: number;
  nz: number;
  min: [number, number];
  size: [number, number];
  cell: number;
  /** Höhe außerhalb der Karte */
  base: number;
}

/** Boden rings um die Karte; auf der Bohrinsel ist das die See */
const groundOutside = (map: MapDef) => (map.rig ? map.rig.sea : -0.25);

/** Oberste feste Fläche je Zelle (Brushes ohne Clip/NoCollide, Rampen); außerhalb: Außenboden. */
export function rainHeightField(map: MapDef, cell = 0.5): HeightField {
  const base = groundOutside(map);
  const b = map.bounds;
  const nx = Math.max(1, Math.ceil((b.max.x - b.min.x) / cell)),
    nz = Math.max(1, Math.ceil((b.max.z - b.min.z) / cell));
  const data = new Float32Array(nx * nz).fill(base);
  const cellRange = (lo: number, hi: number, o: number, n: number) => [Math.max(0, Math.floor((lo - o) / cell)), Math.min(n - 1, Math.ceil((hi - o) / cell) - 1)] as const;
  for (const r of map.brushes) {
    if (r.noCollide || r.mat === 'clip' || r.max.x - r.min.x < 1e-3 || r.max.z - r.min.z < 1e-3 || r.max.y - r.min.y < 1e-3) continue;
    const [x0, x1] = cellRange(r.min.x, r.max.x, b.min.x, nx);
    const [z0, z1] = cellRange(r.min.z, r.max.z, b.min.z, nz);
    for (let j = z0; j <= z1; j++) {
      const cz = b.min.z + (j + 0.5) * cell;
      if (cz < r.min.z || cz > r.max.z) continue;
      for (let i = x0; i <= x1; i++) {
        const cx = b.min.x + (i + 0.5) * cell;
        if (cx < r.min.x || cx > r.max.x) continue;
        const k = j * nx + i;
        if (r.max.y > data[k]) data[k] = r.max.y;
      }
    }
  }
  for (const r of map.ramps) {
    const [x0, x1] = cellRange(r.min.x, r.max.x, b.min.x, nx);
    const [z0, z1] = cellRange(r.min.z, r.max.z, b.min.z, nz);
    const H = r.max.y - r.min.y;
    for (let j = z0; j <= z1; j++)
      for (let i = x0; i <= x1; i++) {
        const cx = b.min.x + (i + 0.5) * cell,
          cz = b.min.z + (j + 0.5) * cell;
        if (cx < r.min.x || cx > r.max.x || cz < r.min.z || cz > r.max.z) continue;
        const t = r.axis === 'x' ? (cx - r.min.x) / (r.max.x - r.min.x) : (cz - r.min.z) / (r.max.z - r.min.z);
        const y = r.min.y + H * (r.dir === 1 ? t : 1 - t);
        const k = j * nx + i;
        if (y > data[k]) data[k] = y;
      }
  }
  return { data, nx, nz, min: [b.min.x, b.min.z], size: [nx * cell, nz * cell], cell, base };
}

/** Höhe aus der Höhenkarte (wie im Shader: nächste Zelle). */
export function heightAt(h: HeightField, x: number, z: number): number {
  const i = Math.floor((x - h.min[0]) / h.cell),
    j = Math.floor((z - h.min[1]) / h.cell);
  if (i < 0 || j < 0 || i >= h.nx || j >= h.nz) return h.base;
  return h.data[j * h.nx + i];
}

const HEIGHT_GLSL = /* glsl */ `
uniform sampler2D uH;
uniform vec2 uHMin;
uniform vec2 uHSize;
uniform float uHBase;
float rainGround(vec2 xz) {
  vec2 uv = (xz - uHMin) / uHSize;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return uHBase;
  return texture2D(uH, uv).r;
}
float rHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

export class Rain {
  readonly group = new THREE.Group();
  /** Höhenkarte als Textur (auch für die Nässe der Böden, siehe textures.ts) */
  readonly heightTex: THREE.DataTexture;
  readonly height: HeightField;
  readonly heightMin: THREE.Vector2;
  readonly heightSize: THREE.Vector2;
  private uniforms: Record<string, THREE.IUniform>;
  private disposables: { dispose(): void }[] = [];

  constructor(map: MapDef, detail: number) {
    this.group.name = 'rain';
    const hf = (this.height = rainHeightField(map));
    const tex = new THREE.DataTexture(hf.data, hf.nx, hf.nz, THREE.RedFormat, THREE.FloatType);
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    this.heightTex = tex;
    this.heightMin = new THREE.Vector2(...hf.min);
    this.heightSize = new THREE.Vector2(...hf.size);
    const box = new THREE.Vector3(34, 22, 34);
    this.uniforms = {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: box },
      uH: { value: tex },
      uHMin: { value: new THREE.Vector2(...hf.min) },
      uHSize: { value: new THREE.Vector2(...hf.size) },
      uHBase: { value: hf.base },
      // auf See peitscht der Sturm den Regen schräg über das Deck
      uWind: { value: map.rig ? new THREE.Vector3(7.2, 1.35, 4.3) : new THREE.Vector3(0.9, 1, 0.4) },
      uFlash: FLASH_U,
    };
    this.disposables.push(tex);

    // ---------------------------------------------------------------- Tropfen (Schlieren, zur Kamera gedreht)
    const drops = Math.round(5200 * (0.4 + 0.6 * detail));
    {
      const seed = new Float32Array(drops * 4 * 4),
        corner = new Float32Array(drops * 4 * 2),
        idx: number[] = [];
      for (let d = 0; d < drops; d++) {
        const s = [Math.random(), Math.random(), Math.random(), Math.random()];
        for (let c = 0; c < 4; c++) {
          seed.set(s, (d * 4 + c) * 4);
          corner.set([c === 0 || c === 3 ? -1 : 1, c < 2 ? 0 : 1], (d * 4 + c) * 2);
        }
        const o = d * 4;
        idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(drops * 4 * 3), 3));
      g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 4));
      g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
      g.setIndex(idx);
      const m = new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
uniform float uTime; uniform vec3 uCam; uniform vec3 uBox; uniform vec3 uWind;
attribute vec4 seed; attribute vec2 corner;
varying float vA; varying float vEnd; varying float vCut;
${HEIGHT_GLSL}
void main() {
  float speed = (10.0 + seed.w * 3.5) * uWind.y;
  vec3 vel = vec3(uWind.x, -speed, uWind.z);
  vec3 lo = uCam - uBox * 0.5;
  vec3 p = mod(seed.xyz * uBox + vel * uTime - lo, uBox) + lo;
  vec3 dir = normalize(vel);
  vec3 a = p - dir * (0.05 * speed) * corner.y;
  vec3 toCam = normalize(cameraPosition - a);
  vec3 side = normalize(cross(dir, toCam));
  float dist = length(cameraPosition - a);
  a += side * corner.x * 0.011 * (1.0 + dist * 0.08);
  vCut = a.y - rainGround(a.xz);
  vEnd = corner.y;
  vec4 mv = viewMatrix * vec4(a, 1.0);
  vA = (1.0 - smoothstep(uBox.x * 0.25, uBox.x * 0.5, length(a.xz - uCam.xz))) * smoothstep(1.2, 5.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`,
        fragmentShader: /* glsl */ `
varying float vA; varying float vEnd; varying float vCut;
uniform vec4 uFlash;
void main() {
  if (vCut < 0.0) discard;
  // nah am Auge gar nicht, sonst blitzen dicke Schlieren für einzelne Bilder auf
  float a = vA * sin(3.14159 * vEnd) * (0.19 + 0.75 * uFlash.w);
  gl_FragColor = vec4(vec3(0.62, 0.68, 0.8) * a, a);
}`,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      mesh.userData.noShadow = true;
      this.group.add(mesh);
      this.disposables.push(g, m);
    }

    // ---------------------------------------------------------------- Spritzer (Ringe auf der obersten Fläche)
    const splashes = Math.round(700 * (0.4 + 0.6 * detail));
    {
      const seed = new Float32Array(splashes * 4 * 3),
        corner = new Float32Array(splashes * 4 * 2),
        idx: number[] = [];
      for (let d = 0; d < splashes; d++) {
        const s = [Math.random(), Math.random(), Math.random()];
        for (let c = 0; c < 4; c++) {
          seed.set(s, (d * 4 + c) * 3);
          corner.set([c === 0 || c === 3 ? -1 : 1, c < 2 ? -1 : 1], (d * 4 + c) * 2);
        }
        const o = d * 4;
        idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(splashes * 4 * 3), 3));
      g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 3));
      g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
      g.setIndex(idx);
      const m = new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        vertexShader: /* glsl */ `
uniform float uTime; uniform vec3 uCam; uniform vec3 uBox;
attribute vec3 seed; attribute vec2 corner;
varying vec2 vUv; varying float vA;
${HEIGHT_GLSL}
void main() {
  float k = uTime * (1.4 + seed.z) + seed.z * 7.0;
  float cyc = floor(k), life = fract(k);
  vec2 r = vec2(rHash(seed.xy * 91.0 + cyc), rHash(seed.yx * 57.0 + cyc * 1.7));
  vec2 xz = uCam.xz + (r - 0.5) * uBox.xz * 0.7;
  float h = rainGround(xz);
  float rad = 0.025 + life * 0.13;
  vec3 p = vec3(xz.x + corner.x * rad, h + 0.015, xz.y + corner.y * rad);
  vUv = corner;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  vA = (1.0 - life) * (1.0 - smoothstep(6.0, 16.0, length(xz - uCam.xz))) * step(uCam.y - 30.0, h);
  gl_Position = projectionMatrix * mv;
}`,
        fragmentShader: /* glsl */ `
varying vec2 vUv; varying float vA;
void main() {
  float d = length(vUv);
  float ring = smoothstep(0.55, 0.8, d) * (1.0 - smoothstep(0.8, 1.0, d));
  float a = ring * vA * 0.35;
  if (a < 0.003) discard;
  gl_FragColor = vec4(vec3(0.7, 0.76, 0.86) * a, a);
}`,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      mesh.userData.noShadow = true;
      this.group.add(mesh);
      this.disposables.push(g, m);
    }
  }

  update(t: number, camPos: THREE.Vector3) {
    this.uniforms.uTime.value = t;
    WET_TIME.value = t;
    (this.uniforms.uCam.value as THREE.Vector3).copy(camPos);
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}
