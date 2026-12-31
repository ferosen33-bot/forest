import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Decor, MapDef } from '@strike/shared';
import { assetTexture, track } from './assets';
import { loadModel } from './packs';
import { packModel } from './texPack';
import { embedImages } from './props';

/**
 * Bäume: Dattelpalmen und Akazien (Wüste), verschneite Tannen (Arktis), Kirschbäume (Neon), Birken (Industrie) aus tools/assets/convert_trees.mjs (Sketchfab, CC BY 4.0).
 * Bäume in der Spielfläche stehen genau auf ihrer Kollisionsbox; weitere stehen als Kulisse hinter der Begrenzung.
 * Ein InstancedMesh je Material, das Laub bewegt sich leicht im Wind (Vertex-Shader).
 */
const KINDS: Partial<Record<Decor['kind'], string[]>> = { palm: ['palm'], pine: ['pine_a', 'pine_b'], sakura: ['sakura'], acacia: ['acacia'], birch: ['birch'], jungletree: ['jungletree'], jacaranda: ['jacaranda'], islandtree: ['islandtree'] };
export const isTree = (k: Decor['kind']) => k in KINDS;
/** Bäume, deren Höhe die Map frei wählt: Höhe im Modell (m) */
const GROWN: Record<string, number> = { jacaranda: 19.5, islandtree: 3.4 };
const SCENERY: Partial<Record<MapDef['theme'], { kind: 'palm' | 'pine' | 'birch'; count: number; from: number; to: number; clump: number }>> = {
  desert: { kind: 'palm', count: 26, from: 4, to: 46, clump: 3 },
  industrial: { kind: 'birch', count: 70, from: 5, to: 60, clump: 5 },
  arctic: { kind: 'pine', count: 150, from: 5, to: 85, clump: 6 },
  garden: { kind: 'birch', count: 150, from: 5, to: 95, clump: 6 },
};

/** Farbabgleich [Rinde, Laub]: Akazienlaub ist im Original fast grau, Birkenrinde in der Sonne überstrahlt */
const TINT: Record<string, [number, number]> = { acacia: [0xd8ccc0, 0xb4c478], birch: [0xb8b6b0, 0xd2dcb4], sakura: [0xffffff, 0xffe6ec], jungletree: [0xc9beb0, 0xc6d6a4] };

interface Tree {
  /** `node`: Name der Pflanze in Dateien mit mehreren (flora) */
  parts: { node: string; geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial; matrix: THREE.Matrix4; /** weniger, größere Wedel für die Ferne */ thin?: THREE.BufferGeometry }[];
  height: number;
}
const cache = new Map<string, Promise<Tree>>();
const wind = { value: 0 };

function load(id: string): Promise<Tree> {
  let p = cache.get(id);
  if (p) return p;
  const loader = new GLTFLoader();
  embedImages(loader);
  p = track(loadModel(loader, `props/${id}.gltf.json`), `props/${id}.gltf.json`).then(async (gltf) => {
    // Alpha-Maske im Puffer der Datei
    const masks = new Map<number, string>();
    for (const m of (gltf.parser.json as { materials?: { extras?: { alphaView?: number } }[] }).materials ?? []) {
      const v = m.extras?.alphaView;
      if (v !== undefined) masks.set(v, URL.createObjectURL(new Blob([(await gltf.parser.getDependency('bufferView', v)) as ArrayBuffer], { type: 'image/jpeg' })));
    }
    const parts: Tree['parts'] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      const mask = masks.get(mat.userData.alphaView as number) ?? (mat.userData.alpha ? `props/${String(mat.userData.alpha)}` : null);
      if (mask && !mat.alphaMap) leaf(mat, mask);
      if (TINT[id]) mat.color.set(TINT[id][mask ? 1 : 0]);
      if (/_bloom$/.test(mat.name)) mat.color.setRGB(1, 0.84, 0.86);
      const top = gltf.scene.children.find((c) => c === o || c.getObjectById(o.id));
      const card = mat.userData.card as number | undefined;
      parts.push({ node: top?.name ?? '', geometry: m.geometry, material: mat, matrix: m.matrixWorld.clone(), thin: card ? thinCards(m.geometry, card) : undefined });
    });
    packModel(gltf.scene, true);
    const size = (gltf.parser.json as { asset?: { extras?: { size?: number[] } } }).asset?.extras?.size;
    return { parts, height: size?.[1] ?? 7 };
  });
  p.catch(() => cache.delete(id)); // auf der nächsten Map noch einmal versuchen
  cache.set(id, p);
  return p;
}

