import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getMap } from '@strike/shared';
import { landmarkPlacement } from '../src/game/render/landmarks';
import { buildMountains, mountainHeightFn, mountainSector, MOUNTAIN_RING, type MountainFile, type MountainOptions } from '../src/game/render/mountains';

describe('Bergkette (Frostline-Kulisse)', () => {
  const o: MountainOptions = { cx: 0, cz: 0, r0: 184, r1: 584, height: 300, fogDensity: 0.009, seed: 1234, openAt: -1.1, openWidth: 0.6 };
  const h = mountainHeightFn(o);
  const ring = (r: number, a0 = 0, a1 = Math.PI * 2, n = 720) => Array.from({ length: n }, (_, i) => a0 + ((a1 - a0) * i) / n).map((a) => h(Math.cos(a) * r, Math.sin(a) * r));

  it('Innenrand liegt unter dem Boden (keine Wand direkt hinter der Map)', () => {
    expect(Math.max(...ring(o.r0))).toBeLessThan(0);
  });

  it('Gipfelband erreicht echte Berghöhe, aber nicht über die Vorgabe hinaus', () => {
    const mid = ring(o.r0 + (o.r1 - o.r0) * 0.5);
    expect(Math.max(...mid)).toBeGreaterThan(o.height * 0.35);
    expect(Math.max(...mid)).toBeLessThan(o.height * 1.3);
  });

  it('in Richtung des Wahrzeichens deutlich niedriger', () => {
    const r = o.r0 + (o.r1 - o.r0) * 0.5;
    const open = ring(r, o.openAt! - 0.15, o.openAt! + 0.15, 60);
    const rest = ring(r);
    const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
    expect(avg(open)).toBeLessThan(avg(rest) * 0.5);
  });

  it('deterministisch je Seed', () => {
    const h2 = mountainHeightFn(o);
    expect(h2(250, -120)).toBe(h(250, -120));
    expect(mountainHeightFn({ ...o, seed: 99 })(250, -120)).not.toBe(h(250, -120));
  });
});

describe.each([['frostline', 'arctic'], ['terrarium', 'garden']] as const)('Vorab berechnete Berge (tools/backdrop/mountains.ts): %s', (id, theme) => {
  const file = path.resolve(__dirname, `../public/assets/backdrop/${id}.json`);
  const f = JSON.parse(fs.readFileSync(file, 'utf8')) as MountainFile;
  const raw = Buffer.from(f.heights, 'base64');
  const h = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  const B = getMap(id).bounds;
  const half = Math.max(B.max.x - B.min.x, B.max.z - B.min.z) / 2;

  it('Datei passt zu Map, Ring und Wahrzeichen und bleibt unter 5 MB', () => {
    expect([f.r0, f.r1]).toEqual([half + MOUNTAIN_RING.inner, half + MOUNTAIN_RING.outer]);
    expect([f.segments, f.rings]).toEqual([MOUNTAIN_RING.segments, MOUNTAIN_RING.rings]);
    expect(h.length).toBe((f.segments + 1) * (f.rings + 1));
    const lm = landmarkPlacement(theme, 0, 0)!;
    expect(f.open).toBeCloseTo(Math.atan2(lm.z, lm.x), 2);
    const image = fs.readFileSync(file.replace('.json', '.jpg'));
    expect(fs.statSync(file).size + image.length).toBeLessThan(4e6);
    expect(image.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });

  it('innen unter dem Boden, Gipfel deutlich über den Häusern, zum Wahrzeichen hin niedrig, ohne Naht', () => {
    const row = (j: number) => [...h.subarray(j * (f.segments + 1), (j + 1) * (f.segments + 1))];
    expect(Math.max(...row(0))).toBeLessThan(0);
    const top = h.reduce((a, b) => Math.max(a, b), 0);
    expect(top).toBeGreaterThan(15000);
    for (let j = 0; j <= f.rings; j++) expect(row(j)[0]).toBe(row(j)[f.segments]);
    const at = Math.round(((f.open! + 2 * Math.PI) / (2 * Math.PI)) * f.segments) % f.segments;
    const col = (i: number) => Math.max(...Array.from({ length: f.rings + 1 }, (_, j) => row(j)[i]));
    expect(col(at)).toBeLessThan(top * 0.4);
  });

  const up = (pos: ArrayLike<number>, idx: ArrayLike<number>) => {
    let n = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      if ((pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]) > 0) n++;
    }
    return n / (idx.length / 3);
  };
  it('alle Dreiecke zeigen nach oben (sonst sieht man nur die Rückseiten), Stücke schließen aneinander an', () => {
    for (const skip of [1, 2]) {
      const p = [...Array(8).keys()].map((k) => mountainSector(f, h, k, skip));
      for (const s of p) expect(up(s.pos, s.idx)).toBe(1);
      const n = f.segments / 8 / skip + 1;
      for (let k = 0; k < 8; k++)
        for (let j = 0; j <= f.rings / skip; j++)
          for (let c = 0; c < 3; c++) expect(p[k].pos[(j * n + n - 1) * 3 + c]).toBeCloseTo(p[(k + 1) % 8].pos[j * n * 3 + c], 2);
    }
    const old = buildMountains({ cx: 0, cz: 0, r0: 184, r1: 584, height: 300, fogDensity: 0.0045, seed: 7, segments: 80, rings: 14 });
    expect(up(old.mesh.geometry.getAttribute('position').array, old.mesh.geometry.index!.array)).toBe(1);
  });
});
