import { describe, expect, it } from 'vitest';
import { getMap } from '@strike/shared';
import { heightAt, rainHeightField } from '../src/game/render/rain';

describe('Regen-Höhenkarte (Neon)', () => {
  const map = getMap('neon');
  const h = rainHeightField(map);

  it('deckt die Map ab und liefert außerhalb den Außenboden', () => {
    expect(h.nx * h.nz).toBe(h.data.length);
    expect(h.size[0]).toBeGreaterThanOrEqual(map.bounds.max.x - map.bounds.min.x);
    expect(heightAt(h, map.bounds.min.x - 50, 0)).toBe(-0.25);
    expect(Math.min(...h.data)).toBeGreaterThanOrEqual(-0.25);
  });

  it('jeder feste Block (ohne Clip) liegt unter oder auf der Regen-Oberkante', () => {
    let n = 0;
    for (const r of map.brushes) {
      if (r.noCollide || r.mat === 'clip' || r.max.x - r.min.x < 1 || r.max.z - r.min.z < 1) continue;
      const cx = (r.min.x + r.max.x) / 2,
        cz = (r.min.z + r.max.z) / 2;
      expect(heightAt(h, cx, cz)).toBeGreaterThanOrEqual(r.max.y - 1e-4);
      n++;
    }
    expect(n).toBeGreaterThan(10);
  });

  it('Clip-Wände halten den Regen nicht auf', () => {
    const clips = map.brushes.filter((r) => r.mat === 'clip');
    for (const c of clips) {
      const solidAbove = map.brushes.some(
        (r) => !r.noCollide && r.mat !== 'clip' && r.min.x <= (c.min.x + c.max.x) / 2 && r.max.x >= (c.min.x + c.max.x) / 2 && r.min.z <= (c.min.z + c.max.z) / 2 && r.max.z >= (c.min.z + c.max.z) / 2 && r.max.y >= c.max.y - 1e-4,
      );
      if (!solidAbove) expect(heightAt(h, (c.min.x + c.max.x) / 2, (c.min.z + c.max.z) / 2)).toBeLessThan(c.max.y);
    }
  });
});

describe('Spiegelebene', () => {
  it('liegt auf der häufigsten freien Bodenhöhe (Neon: Straßenniveau 0)', async () => {
    const { dominantFloorY } = await import('../src/game/render/reflection');
    expect(dominantFloorY(new Float32Array([0, 0, 0, 3.2, -0.25, 0]))).toBe(0);
    expect(dominantFloorY(rainHeightField(getMap('neon')).data)).toBe(0);
  });
});
