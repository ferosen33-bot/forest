import * as THREE from 'three';
import type { WeaponDef } from '@strike/shared';

/**
 * Fallende Körper: 17 Punkte mit festen Knochenlängen, Gelenkgrenzen und Kollision mit der Map (Verlet). Der Körper
 * startet in der Haltung und mit dem Tempo, die er im Moment des Todes hatte; Trefferstelle, Richtung und Waffe
 * bestimmen den Stoß und welche Muskeln zuerst nachgeben. Nur Darstellung – der Server kennt keine Leichen.
 * Getestet in test/ragdoll.test.ts.
 */

export const P = { hipL: 0, hipR: 1, waist: 2, neck: 3, head: 4, shL: 5, shR: 6, elL: 7, elR: 8, haL: 9, haR: 10, knL: 11, knR: 12, ftL: 13, ftR: 14, toL: 15, toR: 16 } as const;
export type PointName = keyof typeof P;
const N = 17;
/** Radius je Punkt (m, Figur in Normalgröße) */
const RADIUS = [0.115, 0.115, 0.13, 0.1, 0.115, 0.1, 0.1, 0.055, 0.055, 0.045, 0.045, 0.065, 0.065, 0.055, 0.055, 0.035, 0.035];
/** Beweglichkeit (1/Masse): Rumpf schwer, Gliedmaßen leicht */
const W = [0.45, 0.45, 0.4, 0.5, 0.8, 0.6, 0.6, 1.3, 1.3, 1.8, 1.8, 0.9, 0.9, 1.3, 1.3, 1.8, 1.8];

export const SEGMENTS = ['pelvis', 'chest', 'head', 'uaL', 'uaR', 'faL', 'faR', 'thL', 'thR', 'caL', 'caR', 'foL', 'foR'] as const;
export type Segment = (typeof SEGMENTS)[number];

/** Woran der Spieler gestorben ist */
export interface Blow {
  /** Flugrichtung des Geschosses (normiert); bei Explosionen vom Zentrum weg */
  dir: THREE.Vector3;
  part: 'head' | 'chest' | 'stomach' | 'legs' | 'blast';
  /** 1 = Sturmgewehr */
  power: number;
}

const POWER: Partial<Record<WeaponDef['category'], number>> = { pistol: 0.8, smg: 0.8, dmr: 1.25, lmg: 1.05, shotgun: 1.8, sniper: 1.7, knife: 0.7 };
/** Wucht der Waffe (1 = Sturmgewehr) */
export const blowPower = (w: WeaponDef | null) => (w ? (w.id === 'harrier' ? 1.3 : (POWER[w.category] ?? 1)) : 1);

export interface SphereWorld {
  pushSphere(p: { x: number; y: number; z: number }, r: number, n: { x: number; y: number; z: number }): boolean;
  raycast?(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, maxT: number): { t: number } | null;
}
/** Ebener Boden (Entwicklerseite, Tests) */
export const flatGround = (y: number): SphereWorld => ({
  pushSphere(p, r, n) {
    if (p.y >= y + r) return false;
    p.y = y + r;
    n.x = n.z = 0;
    n.y = 1;
    return true;
  },
});

const JOINTS = [
  [P.waist, P.neck], [P.neck, P.head], [P.hipL, P.knL], [P.hipR, P.knR], [P.knL, P.ftL], [P.knR, P.ftR], [P.ftL, P.toL], [P.ftR, P.toR],
  [P.shL, P.elL], [P.shR, P.elR], [P.elL, P.haL], [P.elR, P.haR], [P.waist, P.knL], [P.waist, P.knR],
] as const;
const STEP = 1 / 90;
const ITER = 7;
const CALM = 0.75;
/** schneller bewegt sich kein Körperteil gegenüber dem Rumpf (m/s) */
const MAX_WHIP = 3.2;
const GRAVITY = 9.8;
const MAX_TIME = 6;

