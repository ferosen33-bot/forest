import * as THREE from 'three';
import { decodePane, hash32, mulberry32, type CollisionWorld, type MapDef, type PaneState, type SimEvent, type Vec3, type Zone } from '@strike/shared';
import type { FacadePane } from './facades';

/**
 * Zerbrechendes Glas. Zwei Sorten Scheiben:
 *
 * - Scheiben mit Spielregeln (`MapDef.panes`): der Server entscheidet über Risse und Bruch (sim/glass.ts).
 * - Fenster der Hauswände (`FacadePane` aus facades.ts): reine Optik auf festen Wänden, jeder Client zählt die
 *   sichtbaren Treffer selbst – der erste reißt, der zweite bricht.
 *
 * Beide zeichnen Risse und stehen gebliebene Zacken im Shader (`PANE_GLSL`), ohne Textur und ohne eigenen Zeichenaufruf
 * je Treffer. Beim Bruch zerfällt die Scheibe vom Einschlag aus in Scherben; deren Flug, Drehung und Landung rechnet die
 * Grafikkarte aus Startwerten, der Prozessor bestimmt einmal je Scherbe den Boden darunter.
 */

/** Zahlen je Ecke: Zustand (0 heil, 1 gesprungen, 2 zerbrochen), Einschlag in Metern von links unten, Zufall */
export const PANE_GLSL = /* glsl */ `
float gHash(float n) { return fract(sin(n * 91.3458 + 1.7) * 4753.5453); }
// x = offen (Glas weg), y = Riss- oder Bruchkante, z = zermahlene Stelle um den Einschlag
vec3 paneMarks(vec2 p, vec2 size, vec4 pane, float px) {
  if (pane.x < 0.5) return vec3(0.0);
  if (pane.x > 1.5) {
    // Zacken am Rahmen: Zufallshöhen im Abstand einiger Zentimeter, geradlinig verbunden
    vec2 e = min(p, size - p);
    float d = min(e.x, e.y), side = e.x < e.y ? (p.x < size.x * 0.5 ? 0.0 : 37.0) : (p.y < size.y * 0.5 ? 71.0 : 113.0);
    float k = (e.x < e.y ? p.y : p.x) / 0.083 + pane.w * 40.0, i = floor(k), f = k - i;
    float a = gHash(i + side), b = gHash(i + 1.0 + side);
    float low = side > 70.0 && side < 72.0 ? 0.11 : 0.075;
    float jag = 0.004 + mix(a * a * a, b * b * b, f) * low;
    float open = smoothstep(jag - px, jag + px, d);
    return vec3(open, (1.0 - open) * (1.0 - smoothstep(0.0, 0.004 + px * 1.5, abs(d - jag))), 0.0);
  }
  vec2 q = p - pane.yz;
  float r = length(q), w = 0.0014 + px * 1.05, line = 0.0;
  // Strahlen: ungleiche Winkel, leicht geknickt, verschieden lang
  float k = (atan(q.y, q.x) / 6.2831853 + 0.5) * 15.0, i0 = floor(k);
  for (int j = -1; j <= 1; j++) {
    float i = i0 + float(j), id = mod(i + 15.0, 15.0) + pane.w * 57.0;
    float bend = 0.34 * (gHash(id + floor(r * 7.0)) - 0.5) * fract(r * 7.0) + 0.34 * (gHash(id + floor(r * 7.0) - 1.0) - 0.5) * (1.0 - fract(r * 7.0));
    float at = i + 0.5 + 0.8 * (gHash(id) - 0.5) + bend * 0.5;
    float d = abs(k - at) * r * 0.41888, len = 0.12 + 1.5 * pow(gHash(id + 9.0), 2.2);
    line = max(line, (1.0 - smoothstep(w * 0.4, w, d)) * (1.0 - smoothstep(len * 0.7, len, r)) * min(1.0, 0.0034 / px + 0.2));
  }
  // Ringe: Sehnen zwischen den Strahlen, nicht überall
  for (int j = 0; j < 5; j++) {
    float fj = float(j), id = mod(i0 + 15.0, 15.0) + pane.w * 57.0 + 31.0 * (fj + 1.0);
    float rr = 0.028 * pow(1.72, fj) * (1.0 + 0.32 * (mix(gHash(id), gHash(id + 1.0), fract(k)) - 0.5));
    line = max(line, step(0.34 + 0.1 * fj, gHash(id + 5.0)) * (1.0 - smoothstep(w * 0.4, w, abs(r - rr))) * 0.8 * min(1.0, 0.0034 / px + 0.2));
  }
  float crush = (1.0 - smoothstep(0.008, 0.03 + 0.012 * gHash(i0 + pane.w * 57.0), r));
  return vec3(0.0, line, crush);
}`;

