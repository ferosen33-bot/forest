import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLOOR, PIER, WHEEL, wheelAngle } from '@strike/shared';
import { AMBIENT_TIME } from '../ambient';
import { STEADY_GLOW } from '../blending';
import type { Ink } from '../hubInk';
import { PlaceKit } from '../placeKit';
import type { Bulb, Low, Paint } from './lowtideBuild';
import { letters } from './lowtideScene';
import { HEADS, wheelBoat, wheelRim } from './lunaBuild';

/**
 * Was sich auf LUNA PIER bewegt: Rad und Boote (ein Skelett mit einem Knochen je Boot, damit alles in wenigen Draw Calls
 * bleibt), die Lichtmuster am Rad, die Tanzfläche und die Scheinwerfer darüber.
 */
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class LunaScene {
  readonly group = new THREE.Group();
  private trash: { dispose(): void }[] = [];
  /** 0 = das Rad, danach die Boote */
  private bones: THREE.Bone[] = [];
  private skeleton: THREE.Skeleton;
  private paint: Paint[][] = [];
  private turn = { value: 0 };
  private boats = { value: Array.from({ length: WHEEL.n }, () => new THREE.Vector3()) };
  private heads: { o: THREE.Object3D; i: number }[] = [];
  private beams: THREE.Mesh[] = [];

  constructor(
    base: PlaceKit,
    ink: Ink,
    private lamp: { value: number },
    private now: () => number,
  ) {
    this.group.name = 'luna';
    this.group.position.set(WHEEL.x, WHEEL.y + WHEEL.hub, WHEEL.z);
    this.group.rotation.y = WHEEL.yaw;
    for (let i = 0; i <= WHEEL.n; i++) {
      const b = new THREE.Bone();
      this.bones.push(b);
      this.group.add(b);
    }
    this.skeleton = new THREE.Skeleton(this.bones, this.bones.map(() => new THREE.Matrix4()));
    this.trash.push(this.skeleton);

    const parts = new Map<THREE.Material, { geo: THREE.BufferGeometry[]; bone: number[]; like: THREE.Mesh }>(),
      bulbs: Bulb[][] = [];
    let rim: ReturnType<typeof wheelRim> = [];
    for (let i = 0; i <= WHEEL.n; i++) {
      const k = new PlaceKit(base.theme, base.quality, base.detail),
        c: Low = { k, ink, at: new THREE.Matrix4(), paint: [], bulbs: [], ground: () => 0 };
      k.own = base.own;
      k.place(0, 0, 0);
      if (i) wheelBoat(c, i - 1);
      else rim = wheelRim(k);
      for (const m of (k.build()?.group.children ?? []) as THREE.Mesh[]) {
        const mat = m.material as THREE.Material;
        let s = parts.get(mat);
        if (!s) parts.set(mat, (s = { geo: [], bone: [], like: m }));
        s.geo.push(m.geometry);
        s.bone.push(i);
      }
      this.paint.push(c.paint);
      bulbs.push(c.bulbs);
    }
    for (const [mat, s] of parts) {
      // eigene Fassung: dasselbe Material an festen und bewegten Netzen müsste three in jedem Bild umstellen
      const m = mat.clone();
      m.onBeforeCompile = mat.onBeforeCompile;
      m.customProgramCacheKey = mat.customProgramCacheKey;
      m.defines = { ...m.defines, MOVING_NEAR: '' };
      this.trash.push(m);
      this.skin(s.geo, s.bone, m, s.like);
    }
    this.lights(rim, bulbs);
    this.floor();
    this.spots();
    this.animate(0);
  }

  /** Teile verschiedener Knochen zu einem Netz */
  private skin(geo: THREE.BufferGeometry[], bone: number[], mat: THREE.Material, like?: THREE.Mesh) {
    for (const [i, g] of geo.entries()) {
      const n = g.getAttribute('position').count,
        w = new Float32Array(n * 4);
      for (let v = 0; v < n; v++) w[v * 4] = 1;
      g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(n * 4).map((_, v) => (v % 4 ? 0 : bone[i])), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    }
    const all = mergeGeometries(geo)!,
      m = new THREE.SkinnedMesh(all, mat);
    for (const g of geo) g.dispose();
    m.bind(this.skeleton, new THREE.Matrix4());
    m.boundingSphere = all.boundingSphere = new THREE.Sphere(V(0, -1, 0), WHEEL.r + 3.5);
    m.name = `brushes:luna:${like?.name ?? 'paint'}`;
    m.castShadow = like?.castShadow ?? false;
    m.receiveShadow = like?.receiveShadow ?? true;
    m.renderOrder = like?.renderOrder ?? 1;
    m.userData.dynamic = true;
    this.trash.push(all);
    this.group.add(m);
  }

  /** Namen der Boote, mit derselben Farbe wie die übrige Beschriftung */
  letter(mat: THREE.Material) {
    const at = this.paint.flatMap((p, i) => (p.length ? [i] : []));
    this.skin(at.map((i) => letters(this.paint[i])), at, mat);
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material, name: string, order: number, to: THREE.Object3D = this.group) {
    const o = new THREE.Mesh(g, m);
    o.name = `brushes:luna:${name}`;
    o.renderOrder = order;
    o.userData.noShadow = true;
    this.trash.push(g, m);
    to.add(o);
    return o;
  }

  /** Birnen am Kranz und an den Speichen; alle zwölf Sekunden ein anderes Muster. Dazu die Laternen in den Booten. */
  private lights(rim: ReturnType<typeof wheelRim>, bulbs: Bulb[][]) {
    const boat = bulbs.flatMap((l, i) => l.map((b) => ({ b, i: i - 1 }))),
      n = rim.length + boat.length,
      at = new Float32Array(n * 4),
      inf = new Float32Array(n * 3);
    rim.forEach((l, i) => {
      at.set([l.p.x, l.p.y, l.p.z, -1], i * 4);
      inf.set([l.a / (Math.PI * 2), l.q, 0.55], i * 3);
    });
    boat.forEach(({ b, i }, j) => {
      at.set([b.p.x, b.p.y, b.p.z, i], (rim.length + j) * 4);
      inf.set([0, 0, b.halo], (rim.length + j) * 3);
    });
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('at', new THREE.InstancedBufferAttribute(at, 4));
    g.setAttribute('inf', new THREE.InstancedBufferAttribute(inf, 3));
    g.instanceCount = n;
    g.boundingSphere = new THREE.Sphere(V(0, 0, 0), WHEEL.r + 4);
    const m = new THREE.ShaderMaterial({
      name: 'lunaBulbs',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uK: this.lamp, uT: AMBIENT_TIME, uTurn: this.turn, uBoat: this.boats },
      vertexShader: /* glsl */ `attribute vec4 at; attribute vec3 inf;
uniform float uK, uT, uTurn; uniform vec3 uBoat[${WHEEL.n}];
varying vec2 vP; varying vec3 vC;
const vec3 WARM = vec3(1.0, 0.56, 0.2), CORAL = vec3(1.0, 0.2, 0.09), SEA = vec3(0.12, 0.8, 0.78), GOLD = vec3(1.0, 0.72, 0.32);
// a = Winkel 0 … 1, q = Abstand von der Nabe 0 … 1
vec3 show(int i, float a, float q, float t) {
  if (i == 0) return WARM * (0.75 + 0.25 * sin(a * 6.283 * 6.0 + t * 1.2));
  if (i == 1) { float w = fract(q * 1.6 - t * 0.55); return mix(CORAL, GOLD, q) * (0.12 + 1.15 * w * w * w); }
  if (i == 2) { float w = fract(a * 3.0 + q * 0.7 - t * 0.28); return mix(SEA, WARM, smoothstep(0.25, 0.8, w)) * (0.25 + 0.95 * smoothstep(0.0, 0.5, w) * (1.0 - smoothstep(0.75, 1.0, w))); }
  if (i == 3) { float w = step(0.5, fract(a * 6.0 + floor(t * 1.5) * 0.5)); return mix(CORAL, GOLD, w) * (0.45 + 0.65 * w); }
  // Funkwelle: läuft von der Nabe nach außen und reißt ab
  float w = abs(q - fract(t * 0.36) * 1.5 + 0.1);
  return mix(GOLD, SEA, q) * (0.1 + 1.5 * exp(-w * w * 90.0));
}
void main() {
  vec3 p = at.xyz, col = WARM;
  if (at.w < -0.5) {
    float s = sin(uTurn), c = cos(uTurn);
    p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    float n = uT / 12.0, f = smoothstep(0.86, 1.0, fract(n));
    col = mix(show(int(mod(n, 5.0)), inf.x, inf.y, uT), show(int(mod(n + 1.0, 5.0)), inf.x, inf.y, uT), f);
  } else p += uBoat[int(at.w + 0.5)];
  vec4 q = modelViewMatrix * vec4(p, 1.0);
  float d = length(q.xyz);
  q.xyz *= 1.0 - min(0.5, inf.z * 0.45 / max(d, 0.5));
  // aus der Ferne bleibt jede Birne ein Punkt statt zu verschwinden
  float s = inf.z * (0.62 + 0.017 * d);
  vP = position.xy;
  vC = col * uK * 0.95 / (1.0 + d * 0.006);
  gl_Position = uK < 0.01 ? vec4(0.0, 0.0, 10.0, 1.0) : projectionMatrix * (q + vec4(position.xy * s, 0.0, 0.0));
}`,
      fragmentShader: /* glsl */ `varying vec2 vP; varying vec3 vC;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float f = 1.0 - r;
  gl_FragColor = vec4(vC + vec3(0.5) * dot(vC, vec3(0.4)) * exp(-r * r * 50.0), f * f * f * 0.7 + 1.1 * exp(-r * r * 60.0));
}`,
    });
    this.add(g, m, 'bulbs', 4);
  }

  /** Glasfliesen im Boden, die im Takt leuchten, dazu die Lichtpunkte der Spiegelkugel */
  private floor() {
    const w = FLOOR.half * 2 - 0.2,
      g = new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2),
      m = new THREE.ShaderMaterial({
        name: 'lunaFloor',
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        ...STEADY_GLOW,
        uniforms: { uK: this.lamp, uT: AMBIENT_TIME },
        vertexShader: /* glsl */ `varying vec2 vUv; varying vec3 vW;
void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: /* glsl */ `uniform float uK, uT; varying vec2 vUv; varying vec3 vW;
float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
vec3 hue(float t) {
  t = fract(t) * 4.0;
  vec3 a = vec3(1.0, 0.16, 0.2), b = vec3(1.0, 0.5, 0.08), c = vec3(0.05, 0.62, 0.8), d = vec3(0.42, 0.16, 0.95);
  return t < 1.0 ? mix(a, b, t) : t < 2.0 ? mix(b, c, t - 1.0) : t < 3.0 ? mix(c, d, t - 2.0) : mix(d, a, t - 3.0);
}
void main() {
  vec2 g = vUv * 8.0, id = floor(g), f = fract(g) - 0.5;
  // 112 Schläge in der Minute
  float beat = uT * 1.8667, n = floor(beat), k = fract(beat), hit = exp(-k * 4.5);
  vec2 q = id - 3.5;
  float r = length(q), mode = mod(floor(beat / 32.0), 4.0), on;
  if (mode < 0.5) on = step(0.58, h(id + n)) ;
  else if (mode < 1.5) on = smoothstep(1.1, 0.0, abs(r - mod(beat, 8.0) * 0.8));
  else if (mode < 2.5) on = step(0.5, fract((id.x + id.y + n) * 0.5 + 0.01));
  else on = smoothstep(0.9, 0.1, abs(mod(id.x + n, 8.0) - 3.5) - 0.4) + smoothstep(0.9, 0.1, abs(mod(id.y - n, 8.0) - 3.5) - 0.4);
  vec3 c = hue(h(id * 0.37) * 0.35 + beat * 0.021 + r * 0.05) * (0.09 + min(on, 1.2) * (0.35 + 0.9 * hit));
  // Fliese: matter Rand, Glühbirne in der Mitte zu ahnen
  float e = max(abs(f.x), abs(f.y)), tile = 1.0 - smoothstep(0.44, 0.47, e);
  c *= tile * (0.65 + 0.6 * exp(-dot(f, f) * 9.0));
  // Spiegelkugel: Punkte wandern im Kreis über alles
  vec2 p = (vUv - 0.5) * 8.2;
  float a = atan(p.y, p.x) + uT * 0.22, l = length(p);
  vec2 s = vec2(a * 5.0, atan(l, 3.9) * 9.0), si = floor(s), sf = fract(s) - 0.5 - 0.25 * (vec2(h(si), h(si + 7.0)) - 0.5);
  c += vec3(1.0, 0.93, 0.82) * 0.55 * smoothstep(0.22, 0.1, length(sf)) * step(0.5, h(si + 3.0)) * smoothstep(0.5, 1.6, l);
  float d = distance(cameraPosition, vW);
  gl_FragColor = vec4(c * uK * 1.25, 1.0);
}`,
      });
    const o = this.add(g, m, 'floor', 2, new THREE.Group());
    o.position.set(FLOOR.x, FLOOR.y + 0.003, FLOOR.z);
    this.world(o);
  }

  /** Teile, die nicht am Rad hängen: Lage in der Welt statt um die Nabe */
  private world(o: THREE.Object3D) {
    this.group.updateMatrix();
    o.updateMatrix();
    o.applyMatrix4(this.group.matrix.clone().invert());
    this.group.add(o);
  }

  /** Köpfe unter der Traverse mit sichtbarem Strahl */
  private spots() {
    const cone = new THREE.CylinderGeometry(0.07, 0.95, 8, 28, 1, true).translate(0, -4, 0),
      head = new THREE.CylinderGeometry(0.1, 0.12, 0.3, 18).translate(0, -0.02, 0);
    this.trash.push(cone, head);
    const dark = new THREE.MeshStandardMaterial({ name: 'lunaHead', color: 0x1a1c1e, roughness: 0.5, metalness: 0.4 });
    this.trash.push(dark);
    HEADS.forEach(([x, z, color], i) => {
      const o = new THREE.Group(),
        m = new THREE.ShaderMaterial({
          name: 'lunaBeam',
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: { uK: this.lamp, uC: { value: new THREE.Color(color) }, uHit: { value: 1 } },
          vertexShader: /* glsl */ `varying float vT; varying vec3 vN, vV;
void main() { vT = uv.y; vec4 q = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -q.xyz; gl_Position = projectionMatrix * q; }`,
          fragmentShader: /* glsl */ `uniform float uK, uHit; uniform vec3 uC; varying float vT; varying vec3 vN, vV;
void main() {
  // zur Mitte dicht, am Rand weich; nach unten verliert er sich
  float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
  gl_FragColor = vec4(uC, uK * uHit * edge * (0.015 + 0.2 * pow(vT, 2.6)));
}`,
        });
      this.trash.push(m);
      const h = new THREE.Mesh(head, dark),
        b = new THREE.Mesh(cone, m);
      h.userData.dynamic = b.userData.dynamic = b.userData.noShadow = true;
      h.name = b.name = 'brushes:luna:head';
      b.renderOrder = 5;
      o.add(h, b);
      o.position.set(x, PIER + 5 - 0.72, z);
      this.world(o);
      this.heads.push({ o, i });
      this.beams.push(b);
    });
  }

  animate = (t: number) => {
    const a = wheelAngle(this.now());
    this.turn.value = a;
    this.bones[0].rotation.z = a;
    for (let i = 0; i < WHEEL.n; i++) {
      const q = (i / WHEEL.n) * Math.PI * 2 + a,
        b = this.bones[i + 1];
      b.position.set(Math.sin(q) * WHEEL.r, -Math.cos(q) * WHEEL.r, 0);
      // jedes Boot schaukelt für sich, oben im Wind etwas mehr
      b.rotation.z = Math.sin(t * 0.83 + i * 2.4) * (0.012 + 0.012 * (1 - Math.cos(q)));
      b.rotation.x = Math.sin(t * 0.61 + i * 1.3) * 0.01;
      this.boats.value[i].copy(b.position);
    }
    const k = this.lamp.value;
    for (const { o, i } of this.heads) {
      o.rotation.set(0, 0, 0);
      const in_ = i < 4 ? -1 : 1;
      o.rotateY(-WHEEL.yaw);
      o.rotateX(in_ * (0.55 + 0.4 * Math.sin(t * 0.7 + i * 0.9)));
      o.rotateZ(0.55 * Math.sin(t * 0.53 + i * 1.7));
    }
    for (const b of this.beams) b.visible = k > 0.05;
  };

  dispose() {
    for (const t of this.trash) t.dispose();
    this.trash = [];
  }
}