const a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  c = new THREE.Vector3(),
  d = new THREE.Vector3(),
  q = new THREE.Quaternion(),
  m4 = new THREE.Matrix4();

interface Frame {
  x: THREE.Vector3;
  y: THREE.Vector3;
  z: THREE.Vector3;
}
const frame = (): Frame => ({ x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() });

/** Glied: Anfang, Ende, übergeordnetes Segment */
interface Limb {
  seg: Segment;
  a: number;
  b: number;
  parent: Segment;
  dir: THREE.Vector3;
}
/** Scharnier (Knie, Ellbogen): Beugerichtung und Achse zum Zeitpunkt des Todes */
interface Hinge {
  seg: Segment;
  top: number;
  mid: number;
  end: number;
  flex: THREE.Vector3;
  axis: THREE.Vector3;
}

export class Ragdoll {
  readonly x = new Float64Array(N * 3);
  private readonly prev = new Float64Array(N * 3);
  private readonly r: number[];
  private readonly rigid: [number, number, number][] = [];
  private readonly apart: [number, number, number][] = [];
  private readonly tone: [number, number, number][] = [];
  private readonly limbs: Limb[];
  private readonly hinges: Hinge[] = [];
  /** Drehung jedes Segments seit dem Tod (Welt) */
  readonly turn = Object.fromEntries(SEGMENTS.map((s) => [s, new THREE.Quaternion()])) as Record<Segment, THREE.Quaternion>;
  private readonly last = Object.fromEntries(SEGMENTS.map((s) => [s, new THREE.Quaternion()])) as Record<Segment, THREE.Quaternion>;
  private readonly pelvis = frame();
  private readonly chest = frame();
  private readonly head = frame();
  private readonly start: Record<'pelvis' | 'chest' | 'head', THREE.Quaternion>;
  private toneTime = 0.25;
  private clutch = 0;
  private acc = 0;
  private calm = 0;
  /** Hals gegenüber der Schultermitte (Brustkorb-Achsen) */
  private readonly neckAt: number[];
  private stiff = 1;
  private energy = Infinity;
  private readonly mark = new Float64Array(N * 3);
  time = 0;
  asleep = false;

