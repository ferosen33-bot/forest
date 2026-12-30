import * as THREE from 'three';

/**
 * Beinarbeit der Figuren aus echten Bewegungsaufnahmen (tools/assets/prepare_motion.py, Quellen in CREDITS.md).
 *
 * Die Aufnahmen liegen nicht als Gelenkdrehungen vor, sondern als Bahnen von Becken, Füßen und Knien im Körperraum
 * (x links, y oben, z vorn). So lassen sie sich frei drehen, strecken und mischen, ohne dass Füße rutschen:
 *  - Alle Zyklen haben denselben Takt (Phase 0 = linker Fuß vorn, 0,5 = rechter Fuß vorn).
 *  - Zu jeder Laufrichtung und jedem Tempo werden die nächstliegenden Aufnahmen gemischt, die Schrittlänge folgt dem Tempo.
 *  - Ein Fuß am Boden bleibt in der Welt stehen (Ballen fest), bis er wieder abhebt.
 *  - Im Stand bleiben die Füße beim Umsehen stehen und setzen erst nach, wenn sich der Körper weit genug gedreht hat.
 *  - Auf Stufen und Kanten steht jeder Fuß in der Höhe des Bodens unter ihm.
 */

interface Track {
  p?: Float32Array;
  q?: Float32Array;
}
export interface Motion {
  name: string;
  n: number;
  dur: number;
  /** m/s der Aufnahme (umgerechnet auf die Beinlänge der Figuren) */
  speed: number;
  /** Laufrichtung in Grad: 0 vorn, 90 links, 180 hinten */
  angle: number;
  /** Standphasen beider Füße (Phase von, bis), um 0 bzw. 0,5 */
  down: [number, number, number, number];
  tracks: Record<string, Track>;
  /** mittlere Höhe der Hüfte */
  hip: number;
  /** Weg des Bodens unter dem stehenden Ballen, hochgerechnet auf einen Zyklus (m) */
  way: number;
}

const motions = new Map<string, Motion>();
export const motion = (n: string) => motions.get(n)!;
export const motionsReady = () => motions.size > 0;

const around = (x: number, at: number) => {
  const d = (((x - at) % 1) + 1.5) % 1;
  return d - 0.5;
};

/** Aufnahmen aus der glTF-Datei übernehmen */
export function setMotions(clips: THREE.AnimationClip[], extras: { motion?: Record<string, { speed?: number; dur: number; angle?: number; contact?: { l: number[]; r: number[] } }>; reach?: number }) {
  for (const c of clips) {
    const x = extras.motion?.[c.name];
    if (!x) continue;
    const tracks: Record<string, Track> = {};
    let n = 1;
    for (const t of c.tracks) {
      const i = t.name.lastIndexOf('.'),
        node = t.name.slice(0, i),
        v = Float32Array.from(t.values);
      const k = (tracks[node] ??= {});
      n = t.times.length;
      if (t.name.slice(i + 1) === 'position') {
        for (let j = 0; j < v.length; j++) v[j] *= extras.reach ?? 1;
        k.p = v;
      } else k.q = v;
    }
    let hip = 0;
    const P = tracks.pelvis?.p;
    if (P) for (let j = 0; j < n; j++) hip += P[j * 3 + 1] / n;
    const d = x.contact;
    const m: Motion = {
      way: 0, name: c.name, n, dur: x.dur, speed: x.speed ?? 0, angle: x.angle ?? 0, tracks, hip,
      down: d ? [around(d.l[0], 0), endOf(d.l[0], d.l[1], 0), around(d.r[0], 0.5), endOf(d.r[0], d.r[1], 0.5)] : [0, 0, 0, 0],
    };
    if (d && tracks.foot_l) m.way = wayOf(m);
    motions.set(c.name, m);
  }
  const s = motions.get('stand')?.tracks;
  if (s) flat.forEach((q, k) => q.fromArray(s[k ? 'foot_r' : 'foot_l'].q!));
}
/** Ende der Standphase, gerechnet ab dem Aufsetzen */
const endOf = (a: number, b: number, at: number) => around(a, at) + ((b - a + 1) % 1);

/** So schnell zieht der Boden unter dem stehenden Fuß durch (mittlere Hälfte der Standphase beider Füße) */
function wayOf(m: Motion) {
  const a = (m.angle * Math.PI) / 180,
    p = new THREE.Vector3(),
    q = new THREE.Quaternion();
  let sum = 0;
  for (let k = 0; k < 2; k++) {
    const from = m.down[k * 2] + k * 0.5,
      len = m.down[k * 2 + 1] - m.down[k * 2];
    const pos = (t: number) => {
      const s = at(m, t, true),
        F = m.tracks[`foot_${S[k]}`];
      readP(F.p!, s, p);
      _ball.set(0, BALL, 0).applyQuaternion(readQ(F.q!, s, q)).add(p);
      return _ball.x * Math.sin(a) + _ball.z * Math.cos(a);
    };
    sum += (pos(from + len * 0.2) - pos(from + len * 0.8)) / (len * 0.6) / 2;
  }
  return sum;
}

// ------------------------------------------------------------------ Abtasten

/** Lage im Zyklus: `t` 0..1; Schleifen laufen über das Ende, Einzelbewegungen halten an */
function at(m: Motion, t: number, wrap: boolean) {
  if (wrap) {
    const x = (((t % 1) + 1) % 1) * m.n;
    const i = Math.floor(x) % m.n;
    return { i, j: (i + 1) % m.n, f: x - Math.floor(x) };
  }
  const x = Math.min(1, Math.max(0, t)) * (m.n - 1),
    i = Math.min(m.n - 2, Math.floor(x));
  return { i, j: i + 1, f: x - i };
}
type Spot = ReturnType<typeof at>;
export const spot = at;

