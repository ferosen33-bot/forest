import * as THREE from 'three';

/**
 * Handgemachte Bewegungen der Ego-Ansicht: Arme, Waffe und bewegliche Teile sind gemeinsam gebacken (30 Bilder/s,
 * tools/assets/convert_fp.py) und liegen in der Modelldatei der Waffe. Hier werden sie nur noch abgetastet und
 * weich ineinander geblendet. Raum: Skelett der Arme (Y oben, +Z nach vorn, eine Einheit = `unit` Meter).
 */

/** Bilder je Bewegung [erstes, letztes] */
export type Clip = 'idle' | 'fire' | 'fireLast' | 'reload' | 'empty' | 'start' | 'shell' | 'end' | 'cycle' | 'draw' | 'ambient' | 'slash' | 'slash2' | 'stab' | 'hold' | 'throw';
/** Zeitpunkte im Ablauf (Anteil der Bewegung): Trommel auf, Magazin raus, rein, Verschluss */
export interface ReloadTimes {
  open?: number;
  out?: number;
  in?: number;
  bolt?: number;
}

export interface FpMeta {
  fps: number;
  frames: number;
  stride: number;
  /** Wertebereich der Positionen */
  pos: number;
  unit: number;
  /** Länge der Waffe in Einheiten */
  len: number;
  parts: string[];
  clips: Partial<Record<Clip, [number, number]>>;
  ev: Partial<Record<Clip, ReloadTimes>>;
  /** Ursprung der Waffe (Griff) in Ruhe */
  grip: [number, number, number];
}
export interface FpData {
  meta: FpMeta;
  data: Int16Array;
}

/** Finger der Figuren in der Reihenfolge der gespeicherten Beugungen */
export const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'] as const;
export const ARM_JOINTS = ['L', 'R'].flatMap((s) => ['arm', 'elbow', 'wrist', 'palm', ...['point', 'middle', 'ring', 'pink', 'thumb'].flatMap((f) => [1, 2, 3].map((k) => f + k))].map((j) => `${s}_${j}`));
const NQ = ARM_JOINTS.length * 4;
/** Wertebereich der Verschiebung beweglicher Teile (Waffenlängen) */
const PART_POS = 2;

const store = new Map<string, FpData>();
export const fpData = (weaponId: string) => store.get(weaponId) ?? null;
export function setFpData(weaponId: string, meta: FpMeta, buf: ArrayBuffer | Uint8Array) {
  const raw = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  store.set(weaponId, { meta, data: new Int16Array(raw.slice().buffer, 0, meta.frames * meta.stride) });
}

/**
 * Haltung: 38 Gelenkdrehungen, Lage beider Oberarme, Lage der Waffe, Lage der Teile (relativ zur Waffe); danach für die
 * Figuren je Hand (rechts, links) Handgelenk, Ausrichtung und 17 Fingerbeugungen in Grad, ebenfalls relativ zur Waffe.
 */
export type Pose = Float32Array;
const PARTS = NQ + 13;
const HAND = 3 + 4 + 17;
/** Wertebereiche von Handgelenk (Waffenlängen) und Beugung (Grad) */
const HAND_POS = 4;
const CURL = 327.67;

function quatMix(o: Pose, i: number, a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number, k: number, s: number) {
  let d = 0;
  for (let c = 0; c < 4; c++) d += a[ai + c] * b[bi + c];
  const m = (d < 0 ? -k : k) * s, n = (1 - k) * s;
  let l = 0;
  for (let c = 0; c < 4; c++) l += (o[i + c] = a[ai + c] * n + b[bi + c] * m) ** 2;
  l = 1 / Math.sqrt(l);
  for (let c = 0; c < 4; c++) o[i + c] *= l;
}

/** Aufbau eines Datensatzes: Drehungen und Zahlenreihen mit ihrem Wertebereich */
function layout(m: { stride: number; pos: number }, quat: (i: number) => void, nums: (i: number, n: number, range: number) => void) {
  for (let i = 0; i < NQ; i += 4) quat(i);
  nums(NQ, 9, m.pos);
  quat(NQ + 9);
  const hands = m.stride - 2 * HAND;
  for (let i = PARTS; i < hands; i += 7) {
    nums(i, 3, PART_POS);
    quat(i + 3);
  }
  for (let i = hands; i < m.stride; i += HAND) {
    nums(i, 3, HAND_POS);
    quat(i + 3);
    nums(i + 7, 17, CURL);
  }
}

