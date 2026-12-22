/**
 * Entwicklerwerkzeug (nicht Teil des Builds): berechnet die Griffhaltungen der Ego-Arme je Waffe.
 *
 *   npx vite --port 5199   →   http://localhost:5199/dev/grips.html
 *
 * Vorgegeben sind je Waffe nur Griffachse, Abzug und Vorderschaft (SPEC, in Metern im Waffenraum). Der Löser schiebt
 * die Handfläche an die Oberfläche des Modells, schließt dann jedes Fingerglied, bis es anliegt, und sucht für den
 * rechten Zeigefinger die Haltung mit der Fingerkuppe am Abzug. Ergebnis: window.info → src/game/render/grips.gen.ts.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { WEAPONS } from '@strike/shared';
import { buildWeaponModel, preloadWeaponModels } from '../src/game/render/weaponModels';
import { FINGERS, FpArms, gripToWorld, preloadFpArms, type Grip, type Side } from '../src/game/render/fparms';
import { ARM, WEAPON_POSE } from '../src/game/render/grips';
import { RevolverRig } from '../src/game/render/revolver';
import { MagRig } from '../src/game/render/magazine';

type V = [number, number, number];
interface GripSpec { gc: V; gd: V; /** Eindrehung der Hand um die Griffachse (Grad) */ a: number; /** z des Griffrückens auf Höhe des Abzugs (dort sitzt die Daumengabel) */ bz: number; /** Tiefe der Daumengabel (Handschuhdicke) */ in?: number; tr?: V; /** Höhe des Zeigefinger-Knöchels über dem Abzug */ up?: number; th?: V }
interface HoldSpec { at: V; f: V; t: V; along?: number; th?: V }
interface Spec { r: GripSpec | HoldSpec; l?: GripSpec | HoldSpec | 'support' }
const under = (z: number, y: number): HoldSpec => ({ at: [0, y, z], f: [0.8, 0.14, -0.58], t: [-0.58, 0, -0.8], along: 0.012 });
/** Magazin von links umfassen, Finger um die Vorderkante */
const mag = (z: number, y: number): HoldSpec => ({ at: [0, y, z], f: [0.42, 0.2, -0.88], t: [0.1, 0.95, 0.2], along: 0 });
/** Magazinboden bzw. Ladeöffnung von unten */
const palmUp = (z: number, y: number): HoldSpec => ({ at: [0, y, z], f: [0.75, 0.1, -0.65], t: [-0.65, 0, -0.75], along: 0.01 });
const MAG: Record<string, HoldSpec> = {
  p9: palmUp(0, -0.07), vector45: palmUp(0, -0.055), magnum: mag(-0.08, 0.035), wasp: mag(0, -0.12), mako: mag(-0.137, -0.066), breacher: palmUp(-0.1, 0.02),
  tempest: palmUp(-0.13, 0.03), ak: mag(-0.15, -0.03), m4: mag(-0.125, -0.045), falcon: mag(0.13, -0.05), marksman: mag(-0.11, -0.05), awm: palmUp(-0.1, -0.055), scout: palmUp(-0.1, 0.03),
};
const SPEC: Record<string, Spec> = {
  p9: { r: { gc: [0, -0.017, 0.0015], gd: [0, -0.94, 0.35], a: 4, bz: 0.022, in: 0.018, tr: [0, 0.014, -0.06], up: -0.006, th: [-0.021, 0.02, -0.045] }, l: 'support' },
  vector45: { r: { gc: [0, -0.007, -0.002], gd: [0, -0.94, 0.34], a: 4, bz: 0.022, in: 0.012, tr: [0, 0.026, -0.044], up: -0.006, th: [-0.02, 0.034, -0.035] }, l: 'support' },
  magnum: { r: { gc: [0, -0.01, 0], gd: [0, -0.9, 0.42], a: 4, bz: 0.013, in: 0.016, tr: [0, 0.001, -0.067], up: 0.004, th: [-0.021, 0.022, -0.035] }, l: 'support' },
  wasp: { r: { gc: [0, 0.006, 0.004], gd: [0, -1, 0.02], a: 4, bz: 0.03, tr: [0, 0.037, -0.05] }, l: 'support' },
  mako: { r: { gc: [0, -0.016, -0.003], gd: [0, -0.9, 0.42], a: 4, bz: 0.019, in: 0.01, tr: [0, 0.004, -0.042] }, l: { at: [0, 0.008, -0.187], f: [0.4, 0, -0.92], t: [0, 1, 0], along: 0.02 } },
  breacher: { r: { gc: [0, -0.023, -0.009], gd: [0, -0.94, 0.35], a: 4, bz: 0.016, in: 0.018, tr: [0, 0.0, -0.054] }, l: under(-0.325, -0.02) },
  tempest: { r: { gc: [0, -0.015, -0.004], gd: [0, -0.94, 0.35], a: 4, bz: 0.012, in: 0.014, tr: [0, 0.013, -0.05] }, l: under(-0.28, 0.028) },
  ak: { r: { gc: [0, 0.02, 0.003], gd: [0, -1, 0.05], a: 4, bz: 0.027, up: -0.005, tr: [0, 0.052, -0.055] }, l: under(-0.27, 0.06) },
  m4: { r: { gc: [0, -0.016, 0.004], gd: [0, -0.86, 0.5], a: 4, bz: 0.026, in: .022, tr: [0, 0.02, -0.036] }, l: under(-0.24, 0.045) },
  falcon: { r: { gc: [0, -0.016, 0.004], gd: [0, -0.98, 0.2], a: 4, bz: 0.022, in: 0.013, tr: [0, 0.02, -0.053] }, l: under(-0.2, 0.035) },
  marksman: { r: { gc: [0, -0.073, 0.045], gd: [0, -0.9, 0.44], a: 4, bz: 0.055, tr: [0, -0.035, -0.024] }, l: under(-0.27, -0.01) },
  awm: { r: { gc: [0, -0.037, 0.019], gd: [0, -0.98, 0.2], a: 4, bz: 0.03, in: 0.014, tr: [0, -0.03, -0.027] }, l: under(-0.27, -0.01) },
  scout: { r: { gc: [0, 0.03, 0.02], gd: [0, -0.9, 0.44], a: 4, bz: 0.035, tr: [0, 0.013, -0.039] }, l: under(-0.22, 0.03) },
  knife: { r: { at: [0.004, -0.018, 0.015], f: [-0.3, 0.2, -0.93], t: [-0.2, 0.75, -0.63], along: -0.01 } },
  frag: { r: { at: [0, -0.02, 0], f: [-0.25, 0.3, -0.92], t: [-0.1, 0.9, 0.42], along: 0.012 } },
  flash: { r: { at: [0, -0.01, 0], f: [-0.3, 0.12, -0.95], t: [0, 0.99, 0.12], along: 0.004 } },
  smoke: { r: { at: [0, -0.01, 0], f: [-0.3, 0.12, -0.95], t: [0, 0.99, 0.12], along: 0.004 } },
  fire: { r: { at: [0, -0.01, 0], f: [-0.3, 0.12, -0.95], t: [0, 0.99, 0.12], along: 0.004 } },
};