function readP(a: Float32Array, s: Spot, out: THREE.Vector3) {
  const i = s.i * 3,
    j = s.j * 3,
    f = s.f;
  return out.set(a[i] + (a[j] - a[i]) * f, a[i + 1] + (a[j + 1] - a[i + 1]) * f, a[i + 2] + (a[j + 2] - a[i + 2]) * f);
}
export function readQ(a: Float32Array, s: Spot, out: THREE.Quaternion) {
  const i = s.i * 4,
    j = s.j * 4,
    g = a[i] * a[j] + a[i + 1] * a[j + 1] + a[i + 2] * a[j + 2] + a[i + 3] * a[j + 3] < 0 ? -s.f : s.f,
    e = 1 - s.f;
  return out.set(a[i] * e + a[j] * g, a[i + 1] * e + a[j + 1] * g, a[i + 2] * e + a[j + 2] * g, a[i + 3] * e + a[j + 3] * g).normalize();
}
/** Gewichtete Summe von Drehungen (danach normieren) */
export function addQ(sum: THREE.Quaternion, q: THREE.Quaternion, w: number) {
  const g = sum.x * q.x + sum.y * q.y + sum.z * q.z + sum.w * q.w < 0 ? -w : w;
  sum.set(sum.x + q.x * g, sum.y + q.y * g, sum.z + q.z * g, sum.w + q.w * g);
}

/**
 * Füße: Vorzeichen immer nach dem flach stehenden Fuß wählen. Beim Mischen von Lauf und Seitschritt liegen die Drehungen
 * sonst manchmal fast 180° auseinander und der Fuß springt von einem Bild zum nächsten herum.
 */
function addFoot(sum: THREE.Quaternion, q: THREE.Quaternion, w: number, k: number) {
  const r = flat[k];
  const g = r.x * q.x + r.y * q.y + r.z * q.z + r.w * q.w < 0 ? -w : w;
  sum.set(sum.x + q.x * g, sum.y + q.y * g, sum.z + q.z * g, sum.w + q.w * g);
}
const flat = [new THREE.Quaternion(), new THREE.Quaternion()];

// ------------------------------------------------------------------ Haltung der Beine

export interface FootPose {
  /** Knöchel und Knie im Körperraum */
  p: THREE.Vector3;
  knee: THREE.Vector3;
  /** Richtung Hüfte → Knöchel und quer dazu die Seite, zu der das Knie beugt */
  line: THREE.Vector3;
  pole: THREE.Vector3;
  /** Drehung des Fußes im Körperraum, Zehengelenk gegenüber dem Fuß */
  q: THREE.Quaternion;
  ball: THREE.Quaternion;
}
export interface LegPose {
  /** Mitte der Hüftgelenke, Drehung des Beckens (Körperraum) */
  hip: THREE.Vector3;
  pelvis: THREE.Quaternion;
  foot: [FootPose, FootPose];
  /** Bewegung der Brust um ihre mittlere Haltung */
  sway: THREE.Quaternion;
}
const newFoot = (): FootPose => ({ p: new THREE.Vector3(), knee: new THREE.Vector3(), line: new THREE.Vector3(0, -1, 0), pole: new THREE.Vector3(0, 0, 1), q: new THREE.Quaternion(), ball: new THREE.Quaternion() });
export const newLegPose = (): LegPose => ({ hip: new THREE.Vector3(), pelvis: new THREE.Quaternion(), foot: [newFoot(), newFoot()], sway: new THREE.Quaternion() });
const zero = (o: LegPose) => {
  o.hip.set(0, 0, 0);
  o.pelvis.set(0, 0, 0, 0);
  o.sway.set(0, 0, 0, 0);
  for (const f of o.foot) (f.p.set(0, 0, 0), f.knee.set(0, 0, 0), f.q.set(0, 0, 0, 0), f.ball.set(0, 0, 0, 0));
};
const unit = (o: LegPose) => {
  o.pelvis.normalize();
  o.sway.normalize();
  for (const f of o.foot) (f.q.normalize(), f.ball.normalize());
  bend(o);
};
/** Beugerichtung der Knie aus Hüfte, Knie und Knöchel; fast gestreckte Beine beugen zur Fußspitze */
export function bend(o: LegPose) {
  for (let k = 0; k < 2; k++) {
    const f = o.foot[k];
    _hip.set(k ? -0.1143 : 0.1143, 0, 0).applyQuaternion(o.pelvis).add(o.hip);
    f.line.subVectors(f.p, _hip).normalize();
    f.pole.subVectors(f.knee, _hip);
    f.pole.addScaledVector(f.line, -f.pole.dot(f.line));
    _hip.set(0, 1, 0).applyQuaternion(f.q).setY(0);
    f.pole.addScaledVector(_hip.addScaledVector(f.line, -_hip.dot(f.line)), 0.08).normalize();
  }
}
/** Höhe des tieferen Fußes: Aufsetzen unverändert, in der Flugphase höchstens rund 6 cm */
const lowSole = (h: number) => (h <= 0.025 ? h : 0.025 + 0.022 * (1 - Math.exp(-(h - 0.025) / 0.022)));
/** Höhe der Sohle (Ferse oder Ballen, was tiefer ist) */
const sole = (f: FootPose) => Math.min(f.p.y - 0.09, f.p.y + _hip.set(0, BALL, 0).applyQuaternion(f.q).y - 0.02);

const UP = new THREE.Vector3(0, 1, 0);
const _hip = new THREE.Vector3();
const _drift = new THREE.Vector3();
const _p = new THREE.Vector3(),
  _p2 = new THREE.Vector3(),
  _q = new THREE.Quaternion(),
  _y1 = new THREE.Quaternion(),
  _y2 = new THREE.Quaternion();
