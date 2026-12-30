import { describe, expect, it } from 'vitest';
import { TAG_NAMES, UPGRADES, type UpTag } from '@strike/shared';
import { tagColor, upgradeArt } from '../src/ui/upgradeIcon';

describe('Bilder der Verbesserungen', () => {
  it('jede hat ein eigenes Bild', () => {
    const art = UPGRADES.map((u) => JSON.stringify(upgradeArt(u.id)));
    UPGRADES.forEach((u, i) => expect(art[i], u.id).toBeTruthy());
    expect(new Set(art).size).toBe(UPGRADES.length);
  });
  it('jede Sorte hat ihre eigene Farbe', () => {
    const tags = Object.keys(TAG_NAMES) as UpTag[];
    expect(new Set(tags.map(tagColor)).size).toBe(tags.length);
  });
});
