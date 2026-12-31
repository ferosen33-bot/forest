import * as THREE from 'three';
import { hash32, LANTERN_ARM, LANTERN_DROP, type HubPiece } from '@strike/shared';
import type { Col, PlaceKit } from '../placeKit';
import type { Ink } from '../hubInk';
import { LOW_MATS, type LowMat } from './lowtideMats';

/**
 * Bauten auf LOWTIDE. Drüben auf der Kunstinsel ist alles gefräst und beleuchtet, hier hat jemand mit dem gebaut, was
 * angespült wurde: krumme Pfosten, übermalte Bretter, jedes Teil ein bisschen anders. Ortskoordinaten wie in hubBuild.ts:
 * Ursprung unten mittig, Vorderseite +z.
 */
const PI = Math.PI;
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Farbe, die auf dieser Oberfläche im Mittel den gewünschten Ton ergibt; die Maserung bleibt sichtbar */
export const tint = (hex: number, mat: LowMat = 'drift', keep = 0): [number, number, number] => {
  const q = new THREE.Color(hex),
    m = LOW_MATS[mat].mean;
  return [q.r / m[0], q.g / m[1], q.b / m[2]].map((v) => v * (1 - keep) + keep) as [number, number, number];
};
export const HEMP = 0xb9a276,
  RUST = 0x7a4a30;
export const DRIFT = tint(0x9c8f7d);
export const times = (c: readonly [number, number, number], k: number): [number, number, number] => [c[0] * k, c[1] * k, c[2] * k];
const DUSK = 0xffb566;

export interface Paint {
  cell: readonly [number, number, number, number];
  m: THREE.Matrix4;
  w: number;
  h: number;
  color: Col;
}
/** Leuchtpunkt, der nachts angeht: Ort, Halbmesser des Kolbens, Halbmesser des Scheins */
export interface Bulb {
  p: THREE.Vector3;
  r: number;
  halo: number;
  color: number;
}
export interface Low {
  k: PlaceKit;
  ink: Ink;
  at: THREE.Matrix4;
  paint: Paint[];
  bulbs: Bulb[];
  /** Bodenhöhe in Weltkoordinaten */
  ground: (x: number, z: number) => number;
}
export type Build = (c: Low, p: HubPiece) => void;

export const seedOf = (p: HubPiece) => hash32(Math.round(p.pos.x * 10), Math.round(p.pos.z * 10), 77);
export const rnd = (s: number, i: number) => (hash32(s, i, 0x51f) % 100000) / 100000;

/** Gemaltes auf Holz, Zeilenhöhe `h`; gibt die Breite zurück */
export function paint(c: Low, s: string, x: number, y: number, z: number, h: number, color: Col, o: { yaw?: number; turn?: number; tilt?: number; hand?: boolean; max?: number; wear?: number } = {}): number {
  const t = c.ink.text(s, h < 0.16 ? 56 : o.hand ? 72 : h < 0.25 ? 84 : 104, { font: o.hand ? '"Covered By Your Grace"' : '"Londrina Solid"', weight: 400, spacing: o.hand ? 0 : 0.035, wear: o.wear ?? (o.hand ? 0 : 0.5) });
  let w = h * t.aspect;
  if (o.max && w > o.max) (h *= o.max / w), (w = o.max);
  const m = c.at
    .clone()
    .multiply(new THREE.Matrix4().makeTranslation(x, y, z))
    .multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.tilt ?? 0, o.yaw ?? 0, o.turn ?? 0, 'YXZ')));
  c.paint.push({ cell: t.cell, m, w, h, color });
  return w;
}
export const bulb = (c: Low, x: number, y: number, z: number, r: number, halo: number, color = DUSK) => c.bulbs.push({ p: V(x, y, z).applyMatrix4(c.at), r, halo, color });

/** Gewachsenes Rundholz entlang einer Linie: unrunder Querschnitt, Äste als Knubbel, Enden geschlossen */
export function trunk(pts: THREE.Vector3[], r: (t: number) => number, seed: number, o: { seg?: number; rough?: number; around?: number } = {}): THREE.BufferGeometry {
  const cv = new THREE.CatmullRomCurve3(pts),
    N = o.seg ?? 18,
    M = o.around ?? 11,
    rough = o.rough ?? 0.16,
    len = cv.getLength(),
    fr = cv.computeFrenetFrames(N, false),
    // ganze Bilder rundherum, damit keine Naht entsteht
    wrap = Math.max(1, Math.round((r(0.5) * 2 * PI) / LOW_MATS.drift.tile)),
    v0 = rnd(seed, 7),
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      p = cv.getPointAt(t);
    for (let j = 0; j <= M; j++) {
      const a = ((j % M) / M) * PI * 2,
        n = 1 + rough * (Math.sin(a * 2 + seed + t * 5) * 0.5 + Math.sin(a * 3 - seed * 1.7 + t * 11) * 0.35 + (rnd(seed, i * 31 + (j % M)) - 0.5) * 0.5),
        q = r(t) * n,
        v = p.clone().addScaledVector(fr.normals[i], Math.cos(a) * q).addScaledVector(fr.binormals[i], Math.sin(a) * q);
      pos.push(v.x, v.y, v.z);
      uv.push((j / M) * wrap + v0, (t * len) / LOW_MATS.drift.tile + v0 * 3);
      if (i < N && j < M) {
        const b = i * (M + 1) + j;
        idx.push(b, b + 1, b + M + 1, b + M + 1, b + 1, b + M + 2);
      }
    }
  }
  for (const e of [0, N]) {
    const p = cv.getPointAt(e / N),
      b = pos.length / 3;
    pos.push(p.x, p.y, p.z);
    uv.push(0.35, 0.1);
    for (let j = 0; j <= M; j++) {
      const k = (e * (M + 1) + j) * 3;
      pos.push(pos[k], pos[k + 1], pos[k + 2]);
      uv.push(0.35 + 0.1 * Math.cos((j / M) * 6.28), 0.1 + 0.1 * Math.sin((j / M) * 6.28));
      if (j < M) idx.push(...(e ? [b, b + 1 + j, b + 2 + j] : [b, b + 2 + j, b + 1 + j]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Maserung der Länge nach auf ein Bauteil legen: `along` ist seine Längsachse; jedes bekommt einen anderen Ausschnitt */
export function grain(geo: THREE.BufferGeometry, along: 0 | 1 | 2, seed: number, mat: LowMat = 'drift'): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo,
    p = g.getAttribute('position'),
    n = g.getAttribute('normal'),
    uv = new Float32Array(p.count * 2),
    T = LOW_MATS[mat].tile,
    a = rnd(seed, 61),
    b = rnd(seed, 62);
  for (let i = 0; i < p.count; i++) {
    const q = [p.getX(i), p.getY(i), p.getZ(i)],
      w = [Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))],
      face = w.indexOf(Math.max(...w)),
      // Stirnholz: irgendein Ausschnitt quer
      [u, v] = face === along ? [q[(along + 1) % 3], q[(along + 2) % 3]] : [q[3 - face - along], q[along]];
    uv.set([u / T + a, v / T + b], i * 2);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
/** Kantholz oder Brett aus verwittertem Holz: Mitte x/z, Unterkante y */
export const beam = (c: Low, x: number, y: number, z: number, w: number, h: number, d: number, color: Col = DRIFT, k = 1, mat: LowMat = 'drift') => {
  const along = w >= h && w >= d ? 0 : h >= d ? 1 : 2;
  c.k.add(mat, grain(new THREE.BoxGeometry(w, h, d), along, hash32(Math.round(x * 97), Math.round(y * 97), Math.round(z * 97)), mat).translate(x, y + h / 2, z), typeof color === 'number' ? tint(color, mat) : color, k);
};

/** Durchhängendes Seil; `sag` = Durchhang in der Mitte */
export function sagging(a: THREE.Vector3, b: THREE.Vector3, sag: number, n = 10): THREE.Vector3[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n,
      p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    return p;
  });
}
/** Von Hand gesägtes Brett: Kanten nicht parallel, Ecken ungleich */
export function plank(w: number, h: number, d: number, seed: number, point = 0): THREE.BufferGeometry {
  const j = (i: number, k: number) => (rnd(seed, i) - 0.5) * k,
    s = new THREE.Shape();
  s.moveTo(-w / 2 + j(1, 0.03), -h / 2 + j(2, 0.02));
  s.lineTo(0, -h / 2 + j(3, 0.014));
  s.lineTo(w / 2 - point + j(4, 0.03), -h / 2 + j(5, 0.02));
  if (point) s.lineTo(w / 2, j(6, 0.05));
  s.lineTo(w / 2 - point + j(7, 0.03), h / 2 + j(8, 0.02));
  s.lineTo(j(10, 0.2), h / 2 + j(9, 0.014));
  s.lineTo(-w / 2 + j(11, 0.03), h / 2 + j(12, 0.02));
  s.closePath();
  return grain(new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 1 }).translate(0, 0, -d / 2), 0, seed);
}
/** Lichterkette mit Birnen, von Weltpunkt zu Weltpunkt (in Ortskoordinaten) */
export function festoon(c: Low, a: THREE.Vector3, b: THREE.Vector3, sag: number, gap = 0.42) {
  const n = Math.max(3, Math.round(a.distanceTo(b) / gap)),
    pts = sagging(a, b, sag, n * 2);
  c.k.tube('plain', pts, 0.006, 0x1b1c1c, n * 2, 4);
  for (let i = 1; i < n * 2; i += 2) {
    const p = pts[i];
    c.k.cyl('plain', p.x, p.y - 0.045, p.z, 0.014, 0.012, 0.045, 0x20211f, 1, 7);
    bulb(c, p.x, p.y - 0.07, p.z, 0.026, 0.34, rnd(i, 5) < 0.86 ? 0xffb35c : 0xff8a4a);
  }
}

