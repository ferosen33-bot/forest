import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { grainOf } from './surfaceDetail';

/** Gespiegelte Teile: Dreiecke umdrehen, sonst zeigen sie nach dem Zusammenfassen ihre Rückseite */
function flipWinding(g: THREE.BufferGeometry) {
  for (const a of Object.values(g.attributes) as THREE.BufferAttribute[]) {
    const n = a.itemSize,
      v = a.array;
    for (let i = 0; i + 3 * n <= v.length; i += 3 * n)
      for (let k = 0; k < n; k++) [v[i + n + k], v[i + 2 * n + k]] = [v[i + 2 * n + k], v[i + n + k]];
  }
}

/**
 * Fasst alle statischen Meshes unter `roots` (Deko, Container-Details, Hintergrund) mit gleichem Material zu je einem
 * Mesh zusammen: aus Hunderten Draw Calls (plus Schatten-Pass) werden wenige. Einfarbige Materialien
 * (`userData.plain` = „Rauheit:Metall“) teilen sich ein Material, ihre Farbe wandert in die Eckpunkte.
 * Ausgenommen: `skip` (Türen, bewegt), animierte Teile (`userData.dynamic`), transparente Materialien (Sortierung),
 * Instanzen und bereits zusammengefasste Brush-Meshes.
 */
export function batchMeshes(group: THREE.Object3D, roots: THREE.Object3D[], skip: ReadonlySet<THREE.Object3D>, plainMat: (rough: number, metal: number) => THREE.Material) {
  group.updateMatrixWorld(true);
  const groups = new Map<string, THREE.Mesh[]>();
  const geometries: THREE.BufferGeometry[] = [];
  let before = 0,
    after = 0;
  const visit = (o: THREE.Object3D) => {
    if (o.userData.dynamic || skip.has(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !m.name.startsWith('brushes:')) {
      before++;
      after++;
      const mat = m.material as THREE.Material;
      if (!Array.isArray(m.material) && !mat.transparent && m.geometry.getAttribute('position')) {
        const key = `${mat.userData.plain ?? mat.uuid}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}`;
        const l = groups.get(key);
        if (l) l.push(m);
        else groups.set(key, [m]);
      }
    }
    for (const c of o.children) visit(c);
  };
  for (const c of roots) visit(c);
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const plain: string | undefined = (list[0].material as THREE.Material).userData.plain;
    const mat = plain ? plainMat(...(plain.split(':').map(Number) as [number, number])) : (list[0].material as THREE.Material);
    const needColor = mat.vertexColors;
    const geos = list.map((m) => {
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      const n = g.getAttribute('position').count;
      if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
      if (plain) {
        const c = (m.material as THREE.MeshStandardMaterial).color,
          col = new Float32Array(n * 3);
        for (let i = 0; i < n * 3; i += 3) c.toArray(col, i);
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      } else if (needColor && !g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      if (!needColor && g.getAttribute('color')) g.deleteAttribute('color');
      g.morphAttributes = {};
      g.clearGroups();
      g.applyMatrix4(m.matrixWorld);
      if (m.matrixWorld.determinant() < 0) flipWinding(g);
      if (plain) grainOf(g);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = `static:${mat.name || mat.type}`;
    mesh.castShadow = list[0].castShadow;
    mesh.receiveShadow = list[0].receiveShadow;
    mesh.matrixAutoUpdate = false;
    for (const m of list) m.removeFromParent();
    group.add(mesh);
    geometries.push(merged);
    after -= list.length - 1;
  }
  // leer gewordene Gruppen entfernen
  const prune = (o: THREE.Object3D): boolean => {
    for (const c of [...o.children]) if (prune(c)) c.removeFromParent();
    return o.type === 'Group' && o.children.length === 0 && o !== group;
  };
  prune(group);
  return { before, after, geometries };
}