  constructor(
    points: Record<PointName, THREE.Vector3>,
    private readonly world: SphereWorld,
    readonly scale = 1,
    vel = new THREE.Vector3(),
    blow: Blow | null = null,
    rand: () => number = Math.random,
  ) {
    for (const [k, i] of Object.entries(P)) points[k as PointName].toArray(this.x, i * 3);
    this.r = RADIUS.map((v) => v * scale);
    const len = (i: number, j: number) => this.at(i, a).distanceTo(this.at(j, b));
    const bone = (i: number, j: number) => this.rigid.push([i, j, len(i, j)]);
    // Becken und Brustkorb als feste Dreiecke
    for (const [i, j] of [
      [P.hipL, P.hipR], [P.hipL, P.waist], [P.hipR, P.waist],
      [P.waist, P.shL], [P.waist, P.shR], [P.shL, P.shR],
      [P.neck, P.head],
      [P.shL, P.elL], [P.elL, P.haL], [P.shR, P.elR], [P.elR, P.haR],
      [P.hipL, P.knL], [P.knL, P.ftL], [P.ftL, P.toL], [P.hipR, P.knR], [P.knR, P.ftR], [P.ftR, P.toR],
    ]) bone(i, j);
    const s = scale;
    const legL = len(P.hipL, P.knL) + len(P.knL, P.ftL),
      arm = len(P.shL, P.elL) + len(P.elL, P.haL),
      shin = len(P.knL, P.ftL);
    this.apart.push(
      [P.knL, P.knR, 0.15 * s], [P.ftL, P.ftR, 0.13 * s], [P.knL, P.ftR, 0.12 * s], [P.knR, P.ftL, 0.12 * s],
      [P.hipL, P.ftL, legL * 0.42], [P.hipR, P.ftR, legL * 0.42], [P.shL, P.haL, arm * 0.36], [P.shR, P.haR, arm * 0.36],
      [P.elL, P.waist, 0.21 * s], [P.elR, P.waist, 0.21 * s], [P.haL, P.waist, 0.2 * s], [P.haR, P.waist, 0.2 * s],
      [P.haL, P.hipL, 0.17 * s], [P.haR, P.hipR, 0.17 * s], [P.haL, P.head, 0.17 * s], [P.haR, P.head, 0.17 * s],
      [P.haL, P.neck, 0.2 * s], [P.haR, P.neck, 0.2 * s], [P.elL, P.neck, 0.2 * s], [P.elR, P.neck, 0.2 * s], [P.haL, P.haR, 0.09 * s],
      [P.knL, P.waist, 0.28 * s], [P.knR, P.waist, 0.28 * s], [P.knL, P.neck, 0.36 * s], [P.knR, P.neck, 0.36 * s],
      // Verdrehung zwischen Becken und Schultern
      [P.hipL, P.shL, len(P.hipL, P.shL) * 0.72], [P.hipR, P.shR, len(P.hipR, P.shR) * 0.72],
      // Fußspitze zum Schienbein
      [P.knL, P.toL, shin * 0.92], [P.knR, P.toR, shin * 0.92],
    );
    this.updateFrames();
    const nk = this.at(P.neck, a).sub(this.at(P.shL, b).add(this.at(P.shR, c)).multiplyScalar(0.5));
    this.neckAt = [nk.dot(this.chest.x), nk.dot(this.chest.y), nk.dot(this.chest.z)];
    this.start = { pelvis: quatOf(this.pelvis), chest: quatOf(this.chest), head: quatOf(this.head) };
    this.limbs = (
      [
        ['uaL', P.shL, P.elL, 'chest'], ['uaR', P.shR, P.elR, 'chest'], ['faL', P.elL, P.haL, 'uaL'], ['faR', P.elR, P.haR, 'uaR'],
        ['thL', P.hipL, P.knL, 'pelvis'], ['thR', P.hipR, P.knR, 'pelvis'], ['caL', P.knL, P.ftL, 'thL'], ['caR', P.knR, P.ftR, 'thR'],
        ['foL', P.ftL, P.toL, 'caL'], ['foR', P.ftR, P.toR, 'caR'],
      ] as [Segment, number, number, Segment][]
    ).map(([seg, i, j, parent]) => ({ seg, a: i, b: j, parent, dir: this.dir(i, j, new THREE.Vector3()) }));
    for (const [seg, top, mid, end, leg] of [
      ['uaL', P.shL, P.elL, P.haL, 0], ['uaR', P.shR, P.elR, P.haR, 0], ['thL', P.hipL, P.knL, P.ftL, 1], ['thR', P.hipR, P.knR, P.ftR, 1],
    ] as [Segment, number, number, number, 0 | 1][]) {
      const up = this.dir(top, mid, new THREE.Vector3());
      const lo = this.dir(mid, end, new THREE.Vector3());
      const flex = lo.addScaledVector(up, -lo.dot(up));
      // gestreckt: Knie beugt nach hinten, Ellbogen nach vorn
      if (flex.length() < 0.2) {
        const right = leg ? this.pelvis.x : this.chest.x;
        if (leg) flex.crossVectors(up, right);
        else flex.crossVectors(right, up);
        flex.addScaledVector(up, -flex.dot(up));
      }
      flex.normalize();
      this.hinges.push({ seg, top, mid, end, flex, axis: new THREE.Vector3().crossVectors(up, flex) });
    }
    // Hände, Waffe oder Füße können in einer Wand gesteckt haben: vor die Wand holen, dann ohne Stoß freilegen
    if (world.raycast)
      for (let i = P.head; i < N; i++) {
        const o = this.at(P.waist, a),
          to = this.at(i, b).sub(o),
          l = to.length();
        const h = world.raycast(o, to.divideScalar(l), l);
        if (h) o.addScaledVector(to, Math.max(0, h.t - this.r[i])).toArray(this.x, i * 3);
      }
    this.collide(false);
    this.prev.set(this.x);
    const v = Array.from({ length: N }, () => vel.clone());
    this.hit(v, blow, rand);
    v.forEach((u, i) => {
      u.clampLength(0, 8);
      this.prev[i * 3] -= u.x * STEP;
      this.prev[i * 3 + 1] -= u.y * STEP;
      this.prev[i * 3 + 2] -= u.z * STEP;
    });
  }