/** Punktwolke der Oberfläche mit Rasterindex: kleinster Abstand Strecke ↔ Oberfläche */
class Cloud {
  private cells = new Map<string, number[]>();
  private readonly h = 0.012;
  add(p: THREE.Vector3) {
    const k = `${Math.floor(p.x / this.h)},${Math.floor(p.y / this.h)},${Math.floor(p.z / this.h)}`;
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    c.push(p.x, p.y, p.z);
  }
  mesh(root: THREE.Object3D, step = 0.0022) {
    root.updateMatrixWorld(true);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3();
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry, P = g.getAttribute('position'), I = g.index, n = I ? I.count : P.count;
      const at = (i: number, v: THREE.Vector3) => v.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(m.matrixWorld);
      for (let i = 0; i < n; i += 3) {
        at(i, a); at(i + 1, b); at(i + 2, c);
        const L = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
        const k = Math.min(200, Math.max(1, Math.ceil(L / step)));
        for (let u = 0; u <= k; u++) for (let v = 0; v <= k - u; v++) this.add(q.copy(a).multiplyScalar((k - u - v) / k).addScaledVector(b, u / k).addScaledVector(c, v / k));
      }
    });
  }
  /** Abstand der Strecke a–b, höchstens `max` */
  dist(a: THREE.Vector3, b: THREE.Vector3, max: number) {
    const h = this.h;
    let best = max * max;
    const d = b.clone().sub(a), l2 = d.lengthSq();
    const lo = (k: 'x' | 'y' | 'z') => Math.floor((Math.min(a[k], b[k]) - max) / h), hi = (k: 'x' | 'y' | 'z') => Math.floor((Math.max(a[k], b[k]) + max) / h);
    for (let x = lo('x'); x <= hi('x'); x++) for (let y = lo('y'); y <= hi('y'); y++) for (let z = lo('z'); z <= hi('z'); z++) {
      const c = this.cells.get(`${x},${y},${z}`);
      if (!c) continue;
      for (let i = 0; i < c.length; i += 3) {
        const px = c[i] - a.x, py = c[i + 1] - a.y, pz = c[i + 2] - a.z;
        const t = l2 ? Math.max(0, Math.min(1, (px * d.x + py * d.y + pz * d.z) / l2)) : 0;
        const e = (px - d.x * t) ** 2 + (py - d.y * t) ** 2 + (pz - d.z * t) ** 2;
        if (e < best) best = e;
      }
    }
    return Math.sqrt(best);
  }
}