const S = ['l', 'r'] as const;
/** So weit dreht sich das Becken bzw. der Fuß höchstens in die Laufrichtung (rad) */
const HIP_TURN = 0.85,
  FOOT_TURN = 1.1;
const lim = (v: number, m: number) => Math.max(-m, Math.min(m, v));
export const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const wrapAngle = (a: number) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/** Aufnahme mit Gewicht `w` dazumischen; die Bahn der Füße wird um `turn` gedreht, Becken und Füße nur teilweise */
function mix(o: LegPose, m: Motion, t: number, wrap: boolean, w: number, turn = 0, tl = t, tr = t) {
  const s = at(m, t, wrap),
    T = m.tracks;
  const hipTurn = lim(turn * 0.6, HIP_TURN);
  _y1.setFromAxisAngle(UP, hipTurn);
  _y2.setFromAxisAngle(UP, lim(turn * 0.8, FOOT_TURN));
  readP(T.pelvis.p!, s, _p);
  if (turn) _p.applyAxisAngle(UP, turn);
  o.hip.addScaledVector(_p, w);
  addQ(o.pelvis, readQ(T.pelvis.q!, s, _q).premultiply(_y1), w);
  addQ(o.sway, readQ(T.sway.q!, s, _q), w);
  for (let k = 0; k < 2; k++) {
    const f = o.foot[k],
      A = T[`foot_${S[k]}`],
      s = at(m, k ? tr : tl, wrap);
    readP(A.p!, s, _p);
    readP(T[`knee_${S[k]}`].p!, s, _p2).sub(_p);
    if (turn) (_p.applyAxisAngle(UP, turn), _p2.applyQuaternion(_y2));
    f.p.addScaledVector(_p, w);
    f.knee.addScaledVector(_p2.add(_p), w);
    addFoot(f.q, readQ(A.q!, s, _q).premultiply(_y2), w, k);
    addQ(f.ball, readQ(T[`ball_${S[k]}`].q!, s, _q), w);
  }
}

/** Abstand zweier Stellen im Kreis 0..1: −0,5 … 0,5 */
const half = (x: number) => ((((x + 0.5) % 1) + 1) % 1) - 0.5;

/** Schritte je Sekunde beim Laufen (5,4 m/s: 2,8 – passt zum Abstand der Schrittgeräusche) */
export const stepsPerSecond = (speed: number) => 1.7 + 0.21 * speed;

/** Zwischen Knöchel und Ballen (Knochenlänge der Figuren) */
export const BALL = 0.1591;
/** Höhe des Ballens über der Sohle */
const _ball = new THREE.Vector3();

// ------------------------------------------------------------------ Füße in der Welt

interface Foot {
  /** Ballen in der Welt, wie er zuletzt gezeigt wurde */
  at: THREE.Vector3;
  yaw: number;
  /** Versatz gegenüber der Aufnahme: hält den Fuß am Boden fest, klingt in der Luft ab */
  off: THREE.Vector3;
  offYaw: number;
  /** Tempo des Versatzes, zuletzt gezeigtes Tempo des Fußes, letzter Ort und letzter Punkt der Bahn */
  offV: THREE.Vector3;
  v: THREE.Vector3;
  was: THREE.Vector3;
  to: THREE.Vector3;
  join: boolean;
  /** Rest des Schwungs beim Aufsetzen */
  slip: THREE.Vector3;
  down: boolean;
  lock: THREE.Vector3;
  lockYaw: number;
  /** Nachsetzen im Stand: 0..1, <0 = steht */
  step: number;
  span: number;
  from: THREE.Vector3;
  fromYaw: number;
  /** so hoch geht der Fuß beim Nachsetzen */
  high: number;
  /** Bodenhöhe unter dem Fuß gegenüber der Figur */
  floor: number;
  lift: number;
  /** Fuß wurde zu weit vom Weg weggedreht: hebt kurz ab und setzt neu auf, statt zu gleiten */
  loose: boolean;
}
const newState = (): Foot => ({ at: new THREE.Vector3(), yaw: 0, off: new THREE.Vector3(), offYaw: 0, offV: new THREE.Vector3(), v: new THREE.Vector3(), was: new THREE.Vector3(), to: new THREE.Vector3(), join: false, slip: new THREE.Vector3(), down: false, lock: new THREE.Vector3(), lockYaw: 0, step: -1, span: 0.25, from: new THREE.Vector3(), fromYaw: 0, high: 0.05, floor: 0, lift: 0, loose: false });

/** Bodenhöhe unter einem Punkt der Welt, null = nichts in Reichweite */
export type FloorAt = (x: number, y: number, z: number) => number | null;

export interface GaitInput {
  /** Tempo im Körperraum: x links, z vorn (m/s) */
  vx: number;
  vz: number;
  speed: number;
  moving: boolean;
  onGround: boolean;
  /** Steigen/Fallen (m/s), nur in der Luft */
  vy: number;
  duck: number;
  /** Größe der Figur */
  scale: number;
  /** Lage der Figur: Füße (Welt) und Blickrichtung des Körperraums */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Verschiebung der Figur, damit der Kopf über der Mitte steht (Körperraum) */
  sx: number;
  sz: number;
  /** Aufnahmen für vorwärts (Zombies haben eigene Gangarten) */
  walk?: string;
  run?: string;
  /** Haltung im Stand: Aufnahme oder vorgegebene Haltung (Ducken, ohne Waffe) */
  stand?: string;
  still?: LegPose;
  /** Anteil von `still` an der Standhaltung */
  stillW: number;
  floor?: FloorAt | null;
}

