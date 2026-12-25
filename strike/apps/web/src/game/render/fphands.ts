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
export type HandsLook = 'raven' | 'aegis' | 'survivor' | 'survivor2' | 'survivor3' | 'survivor4';
/**
 * Hände und Ärmel der übrigen Überlebenden passend zu ihrer Figur: Textur eines Teams, Handschuh und Ärmel im Shader
 * umgefärbt (Faktoren auf die Grundfarbe, linear). Im Bild liegt der Handschuh über, der Ärmel unter der Trennlinie.
 */
const SPLIT = 0.47;
const DYED: Partial<Record<HandsLook, { from: 'raven' | 'aegis'; glove: [number, number, number]; sleeve: [number, number, number] }>> = {
  survivor2: { from: 'aegis', glove: [2.9, 2.35, 0.55], sleeve: [0.6, 0.5, 0.42] },
  survivor3: { from: 'raven', glove: [1.7, 0.85, 0.4], sleeve: [0.44, 0.42, 0.42] },
  survivor4: { from: 'raven', glove: [1.05, 0.6, 0.42], sleeve: [0.4, 0.2, 0.19] },
};
const kindOf = (look: HandsLook) => (look === 'survivor' ? 'bare' : 'gloves');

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
  const dye = DYED[look], kind = kindOf(look);
  const orm = tex(`fphands_${kind}_orm.jpg`, false);
  m = new THREE.MeshStandardMaterial({
    map: tex(`fphands_${dye?.from ?? look}.jpg`, true),
    normalMap: tex(`fphands_${kind}_n.jpg`, false),
    roughnessMap: orm,
    aoMap: orm,
    roughness: 1,
    metalness: 0,
    // Ärmelöffnung: Innenseite sichtbar
    side: THREE.DoubleSide,
  });
  if (dye) {
    m.onBeforeCompile = (s) => {
      s.uniforms.uGlove = { value: new THREE.Vector3(...dye.glove) };
      s.uniforms.uSleeve = { value: new THREE.Vector3(...dye.sleeve) };
      s.fragmentShader = `uniform vec3 uGlove, uSleeve;\n${s.fragmentShader}`.replace(
        '#include <map_fragment>',
        `#include <map_fragment>\ndiffuseColor.rgb *= mix(uGlove, uSleeve, smoothstep(${SPLIT - 0.01}, ${SPLIT + 0.01}, vMapUv.y));`,
      );
    };
    m.customProgramCacheKey = () => 'fphands-dyed';
  }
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
