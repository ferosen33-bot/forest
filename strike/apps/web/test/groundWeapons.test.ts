import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CollisionWorld, getMap, WEAPON_INDEX, type DropSnap } from '@strike/shared';
import { GroundWeapons } from '../src/game/render/groundWeapons';

vi.mock('../src/game/render/weaponModels', () => ({
  // 5 cm dick, Mitte absichtlich daneben
  buildWeaponModel: () => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.8));
    m.position.set(0, 0.1, -0.2);
    g.add(m);
    g.userData.glb = true;
    return g;
  },
}));

const world = new CollisionWorld(getMap('dustfront'));
const floor = world.supportHeight(-2, 14, 0.3, -1, 1);
const row = (id: number, y: number, z = 14): DropSnap => [id, WEAPON_INDEX.ak, -200, Math.round((floor + y) * 100), z * 100, 90];

describe('Darstellung der Waffen am Boden', () => {
  it('erscheint erst zum dargestellten Zeitpunkt, liegt flach auf dem Boden und verschwindet wieder', () => {
    const scene = new THREE.Scene();
    const g = new GroundWeapons(scene, world);
    g.sync([row(1, 1.2, 14)], 100);
    g.sync([row(1, 0.6, 13)], 110);
    for (let t = 120; t < 200; t += 2) g.sync([row(1, 0.07, 12)], t);
    g.update(1 / 60, 95);
    expect(scene.children[0].visible).toBe(false);
    expect([...g.current()]).toHaveLength(0);
    g.update(1 / 60, 105);
    expect(scene.children[0].visible).toBe(true);
    expect(scene.children[0].position.z).toBeCloseTo(13.5, 2);
    for (let i = 0; i < 90; i++) g.update(1 / 60, 125 + i / 2);
    scene.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(scene.children[0]);
    expect(b.max.y - b.min.y).toBeLessThan(0.06);
    expect(b.min.y).toBeGreaterThan(floor - 0.02);
    expect(b.min.y).toBeLessThan(floor + 0.02);
    expect([...g.current()].map((i) => i.weapon)).toEqual(['ak']);
    g.sync(undefined, 200);
    expect([...g.current()]).toHaveLength(0);
    g.update(1 / 60, 190);
    expect(g.count).toBe(1);
    g.update(1 / 60, 201);
    expect(g.count).toBe(0);
    expect(scene.children).toHaveLength(0);
  });
});
