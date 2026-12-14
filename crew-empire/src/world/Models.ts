// Echte 3D-Modelle (GLB) – werden einmal beim Start geladen, danach synchron benutzt.
//  - Figuren: Quaternius „Universal Base Characters“ (Mann/Frau, Skelett) + Frisuren
//  - Animationen: Quaternius „Universal Animation Library 1+2“ (gleiches Skelett)
//  - Autos: Daniel Zhabotinsky (Sketchfab, CC BY 4.0) – Namensnennung im Startbildschirm und in CREDITS.md
//  - Requisiten: Poly Haven (Mülltonne, Hydrant, Bank, Pflanze, Sessel …)
//  - Waffen: Poly Haven (Pistole, Baseballschläger) + Quaternius „Ultimate Gun Pack“
// Alles CC0. Schlägt das Laden fehl, bleiben die prozeduralen Modelle im Einsatz.
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type BodyType = 'm' | 'f';

/** Vorverarbeitete Daten je Körper (einmal berechnet, von allen Figuren geteilt). */
export interface BodyAsset {
  gltf: GLTF;
  /** Kopf-Box im Figurenraum (für Mützen, Brillen, Bart) */
  head: THREE.Box3;
  /** Schädel (Kopf oberhalb der Augen) im Figurenraum – daran werden die Frisuren angepasst */
  skull: THREE.Box3;
  /** Augenhöhe/-mitte im Figurenraum */
  eyes: THREE.Vector3;
  /** Weltmatrix des Kopfknochens in Ruhelage */
  headRest: THREE.Matrix4;
  /** Animationen, Becken-Höhe an den Körper angepasst */
  clips: Map<string, THREE.AnimationClip>;
  /** Skalierung Mesh-Raum → Meter (Meshopt-Quantisierung) */
  meshScale: number;
  /** Füße (für Schuhe): Knochenname, Box im Figurenraum, Ruhe-Weltmatrix des Knochens */
  feet: { bone: string; box: THREE.Box3; rest: THREE.Matrix4 }[];
  /** Kleidungsgrenzen im Figurenraum (T-Pose): Taille, Halsansatz, Knöchel, Knie (y) */
  lines: { waist: number; neck: number; ankle: number; knee: number; shoulder: number; elbow: number; wrist: number };
  /** mittlere Hautfarbe der Textur (linear) – Bezug für die Hautton-Umfärbung */
  skinRef: THREE.Color;
  /** Lippen in der Textur: UV-Mitte und Halbachsen */
  lipUv: THREE.Vector4;
}

export interface HairAsset {
  geo: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  native: BodyType;
}

export const Models = {
  ready: false,
  bodies: {} as Partial<Record<BodyType, BodyAsset>>,
  hair: new Map<string, HairAsset>(),
  cars: null as GLTF | null,
  props: null as GLTF | null,
  /** Waffen: je Waffe ein Knoten (Name = Waffen-ID), Ursprung = Griff, Kind `<id>_muzzle` = Mündung */
  weapons: null as GLTF | null,
  /** Bäume, Büsche, Felsen fürs Land (Poly Haven, CC0): je Art ein Knoten `N_<art>` */
  nature: null as GLTF | null,
};

// Requisiten (Bänke, Mülltonnen, Möbel) sind nicht zum Start nötig → werden danach im Hintergrund geladen
const FILES = ['char_m', 'char_f', 'hair', 'anims', 'cars'] as const;
// ungefähre Größen in Bytes (für den Ladebalken, falls der Server keine Länge schickt)
const SIZE: Record<(typeof FILES)[number], number> = { char_m: 396e3, char_f: 404e3, hair: 757e3, anims: 568e3, cars: 250e3 };

const base = `${import.meta.env.BASE_URL}assets/models/`;
let urlMap: Promise<Record<string, string>> | null = null;
/** Optional: models.json bildet Dateinamen auf andere Adressen ab (z. B. wenn ein Hoster keine .glb ausliefert) */
function urls(): Promise<Record<string, string>> {
  urlMap ??= fetch(base + 'models.json')
    .then((r) => (r.ok && (r.headers.get('content-type') ?? '').includes('json') ? r.json() : {}))
    .catch(() => ({}));
  return urlMap;
}
function loader(): GLTFLoader {
  const l = new GLTFLoader();
  l.setMeshoptDecoder(MeshoptDecoder);
  return l;
}