/** So weit werden Schritte gegenüber der Aufnahme höchstens gestreckt */
const STRETCH = 1.12;
/** So schnell dreht die Laufrichtung der Beine höchstens (rad/s) */
const TURN = 9;
/** So lange bremst ein Fuß beim Aufsetzen (s) */
const SOFT = 0.006;
/** Sprung: Tempo beim Absprung (m/s), ordnet die Aufnahme dem Steigen und Fallen zu */
const JUMP_V = 6.35,
  AIR_TIME = 0.635;

export class Gait {
  readonly pose = newLegPose();
  private readonly idle = newLegPose();
  private readonly go = newLegPose();
  private readonly air = newLegPose();
  readonly feet: [Foot, Foot] = [newState(), newState()];
  phase = 0;
  /** Anteil Laufen gegenüber Stehen, Rennen gegenüber Gehen, Luft */
  move = 0;
  run = 0;
  fly = 0;
  /** −1 rechter Fuß vorn … +1 linker Fuß vorn */
  step = 0;
  /** Auf und Ab der Hüfte um ihre mittlere Höhe (m) */
  bob = 0;
  /** Drehung des Beckens zu den stehenden Füßen, wenn sich der Körper im Stand dreht */
  private twist = 0;
  /** Lage im Sprung: 0 = Absprung, 1 = Landung */
  airT = 0;
  private v = new THREE.Vector2();
  private dir = 0;
  private reach = 1;
  /** Anteil der Standzeit gegenüber der Aufnahme, Standphasen beider Füße */
  private brisk = 1;
  private win: number[] = [0, 0, 0, 0];
  /** Rennende Zombies: Anteil des schnellen Laufs an den Beinen */
  private fast = 0;
  /** Stelle jedes Fußes in der Aufnahme: läuft stetig weiter, auch wenn sich Tempo und Standzeit ändern */
  private own: [number, number] = [0, 0];
  private calm = 0;
  private clock = Math.random() * 10;
  private last = new THREE.Vector3();
  private fresh = true;
  private wasMoving = false;
  private wasGround = true;
  /** Gewichte der Laufrichtungen: vorn, links, hinten, rechts */
  private side = [1, 0, 0, 0];
  private hipMean = 0.92;

  /** Füße ohne Übergang neu setzen (Teleport, neue Runde) */
  reset() {
    this.fresh = true;
  }

  /** Bahnen für Laufen mit den aktuellen Gewichten bei Phase `ph` */
  private walkPose(o: LegPose, i: GaitInput, ph: number, l = this.warp(ph, 0), r = this.warp(ph, 1)) {
    zero(o);
    const [F, L, B, R] = this.side,
      run = this.run;
    let mean = 0;
    const add = (name: string, nominal: number, w: number) => {
      if (w < 0.004) return;
      const m = motion(name);
      mix(o, m, ph, true, w, wrapAngle(this.dir - nominal), l, r);
      mean += m.hip * w;
    };
    for (const [w, names] of [[1 - run, [i.walk ?? 'walkF', 'walkL', 'walkB', 'walkR']], [run, [i.run ?? 'runF', 'runL', 'runB', 'runR']]] as const) {
      if (w < 0.004) continue;
      // Rennende Zombies: Beine zur Hälfte aus dem schnellen Lauf, sonst wären die Schritte viel zu kurz
      if (w === run && i.run) {
        const fast = this.fast;
        add('runF', 0, F * w * fast);
        add(i.run, 0, F * w * (1 - fast));
      } else add(names[0], 0, F * w);
      add(names[1], Math.PI / 2, L * w);
      add(names[2], Math.PI, B * w);
      add(names[3], -Math.PI / 2, R * w);
    }
    unit(o);
    this.hipMean = mean;
    this.stretch(o, i);
    const low = Math.min(sole(o.foot[0]), sole(o.foot[1])),
      cut = low - lowSole(low);
    for (const f of o.foot) ((f.p.y -= cut), (f.knee.y -= cut * 0.5));
    bend(o);
  }

  /**
   * Schneller als die Aufnahme: Der Fuß steht kürzer am Boden und schwingt länger, statt immer weiter auszugreifen.
   * Rechnet die Phase des Takts für einen Fuß in die Phase der Aufnahme um.
   */
  private warp(ph: number, foot: 0 | 1) {
    const g = this.brisk;
    if (g > 0.999) return ph;
    const a = this.win[foot * 2],
      b = this.win[foot * 2 + 1],
      h = Math.max(0.02, (b - a) / 2),
      c = (a + b) / 2 + foot * 0.5;
    const x = ((((ph - c + 0.5) % 1) + 1) % 1) - 0.5,
      d = Math.abs(x),
      n = h * g;
    return c + Math.sign(x) * (d < n ? d / g : h + ((d - n) * (0.5 - h)) / (0.5 - n));
  }

  /** Weg der Aufnahmen je Zyklus mit den aktuellen Gewichten */
  private length(i: GaitInput) {
    const [F, L, B, R] = this.side,
      d = (n: string) => motion(n).way;
    const fast = i.run ? this.fast : 0;
    const w = F * d(i.walk ?? 'walkF') + L * d('walkL') + B * d('walkB') + R * d('walkR');
    const r = F * (i.run ? fast * d('runF') + (1 - fast) * d(i.run) : d('runF')) + L * d('runL') + B * d('runB') + R * d('runR');
    return w + (r - w) * this.run;
  }

