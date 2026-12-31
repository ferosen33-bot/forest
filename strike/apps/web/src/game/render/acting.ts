import { clamp, type WeaponDef } from '@strike/shared';
import { Shock } from '../recoil';
import type { Clip, FpData, Frame, ReloadPlan } from './fpanim';
import type { Carry, Motion } from './stride';

/**
 * Regie der Ich-Ansicht: Die Aufnahmen (fpanim.ts) bewegen Hände und Teile, die Waffe selbst stünde dabei still. Hier
 * bekommt sie Gewicht: Sie kippt zum Magazin, wird beim Herausziehen nach unten gerissen, beim Einschieben hochgestoßen,
 * schwingt nach, bleibt beim Anlaufen zurück und hebt im Fall ab. Alles kommt obendrauf und ändert keine Zeiten der Spiellogik.
 */

const DEG = Math.PI / 180;
export type Key = readonly [number, readonly number[]];

/**
 * Runde Kurve durch Stützstellen [Zeit, Werte]: gleiches Tempo auf beiden Seiten jeder Stütze, kein Überschwingen
 * zwischen ihnen. Mit weichem Halt an jeder Stütze wirkte die Bewegung wie eine Reihe einzelner Rucke.
 */
export function track(keys: readonly Key[], t: number): number[] {
  const n = keys.length;
  if (t <= keys[0][0]) return [...keys[0][1]];
  if (t >= keys[n - 1][0]) return [...keys[n - 1][1]];
  const i = keys.findIndex(([x]) => x > t) - 1;
  const [t0, a] = keys[i],
    [t1, b] = keys[i + 1],
    h = t1 - t0,
    k = (t - t0) / h;
  const slope = (j: number, c: number) => {
    // am ersten und letzten Bild steht die Waffe still
    if (j === 0 || j === n - 1) return 0;
    const u = (keys[j][1][c] - keys[j - 1][1][c]) / (keys[j][0] - keys[j - 1][0]),
      v = (keys[j + 1][1][c] - keys[j][1][c]) / (keys[j + 1][0] - keys[j][0]);
    return u * v <= 0 ? 0 : Math.sign(u) * Math.min(Math.abs(u + v) / 2, 3 * Math.min(Math.abs(u), Math.abs(v)));
  };
  const k2 = k * k,
    k3 = k2 * k;
  return a.map((v, c) => v + (b[c] - v) * (3 * k2 - 2 * k3) + h * ((k3 - 2 * k2 + k) * slope(i, c) + (k3 - k2) * slope(i + 1, c)));
}

/** läuft einem Ziel hinterher und schwingt etwas darüber hinaus */
class Follow {
  v = 0;
  private vel = 0;
  constructor(
    private w: number,
    private z: number,
  ) {}
  step(dt: number, to: number) {
    for (let t = dt; t > 1e-6; ) {
      const h = Math.min(t, 1 / 240);
      this.vel += ((to - this.v) * this.w * this.w - 2 * this.z * this.w * this.vel) * h;
      this.v += this.vel * h;
      t -= h;
    }
    return this.v;
  }
}

type Kind = 'mag' | 'pistol' | 'shells';
const kindOf = (def: WeaponDef): Kind => (def.shells ? 'shells' : def.category === 'pistol' ? 'pistol' : 'mag');

/**
 * Haltung der Waffe während des Nachladens: [Neigung, Drehung, Verkanten, rechts, hoch, zurück] (Bogenmaß, m).
 * Sie kippt mit dem Magazinschacht zur linken Hand, sackt kurz vor dem Einschieben ab und richtet sich zum Verschluss auf.
 */
