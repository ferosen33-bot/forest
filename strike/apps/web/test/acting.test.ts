import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BTN, WEAPONS, WEAPON_BY_ID, canReload, reloadSeconds, type WeaponSlot } from '@strike/shared';
import { Heft, LOOKS, lookFrame, lookOf, reloadHits, reloadKeys, tossAt, track, type Move } from '../src/game/render/acting';
import { fpData, reloadPlan } from '../src/game/render/fpanim';
import { judge, loadAll, rig } from './vmRig';

/** Regie der Ich-Ansicht: Gewicht, Handgriffe beim Ansehen, Wurf und Fang */
beforeAll(loadAll);

const all = WEAPONS.filter((w) => w.id !== 'claws');
const still: Move = { side: 0, fwd: 0, vy: 0, onGround: true, duck: 0 };
const DEG = Math.PI / 180;

async function held(id: string, fps = 144) {
  const r = await rig(fps, 0.05), slot = r.give(id);
  r.gun.active = (slot === 3 ? 2 : 3) as WeaponSlot;
  if (slot === 3) r.give('p9');
  r.run(0.3);
  r.press(slot);
  r.run(r.def!.drawTime + 1.2);
  r.out.length = 0;
  return r;
}

describe('Kurven', () => {
  it('gehen durch jede Stütze, ohne Knick und ohne darüber hinauszuschießen', () => {
    const K = [[0, [0]], [0.4, [1]], [1, [1.4]], [1.2, [0.2]], [2, [0]]] as const;
    for (const [t, [v]] of K) expect(track(K, t)[0]).toBeCloseTo(v, 6);
    let last = 0;
    for (let t = 0.002; t < 2; t += 0.002) {
      const v = track(K, t)[0], speed = (v - track(K, t - 0.002)[0]) / 0.002;
      expect(v).toBeGreaterThan(-1e-6);
      expect(v).toBeLessThan(1.4 + 1e-6);
      expect(Math.abs(speed - last), `${t}`).toBeLessThan(0.6);
      last = speed;
    }
  });
});

describe('Nachladen mit Gewicht', () => {
  it('jede Waffe kippt sichtbar, steht am Ende still und die Stöße liegen auf den Handgriffen', () => {
    for (const w of all.filter((x) => canReload(x)))
      for (const empty of [false, true]) {
        const n = w.shells ? w.magSize : 1, len = reloadSeconds(w, empty, n), plan = reloadPlan(w, empty, n), K = reloadKeys(w, plan, len), hits = reloadHits(w, plan);
        for (let i = 1; i < K.length; i++) expect(K[i][0], `${w.id} Stütze ${i}`).toBeGreaterThan(K[i - 1][0]);
        let most = 0;
        for (let t = 0; t < len; t += 0.02) most = Math.max(most, ...track(K, t).slice(0, 3).map(Math.abs));
        expect(most / DEG, w.id).toBeGreaterThan(5);
        expect(most / DEG, w.id).toBeLessThan(25);
        expect(track(K, K.at(-1)![0])).toEqual([0, 0, 0, 0, 0, 0]);
        // jedes Einrasten hat genau einen Stoß zur selben Zeit
        expect(hits.filter((h) => h[1] === 'in').map((h) => h[0])).toEqual([...plan.in, ...(plan.close === undefined ? [] : [plan.close])]);
        expect(hits.every((h) => h[0] > 0 && h[0] < len * 1.1), w.id).toBe(true);
      }
  });
});

