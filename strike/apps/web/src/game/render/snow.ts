import * as THREE from 'three';
import { hash32 } from '@strike/shared';
import { matScale } from './textures';

const rnd = (a: number, b: number, c: number) => (hash32(a, b, c) % 1000) / 1000;

/** Weiches Rauschen (−1…1) aus einer Handvoll Sinuswellen, je Haufen verschoben */
const wave = (x: number, z: number, s: number) => (Math.sin(x * 2.3 + s) + Math.sin(z * 2.9 - s * 1.7) + 0.6 * Math.sin((x + z) * 4.7 + s * 0.6) + 0.4 * Math.sin((x - z) * 7.9 + s)) / 3;

/** Macht aus einer Geometrie eine für das Schnee-Material der Böden (UV in Weltmaß, Vertexfarbe, Bauteilhöhe) */
export function snowAttributes(g: THREE.BufferGeometry, offset = new THREE.Vector3()) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const s = matScale('snow');
  const uv = new Float32Array(p.count * 2),
    col = new Float32Array(p.count * 3).fill(1);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = (p.getX(i) + offset.x) / s;
    uv[i * 2 + 1] = (p.getZ(i) + offset.z + p.getY(i) * 0.7) / s;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('wext', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}

/**
 * Zusammengeschobener Schneehaufen: füllt die Kollisionsbox `size` (Mitte unten im Ursprung) bis auf abgerundete
 * Kanten aus; am Fuß läuft er bis 20 cm weiter aus (unter Knöchelhöhe, keine Scheindeckung).
 */
export function snowPile(size: { x: number; y: number; z: number }, seed: number, offset: THREE.Vector3): THREE.BufferGeometry {
  const nu = Math.max(10, Math.round(size.x / 0.22)),
    nv = Math.max(8, Math.round(size.z / 0.22));
  const foot = 0.2;
  const ex = 1 + foot / (size.x / 2),
    ez = 1 + foot / (size.z / 2);
  const pos: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      // Raster zum Rand hin verdichtet, dort ist die Flanke steil
      const u = Math.sin(((i / nu) * 2 - 1) * (Math.PI / 2)),
        v = Math.sin(((j / nv) * 2 - 1) * (Math.PI / 2));
      const x = u * ex,
        z = v * ez;
      const rim = i === 0 || j === 0 || i === nu || j === nv;
      const r = Math.pow(Math.abs(x) ** 5 + Math.abs(z) ** 5, 1 / 5);
      const n = wave(x * size.x, z * size.z, seed % 17);
      const lump = rnd(seed, i, j) * 0.035;
      let h = r < 1 ? size.y * Math.pow(1 - r ** 6, 0.42) * (0.95 + 0.05 * n) - lump : 0;
      if (r >= 0.985) h = Math.max(h, 0.09 * Math.max(0, 1 - (r - 0.985) / 0.25) + 0.01);
      pos.push((x * size.x) / 2 + (rim ? 0.06 * n : 0), rim ? -0.01 : Math.min(size.y, Math.max(0, h)), (z * size.z) / 2 + (rim ? 0.06 * n : 0));
    }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j,
        b = a + nv + 1;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return snowAttributes(g, offset);
}
