import * as THREE from 'three';
import { MOVING } from './blending';
import type { MapDef } from '@strike/shared';
import { rainHeightField } from './rain';

/**
 * Schneesturm (nur Optik): vom Wind fast waagerecht getriebene Flocken, vollständig auf der Grafikkarte animiert.
 * Dieselbe Höhenkarte wie beim Regen sorgt dafür, dass unter Dächern kein Schnee fällt.
 */
export class Snowstorm {
  readonly group = new THREE.Group();
  private uniforms: Record<string, THREE.IUniform>;
  private disposables: { dispose(): void }[] = [];

  constructor(map: MapDef, detail: number) {
    this.group.name = 'snowstorm';
    const hf = rainHeightField(map);
    const tex = new THREE.DataTexture(hf.data, hf.nx, hf.nz, THREE.RedFormat, THREE.FloatType);
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
    this.uniforms = {
      uTime: { value: 0 },
      uGust: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: new THREE.Vector3(30, 16, 30) },
      uH: { value: tex },
      uHMin: { value: new THREE.Vector2(...hf.min) },
      uHSize: { value: new THREE.Vector2(...hf.size) },
    };
    const flakes = Math.round(13000 * (0.4 + 0.6 * detail));
    const seed = new Float32Array(flakes * 16),
      corner = new Float32Array(flakes * 8),
      idx: number[] = [];
    for (let d = 0; d < flakes; d++) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let c = 0; c < 4; c++) {
        seed.set(s, (d * 4 + c) * 4);
        corner.set([c === 0 || c === 3 ? -1 : 1, c < 2 ? -1 : 1], (d * 4 + c) * 2);
      }
      const o = d * 4;
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(flakes * 12), 3));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 4));
    g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
    g.setIndex(idx);
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      ...MOVING,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
uniform float uTime; uniform float uGust; uniform vec3 uCam; uniform vec3 uBox;
uniform sampler2D uH; uniform vec2 uHMin; uniform vec2 uHSize;
attribute vec4 seed; attribute vec2 corner;
varying float vA; varying float vCut; varying vec2 vUv;
void main() {
  // Böen: alle Flocken gemeinsam, dazu eigenes Taumeln
  float gust = uTime + 0.55 * sin(uTime * 0.6) + 0.25 * sin(uTime * 1.7 + 1.0);
  float sp = 0.75 + seed.w * 0.5;
  vec3 lo = uCam - uBox * 0.5;
  vec3 q = seed.xyz * uBox + vec3(7.0 * gust, -1.7 * uTime, 3.2 * gust) * sp;
  q += vec3(sin(uTime * 2.1 + seed.x * 40.0), sin(uTime * 2.7 + seed.y * 40.0), cos(uTime * 1.9 + seed.z * 40.0)) * 0.22;
  vec3 p = mod(q - lo, uBox) + lo;
  vec3 dir = normalize(vec3(7.0, -1.7, 3.2));
  vec3 toCam = normalize(cameraPosition - p);
  vec3 side = normalize(cross(dir, toCam));
  float r = mix(0.009, 0.024, seed.w * seed.w) * (1.0 + 0.6 * uGust);
  vec3 a = p + side * corner.x * r + dir * corner.y * r * (2.6 + 3.4 * uGust);
  vec2 uv = (p.xz - uHMin) / uHSize;
  vCut = p.y - texture2D(uH, uv).r;
  vUv = corner;
  vec4 mv = viewMatrix * vec4(a, 1.0);
  vA = (1.0 - smoothstep(uBox.x * 0.3, uBox.x * 0.5, length(p.xz - uCam.xz))) * smoothstep(0.35, 1.6, -mv.z);
  gl_Position = projectionMatrix * mv;
}`,
      fragmentShader: /* glsl */ `
varying float vA; varying float vCut; varying vec2 vUv;
void main() {
  if (vCut < 0.0) discard;
  float a = vA * (1.0 - smoothstep(0.35, 1.0, length(vUv))) * 0.8;
  if (a < 0.01) discard;
  gl_FragColor = vec4(0.86, 0.9, 0.95, a);
}`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    mesh.userData.noShadow = true;
    this.group.add(mesh);
    this.disposables.push(tex, g, m);
  }

  private time = Number.NaN;
  /** `gust` 0…1: Sturmböe – schneller, dichter, längere Schlieren. Die Zeit läuft weiter statt zu springen. */
  update(t: number, dt: number, camPos: THREE.Vector3, gust = 0) {
    this.time = Number.isNaN(this.time) ? t : this.time + dt * (1 + 1.5 * gust);
    this.uniforms.uTime.value = this.time;
    this.uniforms.uGust.value = gust;
    (this.uniforms.uCam.value as THREE.Vector3).copy(camPos);
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
  }
}