// ------------------------------------------------------------------ Stege und Wege

const rope: Build = (c, p) => {
  const L = p.size!.x,
    H = p.size!.y,
    s = seedOf(p),
    n = Math.max(1, Math.round(L / 2));
  const tops: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const x = -L / 2 + 0.06 + ((L - 0.12) * i) / n,
      h = H + 0.04 + rnd(s, i) * 0.1,
      dx = (rnd(s, i + 50) - 0.5) * 0.05,
      dz = (rnd(s, i + 70) - 0.5) * 0.04;
    c.k.add('drift', trunk([V(x, -0.5, 0), V(x + dx * 0.4, h * 0.5, dz), V(x + dx, h, dz)], () => 0.055 + rnd(s, i + 90) * 0.012, s + i, { seg: 6, around: 9, rough: 0.12 }), DRIFT, 0.72 + 0.25 * rnd(s, i + 20));
    tops.push(V(x + dx, h - 0.09, dz));
    // Wicklung
    for (const y of [h - 0.09, h * 0.5]) for (let q = 0; q < 3; q++) c.k.add('cloth', new THREE.TorusGeometry(0.066, 0.011, 5, 12).rotateX(PI / 2 + (rnd(s, i * 7 + q) - 0.5) * 0.3).translate(x + dx * (y / h), y + (q - 1) * 0.02, dz * (y / h)), HEMP, 0.8);
  }
  for (let i = 0; i < n; i++)
    for (const f of [1, 0.52]) {
      const a = tops[i].clone(),
        b = tops[i + 1].clone();
      a.y *= f;
      b.y *= f;
      c.k.tube('cloth', sagging(a, b, 0.05 + 0.05 * rnd(s, i + 30 + f * 9), 8), 0.014, HEMP, 10, 6);
    }
};

const lantern: Build = (c, p) => {
  const h = p.size!.y,
    s = seedOf(p),
    lx = (rnd(s, 1) - 0.5) * 0.1,
    lz = (rnd(s, 2) - 0.5) * 0.1;
  c.k.add('drift', trunk([V(0, -0.6, 0), V(lx * 0.3, h * 0.5, lz * 0.4), V(lx, h, lz)], (t) => 0.062 - t * 0.012, s, { seg: 8, around: 9 }), DRIFT, 0.7 + 0.2 * rnd(s, 3));
  // Arm aus gebogenem Rundstahl, daran die alte Handlampe (Modell in nature.ts)
  const y = h - 0.05;
  c.k.tube('metal_dark', [V(lx, y - 0.22, lz), V(lx + 0.1, y - 0.03, lz), V(lx + 0.2, y + 0.02, lz), V(LANTERN_ARM, y - 0.02, lz * 0.5), V(LANTERN_ARM, y - 0.07, 0)], 0.009, 0x4a4038, 12, 6);
  bulb(c, LANTERN_ARM, h - LANTERN_DROP + 0.19, 0, 0.034, 0.95);
};

const waymark: Build = (c, p) => {
  const s = seedOf(p),
    h = p.size!.y;
  c.k.add('drift', trunk([V(0.02, -0.5, 0), V(-0.03, h * 0.45, 0.02), V(0.03, h + 0.1, -0.02)], (t) => 0.1 - 0.025 * t, s, { rough: 0.2 }), DRIFT, 0.75);
  const paints = [0xe9e0cc, 0x2a4a50, 0xf2efe6, 0x8a3426, 0xeec15a],
    woods = [0x6f8f91, 0xb7a58c, 0x8d4a3a, 0xc2b7a2, 0x5d6a58];
  p.text!.split('|').forEach((q, i) => {
    const [name, to] = q.split('@'),
      [tx, tz] = to.split(',').map(Number),
      yaw = Math.atan2(-(tz - p.pos.z), tx - p.pos.x),
      w = 0.5 + name.length * 0.088,
      y = h - 0.16 - i * 0.36 + (rnd(s, i) - 0.5) * 0.05,
      tilt = (rnd(s, i + 9) - 0.5) * 0.12;
    const m = new THREE.Matrix4().makeRotationY(yaw).setPosition(0, y, 0).multiply(new THREE.Matrix4().makeRotationZ(tilt)).multiply(new THREE.Matrix4().makeTranslation(w / 2 - 0.18, 0, 0.1));
    c.k.add('drift', plank(w, 0.25 + rnd(s, i + 20) * 0.05, 0.032, s + i * 3, 0.13).applyMatrix4(m), tint(woods[i % 5], 'drift', 0.12));
    for (const x of [-w / 2 + 0.1, -w / 2 + 0.26]) c.k.add('metal_dark', new THREE.CylinderGeometry(0.011, 0.011, 0.012, 7).rotateX(PI / 2).translate(x, 0.02, 0.022).applyMatrix4(m), 0x8b8378);
    // von beiden Seiten lesbar
    for (const side of [0, PI]) {
      const e = V(0.01, 0, side ? -0.0225 : 0.0225).applyMatrix4(m);
      paint(c, name, e.x, e.y, e.z, 0.215, paints[i % 5], { yaw: yaw + side, turn: side ? -tilt : tilt, max: w - 0.3 });
    }
  });
};