export function reloadKeys(def: WeaponDef, plan: ReloadPlan, len: number): Key[] {
  const kind = kindOf(def),
    s = kind === 'pistol' ? 1.25 : def.category === 'sniper' ? 0.8 : def.category === 'lmg' ? 0.6 : 1;
  const zero = [0, 0, 0, 0, 0, 0],
    first = plan.in[0],
    last = plan.in[plan.in.length - 1];
  const k = (t: number, ...v: number[]): Key => [t, v.map((x) => x * s)];
  if (kind === 'shells') {
    // Röhre von unten laden: seitlich gekippt halten, bei jeder Patrone ein kleiner Schub (siehe reloadHits)
    const keys = [k(0, 0, 0, 0, 0, 0, 0), k(first * 0.7, 0.05, 0.04, 0.1, -0.012, 0.012, 0)];
    plan.in.forEach((t, i) => keys.push(k(t, 0.05 + (i % 2) * 0.012, 0.04, 0.1 + (i % 2) * 0.02, -0.012, 0.013, 0)));
    if (plan.bolt) keys.push(k(plan.bolt, 0.03, -0.03, -0.06, 0, 0.006, 0.006));
    keys.push([Math.max(len, (plan.bolt ?? last) + 0.35), zero]);
    return keys.filter((q, i) => !i || q[0] > keys[i - 1][0] + 0.02);
  }
  const out = plan.out ?? first * 0.45,
    gap = first - out;
  const keys: Key[] = [
    [0, zero],
    // ausholen: kurz andrücken, dann hochnehmen
    k(out * 0.3, -0.02, 0.01, -0.03, 0, -0.006, -0.004),
    k(out * 0.85, 0.07, 0.04, -0.15, -0.012, 0.014, 0.004),
    k(out + gap * 0.22, 0.045, 0.05, -0.2, -0.018, 0.008, 0),
    k(out + gap * 0.6, 0.095, 0.075, -0.24, -0.026, 0.022, 0.006),
    k(first - Math.min(0.12, gap * 0.2), 0.065, 0.06, -0.2, -0.022, 0.012, 0),
    k(first + 0.09, 0.1, 0.05, -0.15, -0.016, 0.022, 0.004),
  ];
  if (plan.bolt && plan.bolt > first + 0.3) {
    keys.push(k(plan.bolt - 0.13, 0.035, -0.045, 0.07, 0.004, 0.008, 0.012), k(plan.bolt + 0.07, 0.015, -0.02, 0.03, 0, 0.003, -0.006));
    keys.push([Math.max(len, plan.bolt + 0.3), zero]);
  } else keys.push([Math.max(len, first + 0.35), zero]);
  return keys;
}

/** Stöße beim Nachladen: Zeitpunkt, Art, Stärke */
export type Hit = readonly [number, 'open' | 'out' | 'in' | 'pull' | 'snap', number];
export function reloadHits(def: WeaponDef, plan: ReloadPlan): Hit[] {
  const kind = kindOf(def),
    s = kind === 'mag' ? 1 : kind === 'shells' ? 0.6 : 0.75,
    h: Hit[] = [];
  if (plan.open !== undefined) h.push([plan.open, 'open', s]);
  if (plan.out !== undefined) h.push([plan.out, 'out', s]);
  for (const t of plan.in) h.push([t, 'in', s]);
  if (plan.close !== undefined) h.push([plan.close, 'in', s]);
  if (plan.bolt !== undefined) h.push([plan.bolt - 0.13, 'pull', s], [plan.bolt, 'snap', s]);
  return h.sort((a, b) => a[0] - b[0]);
}

/** Ziehen: aus der Tiefe mit der Mündung voran hochschwingen, leicht über das Ziel hinaus und setzen (Zeit als Anteil) */
const DRAW_GUN: Key[] = [
  [0, [-0.42, 0.2, 0.34, 0.02, -0.11, 0.03]],
  [0.24, [-0.2, 0.1, 0.17, 0.012, -0.045, 0.02]],
  [0.5, [0.03, -0.02, -0.045, -0.002, 0.007, -0.006]],
  [0.74, [-0.008, 0.004, 0.012, 0, -0.002, 0.001]],
  [1, [0, 0, 0, 0, 0, 0]],
];
const DRAW_SMALL: Key[] = [
  [0, [-0.5, 0.1, 0.2, 0.02, -0.1, 0.03]],
  [0.28, [-0.12, 0.03, 0.05, 0.006, -0.025, 0.008]],
  [0.52, [0.05, -0.012, -0.03, 0, 0.007, -0.008]],
  [0.76, [-0.01, 0, 0.008, 0, -0.002, 0.002]],
  [1, [0, 0, 0, 0, 0, 0]],
];
export const drawView = (def: WeaponDef, x: number) => track(def.category === 'pistol' || def.category === 'knife' || def.category === 'grenade' ? DRAW_SMALL : DRAW_GUN, x);

// ------------------------------------------------------------------ Tragen beim Rennen

