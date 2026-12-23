import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Ausgeworfene Hülsen (Ego-Ansicht): Messinghülse und Schrotpatrone */
export const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 1 });
let small: THREE.BufferGeometry | null = null;
export const casingGeo = () => (small ??= new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 10));

const turned = (pts: [number, number][], hex: number) => {
  const g = new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), 16).rotateX(-Math.PI / 2);
  const c = new THREE.Color(hex), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
let big: THREE.BufferGeometry | null = null;
export const shell = {
  /** Länge 1, Boden nach +Z */
  geo: () =>
    (big ??= mergeGeometries([
      turned([[0, -0.5], [0.165, -0.5], [0.165, -0.47], [0.148, -0.46], [0.148, -0.24]], 0xc9a24a),
      turned([[0.146, -0.24], [0.146, 0.44], [0.11, 0.5], [0.04, 0.46], [0, 0.45]], 0xa8261e),
    ])),
  mat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 }),
  /** Meter */
  len: 0.058,
};
