import * as THREE from 'three';
import { reloadSeconds, type WeaponDef } from '@strike/shared';

/**
 * Handgemachte Bewegungen der Ego-Ansicht: Arme, Waffe und bewegliche Teile sind gemeinsam gebacken (30 Bilder/s,
 * tools/assets/convert_fp.py) und liegen in der Modelldatei der Waffe. Hier werden sie nur noch abgetastet (runde Kurven
 * zwischen den Bildern) und mit Schwung ineinander überführt. Raum: Skelett der Arme (Y oben, +Z nach vorn, eine
 * Einheit = `unit` Meter).
 */

/** Bilder je Bewegung [erstes, letztes] */
export type Clip = 'idle' | 'fire' | 'fireLast' | 'reload' | 'empty' | 'start' | 'shell' | 'end' | 'cycle' | 'draw' | 'ambient' | 'slash' | 'slash2' | 'stab' | 'hold' | 'throw';
/** Zeitpunkte im Ablauf (Anteil der Bewegung): Trommel auf, Magazin raus, rein, Verschluss */
export interface ReloadTimes {
  open?: number;
  out?: number;
  in?: number;
  /** Deckel zu (Maschinengewehr) */
  close?: number;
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
  const d = { meta, data: new Int16Array(raw.slice().buffer, 0, meta.frames * meta.stride) };
  soften(d);
  store.set(weaponId, d);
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

/**
 * Kurve zwischen b und c (k = 0…1) mit den Nachbarn a und d: gleiches Tempo an den gespeicherten Bildern, kein
 * Überschwingen. Mit geraden Stücken hätte die Bewegung 30 Knicke je Sekunde, das wirkt bei 144 Hz ruckelig.
 */
function curve(a: number, b: number, c: number, d: number, k: number) {
  const s0 = b - a, s1 = c - b, s2 = d - c;
  const slope = (x: number, y: number) => (x * y <= 0 ? 0 : Math.sign(x) * Math.min(Math.abs(x + y) / 2, 3 * Math.min(Math.abs(x), Math.abs(y))));
  const m0 = slope(s0, s1), m1 = slope(s1, s2), k2 = k * k, k3 = k2 * k;
  return b + (k3 - 2 * k2 + k) * m0 + (3 * k2 - 2 * k3) * s1 + (k3 - k2) * m1;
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

/**
 * Lose Teile (Magazin, Patronen) wechseln in der Aufnahme schlagartig den Platz, während sie verdeckt sind: das neue
 * Magazin nimmt den Platz des alten ein. Ein weicher Übergang ließe sie sichtbar durch die Waffe fliegen.
 */
const LOOSE = /^(mag|slug|bullet)/;
/** ab diesem Weg (m) von einem Bild zum nächsten ist es ein Platzwechsel; schnelles Einrasten eines Magazins bleibt darunter */
const LEAP = 0.09;

/** Haltung zum (gebrochenen) Bild `f`; `range`: Bilder außerhalb dieser Bewegung bleiben unbeachtet */
export function samplePose(d: FpData, f: number, out: Pose, range?: readonly [number, number]) {
  const { stride, frames } = d.meta, [lo, hi] = range ?? [0, frames - 1];
  const x = Math.min(hi, Math.max(lo, f)), i = Math.min(Math.floor(x), Math.max(lo, hi - 1)), k = x - i;
  const at = (n: number) => Math.min(hi, Math.max(lo, n)) * stride;
  const A = at(i - 1), B = at(i), C = at(i + 1), E = at(i + 2), D = d.data;
  layout(
    d.meta,
    (q) => {
      // gleiche Halbkugel wie Bild B, danach wie Zahlen behandeln und normieren
      const side = (o: number) => (D[o + q] * D[B + q] + D[o + q + 1] * D[B + q + 1] + D[o + q + 2] * D[B + q + 2] + D[o + q + 3] * D[B + q + 3] < 0 ? -1 : 1);
      const sa = side(A), sc = side(C), se = side(E);
      let l = 0;
      for (let c = q; c < q + 4; c++) l += (out[c] = curve(D[A + c] * sa, D[B + c], D[C + c] * sc, D[E + c] * se, k)) ** 2;
      l = 1 / Math.sqrt(l);
      for (let c = q; c < q + 4; c++) out[c] *= l;
    },
    (o, n, r) => {
      for (let c = o; c < o + n; c++) out[c] = (curve(D[A + c], D[B + c], D[C + c], D[E + c], k) * r) / 32767;
    },
  );
  d.meta.parts.forEach((name, j) => {
    if (!LOOSE.test(name)) return;
    const o = PARTS + j * 7;
    const way = (a: number, b: number) => (Math.hypot(D[b + o] - D[a + o], D[b + o + 1] - D[a + o + 1], D[b + o + 2] - D[a + o + 2]) * PART_POS * d.meta.len * d.meta.unit) / 32767;
    const go = way(B, C);
    if (go < LEAP || go < 2.2 * Math.max(way(A, B), way(C, E))) return;
    const at = k < 0.5 ? B : C;
    for (let c = 0; c < 7; c++) out[o + c] = (D[at + o + c] * (c < 3 ? PART_POS : 1)) / 32767;
  });
}

/**
 * Die Aufnahmen sind aus wenigen Schlüsselbildern mit geraden Stücken gebaut: Hände und Waffe starten und stoppen von
 * einem Bild aufs nächste. Hier werden sie zeitlich weichgezeichnet (Gauß, Breite in Bildern), damit jede Bewegung an-
 * und ausläuft wie bei einem Menschen. Schüsse, Schläge und Würfe bleiben hart. Teile, die zuschnappen oder den Platz wechseln (Verschluss,
 * Magazin), werden nur vor und nach dem Sprung geglättet, nie darüber hinweg.
 */
// Arme (Drehungen) und Waffe (Lage) laufen dabei bis auf gut 1 cm gleich, breiter würde die Hand am Griff rutschen
const SOFT: Partial<Record<Clip, number>> = { draw: 1.1, reload: 1.5, empty: 1.5, start: 1.3, shell: 1, end: 1.3, cycle: 1, hold: 1.3 };
/** so weit (m) springt ein Teil in einem Bild, wenn es zuschnappt */
const SNAP = 0.025;
function soften(d: FpData) {
  const { stride, parts, len, unit } = d.meta, D = d.data, src = D.slice(), cm = (PART_POS * len * unit) / 32767, hands = stride - 2 * HAND;
  for (const [clip, sigma] of Object.entries(SOFT) as [Clip, number][]) {
    const [a, b] = d.meta.clips[clip] ?? [0, -1], R = Math.ceil(sigma * 2.5);
    const g = Array.from({ length: R + 1 }, (_, i) => Math.exp((-i * i) / (2 * sigma * sigma)));
    /** erstes Bild nach einem Sprung je Teil */
    const cuts = parts.map((_, j) => {
      const o = PARTS + j * 7, way = (f: number) => (f <= a || f > b ? 0 : Math.hypot(...[0, 1, 2].map((c) => src[f * stride + o + c] - src[(f - 1) * stride + o + c])) * cm);
      return Array.from({ length: Math.max(0, b - a) }, (_, i) => a + 1 + i).filter((f) => way(f) > SNAP && way(f) > 2.2 * Math.max(way(f - 1), way(f + 1)));
    });
    for (let f = a; f <= b; f++) {
      const mix = (i: number, n: number, quat: boolean) => {
        const j = i >= PARTS && i < hands ? Math.floor((i - PARTS) / 7) : -1;
        const from = j < 0 ? a : Math.max(a, ...cuts[j].filter((c) => c <= f)), to = j < 0 ? b : Math.min(b, ...cuts[j].filter((c) => c > f).map((c) => c - 1));
        const sum = new Float64Array(n), at = f * stride + i;
        let all = 0;
        for (let k = -R; k <= R; k++) {
          // über die Enden hinaus gespiegelt, so bleiben Anfang und Ende liegen
          let x = f + k;
          if (x < from) x = Math.min(to, 2 * from - x);
          if (x > to) x = Math.max(from, 2 * to - x);
          const o = x * stride + i, mirrored = x !== f + k, w = g[Math.abs(k)];
          const side = (p: number) => {
            let dot = 0;
            if (quat) for (let c = 0; c < n; c++) dot += src[p + c] * src[at + c];
            return dot < 0 ? -1 : 1;
          };
          const end = (f + k < from ? from : to) * stride + i, so = side(o), se = side(end);
          for (let c = 0; c < n; c++) sum[c] += w * (mirrored ? 2 * se * src[end + c] - so * src[o + c] : so * src[o + c]);
          all += w;
        }
        const l = quat ? 32767 / Math.hypot(...sum) : 1 / all;
        for (let c = 0; c < n; c++) D[at + c] = Math.max(-32767, Math.min(32767, Math.round(sum[c] * l)));
      };
      layout(d.meta, (q) => mix(q, 4, true), (o, n) => mix(o, n, false));
    }
  }
}

const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v0 = new THREE.Vector3(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();
/** Drehvektor von a nach b (im Raum von a) */
function spin(a: THREE.Quaternion, b: THREE.Quaternion, out: THREE.Vector3) {
  const q = a.conjugate().multiply(b), s = q.w < 0 ? -1 : 1, l = Math.hypot(q.x, q.y, q.z);
  return out.set(q.x, q.y, q.z).multiplyScalar(l < 1e-7 ? 2 * s : (s * 2 * Math.atan2(l, Math.abs(q.w))) / l);
}
function turn(x: number, y: number, z: number, out: THREE.Quaternion) {
  const a = Math.hypot(x, y, z), k = a < 1e-7 ? 0.5 : Math.sin(a / 2) / a;
  return out.set(x * k, y * k, z * k, Math.cos(a / 2));
}

const _t = { q: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3() };
/**
 * Waffe und Hände um `T` (Raum des Skeletts) bewegen, die Schultern bleiben, wo sie sind: Der Ellbogen weicht aus.
 * `arms` = welche Hände mitgehen; ohne `gun` bewegen sich nur die Hände. Reicht der Arm nicht, wird der (nie sichtbare) Oberarm
 * länger; würde die Schulter mitgehen, käme das offene Ärmelende ins Bild. `drop` senkt die Schultern: Der Unterarm kommt dann
 * steil von unten statt quer durchs Bild.
 */
export function turnHands(bones: readonly THREE.Object3D[], gun: THREE.Object3D | null, T: THREE.Matrix4, arms: 'both' | 'r' | 'l', drop = 0) {
  T.decompose(_t.p, _t.q, _t.s);
  const k = Math.min(1, 2 * Math.acos(Math.min(1, Math.abs(_t.q.w))) / 0.5);
  gun?.position.applyMatrix4(T);
  gun?.quaternion.premultiply(_t.q);
  const swing = (a: THREE.Vector3, b: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
  for (const i of arms === 'both' ? [0, ARM_JOINTS.length / 2] : [arms === 'l' ? 0 : ARM_JOINTS.length / 2]) {
    const [arm, elbow, wrist] = [bones[i], bones[i + 1], bones[i + 2]];
    if (!arm || !elbow || !wrist) continue;
    const rest = ((elbow.userData.rest as THREE.Vector3 | undefined) ??= elbow.position.clone());
    elbow.position.copy(rest);
    const from = arm.position.clone(), qa = arm.quaternion.clone();
    // Schulter nach unten hinten aus dem Bild
    const A = arm.position.add(_t.s.set(0, -9 * k - drop, -7 * k));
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

/** Ablauf des Nachladens in Sekunden ab Beginn */
export interface ReloadPlan {
  open?: number;
  /** Magazin gelöst, eingerastet; bei Schrotflinten verschwindet zu diesen Zeiten je eine Patrone in der Röhre */
  out?: number;
  in: number[];
  close?: number;
  bolt?: number;
}
/**
 * So viel länger als die Sperrzeit läuft die Bewegung: Die Waffe ist schussbereit, während die Hand noch ausschwingt.
 * Ein Schuss, ein Wechsel usw. bricht den Rest ab.
 */
const TAIL = 1.06;
const DRAW_TAIL = 1.1;
/** langsamer als so spielt keine Aufnahme (sonst wirkt sie wie Zeitlupe); der Rest der Zeit ist Ruhe */
const SLOWEST = 0.85;
const seconds = (m: FpMeta, c: Clip) => (m.clips[c] ? (m.clips[c]![1] - m.clips[c]![0]) / m.fps : 0);
/** welche Aufnahme zum Magazinwechsel gehört und wie lange sie gezeigt wird */
function magClip(m: FpMeta, def: WeaponDef, empty: boolean) {
  const c: Clip = empty && m.clips.empty ? 'empty' : 'reload';
  return { c, len: Math.min(reloadSeconds(def, empty, 1) * TAIL, seconds(m, c) / SLOWEST) };
}
/** Ablauf für `n` Patronen; `empty` = Waffe war leergeschossen */
export function reloadPlan(def: WeaponDef, empty: boolean, n: number): ReloadPlan {
  const m = fpData(def.id)?.meta, G = reloadSeconds(def, empty, n), sh = def.shells;
  if (sh) {
    const at = m?.ev.shell?.in ?? 0.7;
    const last = sh.start + Math.max(1, n) * sh.each;
    return { in: Array.from({ length: Math.max(1, n) }, (_, i) => sh.start + (i + at) * sh.each), ...(empty && m?.clips.cycle && { bolt: last + sh.end + (m.ev.cycle?.bolt ?? 0.4) * seconds(m, 'cycle') }) };
  }
  if (!m) return { out: 0.25 * G, in: [0.6 * G], ...(empty && { bolt: 0.8 * G }) };
  const { c, len } = magClip(m, def, empty), e = m.ev[c]!, s = (x?: number) => (x === undefined ? undefined : x * len);
  // Repetierer spannen immer durch (Schnitt aus zwei Bewegungen), andere nur leergeschossen
  return { open: s(e.open), out: s(e.out), in: [e.in! * len], ...(e.close && { close: s(e.close) }), bolt: empty || c === 'reload' ? s(e.bolt) : undefined };
}

export interface Frame {
  /** wechselt der Schlüssel, beginnt eine neue Bewegung */
  key: string;
  frame: number;
  /** so lange dauert der Übergang aus der gezeigten Haltung (s) */
  fade: number;
  /** Bilder der Bewegung [erstes, letztes] */
  range: readonly [number, number];
  /** gespielte Bilder je Sekunde (Schwung für den Übergang) */
  rate: number;
  rest?: readonly string[];
}
/** ruhende Haltung */
export const stillFrame = (key: string, frame: number, fade: number): Frame => ({ key, frame, fade, range: [Math.floor(frame), Math.ceil(frame)], rate: 0 });
/** Aufnahme `c` zum Zeitpunkt `t`, auf `len` Sekunden verteilt */
export function clipFrame(m: FpMeta, c: Clip, t: number, len: number, fade: number, key: string = c): Frame {
  const [a, b] = m.clips[c]!, x = len > 0 ? Math.min(1, Math.max(0, t / len)) : 1;
  return { key, frame: a + (b - a) * x, fade, range: [a, b], rate: x < 1 ? (b - a) / len : 0 };
}
/** letzte Patrone: ab diesem Anteil ist sie in der Röhre und die Hand geht zurück an den Vorderschaft … */
const LAST_IN = 0.84;
/** … und so lange dauert das (s) */
const HAND_BACK = 0.42;
/** Bild `t` Sekunden nach Beginn des Nachladens; null, wenn die Bewegung ausgelaufen ist */
export function reloadFrame(d: FpData, def: WeaponDef, t: number, empty: boolean, n: number): Frame | null {
  const m = d.meta, sh = def.shells;
  if (sh) {
    const count = Math.max(1, n), last = sh.start + count * sh.each;
    if (t < sh.start) return clipFrame(m, 'start', t, sh.start, 0.12);
    // die Aufnahme würde die Hand erst zur nächsten Patrone aus dem Bild führen
    const back = stillFrame('back', m.clips.idle![0], HAND_BACK);
    if (t < last - (1 - LAST_IN) * sh.each) {
      const i = Math.min(count - 1, Math.floor((t - sh.start) / sh.each));
      return clipFrame(m, 'shell', t - sh.start - i * sh.each, sh.each, i ? 0.12 : 0.06, `shell${i}`);
    }
    // leergeschossen: danach noch durchladen
    const x = t - last - sh.end, len = seconds(m, 'cycle');
    if (empty && m.clips.cycle && x >= 0) return x < len ? clipFrame(m, 'cycle', x, len, 0.2, 'pump') : null;
    return x < 0 ? back : null;
  }
  const { c, len } = magClip(m, def, empty);
  return t < len ? { ...clipFrame(m, c, t, len, 0.12), rest: !empty && m.clips.empty ? ACTION : undefined } : null;
}
/** Dauer des Ziehens im Bild (s) */
export const drawLength = (m: FpMeta, lock: number) => Math.min(lock * DRAW_TAIL, seconds(m, 'draw') / SLOWEST);
/** Schuss und Repetieren passen zusammen in die Schusspause */
const cycleRate = (m: FpMeta, interval: number) => Math.max(1, (seconds(m, 'cycle') + seconds(m, 'fire')) / (interval - 0.04));
/** Sekunden nach dem Schuss, zu denen die Hand den Verschluss bewegt (für den Ton); null ohne Repetieren */
export function cycleTime(id: string, interval: number): number | null {
  const m = fpData(id)?.meta;
  if (!m?.clips.cycle) return null;
  return (seconds(m, 'fire') + (m.ev.cycle?.bolt ?? 0) * seconds(m, 'cycle')) / cycleRate(m, interval);
}
/** Bild `t` Sekunden nach einem Schuss; null, wenn alles vorbei ist. Repetieren von Hand dauert bis zum nächsten Schuss. */
export function shotFrame(d: FpData, t: number, interval: number, last: boolean): Frame | null {
  const m = d.meta, rate = m.clips.cycle && !last ? cycleRate(m, interval) : 1;
  const fire = seconds(m, 'fire') / rate, cycle = last ? 0 : seconds(m, 'cycle') / rate;
  if (t < fire) return clipFrame(m, last && m.clips.fireLast ? 'fireLast' : 'fire', t, fire, 0.04, 'fire');
  if (t < fire + cycle) return clipFrame(m, 'cycle', t - fire, cycle, 0.08);
  return null;
}

/**
 * Zeit seit Beginn einer Handlung. Die Spiellogik zählt in Ticks (64/s); hier läuft die Zeit mit jedem Bild weiter und
 * nähert sich nur sanft der gemeldeten an. Sonst stünde die Bewegung bei 144 Hz in jedem zweiten Bild still.
 */
export class SoftClock {
  t = 99;
  /** `want`: Sekunden laut Spiellogik; liefert true, wenn eine neue Handlung begonnen hat */
  follow(dt: number, want: number): boolean {
    const err = want - (this.t + dt);
    if (Math.abs(err) > 0.12) {
      const fresh = err < 0;
      this.t = Math.max(0, want);
      return fresh;
    }
    this.t += Math.max(dt * 0.3, dt + err * (1 - Math.exp(-dt * 8)));
    return false;
  }
  run(dt: number) {
    this.t += dt;
  }
  stop() {
    this.t = 99;
  }
}

/**
 * Spielt Bewegungen einer Waffe ab. Wer aufruft, sagt in jedem Bild, welche Bewegung gerade läuft (`key`) und bei
 * welchem Bild sie steht. Wechselt der Schlüssel, läuft die neue sofort; der Abstand zur gezeigten Haltung und ihr Schwung
 * klingen gedämpft ab. So bleibt beim Übergang nie etwas stehen.
 */
export class FpPlayer {
  readonly pose: Pose;
  private last: Pose;
  private target: Pose;
  private next: Pose;
  /** Abstand und Tempo je Wert; bei Drehungen drei Werte Drehvektor im vierten Platz ungenutzt */
  private off: Float32Array;
  private vel: Float32Array;
  private key = '';
  private lastDt = 0;
  private since = 9;
  private fade = 0;
  /** Dauer des Übergangs je Arm: weit entfernte Hände brauchen länger, sonst schnellen sie zur Waffe */
  private arms = [0, 0];

  constructor(readonly d: FpData) {
    const n = d.meta.stride;
    [this.pose, this.last, this.target, this.next, this.off, this.vel] = Array.from({ length: 6 }, () => new Float32Array(n));
    samplePose(d, d.meta.clips.idle?.[0] ?? 0, this.pose);
    this.last.set(this.pose);
  }

  clip(c: Clip): [number, number] | null {
    return this.d.meta.clips[c] ?? null;
  }
  /** Länge einer Bewegung in Sekunden, wie sie aufgenommen wurde */
  length(c: Clip): number {
    const r = this.clip(c);
    return r ? (r[1] - r[0]) / this.d.meta.fps : 0;
  }

  /** gewünschte Haltung; `rest`: diese Teile bleiben in Ruhelage */
  private sample(frame: number, f: Frame, out: Pose) {
    samplePose(this.d, frame, out, f.range);
    if (!f.rest) return;
    this.d.meta.parts.forEach((p, i) => {
      if (f.rest!.includes(p)) out.set([0, 0, 0, 0, 0, 0, 1], PARTS + i * 7);
    });
  }

  update(dt: number, f: Frame) {
    const m = this.d.meta, { pose, target, off, vel } = this;
    this.sample(f.frame, f, target);
    if (f.key !== this.key) {
      const first = !this.key;
      this.key = f.key;
      this.fade = first ? 0 : f.fade;
      this.since = dt;
      if (this.fade > 0) this.launch(f, dt);
      else {
        // harter Schnitt: kein Schwung aus der Haltung davor
        pose.set(target);
        this.last.set(target);
        this.lastDt = dt;
        this.arms.fill(0);
        return;
      }
    } else this.since += dt;
    this.last.set(pose);
    this.lastDt = dt;
    const t = this.since;
    if (t >= Math.max(this.fade, ...this.arms) * 1.6) {
      pose.set(target);
      return;
    }
    // kritisch gedämpft: nach `fade` Sekunden sind noch 4 % des Abstands übrig, am Ende weich auf null
    const env = [this.fade, ...this.arms].map((f) => [5 / f, Math.exp((-5 / f) * t) * (1 - THREE.MathUtils.smoothstep(t, f, f * 1.6))]);
    let w = 0, e = 0;
    const use = (i: number) => ([w, e] = env[this.arm(i) + 1]);
    const at = (c: number) => (off[c] + (vel[c] + w * off[c]) * t) * e;
    layout(
      m,
      (q) => {
        use(q);
        _q1.fromArray(target, q).multiply(turn(at(q), at(q + 1), at(q + 2), _q2)).toArray(pose, q);
      },
      (o, n) => {
        for (let c = o; c < o + n; c++) {
          use(c);
          pose[c] = target[c] + at(c);
        }
      },
    );
  }

  /** zu welchem Arm gehört dieser Wert? 0 links, 1 rechts, -1 Waffe und Teile */
  private arm(i: number): number {
    const hands = this.d.meta.stride - 2 * HAND;
    if (i < NQ) return i < NQ / 2 ? 0 : 1;
    if (i < NQ + 6) return i < NQ + 3 ? 0 : 1;
    return i < hands ? -1 : i < hands + HAND ? 1 : 0;
  }

  /**
   * Beginn einer neuen Bewegung: Abstand und Tempo gegenüber der gezeigten Haltung festhalten. Die stammt vom vorigen
   * Bild, deshalb zählt der Abstand zur neuen Bewegung `ago` Sekunden früher.
   */
  private launch(f: Frame, ago: number) {
    const m = this.d.meta, { pose, last, target, next, off, vel } = this, H = 1 / 120;
    this.sample(f.frame + f.rate * H, f, next);
    for (const s of [0, 1]) {
      // Oberarm und Ellbogen: 0,25 s je Radiant Umweg
      let far = 0;
      for (const q of [0, 4]) far = Math.max(far, _q1.fromArray(pose, (s * NQ) / 2 + q).angleTo(_q2.fromArray(target, (s * NQ) / 2 + q)));
      this.arms[s] = Math.max(this.fade, Math.min(0.32, far * 0.25));
    }
    const pace = (i: number) => 5 / [this.fade, ...this.arms][this.arm(i) + 1];
    const dt = this.lastDt > 1e-4 ? this.lastDt : 1;
    layout(
      m,
      (q) => {
        spin(_q1.fromArray(target, q), _q2.fromArray(pose, q), _v0);
        spin(_q1.fromArray(last, q), _q2, _v1).divideScalar(dt);
        spin(_q1.fromArray(target, q), _q2.fromArray(next, q), _v2).divideScalar(H);
        _v0.addScaledVector(_v2, ago);
        _v1.sub(_v2);
        // Schwung begrenzen, damit nichts weit überschießt
        const max = 1.5 * pace(q) * _v0.length() + 4, l = _v1.length();
        if (l > max) _v1.multiplyScalar(max / l);
        _v0.toArray(off, q);
        _v1.toArray(vel, q);
      },
      (o, n, r) => {
        // Schwung der Lage: höchstens 1 m/s mehr als nötig (Beugungen in Grad: 200/s)
        const room = r === CURL ? 200 : 1 / m.unit / (r === m.pos ? 1 : m.len);
        for (let c = o; c < o + n; c++) {
          const go = (next[c] - target[c]) / H;
          off[c] = pose[c] - target[c] + go * ago;
          const v = (pose[c] - last[c]) / dt - go, max = 1.5 * pace(c) * Math.abs(off[c]) + room;
          vel[c] = Math.min(max, Math.max(-max, v));
        }
      },
    );
    m.parts.forEach((name, j) => {
      const o = PARTS + j * 7;
      if (LOOSE.test(name) && Math.hypot(off[o], off[o + 1], off[o + 2]) * m.len * m.unit > 0.03) for (const x of [off, vel]) x.fill(0, o, o + 7);
    });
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