/** Gewehr quer vor der Brust, Mündung links oben; beide Arme arbeiten mit den Schritten */
const CARRY_LONG: Carry = { pose: [0.19, 0.58, -0.34, -0.1, -0.034, -0.2], swing: [0.02, 0.06, -0.075, 0.02, 0.004, 0.014], beat: [0.04, 0, 0, 0, 0.014, 0.004] };
/** Kurzwaffe: beide Hände vor der Brust, Mündung nach links oben */
const CARRY_SHORT: Carry = { pose: [0.2, 0.36, -0.3, -0.05, -0.018, -0.045], swing: [0.03, 0.08, -0.08, 0.022, 0, 0.016], beat: [0.05, 0, 0, 0, 0.014, 0] };
/** Messer und Granate: der Arm schwingt frei aus der Schulter */
const CARRY_LIGHT: Carry = { pose: [-0.12, 0.1, 0.1, 0, -0.01, 0.02], swing: [0.4, 0.12, 0.06, -0.022, 0.05, -0.085], beat: [0.03, 0, 0, 0, 0.016, 0] };
export const carryOf = (def: WeaponDef): Carry => (def.category === 'knife' || def.category === 'grenade' ? CARRY_LIGHT : def.category === 'pistol' ? CARRY_SHORT : CARRY_LONG);

// ------------------------------------------------------------------ Ansehen

interface Step {
  /** Bilder a → b der Aufnahme zwischen den Sekunden `from` und `to`, danach stehen bleiben */
  clip: Clip;
  a: number;
  b: number;
  from: number;
  to: number;
  fade: number;
}
/** Wurf und Fang: Beginn und Ende (s), Höhe (m), Umdrehungen */
export interface Toss {
  from: number;
  to: number;
  high: number;
  turns: number;
  /** um den Abzugsfinger statt um den Schwerpunkt drehen */
  finger?: boolean;
}
export interface Look {
  len: number;
  view: Key[];
  steps: Step[];
  toss: Toss[];
  /** linke Hand lässt los: Beginn, Ende (s) */
  free?: [number, number];
  /** Handgriffe, die man hört: Zeitpunkt (s), Klang, Tempo, Lautstärke */
  sounds: LookSound[];
}
export type LookSound = readonly [t: number, clip: string, rate: number, gain: number];

// Vor dem Drehen geht die Waffe ein Stück nach vorn: Am Körper gedreht käme der Schaft vor die Kamera und verdeckte das
// halbe Bild. Ausgestreckt sieht man sie ganz, mitsamt ihrem Skin.
const LEFT = [0.07, 0.98, -0.34, -0.15, -0.045, -0.42];
const RIGHT = [0.08, -0.96, 0.32, -0.09, -0.045, -0.44];
/** Magazin prüfen: Schacht zur Kamera */
const WELL = [0.46, 1.06, -0.82, -0.12, -0.012, -0.41];
/** von oben: Visier, Deckel und Auswurf */
const TOP = [-0.28, 0.88, 0.64, -0.12, -0.014, -0.42];
/** Mündung nach oben, erst die linke, dann die rechte Seite */
const RAISE_L = [0.72, 0.62, -0.5, -0.19, -0.05, -0.44];
const RAISE_R = [0.74, -0.5, 0.42, -0.1, -0.05, -0.45];
const LEFT_SMALL = [0.2, 0.94, -0.34, -0.05, -0.012, -0.11];
const RIGHT_SMALL = [0.16, -0.94, 0.3, -0.08, -0.012, -0.12];
const WELL_SMALL = [0.44, 1, -0.78, -0.05, -0.014, -0.13];
const TOP_SMALL = [-0.26, 0.86, 0.62, -0.05, -0.006, -0.12];
const RAISE_L_SMALL = [0.66, 0.52, -0.46, -0.07, -0.024, -0.13];
const RAISE_R_SMALL = [0.72, -0.46, 0.44, -0.06, -0.024, -0.13];
const REST = [0, 0, 0, 0, 0, 0];
const drift = (v: number[], k: number) => v.map((x, i) => (i < 3 ? x * (1 + k) : x));
const looks = new Map<string, Look>();

/** So viele verschiedene Abläufe gibt es je Waffe; sie wechseln sich ab */
export const LOOKS = 2;

/**
 * Ansehen mit echten Handgriffen. Ablauf 0: linke Seite, Magazin (Trommel, Vorderschaft) prüfen, von oben über Visier und
 * Deckel, rechte Seite, Verschluss. Ablauf 1: Mündung nach oben, langsam um den Lauf drehen, beide Seiten.
 */