await Promise.all([preloadWeaponModels(), preloadFpArms()]);
const root = new THREE.Group();
const arms = new FpArms('raven');
root.add(arms.object);
const S = ARM.scale / ARM.holder; // Handgröße im Waffenraum
const frame = { ...ARM.rifle, scale: S };
/** Radien der Fingerglieder und des Handtellers (Meter, unskaliert) */
const RAD = [0.0098, 0.0092, 0.0082];
const PALM = 0.0125;
const n3 = (v: V) => new THREE.Vector3(...v).normalize();
const arr = (v: THREE.Vector3): V => [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)];
const at = (n: string) => arms.bones[n].getWorldPosition(new THREE.Vector3());
const I4 = new THREE.Matrix4();
const OPEN = [14, 24, 12, 14, 24, 12, 14, 24, 12, 14, 24, 12, 0, 10, 10, 0, 0];

function apply(s: Side, g: Grip) {
  const T = gripToWorld(g, s, I4);
  arms.update(s === 'r' ? T : last.r, s === 'l' ? T : last.l, frame);
}
const last: Record<Side, ReturnType<typeof gripToWorld> | null> = { r: null, l: null };

function solve(s: Side, spec: GripSpec | HoldSpec, cloud: Cloud): Grip {
  const palmSign = s === 'l' ? 1 : -1;
  let f: THREE.Vector3, t: THREE.Vector3, target: THREE.Vector3, along: number;
  if ('gd' in spec) {
    t = n3(spec.gd).negate();
    const fw = new THREE.Vector3(0, 0, -1).addScaledVector(t, t.z).normalize();
    const a = (spec.a * Math.PI) / 180;
    f = fw.multiplyScalar(Math.cos(a)).add(new THREE.Vector3(-palmSign * -1, 0, 0).multiplyScalar(Math.sin(a))).normalize();
    target = new THREE.Vector3(...spec.gc);
    along = 0;
  } else {
    f = n3(spec.f);
    t = n3(spec.t);
    t.addScaledVector(f, -t.dot(f)).normalize();
    target = new THREE.Vector3(...spec.at);
    along = spec.along ?? 0;
  }
  const n = new THREE.Vector3().crossVectors(f, t).multiplyScalar(palmSign);
  const g: Grip = { p: [0, 0, 0], f: arr(f), t: arr(t), c: [...OPEN] };
  apply(s, g);
  const w0 = at(`hand_${s}`);
  const mcp = ['index', 'middle', 'ring', 'pinky'].map((x) => at(`${x}_01_${s}`).sub(w0));
  // Handtellermitte: 60 % zwischen Handgelenk und Knöcheln
  const palm = mcp[1].clone().add(mcp[2]).multiplyScalar(0.3);
  const p = target.clone().sub(palm).addScaledVector(f, -along * S);
  let slide = n;
  if ('gd' in spec) {
    // Zeigefinger-Knöchel knapp über dem Abzug, Daumengabel am Griffrücken; angelegt wird rein seitlich
    const web = at(`thumb_01_${s}`).sub(w0).lerp(mcp[0], 0.5);
    p.set(-palmSign * 0.1 - mcp[0].x, (spec.tr ? spec.tr[1] : spec.gc[1] + 0.03) + (spec.up ?? 0.01) - mcp[0].y, spec.bz - (spec.in ?? 0.022) - web.z);
    slide = new THREE.Vector3(palmSign, 0, 0);
  } else p.addScaledVector(n, -0.09);
  const first = 'gd' in spec ? 1 : 0;
  const touch = (q: THREE.Vector3) => mcp.some((m, i) => i >= first && cloud.dist(q.clone().addScaledVector(m, 0.35), q.clone().add(m), PALM * S * 1.6) < PALM * S);
  let moved = 0;
  while (moved < 0.2 && !touch(p) && !('gd' in spec && Math.abs(p.x + mcp[0].x) < 0.023)) { p.addScaledVector(slide, 0.001); moved += 0.001; }
  if (moved >= 0.2) console.log('kein Kontakt', s, JSON.stringify(spec));
  g.p = arr(p);
  const seg = (i: number, k: number): [THREE.Vector3, THREE.Vector3] => {
    const F = FINGERS[i], a = at(`${F}_0${k + 1}_${s}`);
    if (k < 2) return [a, at(`${F}_0${k + 2}_${s}`)];
    const b = arms.bones[`${F}_03_${s}`];
    const d = arms.bones[`${F}_03_${s}`].position.clone().normalize().multiplyScalar(F === 'thumb' ? 0.02 : F === 'pinky' ? 0.017 : 0.022);
    return [a, b.localToWorld(d)];
  };
  const free = (i: number, k: number) => {
    const [a, b] = seg(i, k), r = RAD[k] * S * [0.7, 0.85, 0.95][k] * (i === 3 ? 0.9 : 1);
    // Ansatz des ersten Glieds nicht prüfen (liegt an der Handfläche an)
    return cloud.dist(k === 0 ? a.clone().lerp(b, 0.35) : a, b, r * 1.5) > r;
  };
  /** Daumen: Kuppe an den Zielpunkt, alle Glieder an, aber nicht in der Oberfläche; möglichst entspannt */
  const thumb = () => {
    const T = spec.th
      ? new THREE.Vector3(...spec.th)
      : 'gd' in spec && spec.tr
        ? new THREE.Vector3(-0.022, spec.tr[1] + 0.012, spec.gc[2] - 0.028)
        : target.clone().addScaledVector(n, 0.02).addScaledVector(t, 0.05).addScaledVector(f, 0.0);
    const c = g.c;
    const cost = () => {
      apply(s, g);
      let e = 0;
      for (let k = 0; k < 3; k++) {
        const [a, b] = seg(4, k), rr = RAD[k] * S * 1.12;
        const d = cloud.dist(k === 0 ? a.clone().lerp(b, 0.5) : a, b, 0.03);
        e += d < rr ? (rr - d) * 9 : (d - rr) * (k === 2 ? 0.6 : 0.15);
      }
      const [a, b] = seg(4, 2);
      return e + b.lerp(a, 0.3).distanceTo(T) + (Math.abs(c[12]) + Math.abs(c[13] - 15) + Math.abs(c[14] - 15) + Math.abs(c[15] - 20)) * 0.00006;
    };
    let best = 1e9, bc = c.slice(12);
    for (const a of [-20, 0, 20]) for (const b of [0, 25]) for (const d of [0, 30]) for (const e of [-15, 15, 45]) {
      [c[12], c[13], c[14], c[15]] = [a, b, d, e];
      const v = cost();
      if (v < best) { best = v; bc = c.slice(12); }
    }
    const lim = [[-30, 40], [-8, 60], [-10, 70], [-25, 75]];
    for (let st = 12; st >= 1; st = Math.floor(st / 2)) for (let it = 0; it < 6; it++) {
      let ok = false;
      for (let k = 0; k < 4; k++) for (const sg of [-st, st]) {
        for (let q = 0; q < 4; q++) c[12 + q] = bc[q];
        c[12 + k] = Math.max(lim[k][0], Math.min(lim[k][1], bc[k] + sg));
        const v = cost();
        if (v < best - 1e-6) { best = v; bc = c.slice(12); ok = true; }
      }
      if (!ok) break;
    }
    for (let q = 0; q < 4; q++) c[12 + q] = bc[q];
    apply(s, g);
  };
  FINGERS.forEach((_, i) => {
    if (i === 4) return thumb();
    const c = g.c, o = i * 3, max = [82, 98, 62];
    if (i === 0 && 'gd' in spec && spec.tr) {
      // Zeigefinger: Kuppe an den Abzug, ohne durch die Waffe zu gehen
      const T = new THREE.Vector3(...spec.tr);
      let best = 1e9, bc = [0, 0, 0, 0];
      const cost = () => {
        apply(s, g);
        const tip = seg(0, 2);
        const e = tip[0].clone().lerp(tip[1], 0.6).distanceTo(T);
        return Math.abs(e - 0.007) + (free(0, 0) ? 0 : 0.006) + (free(0, 1) ? 0 : 0.003) + Math.abs(c[o + 2] - c[o + 1] * 0.6) * 0.00004;
      };
      const set = (v: number[]) => ([c[o], c[o + 1], c[o + 2], c[16]] = v);
      for (let x = -10; x <= 60; x += 7) for (let y = 0; y <= 80; y += 8) for (const sp of [-5, 5, 15, 25]) {
        set([x, y, y * 0.6, sp]);
        const v = cost();
        if (v < best) { best = v; bc = [x, y, y * 0.6, sp]; }
      }
      const lim = [[-15, 80], [0, 95], [0, 60], [-10, 32]];
      for (const st of [4, 2, 1]) for (let it = 0; it < 6; it++) {
        const b0 = [...bc];
        for (let k = 0; k < 4; k++) for (const sg of [-st, st]) {
          const q = [...bc];
          q[k] = Math.max(lim[k][0], Math.min(lim[k][1], q[k] + sg));
          set(q);
          const v = cost();
          if (v < best - 1e-6) { best = v; bc = q; }
        }
        if (b0.every((v, k) => v === bc[k])) break;
      }
      if (best > 0.012) console.log('Abzug nicht erreicht', JSON.stringify(spec.tr), (best * 1000).toFixed(0) + ' mm');
      set(bc.map((v) => Math.round(v)));
      apply(s, g);
      return;
    }
    // Alle Glieder möglichst satt anlegen, ohne in die Oberfläche einzudringen; Beugung natürlich verteilt
    const cost = () => {
      apply(s, g);
      let e = 0;
      for (let k = 0; k < 3; k++) {
        const [a, b] = seg(i, k), rr = RAD[k] * S * [0.45, 0.6, 0.75][k] * (i === 3 ? 0.9 : 1);
        const d = cloud.dist(k === 0 ? a.clone().lerp(b, 0.35) : a, b, 0.045);
        e += d < rr ? (rr - d) * 9 : (d - rr) * [0.3, 0.8, 1.4][k];
      }
      return e + Math.abs(c[o + 2] - c[o + 1] * 0.6) * 0.00015 + Math.max(0, 20 - c[o + 1]) * 0.0006;
    };
    let best = 1e9, bc = [0, 0, 0];
    for (let x = 5; x <= max[0]; x += 15) for (let y = 10; y <= max[1]; y += 14) for (const z of [0.4, 0.75]) {
      [c[o], c[o + 1], c[o + 2]] = [x, y, Math.min(max[2], y * z)];
      const v = cost();
      if (v < best) { best = v; bc = [c[o], c[o + 1], c[o + 2]]; }
    }
    for (const st of [6, 3, 1]) for (let it = 0; it < 6; it++) {
      const b0 = bc.join();
      for (let k = 0; k < 3; k++) for (const sg of [-st, st]) {
        const q = [...bc];
        q[k] = Math.max(0, Math.min(max[k], q[k] + sg));
        [c[o], c[o + 1], c[o + 2]] = q;
        const v = cost();
        if (v < best - 1e-6) { best = v; bc = q; }
      }
      if (b0 === bc.join()) break;
    }
    [c[o], c[o + 1], c[o + 2]] = bc.map((v) => Math.round(v));
    apply(s, g);
  });
  last[s] = gripToWorld(g, s, I4);
  return g;

}

