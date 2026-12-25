import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getMap, INTERIOR_PROPS, type InteriorKind } from '@strike/shared';
import { furnish, FURNITURE_PARTS, isInterior, PART_SIZE } from '../src/game/render/furniture';
import { propsFor, type PropId } from '../src/game/render/props';

const MAPS = ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium', 'ze_outbreak', 'ze_lasttrain', 'ze_whiteout'];

describe('Regale, Spinde und Werkbänke', () => {
  it('Maße stimmen mit den Modelldateien überein', () => {
    for (const [id, size] of Object.entries(PART_SIZE)) {
      const json = JSON.parse(readFileSync(new URL(`../public/assets/props/${id}.gltf.json`, import.meta.url), 'utf8'));
      json.asset.extras.size.forEach((v: number, i: number) => expect(v, id).toBeCloseTo(size![i], 2));
    }
  });

  it.each(MAPS)('%s: alles bleibt in der Kollisionsbox, auf der Werkbank höchstens 25 cm darüber', (map) => {
    const def = getMap(map);
    const loaded = new Set(propsFor(def));
    let n = 0;
    for (const d of def.decor) {
      if (!isInterior(d.kind)) continue;
      n++;
      const [w, h, dd] = INTERIOR_PROPS[d.kind as InteriorKind];
      const parts = furnish(d);
      expect(parts.length).toBeGreaterThan(0);
      for (const p of parts) {
        expect(FURNITURE_PARTS[d.kind as InteriorKind]).toContain(p.id);
        expect(loaded.has(p.id)).toBe(true);
        const s = PART_SIZE[p.id as PropId]!;
        const b = new THREE.Box3(new THREE.Vector3(-s[0] / 2, 0, -s[2] / 2), new THREE.Vector3(s[0] / 2, s[1], s[2] / 2)).applyMatrix4(p.m);
        const at = `${d.kind}/${p.id} @ ${d.pos.x},${d.pos.z}`;
        expect(Math.max(-b.min.x, b.max.x), at).toBeLessThan(w / 2 + 0.005);
        expect(Math.max(-b.min.z, b.max.z), at).toBeLessThan(dd / 2 + 0.005);
        expect(b.min.y, at).toBeGreaterThan(-0.001);
        expect(b.max.y, at).toBeLessThan(h + (d.kind === 'workbench' ? 0.25 : 0.005));
      }
    }
    expect(n).toBeGreaterThan(5);
  });

  it('Inhalt steht im Regalfach nicht ineinander', () => {
    const d = getMap('ironworks').decor.filter((x) => x.kind === 'shelf');
    for (const s of d) {
      const boxes = furnish(s)
        .filter((p) => p.id !== 'rack')
        .map((p) => {
          const z = PART_SIZE[p.id]!;
          return new THREE.Box3(new THREE.Vector3(-z[0] / 2, 0, -z[2] / 2), new THREE.Vector3(z[0] / 2, z[1], z[2] / 2)).applyMatrix4(p.m).expandByScalar(-0.004);
        });
      expect(boxes.length).toBeGreaterThan(6);
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a.intersectsBox(b)).toBe(false)));
    }
  });
});
