import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import * as THREE from 'three';
import { figure, loadFigures, type TestKind } from './figure';

beforeAll(loadFigures, 30000);

type Leg = { t: number; v: [number, number]; yaw?: number; jump?: number; duck?: number };
const HZ = 120;

/** Zufall mit festem Start: Die Prüfung liefert jedes Mal dasselbe */
function dice<T>(seed: number, run: () => T): T {
  const real = Math.random;
  let s = seed;
  Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  try {
    return run();
  } finally {
    Math.random = real;
  }
}

/** Figur wirklich durch die Welt bewegen (mit Anlaufen, Bremsen, Sprung) und jedes Bild vermessen */
function play(legs: Leg[], kind: TestKind = 'aegis', weapon = 'ak', style?: object) {
  const f = figure(weapon, {}, kind);
  if (style) Object.assign((f.rig as unknown as { style: object }).style, style);
  const { s, c } = f,
    dt = 1 / HZ;
  const J = ['foot_l', 'foot_r', 'ball_l', 'ball_r', 'calf_l', 'calf_r', 'pelvis', 'Head', 'hand_l', 'hand_r'];
  const prev = new Map<string, THREE.Vector3>(),
    speed = new Map<string, number>();
  const out = { slide: 0, slideN: 0, worst: 0, low: 0, jerk: {} as Record<string, number>, jerkAt: {} as Record<string, string>, head: 0, headAt: '', sink: 0, log: '' };
  let vy = 0,
    t0 = 0,
    y0 = 0;
  const stood = [0, 0];
  for (const [i, L] of legs.entries()) {
    if (L.jump) {
      vy = L.jump;
      s.onGround = false;
    }
    for (let k = 0; k < L.t * HZ; k++) {
      // Tempo wie im Spiel: in rund 0,15 s auf Wunschtempo
      const a = 1 - Math.exp(-dt / 0.06);
      s.vx += (L.v[0] - s.vx) * a;
      s.vz += (L.v[1] - s.vz) * a;
      if (Math.hypot(s.vx, s.vz) < 0.05) s.vx = s.vz = 0;
      s.yaw += (L.yaw ?? 0) * dt;
      s.duck += Math.max(-dt / 0.12, Math.min(dt / 0.12, (L.duck ?? 0) - s.duck));
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      if (!s.onGround) {
        vy -= 20 * dt;
        s.y += vy * dt;
        if (s.y <= 0) ((s.y = 0), (s.onGround = true));
      }
      c.update(s, dt, 0);
      c.root.updateMatrixWorld(true);
      const base = new THREE.Vector3(s.x, s.y, s.z);
      const g = f.rig.gait;
      out.sink = Math.max(out.sink, (f.rig as unknown as { sink: number }).sink);
      for (const n of J) {
        const p = f.at(n),
          q = prev.get(n);
        if (q) {
          const v = p.clone().sub(q).multiplyScalar(HZ);
          const [m, side] = n.split('_');
          const foot = side === 'l' ? 0 : 1;
          if (m === 'ball') stood[foot] = s.onGround && g.feet[foot].down ? stood[foot] + 1 : 0;
          // ab dem zweiten Bild: im ersten kommt der Fuß noch an
          if (m === 'ball' && stood[foot] > 1 && t0 > 0.05) {
            const sl = Math.hypot(v.x, v.z);
            out.slide += sl;
            out.slideN++;
            out.worst = Math.max(out.worst, sl);
          }
          const rel = Math.hypot(v.x - s.vx, v.y - (s.y - y0) * HZ, v.z - s.vz);
          const was = speed.get(n);
          if (was !== undefined && t0 > 0.05) {
            const j = Math.abs(rel - was) * HZ;
            if (j > (out.jerk[n] ?? 0)) ((out.jerk[n] = j), (out.jerkAt[n] = `${i}@${(k / HZ).toFixed(2)}`));
          }
          speed.set(n, rel);
        }
        prev.set(n, p);
      }
      const h = f.bone('Head').localToWorld(new THREE.Vector3(0, 0.1, 0)).sub(base);
      const want = 1.66 * ((1.8 - 0.5 * s.duck) / 1.8);
      const hd = Math.hypot(h.x, h.y - want, h.z);
      if (t0 > 0.3 && hd > out.head) ((out.head = hd), (out.headAt = `${i}@${(k / HZ).toFixed(2)} ${[h.x, h.y - want, h.z].map((v) => (v * 100).toFixed(0)).join('/')}`));
      if (s.onGround) out.low = Math.max(out.low, Math.min(f.at('ball_l').y, f.at('ball_r').y, f.at('foot_l').y - 0.07, f.at('foot_r').y - 0.07) - s.y);
      y0 = s.y;
      t0 += dt;
    }
  }
  return out;
}

