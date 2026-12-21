import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getMap, type MaterialId } from '@strike/shared';
import { addCover, coverKind, GeoBuf } from '../src/game/render/mapRenderer';

describe('Deckungsblöcke mit Detailmodell', () => {
  it('erkennt nur frei stehende, schlichte Blöcke an den Plätzen (je Map gezählt)', () => {
    const counts: Record<string, number> = {};
    for (const id of ['dustfront', 'ironworks', 'neon', 'frostline']) {
      const m = getMap(id);
      counts[id] = m.brushes.filter((b) => coverKind(b, m.brushes)).length;
      // Kisten, Container, Treppen, Stellvertreter und an Wände gebaute Blöcke bleiben unberührt
      for (const b of m.brushes) if (b.style && b.style !== 'plain') expect(coverKind(b, m.brushes)).toBeNull();
    }
    expect(counts).toEqual({ dustfront: 4, ironworks: 1, neon: 2, frostline: 7 });
  });

  it('Detailmodell bleibt innerhalb der Kollisionsbox (keine Optik ohne Kollision, keine unsichtbaren Wände)', () => {
    for (const id of ['dustfront', 'ironworks', 'neon', 'frostline']) {
      const m = getMap(id);
      for (const b of m.brushes) {
        const kind = coverKind(b, m.brushes);
        if (!kind) continue;
        const bufs = new Map<MaterialId, GeoBuf>();
        addCover(kind, b, (k) => bufs.get(k) ?? (bufs.set(k, new GeoBuf(1)), bufs.get(k)!), b.mat, new THREE.Color(1, 1, 1));
        let n = 0;
        const lo = { x: Infinity, y: Infinity, z: Infinity },
          hi = { x: -Infinity, y: -Infinity, z: -Infinity };
        for (const g of bufs.values())
          for (let i = 0; i < g.pos.length; i += 3) {
            n++;
            lo.x = Math.min(lo.x, g.pos[i]);
            lo.y = Math.min(lo.y, g.pos[i + 1]);
            lo.z = Math.min(lo.z, g.pos[i + 2]);
            hi.x = Math.max(hi.x, g.pos[i]);
            hi.y = Math.max(hi.y, g.pos[i + 1]);
            hi.z = Math.max(hi.z, g.pos[i + 2]);
          }
        expect(n).toBeGreaterThan(100);
        const eps = 1e-6;
        expect(lo.x).toBeGreaterThanOrEqual(b.min.x - eps);
        expect(lo.y).toBeGreaterThanOrEqual(b.min.y - eps);
        expect(lo.z).toBeGreaterThanOrEqual(b.min.z - eps);
        expect(hi.x).toBeLessThanOrEqual(b.max.x + eps);
        expect(hi.y).toBeLessThanOrEqual(b.max.y + eps);
        expect(hi.z).toBeLessThanOrEqual(b.max.z + eps);
        // die Außenhülle füllt die Box (ein Spieler sieht, wo die Deckung endet)
        expect(hi.y - lo.y).toBeCloseTo(b.max.y - b.min.y, 2);
      }
    }
  });
});
