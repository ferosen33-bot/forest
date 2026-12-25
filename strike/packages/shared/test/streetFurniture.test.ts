import { describe, expect, it } from 'vitest';
import { getMap } from '../src/maps';
import { STREET_PROPS, type StreetPropKind } from '../src/world/types';

/** Straßenmobiliar an den Gehwegen (MapBuilder.streetFurniture) */
describe('Straßenmobiliar', () => {
  for (const id of ['dustfront', 'neon', 'frostline', 'terrarium', 'ze_outbreak']) {
    const m = getMap(id);
    const items = m.decor.filter((d) => d.kind in STREET_PROPS);
    it(`${id}: Gegenstände gesetzt, jeder mit Kollision in Modellgröße`, () => {
      expect(items.length).toBeGreaterThan(10);
      for (const d of items) {
        const [sx, sy, sz] = STREET_PROPS[d.kind as StreetPropKind];
        const q = Math.abs(Math.sin(d.yaw ?? 0)) > 0.5;
        const hx = (q ? sz : sx) / 2,
          hz = (q ? sx : sz) / 2;
        const own = m.brushes.filter(
          (b) => b.style === 'proxy' && Math.abs(b.min.x - (d.pos.x - hx)) < 1e-6 && Math.abs(b.max.z - (d.pos.z + hz)) < 1e-6 && Math.abs(b.max.y - (d.pos.y + sy)) < 1e-6,
        );
        expect(own.length, `${d.kind} @ ${d.pos.x},${d.pos.z}`).toBe(1);
      }
    });
    it(`${id}: kein Gegenstand berührt andere Kollisionen, Spawns oder Bombenplätze`, () => {
      const spawns = [...m.spawns[1], ...m.spawns[2]];
      for (const d of items) {
        const [sx, , sz] = STREET_PROPS[d.kind as StreetPropKind];
        const r = Math.max(sx, sz) / 2;
        const others = m.brushes.filter(
          (b) => !b.noCollide && b.max.y > d.pos.y + 0.2 && b.min.y < d.pos.y + 2.2 && !(b.min.x <= d.pos.x && b.max.x >= d.pos.x && b.min.z <= d.pos.z && b.max.z >= d.pos.z && b.style === 'proxy'),
        );
        for (const b of others) {
          // Betonsperren stehen absichtlich dicht an dicht (Straßensperre) – dort zählt nur echte Überschneidung
          const nb = d.kind === 'barrier' && items.find((o) => o !== d && o.kind === 'barrier' && Math.abs((b.min.x + b.max.x) / 2 - o.pos.x) < 0.01 && Math.abs((b.min.z + b.max.z) / 2 - o.pos.z) < 0.01);
          if (nb) {
            expect(Math.hypot(nb.pos.x - d.pos.x, nb.pos.z - d.pos.z)).toBeGreaterThanOrEqual(sx);
            continue;
          }
          const overlap = b.min.x < d.pos.x + r + 0.3 && b.max.x > d.pos.x - r - 0.3 && b.min.z < d.pos.z + r + 0.3 && b.max.z > d.pos.z - r - 0.3;
          expect(overlap, `${d.kind} @ ${d.pos.x.toFixed(1)},${d.pos.z.toFixed(1)} vs ${b.mat}`).toBe(false);
        }
        for (const s of spawns) expect(Math.hypot(s.pos.x - d.pos.x, s.pos.z - d.pos.z)).toBeGreaterThanOrEqual(5);
        // Pflanzkübel auf der Dachterrasse (Neon, von Hand gestellt) stehen am Rand des Platzes und zählen als Deckung
        if (d.pos.y > 1) continue;
        for (const s of m.bombsites) expect(d.pos.x > s.zone.min.x - 1 && d.pos.x < s.zone.max.x + 1 && d.pos.z > s.zone.min.z - 1 && d.pos.z < s.zone.max.z + 1).toBe(false);
      }
    });
  }
});
