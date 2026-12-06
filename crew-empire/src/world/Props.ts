// Echte Requisiten aus props.glb (Poly Haven, CC0) als Instanzen: Mülltonnen, Hydranten, Bänke,
// Stromkästen, Pflanzen, Sessel. Jede Requisite wird einmal „gebacken“ (je Material eine Geometrie,
// Fußpunkt bei y = 0, Mitte bei x = z = 0) und dann beliebig oft per InstancedMesh gezeichnet.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { simplifyInPlace } from './Simplify';
import { Models, toFloat } from './Models';

export interface PropPart {
  geo: THREE.BufferGeometry;
  mat: THREE.Material;
}

/** Welche Knoten zu welcher Requisite gehören (manche Dateien enthalten Varianten) */
const PICK: Record<string, { id: string; keep?: (name: string) => boolean }> = {
  trashbag: { id: 'trashbag' },
  trashcan: { id: 'metal_trash_can', keep: (n) => !/rust/.test(n) },
  trashcanRusty: { id: 'metal_trash_can', keep: (n) => /rust/.test(n) },
  bench: { id: 'modular_street_seating', keep: (n) => !/connector|seat_bench|suspended_support_02/.test(n) },
  hydrant: { id: 'fire_hydrant', keep: (n) => !/aged/.test(n) },
  utilityBox: { id: 'utility_box_01' },
  plant: { id: 'potted_plant_02' },
  armchair: { id: 'modern_arm_chair_01' },
  lounge: { id: 'mid_century_lounge_chair' },
  coffeeTable: { id: 'coffee_table_round_01' },
  barStool: { id: 'bar_chair_round_01' },
  planter: { id: 'planter_box_01' },
};
export type PropName = keyof typeof PICK;

const cache = new Map<string, PropPart[] | null>();
const STREET = new Set<string>(['trashbag', 'bench', 'hydrant', 'trashcan', 'trashcanRusty', 'utilityBox']);

/** Geometrie + Material je Teil, oder null, wenn die Modelle nicht geladen sind. */
export function propParts(name: PropName): PropPart[] | null {
  if (cache.has(name)) return cache.get(name)!;
  const pick = PICK[name];
  const holder = Models.props?.scene.getObjectByName('P_' + pick.id);
  if (!holder) return null; // (noch) nicht geladen – später erneut versuchen
  holder.updateWorldMatrix(true, true);
  const inv = holder.matrixWorld.clone().invert();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const m4 = new THREE.Matrix4();
  holder.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    // Name des Knotens direkt unter der Requisite
    let top: THREE.Object3D = mesh;
    while (top.parent && top.parent !== holder) top = top.parent;
    if (pick.keep && !pick.keep(top.name) && !pick.keep(mesh.name)) return;
    const g = toFloat(mesh.geometry).applyMatrix4(m4.multiplyMatrices(inv, mesh.matrixWorld));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    const mat = mesh.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(g);
  });
  const parts: PropPart[] = [];
  const box = new THREE.Box3();
  for (const [mat, list] of byMat) {
    const geo = list.length === 1 ? list[0] : mergeGeometries(list.map((g) => (g.index ? g : g)), false)!;
    // Straßenmöbel stehen hundertfach in der Stadt → deutlich weniger Dreiecke (sieht man aus der Nähe kaum)
    if (STREET.has(name)) simplifyInPlace(geo, 0.3, name === 'trashbag' ? 0.03 : 0.008, false);
    geo.computeBoundingBox();
    box.union(geo.boundingBox!);
    parts.push({ geo, mat });
  }
  const c = box.getCenter(new THREE.Vector3());
  for (const p of parts) {
    p.geo.translate(-c.x, -box.min.y, -c.z);
    p.geo.computeBoundingSphere();
    const m = p.mat as THREE.MeshStandardMaterial;
    m.envMapIntensity = 0.9;
  }
  cache.set(name, parts);
  return parts;
}

/** Größe (Breite x Höhe x Tiefe) einer Requisite */
export function propSize(name: PropName): THREE.Vector3 | null {
  const parts = propParts(name);
  if (!parts) return null;
  const b = new THREE.Box3();
  for (const p of parts) b.union(p.geo.boundingBox!);
  return b.getSize(new THREE.Vector3());
}

/** Fügt alle Instanzen einer Requisite als InstancedMesh(es) hinzu. */
export function addPropInstances(parent: THREE.Object3D, name: PropName, mats: THREE.Matrix4[], cast = true, receive = true): boolean {
  const parts = propParts(name);
  if (!parts || mats.length === 0) return !!parts;
  for (const p of parts) {
    const im = new THREE.InstancedMesh(p.geo, p.mat, mats.length);
    mats.forEach((m, i) => im.setMatrixAt(i, m));
    im.castShadow = cast;
    im.receiveShadow = receive;
    im.computeBoundingSphere();
    im.name = 'prop-' + name;
    parent.add(im);
  }
  return true;
}

/** Einzelnes Objekt (z. B. für Innenräume) */
export function propObject(name: PropName, cast = true): THREE.Group | null {
  const parts = propParts(name);
  if (!parts) return null;
  const g = new THREE.Group();
  for (const p of parts) {
    const m = new THREE.Mesh(p.geo, p.mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