const arch: Build = (c, p) => {
  const w = p.size!.x,
    h = p.size!.y,
    s = seedOf(p);
  // zwei angeschwemmte Stämme, einer dicker als der andere, und ein krummer Querbalken
  c.k.add('drift', trunk([V(-w / 2 + 0.05, -0.8, 0.05), V(-w / 2 - 0.12, h * 0.35, 0), V(-w / 2 + 0.06, h * 0.72, -0.06), V(-w / 2 - 0.1, h + 0.35, 0.02)], (t) => 0.2 - 0.07 * t, s, { seg: 22, rough: 0.24 }), DRIFT, 0.85);
  c.k.add('drift', trunk([V(w / 2, -0.8, 0), V(w / 2 + 0.1, h * 0.3, 0.05), V(w / 2 - 0.05, h * 0.7, 0), V(w / 2 + 0.05, h + 0.12, 0)], (t) => 0.165 - 0.05 * t, s + 3, { seg: 22, rough: 0.24 }), DRIFT, 0.78);
  c.k.add('drift', trunk([V(-w / 2 - 0.75, h - 0.12, 0.08), V(-w * 0.2, h + 0.1, 0.12), V(w * 0.2, h + 0.02, 0.1), V(w / 2 + 0.6, h - 0.22, 0.1)], (t) => 0.13 - 0.045 * t, s + 5, { seg: 26, rough: 0.22 }), DRIFT, 0.92);
  // Aststummel
  c.k.add('drift', trunk([V(-w / 2 - 0.1, h * 0.5, 0), V(-w / 2 - 0.42, h * 0.62, 0.1), V(-w / 2 - 0.55, h * 0.78, 0.14)], (t) => 0.06 - 0.045 * t, s + 8, { seg: 8, around: 7 }), DRIFT, 0.8);
  for (const x of [-w / 2 - 0.02, w / 2])
    for (let i = 0; i < 6; i++) c.k.add('cloth', new THREE.TorusGeometry(0.235, 0.017, 6, 16).rotateX((i % 2 ? 0.75 : -0.75) + rnd(s, i) * 0.1).rotateY(PI / 2).translate(x, h - 0.05 + (i - 2.5) * 0.024, 0.06), HEMP, 0.75);
  // Brett mit dem Namen an zwei Seilen, hängt schief
  const by = h - 0.72,
    bw = 2.75;
  c.k.add('drift', plank(bw, 0.62, 0.045, s + 12).rotateZ(-0.028).translate(0.1, by, 0.1), tint(0x3f7078, 'drift', 0.15));
  c.k.add('drift', plank(bw * 0.52, 0.2, 0.04, s + 13).rotateZ(0.05).translate(0.55, by - 0.46, 0.1), tint(0xb7a58c));
  for (const x of [-1.05, 1.25]) c.k.tube('cloth', [V(x, h + 0.05, 0.1), V(x + 0.01, by + 0.27, 0.1)], 0.012, HEMP, 4, 5);
  for (const side of [0, PI]) {
    const z = side ? 0.1 - 0.029 : 0.1 + 0.029;
    paint(c, 'LOWTIDE', 0.1, by - 0.01, z, 0.56, 0xf3ead6, { yaw: side, turn: side ? 0.028 : -0.028 });
    paint(c, side ? 'mind the seagull' : 'shoes optional', 0.55, by - 0.46, side ? 0.1 - 0.026 : 0.1 + 0.026, 0.19, 0x2d3a3a, { yaw: side, turn: side ? -0.05 : 0.05, hand: true });
  }
  // Netz mit Glaskugeln am dicken Stamm
  for (let i = 0; i < 7; i++) {
    const a = rnd(s, i + 60) * 1.8 - 0.4,
      y = h * 0.52 + i * 0.13,
      r = 0.055 + rnd(s, i + 64) * 0.045;
    c.k.sphere('gloss', -w / 2 + 0.02 + Math.sin(a) * 0.24, y, Math.cos(a) * 0.24, r, [0x2f7f72, 0x6fae9a, 0x3f6f8f, 0xb8894a][i % 4], 1, 2);
    c.k.tube('cloth', [V(-w / 2, y + r + 0.22, 0.12), V(-w / 2 + 0.02 + Math.sin(a) * 0.24, y + r, Math.cos(a) * 0.24)], 0.005, HEMP, 3, 4);
  }
  festoon(c, V(-w / 2 - 0.5, h + 0.02, 0.12), V(w / 2 + 0.45, h - 0.12, 0.14), 0.34, 0.36);
};

// ------------------------------------------------------------------ Feuerstelle

const firepit: Build = (c, p) => {
  const s = seedOf(p);
  // Scheite: angekohlt, gegeneinander gelehnt
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * PI * 2 + rnd(s, i) * 0.6,
      r = 0.36 + rnd(s, i + 9) * 0.08,
      up = 0.36 + rnd(s, i + 5) * 0.2;
    c.k.add('drift', trunk([V(Math.cos(a) * r, 0.1, Math.sin(a) * r), V(-Math.cos(a) * 0.05, up, -Math.sin(a) * 0.05)], () => 0.045 + rnd(s, i + 3) * 0.02, s + i, { seg: 5, around: 8, rough: 0.3 }), tint(0x2c241f), 0.5 + 0.5 * rnd(s, i + 12));
  }
  for (let i = 0; i < 16; i++) {
    const a = rnd(s, i + 100) * 6.28,
      r = Math.sqrt(rnd(s, i + 130)) * 0.36;
    c.k.add('glow', new THREE.DodecahedronGeometry(0.022 + 0.026 * rnd(s, i + 150)).translate(Math.cos(a) * r, 0.1, Math.sin(a) * r), [1.5, 0.28, 0.04], 1.1);
  }
  // Holzstapel, Kühlbox, Flaschen, eine Decke: hier war gestern jemand und heute kommt er wieder
  for (let j = 0; j < 3; j++) for (let i = 0; i < 5 - j; i++) c.k.add('drift', trunk([V(-3.5 + rnd(s, j * 9 + i) * 0.06, 0.1 + j * 0.15, 1.5 + (i + j * 0.5) * 0.17), V(-2.85 + rnd(s, j * 9 + i + 4) * 0.08, 0.1 + j * 0.15, 1.5 + (i + j * 0.5) * 0.17)], () => 0.075, s + i * 5 + j, { seg: 4, around: 8, rough: 0.2 }), DRIFT, 0.55 + 0.4 * rnd(s, i + j * 7 + 200));
  c.k.box('gloss', 3.35, 0, -1.7, 0.62, 0.36, 0.4, 0x2d7f86, 1, [0, 0.5, 0]);
  c.k.box('gloss', 3.35, 0.36, -1.7, 0.65, 0.07, 0.43, 0xe6e2d6, 1, [0, 0.5, 0]);
  c.k.tube('metal', [V(3.08, 0.32, -1.55), V(3.1, 0.52, -1.56), V(3.6, 0.52, -1.84), V(3.62, 0.32, -1.86)], 0.009, 0xc7c9c6, 10, 6);
  for (const [x, z, lie] of [[2.7, -1.35, 0], [2.86, -1.2, 0], [-2.35, -1.9, 1], [3.1, 1.2, 0]] as const) {
    const g = new THREE.LatheGeometry([[0, 0], [0.03, 0], [0.032, 0.015], [0.032, 0.13], [0.013, 0.19], [0.013, 0.225], [0.015, 0.23]].map(([a, b]) => new THREE.Vector2(a, b)), 12);
    c.k.add('gloss', (lie ? g.rotateZ(PI / 2 - 0.05).translate(0, 0.035, 0) : g).translate(x, 0.02, z), 0x3d2410, 1);
  }
  // Lichterkette zwischen vier Stangen, tief genug zum Anfassen
  const poles = [[-3.4, -2.6, 2.7], [3.6, -3, 2.85], [4, 2.7, 2.6], [-3.2, 3.2, 2.75]].map(([x, z, h], i) => {
    const y = c.ground(p.pos.x + x, p.pos.z + z) - p.pos.y,
      lean = V((rnd(s, i + 300) - 0.5) * 0.25, 0, (rnd(s, i + 310) - 0.5) * 0.25);
    c.k.add('drift', trunk([V(x, y - 0.5, z), V(x + lean.x * 0.4, y + h * 0.5, z + lean.z * 0.5), V(x + lean.x, y + h, z + lean.z)], (t) => 0.05 - 0.018 * t, s + i + 40, { seg: 8, around: 8 }), DRIFT, 0.8);
    return V(x + lean.x, y + h - 0.04, z + lean.z);
  });
  for (let i = 0; i < 4; i++) festoon(c, poles[i], poles[(i + 1) % 4], 0.55 + 0.15 * rnd(s, i + 320));
};

