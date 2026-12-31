import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROUND, hash32, Terrain, trailGap, type MapDef } from '@strike/shared';
import { AMBIENT_TIME } from '../ambient';
import { MOVING, moving, STEADY_GLOW } from '../blending';
import { FireField } from '../fire';
import { Ink } from '../hubInk';
import type { PlaceKit } from '../placeKit';
import { getProp, preloadProps } from '../props';
import { lowtideMaterials } from './lowtideMats';
import { LOWTIDE_BUILD, sagging, type Bulb, type Low, type Paint } from './lowtideBuild';
import { LUNA_BUILD } from './lunaBuild';
import { LunaScene } from './lunaScene';

/**
 * Alles Gebaute und Bewegte auf LOWTIDE: Bauten aus lowtideBuild.ts, gemalte Schrift, Glühbirnen mit Schein, das Lagerfeuer,
 * dümpelnde Bojen, fallende Jacaranda-Blüten am Tag und Glühwürmchen in der Nacht.
 */
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const rnd = (a: number, b: number, c = 0) => (hash32(a, b, c + 900) % 100000) / 100000;

/** Viereck, das sich im Shader zur Kamera dreht */
function sprite(n: number, attrs: Record<string, [Float32Array, number]>): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const [k, [a, size]] of Object.entries(attrs)) g.setAttribute(k, new THREE.InstancedBufferAttribute(a, size));
  g.instanceCount = n;
  return g;
}

/** Bemalung: beleuchtet wie das Holz darunter, nicht selbst leuchtend */
const PAINT: THREE.MeshStandardMaterialParameters = { vertexColors: true, roughness: 0.82, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, userData: { smooth: true } };
export function letters(paint: readonly Paint[]): THREE.BufferGeometry {
  const list = paint.map((q) => {
    const g = new THREE.PlaneGeometry(q.w, q.h),
      uv = g.getAttribute('uv') as THREE.BufferAttribute,
      col = new Float32Array(uv.count * 3),
      [u0, v0, u1, v1] = q.cell,
      rgb = typeof q.color === 'number' ? new THREE.Color(q.color).toArray() : q.color;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), v0 + (v1 - v0) * uv.getY(i));
      col.set(rgb, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g.applyMatrix4(q.m);
  });
  const all = mergeGeometries(list)!;
  for (const g of list) g.dispose();
  return all;
}

export class LowtideScene {
  private luna: LunaScene;
  readonly group = new THREE.Group();
  private trash: { dispose(): void }[] = [];
  private lamp = { value: 0 };
  /** Licht auf den Blütenblättern */
  private day = { value: new THREE.Color(1, 1, 1) };
  private bulbMat = new THREE.MeshBasicMaterial({ name: 'lowBulb' });
  private fire = new FireField(1);
  private pit: THREE.Vector3 | null = null;
  private flame = -1;
  private flies: THREE.Mesh | null = null;
  private buoys: { o: THREE.Object3D; x: number; y: number; z: number; seed: number }[] = [];
  private blink: { m: THREE.MeshBasicMaterial; full: THREE.Color; at: (t: number) => number }[] = [];
  /** Punktlicht des Lagerfeuers, setzt mapRenderer.ts */
  hearth: THREE.PointLight | null = null;

