import * as THREE from 'three';
import type { ActionInfo } from '@strike/shared';

/**
 * Wurf- und Messerbewegungen der Figuren (Mitspieler, Gegner, Bots) als kurze Abläufe für Waffenhalter, freie Hand
 * und Oberkörper. Der Kopf bleibt dabei an seinem Platz, damit Bild und Trefferzonen übereinstimmen.
 * Werte im Körperraum relativ zur Brust: +x rechts, +y oben, −z vorne. Rein rechnerisch, getestet in test/actions.test.ts.
 */

/** [x, y, z, Neigung, Drehung (+ = links), Rolle, Oberkörperdrehung, Vorbeugen, freie Hand x, y, z, Anteil freie Hand, Hand offen] */
type State = number[];
/** Zeitpunkt (s) nach Beginn, danach der Zustand */
type Key = [number, State];

export const HOLD = new THREE.Vector3(0.22, 0, -0.36);
const REST: State = [HOLD.x, HOLD.y, HOLD.z, 0, 0, 0, 0, 0, -0.2, -0.12, -0.3, 0, 0];

export type ActionName = 'cook' | 'cookLob' | 'throw' | 'lob' | 'slashR' | 'slashL' | 'stab';

export const ACTIONS: Record<ActionName, Key[]> = {
  // Stift ziehen (freie Hand an der Granate), dann ausholen und halten
  cook: [
    [0.1, [0.14, 0.02, -0.34, 0.2, 0.2, 0, -0.1, 0.0, 0.02, 0.02, -0.36, 1, 0]],
    [0.32, [0.36, 0.3, 0.06, 1.7, -0.2, 0, -0.55, -0.03, -0.2, 0.08, -0.46, 1, 0]],
  ],
  cookLob: [
    [0.1, [0.14, 0.0, -0.34, 0.1, 0.2, 0, -0.1, 0.0, 0.02, 0.0, -0.36, 1, 0]],
    [0.32, [0.32, -0.36, 0.1, -1.9, 0, 0, -0.35, 0.04, -0.22, -0.02, -0.4, 1, 0]],
  ],
  throw: [
    [0.07, [0.28, 0.42, -0.18, 1.1, 0, 0, -0.05, 0.0, -0.24, -0.02, -0.34, 1, 0.3]],
    [0.14, [0.14, 0.2, -0.55, 0.1, 0.1, 0, 0.4, 0.05, -0.28, -0.14, -0.16, 1, 1]],
    [0.26, [-0.04, -0.14, -0.46, -0.9, 0.3, 0, 0.5, 0.07, -0.3, -0.2, -0.08, 0.8, 1]],
    [0.5, REST],
  ],
  lob: [
    [0.09, [0.24, -0.34, -0.26, -1.1, 0, 0, 0, 0.04, -0.24, -0.06, -0.3, 1, 0.2]],
    [0.18, [0.16, -0.06, -0.54, -0.1, 0.1, 0, 0.25, 0.02, -0.28, -0.14, -0.2, 0.9, 1]],
    [0.28, [0.14, 0.12, -0.54, 0.6, 0.1, 0, 0.25, 0.0, -0.28, -0.18, -0.14, 0.6, 1]],
    [0.5, REST],
  ],
  // Schnitt von rechts nach links, der nächste kommt aus der Rückhand
  slashR: [
    [0.06, [0.44, 0.16, -0.22, 0.2, -0.9, -0.5, -0.4, 0.0, -0.18, -0.02, -0.28, 0.8, 0]],
    [0.13, [0.18, 0.1, -0.58, 0, 0.2, -1.1, 0.1, 0.03, -0.24, -0.06, -0.2, 1, 0]],
    [0.2, [-0.14, -0.04, -0.46, -0.2, 1.2, -1.1, 0.45, 0.03, -0.3, -0.1, -0.12, 1, 0]],
    [0.42, REST],
  ],
  slashL: [
    [0.06, [-0.1, 0.14, -0.36, 0.2, 1.2, 1.0, 0.4, 0.0, -0.3, -0.1, -0.12, 0.8, 0]],
    [0.13, [0.14, 0.08, -0.58, 0, 0.1, 1.2, 0, 0.025, -0.26, -0.08, -0.18, 1, 0]],
    [0.2, [0.42, -0.02, -0.4, -0.1, -0.9, 1.0, -0.35, 0.025, -0.2, -0.04, -0.26, 1, 0]],
    [0.42, REST],
  ],
  // Stich mit Schulter und Gewicht dahinter
  stab: [
    [0.1, [0.3, 0.04, -0.1, 0.1, 0, 0, -0.55, 0.0, -0.2, 0.02, -0.4, 1, 0]],
    [0.18, [0.08, 0.1, -0.66, 0.05, 0.05, -0.3, 0.5, 0.08, -0.3, -0.08, -0.1, 1, 0]],
    [0.32, [0.08, 0.09, -0.64, 0, 0.05, -0.3, 0.45, 0.07, -0.3, -0.1, -0.1, 1, 0]],
    [0.7, REST],
  ],
};

