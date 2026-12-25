import { describe, expect, it } from 'vitest';
import { getMap } from '@strike/shared';
import { landmarkPlacement } from '../src/game/render/landmarks';

describe('Wahrzeichen', () => {
  it('stehen bei allen Bomben-Maps weit außerhalb der Spielfläche (keine Kollision nötig)', () => {
    for (const id of ['dustfront', 'ironworks', 'neon', 'frostline', 'terrarium']) {
      const m = getMap(id);
      const b = m.bounds;
      const p = landmarkPlacement(m.theme, (b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2);
      expect(p).not.toBeNull();
      // Abstand zur Map-Begrenzung (Rechteck) mindestens 40 m
      const dx = Math.max(b.min.x - p!.x, 0, p!.x - b.max.x);
      const dz = Math.max(b.min.z - p!.z, 0, p!.z - b.max.z);
      expect(Math.hypot(dx, dz)).toBeGreaterThan(40);
    }
  });
});