  /** Schritte auf das Tempo strecken oder kürzen (nur längs der Laufrichtung) */
  private stretch(o: LegPose, i: GaitInput) {
    const ux = Math.sin(this.dir),
      uz = Math.cos(this.dir),
      k = this.reach;
    const wide = 1 + 0.5 * i.duck;
    for (let n = 0; n < 2; n++) {
      const f = o.foot[n];
      const x = f.p.x - o.hip.x,
        z = f.p.z - o.hip.z;
      const a = x * ux + z * uz;
      // weiche Grenze: So weit reicht ein Bein
      const to = a * k,
        far = (a > 0 ? 0.475 : 0.62) - 0.1 * i.duck;
      const b = Math.abs(to) < far * 0.75 ? to : Math.sign(to) * (far * 0.75 + far * 0.25 * Math.tanh((Math.abs(to) - far * 0.75) / (far * 0.25)));
      const s = x - a * ux,
        t = z - a * uz;
      const nx = o.hip.x + b * ux + s * wide,
        nz = o.hip.z + b * uz + t * wide;
      f.knee.x += (nx - f.p.x) * 0.5;
      f.knee.z += (nz - f.p.z) * 0.5;
      f.p.x = nx;
      f.p.z = nz;
      if (k < 1) f.p.y = 0.11 + (f.p.y - 0.11) * Math.max(0.35, Math.sqrt(k));
    }
  }

  /** Phase, in der die Füße der Aufnahme am ehesten dort stehen, wo sie gerade sind */
  private match(i: GaitInput) {
    let best = this.phase,
      cost = 1e9;
    const keep = this.reach;
    this.reach = Math.max(0.6, this.reach);
    for (let k = 0; k < 16; k++) {
      const ph = k / 16;
      this.walkPose(this.go, i, ph);
      let c = 0;
      for (let n = 0; n < 2; n++) {
        this.ballOf(this.go.foot[n], i, _p);
        const F = this.feet[n];
        c += (_p.x - F.at.x) ** 2 + (_p.z - F.at.z) ** 2 + 2 * (_p.y - F.at.y) ** 2;
      }
      if (c < cost) (cost = c), (best = ph);
    }
    this.reach = keep;
    this.phase = best;
  }

  /** Ballen eines Fußes in der Welt (ohne Versatz) */
  private ballOf(f: FootPose, i: GaitInput, out: THREE.Vector3) {
    _ball.set(0, BALL, 0).applyQuaternion(f.q).add(f.p);
    _ball.x += i.sx;
    _ball.z += i.sz;
    _ball.multiplyScalar(i.scale);
    const c = Math.cos(i.yaw),
      s = Math.sin(i.yaw);
    return out.set(i.x + _ball.x * c + _ball.z * s, i.y + _ball.y, i.z - _ball.x * s + _ball.z * c);
  }