/** Zwischenwerte mit stetiger Geschwindigkeit; Anfang und Ende ruhen */
function sample(from: State, keys: Key[], t: number, out: State) {
  const T = (i: number) => (i < 0 ? 0 : keys[i][0]);
  const V = (i: number) => (i < 0 ? from : keys[i][1]);
  const last = keys.length - 1;
  if (t >= keys[last][0]) {
    for (let c = 0; c < out.length; c++) out[c] = keys[last][1][c];
    return;
  }
  let i = 0;
  while (keys[i][0] <= t) i++;
  const h = T(i) - T(i - 1), u = (t - T(i - 1)) / h;
  const u2 = u * u, u3 = u2 * u;
  for (let c = 0; c < out.length; c++) {
    const a = V(i - 1)[c], b = V(i)[c];
    const ma = i === 0 ? 0 : (b - V(i - 2)[c]) / (T(i) - T(i - 2));
    const mb = i === last ? 0 : (V(i + 1)[c] - a) / (T(i + 1) - T(i - 1));
    out[c] = (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * h * ma + (3 * u2 - 2 * u3) * b + (u3 - u2) * h * mb;
  }
}

export interface ActionPose {
  /** Waffenhalter relativ zur Brust */
  off: THREE.Vector3;
  rot: THREE.Euler;
  twist: number;
  lean: number;
  /** freie Hand und wie stark sie dem Ziel folgt */
  left: THREE.Vector3;
  leftW: number;
  /** Hand nach dem Loslassen geöffnet 0..1 */
  open: number;
  /** Waffe wird gerade gezogen: 0..1 abgesenkt */
  dip: number;
}

const DIP = { down: 0.07, end: 0.34 };
const ss = THREE.MathUtils.smoothstep;

export class ActionTrack {
  readonly pose: ActionPose = { off: HOLD.clone(), rot: new THREE.Euler(), twist: 0, lean: 0, left: new THREE.Vector3(), leftW: 0, open: 0, dip: 0 };
  private cur: State = [...REST];
  private from: State = [...REST];
  private name: ActionName | null = null;
  private t = 0;
  private dipT = DIP.end;
  private prev: ActionInfo = { pin: 0, thrown: 0, melee: 0 };
  private back = false;

  /** laufender Ablauf (für Tests/Diagnose) */
  get playing(): ActionName | null {
    return this.name;
  }

  private start(n: ActionName) {
    this.name = n;
    this.t = 0;
    this.from = [...this.cur];
  }

  /** Neuen Zustand aus dem Snapshot übernehmen; true = in diesem Bild beginnt etwas */
  input(a: ActionInfo): boolean {
    const p = this.prev;
    this.prev = a;
    if (a.melee && !p.melee) {
      this.start(a.melee === 2 ? 'stab' : this.back ? 'slashL' : 'slashR');
      if (a.melee === 1) this.back = !this.back;
      return true;
    }
    if (a.thrown && !p.thrown) {
      this.start(a.thrown === 2 ? 'lob' : 'throw');
      return true;
    }
    if (a.pin && !p.pin) {
      this.start(a.pin === 2 ? 'cookLob' : 'cook');
      return true;
    }
    if (p.thrown && !a.thrown) this.draw();
    // Waffe gewechselt, ohne zu werfen: zurück in die Grundhaltung
    if (p.pin && !a.pin && !a.thrown) this.settle();
    return false;
  }

  /** neue Waffe in die Hand nehmen */
  draw() {
    this.dipT = 0;
  }

  private settle() {
    this.name = null;
    this.t = 0;
    this.from = [...this.cur];
  }

  reset() {
    this.name = null;
    this.cur = [...REST];
    this.from = [...REST];
    this.dipT = DIP.end;
    this.prev = { pin: 0, thrown: 0, melee: 0 };
  }

  update(dt: number): ActionPose {
    this.t += dt;
    this.dipT = Math.min(DIP.end, this.dipT + dt);
    const keys = this.name ? ACTIONS[this.name] : SETTLE;
    sample(this.from, keys, this.t, this.cur);
    const holds = this.name === 'cook' || this.name === 'cookLob';
    if (this.name && !holds && this.t >= keys[keys.length - 1][0]) this.settle();
    const c = this.cur, p = this.pose;
    p.off.set(c[0], c[1], c[2]);
    p.rot.set(c[3], c[4], c[5], 'YXZ');
    p.twist = c[6];
    p.lean = c[7];
    p.left.set(c[8], c[9], c[10]);
    p.leftW = Math.min(1, Math.max(0, c[11]));
    p.open = Math.min(1, Math.max(0, c[12]));
    p.dip = ss(this.dipT, 0, DIP.down) * (1 - ss(this.dipT, DIP.down, DIP.end));
    return p;
  }
}
const SETTLE: Key[] = [[0.18, REST]];