/** Oberfläche einer bereits gesetzten Hand als Hindernis für die andere */
function addHand(cloud: Cloud, s: Side) {
  arms.object.updateMatrixWorld(true);
  const m = arms.object.getObjectByName(`mesh_${s}`) as THREE.SkinnedMesh;
  const P = m.geometry.getAttribute('position'), v = new THREE.Vector3(), w = at(`hand_${s}`);
  for (let i = 0; i < P.count; i++) {
    m.getVertexPosition(i, v);
    m.localToWorld(v);
    if (v.distanceTo(w) < 0.22) cloud.add(v);
  }
}

const out: Record<string, { r: Grip; l?: Grip; m?: Grip; b?: Grip; e?: Grip; s?: Grip }> = {};
/** Revolver mit ausgeschwenkter Trommel: Handballen vor der Ausstoßerstange; Schnelllader von links unten */
const EJECT: HoldSpec = { at: [-0.032, 0.012, -0.136], f: [0.93, 0.05, -0.36], t: [0.05, 0.98, 0.2], along: 0 };
const LOADER: HoldSpec = { at: [-0.03, 0.012, -0.045], f: [0.75, 0.25, -0.62], t: [-0.6, 0.1, -0.79], along: 0.02 };
/** Durchladehebel: linke Hand, an Repetierern (r) die rechte */
const over = (x: number, y: number, z: number): HoldSpec => ({ at: [x, y, z], f: [0.93, -0.12, -0.35], t: [0.3, 0.25, 0.92], along: 0.045 });
const knob = (x: number, y: number, z: number): HoldSpec => ({ at: [x, y, z], f: [-0.75, 0.25, -0.6], t: [0.1, 0.95, 0.28], along: 0.035 });
const BOLT: Record<string, HoldSpec & { r?: boolean }> = {
  wasp: over(0, 0.128, -0.105), ak: over(0.012, 0.115, -0.15), m4: over(-0.006, 0.1, 0.01), falcon: { at: [-0.012, 0.106, -0.128], f: [0.72, -0.1, -0.68], t: [0.15, 0.97, 0.02], along: 0.062 },
  marksman: { at: [-0.033, 0.082, -0.066], f: [0.45, 0.1, -0.88], t: [0.05, 0.98, 0.15], along: 0.05 },
  awm: { ...knob(0.024, 0.031, -0.05), r: true }, scout: { ...knob(0.02, 0.066, -0.014), r: true },
};
const only = new URLSearchParams(location.search).get('ids')?.split(',');
for (const [id, sp] of Object.entries(SPEC)) {
  if (only && !only.includes(id)) continue;
  const cloud = new Cloud();
  const w = buildWeaponModel(WEAPONS.find((x) => x.id === id)!, true);
  const pose = WEAPON_POSE[id];
  if (pose) w.rotation.set(...pose);
  cloud.mesh(w);
  last.r = last.l = null;
  const r = solve('r', sp.r, cloud);
  let l: Grip | undefined;
  if (sp.l === 'support') {
    addHand(cloud, 'r');
    const gd = (sp.r as GripSpec).gd, gc = (sp.r as GripSpec).gc;
    void gd;
    l = solve('l', { at: [gc[0], gc[1] - 0.004, gc[2] - 0.012], f: [0.42, -0.42, -0.8], t: [0.1, 0.9, -0.42], along: 0.002 }, cloud);
  } else if (sp.l) l = solve('l', sp.l, cloud);
  const mags = MagRig.of(w, WEAPONS.find((x) => x.id === id)!);
  let m: Grip | undefined, b: Grip | undefined;
  if (MAG[id]) {
    const c2 = new Cloud();
    c2.mesh(w);
    m = solve('l', MAG[id], c2);
  }
  if (mags && BOLT[id]) {
    const c2 = new Cloud();
    c2.mesh(w);
    b = solve(BOLT[id].r ? 'r' : 'l', BOLT[id], c2);
  }
  let e: Grip | undefined, s: Grip | undefined;
  const rig = RevolverRig.of(w);
  if (rig) {
    const open = (push: number, loader: THREE.Vector3 | null) => {
      rig.update(9, 0, 30, 0.6, { swing: 1, push, loader, up: 0, down: 0, roll: 0 });
      const c = new Cloud();
      c.mesh(w);
      return c;
    };
    e = solve('l', EJECT, open(1, null));
    s = solve('l', LOADER, open(0, new THREE.Vector3()));
  }
  out[id] = { r, ...(l && { l }), ...(m && { m }), ...(b && { b }), ...(e && { e }), ...(s && { s }) };
}
(window as unknown as { info: unknown }).info = out;