const log: Build = (c, p) => {
  const L = p.size!.x,
    s = seedOf(p),
    // Enden folgen dem Boden
    y = (x: number) => c.ground(p.pos.x + Math.cos(p.yaw) * x, p.pos.z - Math.sin(p.yaw) * x) - p.pos.y;
  const g = trunk([V(-L / 2, y(-L / 2) + 0.2, 0), V(-L * 0.2, y(-L * 0.2) + 0.22, 0.03), V(L * 0.2, y(L * 0.2) + 0.21, -0.03), V(L / 2, y(L / 2) + 0.2, 0.02)], (t) => 0.23 - 0.03 * t, s, { seg: 24, around: 16, rough: 0.12 }),
    q = g.getAttribute('position'),
    col = new Float32Array(q.count * 3);
  // oben glattgesessen und heller
  for (let i = 0; i < q.count; i++) {
    const top = q.getY(i) - y(q.getX(i));
    if (top > 0.37) q.setY(i, y(q.getX(i)) + 0.37 + (top - 0.37) * 0.25);
    const k = 0.75 + 0.5 * THREE.MathUtils.smoothstep(top, 0.24, 0.38);
    col.set(times(DRIFT, k), i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  c.k.add('drift', g);
  for (const x of [-L * 0.32, L * 0.3]) c.k.add('drift', trunk([V(x, y(x) - 0.05, 0.24), V(x, y(x) - 0.02, -0.24)], () => 0.07, s + x * 10, { seg: 3, around: 8 }), DRIFT, 0.5);
};

const hammock: Build = (c, p) => {
  const w = p.size!.x,
    s = seedOf(p),
    H = 1.62;
  const tip: THREE.Vector3[] = [];
  for (const q of [-1, 1]) {
    c.k.add('drift', trunk([V((q * w) / 2, -0.9, 0), V(q * (w / 2 + 0.03), 1, 0.02), V(q * (w / 2 + 0.12), 2, 0)], (t) => 0.095 - 0.02 * t, s + q, { seg: 9, around: 10, rough: 0.2 }), DRIFT, 0.8);
    for (let i = 0; i < 4; i++) c.k.add('cloth', new THREE.TorusGeometry(0.095, 0.012, 5, 14).rotateX(PI / 2).translate(q * (w / 2 + 0.06), H + i * 0.024, 0), HEMP, 0.8);
    tip.push(V(q * (w / 2 - 0.05), H + 0.03, 0));
  }
  // Tuch: hängt durch, die Ränder rollen sich ein, Farbstreifen quer
  const A = 1.18,
    N = 30,
    M = 12,
    pos: number[] = [],
    col: number[] = [],
    uv: number[] = [],
    idx: number[] = [],
    band = s % 2 ? [0xd8cfb8, 0xc4552f, 0xd8cfb8, 0x2f6f78, 0xe0b04a] : [0xe2d8c2, 0x2d5a68, 0xe2d8c2, 0x9a3f35, 0x6d7f5a];
  const edge: THREE.Vector3[][] = [[], []];
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      x = (t - 0.5) * 2 * A,
      open = 0.2 + 0.8 * Math.pow(Math.sin(PI * Math.min(1, Math.max(0, t))), 0.55);
    for (let j = 0; j <= M; j++) {
      const v = (j / M) * 2 - 1,
        y = H - 0.98 + 0.62 * Math.pow(Math.abs(t - 0.5) * 2, 2) + v * v * 0.24 * open + 0.012 * Math.sin(x * 9 + v * 4);
      pos.push(x, y, v * 0.5 * open);
      const k = new THREE.Color(band[Math.floor(t * 23 + 0.2 * v) % band.length]).multiplyScalar(0.86 + 0.14 * rnd(s, i * 13 + j));
      col.push(k.r, k.g, k.b);
      uv.push(x, v * 0.5);
      if (i < N && j < M) {
        const b = i * (M + 1) + j;
        idx.push(b, b + 1, b + M + 1, b + M + 1, b + 1, b + M + 2);
      }
    }
    if (i === 0 || i === N) for (let j = 0; j <= M; j += 2) edge[i ? 1 : 0].push(V(pos[pos.length - (M + 1 - j) * 3], pos[pos.length - (M + 1 - j) * 3 + 1], pos[pos.length - (M + 1 - j) * 3 + 2]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  c.k.add('cloth', g);
  edge.forEach((e, i) => e.forEach((q) => c.k.tube('cloth', sagging(q, tip[i], 0.02, 3), 0.004, HEMP, 3, 4)));
  // Kissen und ein aufgeschlagenes Heft
  c.k.add('cloth', new THREE.SphereGeometry(0.2, 14, 10).scale(0.85, 0.34, 1.25).rotateZ(-0.42).translate(0.72, H - 0.68, 0), s % 2 ? 0x3c6a70 : 0xb98a3c, 0.9);
};

// ------------------------------------------------------------------ Boote

/** Rumpf eines Ruderboots, Heckspiegel bei −x: Querschnitte über `t` = 0 … 1 (Heck … Bug) */
export const HULL = {
  half: (t: number) => (t < 0.35 ? 0.52 + 0.16 * Math.sin((t / 0.35) * (PI / 2)) : 0.68 * Math.pow(Math.max(0, 1 - Math.pow((t - 0.35) / 0.65, 2.3)), 0.62)),
  keel: (t: number) => 0.02 + 0.34 * Math.pow(Math.max(0, (t - 0.72) / 0.28), 2),
  sheer: (t: number) => 0.5 + 0.2 * Math.pow(Math.max(0, t - 0.3) / 0.7, 2) + 0.05 * Math.pow(1 - t, 2),
};
/** Außen- oder Innenhaut in Klinkerbauweise; `painted` = Farbe des Anstrichs, `bare` = Holz, wo er ab ist */
export function hullSkin(L: number, s: number, inside: boolean, painted: THREE.Color, bare: THREE.Color): THREE.BufferGeometry {
  const { half, keel, sheer } = HULL,
    N = 26,
    M = 9;
  const pos: number[] = [],
    col: number[] = [],
    uv: number[] = [],
    idx: number[] = [],
    th = inside ? 0.024 : 0;
  for (let i = 0; i <= N; i++)
    for (let q = -M; q <= M; q++) {
      const t = i / N,
        a = Math.abs(q) / M,
        hw = Math.max(0, half(t) - th),
        y0 = keel(t) + th,
        y = y0 + (sheer(t) - y0) * Math.pow(a, 1.7),
        z = Math.sign(q) * hw * Math.pow(a, 0.62),
        // Klinker: jede Planke steht ein wenig über der nächsten
        clink = inside ? 0 : 0.012 * (1 - ((a * 5) % 1));
      pos.push(-L / 2 + t * L * (1 - 0.02 * (1 - a)), y, z + Math.sign(q) * clink);
      const wear = THREE.MathUtils.clamp(rnd(s, i * 3 + q * 41) * 0.8 + (a > 0.93 ? 0.4 : 0) + (a < 0.2 ? 0.35 : 0) - 0.25, 0, 1),
        k = (inside ? bare : painted).clone().lerp(bare, inside ? 0 : wear).multiplyScalar((inside ? 0.6 + 0.4 * a : 1) * ((a * 5) % 1 < 0.1 ? 0.55 : 1));
      col.push(k.r, k.g, k.b);
      uv.push(a * 1.1 + (q < 0 ? 0.37 : 0), (t * L) / 0.62);
      if (i < N && q < M) {
        const b = i * (2 * M + 1) + q + M,
          e = b + 2 * M + 1;
        idx.push(...(inside ? [b, b + 1, e, e, b + 1, e + 1] : [b, e, b + 1, b + 1, e, e + 1]));
      }
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const dinghy: Build = (c, p) => {
  const s = seedOf(p),
    L = 3.7,
    first = p.pos.x > -120,
    hue = tint(first ? 0x8f3a2a : 0x2f6a6e, 'drift', 0.1),
    paintCol = new THREE.Color(...hue),
    bare = new THREE.Color(...DRIFT);
  const { half, sheer } = HULL,
    skin = (inside: boolean) => hullSkin(L, s, inside, paintCol, bare);
  const lay = new THREE.Matrix4().makeRotationX(first ? 0.16 : -0.12).multiply(new THREE.Matrix4().makeRotationZ(0.03));
  const put = (mat: 'drift' | 'cloth' | 'metal', g: THREE.BufferGeometry, col: Col = 0xffffff, k = 1) => c.k.add(mat, g.applyMatrix4(lay), col, k);
  put('drift', skin(false));
  put('drift', skin(true));
  // Heckspiegel, Scheuerleiste, Sitzbänke, Bodenbretter
  const tr = new THREE.Shape();
  tr.moveTo(-half(0), sheer(0));
  tr.quadraticCurveTo(-half(0), 0.1, 0, 0.02);
  tr.quadraticCurveTo(half(0), 0.1, half(0), sheer(0));
  tr.closePath();
  put('drift', grain(new THREE.ExtrudeGeometry(tr, { depth: 0.035, bevelEnabled: false }).rotateY(-PI / 2).translate(-L / 2 + 0.02, 0, 0), 2, s), hue, 0.95);
  for (const q of [-1, 1]) put('drift', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 14 }, (_, i) => V(-L / 2 + (i / 13) * L, sheer(i / 13) + 0.005, q * (half(i / 13) + 0.006)))), 26, 0.022, 6), DRIFT, 0.8);
  for (const x of [-1.45, -0.35, 0.75]) {
    const t = (x + L / 2) / L;
    put('drift', plank(half(t) * 2 - 0.05, 0.25, 0.03, s + x * 7).rotateX(-PI / 2).rotateY(PI / 2).translate(x, sheer(t) - 0.17, 0), DRIFT);
  }
  for (let i = -2; i <= 2; i++) put('drift', grain(new THREE.BoxGeometry(2.1, 0.018, 0.13), 0, s + i).translate(-0.4, 0.1 + Math.abs(i) * 0.012, i * 0.145), DRIFT, 0.7 + 0.2 * rnd(s, i + 9));
  // Riemen quer hineingelegt, Tau am Bug
  for (const q of [-1, 1]) {
    const a = V(-1.5, 0.52, q * 0.18),
      b = V(1.25, 0.66, q * 0.3 + 0.05);
    put('drift', new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.021, 7), tint(0xb29c78));
    put('drift', grain(new THREE.BoxGeometry(0.62, 0.018, 0.13), 0, s + q).rotateZ(0.05).rotateY(-0.045 * q).translate(-1.72, 0.51, q * 0.175), tint(first ? 0xd6ccb4 : 0xc8922a));
  }
  for (let i = 0; i < 5; i++) put('cloth', new THREE.TorusGeometry(0.13 + 0.012 * (i % 2), 0.015, 6, 20).rotateX(PI / 2).translate(1.28, 0.42 + i * 0.024, 0), HEMP, 0.85);
  const e = V(-L / 2 - 0.018, 0.33, 0).applyMatrix4(lay);
  paint(c, first ? 'NOT A YACHT' : 'SEEPFERD', e.x, e.y, e.z, 0.14, 0xf0e6d0, { yaw: -PI / 2, max: 0.82, turn: first ? 0.16 : -0.12, wear: 0.7 });
};

// ------------------------------------------------------------------ Station 88,8

/** Wellblech: ein Bogen, Wellen quer zum Gefälle und deckungsgleich mit dem Bild; Rostläufer aus der Aufnahme und dazu gemalt */
function wavy(w: number, d: number, s: number): THREE.BufferGeometry {
  const T = LOW_MATS.tin.tile,
    pitch = T / 16,
    nx = Math.round((w / pitch) * 8),
    g = new THREE.PlaneGeometry(w, d, nx, 10).rotateX(-PI / 2),
    p = g.getAttribute('position'),
    uv = g.getAttribute('uv'),
    col = new Float32Array(p.count * 3),
    from = Math.floor(rnd(s, 3) * 16) * pitch;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) + w / 2 + from,
      z = p.getZ(i);
    p.setY(i, 0.014 * Math.cos((x * PI * 2) / pitch - 1.06));
    uv.setXY(i, x / T, z / T + rnd(s, 4));
    const run = Math.sin(x * 7 + s) * 0.5 + Math.sin(x * 23 + s * 2) * 0.4 + (z / d) * 0.9,
      k = THREE.MathUtils.smoothstep(run, 0.35, 1.1);
    col.set([1.25 - 0.1 * k, 1.2 - 0.62 * k, 1.12 - 0.84 * k], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
/** Die sechs Bretter im Bild von `teal`: Unter- und Oberkante */
const TEAL_ROWS = [[0.724, 0.882], [0.557, 0.712], [0.393, 0.545], [0.23, 0.382], [0.065, 0.218], [0.898, 1.051]] as const;

const hut: Build = (c, p) => {
  const { x: W, y: H, z: D } = p.size!,
    s = seedOf(p),
    hx = W / 2,
    hz = D / 2,
    ROW = H / 18;
  /** Stülpschalung: jedes Brett steht unten über das nächste; Öffnungen als [x0, x1, erste Reihe, letzte Reihe) */
  const wall = (len: number, m: THREE.Matrix4, holes: [number, number, number, number][], seed: number) => {
    for (let r = 0; r < 18; r++) {
      const cuts = holes.filter((h) => r >= h[2] && r < h[3]).sort((a, b) => a[0] - b[0]);
      let x0 = -len / 2;
      const seg = (a: number, b: number) => {
        // lange Reihen aus zwei Brettern, Stoß jedes Mal woanders
        const parts = b - a > 2.2 ? [a, a + (b - a) * (0.3 + 0.4 * rnd(seed, r)), b] : [a, b];
        for (let i = 0; i + 1 < parts.length; i++) {
          const w = parts[i + 1] - parts[i] - 0.004,
            g = new THREE.BoxGeometry(w, ROW + 0.012, 0.02).toNonIndexed(),
            uv = g.getAttribute('uv'),
            q = g.getAttribute('position'),
            [v0, v1] = TEAL_ROWS[Math.floor(rnd(seed, r * 5 + i) * 6)],
            u0 = rnd(seed, r * 9 + i);
          for (let n = 0; n < q.count; n++) uv.setXY(n, q.getX(n) + u0, v0 + (v1 - v0) * (q.getY(n) / (ROW + 0.012) + 0.5));
          const sag = (rnd(seed, r * 3 + i + 30) - 0.5) * 0.006;
          g.rotateX(-0.085).rotateZ(sag / Math.max(0.5, w)).translate((parts[i] + parts[i + 1]) / 2, (r + 0.5) * ROW, 0.004 * rnd(seed, r + i * 40));
          const old = rnd(seed, r * 7 + i + 60) < 0.07,
            k = 1.05 + 0.4 * rnd(seed, r * 11 + i + 80);
          c.k.add('teal', g.applyMatrix4(m), old ? [2.4, 1.35, 0.95] : [k, k * 1.02, k]);
        }
      };
      for (const h of cuts) seg(x0, h[0]), (x0 = h[1]);
      seg(x0, len / 2);
    }
  };
  const face = (yaw: number, x: number, z: number) => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, 0, z);
  const win: [number, number, number, number] = [-1.85, -0.1, 6 * ROW, 14 * ROW],
    door: [number, number, number, number] = [0.86, 1.8, 0, 14 * ROW];
  wall(W - 0.1, face(0, 0, hz - 0.02), [[win[0], win[1], 6, 14], [door[0], door[1], 0, 14]], s);
  wall(D - 0.1, face(PI / 2, hx - 0.02, 0), [], s + 1);
  wall(D - 0.1, face(-PI / 2, -hx + 0.02, 0), [], s + 2);
  wall(W - 0.1, face(PI, 0, -hz + 0.02), [], s + 3);
  const TRIM = 0xc9c0ad;
  for (const a of [-1, 1]) for (const b of [-1, 1]) beam(c, a * (hx - 0.03), -0.3, b * (hz - 0.03), 0.13, H + 0.3, 0.13, TRIM, 0.9);
  // Steinsockel
  for (let i = 0; i < 26; i++) {
    const front = i % 2 === 0,
      u = (Math.floor(i / 2) + 0.5) / 13;
    c.k.add('concrete', new THREE.DodecahedronGeometry(0.24 + rnd(s, i + 500) * 0.09).scale(1.2, 0.75, 0.8).rotateY(rnd(s, i) * 3).translate(front ? -hx + u * W : (i % 4 === 1 ? -1 : 1) * (hx + 0.02), -0.22, front ? -hz - 0.02 : -hz + u * D), 0x9a9184, 0.8 + 0.3 * rnd(s, i + 520));
  }

  // Innen: dunkel gestrichen, damit man durchs Fenster nur das Studio sieht
  c.k.box('plain', 0, 0, -hz + 0.05, W - 0.1, H, 0.02, 0x3d332b);
  for (const q of [-1, 1]) c.k.box('plain', q * (hx - 0.05), 0, 0, 0.02, H, D - 0.1, 0x352c26);
  c.k.box('plain', 0, H - 0.06, 0, W - 0.08, 0.02, D - 0.1, 0x2a2420);
  for (let i = 0; i < 9; i++) beam(c, 0, -0.02, -hz + 0.24 + i * 0.4, W - 0.08, 0.05, 0.39, 0x6d5a44, 0.85 + 0.2 * rnd(s, i + 420));
  // Eierkartons an der Rückwand: der älteste Schallschutz der Welt
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 2; j++) {
      const g = new THREE.PlaneGeometry(0.42, 0.42, 12, 12),
        q = g.getAttribute('position');
      for (let n = 0; n < q.count; n++) q.setZ(n, 0.035 * Math.abs(Math.sin((q.getX(n) * PI) / 0.07) * Math.sin((q.getY(n) * PI) / 0.07)));
      g.computeVertexNormals();
      c.k.add('cloth', g.rotateZ((rnd(s, i * 5 + j) - 0.5) * 0.05).translate(-2 + i * 0.44, 1.28 + j * 0.44, -hz + 0.065), [0x8e8a80, 0x7d8a86, 0x9a8f7a][(i + j) % 3], 0.85);
    }
  // Pult, Regler, Mikrofon am Arm, leerer Stuhl, Kassettenregal
  beam(c, -1.05, 0.72, -1.15, 2.1, 0.045, 0.72, 0x8d6a45);
  for (const x of [-2, -0.1]) for (const z of [-1.44, -0.86]) beam(c, x, 0, z, 0.06, 0.72, 0.06, 0x6d5136);
  c.k.box('metal_dark', -0.72, 0.765, -1.1, 0.66, 0.05, 0.42, 0x33363a, 1, [0.1, 0, 0]);
  for (let i = 0; i < 8; i++) {
    c.k.box('plain', -0.98 + i * 0.075, 0.812 + 0.004 * i * 0, -1.02 + rnd(s, i + 5) * 0.08, 0.022, 0.022, 0.034, i === 3 ? 0xc4452a : 0xd8d4c8);
    c.k.cyl('plain', -0.98 + i * 0.075, 0.83, -1.2, 0.012, 0.01, 0.02, [0x3a7f86, 0xc48a2a, 0xd8d4c8][i % 3], 1, 8);
  }
  for (let i = 0; i < 5; i++) c.k.box('glow', -0.62 + i * 0.03, 0.838, -1.255, 0.016, 0.012, 0.012, i < 3 ? 0x4be08a : 0xffb03a, i < 4 ? 1.6 : 0.3);
  c.k.tube('metal_dark', [V(-0.05, 0.77, -1.4), V(-0.02, 1.25, -1.36), V(-0.5, 1.34, -1.16), V(-0.92, 1.18, -0.98)], 0.011, 0x2b2d30, 14, 6);
  c.k.add('metal', new THREE.CapsuleGeometry(0.034, 0.09, 6, 12).rotateX(0.5).translate(-0.95, 1.13, -0.95), 0xa8abad);
  c.k.cyl('gloss', -1.72, 0.765, -0.94, 0.04, 0.036, 0.09, 0xe6e0d2, 1, 14);
  c.k.cyl('metal_dark', -1.05, 0.02, -0.28, 0.24, 0.24, 0.03, 0x3a3c3f, 1, 5);
  c.k.cyl('metal_dark', -1.05, 0.04, -0.28, 0.025, 0.025, 0.4, 0x3a3c3f, 1, 10);
  c.k.box('stoff', -1.05, 0.44, -0.28, 0.46, 0.08, 0.44, 0x8a4a32, 1, [0, 0.5, 0]);
  c.k.box('stoff', -1.16, 0.62, -0.08, 0.42, 0.42, 0.06, 0x8a4a32, 1, [-0.14, 0.5, 0]);
  for (let j = 0; j < 4; j++) {
    beam(c, 0.42, 0.72 + j * 0.34, -hz + 0.2, 0.86, 0.022, 0.24, 0x7a5a3a);
    for (let i = 0; i < 24; i++) if (rnd(s, i + j * 50) > 0.1) c.k.box('gloss', 0.03 + i * 0.0335, 0.742 + j * 0.34, -hz + 0.18, 0.017 + 0.008 * rnd(s, i + j * 61), 0.108, 0.07, [0xd9d2c0, 0x2b2d30, 0xb8432c, 0x2f6f78, 0xd8a23a, 0x6d5a8a][Math.floor(rnd(s, i + j * 71) * 6)], 0.9, [0, 0, rnd(s, i + j * 81) < 0.12 ? 0.22 : 0]);
  }
  for (const [x, y, w, h, r] of [[-1.95, 0.95, 0.2, 0.28, 0.04], [-0.22, 2.2, 0.3, 0.2, -0.06], [-1.3, 2.24, 0.24, 0.17, 0.05]] as const) c.k.add('cloth', new THREE.PlaneGeometry(w, h).rotateZ(r).translate(x, y, -hz + 0.075), 0xd8cfb6, 0.8);
  bulb(c, -1.78, 1.34, -1.25, 0.045, 0.7);
  c.k.cyl('metal_dark', -1.78, 0.765, -1.25, 0.07, 0.06, 0.02, 0x3a3c3f, 1, 14);
  c.k.tube('metal_dark', [V(-1.78, 0.78, -1.25), V(-1.8, 1.2, -1.29), V(-1.78, 1.4, -1.27)], 0.009, 0x3a3c3f, 8, 6);
  c.k.lathe('blech', -1.78, 1.33, -1.25, [[0.11, 0], [0.1, 0.03], [0.045, 0.1], [0.02, 0.11]], 0x2f5a4a, 1, 18);

  // Fenster: Rahmen, Kreuz, Scheibe, Sims mit Topf und Sonnenbrille
  const wx = (win[0] + win[1]) / 2,
    ww = win[1] - win[0],
    wh = win[3] - win[2];
  for (const q of [-1, 1]) beam(c, wx + (q * ww) / 2, win[2] - 0.05, hz, 0.09, wh + 0.1, 0.07, TRIM, 0.92);
  for (const y of [win[2] - 0.09, win[3]]) beam(c, wx, y, hz, ww + 0.2, 0.09, 0.08, TRIM, 0.95);
  beam(c, wx, win[2], hz, 0.045, wh, 0.045, TRIM, 0.88);
  beam(c, wx, win[2] + wh * 0.56, hz, ww, 0.04, 0.045, TRIM, 0.88);
  c.k.box('glass', wx, win[2], hz - 0.012, ww, wh, 0.006, 0xbfd6d2);
  beam(c, wx, win[2] - 0.12, hz + 0.09, ww + 0.26, 0.04, 0.2, TRIM, 0.85);

  // Tür: aus Resten, vier Schlösser, ein Briefschlitz und die Zettel
  const dx = (door[0] + door[1]) / 2,
    dw = door[1] - door[0];
  for (let i = 0; i < 5; i++) {
    const w = dw / 5 - 0.005,
      x = door[0] + ((i + 0.5) * dw) / 5,
      g = new THREE.BoxGeometry(w, door[3] - 0.03, 0.035).toNonIndexed(),
      uv = g.getAttribute('uv'),
      q = g.getAttribute('position'),
      u0 = [0.77, 0.12, 0.35, 0.56, 0.9][i];
    for (let n = 0; n < q.count; n++) uv.setXY(n, q.getX(n) / 1.4 + u0, q.getY(n) / 1.4 + rnd(s, i + 610));
    c.k.add('scrap', g.translate(x, (door[3] - 0.03) / 2 + 0.02, hz - 0.01 + 0.004 * rnd(s, i + 600)), 0xffffff, 1.35);
  }
  for (const q of [-1, 1]) beam(c, dx + (q * dw) / 2, 0, hz, 0.1, door[3] + 0.08, 0.08, TRIM, 0.9);
  beam(c, dx, door[3], hz, dw + 0.2, 0.1, 0.08, TRIM, 0.92);
  for (const [i, y] of [0.72, 1.02, 1.2, 1.62].entries()) {
    c.k.box('metal', door[0] + 0.12, y, hz + 0.015, 0.16, 0.035, 0.012, 0x8d8a80, 1, [0, 0, (rnd(s, i + 640) - 0.5) * 0.12]);
    c.k.box(i % 2 ? 'metal' : 'chrome', door[0] + 0.15, y - 0.075, hz + 0.035, 0.055, 0.052, 0.024, i % 2 ? 0xb89a4a : 0xb8bcc0);
    c.k.add('chrome', new THREE.TorusGeometry(0.02, 0.005, 6, 12, PI).translate(door[0] + 0.15, y - 0.024, hz + 0.035), 0xc8ccd0);
  }
  c.k.box('metal', dx + 0.02, 0.98, hz + 0.013, 0.3, 0.06, 0.008, 0xb89a4a);
  const note = (t: string, x: number, y: number, w: number, h: number, r: number, col: number, ink = 0x23262a) => {
    c.k.add('cloth', new THREE.PlaneGeometry(w, h).rotateZ(r).translate(x, y, hz + 0.012 + rnd(s, Math.round(x * 90)) * 0.003), col, 0.95);
    c.k.add('plain', new THREE.CircleGeometry(0.008, 8).translate(x - Math.sin(r) * h * 0.42, y + Math.cos(r) * h * 0.42, hz + 0.018), 0xc4452a);
    const lines = t.split('/');
    lines.forEach((q, i) => {
      const u = (lines.length / 2 - i - 0.5) * (h * 0.8) * (1 / lines.length);
      paint(c, q, x - Math.sin(r) * u, y + Math.cos(r) * u, hz + 0.019, Math.min(0.075, (h * 0.95) / lines.length), ink, { hand: true, turn: r, max: w * 0.88 });
    });
  };
  note('ON AIR./go away.', dx + 0.1, 1.72, 0.24, 0.17, 0.05, 0xe9e2cc);
  note('still no.', dx + 0.22, 1.48, 0.2, 0.09, -0.08, 0xe6d27a);
  note('Kutter:/Fisch in den Eimer./Nicht klopfen.', dx + 0.06, 1.31, 0.26, 0.19, 0.03, 0xd8e0dc);
  // Fußmatte, Fischeimer, Gummistiefel, Angelrute an der Wand
  c.k.box('cloth', dx, 0.001, hz + 0.34, 0.78, 0.022, 0.44, 0x6a5238, 0.8);
  paint(c, 'NOT TODAY', dx, 0.026, hz + 0.34, 0.17, 0x1f1a14, { tilt: -PI / 2, wear: 0.65 });
  c.k.lathe('blech', dx + 0.66, 0, hz + 0.2, [[0.1, 0], [0.115, 0.02], [0.145, 0.27], [0.155, 0.28], [0.145, 0.285], [0.135, 0.26], [0.1, 0.05], [0, 0.05]], 0x3f6f86, 1, 20);
  for (const q of [0, 1]) {
    c.k.add('gloss', new THREE.CylinderGeometry(0.062, 0.052, 0.3, 12).translate(-2.2 + q * 0.16, 0.19, hz + 0.16), 0x2f4a35, 0.85);
    c.k.add('gloss', new THREE.SphereGeometry(0.062, 12, 8).scale(0.85, 0.65, 1.75).translate(-2.2 + q * 0.16, 0.045, hz + 0.21 + q * 0.03), 0x2f4a35, 0.8);
  }
  c.k.tube('gloss', [V(0.3, 0, hz + 0.42), V(0.33, 1.2, hz + 0.14), V(0.38, 2.3, hz + 0.06)], 0.009, 0x3a2616, 12, 6);

  // Vordach: Pfosten, Balken, Wellblech, leicht nach vorn geneigt
  const fz = hz + 1.11;
  for (const q of [-1, 1]) {
    c.k.add('drift', trunk([V(q * (hx - 0.1), -0.9, fz), V(q * (hx - 0.12), 1.2, fz + 0.02), V(q * (hx - 0.1), H - 0.05, fz)], () => 0.065, s + 60 + q, { seg: 8, around: 9 }), DRIFT, 0.8);
    c.k.add('drift', trunk([V(q * (hx - 0.12), H - 0.55, fz), V(q * (hx - 0.55), H - 0.08, fz)], () => 0.03, s + q + 5, { seg: 3, around: 7 }), DRIFT, 0.8);
  }
  beam(c, 0, H - 0.1, fz, W + 0.4, 0.1, 0.1);
  const slope = 0.055;
  for (let i = 0; i < 6; i++) {
    const w = 0.96;
    c.k.add('tin', wavy(w, D + 1.75, s + i).rotateX(slope).translate(-hx - 0.24 + 0.46 + i * 0.93, H + 0.13 + (i % 2) * 0.012, 0.52), 0xffffff);
  }
  for (const z of [-hz - 0.28, 0, hz + 1.2]) beam(c, 0, H + 0.04 - (z - 0.52) * slope, z, W + 0.5, 0.05, 0.07, 0x6a5a48);
  // Bohlen der Veranda, Stufe
  for (let i = 0; i < 9; i++) beam(c, 0, -0.045, hz + 0.075 + i * 0.133, W - 0.02 * rnd(s, i), 0.046, 0.124, DRIFT, 0.8 + 0.35 * rnd(s, i + 700));
  beam(c, 0, -0.4, hz + 1.19, W, 0.36, 0.03, DRIFT, 0.75);

  // Schild über dem Fenster; das rote ON AIR über der Tür
  c.k.add('drift', plank(1.9, 0.36, 0.035, s + 80).rotateZ(0.015).translate(-0.98, 2.44, hz + 0.07), tint(0x20292c, 'drift', 0.05));
  paint(c, 'STATION 88,8', -0.98, 2.44, hz + 0.094, 0.31, 0xf2c14e, { turn: 0.015, max: 1.72 });
  c.k.box('metal_dark', dx, 2.28, hz + 0.09, 0.62, 0.24, 0.13, 0x24272a);
  c.k.box('glow', dx, 2.31, hz + 0.157, 0.55, 0.18, 0.006, 0xff2413, 1.15);
  c.paint.push({ ...at2(c, 'ON AIR', dx, 2.4, hz + 0.162, 0.17), color: 0x2a0503 });
  bulbRed(c, dx, 2.4, hz + 0.3);
  // Lichterkette unter dem Vordach
  festoon(c, V(-hx + 0.05, H - 0.14, fz), V(0.05, H - 0.14, fz), 0.16, 0.34);
  festoon(c, V(0.05, H - 0.14, fz), V(hx - 0.05, H - 0.14, fz), 0.2, 0.34);

  // Dachaufbauten: Yagi, Stabantenne, Schüssel mit Aufkleber, Kabelbündel zum Mast
  const roof = H + 0.18;
  c.k.cyl('metal', -1.7, roof - 0.1, -1.2, 0.022, 0.022, 1.9, 0x9aa0a2, 1, 8);
  c.k.cyl('metal', -1.7, roof + 1.7, -1.2, 0.012, 0.012, 1.5, 0x9aa0a2, 1, 6, 'x');
  for (let i = 0; i < 7; i++) c.k.cyl('metal', -2.35 + i * 0.22, roof + 1.7, -1.2, 0.006, 0.006, 0.72 - i * 0.055, 0xb0b4b4, 1, 5, 'z');
  c.k.cyl('metal', 2, roof - 0.1, -1.35, 0.018, 0.006, 3.2, 0xb0b4b4, 1, 6);
  c.k.add('blech', new THREE.SphereGeometry(0.42, 24, 8, 0, PI * 2, 0, 0.75).rotateX(2.2).rotateZ(0.4).translate(0.7, roof + 0.62, -1.1), 0xd2d0c6, 0.9);
  c.k.cyl('metal_dark', 0.7, roof - 0.1, -1.25, 0.03, 0.03, 0.6, 0x55585a, 1, 8);
  // zum Gittermast (Ort in lowtide.ts: 4,9 m nach rechts, 6 m nach hinten)
  for (let i = 0; i < 4; i++) c.k.tube('plain', sagging(V(hx - 0.2, H + 0.1 + i * 0.03, -hz + 0.1 + i * 0.05), V(4.9 - 0.7, 3 + i * 0.1, -6 + 0.8), 0.45 + i * 0.09, 12), 0.013, [0x1c1d1e, 0x2a2b2c, 0x5a2a22, 0x1c1d1e][i], 14, 5);
};
const at2 = (c: Low, t: string, x: number, y: number, z: number, h: number) => {
  const q = c.ink.text(t, 104, { font: '"Chakra Petch"', weight: 700, spacing: 0.1 });
  return { cell: q.cell, m: c.at.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), w: h * q.aspect, h };
};
const bulbRed = (c: Low, x: number, y: number, z: number) => c.bulbs.push({ p: V(x, y, z).applyMatrix4(c.at), r: 0, halo: 1.2, color: 0xff2a14 });

