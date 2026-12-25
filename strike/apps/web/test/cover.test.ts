import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getMap, type MaterialId } from '@strike/shared';
import { addCover, addPartition, addPillar, coverKind, GeoBuf, solidGrate } from '../src/game/render/mapRenderer';

describe('Deckungsblöcke mit Detailmodell', () => {
  it('erkennt nur frei stehende, schlichte Blöcke an den Plätzen (je Map gezählt)', () => {
    const counts: Record<string, number> = {};
    for (const id of ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium']) {
      const m = getMap(id);
      counts[id] = m.brushes.filter((b) => coverKind(b, m.brushes)).length;
      // Kisten, Container, Treppen, Stellvertreter und an Wände gebaute Blöcke bleiben unberührt
      for (const b of m.brushes) if (b.style && b.style !== 'plain') expect(coverKind(b, m.brushes)).toBeNull();
    }
    expect(counts).toEqual({ dustfront: 2, ironworks: 0, neon: 7, frostline: 6, terrarium: 2 });
  });

  it('Detailmodell bleibt innerhalb der Kollisionsbox (keine Optik ohne Kollision, keine unsichtbaren Wände)', () => {
    for (const id of ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium']) {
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

  it('Stützen-Detailmodell (Ironworks Stahl, Neon Beton) füllt die Kollisionsbox und ragt nicht hinaus', () => {
    let count = 0;
    for (const id of ['ironworks', 'neon']) {
      const m = getMap(id);
      for (const b of m.brushes) {
        if (b.style !== 'pillar') continue;
        count++;
        const bufs = new Map<MaterialId, GeoBuf>();
        addPillar(b, (k) => bufs.get(k) ?? (bufs.set(k, new GeoBuf(1)), bufs.get(k)!), b.mat, new THREE.Color(1, 1, 1));
        const lo = [Infinity, Infinity, Infinity],
          hi = [-Infinity, -Infinity, -Infinity];
        for (const g of bufs.values())
          for (let i = 0; i < g.pos.length; i += 3)
            for (let a = 0; a < 3; a++) {
              lo[a] = Math.min(lo[a], g.pos[i + a]);
              hi[a] = Math.max(hi[a], g.pos[i + a]);
            }
        const eps = 1e-6;
        const bmin = [b.min.x, b.min.y, b.min.z],
          bmax = [b.max.x, b.max.y, b.max.z];
        for (let a = 0; a < 3; a++) {
          expect(lo[a]).toBeGreaterThanOrEqual(bmin[a] - eps);
          expect(hi[a]).toBeLessThanOrEqual(bmax[a] + eps);
          // Sockel und Kopf reichen bis an die Kollisionskanten: keine unsichtbare Wand neben der Stütze
          expect(lo[a]).toBeCloseTo(bmin[a], 3);
          expect(hi[a]).toBeCloseTo(bmax[a], 3);
        }
        expect(bufs.has('hazard')).toBe(true);
      }
    }
    expect(count).toBeGreaterThan(8);
  });

  it('undurchsichtige Gitterwände werden Blechwände innerhalb der Kollisionsbox; durchschießbare Gitter bleiben Gitter', () => {
    let n = 0;
    for (const id of ['ironworks', 'frostline', 'neon', 'terrarium']) {
      const m = getMap(id);
      for (const b of m.brushes) {
        if (b.mat === 'metal_grate' && b.shootThrough) expect(solidGrate(b)).toBe(false);
        if (!solidGrate(b)) continue;
        n++;
        const bufs = new Map<MaterialId, GeoBuf>();
        addPartition(b, (k) => bufs.get(k) ?? (bufs.set(k, new GeoBuf(1)), bufs.get(k)!), new THREE.Color(1, 1, 1));
        expect(bufs.has('metal_grate')).toBe(false);
        const lo = [Infinity, Infinity, Infinity],
          hi = [-Infinity, -Infinity, -Infinity];
        for (const g of bufs.values())
          for (let i = 0; i < g.pos.length; i += 3)
            for (let a = 0; a < 3; a++) {
              lo[a] = Math.min(lo[a], g.pos[i + a]);
              hi[a] = Math.max(hi[a], g.pos[i + a]);
            }
        const bmin = [b.min.x, b.min.y, b.min.z],
          bmax = [b.max.x, b.max.y, b.max.z];
        for (let a = 0; a < 3; a++) {
          expect(lo[a]).toBeCloseTo(bmin[a], 3);
          expect(hi[a]).toBeCloseTo(bmax[a], 3);
        }
      }
    }
    // Neon: Unterbau der Skybridge
    expect(n).toBe(1);
  });
});
