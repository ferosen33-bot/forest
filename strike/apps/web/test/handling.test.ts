import { describe, expect, it } from 'vitest';
import { VIEW_RECOIL, WEAPONS, WEAPON_BY_ID, type WeaponDef } from '@strike/shared';
import { Hold, handlingOf, kickSide, type HoldInput } from '../src/game/render/handling';
import { MuzzleSmoke } from '../src/game/render/muzzleSmoke';
import { SprayBook, enough, heldOf } from '../src/game/spray';
import * as THREE from 'three';

const calm: HoldInput = { yaw: 0, pitch: 0, hiddenYaw: 0, hiddenPitch: 0, wall: 9, busy: false };
const guns = WEAPONS.filter((w) => w.category !== 'knife' && w.category !== 'grenade');
const W = (id: string) => WEAPON_BY_ID[id];

describe('Waffe in der Hand beim Umsehen', () => {
  /** 0,4 s mit 3 rad/s drehen, dann anhalten; Gier der Waffe je 1/48 s */
  const turn = (def: WeaponDef, fps: number) => {
    const h = new Hold(),
      out: number[] = [];
    for (let k = 1; k <= fps * 1.5; k++) {
      const o = h.step(1 / fps, def, { ...calm, yaw: k / fps <= 0.4 ? 3 : 0 });
      if (k % (fps / 48) === 0) out.push(o[1]);
    }
    return out;
  };

  it('sieht bei 48, 144 und 240 Bildern je Sekunde gleich aus', () => {
    const a = turn(W('ak'), 48),
      b = turn(W('ak'), 144),
      c = turn(W('ak'), 240);
    const amp = Math.max(...b.map(Math.abs));
    expect(amp).toBeGreaterThan(0.03);
    a.forEach((v, i) => expect(Math.abs(v - b[i]) / amp).toBeLessThan(0.12));
    c.forEach((v, i) => expect(Math.abs(v - b[i]) / amp).toBeLessThan(0.06));
  });

  it('schwere Waffen hinken länger nach und schwingen beim Anhalten weiter über', () => {
    const over = (id: string) => {
      const t = turn(W(id), 144);
      return Math.max(...t.slice(20)) / Math.max(...t.map((v) => -v));
    };
    const settle = (id: string) => {
      const t = turn(W(id), 144);
      return t.length - [...t].reverse().findIndex((v) => Math.abs(v) > 0.002);
    };
    expect(over('bastion')).toBeGreaterThan(over('ak'));
    expect(over('ak')).toBeGreaterThan(over('p9'));
    expect(settle('bastion')).toBeGreaterThan(settle('p9'));
    // kein Wackelpudding: nach dem Anhalten höchstens ein Drittel zurück
    for (const w of guns) expect(over(w.id), w.id).toBeLessThan(0.34);
  });
});

describe('Rückstoß an der Waffe ablesen', () => {
  it('der Lauf steigt mit dem verdeckten Teil des Rückstoßes, aber begrenzt', () => {
    for (const w of guns) {
      const h = new Hold();
      let o = h.out;
      for (let k = 0; k < 144; k++) o = h.step(1 / 144, w, { ...calm, hiddenPitch: 6, hiddenYaw: 2 });
      expect(o[0], w.id).toBeGreaterThan(0.02);
      expect(o[0], w.id).toBeLessThan(0.056);
      // nach rechts abweichende Kugeln: Mündung nach rechts (negative Drehung)
      expect(o[1], w.id).toBeLessThan(-0.005);
    }
  });

  it('der Ruck geht überwiegend dorthin, wohin das Muster wandert', () => {
    const ak = W('ak');
    let same = 0,
      n = 0;
    ak.pattern.forEach(([x], i) => {
      if (Math.abs(x) < 0.25) return;
      for (let k = 0; k < 20; k++) {
        n++;
        if (Math.sign(kickSide(ak, i, (k + 0.5) / 20)) === -Math.sign(x)) same++;
      }
    });
    expect(n).toBeGreaterThan(100);
    expect(same / n).toBeGreaterThan(0.8);
  });

  it('Dauerfeuer drückt in die Schulter und kommt danach ein Stück über die Ruhelage', () => {
    const def = W('ak'),
      h = new Hold(),
      z: number[] = [];
    let next = 0;
    for (let k = 0; k < 288; k++) {
      const t = k / 144;
      if (t < 1 && t >= next) {
        h.shot(def);
        next += def.fireInterval;
      }
      z.push(h.step(1 / 144, def, calm)[5]);
    }
    expect(Math.max(...z)).toBeGreaterThan(handlingOf(def).push * 0.9);
    expect(Math.min(...z.slice(144))).toBeLessThan(-0.0005);
    expect(Math.abs(z.at(-1)!)).toBeLessThan(0.001);
  });
});

describe('Wand vor der Waffe', () => {
  it('zieht die Waffe heran, im freien Feld nicht, und beim Schießen kaum', () => {
    const at = (wall: number, busy: boolean) => {
      const h = new Hold();
      let o = h.out;
      for (let k = 0; k < 144; k++) o = h.step(1 / 144, W('m4'), { ...calm, wall, busy });
      return [...o];
    };
    expect(at(3, false)[5]).toBe(0);
    expect(at(0.45, false)[5]).toBeGreaterThan(0.04);
    expect(at(0.45, false)[0]).toBeGreaterThan(0.1);
    expect(at(0.45, true)[5]).toBeLessThan(0.02);
  });
});

