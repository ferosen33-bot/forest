import { describe, expect, it } from 'vitest';
import { getMap } from '@strike/shared';
import { TAG_ROWS, stackTags, type Tag } from '../src/game/render/tagStack';
import { toFrame } from '../src/game/render/controlsFx';

const tag = (x: number, dist: number, y = 0, w = 0.15): Tag => ({ x, y, w, h: 0.03, dist });

describe('Namen über Mitspielern', () => {
  it('stehen übereinander statt aufeinander, der nächste bleibt am Platz', () => {
    const tags = [tag(0, 20), tag(0.05, 8), tag(-0.08, 14, 0.01), tag(0.9, 30)];
    const up = stackTags(tags);
    expect(up[1]).toBe(0);
    expect(up[3]).toBe(0);
    const row = tags.map((t, i) => ({ ...t, y: t.y + up[i] }));
    for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) expect(Math.abs(row[a].y - row[b].y), `${a}/${b}`).toBeGreaterThanOrEqual(0.03 - 1e-9);
  });

  it('ohne Überschneidung bewegt sich nichts, zu hohe Stapel lassen den fernsten Namen weg', () => {
    expect(stackTags([tag(-0.4, 5), tag(0, 6), tag(0.4, 7)])).toEqual([0, 0, 0]);
    const up = stackTags(Array.from({ length: TAG_ROWS + 3 }, (_, i) => tag(0, 5 + i)));
    expect(up.filter((u) => u < 0).length).toBe(2);
    expect(up.at(-1)).toBe(-1);
  });
});

describe('Leitung vom Schaltkasten', () => {
  it('führt immer zum Torrahmen hin, nie von ihm weg', () => {
    let n = 0;
    for (const id of ['dustfront', 'ironworks', 'frostline', 'terrarium'] as const)
      for (const g of getMap(id).gates ?? [])
        for (const s of g.switches) {
          const r = toFrame(s, g);
          if (!r) continue;
          n++;
          const at = g.axis === 'x' ? s.pos.x : s.pos.z,
            end = at + r * (g.axis === 'x' ? Math.cos(s.yaw) : -Math.sin(s.yaw));
          expect(Math.min(Math.abs(end - g.a0), Math.abs(end - g.a1)), `${id} ${g.id}`).toBeLessThan(0.01);
        }
    expect(n).toBeGreaterThanOrEqual(8);
  });
});
