import { describe, expect, it } from 'vitest';
import { getMap } from '../src/maps';
import { INTERIOR_PROPS, type InteriorKind } from '../src/world/types';

/** Einrichtung überdachter Räume (MapBuilder.furnishInteriors): Regale, Spinde, Werkbänke */
describe('Innenräume', () => {
  for (const id of ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium', 'ze_outbreak', 'ze_lasttrain', 'ze_whiteout']) {
    const m = getMap(id);
    const items = m.decor.filter((d) => d.kind in INTERIOR_PROPS);
    it(`${id}: eingerichtet, jeder Gegenstand mit genau einer Kollision in Darstellungsgröße, an einer Wand, unter Dach`, () => {
      expect(items.length).toBeGreaterThanOrEqual(5);
      const solids = m.brushes.filter((b) => !b.noCollide && b.style !== 'proxy');
      const inside = (x: number, y: number, z: number) => solids.some((b) => x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z);
      for (const d of items) {
        const [w, h, dd] = INTERIOR_PROPS[d.kind as InteriorKind];
        const sz = d.size ?? { x: w, y: h, z: dd };
        expect(sz.y).toBeLessThanOrEqual(h);
        const yaw = d.yaw ?? 0;
        const q = Math.abs(Math.sin(yaw)) > 0.5;
        const hx = (q ? sz.z : sz.x) / 2,
          hz = (q ? sz.x : sz.z) / 2;
        const own = m.brushes.filter((b) => b.style === 'proxy' && Math.abs(b.min.x - (d.pos.x - hx)) < 1e-6 && Math.abs(b.max.z - (d.pos.z + hz)) < 1e-6 && Math.abs(b.max.y - (d.pos.y + sz.y)) < 1e-6);
        expect(own.length, `${d.kind} @ ${d.pos.x},${d.pos.z}`).toBe(1);
        // Rückseite (gegen die Vorderseite +z lokal) liegt an einer Wand
        const bx = d.pos.x - Math.sin(yaw) * (sz.z / 2 + 0.1),
          bz = d.pos.z - Math.cos(yaw) * (sz.z / 2 + 0.1);
        expect(inside(bx, d.pos.y + 1, bz), `keine Wand hinter ${d.kind} @ ${d.pos.x},${d.pos.z}`).toBe(true);
        // Dach darüber
        const roofed = solids.some((b) => b.min.y > d.pos.y + 2 && b.min.y < d.pos.y + 9 && d.pos.x > b.min.x && d.pos.x < b.max.x && d.pos.z > b.min.z && d.pos.z < b.max.z);
        expect(roofed).toBe(true);
      }
    });
    it(`${id}: Abstand zu Spawns, nicht auf Bombenplätzen, vor jedem Gegenstand 0,9 m frei`, () => {
      const spawns = [...m.spawns[1], ...m.spawns[2]];
      for (const d of items) {
        for (const s of spawns) expect(Math.hypot(s.pos.x - d.pos.x, s.pos.z - d.pos.z)).toBeGreaterThanOrEqual(6);
        for (const s of m.bombsites) expect(d.pos.x > s.zone.min.x && d.pos.x < s.zone.max.x && d.pos.z > s.zone.min.z && d.pos.z < s.zone.max.z).toBe(false);
        const sz = d.size!;
        const yaw = d.yaw ?? 0;
        const fx = d.pos.x + Math.sin(yaw) * (sz.z / 2 + 0.6),
          fz = d.pos.z + Math.cos(yaw) * (sz.z / 2 + 0.6);
        const blocked = m.brushes.some((b) => !b.noCollide && b.max.y > d.pos.y + 0.3 && b.min.y < d.pos.y + 1.8 && fx > b.min.x && fx < b.max.x && fz > b.min.z && fz < b.max.z);
        expect(blocked, `vor ${d.kind} @ ${d.pos.x},${d.pos.z}`).toBe(false);
      }
    });
  }
});
