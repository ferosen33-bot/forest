import * as THREE from 'three';

/**
 * Tiefe der festen Mauern, Böden und Dächer vorab in einem einzigen Zeichenaufruf.
 *
 * Die Map besteht aus wenigen großen Netzen, die three.js nicht nach Entfernung sortieren kann. Jeder Bildpunkt wurde
 * deshalb im Schnitt gut zweimal voll berechnet (Texturen, Licht, Schatten), meist für Wände, die gleich darauf eine
 * nähere Wand überdeckt. Steht die Tiefe schon fest, verwirft die Grafikkarte das Verdeckte ohne Berechnung.
 * Die Tiefe liegt deutlich weiter hinten (polygonOffset), damit das sichtbare Bild immer gewinnt: Grafikkarten runden die
 * beiden Rechenwege verschieden, zu wenig Abstand ließe einzelne Bildpunkte der Wand aufblitzen. Mehr Abstand kostet nur, dass
 * Flächen knapp hinter einer Wand doch berechnet werden.
 */
export function canFill(o: THREE.Object3D): o is THREE.Mesh {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || (mesh as THREE.SkinnedMesh).isSkinnedMesh) return false;
  if (!mesh.name.startsWith('brushes:') && !mesh.name.startsWith('static:')) return false;
  // nur, was sicher immer und lückenlos gezeichnet wird
  if (!mesh.visible || !mesh.castShadow || mesh.userData.dynamic || Array.isArray(mesh.material)) return false;
  const m = mesh.material as THREE.Material;
  // im Wind bewegt: die Tiefe stünde am falschen Platz und risse Löcher in alles dahinter
  if (m.userData.sways) return false;
  return !m.transparent && !m.alphaTest && !m.alphaHash && m.depthWrite && m.depthTest && m.visible && m.colorWrite && m.side !== THREE.BackSide;
}

export function buildDepthFill(root: THREE.Object3D): THREE.Mesh | null {
  root.updateMatrixWorld(true);
  const list: THREE.Mesh[] = [];
  // `moves`: Teile der Ereignisse (zeEvents.ts) stehen gleich woanders
  for (const c of root.children) if (!c.userData.moves) c.traverse((o) => canFill(o) && list.push(o));
  let n = 0;
  for (const m of list) n += (m.geometry.index ?? m.geometry.getAttribute('position')).count;
  if (!n) return null;
  const pos = new Float32Array(n * 3);
  const v = new THREE.Vector3(),
    inv = root.matrixWorld.clone().invert(),
    mat = new THREE.Matrix4();
  let k = 0;
  for (const m of list) {
    const p = m.geometry.getAttribute('position'),
      idx = m.geometry.index;
    const count = (idx ?? p).count;
    mat.multiplyMatrices(inv, m.matrixWorld);
    const flip = mat.determinant() < 0;
    for (let i = 0; i < count; i++) {
      // gespiegelte Teile: Umlaufsinn umdrehen, sonst zählte ihre Rückseite
      const j = flip && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i;
      v.fromBufferAttribute(p, idx ? idx.getX(j) : j).applyMatrix4(mat);
      v.toArray(pos, k);
      k += 3;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ name: 'depthFill', colorWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 48 }));
  mesh.name = 'depthFill';
  mesh.renderOrder = -1000; // vor allem anderen
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.raycast = () => {};
  return mesh;
}
