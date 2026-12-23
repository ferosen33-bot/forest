import { describe, expect, it } from 'vitest';
import { BOMB_MAPS, CollisionWorld, getMap, NavGrid, placeName, ZOMBIE_MAPS } from '@strike/shared';
import { radarShapes, UPPER_Y } from '../src/ui/hud/radar';

describe('Minimap', () => {
  it.each([...BOMB_MAPS])('%s: hat zwei Ebenen, alle Flächen liegen in der Map', (id) => {
    const map = getMap(id);
    for (const level of [0, 1] as const) {
      const shapes = radarShapes(map, level);
      expect(shapes.length).toBeGreaterThan(5);
      for (const s of shapes) {
        expect(s.x1).toBeGreaterThan(s.x0);
        expect(s.z1).toBeGreaterThan(s.z0);
        expect(s.x0).toBeGreaterThanOrEqual(map.bounds.min.x - 0.01);
        expect(s.x1).toBeLessThanOrEqual(map.bounds.max.x + 0.01);
      }
    }
  });

  it.each([...BOMB_MAPS])('%s: fast überall steht ein Ortsname unter der Minimap', (id) => {
    const map = getMap(id);
    const nav = new NavGrid(map, new CollisionWorld(map));
    let named = 0,
      all = 0;
    const names = new Set<string>();
    for (let n = 0; n < nav.size; n++) {
      if (!nav.ground[n]) continue;
      all++;
      const name = placeName(map, nav.pos(n));
      if (name) {
        named++;
        names.add(name);
      }
    }
    expect(named / all).toBeGreaterThan(0.99);
    expect(names.size).toBeGreaterThan(12);
  });

  it('gleiche Stelle, andere Ebene: anderer Ortsname', () => {
    const map = getMap('ironworks');
    const below = placeName(map, { x: 0, y: 0.05, z: -10 }),
      above = placeName(map, { x: 0, y: 4.05, z: -10 });
    expect(above).toBe('Brücke');
    expect(below).toBe('Gleisfeld');
    expect(UPPER_Y).toBeLessThan(4);
  });

  it.each([...ZOMBIE_MAPS])('%s: Zeichnung für den Boden vorhanden', (id) => {
    expect(radarShapes(getMap(id), 0).length).toBeGreaterThan(0);
  });
});