// ---- Kontrollbild: je Waffe von links, rechts, unten und schräg vorn (?ids=ak,m4 &look=aegis)
const Q = new URLSearchParams(location.search);
const ids = (Q.get('ids') ?? Object.keys(SPEC).join(',')).split(',');
const w = +(Q.get('w') ?? 480), h = Math.round(w * 0.8), VIEWS = 4;
const r3 = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r3.setSize(w * VIEWS, h * ids.length);
r3.toneMapping = THREE.ACESFilmicToneMapping;
r3.setScissorTest(true);
r3.setClearColor(0x9aa2aa);
document.body.append(r3.domElement);
const env = new THREE.PMREMGenerator(r3).fromScene(new RoomEnvironment(), 0.04).texture;
const shown = new FpArms((Q.get('look') ?? 'raven') as 'raven');
await new Promise((f) => setTimeout(f, 3000));
ids.forEach((id, row) => {
  const sc = new THREE.Scene();
  sc.environment = env;
  sc.environmentIntensity = 0.9;
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(-1, 2, 0.6);
  sc.add(sun, new THREE.HemisphereLight(0xffffff, 0x998877, 0.8));
  const holder = new THREE.Group();
  const wm = buildWeaponModel(WEAPONS.find((x) => x.id === id)!, true);
  if (WEAPON_POSE[id]) wm.rotation.set(...WEAPON_POSE[id]);
  holder.add(shown.object, wm);
  sc.add(holder);
  sc.updateMatrixWorld(true);
  MagRig.of(wm, WEAPONS.find((x) => x.id === id)!);
  const o = out[id];
  const g = Q.has('mag') && o.m ? { r: o.r, l: o.m } : Q.has('bolt') && o.b ? (BOLT[id].r ? { r: o.b, l: o.l } : { r: o.r, l: o.b }) : o;
  const shoulder = { r: [0.12, -0.42, 0.42], l: [-0.26, -0.42, 0.25] };
  shown.update(gripToWorld(g.r, 'r', I4), g.l ? gripToWorld(g.l, 'l', I4) : null, { scale: S, shoulder, pole: ARM.rifle.pole });
  const two = g.l && Math.abs(g.l.p[2] - g.r.p[2]) > 0.09;
  const cz = two ? (g.l!.p[2] + g.r.p[2]) / 2 - 0.03 : -0.04, hw = two ? 0.27 : 0.17;
  const dirs = [[-1, 0.15, 0], [1, 0.15, 0], [-0.3, -1, 0.05], [-0.75, 0.5, 0.75]];
  dirs.forEach((d, col) => {
    const cam = new THREE.OrthographicCamera(-hw, hw, hw * 0.8, -hw * 0.8, -3, 3);
    cam.position.set(d[0], d[1], d[2]).normalize().add(new THREE.Vector3(0, 0, cz));
    cam.lookAt(0, 0, cz);
    const x = col * w, y = (ids.length - 1 - row) * h;
    r3.setViewport(x, y, w, h);
    r3.setScissor(x, y, w, h);
    r3.render(sc, cam);
  });
  const t = document.createElement('div');
  t.textContent = id;
  t.style.cssText = `position:absolute;left:6px;top:${row * h + 4}px;font:16px sans-serif;color:#a00`;
  document.body.append(t);
});
(window as unknown as { ok: number }).ok = 1;
