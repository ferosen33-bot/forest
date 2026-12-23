import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Decor, MapDef } from '@strike/shared';
import { assetUrl, track } from './assets';
import { loadGltfJson } from './weaponModels';
import { packModel } from './texPack';

/**
 * Bäume: Dattelpalmen (Wüste) und verschneite Tannen (Arktis) aus tools/assets/convert_trees.mjs (Sketchfab, CC BY 4.0).
 * Bäume in der Spielfläche stehen genau auf ihrer Kollisionsbox; weitere stehen als Kulisse hinter der Begrenzung.
 * Ein InstancedMesh je Material, das Laub bewegt sich leicht im Wind (Vertex-Shader).
 */
const KINDS: Partial<Record<Decor['kind'], string[]>> = { palm: ['palm'], pine: ['pine_a', 'pine_b'] };
const SCENERY: Partial<Record<MapDef['theme'], { kind: 'palm' | 'pine'; count: number; from: number; to: number; clump: number }>> = {
  desert: { kind: 'palm', count: 26, from: 4, to: 46, clump: 3 },
  arctic: { kind: 'pine', count: 150, from: 5, to: 85, clump: 6 },
};

interface Tree {
  parts: { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; matrix: THREE.Matrix4 }[];
  height: number;
}
const cache = new Map<string, Promise<Tree>>();
const wind = { value: 0 };

function load(id: string): Promise<Tree> {
  let p = cache.get(id);
  if (p) return p;
  p = track(loadGltfJson(new GLTFLoader(), assetUrl(`props/${id}.gltf.json`)), `props/${id}.gltf.json`).then((gltf) => {
    const parts: Tree['parts'] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (mat.userData.alpha) leaf(mat, String(mat.userData.alpha));
      parts.push({ geometry: m.geometry, material: mat, matrix: m.matrixWorld.clone() });
    });
    packModel(gltf.scene);
    const size = (gltf.parser.json as { asset?: { extras?: { size?: number[] } } }).asset?.extras?.size;
    return { parts, height: size?.[1] ?? 7 };
  });
  cache.set(id, p);
  return p;
}

function leaf(m: THREE.MeshStandardMaterial, alpha: string) {
  const t = new THREE.TextureLoader().load(assetUrl(`props/${alpha}`));
  t.flipY = false;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  m.alphaMap = t;
  m.alphaTest = 0.35;
  m.side = THREE.DoubleSide;
  m.roughness = 0.75;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWind;').replace(
      '#include <project_vertex>',
      `#ifdef USE_INSTANCING
{
  vec3 tp = instanceMatrix[3].xyz;
  float far = length(transformed.xz) * 0.35;
  float ph = tp.x * 0.7 + tp.z * 0.43;
  transformed.x += (sin(uWind * 1.1 + ph) * 0.05 + sin(uWind * 2.7 + ph + position.z * 9.0) * 0.022) * far;
  transformed.y += sin(uWind * 1.7 + ph + position.x * 7.0) * 0.035 * far;
}
#endif
#include <project_vertex>`,
    );
    // Verkleinerte Texturen mitteln feine Blätter unter die Schwelle: Laub würde in der Ferne ausdünnen und an den Kanten blinken
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `vec2 ld = vAlphaMapUv * vec2(textureSize(alphaMap, 0));
float lmip = max(0.0, 0.5 * log2(max(dot(dFdx(ld), dFdx(ld)), dot(dFdy(ld), dFdy(ld))) + 1e-8));
diffuseColor.a *= 1.0 + lmip * 0.25;
#include <alphatest_fragment>`,
    );
    // Laub lässt Licht durch: Rückseiten nicht fast schwarz
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(normal + vec3(0.0, 0.35, 0.0));');
  };
  m.customProgramCacheKey = () => 'treeLeaf2';
}

export interface TreeSpot {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** Kulisse hinter der Begrenzung: wirft keinen Schatten in die Schattenkarte */
  scenery?: boolean;
}

const rnd = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Standorte aller Bäume einer Map; `detail` < 0,5: nur die in der Spielfläche */
export function planTrees(map: MapDef, detail: number, avoid?: { x: number; z: number; r: number } | null): TreeSpot[] {
  const out: TreeSpot[] = [];
  map.decor.forEach((d, i) => {
    const ids = KINDS[d.kind];
    if (!ids) return;
    const id = ids[i % ids.length];
    const h = d.size?.y ?? 7;
    // nur in der Höhe leicht verschieden: Der Stamm soll zur Kollisionsbox passen
    out.push({ id, x: d.pos.x, y: d.pos.y, z: d.pos.z, yaw: rnd(i + 3) * Math.PI * 2, scale: 0.94 + ((h * 10) % 10) * 0.014 });
  });
  const sc = SCENERY[map.theme];
  if (!sc || detail < 0.5) return out;
  const ids = KINDS[sc.kind]!;
  const b = map.bounds;
  const hx = (b.max.x - b.min.x) / 2,
    hz = (b.max.z - b.min.z) / 2,
    cx = (b.min.x + b.max.x) / 2,
    cz = (b.min.z + b.max.z) / 2;
  for (let i = 0; i < sc.count; i++) {
    // kleine Gruppen: Mitglieder teilen sich Richtung und Abstand ungefähr
    const g = Math.floor(i / sc.clump);
    const a = (g + rnd(g + 50)) * ((Math.PI * 2 * sc.clump) / sc.count) + (rnd(i + 900) - 0.5) * 0.16;
    const c = Math.cos(a),
      s = Math.sin(a);
    const edge = Math.min(hx / Math.max(1e-3, Math.abs(c)), hz / Math.max(1e-3, Math.abs(s)));
    const r = edge + sc.from + (rnd(g + 200) * 0.75 + rnd(i + 400) * 0.25) * (sc.to - sc.from);
    const x = cx + c * r,
      z = cz + s * r;
    if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < avoid.r + 3) continue;
    out.push({ id: ids[Math.floor(rnd(i + 70) * ids.length)], x, y: b.min.y > -1 ? b.min.y : -0.3, z, yaw: rnd(i + 11) * Math.PI * 2, scale: 0.85 + rnd(i + 31) * 0.55, scenery: true });
  }
  return out;
}

/** Lädt die nötigen Modelle und stellt die Bäume auf. */
export async function buildTrees(spots: TreeSpot[]): Promise<{ group: THREE.Group; animate: (t: number) => void; dispose: () => void }> {
  const group = new THREE.Group();
  group.name = 'trees';
  const meshes: THREE.InstancedMesh[] = [];
  for (const key of new Set(spots.map((s) => `${s.id} ${s.scenery ? 1 : 0}`))) {
    const [id, sc] = key.split(' ');
    const tree = await load(id);
    const list = spots.filter((s) => s.id === id && !!s.scenery === (sc === '1'));
    const q = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      m = new THREE.Matrix4(),
      tmp = new THREE.Matrix4();
    for (const p of tree.parts) {
      const im = new THREE.InstancedMesh(p.geometry, p.material, list.length);
      list.forEach((s, i) => {
        q.setFromAxisAngle(up, s.yaw);
        m.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(s.scale, s.scale, s.scale));
        im.setMatrixAt(i, tmp.multiplyMatrices(m, p.matrix));
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = sc === '0';
      im.receiveShadow = sc === '0';
      im.name = `trees:${id}`;
      group.add(im);
      meshes.push(im);
    }
  }
  return { group, animate: (t) => void (wind.value = t), dispose: () => meshes.forEach((m) => m.dispose()) };
}