type Run = ReturnType<typeof play>;
const text = (n: string, o: Run) =>
  `${n}: Rutschen ${(o.slide / Math.max(1, o.slideN)).toFixed(3)} (höchstens ${o.worst.toFixed(2)}) m/s, tieferer Fuß ${(o.low * 100).toFixed(1)} cm, Kopf ${(o.head * 100).toFixed(1)} cm (${o.headAt}), Senken ${(o.sink * 100).toFixed(1)} cm | ` +
  Object.entries(o.jerk).map(([k, v]) => `${k} ${v.toFixed(0)} (${o.jerkAt[k]})`).join(' ');

const SEEDS = [7919, 63352, 182142, 205899];
const CASES: [string, Leg[]][] = [
  ['vorwärts', [{ t: 3, v: [0, -5.4] }]],
  ['gehen', [{ t: 3, v: [0, -2.8] }]],
  ['seitwärts hin und her', [{ t: 1.5, v: [5, 0] }, { t: 1.5, v: [-5, 0] }]],
  ['rückwärts', [{ t: 2, v: [0, 5] }]],
  ['schräg im Zickzack', [{ t: 1, v: [3.8, -3.8] }, { t: 1, v: [-3.8, -3.8] }, { t: 1, v: [-3.8, 3.8] }]],
  ['Stopp und wieder los', [{ t: 1, v: [0, -5.4] }, { t: 1, v: [0, 0] }, { t: 1, v: [0, -5.4] }, { t: 1, v: [0, 0] }]],
  ['im Stand drehen', [{ t: 1, v: [0, 0], yaw: 3 }, { t: 1, v: [0, 0] }, { t: 1, v: [0, 0], yaw: -5 }]],
  ['springen', [{ t: 0.6, v: [0, -5.4] }, { t: 1.5, v: [0, -5.4], jump: 6.35 }, { t: 1, v: [0, 0] }, { t: 1, v: [0, 0], jump: 6.35 }]],
  ['hocken', [{ t: 0.5, v: [0, 0] }, { t: 1, v: [0, 0], duck: 1 }, { t: 2, v: [0, -1.8], duck: 1 }, { t: 1, v: [0, 0] }]],
];

describe('Bewegungen ohne Sprünge im Bild', () => {
  const check = (name: string, o: Run) => {
    const m = text(name, o);
    if (process.env.MESSEN) fs.appendFileSync(process.env.MESSEN, m + '\n');
    // Ändert sich das Tempo eines Gelenks von einem Bild (1/120 s) zum nächsten um mehr als 10 m/s, springt es sichtbar.
    // Ein schwingender Fuß ist bis 14 m/s schnell und setzt in wenigen Bildern auf; vor der Umstellung sprangen Füße mit bis zu 30 und Knie mit bis zu 56 m/s
    for (const [n, v] of Object.entries(o.jerk)) expect(v, `${n} | ${m}`).toBeLessThan(/foot|ball|calf/.test(n) ? 1150 : 900);
    // Stehende Füße bleiben, wo sie sind
    expect(o.slide / Math.max(1, o.slideN), m).toBeLessThan(0.4);
    // Der Kopf bleibt dort, wo ihn der Server trifft
    expect(o.head, m).toBeLessThan(0.1);
    expect(o.sink, m).toBeLessThan(0.06);
    expect(o.low, m).toBeLessThan(0.2);
  };
  it.each(CASES)('%s', (name, legs) => {
    for (const s of SEEDS) check(name, dice(s, () => play(legs)));
  });
  it.each([1, 2, 3, 4, 5])('Zombie, Gangart %s', (n) => {
    const style = { run: `zRun${n}`, walk: `zWalk${1 + (n % 4)}`, idle: `zIdle${1 + (n % 2)}`, beat: 1 };
    for (const s of SEEDS) check(`Zombie ${n}`, dice(s, () => play([{ t: 1.4 + (s % 7) * 0.09, v: [0, -5] }, { t: 1, v: [0, 0] }, { t: 1, v: [0, -1.2] }, { t: 0.6, v: [0, -5] }], 'zombie', 'claws', style)));
  });
});
