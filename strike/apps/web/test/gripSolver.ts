import * as THREE from 'three';
import type { figure } from './figure';

/**
 * Legt die Finger der Figuren an die Waffe: Die Haltung stammt aus der Ego-Ansicht, deren Hände kleiner sind; an den
 * größeren Händen der Figuren schwebten die Finger wie Krallen um den Schaft. Rechnet einmal vorab (gripFit.ts).
 */
type Fig = ReturnType<typeof figure>;
export const NAMES = ['index', 'middle', 'ring', 'pinky', 'thumb'] as const;
interface Joint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  axis: THREE.Vector3;
  i: number;
  extra?: { axis: THREE.Vector3; i: number };
}
export interface Tri {
  t: THREE.Triangle;
  c: THREE.Vector3;
  r: number;
}

/** Dreiecke eines Objekts (Welt) höchstens `far` von `near` entfernt */
export function trianglesOf(root: THREE.Object3D, near: THREE.Vector3, far: number, keep: (m: THREE.Mesh, i: number) => boolean = () => true): Tri[] {
  const out: Tri[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const P = m.geometry.getAttribute('position'), I = m.geometry.index, n = I ? I.count : P.count;
    const sk = m as THREE.SkinnedMesh;
    const at = (k: number) => {
      const v = new THREE.Vector3().fromBufferAttribute(P, k);
      if (sk.isSkinnedMesh) sk.applyBoneTransform(k, v);
      return v.applyMatrix4(m.matrixWorld);
    };
    const cache = new Map<number, THREE.Vector3>();
    const get = (k: number) => cache.get(k) ?? (cache.set(k, at(k)), cache.get(k)!);
    for (let j = 0; j < n; j += 3) {
      const ids = [0, 1, 2].map((k) => (I ? I.getX(j + k) : j + k));
      if (!keep(m, ids[0])) continue;
      const [a, b, c] = ids.map(get);
      const mid = a.clone().add(b).add(c).divideScalar(3), r = Math.max(mid.distanceTo(a), mid.distanceTo(b), mid.distanceTo(c));
      if (mid.distanceTo(near) - r < far) out.push({ t: new THREE.Triangle(a, b, c), c: mid, r });
    }
  });
  return out;
}

const _c = new THREE.Vector3();
export function distance(p: THREE.Vector3, tris: Tri[]) {
  let best = 1;
  for (const { t, c, r } of tris) {
    if (p.distanceTo(c) - r >= best) continue;
    best = Math.min(best, p.distanceTo(t.closestPointToPoint(p, _c)));
  }
  return best;
}

