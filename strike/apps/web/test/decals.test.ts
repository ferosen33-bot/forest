import { describe, expect, it } from 'vitest';
import { MAPS, getMap } from '@strike/shared';
import { facadePlan } from '../src/game/render/facades';
import { planDecals } from '../src/game/render/decals';

/** Decals sind flache Optik ohne Kollision: Sie müssen auf freien, begehbaren Flächen bzw. an Wänden liegen. */
describe('Boden- und Wand-Decals', () => {
  for (const info of MAPS) {
    const map = getMap(info.id);
    const spots = facadePlan(map).spots;
    const decals = planDecals(map, spots);
    const solids = [...map.brushes.filter((b) => !b.noCollide), ...map.dynamics];
    const inSolid = (x: number, y: number, z: number) =>
      solids.some((b) => x > b.min.x + 0.003 && x < b.max.x - 0.003 && y > b.min.y + 0.003 && y < b.max.y - 0.003 && z > b.min.z + 0.003 && z < b.max.z - 0.003);

    it(`${info.id}: Boden- und Wandmotive vorhanden, deterministisch`, () => {
      expect(decals.filter((d) => d.n[1] === 1).length).toBeGreaterThan(60);
      expect(decals.filter((d) => d.n[1] === 0).length).toBeGreaterThan(20);
      expect(planDecals(map, spots)).toEqual(decals);
    });

    it(`${info.id}: Bodendecals liegen knapp über einer freien Fläche`, () => {
      for (const d of decals.filter((d) => d.n[1] === 1)) {
        const lift = d.c[1] - d.floorY!;
        expect(lift).toBeGreaterThan(0.003);
        expect(lift).toBeLessThan(0.012);
        for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const x = d.c[0] + a * d.u[0] + b * d.v[0],
            z = d.c[2] + a * d.u[2] + b * d.v[2];
          expect(inSolid(x, d.c[1] + 0.05, z)).toBe(false);
          expect(inSolid(x, d.c[1] + 1.0, z)).toBe(false);
        }
      }
    });

    it(`${info.id}: Wanddecals liegen 4 mm vor einer Wand, im Freien`, () => {
      for (const d of decals.filter((d) => d.n[1] === 0)) {
        for (const [a, b] of [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const x = d.c[0] + a * d.u[0] + b * d.v[0],
            y = d.c[1] + a * d.u[1] + b * d.v[1],
            z = d.c[2] + a * d.u[2] + b * d.v[2];
          expect(inSolid(x, y, z)).toBe(false);
          expect(inSolid(x - d.n[0] * 0.01, y, z - d.n[2] * 0.01)).toBe(true);
        }
      }
    });
  }
});
