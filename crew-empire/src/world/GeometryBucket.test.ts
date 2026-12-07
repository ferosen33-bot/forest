import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { GeometryBucket } from './GeometryBucket';

describe('GeometryBucket', () => {
  it('Wand-Normalen zeigen zur sichtbaren Vorderseite (Wicklung gegen den Uhrzeigersinn)', () => {
    const b = new GeometryBucket();
    b.box(0, 0, 0, 4, 3, 6);
    const g = b.build();
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const idx = g.getIndex()!;
    const a = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i));
      c.fromBufferAttribute(pos, idx.getX(i + 1)).sub(a);
      d.fromBufferAttribute(pos, idx.getX(i + 2)).sub(a);
      const face = c.cross(d).normalize();
      n.fromBufferAttribute(nor, idx.getX(i));
      expect(face.dot(n)).toBeGreaterThan(0.99);
    }
  });
});