  constructor(
    private map: MapDef,
    kit: PlaceKit,
    private sea: number,
    /** Weltzeit (ms): danach dreht sich das Riesenrad */
    now: () => number = Date.now,
  ) {
    this.group.name = 'lowtide';
    const mats = lowtideMaterials();
    kit.own = mats.of;
    this.trash.push(mats);
    const land = new Terrain(map.terrain!),
      ink = new Ink(2048, 3072),
      c: Low = { k: kit, ink, at: new THREE.Matrix4(), paint: [], bulbs: [], ground: (x, z) => land.height(x, z) };
    for (const p of map.hub!.pieces) {
      const build = LOWTIDE_BUILD[p.kind] ?? LUNA_BUILD[p.kind];
      if (!build) continue;
      kit.place(p.pos.x, p.pos.y, p.pos.z, p.yaw);
      c.at.makeRotationY(p.yaw).setPosition(p.pos.x, p.pos.y, p.pos.z);
      build(c, p);
      if (p.kind === 'firepit') this.pit = V(p.pos.x, p.pos.y, p.pos.z);
      if (p.kind === 'lattice') this.beacons(p.pos.x, p.pos.y, p.pos.z, p.size!.y);
    }
    this.jars(c);
    this.luna = new LunaScene(kit, ink, this.lamp, now);
    this.group.add(this.luna.group);
    this.trash.push(this.luna);
    const built = kit.build();
    if (built) {
      built.group.name = 'lowtide:built';
      this.group.add(built.group);
      this.trash.push(...built.geometries);
    }
    const paint = new THREE.MeshStandardMaterial(PAINT);
    paint.map = ink.tex;
    this.trash.push(paint);
    if (c.paint.length) {
      const o = this.mesh(letters(c.paint), paint, 'paint');
      o.renderOrder = 1;
      o.receiveShadow = true;
    }
    this.luna.letter(paint);
    void ink.draw();
    this.trash.push(ink.tex);
    this.lights(c.bulbs);
    this.group.add(this.fire.mesh);
    this.petals(land);
    this.fireflies(land, kit.detail);
    void this.moor();
    this.setLamps(1);
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, name: string): THREE.Mesh {
    const o = new THREE.Mesh(g, m);
    o.name = `brushes:lowtide:${name}`;
    this.trash.push(g, m);
    this.group.add(o);
    return o;
  }

  /** Einmachgläser mit Lichtern in der großen Jacaranda am Wegkreuz: jemand hängt jede Woche eins dazu */
  private jars(c: Low) {
    const tree = this.map.decor.find((d) => d.kind === 'jacaranda');
    if (!tree) return;
    c.at.identity();
    c.k.place(0, 0, 0);
    const { x, y, z } = tree.pos,
      h = tree.size?.y ?? 12;
    for (let i = 0; i < 26; i++) {
      const a = i * 2.399 + rnd(i, 1) * 0.5,
        r = 1.6 + rnd(i, 2) * 4.6,
        px = x + Math.cos(a) * r,
        pz = z + Math.sin(a) * r,
        // höher als jeder Kopf, tief genug, um das Glas zu sehen
        py = Math.max(y, c.ground(px, pz)) + 2.35 + rnd(i, 3) * 2,
        top = y + h * (0.46 + 0.05 * rnd(i, 4)) - r * 0.12;
      c.k.tube('cloth', sagging(V(px, py + 0.16, pz), V(px + (x - px) * 0.05, Math.max(py + 0.8, top), pz + (z - pz) * 0.05), 0, 2), 0.004, 0x8d7c5c, 2, 4);
      c.k.lathe('glass', px, py - 0.02, pz, [[0, 0], [0.045, 0], [0.05, 0.02], [0.05, 0.11], [0.038, 0.135], [0.038, 0.15]], 0xcfe6df, 1, 14);
      c.k.cyl('metal', px, py + 0.125, pz, 0.041, 0.041, 0.02, [0xb8432c, 0xc8ccd0, 0xd8a23a][i % 3], 1, 14);
      c.bulbs.push({ p: V(px, py + 0.045, pz), r: 0.017, halo: 0.62, color: i % 4 === 1 ? 0xffd08a : 0xffb45e });
    }
  }