export function lookOf(d: FpData | null, def: WeaponDef, n = 0): Look {
  const key = `${def.id}/${n % LOOKS}`;
  let L = looks.get(key);
  if (L && d) return L;
  L = plan(d, def, n % LOOKS);
  if (d) looks.set(key, L);
  return L;
}

function plan(d: FpData | null, def: WeaponDef, n: number): Look {
  const m = d?.meta,
    steps: Step[] = [];
  if (def.category === 'knife' && n === 1)
    // Klinge gegen das Licht drehen, dann hoch werfen: zwei Umdrehungen
    return {
      len: 4.3,
      steps,
      sounds: [
        [0.1, 'gear', 1.2, 0.5],
        [1.3, 'gear', 1.4, 0.4],
        [2.5, 'throw', 1.3, 0.4],
        [3.12, 'gear', 1.5, 0.75],
      ],
      toss: [{ from: 2.5, to: 3.12, high: 0.3, turns: 2 }],
      view: [
        [0, REST],
        [0.45, [0.35, 0.85, 0.35, -0.14, 0.02, -0.12]],
        [1.2, [0.45, 1.05, 0.5, -0.14, 0.025, -0.12]],
        [1.9, [0.95, -0.55, 0.5, -0.14, -0.01, -0.12]],
        [2.45, [0.5, -0.2, 0.15, -0.11, -0.05, -0.13]],
        [3.1, [0.4, -0.1, 0.05, -0.1, -0.02, -0.13]],
        [3.6, [0.2, 0.02, 0, -0.05, -0.012, -0.07]],
        [4.3, REST],
      ],
    };
  if (def.category === 'knife')
    return {
      len: 4,
      steps,
      sounds: [
        [0.1, 'gear', 1.2, 0.5],
        [1.2, 'throw', 1.5, 0.35],
        [1.7, 'gear', 1.5, 0.6],
        [2.9, 'throw', 1.7, 0.3],
        [3.28, 'gear', 1.6, 0.6],
      ],
      toss: [
        { from: 1.22, to: 1.72, high: 0.17, turns: 1 },
        { from: 2.92, to: 3.3, high: 0.09, turns: -1 },
      ],
      view: [
        [0, REST],
        [0.42, [0.85, -0.75, 0.25, -0.17, -0.03, -0.1]],
        [1, [0.95, -0.85, 0.35, -0.17, -0.03, -0.1]],
        [1.2, [0.5, -0.3, 0.12, -0.13, -0.05, -0.13]],
        [1.7, [0.5, -0.25, 0.1, -0.12, -0.035, -0.13]],
        [2.15, [0.74, 0.1, 0.03, -0.08, 0, -0.12]],
        [2.75, [0.72, 0.24, 0, -0.08, 0, -0.12]],
        [3.35, [0.25, 0.04, 0, -0.05, -0.012, -0.08]],
        [4, REST],
      ],
    };
  if (def.category === 'grenade')
    return {
      len: 3.2,
      steps,
      sounds: [
        [0.1, 'gear', 1.1, 0.5],
        [1.68, 'throw', 1.4, 0.35],
        [2.14, 'gear', 1.3, 0.7],
      ],
      toss: [{ from: 1.7, to: 2.16, high: 0.11, turns: 1 }],
      view: [
        [0, REST],
        [0.45, [0.25, 0.5, -0.3, -0.05, 0.01, -0.04]],
        [0.95, [0.3, -0.35, 0.3, -0.055, 0.015, -0.05]],
        [1.5, [0.15, -0.1, 0.1, -0.05, 0, -0.05]],
        [2.3, [0.1, 0, 0, -0.04, -0.01, -0.04]],
        [3.2, REST],
      ],
    };
  const small = def.category === 'pistol',
    [A, B] = small ? [LEFT_SMALL, RIGHT_SMALL] : [LEFT, RIGHT];
  // ---------------- linke Seite, dabei prüft die linke Hand das Magazin
  const view: Key[] = [
    [0, REST],
    [0.5, drift(A, -0.06)],
    [1.15, drift(A, 0.06)],
  ];
  const sounds: LookSound[] = [[0.06, 'gear', small ? 1.15 : 0.95, 0.75]];
  if (n === 1) {
    // Mündung nach oben, einmal langsam herum, dann abgesenkt die andere Seite
    const [U, V] = small ? [RAISE_L_SMALL, RAISE_R_SMALL] : [RAISE_L, RAISE_R];
    sounds.push([1.3, 'gear', 1.05, 0.5], [2.6, 'gear', 0.9, 0.55], [3.9, 'gear', 1.1, 0.5]);
    view.splice(1, 2, [0.62, drift(U, -0.05)], [1.5, drift(U, 0.07)], [2.25, drift(V, -0.05)], [3.1, drift(V, 0.07)], [3.7, drift(B, -0.04)], [4.4, drift(B, 0.06)], [4.95, REST]);
    return { len: 4.95, view, steps, toss: [], sounds };
  }
  let t = 1.15;
  const R = m?.clips.reload,
    E = m?.ev.reload;
  /** Aufnahme bis Bild b vor, halten, zurück */
  const peek = (clip: Clip, a: number, b: number, hold: number, pace = 1) => {
    const len = (b - a) / 30 / pace;
    steps.push({ clip, a, b, from: t, to: t + len, fade: 0.18 }, { clip, a: b, b: a, from: t + len + hold, to: t + 2 * len + hold, fade: 0 });
    // Schacht etwas zur Kamera, nah genug, dass man das Magazin sieht
    const mid = small ? WELL_SMALL : WELL;
    view.push([t + len * 0.75, drift(mid, -0.05)], [t + len + hold + 0.1, drift(mid, 0.05)]);
    // Klang genau dann, wenn das Magazin den Schacht verlässt bzw. wieder einrastet
    const [out, back] = clip === 'cycle' ? ['rack', ''] : small ? ['pistol_out', 'pistol_in'] : ['rifle_out', 'rifle_in'];
    if (clip !== 'start') {
      sounds.push([t + len * 0.72, out, 0.97, 0.62]);
      if (back) sounds.push([t + len * 1.35 + hold, back, 1, 0.66]);
    } else sounds.push([t + 0.1, 'gear', 1, 0.6]);
    t += 2 * len + hold;
  };
  const toss: Toss[] = [];
  let free: [number, number] | undefined;
  if (def.id === 'vector45') {
    // schwere Pistole einmal um den Finger wirbeln
    const mid = [0.12, 0.12, -0.08, -0.04, 0.012, -0.07];
    toss.push({ from: t + 0.42, to: t + 0.86, high: 0, turns: -1, finger: true });
    sounds.push([t + 0.42, 'throw', 1.5, 0.3], [t + 0.86, 'gear', 1.3, 0.8]);
    free = [t + 0.1, t + 1.15];
    view.push([t + 0.36, mid], [t + 0.9, [0.02, 0.1, -0.05, -0.04, 0, -0.07]]);
    t += 1.05;
  } else if (def.id === 'p9') void 0;
  else if (R && E) {
    const span = R[1] - R[0],
      at = (x: number) => R[0] + x * span;
    // Maschinengewehr: Deckel auf, Blick auf den Gurt
    if (E.open) peek('reload', at(E.open - 0.09), at((E.open + E.out!) / 2 + 0.02), 0.6);
    else peek('reload', at(0), at(E.out! + (0.05)), 0.4);
  } else if (m?.clips.cycle) peek('cycle', m.clips.cycle[0], m.clips.cycle[0] + (m.clips.cycle[1] - m.clips.cycle[0]) * 0.45, 0.35, 0.7);
  else if (m?.clips.start) peek('start', m.clips.start[0], m.clips.start[1], 0.4, 0.9);
  // ---------------- von oben über Visier und Deckel, dann rechte Seite
  const T = small ? TOP_SMALL : TOP;
  view.push([t + 0.42, drift(T, -0.05)], [t + 0.95, drift(T, 0.08)]);
  t += 0.95;
  sounds.push([t + 0.05, 'gear', 1.05, 0.55]);
  view.push([t + 0.5, drift(B, -0.06)], [t + 1.2, drift(B, 0.06)]);
  t += 1.2;
  // ---------------- Verschluss
  const run = (clip: Clip, a: number, b: number) => {
    const len = (b - a) / 30;
    steps.push({ clip, a, b, from: t + 0.1, to: t + 0.1 + len, fade: 0.32 });
    view.push([t + 0.45, [0.06, -0.1, 0.04, -0.045, -0.004, small ? -0.09 : -0.14]], [t + 0.1 + len, [0.03, -0.05, 0.02, -0.02, 0, small ? -0.04 : -0.07]]);
    sounds.push([t + 0.1 + len * (def.shells || clip === 'cycle' ? 0.22 : 0.4), def.shells ? 'rack' : small ? 'pistol_slide' : clip === 'cycle' ? 'bolt' : 'rifle_bolt', 1, 0.6]);
    t += 0.1 + len;
  };
  const Z = m?.clips.empty ? 'empty' : 'reload',
    z = m?.clips[Z],
    bolt = m?.ev[Z]?.bolt;
  if (m?.clips.cycle && !def.shells) run('cycle', ...m.clips.cycle);
  else if (z && bolt !== undefined && !toss.length)
    // erst nach dem Einrasten, sonst flöge ein Magazin in die Waffe
    run(Z, z[0] + Math.max((m?.ev[Z]?.in ?? 0) + 0.03, bolt - (small ? 0.26 : 0.16)) * (z[1] - z[0]), Math.min(z[1], z[0] + (bolt + 0.12) * (z[1] - z[0])));
  view.push([t + 0.5, REST]);
  return { len: t + 0.5, view, steps, toss, free, sounds };
}

