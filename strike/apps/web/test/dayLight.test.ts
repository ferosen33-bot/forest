import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getMap, HUB_MAP } from '@strike/shared';
import { DAY_PARTS, DAY_SUNS, DayParts, MOON_SHIFT, partSun, sunSpan, type DayMix } from '../src/game/render/gi/day';
import { compactOf, encodeCompact } from '../src/game/render/gi/compact';
import { decodePlanes, fromFile, GI_CELL_Y, giHash, type GiFile } from '../src/game/render/gi/format';
import { moonAt, sunAt } from '../src/game/render/island/dayCycle';
import { toDense } from '../src/game/render/bytes';

const file = JSON.parse(readFileSync(new URL(`../public/assets/gi/${HUB_MAP.id}.json`, import.meta.url), 'utf8')) as GiFile;
const full = new DayParts(file);
const mix = (o: Partial<DayMix>): DayMix => ({ sky: [0, 0, 0], lamps: [0, 0, 0], sun: [0, 0, 0], at: 13.1, ...o });
const NOON = mix({ sky: [0.66, 1.27, 2.69], sun: [3.3, 3.2, 3.0] }),
  NIGHT = mix({ sky: [0.02, 0.04, 0.12], lamps: [2.4, 2.4, 2.4], sun: [0.08, 0.1, 0.13], at: (1 + MOON_SHIFT) % 24 });
const run = (p: DayParts, m: DayMix) => {
  p.mix(m, 0, p.data.nz);
  return p.data;
};
const lum = (e: Float32Array[], i: number) => e[0][i] * 0.2126 + e[1][i] * 0.7152 + e[2][i] * 0.0722;

describe('Licht der Insel über den Tag', () => {
  it('alle sieben Anteile liegen in der Datei und passen zur Karte', () => {
    expect(Object.keys(file.parts ?? {}).length).toBeGreaterThanOrEqual(DAY_PARTS.length - 1);
    expect(full.data.hash).toBe(giHash(getMap(HUB_MAP.id)));
  });

  it('zwischen den Sonnenständen wird stetig überblendet', () => {
    expect(sunSpan(0)).toEqual([0, 0, 0]);
    expect(sunSpan(23)[2]).toBe(0);
    for (const [i, h] of DAY_SUNS.entries()) {
      const [a, b, k] = sunSpan(h);
      expect(a * (1 - k) + b * k).toBeCloseTo(i, 5);
    }
    let last = 0;
    for (let h = 0; h < 24; h += 0.05) {
      const [a, b, k] = sunSpan(h),
        at = a * (1 - k) + b * k;
      expect(at).toBeGreaterThanOrEqual(last);
      expect(at - last).toBeLessThan(0.05);
      last = at;
    }
  });

  it('der Mond steht nachts da, wo zur verschobenen Uhrzeit die Sonne steht', () => {
    for (const h of [21, 23, 1, 3, 5]) {
      const m = moonAt(h),
        s = sunAt((h + MOON_SHIFT) % 24);
      const flat = (v: readonly number[]) => Math.atan2(v[0], v[2]);
      const d = Math.abs(((flat(m) - flat(s) + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      expect(d).toBeLessThan(0.5);
    }
    expect(partSun('sky')).toBeNull();
    expect(partSun('s2')).toEqual(sunAt(DAY_SUNS[2]));
  });

  it('mittags ist es draußen viel heller als nachts, nachts leuchten die Lampen an der Bar', () => {
    expect(full.open(NOON)).toBeGreaterThan(8 * full.open(NIGHT));
    const g = run(full, NIGHT),
      at = (x: number, y: number, z: number) => (Math.floor((y - g.min[1]) / GI_CELL_Y) * g.nz + Math.floor(z - g.min[2])) * g.nx + Math.floor(x - g.min[0]);
    expect(lum(g.e, at(-25, 2, 27))).toBeGreaterThan(2 * lum(g.e, at(-45, 2, 42)));
  });

  it('in Scheiben gemischt kommt dasselbe heraus wie in einem Zug', () => {
    const whole = run(full, NOON).e.map((e) => Float32Array.from(e));
    run(full, NIGHT);
    for (let z = 0; z < full.data.nz; z += 7) full.mix(NOON, z, Math.min(full.data.nz, z + 7));
    for (let c = 0; c < 3; c++) expect(full.data.e[c]).toEqual(whole[c]);
  });

  it('die kleine Fassung für den Tester bleibt unter 69 Bytes je Quadratmeter und nah an der vollen', () => {
    let bytes = 0;
    const small = (id: string, text: string) => {
      const b = encodeCompact(decodePlanes(fromFile({ data: text })), compactOf(id));
      bytes += b.length;
      return toDense(b);
    };
    const parts = Object.fromEntries(Object.entries(file.parts!).map(([k, v]) => [k, small(k, v)]));
    const tiny = new DayParts({ ...file, data: small('sky', file.data), parts } as GiFile);
    expect(bytes / (full.data.nx * full.data.nz)).toBeLessThan(69);
    for (const m of [NOON, NIGHT]) {
      const a = run(full, m),
        b = run(tiny, m);
      let sum = 0,
        n = 0;
      for (let i = 0; i < a.valid.length; i++) {
        if (!a.valid[i]) continue;
        const l = lum(a.e, i);
        sum += Math.abs(lum(b.e, i) - l) / l;
        n++;
      }
      expect(sum / n).toBeLessThan(0.03);
    }
  });
});