  /** Stoß verteilen und festlegen, wie lange welche Muskeln noch halten */
  private hit(v: THREE.Vector3[], blow: Blow | null, rand: () => number) {
    const add = (k: number, i: number, dir = blow!.dir) => v[i].addScaledVector(dir, k * blow!.power);
    const hold = (pairs: [number, number][]) => {
      for (const [i, j] of pairs) this.tone.push([i, j, this.at(i, a).distanceTo(this.at(j, b))]);
    };
    const legs: Record<'L' | 'R', [number, number][]> = {
      L: [[P.hipL, P.ftL], [P.hipL, P.toL]],
      R: [[P.hipR, P.ftR], [P.hipR, P.toR]],
    };
    const trunk: [number, number][] = [[P.neck, P.hipL], [P.neck, P.hipR], [P.head, P.waist], [P.shL, P.haL], [P.shR, P.haR], [P.haL, P.waist], [P.haR, P.waist]];
    // nie ganz symmetrisch zusammensacken
    const lean = rand() < 0.5 ? -1 : 1;
    for (const i of [P.neck, P.shL, P.shR]) v[i].addScaledVector(this.chest.x, 0.25 * lean);
    if (!blow) {
      this.toneTime = 0.3;
      hold([...legs.L, ...legs.R, ...trunk]);
      return;
    }
    const side = rand() < 0.5 ? 'L' : 'R';
    const near = side === 'L' ? P.shL : P.shR,
      off = side === 'L' ? P.shR : P.shL;
    switch (blow.part) {
      case 'head':
        // schlagartig schlaff, der Kopf reißt den Körper mit
        this.toneTime = 0.09;
        hold([...legs.L, ...legs.R]);
        add(3.4, P.head);
        add(2, P.neck);
        add(1.3, P.shL);
        add(1.3, P.shR);
        add(0.5, P.waist);
        break;
      case 'chest':
        this.toneTime = 0.3;
        hold([...legs.L, ...legs.R, ...trunk]);
        add(2.9, near);
        add(1.3, off);
        add(1.9, P.neck);
        add(1.2, P.waist);
        add(0.8, P.head);
        add(0.5, P.hipL);
        add(0.5, P.hipR);
        break;
      case 'stomach':
        // krümmt sich, die Hände gehen zum Bauch
        this.toneTime = 0.32;
        hold([...legs.L, ...legs.R]);
        this.clutch = 0.55;
        add(1.7, P.waist);
        add(1.5, P.hipL);
        add(1.5, P.hipR);
        for (const i of [P.neck, P.shL, P.shR, P.head]) v[i].addScaledVector(this.pelvis.z, -0.35);
        break;
      case 'legs': {
        // das getroffene Bein knickt weg, der Rest hält noch kurz dagegen
        this.toneTime = 0.45;
        hold([...legs[side === 'L' ? 'R' : 'L'], ...trunk]);
        add(3.2, side === 'L' ? P.knL : P.knR);
        add(2.4, side === 'L' ? P.ftL : P.ftR);
        add(0.8, side === 'L' ? P.hipL : P.hipR);
        for (const i of [P.neck, P.shL, P.shR, P.head]) v[i].addScaledVector(this.pelvis.x, side === 'L' ? -0.7 : 0.7);
        break;
      }
      case 'blast':
        this.toneTime = 0.02;
        for (let i = 0; i < N; i++) {
          const k = (0.75 + rand() * 0.5) * blow.power;
          v[i].addScaledVector(blow.dir, 3 * k);
          v[i].y += 1.7 * k;
        }
        break;
    }
  }

