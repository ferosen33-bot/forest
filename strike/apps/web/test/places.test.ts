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
        k = new PlaceKit(atlasTheme(map.theme), 'high', 1),
        bad: string[] = [];
      for (const d of map.decor) {
        try {
          drawPlace(k, d);
        } catch (e) {
          bad.push(`${d.kind}: ${(e as Error).message}`);
        }
      }
      expect([...new Set(bad)]).toEqual([]);
    });
});