export class Hand {
  readonly joints: Joint[];
  readonly bone: THREE.Bone;
  constructor(
    readonly f: Fig,
    readonly side: 'l' | 'r',
    readonly pads: number[][],
    readonly palmPad: number,
  ) {
    this.joints = (f.rig as unknown as { fingers: Record<'l' | 'r', Joint[]> }).fingers[side];
    this.bone = f.bone(`hand_${side}`) as THREE.Bone;
  }
  /** Finger beugen wie im Spiel (rig.ts, curl) */
  set(c: number[]) {
    const q = new THREE.Quaternion(), rad = Math.PI / 180;
    for (const j of this.joints) {
      j.bone.quaternion.copy(j.rest).premultiply(q.setFromAxisAngle(j.axis, c[j.i] * rad));
      if (j.extra) j.bone.quaternion.premultiply(q.setFromAxisAngle(j.extra.axis, (c[j.extra.i] ?? 0) * rad));
    }
    this.bone.updateMatrixWorld(true);
  }
  /** Handgelenk in der Welt setzen (und ausrichten) */
  put(p: THREE.Vector3, q?: THREE.Quaternion) {
    const parent = this.bone.parent!;
    this.bone.position.copy(parent.worldToLocal(p.clone()));
    if (q) this.bone.quaternion.copy(parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
    this.bone.updateMatrixWorld(true);
  }
  at(n: string) {
    return this.f.at(`${n}_${this.side}`);
  }
  /** Glied k (1..3) eines Fingers als Strecke; das Endglied reicht bis kurz vor die Kuppe */
  segment(f: string, k: number): [THREE.Vector3, THREE.Vector3] {
    const a = this.at(`${f}_0${k}`);
    if (k < 3) return [a, this.at(`${f}_0${k + 1}`)];
    const b = this.at(`${f}_02`);
    return [a, a.clone().add(a.clone().sub(b).multiplyScalar(0.62))];
  }
  /** Abstand der Haut zur Waffe (m), negativ = steckt darin */
  gap(f: string, k: number, tris: Tri[]) {
    const [a, b] = this.segment(f, k);
    let d = 1;
    for (const x of k === 3 ? [0.35, 0.7, 1] : [0.3, 0.6, 0.9]) d = Math.min(d, distance(a.clone().lerp(b, x), tris));
    return d - this.pad(f, k);
  }
  pad(f: string, k: number) {
    return this.pads[f === 'thumb' ? 3 : 0][k - 1] ?? this.pads[0][k - 1];
  }
  /** Richtung aus der Handfläche heraus */
  palm() {
    const i = this.at('index_01'), p = this.at('pinky_01'), w = this.at('hand');
    const n = i.sub(w).cross(p.sub(w)).normalize();
    return this.side === 'l' ? n.negate() : n;
  }
}

/** Haut der Hand: Punkte mit dem Knochen, an dem sie hauptsächlich hängen */
function skinPoints(f: Fig, side: string) {
  let body!: THREE.SkinnedMesh;
  f.c.root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh && (!body || m.geometry.getAttribute('position').count > body.geometry.getAttribute('position').count)) body = m;
  });
  body.skeleton.update();
  const P = body.geometry.getAttribute('position'), si = body.geometry.getAttribute('skinIndex'), sw = body.geometry.getAttribute('skinWeight');
  const re = new RegExp(`^(hand|index_0|middle_0|ring_0|pinky_0|thumb_0).*_${side}$`), out: { v: THREE.Vector3; b: string }[] = [];
  for (let i = 0; i < P.count; i++) {
    let k = 0;
    for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j;
    const b = body.skeleton.bones[si.getComponent(i, k)].name;
    if (!re.test(b)) continue;
    const v = new THREE.Vector3().fromBufferAttribute(P, i);
    body.applyBoneTransform(i, v);
    out.push({ v: v.applyMatrix4(body.matrixWorld), b });
  }
  return { body, points: out };
}

/** Haut einer Hand als Hindernis für die andere */
export function handSkin(f: Fig, side: 'l' | 'r', near: THREE.Vector3): Tri[] {
  const { body } = skinPoints(f, side), si = body.geometry.getAttribute('skinIndex'), re = new RegExp(`^(hand|index|middle|ring|pinky|thumb).*_${side}$`);
  return trianglesOf(body, near, 0.15, (m, i) => m === body && re.test(body.skeleton.bones[si.getX(i)].name));
}

/** Dicke der Handschuhe je Glied (Mittel der vier Finger), des Daumens und der Handfläche, an der gestreckten Hand gemessen */
export function thickness(f: Fig, side: 'l' | 'r') {
  const h = new Hand(f, side, [[0, 0, 0], [], [], [0, 0, 0]], 0);
  h.set(new Array(17).fill(0));
  const { points } = skinPoints(f, side);
  const of = (x: string, k: number) => {
    const [a, b] = h.segment(x, k), d = b.clone().sub(a), L = d.length();
    d.normalize();
    const j = h.joints[NAMES.indexOf(x as 'index') * 3 + k - 1];
    const pd = j.axis.clone().transformDirection(j.bone.parent!.matrixWorld).cross(d).normalize();
    const s = points.map((q) => q.v.clone().sub(a)).filter((q) => q.dot(d) > 0.15 * L && q.dot(d) < 1.05 * L && q.clone().addScaledVector(d, -q.dot(d)).length() < 0.03);
    // nur die Haut genau unter dem Finger, sonst zählt der Nachbar mit
    const under = s.filter((q) => {
      const p = q.clone().addScaledVector(d, -q.dot(d)), y = p.dot(pd);
      return y > 0 && p.addScaledVector(pd, -y).length() < 0.007;
    });
    return under.length ? Math.max(...under.map((q) => q.dot(pd))) : NaN;
  };
  const avg = (v: number[]) => {
    const ok = v.filter((x) => x > 0.004 && x < 0.028);
    return ok.reduce((a, b) => a + b, 0) / Math.max(1, ok.length) || 0.01;
  };
  const four = [1, 2, 3].map((k) => avg(NAMES.slice(0, 4).map((x) => of(x, k))));
  const thumb = [1, 2, 3].map((k) => avg([of('thumb', k)]));
  const w = h.at('hand'), n = h.palm(), m = h.at('middle_01'), dir = m.clone().sub(w), L = dir.length(), across = n.clone().cross(dir).normalize();
  dir.normalize();
  const palm = points.map((q) => q.v.clone().sub(w)).filter((q) => q.dot(dir) > 0.65 * L && q.dot(dir) < 0.95 * L && Math.abs(q.dot(across)) < 0.025);
  return { pads: [four, [], [], thumb], palm: median(palm.map((q) => q.dot(n)).filter((y) => y > 0.004)) };
}

