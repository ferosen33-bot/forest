import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { batchMeshes } from '../src/game/render/batch';

const std = (color: number, rough = 0.7) => {
  const m = new THREE.MeshStandardMaterial({ color, roughness: rough });
  m.userData.plain = `${rough}:0`;
  return m;
};
const box = (mat: THREE.Material, x = 0) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  m.position.x = x;
  m.castShadow = m.receiveShadow = true;
  return m;
};
const plain = () => {
  const made: THREE.Material[] = [];
  return { made, get: (r: number, m: number) => (made.push(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: r, metalness: m })), made[made.length - 1]) };
};

describe('Zusammenfassen statischer Deko', () => {
  it('einfarbige Teile verschiedener Farben werden ein Mesh, die Farbe steht in den Eckpunkten', () => {
    const g = new THREE.Group();
    g.add(box(std(0xff0000)), box(std(0x00ff00), 5), box(std(0x0000ff, 0.2), 9));
    const p = plain();
    const r = batchMeshes(g, [...g.children], new Set(), p.get);
    expect([r.before, r.after]).toEqual([3, 2]);
    expect(p.made.length).toBe(1); // andere Rauheit bleibt für sich
    const m = g.children.find((c) => c.name.startsWith('static:')) as THREE.Mesh;
    const pos = m.geometry.getAttribute('position'),
      col = m.geometry.getAttribute('color');
    expect(pos.count).toBe(72);
    for (let i = 0; i < pos.count; i++) expect([col.getX(i), col.getY(i), col.getZ(i)]).toEqual(pos.getX(i) < 2 ? [1, 0, 0] : [0, 1, 0]);
    expect(m.castShadow && m.receiveShadow).toBe(true);
  });

  it('bewegte, durchsichtige und ausgenommene Teile sowie andere Schatteneinstellungen bleiben getrennt', () => {
    const g = new THREE.Group();
    const dyn = box(std(1)),
      door = box(std(1)),
      glass = box(new THREE.MeshStandardMaterial({ transparent: true })),
      noShadow = box(std(1));
    dyn.userData.dynamic = true;
    noShadow.castShadow = false;
    g.add(dyn, door, glass, noShadow, box(std(1)), box(std(2)));
    batchMeshes(g, [...g.children], new Set([door]), plain().get);
    for (const o of [dyn, door, glass, noShadow]) expect(o.parent).toBe(g);
    expect(g.children.length).toBe(5);
  });

  it('gespiegelte Teile zeigen weiter nach außen', () => {
    const g = new THREE.Group();
    const a = box(std(1)),
      b = box(std(2), 5);
    b.scale.x = -1;
    g.add(a, b);
    batchMeshes(g, [...g.children], new Set(), plain().get);
    const geo = (g.children[0] as THREE.Mesh).geometry,
      p = geo.getAttribute('position'),
      n = geo.getAttribute('normal');
    const v = (at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => new THREE.Vector3().fromBufferAttribute(at, i);
    for (let i = 0; i < p.count; i += 3) {
      const face = v(p, i + 1).sub(v(p, i)).cross(v(p, i + 2).sub(v(p, i)));
      expect(face.dot(v(n, i))).toBeGreaterThan(0);
    }
  });

  it('fasst nur die übergebenen Wurzeln zusammen, leere Gruppen verschwinden', () => {
    const g = new THREE.Group(),
      late = new THREE.Group(),
      early = box(std(1));
    late.add(box(std(1)), box(std(3)));
    g.add(early, late);
    batchMeshes(g, [late], new Set(), plain().get);
    expect(early.parent).toBe(g);
    expect(g.children.length).toBe(2);
  });
});