const lattice: Build = (c, p) => {
  const H = p.size!.y,
    half = (y: number) => (y < 24 ? 0.95 - 0.68 * (y / 24) : 0.27),
    BAY = 1.55,
    n = Math.floor(H / BAY),
    corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const col = (y: number) => (Math.floor(y / 4.65) % 2 ? 0xd9d6cc : 0xb8432c);
  const bar = (a: THREE.Vector3, b: THREE.Vector3, r: number, color: number) => {
    const d = b.clone().sub(a),
      L = d.length(),
      g = grain(new THREE.BoxGeometry(r * 2, L, r * 2), 1, Math.round(a.y * 31 + a.x * 7));
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.normalize()));
    c.k.add('metal', g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color, 0.85 + 0.15 * rnd(Math.round(a.y * 9), Math.round(a.x * 9)));
  };
  for (let i = 0; i < n; i++) {
    const y0 = i * BAY - (i ? 0 : 0.6),
      y1 = (i + 1) * BAY,
      a = half(Math.max(0, y0)),
      b = half(y1);
    corners.forEach(([sx, sz], j) => {
      const [tx, tz] = corners[(j + 1) % 4];
      bar(V(sx * a, y0, sz * a), V(sx * b, y1, sz * b), 0.03, col(y0 + 0.1));
      bar(V(sx * b, y1, sz * b), V(tx * b, y1, tz * b), 0.016, col(y0 + 0.1));
      bar(V(sx * a, Math.max(0, y0), sz * a), V(tx * b, y1, tz * b), 0.013, col(y0 + 0.1));
      bar(V(tx * a, Math.max(0, y0), tz * a), V(sx * b, y1, sz * b), 0.013, col(y0 + 0.1));
    });
  }
  // Steigleiter, unten ein Gitter mit Schild
  for (let y = 0.4; y < H - 1; y += 0.31) c.k.cyl('metal', 0, y, half(y) - 0.06, 0.011, 0.011, 0.36, 0xa8a89e, 0.9, 5, 'x');
  c.k.box('mesh', 0, 0.25, 0.94, 1.8, 2.6, 0.01, 0xb0b4b4);
  c.k.add('drift', plank(0.92, 0.46, 0.03, 5).rotateZ(-0.03).translate(0.05, 1.62, 1), tint(0xc9a22c));
  paint(c, 'IF YOU CAN READ THIS', 0.05, 1.71, 1.022, 0.1, 0x1c1a16, { turn: -0.03, max: 0.8 });
  paint(c, 'IT IS TOO CLOSE', 0.05, 1.55, 1.022, 0.1, 0x1c1a16, { turn: -0.03, max: 0.8 });
  // Dipole, Richtfunk, Spitze
  for (const [y, yaw] of [[17, 0.3], [20.4, 2.2], [23.6, 4.1]] as const) {
    const x = Math.cos(yaw),
      z = -Math.sin(yaw),
      r = half(y);
    c.k.tube('metal', [V(x * r, y, z * r), V(x * (r + 0.7), y, z * (r + 0.7))], 0.018, 0xc8c8be, 2, 6);
    c.k.cyl('metal', x * (r + 0.7), y - 0.75, z * (r + 0.7), 0.016, 0.016, 1.5, 0xc8c8be, 1, 6);
  }
  c.k.add('blech', new THREE.CylinderGeometry(0.42, 0.42, 0.3, 24).rotateZ(PI / 2).rotateY(0.6).translate(0.62, 14.2, 0.4), 0xe0dcd0, 0.95);
  c.k.add('blech', new THREE.CylinderGeometry(0.3, 0.3, 0.26, 24).rotateZ(PI / 2).rotateY(2.8).translate(-0.62, 12.4, 0.2), 0xe0dcd0, 0.9);
  c.k.cyl('metal', 0, n * BAY, 0, 0.03, 0.012, 3.4, 0xd9d6cc, 1, 8);
  // Abspannseile bis in den Hang
  for (const [yaw, dist] of [[0.5, 9], [2.55, 9.5], [4.7, 8.5]] as const)
    for (const y of [15.5, 25]) {
      const x = Math.cos(yaw) * dist,
        z = -Math.sin(yaw) * dist,
        gy = c.ground(p.pos.x + x, p.pos.z + z) - p.pos.y;
      c.k.tube('metal_dark', sagging(V(Math.cos(yaw) * half(y), y, -Math.sin(yaw) * half(y)), V(x, gy + 0.18, z), 0.35, 10), 0.008, 0x6a6c6c, 10, 4);
      c.k.box('concrete', x, gy - 0.3, z, 0.42, 0.5, 0.42, 0x9a968c);
    }
};

