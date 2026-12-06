// Vereinfachte Detailstufen (LOD) für weit entfernte Figuren und Requisiten:
// gleiche Punkte, aber nur noch ein Bruchteil der Dreiecke (Meshoptimizer, in three.js enthalten).
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

let ready = false;
MeshoptSimplifier.ready.then(() => { ready = true; }).catch(() => { /* ohne LOD weiter */ });

const cache = new WeakMap<THREE.BufferGeometry, Map<number, THREE.BufferGeometry>>();

/** Neue Indexliste mit etwa `ratio` der Dreiecke, oder null (nicht bereit / nicht indiziert) */
export function simplifiedIndex(geo: THREE.BufferGeometry, ratio: number, error = 0.03, lockBorder = true): Uint32Array | null {
  if (!ready || !geo.index) return null;
  const p = geo.attributes.position;
  const pos = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i); }
  const idx = Uint32Array.from(geo.index.array as ArrayLike<number>);
  const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3);
  try {
    const [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, error, lockBorder ? ['LockBorder'] : []);
    return out.length >= 3 && out.length < idx.length ? out : null;
  } catch {
    return null;
  }
}

/**
 * Zweite Geometrie, die alle Attribute mit `geo` teilt, aber eine vereinfachte Indexliste hat.
 * Für Meshes, die sich eine Geometrie teilen (Figuren): einfach `mesh.geometry` umschalten.
 */
export function lodGeometry(geo: THREE.BufferGeometry, ratio: number, error = 0.03): THREE.BufferGeometry | null {
  let m = cache.get(geo);
  if (m?.has(ratio)) return m.get(ratio)!;
  const idx = simplifiedIndex(geo, ratio, error);
  if (!idx) return null;
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingBox = geo.boundingBox;
  g.boundingSphere = geo.boundingSphere;
  if (!m) { m = new Map(); cache.set(geo, m); }
  m.set(ratio, g);
  return g;
}

/** Geometrie dauerhaft vereinfachen (z. B. sehr detaillierte Requisiten) */
export function simplifyInPlace(geo: THREE.BufferGeometry, ratio: number, error = 0.01, lockBorder = true): void {
  const idx = simplifiedIndex(geo, ratio, error, lockBorder);
  if (idx) geo.setIndex(new THREE.BufferAttribute(idx, 1));
}
