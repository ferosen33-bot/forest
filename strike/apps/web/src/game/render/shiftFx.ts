import * as THREE from 'three';
import { ARM, ARM_OUT, GAME, SHIFT, type FxKind, type MapDef, type ShiftInfo, type ShiftSnap, type Vec3 } from '@strike/shared';
import type { Effects } from './effects';
import { STEADY_GLOW } from './blending';
import type { PlaceKit } from './placeKit';
import type { RigScene } from './rigScene';
import { ShiftArms, sacMaterial, sacTime } from './shiftArms';
import { cloudNoise } from './stormSky';
import { buildHeli } from './vehicles';

/**
 * LETZTE SCHICHT: alles, was der Modus auf der Bohrinsel bewegt – Fangarme (shiftArms.ts), Säure, angekündigte Blitze und
 * Schläge, Ketten- und Drohnenschüsse, Zustand der Schränke und des Einsatzes, Drohne, Hubschrauber. Der Stand kommt aus
 * dem Snapshot (`sf`) und den `fx`-Ereignissen, gerechnet wird hier nur die Darstellung.
 */

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const RED = new THREE.Color(1, 0.035, 0.012),
  ACID = new THREE.Color(0.42, 1, 0.1),
  VOLT = new THREE.Color(0.35, 0.75, 1),
  FIRE = new THREE.Color(1, 0.42, 0.08),
  AMBER = new THREE.Color(1, 0.62, 0.14),
  GREEN = new THREE.Color(0.2, 1, 0.45);
const RARE = [new THREE.Color(0.75, 0.85, 0.95), new THREE.Color(0.35, 0.65, 1), new THREE.Color(1, 0.72, 0.2)];

/** Art einer Bodenmarke (Shader unten) */
const MARK = { circle: 0, strip: 1, pool: 2, ring: 3, spot: 4 } as const;
const MARKS = 48;

/** Alle Zeichen auf dem Boden in einem Zeichenaufruf */
class Marks {
  readonly mesh: THREE.InstancedMesh;
  private fx: THREE.InstancedBufferAttribute;
  private n = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = V(0, 1, 0);