const telescope: Build = (c) => {
  // Münzfernrohr, das keiner mehr leert
  c.k.lathe('blech', 0, 0, 0, [[0.21, -0.1], [0.21, 0.03], [0.12, 0.08], [0.085, 0.2], [0.07, 0.85], [0.1, 0.98], [0.1, 1.02]], 0x3f5f66, 1, 22);
  c.k.box('blech', 0, 1.02, 0, 0.09, 0.16, 0.24, 0x3f5f66, 0.9);
  const m = new THREE.Matrix4().makeRotationX(0.09).setPosition(0, 1.3, 0);
  c.k.add('blech', new THREE.SphereGeometry(0.17, 22, 16).scale(1.35, 0.95, 1.5).applyMatrix4(m), 0x3f5f66, 1.05);
  for (const q of [-1, 1]) {
    c.k.add('metal_dark', new THREE.CylinderGeometry(0.062, 0.055, 0.2, 18).rotateX(PI / 2).translate(q * 0.095, 0.01, -0.3).applyMatrix4(m), 0x2a2c2e);
    c.k.add('gloss', new THREE.CylinderGeometry(0.05, 0.05, 0.01, 18).rotateX(PI / 2).translate(q * 0.095, 0.01, -0.4).applyMatrix4(m), 0x141c26);
    c.k.add('metal_dark', new THREE.CylinderGeometry(0.03, 0.036, 0.08, 14).rotateX(PI / 2).translate(q * 0.05, 0.01, 0.27).applyMatrix4(m), 0x1c1d1e);
    c.k.add('chrome', new THREE.TorusGeometry(0.07, 0.011, 8, 16, PI).rotateZ(q > 0 ? -PI / 2 : PI / 2).translate(q * 0.225, 0, 0.04).applyMatrix4(m), 0xb8bcc0);
  }
  c.k.box('chrome', 0, 1.36, 0.245, 0.07, 0.022, 0.012, 0xc8ccd0);
};

export const LOWTIDE_BUILD: Partial<Record<HubPiece['kind'], Build>> = { rope, lantern, waymark, arch, firepit, log, hammock, dinghy, hut, lattice, telescope };
