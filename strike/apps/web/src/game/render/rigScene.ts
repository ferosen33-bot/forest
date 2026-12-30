import * as THREE from 'three';
import { hash32, type MapDef } from '@strike/shared';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AMBIENT_TIME } from './ambient';
import { MOVING, STEADY_GLOW } from './blending';
import { grateGeometry, grateMaterial } from './grate';
import { Ink } from './hubInk';
import type { Ctx } from './hubBuild';
import type { PlaceKit } from './placeKit';
import { bracing, HULL, RIG_BUILD, SAFETY } from './rigBuild';
import type { HazeUniforms } from './sea';
import { FLASH, FLASH_U, flashCurve } from './stormFlash';
import { StormSea } from './stormSea';
import { cloudNoise } from './stormSky';

/**
 * Alles an der Bohrinsel BLACKTIDE, was die Karte allein nicht zeichnet: Bauten (rigBuild.ts), Sturmsee, Gasfackel,
 * Blitze, Gischt, schwingender Kran und Gitterroste, durch die man die See sieht. Was der Spielmodus bewegt
 * (Fangarme, Säure, Hubschrauber …), steht in shiftFx.ts.
 */

const rnd = (i: number, k = 0) => (hash32(i, k, 0x51a7) % 100000) / 100000;
export const FLARE_COL = new THREE.Color(1.0, 0.44, 0.15);

export interface RigDeps {
  kit: () => PlaceKit;
  haze: HazeUniforms;
  sun: () => THREE.DirectionalLight;
  detail: number;
}