  constructor() {
    const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(MARKS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('fx', this.fx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: sacTime, tNoise: { value: cloudNoise() } },
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `attribute vec4 fx; varying vec4 vFx; varying vec2 vP; varying vec3 vC, vW;
void main() { vFx = fx; vP = vec2(position.x, position.z); vC = instanceColor; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `uniform float uTime; uniform sampler2D tNoise; varying vec4 vFx; varying vec2 vP; varying vec3 vC, vW;
void main() {
  float kind = vFx.x, k = vFx.y, asp = vFx.z, seed = vFx.w, r = length(vP);
  vec3 c = vec3(0.0); float a = 0.0;
  float aa = fwidth(r) * 1.5;
  if (kind < 0.5) {
    // Kreis: Rand, Schraffur, füllt sich bis zum Einschlag
    if (r > 1.0) discard;
    float rim = smoothstep(0.90 - aa, 0.94, r) * smoothstep(1.0, 1.0 - aa, r);
    float fill = smoothstep(k + aa, k - aa, r);
    float hatch = smoothstep(0.42, 0.5, abs(fract((vW.x + vW.z) * 1.1 - uTime * 0.6) - 0.5) + 0.12);
    float edge = smoothstep(0.025, 0.0, abs(r - k));
    c = vC * (rim * 0.95 + fill * 0.07 + hatch * 0.05 + edge * 0.6) * (0.75 + 0.25 * sin(uTime * 18.0));
    a = 0.12 + 0.3 * fill + 0.4 * rim;
  } else if (kind < 1.5) {
    // Streifen: Pfeile laufen in Schlagrichtung, füllt sich vom Fuß her (−z ist vorn)
    float along = 0.5 - vP.y * 0.5, side = abs(vP.x), m = along * asp;
    float rim = smoothstep(0.88, 0.93, side);
    float arrow = step(0.5, fract(m * 0.8 - side * 0.55 - uTime * 2.2));
    float fill = smoothstep(k + 0.03, k - 0.03, along);
    float ends = smoothstep(0.0, 0.04, along) * smoothstep(1.0, 0.9, along);
    c = vC * (rim * 0.9 + arrow * 0.16 + fill * 0.08) * ends * (0.75 + 0.25 * sin(uTime * 18.0));
    a = ends * (0.12 + 0.3 * fill + 0.4 * rim);
  } else if (kind < 2.5) {
    // Säure: ausgefranster Rand, Blasen, heller Kern
    vec2 q = vP * 0.7 + seed;
    float n = texture2D(tNoise, q * 0.5 + uTime * 0.012).g, n2 = texture2D(tNoise, q * 1.7 - uTime * 0.03).g;
    float edge = 0.78 + (n - 0.5) * 0.55;
    float in1 = smoothstep(edge, edge - 0.12, r) * smoothstep(0.0, 0.18, k);
    if (in1 < 0.01) discard;
    float bub = smoothstep(0.66, 0.72, texture2D(tNoise, q * 3.1 + vec2(0.0, uTime * 0.05)).g);
    float lip = smoothstep(0.22, 0.0, abs(r - edge + 0.10));
    c = vC * (0.10 + 0.55 * lip + 0.35 * smoothstep(0.45, 0.75, n2) + 1.3 * bub) * in1;
    a = 0.78 * in1;
  } else if (kind < 3.5) {
    // Druckwelle: läuft nach außen und verblasst
    float w = smoothstep(0.09, 0.0, abs(r - k)) * (1.0 - k) * smoothstep(1.0, 0.92, r);
    float n = texture2D(tNoise, vW.xz * 0.4).g;
    c = vC * w * (0.25 + 1.3 * n * n);
  } else {
    // Einsatzstelle: ruhig atmender Ring
    float wv = fract(uTime * 0.55);
    float wd = 0.09 * asp;
    float ring = smoothstep(wd, wd * 0.3, abs(r - 0.86)) + smoothstep(wd * 1.3, 0.0, abs(r - wv * 0.86)) * (1.0 - wv) * 0.7;
    c = vC * ring * k * 1.8;
  }
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, MARKS);
    this.mesh.setColorAt(0, RED);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'shift:zeichen';
    this.mesh.userData.dynamic = true;
  }
  begin() {
    this.n = 0;
  }
  add(kind: number, x: number, y: number, z: number, hx: number, hz: number, yaw: number, k: number, color: THREE.Color, asp = 1, seed = 0) {
    if (this.n >= MARKS) return;
    this.m.compose(V(x, y + 0.035, z), this.q.setFromAxisAngle(this.up, yaw), V(hx, 1, hz));
    this.mesh.setMatrixAt(this.n, this.m);
    this.mesh.setColorAt(this.n, color);
    this.fx.setXYZW(this.n, kind, k, asp, seed);
    this.n++;
  }
  end() {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    this.mesh.instanceMatrix.needsUpdate = this.mesh.instanceColor!.needsUpdate = this.fx.needsUpdate = true;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

const SEGS = 18;
/** Gezackter Lichtbogen von a nach b, als Band zur Kamera gedreht; lebt nur Bruchteile einer Sekunde */
class Arcs {
  readonly group = new THREE.Group();
  private list: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; t: number; life: number }[] = [];
  private at = 0;

  constructor(n: number) {
    for (let i = 0; i < n; i++) {
      const g = new THREE.BufferGeometry(),
        idx: number[] = [],
        side = new Float32Array((SEGS + 1) * 2);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEGS + 1) * 6), 3).setUsage(THREE.DynamicDrawUsage));
      for (let j = 0; j <= SEGS; j++) {
        side[j * 2] = -1;
        side[j * 2 + 1] = 1;
        if (j < SEGS) idx.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
      }
      g.setAttribute('side', new THREE.BufferAttribute(side, 1));
      g.setIndex(idx);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uK: { value: 0 }, uCol: { value: VOLT.clone() } },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: 'attribute float side; varying float vS; void main() { vS = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform float uK; uniform vec3 uCol; varying float vS; void main() { float c = 1.0 - abs(vS); gl_FragColor = vec4((vec3(1.0) * pow(c, 5.0) * 9.0 + uCol * c * c * 2.4) * uK, c * uK); }',
      });
      const mesh = new THREE.Mesh(g, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 6;
      mesh.userData.dynamic = true;
      this.group.add(mesh);
      this.list.push({ mesh, mat, t: 1, life: 0.2 });
    }
  }
  shoot(a: THREE.Vector3, b: THREE.Vector3, eye: THREE.Vector3, color: THREE.Color, width = 0.09, life = 0.22, rough = 0.12) {
    const x = this.list[this.at++ % this.list.length],
      p = x.mesh.geometry.getAttribute('position') as THREE.BufferAttribute,
      dir = b.clone().sub(a),
      L = dir.length();
    if (L < 0.05) return;
    dir.divideScalar(L);
    const u = V(0, 1, 0).cross(dir);
    if (u.lengthSq() < 1e-3) u.set(1, 0, 0);
    u.normalize();
    const w = dir.clone().cross(u),
      c = V(),
      s = V();
    for (let j = 0; j <= SEGS; j++) {
      const k = j / SEGS,
        amp = Math.sin(k * Math.PI) ** 0.5 * L * rough;
      c.copy(a).addScaledVector(dir, k * L);
      if (rough) c.addScaledVector(u, (Math.random() - 0.5) * amp).addScaledVector(w, (Math.random() - 0.5) * amp);
      s.copy(eye).sub(c).cross(dir).normalize().multiplyScalar(width * (rough ? 0.6 + Math.random() * 0.7 : 1));
      p.setXYZ(j * 2, c.x - s.x, c.y - s.y, c.z - s.z);
      p.setXYZ(j * 2 + 1, c.x + s.x, c.y + s.y, c.z + s.z);
    }
    p.needsUpdate = true;
    x.mat.uniforms.uCol.value.copy(color);
    x.t = 0;
    x.life = life;
    x.mesh.visible = true;
  }
  update(dt: number) {
    for (const x of this.list) {
      if (!x.mesh.visible) continue;
      x.t += dt / x.life;
      x.mesh.visible = x.t < 1;
      x.mat.uniforms.uK.value = (1 - x.t) * (0.65 + 0.35 * Math.random());
    }
  }
  dispose() {
    for (const x of this.list) x.mesh.geometry.dispose(), x.mat.dispose();
  }
}