/** Laub für die Ferne: jeder vierte Wedel, dafür größer. `card`: Ecken je Wedel (liegen in der Datei hintereinander) */
export function thinCards(g: THREE.BufferGeometry, card: number, every = 4, grow = 1.85): THREE.BufferGeometry {
  const p = g.getAttribute('position'),
    n = Math.floor(p.count / card),
    take: number[] = [];
  for (let i = 0; i < n; i++) if ((Math.imul(i, 2654435761) >>> 0) % every === 0) take.push(i);
  const out = new THREE.BufferGeometry();
  const pos = new Float32Array(take.length * card * 3);
  take.forEach((c, k) => {
    let x = 0,
      y = 0,
      z = 0;
    for (let j = 0; j < card; j++) (x += p.getX(c * card + j)), (y += p.getY(c * card + j)), (z += p.getZ(c * card + j));
    (x /= card), (y /= card), (z /= card);
    for (let j = 0; j < card; j++) {
      const v = c * card + j;
      pos.set([x + (p.getX(v) - x) * grow, y + (p.getY(v) - y) * grow, z + (p.getZ(v) - z) * grow], (k * card + j) * 3);
    }
  });
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  for (const [name, a] of Object.entries(g.attributes)) {
    if (name === 'position') continue;
    const s = a.itemSize,
      arr = new Float32Array(take.length * card * s);
    take.forEach((c, k) => {
      for (let j = 0; j < card; j++) for (let e = 0; e < s; e++) arr[(k * card + j) * s + e] = a.getComponent(c * card + j, e);
    });
    out.setAttribute(name, new THREE.BufferAttribute(arr, s));
  }
  const idx: number[] = [];
  for (let k = 0; k < take.length; k++) for (let q = 0; q + 3 < card; q += 2) idx.push(k * card + q, k * card + q + 1, k * card + q + 2, k * card + q + 2, k * card + q + 1, k * card + q + 3);
  out.setIndex(idx);
  return out;
}

/** Ab hier (m) steht das dichte Laub */
const DENSE = 42;

/** Gegen die Sonne leuchtet Laub durch – nur dort, wo es nicht selbst im Schatten steht */
const THROUGH = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
{
  float lit = clamp(reflectedLight.directDiffuse.g / max(1e-4, diffuseColor.g * directionalLights[0].color.g * 0.3183 * max(0.1, dot(normal, directionalLights[0].direction))), 0.0, 1.0);
  float through = pow(max(0.0, dot(-geometryViewDir, directionalLights[0].direction)), 2.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.05, 1.1, 0.7) * directionalLights[0].color * through * lit * 0.22;
}
#endif`;

/** Laub aus feinen Fiederblättchen: Verkleinert bliebe davon eine geschlossene Fläche */
const FINE = /jacaranda|fern_|shrub_/;

