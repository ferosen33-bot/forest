import { describe, expect, it } from 'vitest';
import { CollisionWorld, MapBuilder } from '../src';

const b = new MapBuilder({ id: 'push-test', name: 'T', subtitle: '', mode: 'bomb', theme: 'industrial', half: 30 });
b.box(-30, -1, -30, 30, 0, 30, 'concrete');
b.box(4, 0, -5, 5, 4, 5, 'concrete');
b.ramp(-10, 0, -6, 10, 0, 4, 'z', 1, 'concrete');
const w = new CollisionWorld(b.def);

describe('pushSphere', () => {
  const push = (x: number, y: number, z: number) => {
    const p = { x, y, z },
      n = { x: 0, y: 0, z: 0 };
    return { hit: w.pushSphere(p, 0.2, n), p, n };
  };
  it('hebt aus dem Boden und lässt freie Kugeln in Ruhe', () => {
    const g = push(0, 0.05, 0);
    expect(g.hit).toBe(true);
    expect(g.p.y).toBeCloseTo(0.2);
    expect(g.n.y).toBeCloseTo(1);
    expect(push(0, 1, 0)).toMatchObject({ hit: false, p: { x: 0, y: 1, z: 0 } });
  });
  it('schiebt zur näheren Wandseite', () => {
    expect(push(3.9, 1, 0).p.x).toBeCloseTo(3.8);
    expect(push(5.1, 1, 0).p.x).toBeCloseTo(5.2);
  });
  it('legt die Kugel auf die Rampe', () => {
    const r = push(-8, 2, 5);
    expect(r.hit).toBe(true);
    expect(r.n.y).toBeGreaterThan(0.8);
    expect(Math.abs(r.n.z)).toBeGreaterThan(0.3);
    expect(push(r.p.x, r.p.y + 0.001, r.p.z).hit).toBe(false);
  });
});
