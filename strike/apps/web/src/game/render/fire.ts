import * as THREE from 'three';
import { hash32 } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';

/**
 * Feuer als ein Draw Call: Flammen, Funken und Rauch sind zur Kamera gedrehte Quads, Form und Bewegung entstehen im
 * Shader (Rauschen, Zeit-Uniform). Genutzt für brennende Fässer und Wracks (feste Quellen der Map) und für die
 * Brandgranate (Quellen ändern sich zur Laufzeit, `set`). Reine Optik – Schaden berechnet nur die Simulation.
 */
export interface FireSource {
  /** Mitte der brennenden Fläche, Unterkante der Flammen */
  x: number;
  y: number;
  z: number;
  /** Ausdehnung der Fläche und Flammenhöhe in m */
  w: number;
  d: number;
  h: number;
  /** Zeitpunkte (Sekunden, Uhr von AMBIENT_TIME) für Aufflammen und Verlöschen */
  born?: number;
  until?: number;
  /** Rauchanteil 0..1 */
  smoke?: number;
}

const FLAMES = 6,
  SMOKES = 4,
  SPARKS = 5;
const PER = FLAMES + SMOKES + SPARKS;

const VERT = /* glsl */ `
attribute vec3 origin;
attribute vec4 params; // Breite, Höhe, Zufall, Art (0 Flamme, 1 Rauch, 2 Funke)
attribute vec3 life;   // Beginn, Ende, Rauchanteil
uniform float uTime;
varying vec2 vUv;
varying vec4 vP; // Zufall, Art, Stärke, Alter
#include <fog_pars_vertex>
void main() {
  float r = params.z, kind = params.w;
  float on = smoothstep(life.x, life.x + 0.35, uTime) * (1.0 - smoothstep(life.y - 0.9, life.y, uTime));
  vec3 p = origin;
  vec2 q = position.xy;
  vec2 size = params.xy;
  float age = 0.0, k = on;
  if (kind < 0.5) {
    // Flamme: Fuß bleibt stehen, Höhe pulsiert
    float pulse = 0.82 + 0.18 * sin(uTime * (5.0 + r * 4.0) + r * 40.0);
    size.y *= pulse * (0.35 + 0.65 * on);
    q.y += 0.5;
  } else if (kind < 1.5) {
    age = fract(uTime * (0.16 + 0.07 * r) + r * 7.31);
    p += vec3(0.5 * age * age + (fract(r * 13.7) - 0.5) * 0.3, size.y * 0.75 + age * 3.4, 0.28 * age * age + (fract(r * 29.1) - 0.5) * 0.3);
    float a = r * 6.283 + age * (r - 0.5) * 2.4;
    q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
    size = vec2(params.x * (0.9 + 2.6 * age));
    k = on * life.z * smoothstep(0.0, 0.18, age) * (1.0 - age) * (1.0 - age);
  } else {
    age = fract(uTime * (0.55 + 0.5 * r) + r * 11.7);
    p += vec3(sin(uTime * 3.0 + r * 50.0) * 0.12 * age + 0.3 * age * age, size.y * 0.3 + age * (1.1 + r * 1.3), cos(uTime * 2.6 + r * 71.0) * 0.12 * age);
    size = vec2(0.022 + 0.014 * r);
    k = on * smoothstep(0.0, 0.1, age) * (1.0 - age);
  }
  vec4 mvPosition;
  if (kind < 0.5) {
    // senkrecht stehendes Quad, um die Hochachse zur Kamera gedreht
    vec2 dir = cameraPosition.xz - p.xz;
    vec3 right = normalize(vec3(dir.y, 0.0, -dir.x) + vec3(1e-4, 0.0, 0.0));
    vec3 w = p + right * q.x * size.x + vec3(0.0, q.y * size.y, 0.0);
    mvPosition = viewMatrix * vec4(w, 1.0);
  } else {
    mvPosition = viewMatrix * vec4(p, 1.0);
    mvPosition.xy += q * size;
  }
  if (k <= 0.002) mvPosition = vec4(0.0, 0.0, 10.0, 1.0); // hinter der Kamera: nichts zeichnen
  gl_Position = projectionMatrix * mvPosition;
  vUv = uv;
  vP = vec4(r, kind, k, age);
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uDense; // 1: viele Flammen hintereinander (Brandfläche) – einzeln dunkler und deckender, sonst überstrahlt die Summe
varying vec2 vUv;
varying vec4 vP;
#include <fog_pars_fragment>
float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fb(vec2 p) { return vn(p) * 0.55 + vn(p * 2.1 + 3.7) * 0.3 + vn(p * 4.3 + 9.1) * 0.15; }
void main() {
  float r = vP.x, kind = vP.y, k = vP.z;
  vec3 c = vec3(0.0);
  float a = 0.0;
  if (kind < 0.5) {
    float y = vUv.y, t = uTime * (1.5 + r * 0.6);
    float n = fb(vec2(vUv.x * 3.0 + r * 31.0, y * 2.2 - t));
    float x = (vUv.x - 0.5) * 2.0 + (n - 0.5) * (0.35 + 1.5 * y);
    float width = mix(0.72, 0.1, pow(y, 0.75));
    float f = 1.0 - smoothstep(0.0, 1.0, abs(x) / width);
    f *= smoothstep(0.0, 0.07, y) * (1.0 - smoothstep(0.55, 1.0, y + (n - 0.5) * 0.5));
    float heat = clamp(f * (1.35 - 0.75 * y) + (n - 0.5) * 0.35, 0.0, 1.0);
    vec3 cold = vec3(0.9, 0.1, 0.012), mid = vec3(2.3, 0.72, 0.08), hot = mix(vec3(3.6, 2.3, 0.8), vec3(4.2, 1.45, 0.1), uDense);
    c = mix(mix(cold, mid, smoothstep(0.1, 0.5, heat)), hot, smoothstep(0.5, 0.95, heat)) * smoothstep(0.02, 0.4, f) * k * mix(1.0, 0.5, uDense);
    a = smoothstep(0.05, 0.6, f) * mix(0.45, 0.8, uDense) * k;
  } else if (kind < 1.5) {
    vec2 q = (vUv - 0.5) * 2.0;
    float n = fb(q * 1.7 + r * 17.0 + vec2(0.0, -vP.w * 1.5));
    float s = max(0.0, 1.0 - dot(q, q)) * smoothstep(0.2, 0.75, n + 0.25);
    a = s * k * 0.62;
    // dicht über den Flammen von unten orange beschienen
    c = mix(vec3(0.2, 0.09, 0.035), vec3(0.05, 0.05, 0.053), smoothstep(0.0, 0.3, vP.w)) * a;
  } else {
    float s = max(0.0, 1.0 - length((vUv - 0.5) * 2.0));
    c = vec3(4.0, 1.5, 0.3) * s * k;
  }
  if (a + c.r < 0.004) discard;
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #ifdef USE_FOG
    float fogK = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    // vormultipliziertes Alpha: Leuchten schwächt sich im Dunst ab, der Rauch nimmt die Nebelfarbe an
    gl_FragColor.rgb = gl_FragColor.rgb * (1.0 - fogK * 0.8) + fogColor * a * fogK;
  #endif
}`;