  at(i: number, out: THREE.Vector3) {
    return out.set(this.x[i * 3], this.x[i * 3 + 1], this.x[i * 3 + 2]);
  }
  private dir(i: number, j: number, out: THREE.Vector3) {
    const x = this.x;
    return out.set(x[j * 3] - x[i * 3], x[j * 3 + 1] - x[i * 3 + 1], x[j * 3 + 2] - x[i * 3 + 2]).normalize();
  }
  /** Punkt verschieben und den Gegenpunkt nach Masse in die andere Richtung */
  private shift(i: number, j: number, dx: number, dy: number, dz: number, calm = 0) {
    const { x, prev } = this,
      s = W[i] + W[j],
      wi = W[i] / s,
      wj = W[j] / s;
    x[i * 3] += dx * wi;
    x[i * 3 + 1] += dy * wi;
    x[i * 3 + 2] += dz * wi;
    x[j * 3] -= dx * wj;
    x[j * 3 + 1] -= dy * wj;
    x[j * 3 + 2] -= dz * wj;
    if (!calm) return;
    // Gelenkgrenzen halten auf, sollen aber nicht wie Federn Schwung erzeugen
    prev[i * 3] += dx * wi * calm;
    prev[i * 3 + 1] += dy * wi * calm;
    prev[i * 3 + 2] += dz * wi * calm;
    prev[j * 3] -= dx * wj * calm;
    prev[j * 3 + 1] -= dy * wj * calm;
    prev[j * 3 + 2] -= dz * wj * calm;
  }

  private updateFrames() {
    const set = (f: Frame, l: number, r: number, lo: THREE.Vector3, hi: THREE.Vector3) => {
      this.dir(l, r, f.x);
      f.y.subVectors(hi, lo);
      f.y.addScaledVector(f.x, -f.y.dot(f.x)).normalize();
      f.z.crossVectors(f.x, f.y);
    };
    set(this.pelvis, P.hipL, P.hipR, this.at(P.hipL, a).add(this.at(P.hipR, b)).multiplyScalar(0.5), this.at(P.waist, c));
    set(this.chest, P.shL, P.shR, this.at(P.waist, a), this.at(P.shL, b).add(this.at(P.shR, c)).multiplyScalar(0.5));
    set(this.head, P.shL, P.shR, this.at(P.neck, a), this.at(P.head, c));
  }

  /** Richtung i→j im Rahmen f auf die erlaubten Bereiche begrenzen (x rechts, y oben, z hinten) */
  private limit(f: Frame, i: number, j: number, lim: number[], k: number) {
    const x = this.x;
    d.set(x[j * 3] - x[i * 3], x[j * 3 + 1] - x[i * 3 + 1], x[j * 3 + 2] - x[i * 3 + 2]);
    const l = d.length() || 1e-6;
    const u = d.dot(f.x) / l,
      v = d.dot(f.y) / l,
      w = d.dot(f.z) / l;
    const cu = Math.min(lim[1], Math.max(lim[0], u)),
      cv = Math.min(lim[3], Math.max(lim[2], v)),
      cw = Math.min(lim[5], Math.max(lim[4], w));
    if (cu === u && cv === v && cw === w) return;
    const n = l / (Math.hypot(cu, cv, cw) || 1);
    const tx = (f.x.x * cu + f.y.x * cv + f.z.x * cw) * n - d.x,
      ty = (f.x.y * cu + f.y.y * cv + f.z.y * cw) * n - d.y,
      tz = (f.x.z * cu + f.y.z * cv + f.z.z * cw) * n - d.z;
    this.shift(j, i, tx * k, ty * k, tz * k, CALM);
  }