/** Haltung zum (gebrochenen) Bild `f` */
export function samplePose(d: FpData, f: number, out: Pose) {
  const { stride, frames } = d.meta;
  const x = Math.min(frames - 1, Math.max(0, f)), i0 = Math.floor(x), k = x - i0;
  const a = i0 * stride, b = Math.min(frames - 1, i0 + 1) * stride, D = d.data;
  layout(
    d.meta,
    (i) => quatMix(out, i, D, a + i, D, b + i, k, 1 / 32767),
    (i, n, r) => {
      for (let c = i; c < i + n; c++) out[c] = ((D[a + c] * (1 - k) + D[b + c] * k) * r) / 32767;
    },
  );
}
export function mixPose(m: FpMeta, a: Pose, b: Pose, k: number, out: Pose) {
  layout(
    m,
    (i) => quatMix(out, i, a, i, b, i, k, 1),
    (i, n) => {
      for (let c = i; c < i + n; c++) out[c] = a[c] * (1 - k) + b[c] * k;
    },
  );
}

const _t = { q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3() };
/**
 * Waffe und Hände um `T` (Raum des Skeletts) bewegen, die Schultern bleiben, wo sie sind: Der Ellbogen weicht aus.
 * `both` = beide Hände halten die Waffe, sonst nur die rechte. Reicht der Arm nicht, wird der (nie sichtbare) Oberarm
 * länger; würde die Schulter mitgehen, käme das offene Ärmelende ins Bild.
 */