  update(i: GaitInput, dt: number) {
    // Beim Richtungswechsel steht der Körper nur einen Augenblick: die Füße laufen weiter
    this.halt = i.moving ? 0 : this.halt + dt;
    if (!i.moving && this.wasMoving && i.onGround && i.duck < 0.99 && this.halt < 0.07) i.moving = true;
    const k = (rate: number) => (dt <= 0 ? 1 : 1 - Math.exp(-rate * dt));
    const jump = Math.hypot(i.x - this.last.x, i.y - this.last.y, i.z - this.last.z);
    if (jump > 1.2 + i.speed * dt * 2) this.fresh = true;
    const drift = !this.fresh && !i.moving && i.onGround && dt > 0 && jump / dt > 0.5 ? _drift.set(i.x - this.last.x, 0, i.z - this.last.z) : null;
    this.last.set(i.x, i.y, i.z);
    this.clock += dt;
    if (i.moving && dt > 0 && jump < 0.15 * i.speed * dt) {
      // läuft auf der Stelle (Vorschau, Tests): der Boden zieht unter der Figur durch
      const c = Math.cos(i.yaw),
        s = Math.sin(i.yaw),
        bx = -(i.vx * c + i.vz * s) * dt,
        bz = -(-i.vx * s + i.vz * c) * dt;
      for (const F of this.feet) ((F.lock.x += bx), (F.lock.z += bz), (F.at.x += bx), (F.at.z += bz));
    }
    // ---------------- Tempo und Richtung
    const kv = this.wasMoving ? k(16) : 1;
    this.v.x += (i.vx - this.v.x) * kv;
    this.v.y += (i.vz - this.v.y) * kv;
    const sp = i.speed / i.scale;
    let flip = false;
    if (i.moving && i.speed > 0.3 * i.scale) {
      const to = Math.atan2(Math.abs(this.v.x) + Math.abs(this.v.y) > 0.2 ? this.v.x : i.vx, Math.abs(this.v.x) + Math.abs(this.v.y) > 0.2 ? this.v.y : i.vz);
      const by = wrapAngle(to - this.dir);
      flip = this.wasMoving && Math.abs(by) > 1.5;
      // Kurven dreht das Becken mit, einen Haken schlägt der nächste Schritt
      this.dir = wrapAngle(this.dir + (this.wasMoving && !flip && !this.fresh ? lim(by, TURN * dt) : by));
    }
    const a = Math.abs(this.dir) / (Math.PI / 2),
      left = this.dir >= 0;
    // Schnell seitwärts trägt der Lauf mit gedrehter Hüfte, langsam der Seitschritt der Aufnahme
    const share = 1 - 0.72 * smooth(2, 4.4, sp) * (1 - i.duck);
    const want = [0, 0, 0, 0],
      at90 = left ? 1 : 3;
    if (a <= 1) {
      const t = smooth(0, 1, a);
      want[at90] = t * share;
      want[0] = 1 - want[at90];
    } else {
      const t = a - 1,
        b = smooth(0.12, 0.5, t);
      want[at90] = share * (1 - smooth(0, 1, t));
      want[2] = (1 - want[at90]) * b;
      want[0] = (1 - want[at90]) * (1 - b);
    }
    const kw = this.fresh || !this.wasMoving || flip ? 1 : k(14);
    for (let n = 0; n < 4; n++) this.side[n] += (want[n] - this.side[n]) * kw;
    const run = smooth(1.5, 3.5, sp) * (1 - i.duck);
    this.run += (run - this.run) * (this.fresh ? 1 : k(10));
    this.fast += (0.55 * smooth(2.2, 4.5, sp) - this.fast) * (this.fresh ? 1 : k(9));
    // ---------------- Takt und Schrittlänge
    const slow = i.walk ? 0.5 / motion(i.walk).dur + 0.16 * sp : 0;
    const steps = i.walk && sp < 3 ? slow * 2 + (stepsPerSecond(sp) - slow * 2) * smooth(1.6, 3, sp) : stepsPerSecond(sp) * Math.min(1, 0.72 + 0.28 * sp);
    const cyc = steps / 2 / Math.sqrt(i.scale);
    if (i.moving) {
      const want = sp / cyc / Math.max(0.2, this.length(i)),
        ks = this.fresh || !this.wasMoving ? 1 : k(10);
      this.reach += (Math.min(want, STRETCH) - this.reach) * ks;
      this.brisk += (Math.max(0.5, Math.min(1, STRETCH / want)) - this.brisk) * ks;
      this.windows(i);
      if (this.fresh) this.phase = 0;
      else if (!this.wasMoving || flip || !this.wasGround) this.match(i);
      const next = this.fresh || !this.wasMoving || flip || !this.wasGround ? -1 : (this.phase + cyc * dt) % 1;
      for (const n of [0, 1] as const) {
        const at = this.warp(this.phase, n);
        if (next < 0) this.own[n] = at;
        else {
          const to = this.warp(next, n);
          this.own[n] += half(to - at);
          this.own[n] += half(to - this.own[n]) * k(9);
        }
      }
      if (next >= 0) this.phase = next;
    }
    this.move += ((i.moving ? 1 : 0) - this.move) * (this.fresh ? 1 : k(i.moving ? 13 : 9));
    this.fly += ((i.onGround ? 0 : 1) - this.fly) * (this.fresh ? 1 : k(i.onGround ? 22 : 16));

    // ---------------- Haltungen
    const o = this.pose;
    const I = this.idle;
    zero(I);
    const stand = i.stand && i.stillW < 0.999 ? motion(i.stand) : null;
    if (stand) mix(I, stand, this.clock / stand.dur, true, 1 - i.stillW);
    if (i.still && (i.stillW > 0.001 || !stand)) add(I, i.still, stand ? i.stillW : 1);
    unit(I);
    const G = this.go;
    if (this.move > 0.002 || i.moving) this.walkPose(G, i, this.phase, this.own[0], this.own[1]);
    zero(o);
    add(o, I, 1 - this.move);
    if (this.move > 0.002) add(o, G, this.move);
    unit(o);
    if (i.still && i.duck > 0.001 && this.move > 0.002) {
      // geduckt gehen: Becken wie in der Hocke, Füße wie beim Gehen
      const w = i.duck * this.move;
      o.hip.y += (i.still.hip.y - o.hip.y) * w;
      o.pelvis.slerp(i.still.pelvis, w * 0.7);
    }
    this.bob = this.move > 0.002 ? (G.hip.y - this.hipMean) * this.move : 0;
    if (this.fly > 0.002) {
      const A = this.air,
        aim = Math.min(1, Math.max(0, (JUMP_V - i.vy) / (2 * JUMP_V)));
      // beginnt immer beim Absprung und läuft mit der Zeit weiter; das Steigen und Fallen führt nach
      if (this.wasGround && !i.onGround) this.airT = 0;
      else if (!i.onGround) this.airT = Math.min(1, this.airT + dt / AIR_TIME + (aim - this.airT) * k(9));
      const u = this.airT;
      const back = Math.abs(this.dir) > 1.9;
      const wide = back ? 0 : smooth(1.5, 4.5, sp);
      zero(A);
      if (wide < 0.99) mix(A, motion('hop'), u, false, 1 - wide);
      if (wide > 0.01) mix(A, motion('leap'), u, false, wide, lim(this.dir, 1.2));
      unit(A);
      // Füße hängen an der Hüfte, nicht am Boden
      const up = o.hip.y - A.hip.y;
      A.hip.y += up;
      for (const f of A.foot) ((f.p.y += up), (f.knee.y += up));
      const keep = this.fly;
      o.hip.lerp(A.hip, keep);
      o.pelvis.slerp(A.pelvis, keep);
      o.sway.slerp(A.sway, keep);
    }

    // ---------------- Füße
    if (drift) for (const F of this.feet) (F.lock.add(drift), F.at.add(drift), F.from.add(drift));
    const src = !i.onGround ? this.air : i.moving ? G : I;
    const started = i.moving && (!this.wasMoving || flip || !this.wasGround);
    const D = this.down(i);
    let busy = this.feet[0].step >= 0 || this.feet[1].step >= 0;
    const need = [0, 0];
    for (let n = 0; n < 2; n++) {
      const F = this.feet[n],
        f = src.foot[n];
      const to = this.ballOf(f, i, _p);
      if (this.fresh) {
        F.at.copy(to);
        F.off.set(0, 0, 0);
        F.offYaw = 0;
        F.lock.copy(to);
        F.lockYaw = F.yaw = i.yaw;
        F.step = -1;
        F.down = true;
        F.floor = 0;
        F.lift = 0;
        continue;
      }
      if (i.moving || !i.onGround) {
        if (started || F.step >= 0 || this.wasGround !== i.onGround) {
          // Übergang ohne Sprung: Der Fuß behält Ort und Tempo, der Unterschied zur neuen Bahn klingt aus
          F.off.set(F.at.x + F.v.x * dt - to.x, 0, F.at.z + F.v.z * dt - to.z);
          F.offYaw = lim(wrapAngle(F.yaw - i.yaw), 1.2);
          F.offV.set(0, 0, 0);
          F.join = true;
          F.step = -1;
          F.down = F.loose = false;
          F.lift = 0;
        } else if (dt > 0 && (F.join || (F.down && !D[n]))) {
          F.join = false;
          F.offV.set(F.v.x - (to.x - F.to.x) / dt, 0, F.v.z - (to.z - F.to.z) / dt).clampLength(0, 5);
        }
        const max = 0.17 * i.scale,
          far = F.off.length();
        if (!i.onGround || !D[n]) F.loose = false;
        else if (F.down ? Math.hypot(F.lock.x - to.x, F.lock.z - to.z) > max : far > max * 0.9) F.loose = true;
        const down = i.onGround && D[n] && (F.loose ? !F.down && far < max * 0.35 : F.down || sole(this.shown.foot[n]) < 0.07);
        const land = down && !F.down;
        if (land) {
          // bremst in wenigen Hundertstelsekunden ab, statt im selben Bild stehen zu bleiben
          F.slip.copy(F.v).multiplyScalar(-SOFT);
          F.lock.set(to.x + F.off.x - F.slip.x, 0, to.z + F.off.z - F.slip.z);
          F.lockYaw = i.yaw + F.offYaw;
          F.loose = false;
        } else if (F.down && !down && F.loose) F.offV.set(0, 0, 0);
        F.down = down;
        if (!land) F.slip.multiplyScalar(down ? Math.exp(-dt / SOFT) : 0);
        const hop = F.loose ? 0.05 * smooth(0.04, 0.15, far / i.scale) : 0;
        F.lift += (hop - F.lift) * k(22);
        if (down) {
          F.off.set(F.lock.x - to.x, 0, F.lock.z - to.z);
          F.offYaw = lim(wrapAngle(F.lockYaw - i.yaw), 0.6);
          F.lockYaw = i.yaw + F.offYaw;
        } else {
          // kritisch gedämpfte Feder
          const r = i.onGround ? 17 : 11,
            d = Math.exp(-r * dt);
          for (const c of ['x', 'z'] as const) {
            const e = F.offV[c] + r * F.off[c];
            F.off[c] = (F.off[c] + e * dt) * d;
            F.offV[c] = (F.offV[c] - r * e * dt) * d;
          }
          F.offYaw *= Math.exp(-(i.onGround ? 13 : 9) * dt);
        }
        F.at.set(to.x + F.off.x + F.slip.x, to.y, to.z + F.off.z + F.slip.z);
        F.yaw = i.yaw + F.offYaw;
      } else {
        // Stand
        if (this.wasMoving || !this.wasGround) {
          const planted = this.wasGround ? F.down : true;
          F.lock.copy(F.at);
          F.lockYaw = F.yaw;
          F.step = -1;
          F.loose = false;
          if (!planted) this.stepTo(F, to, i.scale);
          busy ||= F.step >= 0;
        }
        need[n] = Math.hypot(F.lock.x - to.x, F.lock.z - to.z) / i.scale + Math.abs(wrapAngle(i.yaw - F.lockYaw)) * 0.24;
        if (F.step >= 0) {
          F.step += dt / F.span;
          const t = Math.min(1, F.step),
            e = t * t * (3 - 2 * t);
          // mit dem Schwung, den der Fuß hatte
          const g = t * (1 - t) * (1 - t) * F.span;
          F.at.set(F.from.x + (to.x - F.from.x) * e + F.offV.x * g, to.y, F.from.z + (to.z - F.from.z) * e + F.offV.z * g);
          F.yaw = F.fromYaw + wrapAngle(i.yaw - F.fromYaw) * e;
          F.lift = Math.sin(Math.PI * t) * F.high;
          if (t >= 1) {
            F.step = -1;
            F.lift = 0;
            F.lock.copy(F.at);
            F.lockYaw = F.yaw;
          }
        } else {
          F.at.set(F.lock.x, to.y, F.lock.z);
          F.yaw = F.lockYaw;
          F.lift = 0;
        }
        F.down = F.step < 0;
      }
    }
    if (!i.moving && i.onGround && !this.fresh) {
      this.calm += dt;
      if (!busy) {
        // erst der Fuß, der weiter weg ist; kleine Abweichungen bleiben, bis die Figur eine Weile ruhig steht
        const n = need[0] >= need[1] ? 0 : 1;
        if (need[n] > (this.calm > 1.2 ? 0.07 : 0.13)) this.stepTo(this.feet[n], this.ballOf(I.foot[n], i, _p), i.scale);
      }
    } else this.calm = 0;

    // Becken steht zwischen den Füßen und dem Blick
    const turn = !i.moving && i.onGround ? lim((wrapAngle(this.feet[0].yaw - i.yaw) + wrapAngle(this.feet[1].yaw - i.yaw)) * 0.3, 0.6) : 0;
    this.twist += (turn - this.twist) * k(14);
    if (Math.abs(this.twist) > 1e-3) o.pelvis.premultiply(_y1.setFromAxisAngle(UP, this.twist));

    // ---------------- Übergänge: Beim Wechsel (Start, Stopp, Richtung, Sprung) klingt der Unterschied zum letzten Bild aus
    const change = !this.fresh && (i.moving !== this.wasMoving || i.onGround !== this.wasGround || flip);
    for (let n = 0; n < 2; n++) {
      const f = o.foot[n],
        s = src.foot[n];
      f.q.copy(s.q);
      f.ball.copy(s.ball);
      f.line.copy(s.line);
      f.pole.copy(s.pole);
      f.p.y = s.p.y;
    }
    if (change) {
      this.fade = 0;
      this.carry(o);
    }
    this.fade += dt;
    const w = this.fresh ? 0 : 1 - smooth(0, 0.24, this.fade);
    if (w > 0) this.release(o, w);
    this.keep(o);

    // ---------------- Bodenhöhe je Fuß
    for (const F of this.feet) {
      let h = 0;
      if (i.floor && i.onGround) {
        const y = i.floor(F.at.x, i.y, F.at.z);
        if (y !== null) h = lim(y - i.y, 0.4 * i.scale);
      }
      F.floor += (h - F.floor) * (this.fresh ? 1 : k(F.down ? 24 : 14));
    }

    const ux = Math.sin(this.dir),
      uz = Math.cos(this.dir);
    const gap = i.moving ? ((G.foot[0].p.x - G.foot[1].p.x) * ux + (G.foot[0].p.z - G.foot[1].p.z) * uz) / 0.75 : 0;
    this.step += (lim(gap, 1) - this.step) * k(25);
    for (let n = 0; n < 2; n++) {
      const F = this.feet[n];
      if (this.fresh || dt <= 0) F.v.set(0, 0, 0);
      else F.v.set((F.at.x - F.was.x) / dt, 0, (F.at.z - F.was.z) / dt).clampLength(0, 14);
      F.was.copy(F.at);
      this.ballOf(src.foot[n], i, F.to);
    }
    this.wasMoving = i.moving;
    this.wasGround = i.onGround;
    this.fresh = false;
  }
  // Zuletzt gezeigte Haltung und ihr Unterschied zur neuen: Becken, Brust, Füße
  private readonly shown = newLegPose();
  private readonly diff = newLegPose();
  private fade = 9;
  private halt = 9;
  private keep(o: LegPose) {
    const S = this.shown;
    S.hip.copy(o.hip);
    S.pelvis.copy(o.pelvis);
    S.sway.copy(o.sway);
    for (let n = 0; n < 2; n++) {
      const a = S.foot[n],
        b = o.foot[n];
      a.q.copy(b.q);
      a.ball.copy(b.ball);
      a.line.copy(b.line);
      a.pole.copy(b.pole);
      a.p.y = b.p.y + this.feet[n].lift;
    }
  }
  private carry(o: LegPose) {
    const D = this.diff,
      S = this.shown;
    const rot = (d: THREE.Quaternion, a: THREE.Quaternion, b: THREE.Quaternion) => d.copy(b).invert().premultiply(a);
    D.hip.subVectors(S.hip, o.hip);
    rot(D.pelvis, S.pelvis, o.pelvis);
    rot(D.sway, S.sway, o.sway);
    for (let n = 0; n < 2; n++) {
      const d = D.foot[n],
        a = S.foot[n],
        b = o.foot[n];
      rot(d.q, a.q, b.q);
      rot(d.ball, a.ball, b.ball);
      d.line.subVectors(a.line, b.line);
      d.pole.subVectors(a.pole, b.pole);
      d.p.y = a.p.y - b.p.y;
    }
  }
  private release(o: LegPose, w: number) {
    const D = this.diff;
    const rot = (q: THREE.Quaternion, d: THREE.Quaternion) => q.premultiply(_q.set(0, 0, 0, 1).slerp(d, w));
    o.hip.addScaledVector(D.hip, w);
    rot(o.pelvis, D.pelvis);
    rot(o.sway, D.sway);
    for (let n = 0; n < 2; n++) {
      const d = D.foot[n],
        b = o.foot[n];
      rot(b.q, d.q);
      rot(b.ball, d.ball);
      b.line.addScaledVector(d.line, w).normalize();
      b.pole.addScaledVector(d.pole, w).normalize();
      b.p.y += d.p.y * w;
    }
  }