let propsPromise: Promise<boolean> | null = null;
/** Requisiten nachladen (einmalig). true = geladen. */
export function loadProps(): Promise<boolean> {
  propsPromise ??= (async () => {
    try {
      const map = await urls();
      Models.props = await loader().loadAsync(typeof map.props === 'string' ? map.props : base + 'props.glb');
      return true;
    } catch (err) {
      console.warn('Requisiten konnten nicht geladen werden.', err);
      return false;
    }
  })();
  return propsPromise;
}

let naturePromise: Promise<boolean> | null = null;
/** Natur-Modelle fürs Land nachladen (einmalig). true = geladen. */
export function loadNature(): Promise<boolean> {
  naturePromise ??= (async () => {
    try {
      const map = await urls();
      Models.nature = await loader().loadAsync(typeof map.nature === 'string' ? map.nature : base + 'nature.glb');
      return true;
    } catch (err) {
      console.warn('Natur-Modelle konnten nicht geladen werden.', err);
      return false;
    }
  })();
  return naturePromise;
}

/** Lädt Figuren, Animationen und Autos. `onProgress` bekommt 0..1. Gibt false zurück, wenn etwas fehlte. */
export async function loadModels(onProgress?: (f: number) => void): Promise<boolean> {
  const map = await urls();
  const urlOf = (name: string) => (typeof map[name] === 'string' ? map[name] : base + name + '.glb');
  const done: Record<string, number> = {};
  const l = loader();
  const total = Object.values(SIZE).reduce((a, b) => a + b, 0);
  const report = () => onProgress?.(Math.min(1, Object.values(done).reduce((a, b) => a + b, 0) / total));
  // Waffen laden parallel; fehlen sie, bleiben die einfachen Waffenmodelle
  const weapons = l.loadAsync(urlOf('weapons')).then((g) => { Models.weapons = g; }, (err) => console.warn('Waffenmodelle fehlen.', err));
  try {
    const [m, f, hair, anims, cars] = await Promise.all(FILES.map((name) => l.loadAsync(urlOf(name), (e) => {
      done[name] = e.lengthComputable ? (e.loaded / e.total) * SIZE[name] : Math.min(e.loaded, SIZE[name]);
      report();
    })));
    const clips = anims.animations;
    const animPelvis = anims.scene.getObjectByName('pelvis');
    Models.bodies.m = prepareBody(m, clips, animPelvis);
    Models.bodies.f = prepareBody(f, clips, animPelvis);
    prepareHair(hair);
    Models.cars = cars;
    await weapons;
    Models.ready = true;
    return true;
  } catch (err) {
    console.warn('3D-Modelle konnten nicht geladen werden – nutze einfache Modelle.', err);
    return false;
  }
}