const GLOBS = 32;

export interface ShiftDeps {
  kit: () => PlaceKit;
  effects: () => Effects | null;
  rig: RigScene;
  /** Ton zu etwas, das der Snapshot ankündigt (kein eigenes Ereignis) */
  sound: (k: 'rise' | 'warn', p: Vec3) => void;
}

export class ShiftFx {
  readonly group = new THREE.Group();
  readonly arms: ShiftArms;
  private marks = new Marks();
  private arcs = new Arcs(14);
  private rings: { x: number; y: number; z: number; r: number; t: number; life: number; c: THREE.Color }[] = [];
  private globs: THREE.InstancedMesh;
  private globAt = new Map<number, { p: THREE.Vector3; to: THREE.Vector3; seen: number; puff: number }>();
  private leds: THREE.InstancedMesh;
  private beam: THREE.Mesh;
  private lamp = new THREE.PointLight(0xffffff, 0, 12, 2);
  private drone = new THREE.Group();
  private rotors: THREE.Object3D[] = [];
  private droneAt = V();
  private droneSeen = 0;
  private heli: THREE.Group;
  private heliSpin: (t: number, dt: number) => void;
  private cone: THREE.Mesh;
  private coneMat: THREE.ShaderMaterial;
  /** Lage des Hubschraubers (Ton); null = nicht da */
  heliAt: THREE.Vector3 | null = null;
  private heliGone = -1;
  private snap: ShiftSnap | undefined;
  private info: ShiftInfo | null = null;
  private gone = false;
  private own: { dispose(): void }[] = [];
  private spray = 0;
  private armFrom = new Map<number, number>();
  private boltAt = new Set<string>();
  private sea = -12;

