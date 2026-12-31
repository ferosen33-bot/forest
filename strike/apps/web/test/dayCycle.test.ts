import { describe, expect, it } from 'vitest';
import { skyTable, SUN_ELS, sunLayer, sunThroughAir } from '../src/game/render/island/atmosphere';
import { dayState, elevation, moonAt, skyLight, starMatrix, sunAt, sunColor } from '../src/game/render/island/dayCycle';

const hours = Array.from({ length: 24 * 60 }, (_, i) => i / 60);

describe('Tageslauf der Insel', () => {
  it('Sonne: Aufgang gegen sechs im Osten, mittags im Süden am höchsten, Untergang gegen acht im Westen', () => {
    const up = hours.filter((h) => elevation(sunAt(h)) > 0);
    expect(up[0]).toBeGreaterThan(5.7);
    expect(up[0]).toBeLessThan(6.3);
    expect(up.at(-1)).toBeGreaterThan(19.8);
    expect(up.at(-1)).toBeLessThan(20.5);
    expect(sunAt(up[0])[0]).toBeGreaterThan(0.8);
    expect(sunAt(up.at(-1)!)[0]).toBeLessThan(-0.8);
    const top = hours.reduce((a, h) => (elevation(sunAt(h)) > elevation(sunAt(a)) ? h : a));
    expect(top).toBeCloseTo(13.1, 1);
    expect(sunAt(top)[2]).toBeGreaterThan(0.2);
    expect(elevation(sunAt(top))).toBeCloseTo(72, 0);
  });
  it('der Mond steht die ganze Nacht am Himmel und scheint nur dann', () => {
    for (const h of [21.8, 23, 0, 2, 4]) expect(elevation(moonAt(h))).toBeGreaterThan(20);
    for (const h of hours) {
      const s = dayState(h, 0);
      if (s.light.moon) expect(s.sunEl).toBeLessThan(-2);
      if (s.sunEl > 0) expect(s.light.moon).toBe(false);
    }
  });
  it('kein Sprung: Helligkeit, Farbe und Himmel ändern sich von Minute zu Minute nur wenig, auch um Mitternacht', () => {
    for (let i = 0; i < hours.length; i++) {
      const a = dayState(hours[i], i ? 3 : 4),
        b = dayState(hours[(i + 1439) % 1440], 3);
      expect(Math.abs(a.light.power - b.light.power)).toBeLessThan(0.2);
      expect(Math.abs(Math.log((a.sky.sun + a.sky.moon) / (b.sky.sun + b.sky.moon)))).toBeLessThan(0.08);
      expect(Math.abs(a.lamps - b.lamps)).toBeLessThan(0.05);
      expect(Math.abs(a.clouds.low - b.clouds.low)).toBeLessThan(0.02);
      expect(Math.abs(a.clouds.high - b.clouds.high)).toBeLessThan(0.02);
      // die Richtung darf nur springen, wenn das Licht gerade aus ist
      const d = Math.hypot(...a.light.dir.map((v, k) => v - b.light.dir[k]));
      if (d > 0.02) expect(Math.min(a.light.power, b.light.power)).toBeLessThan(0.02);
    }
  });
  it('das Licht für Schatten steht nie tiefer als elf Grad und hat Länge eins', () => {
    for (const h of hours) {
      const { dir } = dayState(h, 1).light;
      expect(Math.hypot(...dir)).toBeCloseTo(1, 6);
      expect(elevation(dir)).toBeGreaterThan(10.9);
    }
  });
  it('tief stehende Sonne ist orange, mittags fast weiß', () => {
    const [r, g, b] = sunColor(3);
    expect(r / b).toBeGreaterThan(6);
    expect(g).toBeLessThan(r);
    const n = sunColor(70);
    expect(n[2] / n[0]).toBeGreaterThan(0.95);
  });
  it('Sterndrehung ist eine reine Drehung, der Himmelspol steht im Norden auf 38 Grad', () => {
    const m = starMatrix(22.4),
      row = (i: number) => m.slice(i * 3, i * 3 + 3),
      dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * b[i], 0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) expect(dot(row(i), row(j))).toBeCloseTo(i === j ? 1 : 0, 6);
    expect(m[2]).toBeCloseTo(0, 6);
    expect(m[5]).toBeCloseTo(Math.sin((38 * Math.PI) / 180), 6);
    expect(m[8]).toBeLessThan(0);
  });
  it('der Himmel wird mit der Sonne heller, ohne Lücke', () => {
    for (let e = -18.5; e < 75; e += 0.5) expect(skyLight(e + 0.5)).toBeGreaterThanOrEqual(skyLight(e));
  });
});

describe('Luft (atmosphere.ts)', () => {
  const T = skyTable();
  it('mittags blau, am Horizont heller als oben; bei Sonnenuntergang orange', () => {
    const noon = SUN_ELS.indexOf(65),
      set = SUN_ELS.indexOf(1);
    expect(T.ambient[noon][2] / T.ambient[noon][0]).toBeGreaterThan(3);
    expect(T.horizon[set][0] / T.horizon[set][2]).toBeGreaterThan(4);
    for (const v of [...T.air, ...T.mie]) if (!(v >= 0 && Number.isFinite(v))) throw new Error(`ungültiger Wert ${v}`);
  });
  it('jede Ebene ist auf Einstrahlung 1 gebracht', () => {
    for (const a of T.ambient) expect(a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722).toBeCloseTo(1, 5);
  });
  it('die Sonne verliert am Horizont zuerst Blau, unter dem Horizont kommt nichts an', () => {
    const [r, g, b] = sunThroughAir(2);
    expect(r).toBeGreaterThan(g * 2);
    expect(g).toBeGreaterThan(b * 5);
    expect(sunThroughAir(-2)).toEqual([0, 0, 0]);
  });
  it('Ebenen liegen lückenlos', () => {
    for (let e = -25; e < 80; e += 0.25) {
      const [a, b, k] = sunLayer(e);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThanOrEqual(1);
      expect(b - a).toBeLessThanOrEqual(1);
      if (e > SUN_ELS[0] && e < SUN_ELS.at(-1)!) expect(SUN_ELS[a] * (1 - k) + SUN_ELS[b] * k).toBeCloseTo(e, 6);
    }
  });
});