function prepareBody(gltf: GLTF, clips: THREE.AnimationClip[], animPelvis: THREE.Object3D | undefined): BodyAsset {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const body = findSkinned(scene, (m) => !/eye/i.test(m.name) && m.geometry.attributes.position.count > 3000)!;
  const headBone = scene.getObjectByName('Head')!;

  // Kleidungsmasken aus Knochengewichten + Höhe berechnen
  const g = body.geometry;
  const pos = g.attributes.position;
  const si = g.attributes.skinIndex;
  const sw = g.attributes.skinWeight;
  const names = body.skeleton.bones.map((b) => b.name);
  const group = (n: string): string => {
    if (/^(spine|clavicle)/.test(n)) return 'torso';
    if (/^upperarm/.test(n)) return 'uarm';
    if (/^lowerarm/.test(n)) return 'farm';
    if (/^(hand|thumb|index|middle|ring|pinky)/.test(n)) return 'hand';
    if (/^pelvis/.test(n)) return 'pelvis';
    if (/^thigh/.test(n)) return 'thigh';
    if (/^calf/.test(n)) return 'calf';
    if (/^(foot|ball)/.test(n)) return 'foot';
    if (/^(Head|neck)/i.test(n)) return 'head';
    return 'other';
  };
  const groups = names.map(group);
  const v = new THREE.Vector3();
  const head = new THREE.Box3();
  // Ruhelage im Figurenraum: Skinning anwenden (Quantisierung steckt in den Bind-Matrizen)
  const rest = restPositions(body);
  const ys = new Float32Array(pos.count);
  const restBox = new THREE.Box3();
  const rawBox = new THREE.Box3();
  for (let i = 0; i < pos.count; i++) {
    ys[i] = rest[i * 3 + 1];
    restBox.expandByPoint(v.fromArray(rest, i * 3));
    rawBox.expandByPoint(v.fromBufferAttribute(pos, i));
  }
  const height = restBox.max.y;
  const meshScale = restBox.getSize(new THREE.Vector3()).length() / rawBox.getSize(new THREE.Vector3()).length();
  const waist = height * 0.545;
  const ankle = height * 0.055;
  const cloth = new Float32Array(pos.count * 4);
  const shoe = new Float32Array(pos.count);
  const w: Record<string, number> = {};
  const footBox = { l: new THREE.Box3(), r: new THREE.Box3() };
  for (let i = 0; i < pos.count; i++) {
    for (const k of ['torso', 'uarm', 'farm', 'hand', 'pelvis', 'thigh', 'calf', 'foot', 'head', 'other']) w[k] = 0;
    for (let k = 0; k < 4; k++) w[groups[si.getComponent(i, k)]] += sw.getComponent(i, k);
    const y = ys[i];
    const above = THREE.MathUtils.smoothstep(y, waist - 0.012, waist + 0.012);
    const trunk = w.torso + w.pelvis;
    // Oberteil: Rumpf oberhalb der Taille + Oberarme; Ärmel: Unterarme
    let top = trunk * above + w.uarm;
    // kurzer Kragen: Halsansatz bleibt Haut
    if (w.head > 0.35) top = 0;
    const sleeve = w.farm;
    const pants = trunk * (1 - above) + w.thigh;
    let calf = w.calf;
    let sh = w.foot;
    if (y < ankle) { sh = Math.max(sh, 1); calf = 0; }
    cloth[i * 4] = Math.min(1, top);
    cloth[i * 4 + 1] = Math.min(1, sleeve);
    cloth[i * 4 + 2] = Math.min(1, pants);
    cloth[i * 4 + 3] = Math.min(1, calf);
    shoe[i] = Math.min(1, sh);
    if (w.head > 0.6) head.expandByPoint(v.fromArray(rest, i * 3));
    if (w.foot > 0.5 || y < ankle) {
      let best = 0, bi = 0;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > best) { best = sw.getComponent(i, k); bi = si.getComponent(i, k); }
      footBox[names[bi].endsWith('_l') ? 'l' : 'r'].expandByPoint(v.fromArray(rest, i * 3));
    }
  }
  g.setAttribute('cloth', new THREE.BufferAttribute(cloth, 4));
  g.setAttribute('shoe', new THREE.BufferAttribute(shoe, 1));
  // Ruhelage je Vertex (Meter, T-Pose) → der Shader zieht damit pixelgenaue Kleidungsgrenzen
  g.setAttribute('rest', new THREE.BufferAttribute(rest, 3));
  const bx = (n: string) => Math.abs(new THREE.Vector3().setFromMatrixPosition(scene.getObjectByName(n)!.matrixWorld).x);
  const skull = new THREE.Box3();
  const skullY = head.min.y + (head.max.y - head.min.y) * 0.6;
  for (let i = 0; i < pos.count; i++) {
    if (ys[i] <= skullY) continue;
    let hw = 0;
    for (let k = 0; k < 4; k++) if (groups[si.getComponent(i, k)] === 'head') hw += sw.getComponent(i, k);
    if (hw > 0.6) skull.expandByPoint(v.fromArray(rest, i * 3));
  }
  const lines = {
    waist, neck: head.min.y - 0.035, ankle: height * 0.062, knee: height * 0.285,
    shoulder: bx('upperarm_l'), elbow: bx('lowerarm_l'), wrist: bx('hand_l') - 0.012,
  };
  // Hüllkugel großzügig (Animationen, Umfallen): im Mesh-Raum
  const c = rawBox.getCenter(new THREE.Vector3());
  g.boundingSphere = new THREE.Sphere(c, rawBox.getSize(new THREE.Vector3()).length() * 0.75);

  const eyesMesh = findSkinned(scene, (m) => /eye/i.test(m.name) && !/brow/i.test(m.name));
  const eyes = new THREE.Vector3(0, head.min.y + (head.max.y - head.min.y) * 0.55, head.max.z);
  if (eyesMesh) new THREE.Box3().setFromArray(restPositions(eyesMesh)).getCenter(eyes);

  // Becken-Verschiebung der Animationen auf die Körpergröße umrechnen
  const pelvis = scene.getObjectByName('pelvis');
  const ratio = pelvis && animPelvis ? pelvis.position.length() / Math.max(1e-4, animPelvis.position.length()) : 1;
  const map = new Map<string, THREE.AnimationClip>();
  for (const c of clips) {
    const clip = c.clone();
    for (const t of clip.tracks) {
      if (t.name === 'pelvis.position' && Math.abs(ratio - 1) > 0.005) for (let i = 0; i < t.values.length; i++) t.values[i] *= ratio;
    }
    // Root-Bewegung entfernen: der Spieler bewegt die Figur, nicht die Animation
    clip.tracks = clip.tracks.filter((t) => t.name !== 'root.position' && t.name !== 'root.quaternion');
    map.set(clip.name, clip);
  }

  body.castShadow = true;
  body.receiveShadow = true;
  const feet = (['l', 'r'] as const).map((side) => ({ bone: `foot_${side}`, box: footBox[side], rest: scene.getObjectByName(`foot_${side}`)!.matrixWorld.clone() }));
  const ud = body.userData as { skinRef?: number[]; lipUv?: number[] };
  const skinRef = ud.skinRef ? new THREE.Color().fromArray(ud.skinRef) : new THREE.Color(0.395, 0.178, 0.08);
  const lipUv = ud.lipUv ? new THREE.Vector4().fromArray(ud.lipUv) : new THREE.Vector4(0.186, 0.264, 0.036, 0.017);
  return { gltf, head, skull, eyes, headRest: headBone.matrixWorld.clone(), clips: map, meshScale, feet, lines, skinRef, lipUv };
}

