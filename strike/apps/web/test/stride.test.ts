import { describe, expect, it } from 'vitest';
import { WEAPON_BY_ID } from '@strike/shared';
import { carryOf } from '../src/game/render/acting';
import { STRIDE, Stride, paceOf } from '../src/game/render/stride';

const base = { speed: 6.2, onGround: true, ready: false, bob: true, light: false, carry: carryOf(WEAPON_BY_ID.ak) };
/** Läuft `t` Sekunden; `step` wie im Spiel: Weg seit dem letzten Schrittgeräusch, nur je Tick neu */
function run(t: number, o: Partial<typeof base> = {}, sync = false, fps = 144) {
  const s = new Stride(), opt = { ...base, ...o }, out: { t: number; m: number[]; sound: boolean }[] = [];
  let acc = 0, way = 0.7, sound = false;
  for (let k = 0; k < t * fps; k++) {
    acc += 1 / fps;
    sound = false;
    while (acc >= 1 / 64) {
      acc -= 1 / 64;
      way += opt.speed / 64;
      if (way > STRIDE) (way = 0), (sound = true);
    }
    out.push({ t: k / fps, m: [...s.update(1 / fps, { ...opt, step: sync ? way / STRIDE : undefined })], sound });
  }
  return { s, out };
}

describe('Laufen in der Ich-Ansicht', () => {
  it('die Waffe sackt kurz nach jedem hörbaren Schritt durch', () => {
    const { out } = run(6, {}, true);
    const late = out.filter((x) => x.t > 2), y = late.map((x) => x.m[4]);
    const steps = late.flatMap((x, i) => (x.sound ? [i] : []));
    expect(steps.length).toBeGreaterThan(10);
    for (const [i, j] of steps.slice(1).map((j, n) => [steps[n], j])) {
      const part = y.slice(i, j), at = part.indexOf(Math.min(...part)) / part.length;
      expect(at).toBeGreaterThan(0.05);
      expect(at).toBeLessThan(0.35);
    }
  });

  it('kein Sprung zwischen zwei Bildern, auch beim Losrennen und mit Schrittabgleich', () => {
    for (const fps of [60, 144, 240]) {
      const { out } = run(4, {}, true, fps);
      for (let i = 1; i < out.length; i++)
        for (let k = 0; k < 6; k++) expect(Math.abs(out[i].m[k] - out[i - 1].m[k]) * fps, `${fps} FPS, Bild ${i}, Achse ${k}`).toBeLessThan(k < 3 ? 0.6 : 0.3);
    }
  });

  it('im Stand und mit abgeschaltetem Wippen ruhig', () => {
    expect(run(2, { speed: 0 }).s.out.every((x) => Math.abs(x) < 1e-9)).toBe(true);
    const y = run(4, { bob: false }).out.filter((x) => x.t > 2).map((x) => x.m[4]);
    expect(Math.max(...y) - Math.min(...y)).toBeLessThan(1e-4);
  });

  it('beim Schießen kommt die gesenkte Waffe in unter 0,15 s hoch', () => {
    const s = new Stride(), low = () => (s as unknown as { low: number }).low;
    for (let k = 0; k < 288; k++) s.update(1 / 144, base);
    expect(low()).toBeGreaterThan(0.95);
    for (let k = 0; k < 21; k++) s.update(1 / 144, { ...base, ready: true });
    expect(low()).toBeLessThan(0.05);
    // nach einem Schuss in unter 0,07 s
    for (let k = 0; k < 288; k++) s.update(1 / 144, base);
    expect(low()).toBeGreaterThan(0.95);
    for (let k = 0; k < 10; k++) s.update(1 / 144, { ...base, ready: true, now: true });
    expect(low()).toBeLessThan(0.05);
  });

  it('gesenkt wird die Waffe nur beim Rennen geradeaus und nur mit eingeschalteter Einstellung', () => {
    const end = (o: object) => {
      const s = new Stride();
      for (let k = 0; k < 288; k++) s.update(1 / 144, { ...base, ...o });
      return Math.max(...s.pose.map(Math.abs));
    };
    expect(end({ fwd: 6.2 })).toBeGreaterThan(0.3);
    for (const o of [{ fwd: 0, side: 6.2 }, { fwd: -6.2 }, { speed: 2.5, fwd: 2.5 }, { onGround: false }, { carry: null }]) expect(end(o), JSON.stringify(o)).toBeLessThan(1e-6);
  });

  it('freie linke Hand schwingt gegen die rechte', () => {
    const s = new Stride();
    let sum = 0;
    for (let k = 0; k < 600; k++) {
      const carry = carryOf(WEAPON_BY_ID.knife);
      s.update(1 / 144, { ...base, light: true, carry });
      if (k > 200) sum += (s.pose[5] - carry.pose[5]) * s.left[5];
    }
    expect(sum).toBeLessThan(0);
  });

  it('Schrittfolge wird mit dem Tempo schneller', () => {
    expect(paceOf(6.2)).toBeCloseTo(6.2 / STRIDE);
    expect(paceOf(2)).toBeGreaterThan(1.3);
    expect(paceOf(2)).toBeLessThan(paceOf(4));
  });
});