export class FireField {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private mat: THREE.ShaderMaterial;
  private origin: THREE.InstancedBufferAttribute;
  private params: THREE.InstancedBufferAttribute;
  private life: THREE.InstancedBufferAttribute;

  constructor(
    readonly max: number,
    private readonly dense = false,
  ) {
    const g = (this.geo = new THREE.InstancedBufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.origin = new THREE.InstancedBufferAttribute(new Float32Array(max * PER * 3), 3);
    this.params = new THREE.InstancedBufferAttribute(new Float32Array(max * PER * 4), 4);
    this.life = new THREE.InstancedBufferAttribute(new Float32Array(max * PER * 3), 3);
    g.setAttribute('origin', this.origin);
    g.setAttribute('params', this.params);
    g.setAttribute('life', this.life);
    g.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      name: 'fire',
      transparent: true,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uDense: { value: dense ? 1 : 0 } }]),
      vertexShader: VERT,
      fragmentShader: FRAG,
    });
    this.mat.uniforms.uTime = AMBIENT_TIME as THREE.IUniform<number>;
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'brushes:fire';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    this.mesh.userData.dynamic = true;
    this.mesh.userData.noShadow = true;
  }

  /** Ersetzt alle Quellen (höchstens `max`). Reihenfolge der Quads: erst Rauch, dann Flammen und Funken. */
  set(sources: readonly FireSource[]) {
    const list = sources.length > this.max ? sources.slice(0, this.max) : sources;
    let i = 0;
    const put = (s: FireSource, j: number, kind: 0 | 1 | 2) => {
      const h = hash32(Math.round(s.x * 100), Math.round(s.z * 100), j * 7 + kind);
      const r = (h % 1000) / 1000,
        r2 = ((h >>> 10) % 1000) / 1000,
        r3 = ((h >>> 20) % 1000) / 1000;
      const spread = kind === 0 ? 0.8 : 0.9;
      this.origin.setXYZ(i, s.x + (r2 - 0.5) * s.w * spread, s.y, s.z + (r3 - 0.5) * s.d * spread);
      const w = Math.max(0.28, Math.min(0.95, (s.w + s.d) * 0.45));
      if (kind === 0) this.params.setXYZW(i, w * (0.75 + 0.5 * r), s.h * (0.6 + 0.5 * r2), r, 0);
      else this.params.setXYZW(i, w, s.h, r, kind);
      this.life.setXYZ(i, s.born ?? -10, s.until ?? 1e9, s.smoke ?? 1);
      i++;
    };
    const [flames, smokes, sparks] = this.dense ? [4, 2, 2] : [FLAMES, SMOKES, SPARKS];
    for (const s of list) for (let j = 0; j < smokes; j++) put(s, j, 1);
    for (const s of list) for (let j = 0; j < flames; j++) put(s, j, 0);
    for (const s of list) for (let j = 0; j < sparks; j++) put(s, j, 2);
    this.origin.needsUpdate = this.params.needsUpdate = this.life.needsUpdate = true;
    this.geo.instanceCount = i;
    this.mesh.visible = i > 0;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}
