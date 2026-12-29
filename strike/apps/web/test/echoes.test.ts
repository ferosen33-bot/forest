import { describe, expect, it } from 'vitest';
import { CollisionWorld, getMap, type Brush, type MaterialId } from '@strike/shared';
import { ECHOES, findEchoes } from '../src/game/audio/echoes';
import { impulseResponse } from '../src/game/audio/reverb';

const V = (x: number, y: number, z: number) => ({ x, y, z });
const wall = (x0: number, z0: number, x1: number, z1: number, mat: MaterialId = 'concrete'): Brush => ({ min: V(x0, 0, z0), max: V(x1, 12, z1), mat });
const world = (brushes: Brush[]) => new CollisionWorld({ bounds: { min: V(-90, -2, -90), max: V(90, 40, 90) }, brushes, ramps: [], dynamics: [] });

describe('Echos von den Wänden', () => {
  it('in der Ebene gibt es keines', () => expect(findEchoes(world([]), V(0, 1.7, 0))).toEqual([]));

  it('Gasse: eines von links, eines von rechts, Laufzeit hin und zurück', () => {
    const e = findEchoes(world([wall(-21, -60, -20, 60), wall(30, -60, 31, 60)]), V(0, 1.7, 0));
    const l = e.find((q) => q.at.x < 0)!,
      r = e.find((q) => q.at.x > 0)!;
    expect(l.delay).toBeCloseTo(40 / 343, 2);
    expect(r.delay).toBeCloseTo(60 / 343, 2);
    // die fernere Wand klingt leiser und dumpfer
    expect(r.gain).toBeLessThan(l.gain);
    expect(r.lp).toBeLessThan(l.lp);
  });

  it('direkt an der Wand kein Echo, Schnee schluckt es fast', () => {
    expect(findEchoes(world([wall(3, -60, 4, 60)]), V(0, 1.7, 0))).toEqual([]);
    const stone = findEchoes(world([wall(20, -60, 21, 60)]), V(0, 1.7, 0))[0],
      snow = findEchoes(world([wall(20, -60, 21, 60, 'snow')]), V(0, 1.7, 0))[0];
    expect(snow.gain).toBeLessThan(stone.gain * 0.3);
  });

  it('auf jeder echten Karte: höchstens vier, alle Werte im erlaubten Bereich', () => {
    for (const id of ['dustfront', 'neon', 'ironworks', 'frostline', 'terrarium'] as const) {
      const map = getMap(id),
        w = new CollisionWorld(map);
      let some = 0;
      for (const s of [...map.spawns[1], ...map.spawns[2]]) {
        const e = findEchoes(w, V(s.pos.x, s.pos.y + 1.7, s.pos.z));
        expect(e.length).toBeLessThanOrEqual(ECHOES);
        some += e.length;
        for (const q of e) {
          expect(q.delay).toBeGreaterThan(0.02);
          expect(q.delay).toBeLessThan(0.6); // so lang ist die Verzögerungsleitung
          expect(q.gain).toBeGreaterThan(0);
          expect(q.gain).toBeLessThan(1);
        }
      }
      expect(some, id).toBeGreaterThan(0);
    }
  });
});

describe('Raumantwort', () => {
  const sr = 48000;
  const early = [[8, 0.5], [16, 0.4]] as const;
  const rms = (d: Float32Array, a: number, b: number) => {
    let s = 0;
    for (let i = Math.floor(a * sr); i < Math.floor(b * sr); i++) s += d[i] * d[i];
    return Math.sqrt(s / ((b - a) * sr));
  };
  /** Anteil schneller Schwankungen: hell = groß */
  const bright = (d: Float32Array, a: number, b: number) => {
    let s = 0;
    for (let i = Math.floor(a * sr); i < Math.floor(b * sr); i++) s += (d[i] - d[i - 1]) ** 2;
    return Math.sqrt(s / ((b - a) * sr)) / rms(d, a, b);
  };
  it('klingt in der verlangten Zeit um 60 dB ab', () => {
    const [d] = impulseResponse(sr, { t60: 1, bright: 0.6, early: [] });
    const drop = 20 * Math.log10(rms(d, 0.1, 0.2) / rms(d, 0.6, 0.7));
    expect(drop).toBeGreaterThan(24);
    expect(drop).toBeLessThan(36);
  });
  it('Höhen verschwinden zuerst, in dumpfen Räumen schneller', () => {
    const [hall] = impulseResponse(sr, { t60: 1.4, bright: 0.8, early: [] }),
      [snow] = impulseResponse(sr, { t60: 1.4, bright: 0.15, early: [] });
    expect(bright(hall, 0.05, 0.15)).toBeGreaterThan(bright(hall, 0.8, 1) * 1.3);
    expect(bright(hall, 0.05, 0.15)).toBeGreaterThan(bright(snow, 0.05, 0.15) * 1.3);
  });
  it('links und rechts sind unabhängig, nichts knackt am Anfang, alles endlich', () => {
    const [l, r] = impulseResponse(sr, { t60: 1.8, bright: 0.5, early }, 5);
    let lr = 0,
      ll = 0,
      rr = 0;
    for (let i = 0; i < l.length; i++) {
      lr += l[i] * r[i];
      ll += l[i] * l[i];
      rr += r[i] * r[i];
    }
    expect(Math.abs(lr) / Math.sqrt(ll * rr)).toBeLessThan(0.1);
    expect(Math.abs(l[0])).toBe(0);
    expect([...l].every(Number.isFinite)).toBe(true);
  });
});
