import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { assetUrl, track } from './assets';
import { ARM_JOINTS } from './fpanim';
import { loadGltfJson } from './weaponModels';
import { packLater } from './texPack';

/**
 * Arme der Ego-Ansicht (Handschuhe oder bloße Hände, Ärmel in Teamfarbe): Modell und Skelett von bumstrum (CC BY 4.0,
 * siehe CREDITS.md), aufbereitet von tools/assets/convert_fp.py. Bewegt werden sie nur durch gebackene Bewegungen (fpanim.ts).
 */
export type HandsLook = 'raven' | 'aegis' | 'survivor';
const MAPS: Record<HandsLook, 'gloves' | 'bare'> = { raven: 'gloves', aegis: 'gloves', survivor: 'bare' };

let source: THREE.Object3D | null = null;
let loading: Promise<void> | null = null;
let waiting: (() => void)[] = [];

export function initFpHands(scene: THREE.Object3D) {
  source = scene;
  const w = waiting;
  waiting = [];
  for (const cb of w) cb();
}
/** Ruft `cb`, sobald das Modell da ist (lädt es bei Bedarf nach) */
export function onFpHandsReady(cb: () => void) {
  if (source) return cb();
  waiting.push(cb);
  void preloadFpHands();
}
export function preloadFpHands(): Promise<void> {
  const f = 'characters/fphands.gltf.json';
  return (loading ??= track(loadGltfJson(new GLTFLoader(), assetUrl(f)), f)
    .then((g) => {
      // Texturen vorladen (zählen für den Ladebildschirm)
      for (const l of ['raven', 'aegis', 'survivor'] as const) material(l);
      initFpHands(g.scene);
    })
    .catch((e: unknown) => console.warn('Ego-Arme konnten nicht geladen werden', e)));
}

const mats = new Map<HandsLook, THREE.MeshStandardMaterial>();
const texs = new Map<string, THREE.Texture>();
function material(look: HandsLook) {
  let m = mats.get(look);
  if (m) return m;
  const loader = new THREE.TextureLoader();
  const tex = (n: string, srgb: boolean) => {
    const hit = texs.get(n);
    if (hit) return hit;
    let done!: () => void, fail!: (e: unknown) => void;
    void track(new Promise<void>((a, b) => ((done = a), (fail = b))), `characters/${n}`).catch(() => undefined);
    const t = loader.load(assetUrl(`characters/${n}`), () => done(), undefined, fail);
    t.flipY = false;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    packLater(t, n.endsWith('_n.jpg') ? 'normal' : 'color');
    texs.set(n, t);
    return t;
  };
  const orm = tex(`fphands_${MAPS[look]}_orm.jpg`, false);
  m = new THREE.MeshStandardMaterial({
    map: tex(`fphands_${look}.jpg`, true),
    normalMap: tex(`fphands_${MAPS[look]}_n.jpg`, false),
    roughnessMap: orm,
    aoMap: orm,
    roughness: 1,
    metalness: 0,
    // Ärmelöffnung: Innenseite sichtbar
    side: THREE.DoubleSide,
  });
  mats.set(look, m);
  return m;
}

export class FpHands {
  readonly object: THREE.Object3D;
  /** Knochen in der Reihenfolge der gebackenen Bewegungen */
  readonly bones: THREE.Object3D[];

  constructor(look: HandsLook, mat: THREE.Material = material(look)) {
    this.object = cloneSkinned(source!);
    this.object.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.material = mat;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
    });
    this.bones = ARM_JOINTS.map((n) => this.object.getObjectByName(n)!);
  }
}