const median = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
/** nur Dreiecke in Reichweite des Fingers (schneller) */
const close = (h: Hand, f: string, tris: Tri[]) => {
  const p = h.at(`${f}_01`);
  return tris.filter((t) => p.distanceTo(t.c) - t.r < 0.13);
};
const miss = (g: number) => (g < 0 ? -g * 7 : g);

/** Finger anlegen: kleinste Abweichung von der Vorlage, bei der er anliegt und nicht eindringt */
export function layFinger(h: Hand, f: (typeof NAMES)[number], c: number[], all: Tri[]) {
  const tris = close(h, f, all);
  const n = NAMES.indexOf(f) * 3, base = [...c];
  let best = Infinity, out = base;
  const scan = (from: number[], span: number, step: number) => {
    for (let a = -span; a <= span; a += step)
      for (let b = -span; b <= span; b += step)
        for (let e = -span; e <= span; e += step * 2) {
          const t = [...from];
          t[n] = Math.max(-5, Math.min(90, from[n] + a));
          t[n + 1] = Math.max(0, Math.min(100, from[n + 1] + b));
          t[n + 2] = Math.max(0, Math.min(65, from[n + 2] + b * 0.4 + e * 0.6));
          h.set(t);
          const g1 = h.gap(f, 1, tris), g2 = h.gap(f, 2, tris), g3 = h.gap(f, 3, tris);
          const turn = Math.hypot(t[n] - base[n], t[n + 1] - base[n + 1], t[n + 2] - base[n + 2]);
          const s = miss(g1) * 35 + miss(g2) * 70 + miss(g3) * 100 + turn * 0.01;
          if (s < best) ((best = s), (out = t));
        }
  };
  scan(base, 36, 12);
  scan(out, 8, 4);
  for (let k = 0; k < 3; k++) c[n + k] = out[n + k];
  h.set(c);
}

/** Daumen ebenso, zusätzlich mit seinem Schwenk */
export function layThumb(h: Hand, c: number[], all: Tri[]) {
  const tris = close(h, 'thumb', all);
  const base = [...c];
  let best = Infinity, out = base;
  const scan = (from: number[], span: number, step: number) => {
    for (let a = -span; a <= span; a += step)
      for (let b = -span; b <= span; b += step)
        for (let d = -span; d <= span; d += step) {
          const t = [...from];
          t[12] = Math.max(-10, Math.min(55, from[12] + a));
          t[13] = Math.max(0, Math.min(65, from[13] + b));
          t[14] = Math.max(0, Math.min(65, t[13] * 0.9));
          t[15] = Math.max(-25, Math.min(75, from[15] + d));
          h.set(t);
          const turn = Math.hypot(t[12] - base[12], t[13] - base[13], t[14] - base[14], t[15] - base[15]);
          const s = miss(h.gap('thumb', 2, tris)) * 60 + miss(h.gap('thumb', 3, tris)) * 100 + turn * 0.012;
          if (s < best) ((best = s), (out = t));
        }
  };
  scan(base, 36, 12);
  scan(out, 8, 4);
  for (let i = 12; i < 16; i++) c[i] = out[i];
  h.set(c);
}
