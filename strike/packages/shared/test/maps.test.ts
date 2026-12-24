import { describe, expect, it } from 'vitest';
import { BOMB_MAPS, CollisionWorld, getMap, MAPS, MOVEMENT, NavGrid } from '../src';

describe.each(MAPS.map((m) => [m.id]))('Map %s', (id) => {
  const map = getMap(id);
  const world = new CollisionWorld(map);
  for (const d of map.dynamics) world.setEnabled(d.id, false);
  const nav = new NavGrid(map, world);

  it('Spawns stehen frei auf Boden und sind fair verteilt', () => {
    for (const team of [1, 2] as const) {
      expect(map.spawns[team].length).toBeGreaterThanOrEqual(5);
      for (const s of map.spawns[team]) {
        const y = world.supportHeight(s.pos.x, s.pos.z, MOVEMENT.hullRadius, s.pos.y - 2, s.pos.y + 1);
        expect(y).toBeGreaterThan(-Infinity);
        expect(world.hullOverlaps(s.pos.x, y, s.pos.z, MOVEMENT.hullRadius, MOVEMENT.standHeight)).toBe(false);
      }
    }
  });

  it('Keine Löcher: Boden unter dem gesamten Spielbereich (Flussbecken: Grund unter Wasser)', () => {
    let holes = 0;
    for (let x = map.bounds.min.x + 1; x < map.bounds.max.x; x += 3)
      for (let z = map.bounds.min.z + 1; z < map.bounds.max.z; z += 3) if (world.supportHeight(x, z, 0.1, -5, 100) === -Infinity) holes++;
    expect(holes).toBe(0);
  });

  it('Alle Ziele sind von beiden Spawns erreichbar', () => {
    const s1 = nav.nearest(map.spawns[1][0].pos);
    const s2 = nav.nearest(map.spawns[2][0].pos);
    const r1 = nav.reachable(s1);
    if (BOMB_MAPS.includes(id)) {
      expect(map.bombsites.length).toBe(2);
      const r2 = nav.reachable(s2);
      for (const site of map.bombsites) {
        const nodes = nav.nodesInZone(site.zone);
        expect(nodes.some((n) => r1[n])).toBe(true);
        expect(nodes.some((n) => r2[n])).toBe(true);
      }
      expect(map.buyzones[1].length + map.buyzones[2].length).toBeGreaterThanOrEqual(2);
    }
    if (map.ze) for (const st of map.ze.stages) expect(nav.nodesInZone(st.action.kind === 'evac' ? st.action.zone : st.trigger).some((n) => r1[n])).toBe(true);
  });

  it('Spielbereich ist geschlossen (kein Entkommen aus der Map)', () => {
    const r = nav.reachable(nav.nearest(map.spawns[1][0].pos));
    for (let n = 0; n < nav.size; n++) {
      if (!r[n]) continue;
      expect(Math.abs(nav.xs[n])).toBeLessThan(map.bounds.max.x - 1);
      expect(Math.abs(nav.zs[n])).toBeLessThan(map.bounds.max.z - 1);
      expect(nav.ys[n]).toBeLessThan(5);
    }
  });
});

describe('Maps sind eigenständig', () => {
  it('vier unterschiedliche Bomben-Maps', () => {
    expect(BOMB_MAPS).toHaveLength(4);
    const sigs = BOMB_MAPS.map((id) => getMap(id).brushes.length + ':' + getMap(id).bombsites.map((s) => s.zone.min.x).join(','));
    expect(new Set(sigs).size).toBe(4);
  });
});
