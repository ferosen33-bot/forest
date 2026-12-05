import { describe, expect, it } from 'vitest';
import { CollisionWorld } from './Collision';

describe('CollisionWorld', () => {
  it('schiebt Kreise aus Rechtecken', () => {
    const w = new CollisionWorld();
    w.add({ minX: 0, minZ: 0, maxX: 10, maxZ: 10 });
    const p = { x: -0.2, z: 5 };
    w.resolve(p, 0.5);
    expect(p.x).toBeCloseTo(-0.5);
    const q = { x: 1, z: 5 };
    w.resolve(q, 0.5);
    expect(q.x).toBeCloseTo(-0.5);
  });

  it('hält Figuren in den Stadtgrenzen', () => {
    const w = new CollisionWorld();
    w.bounds = { minX: -5, minZ: -5, maxX: 5, maxZ: 5 };
    const p = { x: 20, z: -20 };
    w.resolve(p, 0.4);
    expect(p).toEqual({ x: 4.6, z: -4.6 });
  });
});