  /** Hals sitzt fest zwischen den Schultern. Nur über Abstände wäre auch die gespiegelte Lage erlaubt. */
  private neck() {
    const x = this.x,
      { x: u, y: v, z: w } = this.chest,
      [p, r, s] = this.neckAt;
    const n = P.neck * 3,
      l = P.shL * 3,
      m = P.shR * 3;
    const e = d.set((x[l] + x[m]) / 2, (x[l + 1] + x[m + 1]) / 2, (x[l + 2] + x[m + 2]) / 2).addScaledVector(u, p).addScaledVector(v, r).addScaledVector(w, s);
    e.x -= x[n];
    e.y -= x[n + 1];
    e.z -= x[n + 2];
    for (let k = 0; k < 3; k++) {
      const q = e.getComponent(k);
      x[n + k] += q * 0.7;
      x[l + k] -= q * 0.15;
      x[m + k] -= q * 0.15;
    }
  }

  private spring(i: number, j: number, len: number, k: number, calm = 0) {
    const x = this.x;
    const dx = x[j * 3] - x[i * 3],
      dy = x[j * 3 + 1] - x[i * 3 + 1],
      dz = x[j * 3 + 2] - x[i * 3 + 2];
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
    const e = ((l - len) / l) * k;
    this.shift(i, j, dx * e, dy * e, dz * e, calm);
  }

