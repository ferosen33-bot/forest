/** Spiegelung auf nassem Boden: was sie auslässt */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { notMirrored, roofedShare } from '../src/game/render/reflection';

const roof = (x: number) => (x > 0 ? 3 : 0); // rechts ein Dach in 3 m Höhe, links freier Boden
const box = (name: string, x: number, y = 0.5) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
  m.name = name;
  m.position.set(x, y, 0);
  return m;
};

describe('Spiegelung', () => {
  it('lässt Kleinkram und Einrichtung unter Dächern weg, Häuser und Dinge im Freien bleiben', () => {
    const g = new THREE.Group();
    const inside = box('props:sofa', 4),
      outside = box('props:dumpster', -4),
      wall = box('brushes:concrete', 4),
      litter = box('litter_can', -4),
      onRoof = box('static:Material', 4, 4);
    g.add(inside, outside, wall, litter, onRoof);
    expect(notMirrored(g, roof)).toEqual([inside, litter]);
    // nur zur Hälfte überdacht: bleibt
    inside.position.x = 0;
    expect(notMirrored(g, roof)).toEqual([litter]);
  });
  it('zählt bei mehrfach gesetzten Teilen jeden Ort einzeln', () => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), 4);
    [3, 4, 5, -3].forEach((x, i) => im.setMatrixAt(i, new THREE.Matrix4().setPosition(x, 0, 0)));
    expect(roofedShare(im, roof)).toBe(0.75);
  });
});