/** So weit sinken die Schultern (Einheiten des Skeletts), wenn die Waffe beim Ansehen nach vorn geht */
export const armDrop = (c: WeaponDef['category'] | undefined, v: readonly number[]) => Math.max(0, -v[5]) * (c === 'pistol' || c === 'grenade' ? 300 : c === 'knife' ? 160 : 40);

/** Bild der Aufnahme `t` Sekunden nach Beginn des Ansehens; null = Hände in Ruhe */
export function lookFrame(d: FpData, L: Look, t: number): Frame | null {
  for (let i = L.steps.length - 1; i >= 0; i--) {
    const s = L.steps[i];
    if (t < s.from) continue;
    const next = L.steps[i + 1],
      range = d.meta.clips[s.clip]!;
    // nach dem letzten Bild einer Kette gehen die Hände in die Ruhe zurück
    if (t > s.to && (!next || next.fade > 0)) return null;
    const x = Math.min(1, (t - s.from) / (s.to - s.from)),
      e = next && !next.fade ? 1 - (1 - x) ** 1.8 : s.fade ? x : x * x * (3 - 2 * x);
    let j = i;
    while (j > 0 && !L.steps[j].fade) j--;
    return { key: `look${j}`, frame: s.a + (s.b - s.a) * e, fade: s.fade || 0.12, range, rate: 0 };
  }
  return null;
}

