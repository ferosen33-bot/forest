import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MAPS, getMap } from '@strike/shared';
import { isTree, planTrees } from '../src/game/render/trees';

const props = path.resolve(__dirname, '../public/assets/props');
interface Gltf {
  asset: { extras: { size: number[] } };
  images: { uri?: string }[];
  materials: { extras?: { alpha?: string; alphaView?: number } }[];
  accessors: { min?: number[]; max?: number[]; normalized?: boolean; componentType: number }[];
  meshes: { primitives: { attributes: { POSITION: number }; material: number }[] }[];
  bufferViews: { byteLength: number }[];
  nodes: { mesh?: number; scale?: number[]; translation?: number[] }[];
}
const read = (id: string) => JSON.parse(fs.readFileSync(path.join(props, `${id}.gltf.json`), 'utf8')) as Gltf;
const maps = Object.values(MAPS).map((m) => getMap(m.id));

describe('Bäume', () => {
  it('stehen in der Spielfläche genau dort, wo auch der Stamm die Kugeln aufhält', () => {
    let n = 0;
    for (const m of maps) {
      const own = m.decor.filter((d) => isTree(d.kind));
      const inside = planTrees(m, 1).filter((t) => !t.scenery);
      expect(inside.length).toBe(own.length);
      for (const [i, t] of inside.entries()) {
        expect([t.x, t.z]).toEqual([own[i].pos.x, own[i].pos.z]);
        n++;
        // Kollision mittig am Stamm: 0,5 × 0,5 m, bei den Urwaldbäumen rund 1,2 m (runder Stamm aus mehreren Quadern)
        const thick = own[i].kind === 'jungletree' ? 1.1656 : 0.5;
        const box = m.brushes.some((b) => Math.abs((b.min.x + b.max.x) / 2 - t.x) < 0.01 && Math.abs((b.min.z + b.max.z) / 2 - t.z) < 0.01 && Math.abs(b.max.x - b.min.x - thick) < 0.01 && b.max.y - b.min.y > 2);
        expect(box, `${m.id} ${t.x}/${t.z}`).toBe(true);
      }
    }
    expect(n).toBeGreaterThan(4);
  });

  it('Kulissenbäume stehen außerhalb der Begrenzung und fehlen auf niedriger Stufe', () => {
    let n = 0;
    for (const m of maps) {
      for (const t of planTrees(m, 1).filter((s) => s.scenery)) {
        n++;
        const b = m.bounds;
        expect(t.x < b.min.x || t.x > b.max.x || t.z < b.min.z || t.z > b.max.z, `${m.id} ${t.x}/${t.z}`).toBe(true);
      }
      expect(planTrees(m, 0.3).some((t) => t.scenery)).toBe(false);
    }
    expect(n).toBeGreaterThan(50);
  });

  it('Laub beginnt über Kopfhöhe, alle Bilder sind vorhanden', () => {
    for (const id of ['palm', 'pine_a', 'pine_b', 'sakura', 'acacia', 'birch']) {
      const g = read(id);
      for (const i of g.images) if (i.uri) expect(fs.existsSync(path.join(props, i.uri)), i.uri).toBe(true);
      let leaves = 0;
      for (const node of g.nodes) {
        if (node.mesh === undefined) continue;
        for (const p of g.meshes[node.mesh].primitives) {
          const x = g.materials[p.material].extras;
          if (!x) continue;
          leaves++;
          if (x.alpha) expect(fs.existsSync(path.join(props, x.alpha))).toBe(true);
          else expect(g.bufferViews[x.alphaView!].byteLength).toBeGreaterThan(1000);
          const acc = g.accessors[p.attributes.POSITION];
          const low = (acc.normalized ? acc.min![1] / 32767 : acc.min![1]) * (node.scale?.[1] ?? 1) + (node.translation?.[1] ?? 0);
          expect(low, id).toBeGreaterThan(1.8);
        }
      }
      expect(leaves, id).toBeGreaterThan(0);
    }
  });
});
