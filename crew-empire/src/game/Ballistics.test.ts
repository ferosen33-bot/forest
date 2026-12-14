import { describe, expect, it } from 'vitest';
import { HEAD_Y, rayCharacter, rayCylinder, raySphere } from './Ballistics';

const n = (x: number, y: number, z: number) => { const l = Math.hypot(x, y, z); return { x: x / l, y: y / l, z: z / l }; };

describe('Kugelbahn', () => {
  it('Kugel und Zylinder', () => {
    expect(raySphere({ x: 0, y: 0, z: 0 }, n(1, 0, 0), { x: 5, y: 0, z: 0 }, 1)).toBeCloseTo(4);
    expect(raySphere({ x: 0, y: 0, z: 0 }, n(1, 0, 0), { x: 5, y: 2, z: 0 }, 1)).toBe(-1);
    expect(rayCylinder({ x: 0, y: 1, z: 0 }, n(0, 0, 1), 0, 10, 0.5, 0, 2)).toBeCloseTo(9.5);
    expect(rayCylinder({ x: 0, y: 3, z: 0 }, n(0, 0, 1), 0, 10, 0.5, 0, 2)).toBe(-1);
  });
  it('Kopf- und Körpertreffer an einer Figur', () => {
    const feet = { x: 0, y: 0, z: 10 };
    const body = rayCharacter({ x: 0, y: 1.1, z: 0 }, n(0, 0, 1), feet)!;
    expect(body.head).toBe(false);
    expect(body.t).toBeCloseTo(9.72, 1);
    const head = rayCharacter({ x: 0, y: HEAD_Y, z: 0 }, n(0, 0, 1), feet)!;
    expect(head.head).toBe(true);
    expect(rayCharacter({ x: 0, y: 1.1, z: 0 }, n(1, 0, 1), feet)).toBeNull();
    expect(rayCharacter({ x: 0, y: 2.4, z: 0 }, n(0, 0, 1), feet)).toBeNull();
    // von schräg oben auf den Kopf
    const down = rayCharacter({ x: 0, y: 4, z: 6 }, n(0, HEAD_Y - 4, 4), feet)!;
    expect(down.head).toBe(true);
  });
});
