import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MAPS, getMap } from '@strike/shared';
import { atlasTheme } from '../src/game/render/placeTextures';
import { PlaceKit } from '../src/game/render/placeKit';
import { drawPlace } from '../src/game/render/places';

// Ein fehlendes Schild im Atlas bricht im Spiel den Bau aller Orte der Karte ab
describe('Orte', () => {
  for (const { id } of MAPS)
    it(`${id}: jeder Ort lässt sich zeichnen, alle Schilder sind im Atlas des Themas`, () => {
      const map = getMap(id),
        bad: string[] = [];
      for (const detail of [0.35, 1]) for (const d of map.decor) {
        const k = new PlaceKit(atlasTheme(map.theme), 'high', detail);
        try {
          drawPlace(k, d);
          // Ein ungültiger Punkt macht das ganze zusammengefasste Netz unbrauchbar (Sichtprüfung)
          const lists = (k as unknown as { lists: Map<string, THREE.BufferGeometry[]> }).lists;
          for (const [mat, l] of lists) for (const g of l) for (const n of ['position', 'normal', 'color']) if ((g.getAttribute(n).array as Float32Array).some((v) => !Number.isFinite(v))) bad.push(`${d.kind}: ${n} in ${mat} ungültig`);
        } catch (e) {
          bad.push(`${d.kind}: ${(e as Error).message}`);
        }
      }
      expect([...new Set(bad)]).toEqual([]);
    });
});