// ------------------------------------------------------------------ Bruchmuster

export type Poly = [number, number][];

/** Schneidet ein Vieleck auf das Rechteck 0..w × 0..h zu */
function clip(p: Poly, w: number, h: number): Poly {
  const cut = (poly: Poly, inside: (q: [number, number]) => number): Poly => {
    const out: Poly = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length],
        da = inside(a),
        db = inside(b);
      if (da >= 0) out.push(a);
      if (da * db < 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  };
  let q = cut(p, (a) => a[0]);
  q = cut(q, (a) => w - a[0]);
  q = cut(q, (a) => a[1]);
  return cut(q, (a) => h - a[1]);
}
export function polyArea(p: Poly) {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[(i + 1) % p.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/**
 * Zerlegt eine Scheibe vom Einschlag (u, v) aus in Scherben: Strahlen und Ringe, innen klein, außen groß. Die Stücke decken
 * die Scheibe lückenlos ab.
 */
export function fracture(w: number, h: number, u: number, v: number, seed: number, coarse = false): Poly[] {
  const r = mulberry32(seed);
  const n = coarse ? 7 : 11; // Strahlen innen, außen doppelt so viele
  const N = n * 2;
  const ang = Array.from({ length: N }, (_, i) => ((i + 0.62 * (r() - 0.5)) / N) * Math.PI * 2);
  const far = Math.hypot(Math.max(u, w - u), Math.max(v, h - v)) * 1.25;
  const radii: number[] = [];
  for (let x = 0.075; ; x *= coarse ? 2.1 : 1.62) {
    radii.push(x);
    if (x > far) break;
  }
  const split = Math.min(3, radii.length - 1); // ab diesem Ring doppelte Teilung
  const P = (ring: number, i: number): [number, number] => {
    const k = ((i % N) + N) % N;
    return [u + Math.cos(ang[k]) * jag[ring][k], v + Math.sin(ang[k]) * jag[ring][k]];
  };
  const jag = radii.map((x, j) => ang.map(() => x * (j === radii.length - 1 ? 1.6 : 1 + 0.34 * (r() - 0.5))));
  const out: Poly[] = [];
  const add = (p: Poly) => {
    const c = clip(p, w, h);
    if (c.length > 2 && polyArea(c) > 1e-6) out.push(c);
  };
  add(Array.from({ length: n }, (_, i) => P(0, i * 2)));
  for (let j = 0; j + 1 < radii.length; j++) {
    if (j < split) for (let i = 0; i < N; i += 2) add(j + 1 === split ? [P(j, i), P(j + 1, i), P(j + 1, i + 1), P(j + 1, i + 2), P(j, i + 2)] : [P(j, i), P(j + 1, i), P(j + 1, i + 2), P(j, i + 2)]);
    else for (let i = 0; i < N; i++) add([P(j, i), P(j + 1, i), P(j + 1, i + 1), P(j, i + 1)]);
  }
  return out;
}

// ------------------------------------------------------------------ Glas mit Spiegelung

/** Mischt Spiegelung (voll) und Eigenfarbe (nach Deckkraft); `mask`: ob das neue Bild bei der Kantenglättung vorgeht */
const glassBlend = (moving: boolean) => ({
  transparent: true,
  premultipliedAlpha: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: moving ? THREE.OneFactor : THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
});
/** Farbe und Deckkraft getrennt: `body` = Anteil der Eigenfarbe (Riss, Kante, Staub), Spiegelung kommt obendrauf, `glow` = Licht, das Bruchflächen bündeln */
const GLASS_OUT = /* glsl */ `
float gBody = clamp(body, 0.0, 0.95);
vec3 gSpec = (reflectedLight.directSpecular + reflectedLight.indirectSpecular) * spec;
float gA = clamp(gBody + 0.045, 0.02, 1.0);
gl_FragColor = vec4((gSpec + (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * (gBody + glow)) / gA, gA);
`;
const glassStandard = (name: string, moving: boolean) =>
  new THREE.MeshStandardMaterial({ name, color: 0xe6f2ee, roughness: 0.045, metalness: 0, envMapIntensity: 1, ...glassBlend(moving) });
/** Glas spiegelt senkrecht rund 8 % (zwei Flächen), flach fast alles */
const GLASS_F0 = '#include <lights_physical_fragment>\nmaterial.specularColor = vec3(0.08); material.specularColorBlended = vec3(0.08);';

function paneMaterial() {
  const m = glassStandard('pane', false);
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 local;\nattribute vec2 psize;\nattribute vec4 pane;\nvarying vec2 vLocal;\nvarying vec2 vPSize;\nvarying vec4 vPane;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = local; vPSize = psize; vPane = pane;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vLocal; varying vec2 vPSize; varying vec4 vPane;\n${PANE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float gPx = max(length(fwidth(vLocal)) * 0.7, 1e-5);
vec3 gm = paneMarks(vLocal, vPSize, vPane, gPx);
if (gm.x > 0.98) discard;`,
      )
      .replace('#include <lights_physical_fragment>', GLASS_F0)
      .replace(
        '#include <opaque_fragment>',
        `vec2 gE = min(vLocal, vPSize - vLocal);
float grime = 0.05 * exp(-min(gE.x, gE.y) * 9.0) + 0.012;
float body = (grime + 0.7 * gm.y + 0.85 * gm.z) * (1.0 - gm.x), spec = 0.6 * (1.0 - gm.x) * (1.0 - 0.6 * gm.z), glow = 1.1 * gm.y + 0.7 * gm.z;
${GLASS_OUT}
gl_FragColor.a *= 1.0 - gm.x;`,
      );
  };
  m.customProgramCacheKey = () => 'pane1';
  return m;
}

const REST = 0.7; // s nach der Landung gilt eine Scherbe als liegend
const LIFE = 45;
function shardMaterial(resting: boolean, uTime: { value: number }) {
  const m = glassStandard(resting ? 'shardRest' : 'shardFly', !resting);
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
attribute vec4 center; attribute vec4 launch; attribute vec4 turn;
varying float vRim; varying float vGlint;
vec3 gTurn(vec3 v, vec3 axis, float a) { float c = cos(a), s = sin(a); return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c); }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float gT = uTime - turn.x, gLand = turn.y, gF = clamp(gT / gLand, 0.0, 1.0);
vec3 gAxis = normalize(cross(vec3(0.0, 1.0, 0.0), normal));
vec3 objectNormal = gTurn(normal, gAxis, turn.z * gF);
// liegende Scherben kippen ein wenig, sonst blitzen alle zugleich
objectNormal = normalize(objectNormal + gF * 0.09 * vec3(sin(launch.w * 57.0), 0.0, cos(launch.w * 91.0)));
#ifdef USE_TANGENT
vec3 objectTangent = vec3(tangent.xyz);
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `vRim = center.w;
vGlint = 0.25 + 0.75 * abs(sin(launch.w * 131.0 + turn.z * gF * 2.0));
float gUp = max(gT, 0.0), gAir = min(gUp, gLand), gAfter = max(gUp - gLand, 0.0);
vec3 transformed = gTurn(gTurn(position, normal, turn.w * gF), gAxis, turn.z * gF) * (1.0 - smoothstep(${(LIFE - 3).toFixed(1)}, ${LIFE.toFixed(1)}, gUp));
transformed += center.xyz + launch.xyz * gAir - vec3(0.0, 4.905 * gAir * gAir, 0.0);
transformed.xz += launch.xz * 0.07 * (1.0 - exp(-9.0 * gAfter));
transformed.y += 0.045 * launch.w * exp(-7.0 * gAfter) * abs(sin(13.0 * gAfter));`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
if (gUp >= ${LIFE.toFixed(1)} || gLand <= 0.0 || ${resting ? 'gAfter <' : 'gAfter >='} ${REST.toFixed(1)}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRim; varying float vGlint;')
      .replace('#include <lights_physical_fragment>', GLASS_F0)
      .replace(
        '#include <opaque_fragment>',
        `// Bruchkante: je nach Lage der Scherbe verschieden hell
float gEdge = (1.0 - smoothstep(0.0, 0.025 + 1.1 * fwidth(vRim), vRim)) * vGlint;
float body = 0.04 + 0.45 * gEdge, spec = 0.65, glow = 0.3 * gEdge;
${GLASS_OUT}`,
      );
  };
  m.customProgramCacheKey = () => (resting ? 'shardRest1' : 'shardFly1');
  return m;
}

// ------------------------------------------------------------------ Lage einer Scheibe

/** Ebene einer Scheibe: Ecke links unten, waagerechte Richtung, Normale, Maße */
export interface PanePlane {
  o: THREE.Vector3;
  u: THREE.Vector3;
  n: THREE.Vector3;
  w: number;
  h: number;
}
export function planeOf(z: Zone): PanePlane {
  const alongX = z.max.x - z.min.x > z.max.z - z.min.z;
  return alongX
    ? { o: new THREE.Vector3(z.min.x, z.min.y, (z.min.z + z.max.z) / 2), u: new THREE.Vector3(1, 0, 0), n: new THREE.Vector3(0, 0, 1), w: z.max.x - z.min.x, h: z.max.y - z.min.y }
    : { o: new THREE.Vector3((z.min.x + z.max.x) / 2, z.min.y, z.max.z), u: new THREE.Vector3(0, 0, -1), n: new THREE.Vector3(1, 0, 0), w: z.max.z - z.min.z, h: z.max.y - z.min.y };
}
const clampTo = (v: number, m: number) => Math.min(Math.max(v, 0.02), m - 0.02);
const onPane = (p: PanePlane, at: Vec3): [number, number] => [clampTo((at.x - p.o.x) * p.u.x + (at.z - p.o.z) * p.u.z, p.w), clampTo(at.y - p.o.y, p.h)];

const setPane = (attr: THREE.BufferAttribute, start: number, state: PaneState, u: number, v: number, rnd: number) => {
  for (let i = 0; i < 4; i++) attr.setXYZW(start + i, state, u, v, rnd);
  attr.addUpdateRange(start * 4, 16);
  attr.needsUpdate = true;
};

// ------------------------------------------------------------------ Scherben

const PER_PANE = 1500; // Ecken je Scheibe
class Shards {
  readonly group = new THREE.Group();
  private readonly geo = new THREE.BufferGeometry();
  private readonly attr: Record<'position' | 'normal' | 'center' | 'launch' | 'turn', THREE.BufferAttribute>;
  private readonly uTime = { value: 0 };
  private readonly fly: THREE.Mesh;
  private readonly rest: THREE.Mesh;
  private next = 0;
  private flyUntil = -1;
  /** Zeitnullpunkt: die Grafikkarte rechnet mit einfacher Genauigkeit */
  private readonly t0 = performance.now() / 1000;
  private restUntil = -1;
  /** Wo Scherben liegen (Schrittgeräusch) */
  readonly heaps: { x: number; y: number; z: number; r: number; until: number }[] = [];

  constructor(private readonly slots: number) {
    const n = slots * PER_PANE;
    const at = (k: number) => new THREE.BufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage);
    this.attr = { position: at(3), normal: at(3), center: at(4), launch: at(4), turn: at(4) };
    for (const [k, a] of Object.entries(this.attr)) this.geo.setAttribute(k, a);
    this.fly = new THREE.Mesh(this.geo, shardMaterial(false, this.uTime));
    this.rest = new THREE.Mesh(this.geo, shardMaterial(true, this.uTime));
    for (const m of [this.fly, this.rest]) {
      m.frustumCulled = false;
      m.renderOrder = 3;
      this.group.add(m);
    }
  }

  /**
   * Lässt eine Scheibe zerspringen. `dir`: Richtung des Schusses, `front`: 0 = Scherben fliegen durch die Scheibe,
   * 1 = nur nach vorn (Fenster in einer festen Wand)
   */
  burst(p: PanePlane, u: number, v: number, dir: Vec3, now: number, world: CollisionWorld, solidWall: boolean, coarse: boolean) {
    const seed = hash32(Math.round(p.o.x * 100), Math.round(p.o.z * 100), Math.round(now * 1000));
    const r = mulberry32(seed);
    const polys = fracture(p.w, p.h, u, v, seed, coarse);
    const slot = this.next;
    this.next = (this.next + 1) % this.slots;
    const from = slot * PER_PANE;
    let k = from;
    const { position, normal, center, launch, turn } = this.attr;
    const across = dir.x * p.n.x + dir.z * p.n.z;
    const side = solidWall ? 1 : across >= 0 ? 1 : -1;
    // Platz hinter der Scheibe: vor einer nahen Wand bleiben die Scherben langsam
    const mid = { x: p.o.x + p.u.x * p.w * 0.5 + p.n.x * side * 0.05, y: p.o.y + p.h * 0.5, z: p.o.z + p.u.z * p.w * 0.5 + p.n.z * side * 0.05 };
    const room = world.raycast(mid, { x: p.n.x * side, y: 0, z: p.n.z * side }, 4, { ignoreShootThrough: true })?.t ?? 4;
    let lx = 0,
      lz = 0,
      ly = 0,
      landed = 0,
      last = 0;
    for (const poly of polys) {
      let cu = 0,
        cv = 0;
      for (const q of poly) {
        cu += q[0];
        cv += q[1];
      }
      cu /= poly.length;
      cv /= poly.length;
      const size = Math.sqrt(Math.abs(polyArea(poly)));
      if (k + poly.length * 3 > from + PER_PANE) break;
      const d = Math.hypot(cu - u, cv - v),
        near = Math.exp(-d * 1.9);
      const cx = p.o.x + p.u.x * cu,
        cy = p.o.y + cv,
        cz = p.o.z + p.u.z * cu;
      // Nah am Einschlag reißt die Kugel die Stücke mit, der Rest kippt und fällt; einige fliegen zurück
      const back = !solidWall && r() < 0.24;
      const push = (0.25 + 0.55 * r() + near * (1.5 + 2.2 * r())) * (back ? -0.5 : 1) * Math.min(1, room / 2.2);
      const spread = (0.35 + 1.1 * near) * (r() - 0.5) + ((cu - u) / (d + 0.2)) * near * 0.9;
      const vx = p.n.x * side * push + p.u.x * spread,
        vz = p.n.z * side * push + p.u.z * spread,
        vy = (r() - 0.35) * 0.5 + near * 0.9 * r();
      const start = now + d * 0.045 + (r() < 0.12 ? 0.1 + 0.35 * r() : 0.05 * r());
      // Boden unter dem ungefähren Landepunkt
      const fall0 = Math.sqrt(Math.max(0.05, 2 * cv + 1) / 4.9);
      const down = world.raycast({ x: cx + vx * fall0 * 0.8, y: cy, z: cz + vz * fall0 * 0.8 }, { x: 0, y: -1, z: 0 }, 30, { ignoreShootThrough: true });
      const floor = (down ? cy - down.t : p.o.y - 1) + 0.006 + 0.012 * r();
      const drop = Math.max(0, cy - floor);
      const land = Math.max(0.08, (vy + Math.sqrt(vy * vy + 19.62 * drop)) / 9.81);
      // flach auf dem Boden: Vierteldrehung, große Stücke ohne, kleine mit zusätzlichen Überschlägen
      const flips = size > 0.22 ? 0 : Math.floor(r() * 3);
      const theta = (Math.PI / 2 + Math.PI * flips) * (r() < 0.5 ? -1 : 1),
        phi = (r() - 0.5) * (size > 0.22 ? 1.5 : 9),
        rnd = 0.3 + 0.7 * r();
      const put = (q: [number, number] | null) => {
        const du = q ? q[0] - cu : 0,
          dv = q ? q[1] - cv : 0;
        position.setXYZ(k, p.u.x * du, dv, p.u.z * du);
        normal.setXYZ(k, p.n.x, 0, p.n.z);
        center.setXYZW(k, cx, cy, cz, q ? 0 : 1);
        launch.setXYZW(k, vx, vy, vz, rnd);
        turn.setXYZW(k, start - this.t0, land, theta, phi);
        k++;
      };
      for (let i = 0; i < poly.length; i++) {
        put(null);
        put(poly[i]);
        put(poly[(i + 1) % poly.length]);
      }
      lx += cx + vx * land;
      lz += cz + vz * land;
      ly += floor;
      landed++;
      last = Math.max(last, start + land);
    }
    for (; k < from + PER_PANE; k++) turn.setXYZW(k, 0, 0, 0, 0);
    for (const a of Object.values(this.attr)) {
      a.addUpdateRange(from * a.itemSize, PER_PANE * a.itemSize);
      a.needsUpdate = true;
    }
    this.flyUntil = Math.max(this.flyUntil, last + REST);
    this.restUntil = Math.max(this.restUntil, now + LIFE);
    if (landed) this.heaps.push({ x: lx / landed, y: ly / landed, z: lz / landed, r: 0.5 + p.w * 0.5, until: now + LIFE - 3 });
    if (this.heaps.length > this.slots) this.heaps.shift();
  }

  /** Nah an einem Scherbenhaufen? */
  underfoot(p: Vec3, now: number) {
    return this.heaps.some((h) => h.until > now && Math.abs(p.y - h.y) < 0.5 && Math.hypot(p.x - h.x, p.z - h.z) < h.r);
  }

  clear() {
    this.attr.turn.array.fill(0);
    this.attr.turn.clearUpdateRanges();
    this.attr.turn.needsUpdate = true;
    this.flyUntil = this.restUntil = -1;
    this.heaps.length = 0;
  }

  update(now: number) {
    this.uTime.value = now - this.t0;
    this.fly.visible = now < this.flyUntil;
    this.rest.visible = now < this.restUntil;
  }

  dispose() {
    this.geo.dispose();
    for (const m of [this.fly, this.rest]) (m.material as THREE.Material).dispose();
  }
}

// ------------------------------------------------------------------ Alles zusammen

export interface GlassHooks {
  /** Splitter und Ton am Einschlag; `broken`: ganze Scheibe */
  hit(at: THREE.Vector3, normal: THREE.Vector3, broken: boolean, size: number): void;
}
type GlassEvent = Extract<SimEvent, { e: 'glass' }>;

export class MapGlass {
  readonly group = new THREE.Group();
  private readonly shards: Shards;
  private readonly planes: PanePlane[];
  private readonly attr: THREE.BufferAttribute | null = null;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat = paneMaterial();
  /** gezeigter Zustand je Scheibe und ob der Bruch schon Scherben warf */
  readonly state: PaneState[];
  private readonly burstAt: number[];
  /** Zeitpunkt der letzten Meldung je Scheibe, -1 = noch keine in dieser Runde */
  private readonly told: number[];
  /** Fenster der Hauswände, nach Feldern von 4 m sortiert */
  private readonly walls = new Map<number, FacadePane[]>();
  private readonly hits = new Map<FacadePane, number>();
  /** Brüche, die noch auf ihren Auftritt warten (Druckwelle: wenige je Bild) */
  private readonly queue: (() => void)[] = [];

  constructor(
    map: MapDef,
    facades: FacadePane[],
    fronts: PanePlane[],
    private readonly world: CollisionWorld,
    private readonly hooks: GlassHooks,
    private readonly quality: 'low' | 'medium' | 'high',
  ) {
    this.group.name = 'glass';
    this.shards = new Shards(quality === 'low' ? 6 : 18);
    this.group.add(this.shards.group);
    this.planes = (map.panes ?? []).map(planeOf);
    this.state = this.planes.map(() => 0);
    this.burstAt = this.planes.map(() => -1);
    this.told = this.planes.map(() => -1);
    const drawn = [...this.planes, ...fronts];
    if (drawn.length) {
      const pos: number[] = [],
        nor: number[] = [],
        local: number[] = [],
        size: number[] = [],
        idx: number[] = [];
      drawn.forEach((p, i) => {
        for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
          pos.push(p.o.x + p.u.x * p.w * a, p.o.y + p.h * b, p.o.z + p.u.z * p.w * a);
          nor.push(p.n.x, 0, p.n.z);
          local.push(p.w * a, p.h * b);
          size.push(p.w, p.h);
        }
        idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
      });
      this.geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      this.geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      this.geo.setAttribute('local', new THREE.Float32BufferAttribute(local, 2));
      this.geo.setAttribute('psize', new THREE.Float32BufferAttribute(size, 2));
      this.attr = new THREE.BufferAttribute(new Float32Array(drawn.length * 16), 4).setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute('pane', this.attr);
      this.geo.setIndex(idx);
      const mesh = new THREE.Mesh(this.geo, this.mat);
      mesh.name = 'panes';
      mesh.renderOrder = 2;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
    const own = fronts.map((plane, i): FacadePane => ({ plane, attr: this.attr!, start: (this.planes.length + i) * 4 }));
    for (const f of [...facades, ...own]) {
      const k = this.key(f.plane.o.x + f.plane.u.x * f.plane.w * 0.5, f.plane.o.z + f.plane.u.z * f.plane.w * 0.5);
      const l = this.walls.get(k);
      if (l) l.push(f);
      else this.walls.set(k, [f]);
    }
  }
  private key(x: number, z: number) {
    return Math.floor(x / 4 + 512) * 1024 + Math.floor(z / 4 + 512);
  }
  private wallsNear(p: Vec3, r: number): FacadePane[] {
    const out: FacadePane[] = [];
    const k = Math.ceil(r / 4);
    for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) out.push(...(this.walls.get(this.key(p.x + i * 4, p.z + j * 4)) ?? []));
    return out;
  }

  /** Meldung des Servers: Scheibe springt oder bricht */
  event(e: GlassEvent, now: number) {
    const p = this.planes[e.i];
    if (!p || !this.attr) return;
    const [u, v] = onPane(p, e);
    const at = new THREE.Vector3(e.x, e.y, e.z);
    const dir = { x: e.d[0], y: e.d[1], z: e.d[2] };
    const back = new THREE.Vector3(-dir.x, 0, -dir.z);
    if (back.lengthSq() < 0.01) back.copy(p.n);
    this.queueOrNow(() => {
      if (e.s === 2 && this.burstAt[e.i] >= 0) return;
      const first = this.told[e.i] < 0;
      this.told[e.i] = now;
      if (e.s === 1 && !first) return void this.hooks.hit(at, back.normalize(), false, p.w * p.h);
      this.state[e.i] = e.s;
      setPane(this.attr!, e.i * 4, e.s, u, v, (e.i * 0.37) % 1);
      this.hooks.hit(at, back.normalize(), e.s === 2, p.w * p.h);
      if (e.s !== 2) return;
      this.burstAt[e.i] = now;
      this.shards.burst(p, u, v, dir, now, this.world, false, this.quality === 'low');
    });
  }

  /** Zustand aus dem Snapshot (Beitritt mitten in der Runde, neue Runde). Ohne Scherben */
  sync(code: string | undefined, now: number) {
    if (!this.attr) return;
    for (let i = 0; i < this.planes.length; i++) {
      const s = decodePane(code, i);
      // Meldungen kommen teils vor dem Snapshot, der sie enthält
      if (s === this.state[i] || (s < this.state[i] && now - this.told[i] < 0.4)) continue;
      if (s === 0) this.burstAt[i] = this.told[i] = -1;
      const p = this.planes[i];
      this.state[i] = s;
      setPane(this.attr, i * 4, s, p.w / 2, p.h / 2, (i * 0.37) % 1);
    }
  }

  /** Einschlag auf einer Hauswand: true, wenn dort ein Fenster ist (Glas statt Putz) */
  wallHit(at: Vec3, normal: Vec3, now: number): boolean {
    for (const f of this.wallsNear(at, 1)) {
      const p = f.plane;
      if (p.n.x * normal.x + p.n.z * normal.z < 0.9) continue;
      const dx = at.x - p.o.x,
        dy = at.y - p.o.y,
        dz = at.z - p.o.z,
        a = dx * p.u.x + dz * p.u.z,
        off = dx * p.n.x + dz * p.n.z;
      if (Math.abs(off) > 0.09 || a < 0 || a > p.w || dy < 0 || dy > p.h) continue;
      const n = this.hits.get(f) ?? 0;
      // Offenes Fenster: die Kugel schlägt im Zimmer ein
      if (n >= 2) return true;
      this.hits.set(f, n + 1);
      const pos = new THREE.Vector3(at.x, at.y, at.z).addScaledVector(p.n, 0.02);
      if (n === 0) {
        setPane(f.attr, f.start, 1, a, dy, (f.start * 0.013) % 1);
        this.hooks.hit(pos, p.n, false, p.w * p.h);
      } else this.breakWall(f, a, dy, now, pos);
      return true;
    }
    return false;
  }

  private breakWall(f: FacadePane, u: number, v: number, now: number, at: THREE.Vector3) {
    this.hits.set(f, 2);
    setPane(f.attr, f.start, 2, u, v, (f.start * 0.013) % 1);
    this.hooks.hit(at, f.plane.n, true, f.plane.w * f.plane.h);
    this.shards.burst(f.plane, u, v, { x: 0, y: 0, z: 0 }, now, this.world, true, this.quality === 'low');
  }

  /** Druckwelle: Fenster der Hauswände in Reichweite (Scheiben mit Spielregeln meldet der Server) */
  blast(c: Vec3, range: number, now: () => number, walls = true) {
    const list = this.wallsNear(c, range)
      .filter((f) => (this.hits.get(f) ?? 0) < 2)
      .map((f) => {
        const p = f.plane,
          [u, v] = onPane(p, c);
        const at = new THREE.Vector3(p.o.x + p.u.x * u, p.o.y + v, p.o.z + p.u.z * u).addScaledVector(p.n, 0.05);
        const front = (c.x - p.o.x) * p.n.x + (c.z - p.o.z) * p.n.z;
        return { f, u, v, at, front, d: Math.hypot(at.x - c.x, at.y - c.y, at.z - c.z) };
      })
      .filter((x) => x.d < range && (!walls || (x.front > 0 && this.world.lineOfSight(c, x.at))))
      .sort((a, b) => a.d - b.d)
      .slice(0, 40);
    // Schall ist schneller als das Auge: von innen nach außen, wenige je Bild
    for (const x of list) this.queue.push(() => (this.hits.get(x.f) ?? 0) < 2 && this.breakWall(x.f, x.u, x.v, now(), x.at));
  }
  private queueOrNow(f: () => void) {
    if (this.queue.length) this.queue.push(f);
    else f();
  }

  /** Neue Runde: Fenster wieder heil, Scherben weg */
  reset() {
    for (const f of this.hits.keys()) setPane(f.attr, f.start, 0, 0, 0, 0);
    this.hits.clear();
    this.queue.length = 0;
    this.shards.clear();
  }

  underfoot(p: Vec3, now: number) {
    return this.shards.underfoot(p, now);
  }

  update(now: number) {
    for (let i = 0; i < 3 && this.queue.length; i++) this.queue.shift()!();
    this.shards.update(now);
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.shards.dispose();
  }
}