export class RigScene {
  readonly group = new THREE.Group();
  readonly sea: StormSea;
  /** Spitze des Fackelauslegers */
  readonly flare: THREE.Vector3;
  /** Donner: Stärke 0…1, Entfernung in m, Ort des Einschlags */
  onThunder: ((k: number, dist: number, at: THREE.Vector3) => void) | null = null;
  /** Blitze am Himmel abstellen (Vorschaubilder, Messungen) */
  quiet = false;
  private trash: { dispose(): void }[] = [];
  private sunBase = 0;
  private bolts: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; from: number; seed: number; k: number; dir: THREE.Vector3 }[] = [];
  private next = 4;
  private count = 0;
  private jib = new THREE.Group();
  private load = new THREE.Group();
  private flame: THREE.ShaderMaterial;
  private spray: THREE.ShaderMaterial;

  constructor(
    private map: MapDef,
    private deps: RigDeps,
  ) {
    this.group.name = 'rig';
    const rig = map.rig!;
    const to = rig.pieces.find((p) => p.kind === 'flare')!.to!;
    this.flare = new THREE.Vector3(to.x, to.y + 1.2, to.z);

    // ---- Bauten
    const ink = new Ink(2048, 1536),
      kit = deps.kit(),
      c: Ctx = { k: kit, ink, quads: [], detail: kit.detail, at: new THREE.Matrix4() };
    for (const p of rig.pieces) {
      kit.place(p.pos.x, p.pos.y, p.pos.z, p.yaw);
      c.at.makeRotationY(p.yaw).setPosition(p.pos.x, p.pos.y, p.pos.z);
      RIG_BUILD[p.kind]?.(c, p);
    }
    bracing(kit);
    this.addKit(kit, this.group, 'rig:built');
    this.lettering(c);
    void ink.draw();
    this.trash.push(ink.tex);

    // ---- Roste
    const g = grateGeometry(map.brushes.filter((b) => b.mat === 'metal_grate' && b.style !== 'proxy')),
      gm = grateMaterial();
    const grates = this.mesh(g, gm, 'grates');
    grates.receiveShadow = true;
    grates.renderOrder = 1;

    this.sea = new StormSea(map, { haze: deps.haze, flare: this.flare, flareCol: FLARE_COL });
    this.group.add(this.sea.mesh);
    this.trash.push(this.sea);

    this.crane();
    this.flame = this.fire();
    this.halo();
    this.spray = this.sprays();
    for (let i = 0; i < 3; i++) this.bolts.push(this.bolt(i));
  }

  private addKit(kit: PlaceKit, into: THREE.Object3D, name: string) {
    const b = kit.build();
    if (!b) return;
    b.group.name = name;
    into.add(b.group);
    this.trash.push(...b.geometries);
  }
  private mesh(g: THREE.BufferGeometry, m: THREE.Material, name: string, into: THREE.Object3D = this.group): THREE.Mesh {
    const o = new THREE.Mesh(g, m);
    o.name = `brushes:rig:${name}`;
    this.trash.push(g, m);
    into.add(o);
    return o;
  }

  private lettering(c: Ctx) {
    const list = c.quads.map((q) => {
      const g = new THREE.PlaneGeometry(q.w, q.h),
        uv = g.getAttribute('uv') as THREE.BufferAttribute,
        col = new Float32Array(uv.count * 3),
        [u0, v0, u1, v1] = q.cell,
        rgb = typeof q.color === 'number' ? new THREE.Color(q.color).toArray() : q.color;
      for (let i = 0; i < uv.count; i++) {
        uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
        // unter 1: aufgemalt, vom Licht beschienen; darüber: leuchtet
        col.set([rgb[0] * q.k, rgb[1] * q.k, rgb[2] * q.k], i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return { g: g.applyMatrix4(q.m), lit: q.k > 1 };
    });
    const opts = { map: c.ink.tex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor } as const;
    for (const lit of [true, false]) {
      const q = list.filter((x) => x.lit === lit).map((x) => x.g);
      if (!q.length) continue;
      const m = this.mesh(mergeGeometries(q)!, lit ? new THREE.MeshBasicMaterial(opts) : new THREE.MeshStandardMaterial({ ...opts, roughness: 0.6 }), lit ? 'signs' : 'paint');
      m.renderOrder = 2;
      if (!lit) m.receiveShadow = true;
      for (const g of q) g.dispose();
    }
  }

  // ------------------------------------------------------------------ Kran
  private crane() {
    const p = this.map.rig!.pieces.find((q) => q.kind === 'crane')!,
      H = p.pos.y + p.size!.y + 0.4,
      k = this.deps.kit(),
      V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    k.place(0, 0, 0);
    // Kabine, Maschinenhaus, Gegengewicht; der Ausleger zeigt nach −z
    k.box('blech', 0, 0, 0.4, 3, 2.3, 4.2, SAFETY);
    k.box('blech', 0, 0.2, 3.2, 3.4, 1.7, 1.5, 0x3a4348);
    k.box('blech', -2.05, 0.1, -1.2, 1.15, 2, 1.7, HULL);
    k.box('gloss', -2.05, 0.75, -2.06, 1.0, 1.05, 0.02, 0x0e171c);
    k.box('gloss', -2.63, 0.75, -1.3, 0.02, 1.0, 1.2, 0x0e171c);
    k.box('glow', -2.05, 1.86, -1.2, 0.5, 0.05, 0.3, 0xffe2b0, 3);
    const n = 17,
      L = 34,
      up = 0.36;
    const at = (i: number, sx: number, sy: number) => {
      const t = i / n,
        r = i === 0 ? 0.25 : i === n ? 0.3 : 0.75;
      return V(sx * r, 1.4 + Math.sin(up) * L * t + sy * r, -1.4 - Math.cos(up) * L * t);
    };
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, col: number) => {
      const d = b.clone().sub(a),
        g = new THREE.CylinderGeometry(r, r, d.length(), 6, 1, true);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
      k.add('blech', g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), col);
    };
    const Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < 4; j++) {
        const [a, b] = [Q[j], Q[(j + 1) % 4]];
        rod(at(i, a[0], a[1]), at(i + 1, a[0], a[1]), 0.075, SAFETY);
        rod(at(i, a[0], a[1]), at(i + 1, b[0], b[1]), 0.04, SAFETY);
      }
    const tip = at(n, 0, 0),
      mast = V(0, 6.4, 1.6);
    for (const s of [-1, 1]) {
      rod(V(s * 1.1, 2.3, 0.4), mast, 0.1, SAFETY);
      rod(V(s * 1.1, 2.3, 2.2), mast, 0.1, SAFETY);
      rod(mast, at(n, s, 1), 0.03, 0x22282b);
      rod(mast, at(9, s, 1), 0.03, 0x22282b);
    }
    k.box('glow', tip.x, tip.y + 0.6, tip.z, 0.26, 0.3, 0.26, 0xff2a18, 7);
    for (let i = 2; i < n; i += 4) k.box('glow', at(i, 0, -1).x, at(i, 0, -1).y - 0.1, at(i, 0, -1).z, 0.12, 0.12, 0.5, 0xcfe4ff, 3.2);
    this.addKit(k, this.jib, 'rig:jib');
    this.jib.position.set(p.pos.x, H, p.pos.z);
    // Last am Haken: Netzladung mit Rohren
    const q = this.deps.kit();
    q.place(0, 0, 0);
    const drop = 9.5;
    for (const s of [-1, 1]) q.cyl('plain', s * 0.16, -drop, 0, 0.02, 0.02, drop, 0x1c2023, 1, 5);
    q.box('blech', 0, -drop - 0.9, 0, 0.7, 0.9, 0.4, SAFETY);
    q.add('metal_dark', new THREE.TorusGeometry(0.28, 0.07, 8, 18, Math.PI * 1.5).translate(0, -drop - 1.2, 0), 0x8f979c);
    this.addKit(q, this.load, 'rig:load');
    this.load.position.copy(tip);
    this.jib.add(this.load);
    for (const o of [this.jib, this.load]) o.traverse((x) => (x.userData.dynamic = true));
    this.group.add(this.jib);
  }
  /** Der Haken schwingt über das Deck (Einsatz „Kran“): zeigt für ein paar Sekunden zur Stelle */
  private aim: { yaw: number; until: number } | null = null;
  craneTo(x: number, z: number, t: number) {
    this.aim = { yaw: Math.atan2(-(x - this.jib.position.x), -(z - this.jib.position.z)), until: t + 3 };
  }

  // ------------------------------------------------------------------ Gasfackel
  private fire(): THREE.ShaderMaterial {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uT: AMBIENT_TIME, tN: { value: cloudNoise() }, uAt: { value: this.flare } },
      vertexShader: /* glsl */ `
uniform vec3 uAt; attribute vec3 blob; varying vec2 vUv; varying float vB;
void main() {
  vUv = uv; vB = blob.z;
  // stehende Fläche, dreht sich um die Hochachse zur Kamera; der Sturm drückt die Flamme nach Lee
  vec3 to = cameraPosition - uAt;
  vec3 r = normalize(vec3(to.z, 0.0, -to.x));
  vec3 w = vec3(0.86, 0.0, 0.51);
  float h = uv.y * blob.y;
  vec3 p = uAt + r * (uv.x - 0.5) * blob.x + vec3(0.0, h * 0.8 - 0.4, 0.0) + w * pow(uv.y, 1.35) * blob.y * 0.62;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform float uT; uniform sampler2D tN; varying vec2 vUv; varying float vB;
void main() {
  vec2 q = vec2((vUv.x - 0.5) * 2.0, vUv.y);
  float s = uT * 1.25 + vB * 3.7;
  float n1 = texture2D(tN, vec2(q.x * 0.17 + vB, q.y * 0.21 - s * 0.32)).r;
  float n2 = texture2D(tN, vec2(q.x * 0.42 - vB, q.y * 0.5 - s * 0.71)).g;
  float n3 = texture2D(tN, vec2(q.x * 0.9 + n1 * 0.3, q.y * 1.1 - s * 1.3)).r;
  q.x += (n1 - 0.5) * 1.1 * q.y + (n3 - 0.5) * 0.35 * q.y;
  float wide = mix(0.10, 0.62, smoothstep(0.0, 0.45, q.y)) * (1.0 - 0.75 * smoothstep(0.4, 1.0, q.y));
  float body = 1.0 - smoothstep(0.35, 1.0, abs(q.x) / max(wide, 1e-3));
  float k = body * (1.35 - q.y * 1.25) + (n2 - 0.55) * 1.25 * (0.25 + q.y) - q.y * 0.18;
  k = smoothstep(0.05, 0.85, k) * smoothstep(0.0, 0.03, vUv.y) * smoothstep(1.0, 0.8, vUv.y);
  vec3 col = mix(vec3(0.9, 0.12, 0.015), vec3(1.0, 0.45, 0.09), smoothstep(0.1, 0.5, k));
  col = mix(col, vec3(1.0, 0.86, 0.55), smoothstep(0.55, 1.0, k));
  gl_FragColor = vec4(col * k * 7.5, k);
}`,
    });
    const list = [[11, 15, 0.13], [8, 19, 0.57], [13, 11, 0.86]].map(([w, h, b]) => {
      const g = new THREE.PlaneGeometry(1, 1);
      const a = new Float32Array(12);
      for (let i = 0; i < 4; i++) a.set([w, h, b], i * 3);
      g.setAttribute('blob', new THREE.BufferAttribute(a, 3));
      return g;
    });
    const o = this.mesh(mergeGeometries(list)!, m, 'flame');
    o.frustumCulled = false;
    o.renderOrder = 5;
    for (const g of list) g.dispose();
    return m;
  }
  /** Lichthof um die Fackel im Regen */
  private halo() {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      ...STEADY_GLOW,
      uniforms: { uAt: { value: this.flare }, uT: AMBIENT_TIME },
      vertexShader: /* glsl */ `uniform vec3 uAt; varying vec2 vP; void main() { vP = position.xy; vec4 v = viewMatrix * vec4(uAt + vec3(3.0, 4.0, 2.0), 1.0); v.xy += position.xy * 46.0; gl_Position = projectionMatrix * v; }`,
      fragmentShader: /* glsl */ `varying vec2 vP; uniform float uT; void main() { float r = length(vP); float k = exp(-r * r * 26.0) * 0.5 + exp(-r * 5.0) * 0.2; k *= smoothstep(1.0, 0.6, r) * (0.92 + 0.08 * sin(uT * 9.0) * sin(uT * 5.3)); gl_FragColor = vec4(vec3(1.0, 0.45, 0.16), k * 0.6); }`,
    });
    const o = this.mesh(new THREE.PlaneGeometry(2, 2), m, 'flare-halo');
    o.frustumCulled = false;
    o.renderOrder = 4;
  }

  // ------------------------------------------------------------------ Gischt
  private sprays(): THREE.ShaderMaterial {
    const rig = this.map.rig!,
      list: [x: number, z: number, wide: number, dx: number, dz: number, high: number][] = [];
    // an den Säulen und an der Luvseite (Westen und Norden) der Decks
    for (const p of rig.pieces.filter((q) => q.kind === 'legs')) for (let i = 0; i < 3; i++) list.push([p.pos.x - 2.1, p.pos.z - 1.4, 3.2, -0.2, -0.1, 0.75 + i * 0.2]);
    const main = rig.pieces.filter((q) => q.kind === 'underdeck').sort((a, b) => b.size!.x * b.size!.z - a.size!.x * a.size!.z)[0];
    const x0 = main.pos.x - main.size!.x / 2,
      z0 = main.pos.z - main.size!.z / 2;
    for (let i = 0; i < 5; i++) list.push([x0 - 1.2, z0 + 3 + i * (main.size!.z / 5), 5, 0.1, 0, 1 + (i % 2) * 0.25]);
    for (let i = 0; i < 7; i++) list.push([x0 + 4 + i * (main.size!.x / 7), z0 - 1.2, 6, 0, 0.1, 0.9 + (i % 3) * 0.2]);
    const per = Math.round(26 * (0.4 + 0.6 * this.deps.detail)),
      n = list.length * per,
      base = new Float32Array(n * 4),
      dir = new Float32Array(n * 3),
      seed = new Float32Array(n * 4);
    let i = 0;
    for (const [e, [x, z, w, dx, dz, h]] of list.entries())
      for (let j = 0; j < per; j++, i++) {
        const s = rnd(i, 1) - 0.5;
        base.set([x + (dx === 0 ? s * w : 0), z + (dz === 0 ? s * w : 0), e * 0.618, h], i * 4);
        dir.set([dx * 10 + (rnd(i, 2) - 0.5) * 2.4, 5 + rnd(i, 3) * 7, dz * 10 + (rnd(i, 4) - 0.5) * 2.4], i * 3);
        seed.set([rnd(i, 5), rnd(i, 6), rnd(i, 7), rnd(i, 8)], i * 4);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('base', new THREE.BufferAttribute(base, 4));
    g.setAttribute('dir', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      ...MOVING,
      uniforms: { uT: AMBIENT_TIME, uSea: { value: rig.sea }, uPx: { value: 900 }, uFlash: FLASH_U, tN: { value: cloudNoise() } },
      vertexShader: /* glsl */ `
uniform float uT, uSea, uPx; attribute vec4 base; attribute vec3 dir; attribute vec4 seed; varying float vA; varying vec2 vS;
void main() {
  float cyc = uT / 4.6 + base.z, n = floor(cyc), f = fract(cyc);
  float burst = fract(sin(n * 12.9898 + base.z * 78.233) * 43758.5453);
  float life = f * 4.6 - seed.x * 0.5;
  float s = (0.35 + 0.95 * burst) * base.w;
  vec3 v = dir * vec3(1.0, s, 1.0);
  vec3 p = vec3(base.x, uSea + 0.4, base.y) + v * life + vec3(5.2, 0.0, 3.1) * life * life * 0.5 * (0.4 + seed.y) - vec3(0.0, 4.9, 0.0) * life * life * (0.75 + 0.25 * seed.z);
  float k = clamp(life / 2.4, 0.0, 1.0);
  vA = step(0.0, life) * (1.0 - k) * smoothstep(0.0, 0.12, life) * (0.2 + 0.8 * burst) * step(uSea - 0.6, p.y);
  vS = seed.zw;
  vec4 e = viewMatrix * vec4(p, 1.0);
  gl_PointSize = min(uPx * (0.55 + 2.6 * k) * (0.5 + 0.8 * seed.w) / max(1.0, -e.z), 380.0);
  vA *= smoothstep(1.0, 4.0, -e.z);
  gl_Position = projectionMatrix * e;
}`,
      fragmentShader: /* glsl */ `
uniform sampler2D tN; uniform vec4 uFlash; varying float vA; varying vec2 vS;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = length(q) * 2.0;
  float n = texture2D(tN, gl_PointCoord * 0.35 + vS).g;
  float a = smoothstep(1.0, 0.1, r) * smoothstep(0.2, 0.85, n + 0.35 * (1.0 - r)) * vA * 0.5;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(0.17, 0.19, 0.2) + vec3(0.12, 0.055, 0.02) + vec3(0.7, 0.82, 1.0) * uFlash.w, a);
}`,
    });
    const o = new THREE.Points(g, m);
    o.name = 'ambient:spray';
    o.frustumCulled = false;
    o.renderOrder = 3;
    this.group.add(o);
    this.trash.push(g, m);
    return m;
  }

  // ------------------------------------------------------------------ Blitze
  private bolt(i: number) {
    const a: number[] = [],
      b: number[] = [],
      side: number[] = [],
      idx: number[] = [];
    const seg = (p: number[], q: number[], w: number) => {
      const o = a.length / 3;
      for (const [s, e] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
        a.push(...p);
        b.push(...q);
        side.push(s, e, w);
      }
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    };
    let c = i * 1000;
    const path = (p: number[], q: number[], w: number, depth: number) => {
      const n = Math.max(5, Math.round((p[1] - q[1]) * 34)),
        pts = [p];
      let dx = 0,
        dz = 0;
      for (let j = 1; j < n; j++) {
        const t = j / n;
        dx += (rnd(c++, 1) - 0.5) * 0.05;
        dz += (rnd(c++, 2) - 0.5) * 0.05;
        const f = Math.sin(t * Math.PI) ** 0.5;
        pts.push([p[0] + (q[0] - p[0]) * t + dx * f, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t + dz * f]);
      }
      pts.push(q);
      for (let j = 0; j < pts.length - 1; j++) {
        seg(pts[j], pts[j + 1], w * (1 - 0.35 * (j / pts.length)));
        if (depth < 2 && j > 1 && rnd(c++, 3) < (depth ? 0.08 : 0.16)) {
          const s = pts[j],
            len = (0.12 + rnd(c++, 4) * 0.26) / (depth + 1);
          path(s, [s[0] + (rnd(c++, 5) - 0.5) * len * 2, s[1] - len, s[2] + (rnd(c++, 6) - 0.5) * len * 2], w * 0.42, depth + 1);
        }
      }
    };
    path([0, 1, 0], [0, 0, 0], 1, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    g.setAttribute('other', new THREE.Float32BufferAttribute(b, 3));
    g.setAttribute('side', new THREE.Float32BufferAttribute(side, 3));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uFoot: { value: new THREE.Vector3() }, uH: { value: 200 }, uWide: { value: 1 }, uK: { value: 0 } },
      vertexShader: /* glsl */ `
uniform vec3 uFoot; uniform float uH, uWide; attribute vec3 other, side; varying float vS;
void main() {
  vec3 A = uFoot + position * uH, B = uFoot + other * uH;
  vec4 a = viewMatrix * vec4(A, 1.0), b = viewMatrix * vec4(B, 1.0);
  vec2 d = normalize(b.xy / min(b.z, -0.1) - a.xy / min(a.z, -0.1));
  vec4 p = mix(a, b, side.y);
  p.xy += vec2(-d.y, d.x) * side.x * side.z * uWide * max(1.0, -p.z * 0.004);
  vS = side.x;
  gl_Position = projectionMatrix * p;
}`,
      fragmentShader: /* glsl */ `uniform float uK; varying float vS; void main() { float c = 1.0 - abs(vS); gl_FragColor = vec4((vec3(0.75, 0.86, 1.0) * pow(c, 3.0) * 26.0 + vec3(0.28, 0.42, 1.0) * c * 2.2) * uK, c * uK); }`,
    });
    const mesh = this.mesh(g, mat, `bolt${i}`);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.renderOrder = 6;
    return { mesh, mat, from: -10, seed: 0, k: 0, dir: new THREE.Vector3(0, 1, 0) };
  }
  /** Einschlag an einer Stelle; `k` Stärke des Lichts */
  strike(at: THREE.Vector3, k: number, wide = 0.5, high = 190) {
    const b = this.bolts[this.count++ % this.bolts.length];
    b.from = AMBIENT_TIME.value;
    b.seed = rnd(this.count, 9) * 10;
    b.k = k;
    b.mat.uniforms.uFoot.value.copy(at);
    b.mat.uniforms.uH.value = high;
    b.mat.uniforms.uWide.value = wide;
    b.mesh.rotation.y = 0;
    b.dir.set(at.x, Math.max(at.y + high * 0.45, 40), at.z).normalize();
    b.mesh.visible = true;
  }
  /** Nur Wetterleuchten in den Wolken */
  private glow: { from: number; seed: number; k: number; dir: THREE.Vector3 } = { from: -10, seed: 0, k: 0, dir: new THREE.Vector3() };

  private weather(t: number) {
    if (!this.quiet && t > this.next) {
      const i = Math.floor(t * 10);
      this.next = t + 5 + rnd(i, 1) * 11;
      const a = rnd(i, 2) * Math.PI * 2,
        r = 170 + rnd(i, 3) ** 1.5 * 520,
        at = new THREE.Vector3(Math.cos(a) * r, this.sea.level, Math.sin(a) * r),
        k = THREE.MathUtils.clamp(1.15 - r / 760, 0.25, 0.95);
      if (rnd(i, 4) < 0.62) this.strike(at, k, 1.1 + r * 0.004, 230 + rnd(i, 5) * 120);
      else {
        this.glow = { from: t, seed: rnd(i, 6) * 10, k: k * 0.8, dir: at.clone().setY(r * 0.5).normalize() };
      }
      this.onThunder?.(k, r, at);
    }
    let w = 0;
    const d = new THREE.Vector3();
    for (const b of this.bolts) {
      const c = flashCurve(t - b.from, b.seed);
      b.mat.uniforms.uK.value = c;
      b.mesh.visible = c > 0.01;
      w += c * b.k;
      d.addScaledVector(b.dir, c * b.k);
    }
    const c = flashCurve(t - this.glow.from, this.glow.seed) * this.glow.k;
    w += c;
    d.addScaledVector(this.glow.dir, c);
    if (w > 0.002) d.normalize();
    FLASH.x = w > 0.002 ? d.x : 0;
    FLASH.y = w > 0.002 ? d.y : 1;
    FLASH.z = w > 0.002 ? d.z : 0;
    FLASH.w = w > 0.002 ? Math.min(1.1, w) : 0;
  }

  animate = (t: number, dt: number) => {
    this.sea.update(dt);
    this.spray.uniforms.uSea.value = this.sea.level;
    this.weather(t);
    const sun = this.deps.sun();
    if (!this.sunBase) this.sunBase = sun.intensity;
    // Das Hauptlicht kommt von der Flamme: Es flackert mit
    sun.intensity = this.sunBase * (0.98 + 0.07 * Math.sin(t * 7.3) * Math.sin(t * 3.1) + 0.05 * Math.sin(t * 13.7 + 1) + 0.06 * Math.sin(t * 1.9));
    const aim = this.aim && t < this.aim.until ? this.aim : (this.aim = null),
      idle = 0.62 + Math.sin(t * 0.11) * 0.16 + Math.sin(t * 0.043) * 0.1;
    let d = (aim ? aim.yaw : idle) - this.jib.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.jib.rotation.y += d * Math.min(1, dt * (aim ? 3 : 0.5));
    this.load.rotation.set(Math.sin(t * 0.83) * 0.07 + d * 0.2, 0, Math.sin(t * 0.67 + 1) * 0.085);
  };

  /** Bildhöhe und Blickwinkel für die Größe der Tropfen */
  resize(heightPx: number, fovDeg: number) {
    this.spray.uniforms.uPx.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }

  dispose() {
    for (const t of this.trash) t.dispose();
    this.trash = [];
    FLASH.w = 0;
    void this.flame;
  }
}