  private stepTo(F: Foot, to: THREE.Vector3, scale: number) {
    const far = Math.hypot(F.at.x - to.x, F.at.z - to.z) / scale;
    F.from.copy(F.at);
    F.fromYaw = F.yaw;
    F.offV.copy(F.v).clampLength(0, 6);
    F.step = 0;
    F.span = 0.2 + 0.16 * Math.min(1, far / 0.6);
    F.high = 0.045 + 0.06 * Math.min(1, far / 0.5);
  }

  /** Standphasen mit den aktuellen Gewichten */
  private windows(i: GaitInput) {
    const [F, L, B, R] = this.side,
      out = [0, 0, 0, 0];
    for (const [w, n] of [[1 - this.run, [i.walk ?? 'walkF', 'walkL', 'walkB', 'walkR']], [this.run, [i.run ?? 'runF', 'runL', 'runB', 'runR']]] as const)
      [F, L, B, R].forEach((s, k) => {
        if (s * w < 0.004) return;
        const d = motion(n[k]).down;
        for (let c = 0; c < 4; c++) out[c] += d[c] * s * w;
      });
    this.win = out;
  }

  /** Welche Füße stehen gerade am Boden? */
  private down(i: GaitInput): [boolean, boolean] {
    if (!i.moving) return [true, true];
    const on = (foot: 0 | 1) => {
      const a = this.win[foot * 2],
        b = this.win[foot * 2 + 1],
        x = half(this.own[foot] - (a + b) / 2 - foot * 0.5);
      return Math.abs(x) < (b - a) / 2;
    };
    return [on(0), on(1)];
  }
}

/** Haltung mit Gewicht addieren */
function add(o: LegPose, a: LegPose, w: number) {
  if (w <= 0) return;
  o.hip.addScaledVector(a.hip, w);
  addQ(o.pelvis, a.pelvis, w);
  addQ(o.sway, a.sway, w);
  for (let n = 0; n < 2; n++) {
    o.foot[n].p.addScaledVector(a.foot[n].p, w);
    o.foot[n].knee.addScaledVector(a.foot[n].knee, w);
    addFoot(o.foot[n].q, a.foot[n].q, w, n);
    addQ(o.foot[n].ball, a.foot[n].ball, w);
  }
}
