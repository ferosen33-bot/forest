import * as THREE from 'three';
import { hash32, type MapDef } from '@strike/shared';
import { AMBIENT_TIME } from './ambient';
import { MOVING } from './blending';

/**
 * Spritzer und Gischt der Wasserfälle auf Terrarium: Tropfen springen vom Becken hoch, einzelne Tropfen lösen sich
 * neben den Strängen, unten steht feiner Nebel. Alles in einem Draw Call, Bewegung im Vertex-Shader (AMBIENT_TIME).
 * Nur Optik: Der Nebel bleibt so dünn, dass Gegner dahinter zu sehen sind, und verschwindet direkt vor der Kamera.
 */
const vert = /* glsl */ `
attribute vec3 aOrigin;
attribute vec4 aVel; // Startgeschwindigkeit, w = Lebensdauer
attribute vec4 aKind; // x = Art (0 Tropfen, 1 fallend, 2 Nebel), y = Größe, z = Phase, w = Zufall
uniform float uTime;
varying vec2 vQ;
varying float vA;
varying float vKind;
varying float vSeed;
#include <fog_pars_vertex>
void main() {
  float age = fract(uTime / aVel.w + aKind.z), t = age * aVel.w, round = floor(uTime / aVel.w + aKind.z);
  float h = fract(sin(round * 12.9898 + aKind.w * 78.233) * 43758.5453);
  float mist = step(1.5, aKind.x);
  vec3 vel = aVel.xyz * mix(0.75 + 0.5 * h, 1.0, mist);
  vec3 p = aOrigin + vel * t;
  p.y -= (1.0 - mist) * 4.905 * t * t;
  p.x += (h - 0.5) * 0.5;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  float dist = -mvPosition.z;
  if (mist > 0.5) {
    float s = aKind.y * (0.55 + 0.9 * sqrt(age)), a = aKind.w * 6.28 + age * (h - 0.5);
    mvPosition.xy += mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy * s;
    vA = smoothstep(0.0, 0.25, age) * (1.0 - age) * smoothstep(1.2, 5.0, dist);
  } else {
    // Tropfen ziehen in Flugrichtung in die Länge (Bewegungsunschärfe)
    vec3 v = vel - vec3(0.0, 9.81 * t, 0.0);
    vec3 dv = (viewMatrix * vec4(v, 0.0)).xyz;
    vec2 dir = normalize(dv.xy + vec2(1e-4)), side = vec2(dir.y, -dir.x);
    float w = max(aKind.y, dist * 0.0009), l = w + length(dv.xy) * 0.018;
    mvPosition.xy += dir * position.y * l + side * position.x * w;
    vA = (1.0 - smoothstep(0.75, 1.0, age)) * min(1.0, aKind.y / w * 1.4) * smoothstep(0.3, 1.0, dist);
  }
  gl_Position = projectionMatrix * mvPosition;
  vQ = position.xy * 2.0;
  vKind = mist;
  vSeed = aKind.w * 40.0 + round * 3.7;
  #include <fog_vertex>
}`;
const frag = /* glsl */ `
varying vec2 vQ;
varying float vA;
varying float vKind;
varying float vSeed;
uniform vec3 uTint;
#include <fog_pars_fragment>
float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  float r = dot(vQ, vQ);
  if (r > 1.0) discard;
  float a;
  if (vKind > 0.5) a = pow(1.0 - r, 1.6) * (0.35 + 0.9 * noise(vQ * 1.7 + vSeed) * noise(vQ * 4.1 - vSeed)) * 0.2;
  else a = (1.0 - r) * 0.8;
  a *= vA;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uTint * mix(1.1, 0.92, vKind), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export interface SprayPlan {
  origin: number[];
  vel: number[];
  kind: number[];
  n: number;
}

/** Startwerte aller Teilchen; hängt nur von der Karte ab */
export function planSpray(map: MapDef, detail: number): SprayPlan {
  const out: SprayPlan = { origin: [], vel: [], kind: [], n: 0 };
  map.decor.forEach((d, di) => {
    if (d.kind !== 'waterfall' || !d.size) return;
    const w = d.size.x,
      H = d.size.y,
      yaw = d.yaw ?? 0,
      [c, s] = [Math.cos(yaw), Math.sin(yaw)],
      big = H > 4 ? 1 : 0.6;
    let i = 0;
    const r = (k: number) => (hash32(di, i, k) % 10007) / 10007;
    const put = (u: number, v: number, o: number, vu: number, vv: number, vo: number, life: number, kind: number, size: number) => {
      out.origin.push(d.pos.x + c * u + s * o, d.pos.y + v, d.pos.z - s * u + c * o);
      out.vel.push(c * vu + s * vo, vv, -s * vu + c * vo, life);
      out.kind.push(kind, size, r(1), r(2));
      out.n++;
    };
    const full = 0.35 + 0.65 * Math.min(1, detail);
    // Spritzer: springen vom Aufschlag hoch und nach vorn
    for (i = 0; i < Math.round(w * 64 * full); i++) {
      const up = (0.9 + 2.3 * r(3) ** 1.6) * big;
      put((r(4) - 0.5) * w * 0.95, -H, (H > 4 ? 0.5 : 0.24) + 0.3 * (r(5) - 0.3), (r(6) - 0.5) * 1.5, up, (0.25 + 2.3 * r(7) ** 1.7) * big, (2 * up) / 9.81 + 0.03, 0, 0.016 + 0.022 * r(8) ** 2);
    }
    // einzelne Tropfen neben den Strängen
    const fall = Math.sqrt((2 * H) / 9.81);
    for (i = 1000; i < 1000 + Math.round(w * 16 * full); i++) put((r(4) - 0.5) * (w + 0.4), -0.1, 0.12 + 0.3 * r(5), (r(6) - 0.5) * 0.3, 0, (0.15 + 0.5 * r(7)) * big, fall, 1, 0.016 + 0.014 * r(8));
    // Gischt am Fuß
    for (i = 2000; i < 2000 + Math.round(w * 5 * full); i++) put((r(4) - 0.5) * (w + 0.6), -H + 0.15 + 0.3 * r(5), 0.45 + 0.4 * r(6), (r(7) - 0.5) * 0.35, 0.18 + 0.3 * r(8), 0.2 + 0.35 * r(9), 3.2 + 2.4 * r(10), 2, (0.9 + 0.9 * r(11)) * big);
  });
  return out;
}

export function buildSpray(map: MapDef, detail: number): THREE.Mesh | null {
  const plan = planSpray(map, detail);
  if (!plan.n) return null;
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(new Float32Array(plan.origin), 3));
  g.setAttribute('aVel', new THREE.InstancedBufferAttribute(new Float32Array(plan.vel), 4));
  g.setAttribute('aKind', new THREE.InstancedBufferAttribute(new Float32Array(plan.kind), 4));
  g.instanceCount = plan.n;
  const box = new THREE.Box3();
  for (let i = 0; i < plan.n; i++) box.expandByPoint(new THREE.Vector3().fromArray(plan.origin, i * 3));
  g.boundingSphere = box.expandByScalar(3).getBoundingSphere(new THREE.Sphere());
  const m = new THREE.ShaderMaterial({
    name: 'waterSpray',
    transparent: true,
    ...MOVING, // sonst glättet die zeitliche Kantenglättung die Tropfen weg
    depthWrite: false,
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTint: { value: new THREE.Color(0.9, 0.95, 0.95) }, uTime: AMBIENT_TIME },
    vertexShader: vert,
    fragmentShader: frag,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'waterSpray';
  mesh.renderOrder = 3;
  return mesh;
}