  /** Glühbirnen und ihr Schein: je ein Draw Call, egal wie viele */
  private lights(list: readonly Bulb[]) {
    const real = list.filter((b) => b.r > 0),
      im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1).scale(1, 1.25, 1), this.bulbMat, real.length);
    real.forEach((b, i) => {
      im.setMatrixAt(i, new THREE.Matrix4().makeScale(b.r, b.r, b.r).setPosition(b.p));
      const c = new THREE.Color(b.color);
      im.setColorAt(i, c.lerp(new THREE.Color(1, 1, 1), 0.25));
    });
    im.computeBoundingSphere();
    im.name = 'brushes:lowtide:bulbs';
    im.userData.noShadow = true;
    this.group.add(im);
    this.trash.push(im, im.geometry, this.bulbMat);

    const at = new Float32Array(list.length * 4),
      col = new Float32Array(list.length * 3);
    list.forEach((b, i) => {
      at.set([b.p.x, b.p.y, b.p.z, b.halo], i * 4);
      col.set(new THREE.Color(b.color).toArray(), i * 3);
    });
    const m = new THREE.ShaderMaterial({
      name: 'lowHalo',
      transparent: true,
      depthWrite: false,
      ...STEADY_GLOW,
      uniforms: { uK: this.lamp },
      vertexShader: /* glsl */ `attribute vec4 at; attribute vec3 tint; uniform float uK; varying vec2 vP; varying vec3 vC;
void main() {
  vec4 q = viewMatrix * vec4(at.xyz, 1.0);
  float d = length(q.xyz);
  // ein Stück zur Kamera, damit Pfosten und Bretter den Schein nicht halbieren; fern wird der Hof relativ größer
  q.xyz *= 1.0 - min(0.5, at.w * 0.45 / max(d, 0.5));
  float s = at.w * (0.55 + 0.012 * d);
  vP = position.xy; vC = tint * uK * 0.34 / (1.0 + d * 0.012);
  gl_Position = uK < 0.01 ? vec4(0.0, 0.0, 10.0, 1.0) : projectionMatrix * (q + vec4(position.xy * s, 0.0, 0.0));
}`,
      fragmentShader: /* glsl */ `varying vec2 vP; varying vec3 vC;
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float f = 1.0 - r;
  gl_FragColor = vec4(vC, f * f * f * 0.75 + 0.5 * exp(-r * r * 60.0));
}`,
    });
    const h = this.mesh(sprite(list.length, { at: [at, 4], tint: [col, 3] }), m, 'halos');
    h.frustumCulled = false;
    h.renderOrder = 4;
    h.userData.noShadow = true;
  }

  /** Rote Lichter am Mast: oben ein Drehfeuer, darunter zwei, die sich abwechseln */
  private beacons(x: number, y: number, z: number, H: number) {
    for (const [i, h] of [H - 0.6, H * 0.66, H * 0.36].entries()) {
      const r = h < 24 ? 0.95 - 0.68 * (h / 24) : 0.27,
        g = mergeGeometries([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => new THREE.SphereGeometry(i ? 0.075 : 0.11, 10, 8).translate(x + sx * (r + 0.06), y + h, z + sz * (r + 0.06))))!,
        full = new THREE.Color(7, 0.35, 0.18),
        m = moving(new THREE.MeshBasicMaterial({ name: 'lowBeacon' }));
      this.mesh(g, m, `beacon${i}`).userData.noShadow = true;
      this.blink.push({ m, full, at: (t) => Math.pow(Math.max(0, Math.sin(t * 1.9 + (i === 1 ? Math.PI : 0))), 3) });
    }
  }

  /** Bojen liegen an der Kette und gehen mit der Dünung */
  private async moor() {
    const list = this.map.hub!.pieces.filter((p) => p.kind === 'buoy');
    if (!list.length || !(await preloadProps(['seamark']))) return;
    const a = getProp('seamark');
    if (!a) return;
    for (const [i, p] of list.entries()) {
      const o = new THREE.Group();
      for (const q of a.parts) {
        const m = new THREE.Mesh(q.geometry, q.material);
        m.applyMatrix4(q.matrix);
        m.castShadow = true;
        m.userData.sharedGeo = true;
        o.add(m);
      }
      const lamp = new THREE.MeshBasicMaterial({ name: 'lowBeacon' });
      o.add(new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8).translate(0, a.size.y * 0.985, 0), lamp));
      this.trash.push(lamp);
      this.blink.push({ m: lamp, full: i ? new THREE.Color(0.3, 6, 1.6) : new THREE.Color(7, 0.5, 0.2), at: (t) => ((t + i * 1.7) % 4 < 0.45 ? 1 : 0) });
      o.name = 'brushes:lowtide:buoy';
      this.group.add(o);
      this.buoys.push({ o, x: p.pos.x, y: this.sea - 1.35, z: p.pos.z, seed: i * 2.7 });
    }
  }

  /** Blüten der Jacarandas trudeln herunter */
  private petals(land: Terrain) {
    const trees = this.map.decor.filter((d) => d.kind === 'jacaranda'),
      N = 16,
      a: number[] = [],
      b: number[] = [];
    for (const [n, d] of trees.entries())
      for (let i = 0; i < N * (n ? 1 : 3); i++) {
        const h = d.size?.y ?? 10,
          w = rnd(n, i, 1) * 6.283,
          r = h * 0.52 * Math.sqrt(rnd(n, i, 2)),
          x = d.pos.x + Math.cos(w) * r,
          z = d.pos.z + Math.sin(w) * r,
          y = land.height(x, z);
        a.push(x, y, z, h * 0.55);
        b.push(rnd(n, i, 3), rnd(n, i, 4));
      }
    if (!a.length) return;
    const m = new THREE.ShaderMaterial({
      name: 'lowPetals',
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      ...MOVING,
      uniforms: { uT: AMBIENT_TIME, uDay: this.day },
      vertexShader: /* glsl */ `attribute vec4 at; attribute vec2 seed; uniform float uT; varying vec2 vP; varying float vK, vS;
void main() {
  // die meiste Zeit liegt eine Blüte schon unten; so fällt immer nur ab und zu eine
  float T = 17.0 + seed.y * 14.0, age = fract(uT / T + seed.x), fall = min(1.0, age * T / (at.w / 0.62));
  float s = uT * (1.3 + seed.y) + seed.x * 40.0;
  vec3 c = at.xyz + vec3(sin(s * 0.7) * 0.5 + fall * 1.1, at.w * (1.0 - fall) + 0.02, cos(s * 0.53) * 0.45 + fall * 0.4);
  float spin = fall < 1.0 ? s * 1.7 : seed.x * 40.0, tip = fall < 1.0 ? sin(s * 1.1) * 1.2 : 1.5;
  vec3 u = vec3(cos(spin), 0.0, sin(spin)), v = vec3(-sin(spin) * cos(tip), sin(tip), cos(spin) * cos(tip));
  if (fall >= 1.0) v = vec3(-sin(spin), 0.0, cos(spin));
  vP = position.xy; vS = seed.y;
  vK = smoothstep(0.0, 0.03, age) * (1.0 - smoothstep(0.93, 1.0, age));
  gl_Position = projectionMatrix * viewMatrix * vec4(c + u * position.x * 0.017 + v * position.y * 0.026, 1.0);
}`,
      fragmentShader: /* glsl */ `uniform vec3 uDay; varying vec2 vP; varying float vK, vS;
void main() {
  // Trichterblüte: vorn breit und gewellt, hinten schmal
  float w = 0.42 + 0.5 * smoothstep(-0.7, 0.75, vP.y) + 0.07 * sin(vP.y * 9.0);
  float e = max(abs(vP.x) / w, abs(vP.y + 0.05 * cos(vP.x * 9.0)) / 0.95);
  float a = 1.0 - smoothstep(0.85, 1.0, e);
  if (a * vK < 0.02) discard;
  vec3 c = mix(vec3(0.33, 0.17, 0.62), vec3(0.56, 0.4, 0.86), 0.5 + 0.5 * vP.y + 0.2 * (vS - 0.5));
  gl_FragColor = vec4(c * uDay * (0.75 + 0.25 * abs(vP.x)), a * vK);
}`,
    });
    const o = this.mesh(sprite(a.length / 4, { at: [new Float32Array(a), 4], seed: [new Float32Array(b), 2] }), m, 'petals');
    o.frustumCulled = false;
    o.renderOrder = 2;
    o.userData.noShadow = true;
  }

  /** Glühwürmchen über der Wiese: jedes blinkt in seinem eigenen Takt und wandert dabei ein Stück */
  private fireflies(land: Terrain, detail: number) {
    const t = land.def,
      a: number[] = [],
      b: number[] = [],
      want = detail >= 0.5 ? 240 : 110;
    for (let i = 0; i < 6000 && a.length < want * 3; i++) {
      const x = t.x0 + rnd(i, 51) * (t.nx - 1) * t.cell,
        z = t.z0 + rnd(i, 52) * (t.nz - 1) * t.cell,
        k = t.ground[Math.round((z - t.z0) / t.cell) * t.nx + Math.round((x - t.x0) / t.cell)],
        gap = trailGap(x, z);
      if (k !== GROUND.grass || gap < 0.6) continue;
      // dicht am Weg und unter den Bäumen mehr als auf der offenen Fläche
      const tree = this.map.decor.some((d) => d.kind === 'jacaranda' && Math.hypot(d.pos.x - x, d.pos.z - z) < 9);
      if (rnd(i, 53) > (tree ? 1 : gap < 6 ? 0.55 : 0.18)) continue;
      a.push(x, land.height(x, z) + 0.35 + 1.5 * rnd(i, 54) ** 2, z);
      b.push(rnd(i, 55), rnd(i, 56));
    }
    if (!a.length) return;
    const m = new THREE.ShaderMaterial({
      name: 'fireflies',
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uT: AMBIENT_TIME, uK: this.lamp },
      vertexShader: /* glsl */ `attribute vec3 at; attribute vec2 seed; uniform float uT, uK; varying vec2 vP; varying float vK;
void main() {
  float s = uT * (0.35 + 0.3 * seed.y) + seed.x * 60.0;
  vec3 p = at + vec3(sin(s) * 0.9 + sin(s * 2.3) * 0.25, sin(s * 1.4) * 0.28, cos(s * 0.8) * 0.9);
  float beat = fract(uT * (0.16 + 0.12 * seed.y) + seed.x * 9.0);
  vK = uK * smoothstep(0.0, 0.12, beat) * (1.0 - smoothstep(0.25, 0.5, beat));
  vec4 q = viewMatrix * vec4(p, 1.0);
  float d = length(q.xyz);
  vP = position.xy;
  vK *= 1.0 - smoothstep(45.0, 70.0, d);
  gl_Position = vK < 0.01 ? vec4(0.0, 0.0, 10.0, 1.0) : projectionMatrix * (q + vec4(position.xy * (0.045 + 0.0022 * d), 0.0, 0.0));
}`,
      fragmentShader: /* glsl */ `varying vec2 vP; varying float vK;
void main() {
  float r = length(vP), f = max(0.0, 1.0 - r);
  gl_FragColor = vec4(vec3(0.62, 1.0, 0.16) * vK, f * f * 0.35 + 1.6 * exp(-r * r * 34.0));
}`,
    });
    const o = (this.flies = this.mesh(sprite(a.length / 3, { at: [new Float32Array(a), 3], seed: [new Float32Array(b), 2] }), m, 'fireflies'));
    o.frustumCulled = false;
    o.renderOrder = 4;
    o.userData.noShadow = true;
  }

  /** Lampen 0 … 1 wie auf der übrigen Insel */
  setLamps(k: number) {
    this.lamp.value = k;
    // kalt und aus: mattes Glas
    this.bulbMat.color.setScalar(0.35 + 4.2 * k);
    if (this.flies) this.flies.visible = k > 0.05;
    // tagsüber glimmt das Feuer nur
    const h = Math.round((0.42 + 0.68 * k) * 20) / 20;
    if (this.pit && h !== this.flame) {
      this.flame = h;
      this.fire.set([{ x: this.pit.x, y: this.pit.y + 0.1, z: this.pit.z, w: 0.5 + 0.2 * k, d: 0.5 + 0.2 * k, h, smoke: 0.3 }]);
    }
  }
  /** Einstrahlung für das, was nicht über die Lichter der Szene beleuchtet wird */
  setDaylight(sun: THREE.Color, amb: THREE.Color, down: number) {
    this.day.value.copy(sun).multiplyScalar(down * 0.3).add(amb);
  }

  animate = (t: number) => {
    this.luna.animate(t);
    for (const b of this.blink) b.m.color.copy(b.full).multiplyScalar(0.02 + b.at(t) * (0.25 + 0.75 * this.lamp.value));
    for (const b of this.buoys) {
      const s = t * 0.9 + b.seed;
      b.o.position.set(b.x + Math.sin(s * 0.31) * 0.35, b.y + Math.sin(s) * 0.11 + Math.sin(s * 0.47) * 0.08, b.z + Math.cos(s * 0.27) * 0.35);
      b.o.rotation.set(Math.sin(s * 0.8 + 1) * 0.075, b.seed, Math.sin(s * 0.66) * 0.09);
    }
    if (this.hearth) this.hearth.intensity = ((this.hearth.userData.now as number) ?? 0) * (0.86 + 0.1 * Math.sin(t * 11.3) + 0.07 * Math.sin(t * 23.7 + 1) + 0.09 * Math.sin(t * 4.1));
  };

  dispose() {
    this.fire.dispose();
    for (const t of this.trash) t.dispose();
    this.trash = [];
  }
}
