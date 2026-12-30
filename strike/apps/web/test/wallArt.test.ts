import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { CAST, MAPS, getMap } from '@strike/shared';
import { SolidIndex } from '../src/game/render/bevel';
import { buildSpots } from './helpers/artSpots';
import { ART_COUNT, TRAVEL, artSet, planArt } from '../src/game/render/wallArt';
import { planLinings } from '../src/game/render/roomWalls';

describe('Bilder an den Wänden', () => {
  it('Reiseplakate werben für echte Karten, nie für die eigene, und ihre Fotos gibt es', () => {
    for (const [art] of TRAVEL) expect(existsSync(new URL(`../public/assets/art/${art}.webp`, import.meta.url)), art).toBe(true);
    for (const m of MAPS) {
      const s = artSet(m.id);
      expect(new Set(s.travel.map((t) => t[0])).size).toBe(4);
      expect(s.travel.some((t) => t[0] === m.id)).toBe(false);
      expect(new Set(s.people).size).toBe(4);
      expect(s.people.every((p) => !!CAST[p])).toBe(true);
    }
  });

  for (const id of ['dustfront', 'neon', 'frostline', 'ironworks'])
    it(`${id}: jedes Bild hängt an einer Wand, davor ist frei, keins überlappt ein anderes`, () => {
      const map = getMap(id);
      const linings = planLinings(map.brushes, new SolidIndex(map.brushes), map.theme);
      const { world, spots, boxes, decals } = buildSpots(map);
      const arts = planArt(map, linings, spots, world, boxes, decals);
      expect(arts.length, 'Anzahl').toBeGreaterThan(id === 'ironworks' ? 7 : 14);
      expect(arts.every((a) => a.cell >= 0 && a.cell < ART_COUNT)).toBe(true);
      for (const a of arts) {
        expect(world.solid(a.c[0] - a.n[0] * 0.03, a.c[1], a.c[2] - a.n[2] * 0.03)).toBe(true);
        expect(world.solid(a.c[0] + a.n[0] * 0.3, a.c[1], a.c[2] + a.n[2] * 0.3)).toBe(false);
      }
      for (const a of arts)
        for (const b of arts) {
          if (a === b || a.n[0] !== b.n[0] || a.n[2] !== b.n[2]) continue;
          const near = Math.abs((a.c[0] - b.c[0]) * a.n[0] + (a.c[2] - b.c[2]) * a.n[2]) < 0.1;
          if (!near || Math.abs(a.c[1] - b.c[1]) > 1.1) continue;
          const side = Math.abs((a.c[0] - b.c[0]) * a.n[2]) + Math.abs((a.c[2] - b.c[2]) * a.n[0]);
          expect(side, `${a.c} / ${b.c}`).toBeGreaterThan((a.w + b.w) / 2);
        }
    });
});