/** Wurf und Fang zum Zeitpunkt t: Höhe (m), Drehung (rad), Öffnung der Hand 0…1; `dip` = Hand federt mit */
export function tossAt(T: Toss, t: number) {
  const u = (t - T.from) / (T.to - T.from);
  if (u < -0.35 || u > 1.6) return null;
  const x = clamp(u, 0, 1);
  // ausholen vor dem Wurf, nachgeben beim Fangen
  const dip = u < 0 ? -Math.sin((1 + u / 0.35) * Math.PI) * 0.35 : u < 1 ? Math.sin(x * Math.PI) * 0.3 : -Math.sin(((u - 1) / 0.6) * Math.PI) * 0.9;
  return { up: 4 * x * (1 - x) * T.high, turn: x * T.turns * Math.PI * 2, open: u <= 0 || u >= 1.05 ? 0 : clamp(Math.min(u / 0.12, (1.05 - u) / 0.16), 0, 1), dip: dip * 0.02, finger: !!T.finger };
}

// ------------------------------------------------------------------ Gewicht

export interface Move {
  /** Tempo nach rechts und vorn (m/s), Steigen/Fallen (m/s) */
  side: number;
  fwd: number;
  vy: number;
  onGround: boolean;
  duck: number;
}

/** Gewicht der Waffe: Trägheit beim Laufen, Springen, Landen, Ducken und die Stöße der Handgriffe */
export class Heft {
  /** Drehung und Verschiebung um den Griff */
  readonly out: Motion = [0, 0, 0, 0, 0, 0];
  /** Neigen und Rollen der Kamera (Bogenmaß) */
  readonly cam = { pitch: 0, roll: 0 };
  private slowS = 0;
  private slowF = 0;
  private slowD = 0;
  private x = new Follow(13, 0.5);
  private z = new Follow(13, 0.55);
  private fly = new Follow(15, 0.5);
  private bow = new Follow(14, 0.6);
  private fell = 0;
  private ground = true;
  /** Stöße: Drehung x, y, z und Weg x, y, z */
  private hits = [new Shock(26, 0.38), new Shock(24, 0.42), new Shock(22, 0.36), new Shock(26, 0.45), new Shock(27, 0.4), new Shock(27, 0.45)];
  private view = [new Shock(17, 0.55), new Shock(15, 0.5)];