  constructor(
    private map: MapDef,
    private deps: ShiftDeps,
  ) {
    const rig = map.rig!;
    this.group.name = 'shift';
    this.arms = new ShiftArms(rig);
    this.lamp.name = 'shift:licht';
    this.group.add(this.arms.group, this.marks.mesh, this.arcs.group, this.lamp);

    const gm = sacMaterial(0x8dff2a);
    this.globs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.2, 3), gm, GLOBS);
    this.globs.frustumCulled = false;
    this.globs.count = 0;
    this.globs.userData.dynamic = true;
    this.group.add(this.globs);
    this.own.push(this.globs.geometry, gm);

    // Lampen der Schränke: grün = voll, rot = benutzt
    this.leds = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.05, 0.03), new THREE.MeshBasicMaterial(), rig.lockers.length);
    this.leds.frustumCulled = false;
    this.leds.userData.dynamic = true;
    rig.lockers.forEach((l, i) => {
      this.leds.setMatrixAt(i, new THREE.Matrix4().makeRotationY(l.yaw).setPosition(l.pos.x + Math.sin(l.yaw) * 0.24, l.pos.y + 1.86, l.pos.z + Math.cos(l.yaw) * 0.24));
      this.leds.setColorAt(i, GREEN);
    });
    this.group.add(this.leds);
    this.own.push(this.leds.geometry, this.leds.material as THREE.Material);

    // Lichtsäule über dem laufenden Einsatz
    const bm = new THREE.ShaderMaterial({
      uniforms: { uTime: sacTime, uCol: { value: AMBER } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      ...STEADY_GLOW,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uTime; uniform vec3 uCol; varying vec2 vUv; void main() { float x = 1.0 - abs(vUv.x - 0.5) * 2.0; gl_FragColor = vec4(uCol * 1.4, x * x * (1.0 - vUv.y) * (0.32 + 0.12 * sin(uTime * 5.0 - vUv.y * 14.0))); }',
    });
    const bg = new THREE.PlaneGeometry(0.7, 9).translate(0, 4.5, 0);
    this.beam = new THREE.Mesh(bg, bm);
    const cross = new THREE.Mesh(bg, bm);
    cross.rotation.y = Math.PI / 2;
    this.beam.add(cross);
    this.beam.visible = false;
    this.beam.userData.dynamic = true;
    this.group.add(this.beam);
    this.own.push(bg, bm);

    this.buildDrone();

    // Hubschrauber: schwebt über dem Deck, eine Strickleiter hängt herab
    const { group, animate } = buildHeli((c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }), () => this.gone);
    this.heli = group;
    this.heliSpin = animate;
    this.heli.visible = false;
    const lk = deps.kit();
    lk.place(0, 0, 0);
    for (const s of [-1, 1]) lk.cyl('plain', s * 0.2, -5.2, 0, 0.018, 0.018, 5.6, 0xb8a888, 1, 6);
    for (let i = 0; i < 18; i++) lk.cyl('blech', 0, -5.1 + i * 0.3, 0, 0.02, 0.02, 0.42, 0xc8ccc8, 1, 8, 'x');
    const ladder = lk.build()!;
    ladder.group.position.set(1.35, 0.4, 0.2);
    ladder.group.name = 'leiter';
    this.heli.add(ladder.group);
    this.own.push(...ladder.geometries);
    this.coneMat = new THREE.ShaderMaterial({
      uniforms: { uTime: sacTime, tNoise: { value: cloudNoise() } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      ...STEADY_GLOW,
      vertexShader: 'varying float vY; varying vec3 vN, vW; void main() { vY = uv.y; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'uniform float uTime; uniform sampler2D tNoise; varying float vY; varying vec3 vN, vW; void main() { float f = abs(dot(normalize(vN), normalize(cameraPosition - vW))); float n = texture2D(tNoise, vW.xz * 0.11 + vec2(uTime * 0.3, vW.y * 0.2 + uTime * 0.7)).g; gl_FragColor = vec4(vec3(0.85, 0.93, 1.0) * 1.3, pow(f, 2.6) * vY * (0.08 + 0.6 * vY * vY * vY) * smoothstep(0.0, 0.35, vY) * (0.6 + 0.5 * n)); }',
    });
    const cg = new THREE.ConeGeometry(2.9, 15, 48, 6, true).translate(0, -7.5, 0);
    this.cone = new THREE.Mesh(cg, this.coneMat);
    this.cone.visible = false;
    this.cone.renderOrder = 4;
    this.cone.userData.dynamic = true;
    this.group.add(this.heli, this.cone);
    this.own.push(cg, this.coneMat);
  }

  private buildDrone() {
    const k = this.deps.kit();
    k.place(0, 0, 0);
    k.sphere('gloss', 0, 0, 0, 0.09, 0x23292d, 1, 3, 0.62);
    k.box('blech', 0, -0.045, 0, 0.13, 0.03, 0.2, 0xe08a1e);
    k.cyl('chrome', 0, -0.07, 0.11, 0.011, 0.011, 0.14, 0x8a9296, 1, 10, 'z');
    k.box('glow', 0, 0.012, 0.084, 0.05, 0.014, 0.01, [0.4, 1.9, 2.2], 1.6);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      k.box('blech', x * 0.075, 0.0, z * 0.075, 0.17, 0.014, 0.02, 0x3a4348, 1, [0, x * z > 0 ? -0.785 : 0.785, 0]);
      k.cyl('metal_dark', x * 0.135, 0.005, z * 0.135, 0.014, 0.014, 0.04, 0x99a1a6, 1, 10);
      k.add('blech', new THREE.TorusGeometry(0.078, 0.006, 6, 24).rotateX(Math.PI / 2).translate(x * 0.135, 0.03, z * 0.135), 0x2c3338);
    }
    const b = k.build()!;
    this.drone.add(b.group);
    this.own.push(...b.geometries);
    const rk = this.deps.kit();
    rk.place(0, 0, 0);
    rk.box('plain', 0, 0, 0, 0.14, 0.004, 0.012, 0x15181a);
    const r = rk.build()!;
    this.own.push(...r.geometries);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const m = r.group.clone();
      m.position.set(x * 0.135, 0.048, z * 0.135);
      this.drone.add(m);
      this.rotors.push(m);
    }
    this.drone.traverse((o) => (o.userData.dynamic = true));
    this.drone.visible = false;
    this.group.add(this.drone);
  }

  sync(sf: ShiftSnap | undefined, info: ShiftInfo | null) {
    this.snap = sf;
    this.info = info;
    if (!sf) return;
    // Säurebälle im Flug
    for (const [id, x, y, z] of sf.g ?? []) {
      const g = this.globAt.get(id);
      if (g) (g.to.set(x, y, z), (g.seen = 0));
      else this.globAt.set(id, { p: V(x, y, z), to: V(x, y, z), seen: 0, puff: 0 });
    }
    // Neu im Bild: Arm taucht auf, Blitz kündigt sich an
    for (const [site, ph, from] of sf.a ?? []) {
      if (ph === ARM.rise && this.armFrom.get(site) !== from) this.deps.sound('rise', { ...this.map.rig!.arms[site].pos, y: sf.s / 100 });
      this.armFrom.set(site, from);
    }
    const bolts = new Set((sf.b ?? []).map(([x, , z]) => `${x}:${z}`));
    for (const [x, y, z] of sf.b ?? []) if (!this.boltAt.has(`${x}:${z}`)) this.deps.sound('warn', { x, y, z });
    this.boltAt = bolts;
    const used = info?.used ?? 0;
    this.map.rig!.lockers.forEach((_, i) => this.leds.setColorAt(i, used & (1 << i) ? RED : GREEN));
    this.leds.instanceColor!.needsUpdate = true;
  }

  private ring(p: Vec3, r: number, c: THREE.Color, life = 0.55) {
    this.rings.push({ x: p.x, y: p.y, z: p.z, r, t: 0, life, c });
    if (this.rings.length > 12) this.rings.shift();
  }

  /** Sichtbare Wirkung eines Ereignisses; der Ton dazu steht in Game.ts */
  event(k: FxKind, a: [number, number, number], b: [number, number, number] | undefined, r: number, eye: THREE.Vector3) {
    const fx = this.deps.effects();
    if (!fx) return;
    const A = V(...a),
      B = b ? V(...b) : A;
    if (k === 'zap') {
      this.arcs.shoot(A, B, eye, VOLT);
      this.arcs.shoot(A, B, eye, VOLT, 0.05, 0.14, 0.2);
      fx.sparksAt(B, 6, 0, 3, 0);
    } else if (k === 'ric' || k === 'buddy') {
      this.arcs.shoot(A, B, eye, k === 'ric' ? AMBER : VOLT, k === 'ric' ? 0.03 : 0.022, 0.12, 0);
      fx.sparksAt(A, k === 'ric' ? 5 : 0, 0, 2.5, 0);
      if (k === 'buddy') {
        fx.muzzleFlash(A, 0.22, false);
        this.droneSeen = 3;
      }
    } else if (k === 'blast') {
      fx.explosion(A);
      this.ring(A, Math.max(2, r * 1.15), FIRE, 0.4);
    } else if (k === 'ring') {
      this.ring(A, Math.max(2, r), VOLT, 0.5);
      for (let i = 0; i < 10; i++) fx.puff({ x: A.x, y: A.y + 0.2, z: A.z }, { color: 0xb8c8d0, size: 0.9, life: 0.7, alpha: 0.28, rise: 0.4, spread: Math.max(2, r) * 0.8, drag: 2.4 });
    } else if (k === 'flare') {
      this.ring(A, Math.max(2, r), FIRE, 0.55);
      const n = 26;
      for (let i = 0; i < n; i++) {
        const w = (i / n) * Math.PI * 2;
        fx.puff({ x: A.x + Math.cos(w) * 0.6, y: A.y + 0.4, z: A.z + Math.sin(w) * 0.6 }, { color: i % 3 ? 0xff7a22 : 0xffc052, size: 0.7, life: 0.45, alpha: 0.75, rise: 0.9, spread: 0.3, vx: Math.cos(w) * r * 2.2, vz: Math.sin(w) * r * 2.2, drag: 2.2, glow: true });
      }
    } else if (k === 'bolt') {
      this.deps.rig.strike(A, 0.95, 0.34, 120);
      fx.explosionFlash(V(A.x, A.y + 0.6, A.z));
      this.ring(A, Math.max(2.4, r * 1.3), VOLT, 0.45);
      fx.chips(A, { n: 34, reach: 0.4, up: 6, speed: 6, size: 0.05, color: 0xbfe4ff, life: 0.7, glow: true });
      for (let i = 0; i < 6; i++) fx.puff(A, { color: 0x8a959c, size: 1.1, life: 1.4, alpha: 0.4, rise: 1.3, spread: 1.2 });
    } else if (k === 'spit') {
      for (let i = 0; i < 5; i++) fx.puff(A, { color: 0x86d82e, size: 0.28, life: 0.35, alpha: 0.6, rise: 0.4, spread: 0.7 });
    } else if (k === 'splat') {
      fx.chips(A, { n: 26, reach: 0.25, up: 3.4, speed: 3.2, size: 0.075, color: 0x9af03a, life: 0.6, glow: true });
      for (let i = 0; i < 5; i++) fx.puff(A, { color: 0x86d82e, size: 0.7, life: 0.8, alpha: 0.35, rise: 0.7, spread: 0.9 });
    } else if (k === 'slam') {
      this.ring(A, b ? 3.4 : Math.max(3, r), AMBER, 0.45);
      const n = b ? 14 : 18,
        d = B.clone().sub(A);
      for (let i = 0; i < n; i++) {
        const w = (i / n) * Math.PI * 2,
          p = b ? A.clone().addScaledVector(d, i / n) : A;
        fx.puff({ x: p.x, y: p.y + 0.2, z: p.z }, { color: 0xaeb8bc, size: 1.2, life: 0.9, alpha: 0.42, rise: 0.8, spread: 1.6, vx: b ? 0 : Math.cos(w) * 6, vz: b ? 0 : Math.sin(w) * 6, drag: 2.6 });
        if (i % 2 === 0) fx.chips(p, { n: 5, reach: 0.8, up: 4, speed: 3, size: 0.05, color: 0xdcecf2, life: 0.7 });
      }
    } else if (k === 'sever') {
      for (let i = 0; i < 3; i++) fx.blood(A, V((Math.random() - 0.5) * 2, 1, (Math.random() - 0.5) * 2).normalize(), true, true);
      fx.chips(A, { n: 60, reach: 0.9, up: 6, speed: 5, size: 0.11, color: 0x2b5a4a, life: 1.1 });
      fx.chips(A, { n: 24, reach: 0.6, up: 5, speed: 4, size: 0.07, color: 0xff7a2a, life: 0.8, glow: true });
      this.ring(A, 4, FIRE, 0.5);
    } else if (k === 'splash') {
      const n = Math.round(2 + r * 2);
      for (let i = 0; i < n; i++) fx.splash(V(A.x + (Math.random() - 0.5) * r, Math.max(this.sea, A.y - 0.5), A.z + (Math.random() - 0.5) * r), true);
      for (let i = 0; i < 8 * r; i++) fx.puff({ x: A.x, y: Math.max(this.sea, A.y), z: A.z }, { color: 0x74868f, size: 0.62 * Math.sqrt(r), life: 1.1, alpha: 0.3, rise: 3.4 * Math.sqrt(r), spread: 1.6 * r, gravity: 5, drag: 0.8 });
    } else if (k === 'climb') {
      fx.splash(V(A.x, A.y + 0.4, A.z), true);
      fx.sparksAt(V(A.x, A.y + 1, A.z), 4, 0, 2, 0);
    } else if (k === 'up') {
      const c = RARE[Math.max(0, Math.min(2, Math.round(r)))];
      this.ring(A, 1.8, c, 0.8);
      fx.chips(V(A.x, A.y + 0.2, A.z), { n: 20, reach: 0.5, up: 4.4, speed: 0.7, size: 0.035, color: c.getHex(), life: 1.1, glow: true });
    } else if (k === 'roar') {
      for (let i = 0; i < 6; i++) fx.puff({ x: A.x, y: A.y + 2, z: A.z }, { color: 0xc8d2d6, size: 1, life: 0.6, alpha: 0.2, rise: 0.4, spread: 3 });
    }
  }

  /**
   * Ein Bild weiter. `tick` = Zeit des Servers, `me` = eigener Kopf (Drohne), `boss` = Lage des Vorarbeiters im Bild.
   */
  update(dt: number, now: number, tick: number, me: { eye: THREE.Vector3; yaw: number; drone: boolean }, boss: THREE.Vector3 | null, ended: boolean) {
    sacTime.value = now;
    const s = this.snap,
      rig = this.map.rig!,
      fx = this.deps.effects();
    this.arcs.update(dt);
    // ---- Meer
    if (s) this.sea += (s.s / 100 - this.sea) * Math.min(1, dt * 1.2);
    this.deps.rig.sea.set(s ? this.sea : -12, false);
    // ---- Fangarme
    this.arms.update(s?.a, this.sea, tick, dt);
    const M = this.marks;
    M.begin();
    let light: { p: THREE.Vector3; c: THREE.Color; k: number } | null = null;
    const shine = (p: THREE.Vector3, c: THREE.Color, k: number) => {
      if (!light || p.distanceToSquared(me.eye) / k < light.p.distanceToSquared(me.eye) / light.k) light = { p, c, k };
    };
    this.spray -= dt;
    const wet = this.spray <= 0;
    if (wet) this.spray = 0.09;
    for (const a of this.arms.spots) {
      shine(a.weak, FIRE, 0.7 + 2 * a.open);
      if (!wet || !fx) continue;
      // Wo der Arm durch das Wasser stößt, schäumt es; von der Haut rinnt es
      const cut = a.line.find((p) => p.y > this.sea) ?? a.foot;
      fx.puff({ x: cut.x, y: this.sea + 0.2, z: cut.z }, { color: 0x74868f, size: 0.7, life: 0.9, alpha: 0.26, rise: 1.8, spread: 2.2, gravity: 3 });
      const q = a.line[4 + Math.floor(Math.random() * (a.line.length - 5))];
      if (q.y > this.sea) fx.chips(q, { n: 3, reach: 0.4, up: 0.2, speed: 0.6, size: 0.03, color: 0xbcd4dc, life: 0.9 });
    }
    for (const [site, ph, from, yaw, len, , deck] of s?.a ?? []) {
      if (ph !== ARM.wind) continue;
      const f = rig.arms[site].pos,
        k = Math.min(1, (tick - from) / GAME.tickRate / SHIFT.deep.wind),
        L = len + 0.6,
        d = ARM_OUT + L / 2;
      M.add(MARK.strip, f.x - Math.sin(yaw) * d, deck, f.z - Math.cos(yaw) * d, SHIFT.deep.half, L / 2, yaw, k, RED, L);
    }
    // ---- Vorarbeiter
    if (boss && s?.k) M.add(MARK.circle, s.k[0], boss.y, s.k[1], SHIFT.brute.slamR, SHIFT.brute.slamR, 0, 1 - s.k[2] / SHIFT.brute.slamWind, RED);
    if (boss && s?.c) {
      const L = SHIFT.brute.charge * SHIFT.brute.chargeTime;
      M.add(MARK.strip, s.c[0] - (Math.sin(s.c[2]) * L) / 2, boss.y, s.c[1] - (Math.cos(s.c[2]) * L) / 2, 1.2, L / 2, s.c[2], 1 - s.c[3] / SHIFT.brute.chargeWind, RED, L);
    }
    // ---- Blitze mit Ansage, Pfützen
    for (const [x, y, z, rest] of s?.b ?? []) M.add(MARK.circle, x, y, z, SHIFT.bolt.r, SHIFT.bolt.r, 0, 1 - rest / SHIFT.bolt.warn, VOLT);
    for (const [id, x, y, z, rest] of s?.p ?? []) {
      M.add(MARK.pool, x, y, z, SHIFT.spit.pool * 1.12, SHIFT.spit.pool * 1.12, id * 2.4, Math.min(1, rest), ACID, 1, (id * 0.37) % 1);
      shine(V(x, y + 0.5, z), ACID, 0.5 * Math.min(1, rest));
      if (wet && fx && Math.random() < 0.18) fx.puff({ x: x + (Math.random() - 0.5) * 2, y: y + 0.1, z: z + (Math.random() - 0.5) * 2 }, { color: 0x6faa2a, size: 0.4, life: 0.9, alpha: 0.28, rise: 0.8, spread: 0.2 });
    }
    // ---- Ringe
    for (const r of this.rings) {
      r.t += dt / r.life;
      if (r.t < 1) M.add(MARK.ring, r.x, r.y, r.z, r.r, r.r, 0, r.t, r.c);
    }
    this.rings = this.rings.filter((r) => r.t < 1);
    // ---- Einsatz
    const task = this.info?.task;
    this.beam.visible = !!task && !ended;
    if (task) {
      const t = rig.tasks[task[0]].pos;
      this.beam.position.set(t.x, t.y, t.z);
      M.add(MARK.spot, t.x, t.y, t.z, 1.5, 1.5, 0, 1, AMBER);
      shine(V(t.x, t.y + 1.2, t.z), AMBER, 0.7);
    }
    // ---- Säurebälle
    let n = 0;
    const m = new THREE.Matrix4();
    for (const [id, g] of this.globAt) {
      g.seen += dt;
      if (g.seen > 0.14) {
        this.globAt.delete(id);
        continue;
      }
      g.p.lerp(g.to, Math.min(1, dt * 22));
      g.puff -= dt;
      if (g.puff <= 0 && fx) {
        g.puff = 0.035;
        fx.puff(g.p, { color: 0x86d82e, size: 0.3, life: 0.4, alpha: 0.4, rise: 0, spread: 0.2 });
      }
      const w = 1 + 0.18 * Math.sin(now * 20 + id);
      if (n < GLOBS) this.globs.setMatrixAt(n++, m.makeScale(w, 2 - w, w).setPosition(g.p));
      shine(g.p, ACID, 0.4);
    }
    this.globs.count = n;
    this.globs.instanceMatrix.needsUpdate = true;
    // ---- Drohne neben der eigenen Schulter
    this.drone.visible = me.drone && !ended;
    if (this.drone.visible) {
      const to = V(me.eye.x + Math.cos(me.yaw) * 0.78 - Math.sin(me.yaw) * 0.75, me.eye.y + 0.34 + Math.sin(now * 2.1) * 0.05, me.eye.z - Math.sin(me.yaw) * 0.78 - Math.cos(me.yaw) * 0.75);
      if (this.droneAt.distanceToSquared(to) > 36) this.droneAt.copy(to);
      const v = to.sub(this.droneAt);
      this.droneAt.addScaledVector(v, Math.min(1, dt * 7));
      this.drone.position.copy(this.droneAt);
      this.drone.rotation.set(THREE.MathUtils.clamp(v.z * 0.3, -0.3, 0.3), me.yaw + Math.PI, THREE.MathUtils.clamp(-v.x * 0.3, -0.3, 0.3));
      for (const r of this.rotors) r.rotation.y += dt * 60;
      this.droneSeen = Math.max(0, this.droneSeen - dt);
    }
    // ---- Hubschrauber
    this.flight(s?.h, now, dt, ended, fx, wet, shine);
    M.end();
    const L = light as { p: THREE.Vector3; c: THREE.Color; k: number } | null;
    if (L) {
      this.lamp.position.copy(L.p);
      this.lamp.color.copy(L.c);
    }
    this.lamp.intensity += ((L ? L.k * 7 : 0) - this.lamp.intensity) * Math.min(1, dt * 14);
  }

  /** Anflug aus dem Westen, schweben über dem Deck, Abflug */
  private flight(h: number | undefined, now: number, dt: number, ended: boolean, fx: Effects | null, wet: boolean, shine: (p: THREE.Vector3, c: THREE.Color, k: number) => void) {
    const pad = this.map.rig!.pad.pos;
    const APPROACH = 16,
      down = SHIFT.board - 4;
    if (ended && this.heli.visible && this.heliGone < 0) this.heliGone = now;
    const away = this.heliGone >= 0 ? now - this.heliGone : 0;
    const k = this.heliGone >= 0 ? 1 : h === undefined ? -1 : Math.min(1, (down + APPROACH - h) / APPROACH);
    this.heli.visible = k > 0 && away < 12;
    this.cone.visible = this.heli.visible;
    if (!this.heli.visible) {
      this.heliAt = null;
      return;
    }
    const e = 1 - (1 - Math.max(0, k)) ** 2.4,
      sway = 0.35 + 0.2 * Math.sin(now * 0.7);
    const hover = V(pad.x - 3.4 + Math.sin(now * 0.9) * sway, pad.y + 4.3 + Math.sin(now * 1.3) * 0.22, pad.z + Math.cos(now * 0.62) * sway);
    const p = V(pad.x - 240, pad.y + 60, pad.z + 130).lerp(hover, e);
    if (away) p.add(V(-1.2 * away * away, 1.5 * away * away * 0.5, -2 * away * away));
    this.heli.position.copy(p);
    this.heliAt = p;
    const lean = (1 - e) * 0.22 + Math.min(0.3, away * 0.12);
    this.heli.rotation.set(-lean + Math.sin(now * 0.8) * 0.025, THREE.MathUtils.lerp(-1.1, -Math.PI / 2 - 0.25, e) + Math.sin(now * 0.37) * 0.05, Math.sin(now * 1.1) * 0.045, 'YXZ');
    this.heliSpin(now, dt * 13);
    const ladder = this.heli.getObjectByName('leiter');
    if (ladder) {
      ladder.visible = e > 0.9 && away < 1.5;
      ladder.rotation.set(Math.sin(now * 1.7) * 0.08, 0, 0.1 + Math.sin(now * 2.3) * 0.07);
    }
    // Suchscheinwerfer kreist langsam über das Deck
    const from = V(p.x + 1.2, p.y - 0.2, p.z),
      aim = V(pad.x + Math.sin(now * 0.6) * 4, pad.y, pad.z + Math.cos(now * 0.45) * 5),
      d = aim.clone().sub(from),
      len = d.length();
    this.cone.position.copy(from);
    this.cone.quaternion.setFromUnitVectors(V(0, -1, 0), d.normalize());
    this.cone.scale.set(1, Math.min(4, len / 15), 1);
    if (e > 0.9 && !away) {
      this.marks.add(MARK.spot, pad.x, pad.y, pad.z, this.map.rig!.pad.r, this.map.rig!.pad.r, 0, 0.4, GREEN, 0.16);
      shine(V(aim.x, aim.y + 2.5, aim.z), RARE[0], 2.4);
      if (wet && fx) {
        const w = Math.random() * Math.PI * 2;
        fx.puff({ x: pad.x - 3 + Math.cos(w) * 3, y: pad.y + 0.15, z: pad.z + Math.sin(w) * 3 }, { color: 0xc6d4da, size: 1.2, life: 0.8, alpha: 0.24, rise: 0.2, spread: 0.6, vx: Math.cos(w) * 9, vz: Math.sin(w) * 9, drag: 1.6 });
      }
    }
  }

  dispose() {
    this.gone = true;
    this.arms.dispose();
    this.marks.dispose();
    this.arcs.dispose();
    for (const o of this.own) o.dispose();
    this.globs.dispose();
    this.leds.dispose();
  }
}