function leaf(m: THREE.MeshStandardMaterial, url: string) {
  // ohne Maske bleiben die Blätter unsichtbar statt eckig
  const t = url.startsWith('blob:') ? new THREE.TextureLoader().load(url, () => URL.revokeObjectURL(url)) : assetTexture(url, { srgb: false, pack: null, tone: [0, 0, 0] });
  t.flipY = false;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  m.alphaMap = t;
  m.alphaTest = 0.35;
  m.side = THREE.DoubleSide;
  m.roughness = 0.75;
  const fine = FINE.test(m.name) || FINE.test(url);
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
    if (fine) {
      // Fiederblättchen: Aus der Ferne entscheidet ein festes Korn am Blatt, wie viel davon deckt, so bleibt die Krone luftig
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGrain;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = position;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vGrain;\n#ifndef USE_ALPHAHASH\n#define USE_ALPHAHASH\n#define OWN_HASH\n#endif\n${THREE.ShaderChunk.alphahash_pars_fragment}\n#ifdef OWN_HASH\n#undef USE_ALPHAHASH\n#endif`)
        .replace(
          '#include <alphatest_fragment>',
          `vec2 ld = vAlphaMapUv * vec2(textureSize(alphaMap, 0));
float lmip = max(0.0, 0.5 * log2(max(dot(dFdx(ld), dFdx(ld)), dot(dFdy(ld), dFdy(ld))) + 1e-8));
if (diffuseColor.a < mix(0.38, clamp(getAlphaHashThreshold(vGrain), 0.12, 0.92), smoothstep(0.6, 2.6, lmip))) discard;`,
        );
    }
    // Verkleinerte Texturen mitteln feine Blätter unter die Schwelle: Laub würde in der Ferne ausdünnen und an den Kanten blinken
    else sh.fragmentShader = sh.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `vec2 ld = vAlphaMapUv * vec2(textureSize(alphaMap, 0));
float lmip = max(0.0, 0.5 * log2(max(dot(dFdx(ld), dFdx(ld)), dot(dFdy(ld), dFdy(ld))) + 1e-8));
diffuseColor.a *= 1.0 + lmip * 0.25;
#include <alphatest_fragment>`,
    );
    // Laub lässt Licht durch: Rückseiten nicht fast schwarz
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(normal + vec3(0.0, 0.35, 0.0));').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${THROUGH}`);
  };
  m.customProgramCacheKey = () => (fine ? 'treeLeafFine' : 'treeLeaf3');
}

export interface TreeSpot {
  /** Datei, bei mehreren Pflanzen je Datei `Datei/Pflanze` */
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** Kulisse hinter der Begrenzung: wirft keinen Schatten in die Schattenkarte */
  scenery?: boolean;
  /** Neigung nach vorn (Ranken an der Wand, Pflanzen an einer Kante) */
  tilt?: number;
  /** Höhe eigens strecken (Ranken) */
  tall?: number;
  /** Einfärbung (sRGB), wird mit der Textur multipliziert */
  tint?: number | readonly [number, number, number];
  /** Teilgebiet: eigene Netze, damit nicht Sichtbares wegfällt */
  area?: string;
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
    out.push({ id, x: d.pos.x, y: d.pos.y, z: d.pos.z, yaw: rnd(i + 3) * Math.PI * 2, scale: GROWN[id] ? h / GROWN[id] : 0.94 + ((h * 10) % 10) * 0.014 });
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
    // je Himmelsrichtung ein Netz: Was hinter dem Spieler liegt, wird nicht gezeichnet
    const area = `s${Math.floor(((((a % 6.2832) + 6.2832) % 6.2832) / 6.2832) * 6)}`;
    out.push({ id: ids[Math.floor(rnd(i + 70) * ids.length)], area, x, y: b.min.y > -1 ? b.min.y : -0.3, z, yaw: rnd(i + 11) * Math.PI * 2, scale: 0.85 + rnd(i + 31) * 0.55, scenery: true });
  }
  return out;
}

/** Baumscheibe: Einfassung aus vier Steinen, darin Erde (Oberkante 6 cm über dem Boden, ohne Kollision) */
function pitGeometry(): THREE.BufferGeometry {
  const R = 0.72,
    w = 0.12,
    h = 0.06;
  const parts: THREE.BufferGeometry[] = [];
  const add = (sx: number, sy: number, sz: number, x: number, y: number, z: number, c: number) => {
    const g = new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
    const col = new THREE.Color(c);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [col.r, col.g, col.b]).flat(), 3));
    parts.push(g);
  };
  for (const s of [1, -1]) {
    add(R * 2, h, w, 0, h / 2, s * (R - w / 2), 0x8d8a84);
    add(w, h, R * 2 - w * 2, s * (R - w / 2), h / 2, 0, 0x85827c);
  }
  add(R * 2 - w * 2, h * 0.6, R * 2 - w * 2, 0, h * 0.3, 0, 0x33281d);
  return mergeGeometries(parts);
}