  /** Stoß mit ungefährem Ausschlag je Achse (Bogenmaß, m), Kamera in Grad [Neigen, Rollen] */
  push(gun: readonly number[], cam: readonly number[] = [0, 0]) {
    gun.forEach((v, i) => this.hits[i].push(v));
    cam.forEach((v, i) => this.view[i].push(v * DEG));
  }

  hit(kind: Hit[1], s: number) {
    const r = 0.85 + Math.random() * 0.3;
    const p = (gun: number[], cam: number[]) => this.push(gun.map((v) => v * s * r), cam.map((v) => v * s));
    if (kind === 'open') p([0.02, 0, 0.035, 0, 0.003, 0], [0, 0.15]);
    // Magazin wird herausgerissen: Mündung nickt, Waffe folgt der Hand nach unten
    else if (kind === 'out') p([-0.032, 0.012, -0.03, -0.003, -0.008, 0], [-0.1, 0.32]);
    // Magazin rastet ein: Stoß von unten
    else if (kind === 'in') p([0.045, -0.01, 0.035, 0.002, 0.012, 0.002], [0.22, -0.38]);
    // Verschluss: zur Schulter gezogen, dann schnellt er vor
    else if (kind === 'pull') p([0.02, 0.018, -0.02, 0.002, 0.002, 0.012], [0.08, 0.18]);
    else p([-0.03, -0.014, 0.022, -0.001, -0.003, -0.012], [-0.16, -0.28]);
  }

  step(dt: number, m: Move, t: number, calm: number): Motion {
    const soft = (rate: number) => 1 - Math.exp(-dt * rate);
    this.slowS += (m.side - this.slowS) * soft(9);
    this.slowF += (m.fwd - this.slowF) * soft(9);
    this.slowD += (m.duck - this.slowD) * soft(8);
    // Trägheit: Beim Anlaufen und Stehenbleiben hinkt die Waffe dem Körper nach und schwingt über
    const x = this.x.step(dt, clamp(m.side - this.slowS, -5, 5)),
      z = this.z.step(dt, clamp(m.fwd - this.slowF, -5, 5)),
      duck = this.bow.step(dt, m.duck - this.slowD),
      fly = this.fly.step(dt, m.onGround ? 0 : clamp(m.vy, -7, 7));
    if (m.onGround && !this.ground) {
      const f = clamp(Math.abs(this.fell) / 6, 0.25, 1.6);
      this.push([-0.05 * f, 0, 0.022 * f * (Math.random() < 0.5 ? -1 : 1), 0, -0.02 * f, 0.004 * f], [0, 0.35 * f * (Math.random() < 0.5 ? -1 : 1)]);
    } else if (!m.onGround && this.ground && m.vy > 2) this.push([-0.03, 0, 0.012, 0, -0.012, 0], [0, 0]);
    this.ground = m.onGround;
    if (!m.onGround) this.fell = m.vy;
    for (const s of this.hits) s.step(dt);
    for (const s of this.view) s.step(dt);
    const H = this.hits,
      o = this.out;
    o[0] = H[0].v - 0.0055 * fly - 0.007 * z - 0.05 * duck + calm * 0.0032 * Math.sin(t * 1.4 + 0.6);
    o[1] = H[1].v + 0.009 * x + calm * 0.0028 * Math.sin(t * 0.83);
    o[2] = H[2].v - 0.015 * x + 0.1 * duck + calm * 0.004 * Math.sin(t * 0.71 + 1.3);
    o[3] = H[3].v - 0.0036 * x + calm * 0.0011 * Math.sin(t * 0.83 + 0.4);
    o[4] = H[4].v - 0.0026 * fly - 0.012 * duck + calm * 0.0018 * Math.sin(t * 1.4);
    o[5] = H[5].v + 0.0042 * z;
    this.cam.pitch = this.view[0].v;
    this.cam.roll = this.view[1].v;
    return o;
  }

  clear() {
    for (const s of [...this.hits, ...this.view]) s.v = s.vel = 0;
  }
}
