import { describe, expect, it } from 'vitest';
import { LFE, bearing, channelsOf, falloff, outputMode, speakerGains, speakersOf } from '../src/game/audio/spatial';

const V = (x: number, y: number, z: number) => ({ x, y, z });
const deg = (d: number) => (d * Math.PI) / 180;
const power = (g: number[]) => g.reduce((s, v) => s + v * v, 0);

describe('Ausgabeart', () => {
  it('Automatisch: Surround nur, wenn das Gerät genug Kanäle hat', () => {
    expect(outputMode('auto', 2)).toBe('headphones');
    expect(outputMode('auto', 6)).toBe('5.1');
    expect(outputMode('auto', 8)).toBe('7.1');
    expect(outputMode('headphones', 8)).toBe('headphones');
    expect(outputMode('stereo', 8)).toBe('stereo');
  });
  it('Surround gewählt, Gerät kann nur Stereo: zwei Boxen statt Stille', () => {
    expect(outputMode('surround', 2)).toBe('stereo');
    expect(channelsOf('stereo')).toBe(2);
  });
});

describe('Lautsprecher', () => {
  for (const mode of ['5.1', '7.1'] as const) {
    const sp = speakersOf(mode);
    const at = (az: number, el = 0, spread = 0) => speakerGains(deg(az), deg(el), sp, [], spread);
    it(`${mode}: aus jeder Richtung gleich laut, höchstens zwei Lautsprecher`, () => {
      for (let a = -360; a <= 360; a += 7) {
        const g = at(a);
        expect(power(g)).toBeCloseTo(1, 6);
        expect(g.filter((v) => v > 1e-6).length).toBeLessThanOrEqual(2);
        for (const v of g) expect(v).toBeGreaterThanOrEqual(0);
      }
    });
    it(`${mode}: genau auf einem Lautsprecher spielt nur dieser`, () => {
      sp.forEach((s, i) => expect(at(s.az)[i]).toBeCloseTo(1, 6));
    });
    it(`${mode}: über dem Kopf und breite Quellen verteilen sich auf alle`, () => {
      for (const g of [at(20, 90), at(20, 0, 1)]) {
        expect(power(g)).toBeCloseTo(1, 6);
        for (const v of g) expect(v).toBeCloseTo(1 / Math.sqrt(sp.length), 3);
      }
    });
    it(`${mode}: jeder Kanal genau einmal, der Bass bekommt keine Richtung`, () => {
      const ch = sp.map((s) => s.ch);
      expect(new Set(ch).size).toBe(ch.length);
      expect(ch).not.toContain(LFE);
      expect(Math.max(...ch)).toBeLessThan(channelsOf(mode));
    });
  }
  it('7.1: Seite und hinten lassen sich tauschen', () => {
    const name = (swap: boolean, ch: number) => speakersOf('7.1', swap).find((s) => s.ch === ch)!.name;
    expect(name(false, 4)).toBe('Hinten links');
    expect(name(true, 4)).toBe('Seite links');
    expect(name(true, 7)).toBe('Hinten rechts');
  });
});

describe('Richtung aus Sicht des Hörers', () => {
  const ear = V(10, 2, 10);
  it('rechts ist rechts, auch nach einer Drehung', () => {
    const north = V(0, 0, -1),
      east = V(1, 0, 0);
    expect(bearing(ear, north, V(15, 2, 10)).az).toBeCloseTo(deg(90), 6);
    expect(bearing(ear, north, V(5, 2, 10)).az).toBeCloseTo(deg(-90), 6);
    expect(Math.abs(bearing(ear, north, V(10, 2, 15)).az)).toBeCloseTo(deg(180), 6);
    expect(bearing(ear, east, V(15, 2, 10)).az).toBeCloseTo(0, 6);
    expect(bearing(ear, east, V(10, 2, 15)).az).toBeCloseTo(deg(90), 6);
  });
  it('nach unten schauen ändert die Seite nicht; Höhe zählt extra', () => {
    const down = V(0, -0.8, -0.6);
    expect(bearing(ear, down, V(15, 2, 10)).az).toBeCloseTo(deg(90), 6);
    expect(bearing(ear, down, V(10, 7, 10)).el).toBeCloseTo(deg(90), 6);
  });
  it('Abfall mit der Entfernung', () => {
    expect(falloff(1, 2, 1.1)).toBe(1);
    expect(falloff(4, 2, 1)).toBeCloseTo(0.5, 6);
  });
});