describe('Trägheit', () => {
  const swing = (fps: number, f: (t: number) => Partial<Move>, s = 1.5) => {
    const h = new Heft(), out: number[][] = [];
    for (let k = 0; k < s * fps; k++) out.push([...h.step(1 / fps, { ...still, ...f(k / fps) }, 0, 0), h.cam.pitch, h.cam.roll]);
    return out;
  };
  const top = (o: number[][], i: number) => Math.max(...o.map((v) => Math.abs(v[i])));

  it('Anlaufen und Stehenbleiben: die Waffe hinkt nach, schwingt über und kommt zur Ruhe', () => {
    for (const fps of [60, 144, 240]) {
      const o = swing(fps, (t) => ({ side: t < 0.6 ? 5 : 0 }), 2.2), roll = o.map((v) => v[2]);
      expect(Math.min(...roll.slice(0, 0.4 * fps)) / DEG, `${fps}`).toBeLessThan(-1);
      expect(Math.max(...roll.slice(0.6 * fps)) / DEG).toBeGreaterThan(1);
      expect(Math.abs(roll.at(-1)!) / DEG).toBeLessThan(0.05);
    }
  });
  it('gleich stark bei jeder Bildrate', () => {
    const f = (t: number) => ({ side: t < 0.6 ? 5 : 0, fwd: t > 0.3 ? 5 : 0 });
    const a = swing(60, f), b = swing(240, f);
    for (const i of [0, 1, 2, 3, 5]) expect(top(a, i) / top(b, i), `Achse ${i}`).toBeCloseTo(1, 0);
  });
  it('Landen drückt die Waffe nach unten, ein tiefer Fall stärker; die Kamera neigt sich höchstens ein Grad', () => {
    const land = (v: number) => swing(144, (t) => (t < 0.3 ? { onGround: false, vy: -v * (t / 0.3) } : {}));
    const [a, b] = [land(3), land(9)];
    expect(Math.min(...a.slice(44).map((v) => v[4]))).toBeLessThan(-0.003);
    expect(top(b.slice(44), 0)).toBeGreaterThan(top(a.slice(44), 0) * 1.5);
    for (const o of [a, b]) expect(top(o, 7) / DEG).toBeLessThan(1);
    // Landen verstellt das Zielen nicht
    expect(top(b, 6)).toBe(0);
  });
  it('im Stand atmet die Waffe kaum sichtbar', () => {
    const h = new Heft(), y: number[] = [];
    for (let t = 0; t < 12; t += 1 / 60) y.push(h.step(1 / 60, still, t, 1)[4]);
    expect(Math.max(...y) - Math.min(...y)).toBeGreaterThan(0.002);
    expect(Math.max(...y) - Math.min(...y)).toBeLessThan(0.006);
  });
});

describe('Waffe ansehen mit Handgriffen', () => {
  it('jede Schusswaffe prüft Magazin, Trommel oder Verschluss; Bilder bleiben in der Aufnahme', () => {
    for (const w of all) for (let n = 0; n < LOOKS; n++) {
      const d = fpData(w.id)!, L = lookOf(d, w, n);
      expect(L.len, w.id).toBeGreaterThan(2.5);
      expect(L.len, w.id).toBeLessThan(8.5);
      if (!n) expect(L.steps.length + L.toss.length, w.id).toBeGreaterThan(0);
      // jeder Handgriff ist zu hören, solange die Waffe angesehen wird, und nacheinander
      expect(L.sounds.length, w.id).toBeGreaterThan(1);
      for (const [t] of L.sounds) expect(t > 0 && t < L.len, `${w.id} Klang bei ${t}`).toBe(true);
      for (let i = 1; i < L.view.length; i++) expect(L.view[i][0], `${w.id} ${i}`).toBeGreaterThan(L.view[i - 1][0]);
      for (let t = 0; t < L.len; t += 0.01) {
        const f = lookFrame(d, L, t);
        if (!f) continue;
        expect(f.frame, w.id).toBeGreaterThanOrEqual(f.range![0] - 1e-6);
        expect(f.frame, w.id).toBeLessThanOrEqual(f.range![1] + 1e-6);
      }
      // am Ende sind die Hände wieder in Ruhe
      expect(lookFrame(d, L, L.len - 0.01), w.id).toBe(null);
    }
  });

  it('läuft flüssig, bei 60, 144 und 240 Bildern', async () => {
    for (const [fps, n] of [[60, 0], [144, 0], [240, 0], [60, 1], [144, 1]])
      for (const w of all) {
        const r = await held(w.id, fps);
        (r.vm as unknown as { inspectN: number }).inspectN = n + 1;
        r.vm.inspect();
        r.run(lookOf(fpData(w.id), w, n).len + 1);
        const q = judge(r.out);
        expect(q.still, `${w.id} stehende Bilder`).toBeLessThan(0.05);
        expect(q.jerk, `${fps} Hz ${w.id}: ${q.at}`).toBeLessThan(fps < 100 ? 4.4 : 3);
        const a = r.out[0].p, b = r.out.at(-1)!.p;
        for (const k of ['gun', 'R_wrist', 'L_wrist']) expect(a[k].distanceTo(b[k]), `${w.id} ${k} am Ende`).toBeLessThan(0.022); // so weit bewegt sie auch das Atmen in Ruhe
      }
  }, 60000);

  it('die beiden Abläufe wechseln sich ab; wer noch hinsieht, fängt nicht von vorn an', async () => {
    const r = await held('ak');
    r.vm.inspect();
    const first = r.vm.looking!;
    expect(first.len).toBe(lookOf(fpData('ak'), WEAPON_BY_ID.ak, 0).len);
    r.run(1);
    r.vm.inspect();
    expect(r.vm.looking!.serial).toBe(first.serial);
    expect(r.vm.looking!.t).toBeGreaterThan(0.9);
    r.run(first.len);
    expect(r.vm.looking).toBe(null);
    r.vm.inspect();
    expect(r.vm.looking!.len).toBe(lookOf(fpData('ak'), WEAPON_BY_ID.ak, 1).len);
  });

  it('ein Schuss bricht das Ansehen ab, ohne dass etwas springt', async () => {
    for (const id of ['ak', 'vector45', 'awm'])
      for (const at of [0.4, 1.7, 2.6]) {
        const r = await held(id);
        // größter Weg je Bild: Rückstoß (AWM allein 3,7 cm) und Rückweg zur Schulter zusammen
        const kick = id === 'awm' ? 0.09 : 0.075;
        r.vm.inspect();
        r.run(at);
        (r.cmd as { buttons: number }).buttons = BTN.ATTACK;
        r.run(0.05);
        (r.cmd as { buttons: number }).buttons = 0;
        r.run(0.35);
        for (let i = 1; i < r.out.length; i++)
          for (const k of ['gun', 'R_wrist', 'L_wrist']) expect(r.out[i].p[k].distanceTo(r.out[i - 1].p[k]), `${id} ${at} ${k} ${r.out[i].key}`).toBeLessThan(k === 'L_wrist' ? 0.075 : kick);
      }
  });

  it('Wurf und Fang: Das Messer verlässt die Hand, dreht sich einmal und landet wieder genau darin', async () => {
    const T = lookOf(fpData('knife'), WEAPON_BY_ID.knife).toss[0];
    expect(tossAt(T, T.from)!.up).toBe(0);
    expect(tossAt(T, (T.from + T.to) / 2)!.up).toBeCloseTo(T.high, 3);
    expect(tossAt(T, T.to)!.turn).toBeCloseTo(Math.PI * 2 * T.turns, 6);
    const r = await held('knife');
    r.vm.inspect();
    r.run(T.to + 0.4);
    const away = r.out.map((s) => s.p.gun.distanceTo(s.p.R_wrist)), rest = away[0];
    expect(Math.max(...away) - rest).toBeGreaterThan(0.1);
    expect(Math.abs(away.at(-1)! - rest)).toBeLessThan(0.004);
  });
});