/** Vertex-Positionen eines SkinnedMesh in Ruhelage, im Raum der Szene */
function restPositions(mesh: THREE.SkinnedMesh): Float32Array {
  const pos = mesh.geometry.attributes.position;
  const out = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    v.toArray(out, i * 3);
  }
  return out;
}

function findSkinned(root: THREE.Object3D, pred: (m: THREE.SkinnedMesh) => boolean): THREE.SkinnedMesh | undefined {
  let out: THREE.SkinnedMesh | undefined;
  root.traverse((o) => {
    if (!out && (o as THREE.SkinnedMesh).isSkinnedMesh && pred(o as THREE.SkinnedMesh)) out = o as THREE.SkinnedMesh;
  });
  return out;
}

const NATIVE: Record<string, BodyType> = {
  Hair_Buzzed: 'm', Hair_Beard: 'm', Eyebrows_Regular: 'm', HairMH_short02_m: 'm', HairMH_afro01_m: 'm',
  Hair_BuzzedFemale: 'f', Eyebrows_Female: 'f', HairMH_short03_f: 'f', HairMH_long01_f: 'f', HairMH_ponytail01_f: 'f', HairMH_bob02_f: 'f',
};

function prepareHair(gltf: GLTF): void {
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    // Name des obersten Knotens unter der Szene (z. B. Hair_Long)
    let top: THREE.Object3D = mesh;
    while (top.parent && top.parent !== gltf.scene) top = top.parent;
    const name = top.name;
    if (!NATIVE[name]) return;
    const geo = toFloat(mesh.geometry).applyMatrix4(mesh.matrixWorld);
    geo.computeBoundingBox();
    Models.hair.set(name, { geo, material: mesh.material as THREE.MeshStandardMaterial, native: NATIVE[name] });
  });
}

/** Quantisierte Attribute (Int16/Uint16) in Float32 umwandeln, damit Matrizen angewendet werden können. */
export function toFloat(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    const attr = a as THREE.BufferAttribute;
    if (attr.array instanceof Float32Array && !(attr as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
      g.setAttribute(name, attr.clone());
      continue;
    }
    const out = new Float32Array(attr.count * attr.itemSize);
    for (let i = 0; i < attr.count; i++) for (let k = 0; k < attr.itemSize; k++) out[i * attr.itemSize + k] = attr.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, attr.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  for (const gr of src.groups) g.addGroup(gr.start, gr.count, gr.materialIndex);
  return g;
}