  private readonly pt = { x: 0, y: 0, z: 0 };
  private readonly nrm = { x: 0, y: 0, z: 0 };
  private collide(friction: boolean) {
    const { x, prev, pt, nrm } = this;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      pt.x = x[o];
      pt.y = x[o + 1];
      pt.z = x[o + 2];
      if (!this.world.pushSphere(pt, this.r[i], nrm)) continue;
      x[o] = pt.x;
      x[o + 1] = pt.y;
      x[o + 2] = pt.z;
      if (!friction) continue;
      // Reibung: Bewegung entlang der Fläche bremsen
      const vx = x[o] - prev[o],
        vy = x[o + 1] - prev[o + 1],
        vz = x[o + 2] - prev[o + 2];
      const vn = vx * nrm.x + vy * nrm.y + vz * nrm.z;
      const mu = 0.32;
      if (vn > 0) {
        prev[o] += vn * nrm.x;
        prev[o + 1] += vn * nrm.y;
        prev[o + 2] += vn * nrm.z;
      }
      prev[o] += (vx - vn * nrm.x) * mu;
      prev[o + 1] += (vy - vn * nrm.y) * mu;
      prev[o + 2] += (vz - vn * nrm.z) * mu;
    }
  }

  private bend() {
    const x = this.x,
      k = 0.7 * this.stiff;
    for (const h of this.hinges) {
      const T = this.turn[h.seg];
      const up = this.dir(h.top, h.mid, a);
      const flex = b.copy(h.flex).applyQuaternion(T);
      flex.addScaledVector(up, -flex.dot(up)).normalize();
      const axis = c.crossVectors(up, flex);
      d.set(x[h.end * 3] - x[h.mid * 3], x[h.end * 3 + 1] - x[h.mid * 3 + 1], x[h.end * 3 + 2] - x[h.mid * 3 + 2]);
      const l = d.length() || 1e-6;
      const f = d.dot(flex) / l,
        s = d.dot(axis) / l;
      const nf = Math.max(0.03, f),
        ns = s * 0.4;
      // das Glied dreht mit, wenn das Gelenk seitlich belastet wird
      if (Math.abs(s) > 0.02 && Math.hypot(f, s) > 0.15) T.premultiply(q.setFromAxisAngle(up, Math.atan2(s, Math.max(0.1, f)) * 0.06 * this.stiff));
      const g = d.dot(up) / l;
      const n = l / Math.hypot(nf, ns, g);
      const tx = (flex.x * nf + axis.x * ns + up.x * g) * n - d.x,
        ty = (flex.y * nf + axis.y * ns + up.y * g) * n - d.y,
        tz = (flex.z * nf + axis.z * ns + up.z * g) * n - d.z;
      this.shift(h.end, h.mid, tx * k, ty * k, tz * k, CALM);
    }
  }

  private sub() {
    const { x, prev } = this;
    this.time += STEP;
    // gegen Ende stärker dämpfen, damit der Körper zur Ruhe kommt
    const damp = 1 - (0.007 + Math.min(0.12, Math.max(0, this.time - 0.9) * 0.05));
    // Gelenkreibung: Nachbarn gleichen ihr Tempo an, sonst peitschen die Beine beim Aufprall hoch
    for (const [i, j] of JOINTS) {
      const o = i * 3,
        p = j * 3,
        w = W[i] + W[j];
      for (let k = 0; k < 3; k++) {
        const e = (x[p + k] - prev[p + k] - (x[o + k] - prev[o + k])) * 0.07;
        prev[o + k] -= (e * W[i]) / w;
        prev[p + k] += (e * W[j]) / w;
      }
    }
    // Tempo gegenüber dem Körper begrenzen, sonst peitscht ein Bein, dessen Gelenk an die Grenze stößt
    const mean = d.set(0, 0, 0);
    for (let i = 0; i < N * 3; i += 3) mean.set(mean.x + x[i] - prev[i], mean.y + x[i + 1] - prev[i + 1], mean.z + x[i + 2] - prev[i + 2]);
    mean.divideScalar(N);
    const top = MAX_WHIP * this.scale * STEP;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      const rel = c.set(x[o] - prev[o], x[o + 1] - prev[o + 1], x[o + 2] - prev[o + 2]).sub(mean);
      const cap = Math.min(1, top / (rel.length() || 1e-9));
      for (let k = 0; k < 3; k++) {
        const v = mean.getComponent(k) + rel.getComponent(k) * cap;
        prev[o + k] = x[o + k];
        x[o + k] += v * damp;
      }
      x[o + 1] -= GRAVITY * STEP * STEP;
    }
    // Ruhe: über 0,4 s kaum noch bewegt
    this.calm += STEP;
    if (this.calm >= 0.4) {
      this.calm = 0;
      let far = 0;
      for (let i = 0; i < N * 3; i++) far = Math.max(far, Math.abs(prev[i] - this.mark[i]));
      this.mark.set(prev);
      if (far < (this.time < 2.5 ? 0.012 : 0.03) || this.time > MAX_TIME) {
        this.asleep = true;
        x.set(prev);
        return;
      }
    }
    const tone = Math.max(0, 1 - this.time / this.toneTime);
    // liegt der Körper, geben die Gelenkgrenzen nach, sonst ringen sie endlos mit dem Boden
    const S = (this.stiff = 1 - 0.9 * Math.min(1, Math.max(0, (this.time - 1.5) / 1.2)));
    for (let n = 0; n < ITER; n++) {
      this.updateFrames();
      this.neck();
      if (tone > 0) for (const [i, j, l] of this.tone) this.spring(i, j, l, tone * 0.35);
      if (this.time < this.clutch) for (const h of [P.haL, P.haR]) this.spring(h, P.waist, 0.2 * this.scale, 0.02);
      this.limit(this.pelvis, P.waist, P.neck, [-0.35, 0.35, 0.35, 1, -0.8, 0.28], 0.5 * S);
      this.limit(this.chest, P.neck, P.head, [-0.4, 0.4, 0.5, 1, -0.6, 0.4], 0.5 * S);
      this.limit(this.pelvis, P.hipL, P.knL, [-0.6, 0.2, -1, 0.4, -1, 0.35], 0.4 * S);
      this.limit(this.pelvis, P.hipR, P.knR, [-0.2, 0.6, -1, 0.4, -1, 0.35], 0.4 * S);
      this.limit(this.chest, P.shL, P.elL, [-1, 0.45, -1, 0.95, -1, 0.55], 0.4 * S);
      this.limit(this.chest, P.shR, P.elR, [-0.45, 1, -1, 0.95, -1, 0.55], 0.4 * S);
      this.bend();
      for (const [i, j, l] of this.apart) {
        const o = i * 3,
          p = j * 3;
        const dx = x[p] - x[o],
          dy = x[p + 1] - x[o + 1],
          dz = x[p + 2] - x[o + 2];
        if (dx * dx + dy * dy + dz * dz < l * l) this.spring(i, j, l, 0.6 * S, CALM);
      }
      for (const [i, j, l] of this.rigid) this.spring(i, j, l, 1);
      if (n === 3) this.collide(false);
    }
    // Knochenlängen und Boden haben das letzte Wort: Verklemmte Gelenkgrenzen verkürzten sonst den Oberschenkel, das Knie stand im Boden
    for (let n = 0; n < 3; n++) {
      this.collide(false);
      for (const [i, j, l] of this.rigid) this.spring(i, j, l, 1);
    }
    this.collide(true);
    this.conserve();
    this.updateTurns();
  }

  /** Bewegungs- plus Lageenergie darf nur abnehmen: Gelenke und Boden dürfen den Körper nicht hochschleudern */
  private conserve() {
    const { x, prev } = this;
    let kin = 0,
      pot = 0;
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      const vx = x[o] - prev[o],
        vy = x[o + 1] - prev[o + 1],
        vz = x[o + 2] - prev[o + 2];
      kin += (vx * vx + vy * vy + vz * vz) / W[i];
      pot += x[o + 1] / W[i];
    }
    kin /= 2 * STEP * STEP;
    pot *= GRAVITY;
    if (kin + pot > this.energy && kin > 0) {
      const k = 1 - Math.sqrt(Math.max(0, this.energy - pot) / kin);
      for (let i = 0; i < N * 3; i++) prev[i] += (x[i] - prev[i]) * k;
      this.energy = Math.max(pot, this.energy);
    } else this.energy = kin + pot;
  }

  private updateTurns() {
    this.updateFrames();
    const { turn, last } = this;
    turn.pelvis.copy(quatOf(this.pelvis, q)).multiply(c4.copy(this.start.pelvis).invert());
    turn.chest.copy(quatOf(this.chest, q)).multiply(c4.copy(this.start.chest).invert());
    turn.head.copy(quatOf(this.head, q)).multiply(c4.copy(this.start.head).invert());
    // Glieder folgen dem übergeordneten Segment und drehen auf kürzestem Weg in ihre neue Richtung (keine Sprünge)
    for (const l of this.limbs) {
      const step = q.copy(turn[l.parent]).multiply(c4.copy(last[l.parent]).invert());
      const from = l.dir.applyQuaternion(step);
      const to = this.dir(l.a, l.b, a);
      turn[l.seg].premultiply(step).premultiply(c4.setFromUnitVectors(from, to)).normalize();
      l.dir.copy(to);
    }
    for (const s of SEGMENTS) last[s].copy(turn[s]);
  }

  step(dt: number) {
    this.acc = Math.min(0.3, this.acc + dt);
    while (this.acc >= STEP && !this.asleep) {
      this.acc -= STEP;
      this.sub();
    }
  }

  /** Sofort bis zur Ruhelage rechnen (Leiche, deren Tod man nicht gesehen hat) */
  settle() {
    while (!this.asleep) this.sub();
  }
}

const c4 = new THREE.Quaternion();
function quatOf(f: Frame, out = new THREE.Quaternion()) {
  return out.setFromRotationMatrix(m4.makeBasis(f.x, f.y, f.z));
}