export function turnHands(bones: readonly THREE.Object3D[], gun: THREE.Object3D, T: THREE.Matrix4, both: boolean) {
  T.decompose(_t.p, _t.q, _t.s);
  const k = Math.min(1, 2 * Math.acos(Math.min(1, Math.abs(_t.q.w))) / 0.5);
  gun.position.applyMatrix4(T);
  gun.quaternion.premultiply(_t.q);
  const swing = (a: THREE.Vector3, b: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
  for (const i of both ? [0, ARM_JOINTS.length / 2] : [ARM_JOINTS.length / 2]) {
    const [arm, elbow, wrist] = [bones[i], bones[i + 1], bones[i + 2]];
    if (!arm || !elbow || !wrist) continue;
    const rest = ((elbow.userData.rest as THREE.Vector3 | undefined) ??= elbow.position.clone());
    elbow.position.copy(rest);
    const from = arm.position.clone(), qa = arm.quaternion.clone();
    // Schulter nach unten hinten aus dem Bild
    const A = arm.position.add(_t.s.set(0, -9 * k, -7 * k));
    const E = elbow.position.clone().applyQuaternion(qa).add(from), qe = qa.clone().multiply(elbow.quaternion);
    const W = wrist.position.clone().applyQuaternion(qe).add(E), qw = qe.clone().multiply(wrist.quaternion);
    const W2 = W.clone().applyMatrix4(T);
    const low = W.distanceTo(E);
    const dir = W2.clone().sub(A), d = dir.length();
    dir.divideScalar(d);
    const up = Math.max(rest.length(), d / 0.995 - low), x = (up * up - low * low + d * d) / (2 * d);
    elbow.position.setLength(up);
    const pole = E.clone().sub(from);
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const E2 = A.clone().addScaledVector(dir, x).addScaledVector(pole, Math.sqrt(Math.max(0, up * up - x * x)));
    const qa2 = swing(E.clone().sub(from), E2.clone().sub(A)).multiply(qa);
    const qe2 = swing(W.clone().sub(E), W2.clone().sub(E2)).multiply(qe);
    arm.quaternion.copy(qa2);
    elbow.quaternion.copy(qa2.invert().multiply(qe2));
    wrist.quaternion.copy(qe2.clone().invert().multiply(_t.q.clone().multiply(qw)));
  }
}

/** Teile, die bei einem Magazinwechsel mit Patrone im Lauf in Ruhe bleiben */
const ACTION = ['slide', 'bolt', 'carrier', 'boltcatch', 'hammer', 'slidecatch', 'lid', 'handle', 'handle2', 'boltrear', 'boltback'];

/** Ablauf des Nachladens (Anteile der Nachladezeit) */
export interface ReloadPlan {
  open?: number;
  /** Magazin gelöst, eingerastet; bei Schrotflinten verschwindet zu diesen Zeiten je eine Patrone in der Röhre */
  out?: number;
  in: number[];
  bolt?: number;
}
/** Nachladen beginnt und endet mit diesen Anteilen, dazwischen kommt eine Patrone nach der anderen */
const SHELLS = { from: 0.13, to: 0.8 };
/** Ablauf für `n` Patronen; `empty` = Waffe war leergeschossen */
export function reloadPlan(id: string, empty: boolean, n: number): ReloadPlan {
  const m = fpData(id)?.meta;
  if (!m) return { out: 0.25, in: [0.6], ...(empty && { bolt: 0.8 }) };
  if (m.clips.shell) {
    const count = Math.max(1, n), step = Math.min((SHELLS.to - SHELLS.from) / count, 0.2);
    const at = SHELLS.to - step * count + step * (m.ev.shell?.in ?? 0.7);
    return { in: Array.from({ length: count }, (_, i) => at + i * step), ...(empty && m.clips.cycle && { bolt: 0.86 }) };
  }
  const own = empty && m.clips.empty ? 'empty' : 'reload', e = m.ev[own]!;
  // Repetierer spannen immer durch (Schnitt aus zwei Bewegungen), andere nur leergeschossen
  return { open: e.open, out: e.out, in: [e.in!], bolt: empty || own === 'reload' ? e.bolt : undefined };
}

export interface Frame {
  /** wechselt der Schlüssel, wird übergeblendet */
  key: string;
  frame: number;
  fade: number;
  rest?: readonly string[];
}
const at = (m: FpMeta, c: Clip, x: number) => {
  const [a, b] = m.clips[c]!;
  return a + (b - a) * Math.min(1, Math.max(0, x));
};
/** Bild beim Nachladen, `r` = Fortschritt 0…1 */
export function reloadFrame(d: FpData, r: number, empty: boolean, n: number): Frame {
  const m = d.meta;
  if (m.clips.shell) {
    const count = Math.max(1, n), step = Math.min((SHELLS.to - SHELLS.from) / count, 0.2), from = SHELLS.to - step * count;
    if (r < from) return { key: 'start', frame: at(m, 'start', r / from), fade: 0.12 };
    if (r < SHELLS.to) {
      const i = Math.min(count - 1, Math.floor((r - from) / step));
      return { key: `shell${i}`, frame: at(m, 'shell', (r - from) / step - i), fade: i ? 0.06 : 0.03 };
    }
    // zurück an den Vorderschaft; leergeschossen wird noch durchgeladen
    const x = (r - SHELLS.to) / (1 - SHELLS.to), pump = empty && !!m.clips.cycle;
    return pump && x > 0.4 ? { key: 'pump', frame: at(m, 'cycle', (x - 0.4) / 0.6), fade: 0.08 } : { key: 'end', frame: at(m, 'end', pump ? 0.35 + x * 1.6 : 0.2 + x * 0.8), fade: 0.08 };
  }
  const c: Clip = empty && m.clips.empty ? 'empty' : 'reload';
  return { key: c, frame: at(m, c, r), fade: 0.12, rest: !empty && m.clips.empty ? ACTION : undefined };
}
/** Schuss und Repetieren passen zusammen in die Schusspause */
const cycleRate = (m: FpMeta, interval: number) => Math.max(1, (m.clips.cycle![1] - m.clips.cycle![0] + m.clips.fire![1] - m.clips.fire![0]) / m.fps / (interval - 0.04));
/** Sekunden nach dem Schuss, zu denen die Hand den Verschluss bewegt (für den Ton); null ohne Repetieren */
export function cycleTime(id: string, interval: number): number | null {
  const m = fpData(id)?.meta;
  if (!m?.clips.cycle) return null;
  const [a, b] = m.clips.cycle, [f0, f1] = m.clips.fire!;
  return (f1 - f0 + (m.ev.cycle?.bolt ?? 0) * (b - a)) / m.fps / cycleRate(m, interval);
}
/** Bild `t` Sekunden nach einem Schuss; null, wenn alles vorbei ist. Repetieren von Hand dauert bis zum nächsten Schuss. */
export function shotFrame(d: FpData, t: number, interval: number, last: boolean): Frame | null {
  const m = d.meta, len = (c: Clip) => (m.clips[c] ? (m.clips[c]![1] - m.clips[c]![0]) / m.fps : 0);
  const fire = len('fire'), cycle = last ? 0 : len('cycle');
  const x = t * (cycle ? cycleRate(m, interval) : 1);
  if (x < fire) return { key: 'fire', frame: at(m, last && m.clips.fireLast ? 'fireLast' : 'fire', x / fire), fade: 0.03 };
  if (x < fire + cycle) return { key: 'cycle', frame: at(m, 'cycle', (x - fire) / cycle), fade: 0.05 };
  return null;
}

/**
 * Spielt Bewegungen einer Waffe ab. Wer aufruft, sagt in jedem Bild, welche Bewegung gerade läuft (`key`) und bei
 * welchem Bild sie steht; wechselt der Schlüssel, wird aus der zuletzt gezeigten Haltung übergeblendet.
 */
export class FpPlayer {
  readonly pose: Pose;
  private from: Pose;
  private target: Pose;
  private key = '';
  private fade = 0;
  private fadeLen = 0;

  constructor(readonly d: FpData) {
    this.pose = new Float32Array(d.meta.stride);
    this.from = new Float32Array(d.meta.stride);
    this.target = new Float32Array(d.meta.stride);
    samplePose(d, d.meta.clips.idle?.[0] ?? 0, this.pose);
  }

  clip(c: Clip): [number, number] | null {
    return this.d.meta.clips[c] ?? null;
  }
  /** Länge einer Bewegung in Sekunden, wie sie aufgenommen wurde */
  length(c: Clip): number {
    const r = this.clip(c);
    return r ? (r[1] - r[0]) / this.d.meta.fps : 0;
  }

  /** `fade`: Überblendzeit beim Wechsel; `rest`: diese Teile bleiben in Ruhelage */
  update(dt: number, { key, frame, fade, rest }: Frame) {
    if (key !== this.key) {
      this.from.set(this.pose);
      this.fade = this.fadeLen = this.key ? fade : 0;
      this.key = key;
    }
    samplePose(this.d, frame, this.target);
    if (rest) {
      this.d.meta.parts.forEach((p, i) => {
        if (rest.includes(p)) this.target.set([0, 0, 0, 0, 0, 0, 1], PARTS + i * 7);
      });
    }
    this.fade = Math.max(0, this.fade - dt);
    if (this.fade > 0) {
      const x = 1 - this.fade / this.fadeLen;
      mixPose(this.d.meta, this.from, this.target, x * x * (3 - 2 * x), this.pose);
    } else this.pose.set(this.target);
  }

  /** Haltung auf Armknochen, Waffe und Teile übertragen */
  apply(bones: readonly THREE.Object3D[], gun: THREE.Object3D, parts: readonly (THREE.Object3D | null)[]) {
    const p = this.pose;
    for (let i = 0; i < bones.length; i++) {
      bones[i].quaternion.fromArray(p, i * 4);
      if (bones[i].userData.rest) bones[i].position.copy(bones[i].userData.rest as THREE.Vector3);
    }
    bones[0]?.position.fromArray(p, NQ);
    bones[ARM_JOINTS.length / 2]?.position.fromArray(p, NQ + 3);
    gun.position.fromArray(p, NQ + 6);
    gun.quaternion.fromArray(p, NQ + 9);
    for (let i = 0; i < parts.length; i++) {
      const o = parts[i];
      if (!o) continue;
      o.position.fromArray(p, PARTS + i * 7);
      o.quaternion.fromArray(p, PARTS + i * 7 + 3);
    }
  }

  /** Hand für eine Figur: Handgelenk (Waffenlängen), Ausrichtung (Finger +Y, Zeigefingerseite +Z), Beugung */
  hand(side: 'r' | 'l') {
    const i = this.d.meta.stride - (side === 'r' ? 2 : 1) * HAND, p = this.pose;
    return { p: new THREE.Vector3().fromArray(p, i), q: new THREE.Quaternion().fromArray(p, i + 3), c: Array.from(p.subarray(i + 7, i + 24)) };
  }
}