describe('Rauch aus dem Lauf', () => {
  it('kommt erst nach langen Salven, beginnt nach dem letzten Schuss und verschwindet wieder', () => {
    const run = (shots: number) => {
      const s = new MuzzleSmoke(new THREE.Group()),
        at = new THREE.Vector3(0.1, -0.1, -0.7);
      for (let k = 0; k < shots; k++) {
        s.shot(handlingOf(W('ak')).smoke);
        for (let f = 0; f < 14; f++) s.step(1 / 144, at, 1, 0, 0);
      }
      const during = s.active;
      let most = 0;
      for (let f = 0; f < 144 * 5; f++) {
        s.step(1 / 144, at, 1, 0, 0);
        most = Math.max(most, s.active);
      }
      return [during, most, s.active];
    };
    expect(run(3)).toEqual([0, 0, 0]);
    const [during, most, end] = run(12);
    expect(during).toBeLessThanOrEqual(1);
    expect(most).toBeGreaterThan(3);
    expect(end).toBe(0);
  });
});

describe('Sprühmuster', () => {
  it('jede automatische Waffe hat ihr eigenes', () => {
    const path = (w: WeaponDef) => {
      let x = 0,
        y = 0;
      return w.pattern.slice(0, 24).map(([a, b]) => [(x += a), (y += b)]);
    };
    const auto = guns.filter((w) => w.auto && w.pattern.length >= 24);
    expect(auto.length).toBeGreaterThanOrEqual(7);
    for (const a of auto)
      for (const b of auto) {
        if (a.id >= b.id) continue;
        const p = path(a),
          q = path(b),
          d = p.reduce((s, v, i) => s + Math.hypot(v[0] - q[i][0], v[1] - q[i][1]), 0) / p.length;
        expect(d, `${a.id} und ${b.id}`).toBeGreaterThan(0.6);
      }
  });

  it('die ersten Schüsse gehen fast gerade hoch, erst später zur Seite', () => {
    for (const w of guns.filter((g) => g.auto)) {
      const x = w.pattern.slice(0, 3).reduce((s, p) => s + p[0], 0),
        y = w.pattern.slice(0, 3).reduce((s, p) => s + p[1], 0);
      expect(Math.abs(x), w.id).toBeLessThan(y * 0.3);
    }
  });
});

describe('Trefferbild auf dem Übungsplatz', () => {
  const DEG = Math.PI / 180;
  const burst = (book: SprayBook, def: WeaponDef, hold: number, from = 0, n = 12) => {
    let x = 0,
      y = 0;
    for (let i = 0; i < n; i++) {
      // `hold` = Anteil, den die Maus ausgleicht
      book.shot(def, 3.1 - x * (1 - hold) * DEG, 0.1 + y * (1 - hold) * DEG, from + i * def.fireInterval);
      x += def.pattern[i][0];
      y += def.pattern[i][1];
    }
    return book.state!;
  };

  it('rechnet aus, wie viel man ausgeglichen hat', () => {
    expect(burst(new SprayBook(), W('ak'), 0).held).toBe(0);
    expect(burst(new SprayBook(), W('ak'), 0.7).held).toBe(70);
    expect(burst(new SprayBook(), W('ak'), 1).held).toBe(100);
    expect(heldOf([[0, 0]], [[0, 0]])).toBe(0);
  });

  it('wertet erst ab genug Schüssen, merkt sich den Bestwert und verträgt kaputte Speicherdaten', () => {
    const mem: Record<string, string> = { 'strike.muster.v1': '{kaputt' };
    const store = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => void (mem[k] = v) };
    const b = new SprayBook(store);
    expect(burst(b, W('ak'), 1, 0, 4).rated).toBe(false);
    expect(b.state!.best).toBe(0);
    burst(b, W('ak'), 0.6, 10);
    expect(burst(b, W('ak'), 0.4, 20).best).toBe(60);
    expect(new SprayBook(store).shot(W('ak'), 0, 0, 0)!.best).toBe(60);
    expect(enough(W('harrier'))).toBeGreaterThanOrEqual(3);
  });

  it('beginnt nach einer Pause und bei anderer Waffe neu; Richtungen über 180 Grad hinweg stimmen', () => {
    const b = new SprayBook(),
      ak = W('ak');
    b.shot(ak, Math.PI - 0.001, 0, 0);
    b.shot(ak, -Math.PI + 0.001, 0, 0.1);
    expect(b.state!.pts[1][0]).toBeCloseTo(-0.002 / DEG, 3);
    b.shot(ak, 0, 0, 2);
    expect(b.state!.pts.length).toBe(1);
    b.shot(W('m4'), 0, 0, 2.05);
    expect(b.state!.id).toBe('m4');
  });
});

it('der sichtbare Teil des Rückstoßes bleibt unter dem ganzen', () => expect(VIEW_RECOIL).toBeLessThan(1));