/** Lädt die nötigen Modelle und stellt die Bäume auf. */
export async function buildTrees(spots: TreeSpot[]): Promise<{ group: THREE.Group; animate: (t: number) => void; focus: (cam: THREE.Vector3) => void; dispose: () => void }> {
  const group = new THREE.Group();
  group.name = 'trees';
  const meshes: THREE.InstancedMesh[] = [];
  /** Laub in zwei Dichten: nah alle Wedel, fern weniger */
  const lods: { near: THREE.InstancedMesh; far: THREE.InstancedMesh; at: THREE.Vector3[]; m: THREE.Matrix4[]; now: string }[] = [];
  const keyOf = (s: TreeSpot) => `${s.id} ${s.scenery ? 1 : 0} ${s.area ?? ''}`;
  for (const key of new Set(spots.map(keyOf))) {
    const [id, sc] = key.split(' '),
      [file, node] = id.split('/');
    const tree = await load(file);
    const list = spots.filter((s) => keyOf(s) === key);
    const q = new THREE.Quaternion(),
      lean = new THREE.Quaternion(),
      up = new THREE.Vector3(0, 1, 0),
      side = new THREE.Vector3(1, 0, 0),
      m = new THREE.Matrix4(),
      tmp = new THREE.Matrix4();
    for (const p of tree.parts) {
      if (node && p.node !== node) continue;
      const im = new THREE.InstancedMesh(p.geometry, p.material, list.length);
      list.forEach((s, i) => {
        q.setFromAxisAngle(up, s.yaw);
        if (s.tilt) q.multiply(lean.setFromAxisAngle(side, s.tilt));
        m.compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(s.scale, s.scale * (s.tall ?? 1), s.scale));
        im.setMatrixAt(i, tmp.multiplyMatrices(m, p.matrix));
      });
      if (list.some((s) => s.tint !== undefined)) list.forEach((s, i) => im.setColorAt(i, typeof s.tint === 'object' ? new THREE.Color(...s.tint) : new THREE.Color(s.tint ?? 0xffffff)));
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      im.castShadow = sc === '0';
      im.receiveShadow = sc === '0';
      im.name = `trees:${id}`;
      group.add(im);
      meshes.push(im);
      if (!p.thin) continue;
      const far = new THREE.InstancedMesh(p.thin, p.material, list.length);
      far.name = im.name;
      far.castShadow = im.castShadow;
      far.receiveShadow = im.receiveShadow;
      // Die Auswahl wechselt je Standort, die Hülle gilt für alle
      far.boundingSphere = im.boundingSphere!.clone();
      im.frustumCulled = far.frustumCulled = list.length < 3;
      group.add(far);
      meshes.push(far);
      lods.push({ near: im, far, at: list.map((s) => new THREE.Vector3(s.x, s.y, s.z)), m: list.map((_, i) => new THREE.Matrix4().fromArray(im.instanceMatrix.array, i * 16)), now: '' });
    }
  }
  const pits = spots.filter((s) => !s.scenery && (s.id === 'sakura' || s.id === 'acacia'));
  const own: { dispose(): void }[] = [];
  if (pits.length) {
    const g = pitGeometry(),
      m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    const im = new THREE.InstancedMesh(g, m, pits.length);
    pits.forEach((s, i) => im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(s.x, s.y + 0.002, s.z)));
    im.computeBoundingSphere();
    im.receiveShadow = true;
    im.name = 'trees:pit';
    group.add(im);
    meshes.push(im);
    own.push(g, m);
  }
  const focus = (cam: THREE.Vector3) => {
    for (const l of lods) {
      const near = l.at.map((p) => Math.hypot(p.x - cam.x, p.z - cam.z) < DENSE),
        now = near.map(Number).join('');
      if (now === l.now) continue;
      l.now = now;
      for (const [im, want] of [[l.near, true], [l.far, false]] as const) {
        let n = 0;
        l.m.forEach((m, i) => near[i] === want && im.setMatrixAt(n++, m));
        im.count = n;
        im.visible = n > 0;
        im.instanceMatrix.needsUpdate = true;
      }
    }
  };
  focus(new THREE.Vector3(1e6, 0, 0));
  return { group, animate: (t) => void (wind.value = t), focus, dispose: () => [...meshes, ...own].forEach((m) => m.dispose()) };
}