describe('Bewegung im Spiel', () => {
  it('Laufen, Stoppen, Springen und Ducken: Waffe bleibt im Bild und nichts springt', async () => {
    for (const id of ['ak', 'p9', 'awm', 'knife']) {
      const r = await held(id), M = r.move, v = { f: 0, s: 0, y: 0, h: 0 };
      M.bob = true;
      const plan: [number, number, number, boolean, number][] = [[0.5, 5, 0, false, 0], [0.4, 0, 0, false, 0], [0.4, 0, 5, false, 0], [0.4, 0, -5, false, 0], [0.9, 5, 0, true, 0], [0.5, 0, 0, false, 1], [0.6, 0, 0, false, 0]];
      for (const [s, f, side, hop, duck] of plan) {
        if (hop) v.y = 7.6;
        for (let t = 0; t < s; t += 1 / 144) {
          const to = (a: number, b: number) => a + Math.max(-0.3, Math.min(0.3, b - a));
          v.f = to(v.f, f);
          v.s = to(v.s, side);
          if (v.y || v.h) {
            v.h += v.y / 144;
            v.y -= 20 / 144;
            if (v.h <= 0) v.h = v.y = 0;
          }
          Object.assign(M, { fwd: v.f, side: v.s, speed: Math.hypot(v.f, v.s), vy: v.y, onGround: !v.h, duck: M.duck + (duck - M.duck) * 0.09 });
          r.run(1 / 200);
        }
      }
      const q = judge(r.out), box = new THREE.Box3();
      expect(q.jerk, `${id}: ${q.at}`).toBeLessThan(2.4);
      for (const s of r.out) box.expandByPoint(s.p.R_wrist);
      const size = box.getSize(new THREE.Vector3());
      expect(Math.max(size.x, size.y), id).toBeGreaterThan(0.012);
      expect(Math.max(size.x, size.y), id).toBeLessThan(0.12);
    }
  });
});
