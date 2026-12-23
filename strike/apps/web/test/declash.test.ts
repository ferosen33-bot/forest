import { describe, expect, it } from 'vitest';
import { getMap, MAPS } from '@strike/shared';
import { declash, type Sides, type Vec } from '../src/game/render/declash';

const box = (min: Vec, max: Vec, look?: string): Sides => ({ min, max, look });

/** Überdeckte Fläche (m²), die (fast) auf derselben Ebene liegt und verschieden aussieht */
function clash(list: Sides[], tol = 0.0024) {
  let sum = 0;
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i],
        b = list[j];
      if (a.look !== undefined && a.look === b.look) continue;
      for (let k = 0; k < 3; k++) {
        const u = k === 0 ? 1 : 0,
          v = k === 2 ? 1 : 2;
        const w = Math.min(a.max[u], b.max[u]) - Math.max(a.min[u], b.min[u]),
          h = Math.min(a.max[v], b.max[v]) - Math.max(a.min[v], b.min[v]);
        if (w < 0.01 || h < 0.01) continue;
        if (Math.abs(a.max[k] - b.max[k]) < tol) sum += w * h;
        if (Math.abs(a.min[k] - b.min[k]) < tol) sum += w * h;
      }
    }
  return sum;
}

describe('deckungsgleiche Flächen', () => {
  it('die größere Fläche tritt zurück, die kleine bleibt liegen', () => {
    const [road, plaza] = declash([box([-6, -1, -30], [6, 0.01, 44]), box([-3, -0.5, 22], [3, 0.01, 34])], 0.004);
    expect(plaza.max[1]).toBe(0.01);
    expect(road.max[1]).toBeCloseTo(0.006, 6);
    // Seiten, die sich nicht überdecken, bleiben unverändert
    expect(road.min[0]).toBe(-6);
    expect(road.max[2]).toBe(44);
  });

  it('Bauteile an der Wand treten hervor, die Wand bleibt', () => {
    const wall = box([0, 0, 0], [10, 5, 1]);
    const [trim, apart] = declash([box([2, 1, 0.5], [4, 2, 1]), box([6, 1, 1], [7, 2, 1.1])], 0.004, { grow: true, fixed: [wall] });
    expect(trim.max[2]).toBeCloseTo(1.004, 6);
    expect(apart.max[2]).toBe(1.1);
  });

  it('gleich aussehende Flächen und Nachbarn ohne Überdeckung bleiben, wie sie sind', () => {
    const list = [box([0, 0, 0], [1, 1, 1], 'a'), box([0.5, 0, 0], [1.5, 1, 1], 'a'), box([1.5, 0, 0], [2, 1, 1], 'b')];
    expect(declash(list, 0.004)).toEqual(list);
  });

  it('lässt auf keiner Map streitende Blockflächen übrig', () => {
    for (const map of MAPS.map((m) => getMap(m.id))) {
      const list = map.brushes
        .filter((b) => b.mat !== 'clip' && b.style !== 'proxy')
        .map((b) => box([b.min.x, b.min.y, b.min.z], [b.max.x, b.max.y, b.max.z], `${b.mat}:${b.tint}`));
      const before = clash(list),
        after = clash(declash(list, 0.004));
      if (map.id === 'dustfront') expect(before).toBeGreaterThan(100);
      expect(after, map.id).toBeLessThan(0.5 + before * 0.02);
      // nichts verschiebt sich sichtbar
      declash(list, 0.004).forEach((b, i) => {
        for (let k = 0; k < 3; k++) {
          expect(Math.abs(b.min[k] - list[i].min[k])).toBeLessThan(0.05);
          expect(Math.abs(b.max[k] - list[i].max[k])).toBeLessThan(0.05);
        }
      });
    }
  });
});
