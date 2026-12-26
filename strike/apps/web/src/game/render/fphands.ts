import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { assetUrl, track } from './assets';
import { ARM_JOINTS } from './fpanim';
import { loadModel } from './packs';
import { loadWear, paintWear, type WearPaint } from './paints';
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
  return (loading ??= track(loadModel(new GLTFLoader(), f), f)
    .then((g) => {
      // Texturen vorladen (zählen für den Ladebildschirm)
      for (const l of ['raven', 'aegis', 'survivor'] as const) material(l);
      initFpHands(g.scene);
    })
    .catch((e: unknown) => console.warn('Ego-Arme konnten nicht geladen werden', e)));
}

const mats = new Map<string, THREE.MeshStandardMaterial>();
const texs = new Map<string, THREE.Texture>();
/** `wear`: Lacke von Handschuhen und Ärmeln; über bloßen Händen steckt dann ein Handschuh */
function material(look: HandsLook, wear?: WearPaint) {
  if (look === 'survivor' && wear?.glove) look = 'survivor3';
  if (wear) void loadWear(wear);
  const key = `${look}:${wear?.glove ?? ''}:${wear?.outfit ?? ''}`;
  let m = mats.get(key);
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
  if (dye || wear) {
    m.onBeforeCompile = (s) => {
      if (wear) {
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWearP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWearP = position;');
        paintWear(s, wear, 'vWearP', `mix(vec2(1.0, 0.0), vec2(0.0, 1.0), smoothstep(${SPLIT - 0.004}, ${SPLIT + 0.004}, vMapUv.y))`, 0.01, [0.09, 0.09]);
        s.fragmentShader = `varying vec3 vWearP;\n${s.fragmentShader}`;
      }
      if (!dye) return;
      s.uniforms.uGlove = { value: new THREE.Vector3(...dye.glove) };
      s.uniforms.uSleeve = { value: new THREE.Vector3(...dye.sleeve) };
      s.fragmentShader = `uniform vec3 uGlove, uSleeve;\n${s.fragmentShader}`.replace(
        '#include <map_fragment>',
        `#include <map_fragment>\ndiffuseColor.rgb *= mix(uGlove, uSleeve, smoothstep(${SPLIT - 0.01}, ${SPLIT + 0.01}, vMapUv.y));`,
      );
    };
    m.customProgramCacheKey = () => `fphands${dye ? '-dyed' : ''}${wear ? '-wear' : ''}`;
  }
  mats.set(key, m);
  return m;
}

/**
 * Handschuhe als Paar ohne Arme, Handrücken nach vorn (+Z), Finger nach oben: das Modell in seiner Ruhehaltung ohne
 * die Ärmel. Erst nach `onFpHandsReady` benutzen.
 */
export function buildGloves(wear: WearPaint | null): { root: THREE.Group; dispose: () => void } {
  let body!: THREE.SkinnedMesh;
  source!.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && (body = o as THREE.SkinnedMesh));
  const pos = body.geometry.getAttribute('position'),
    uv = body.geometry.getAttribute('uv'),
    idx = body.geometry.index!;
  const mat = material('raven', wear ?? undefined);
  const root = new THREE.Group();
  const geos = [1, -1].map((side) => {
    const keep: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      if (t.every((v) => pos.getX(v) * side > 0 && uv.getY(v) < SPLIT)) keep.push(...t);
    }
    let g = new THREE.BufferGeometry();
    for (const n of ['position', 'normal', 'uv']) g.setAttribute(n, body.geometry.getAttribute(n));
    g.setIndex(keep);
    g = g.toNonIndexed();
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const i of keep) box.expandByPoint(v.fromBufferAttribute(pos, i));
    const mid = box.getCenter(new THREE.Vector3());
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.copy(mid).negate();
    const hand = new THREE.Group();
    hand.add(mesh);
    // Handrücken (außen) nach vorn, Finger (+Z) nach oben
    hand.setRotationFromMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, side), new THREE.Vector3(side, 0, 0), new THREE.Vector3(0, 1, 0)));
    const tilt = new THREE.Group();
    tilt.add(hand);
    tilt.position.set(-side * 9.5, 0, side * 1.5);
    tilt.rotation.set(0, side * 0.32, side * 0.2);
    root.add(tilt);
    return g;
  });
  return { root, dispose: () => geos.forEach((g) => g.dispose()) };
}

export class FpHands {
  readonly object: THREE.Object3D;
  /** Knochen in der Reihenfolge der gebackenen Bewegungen */
  readonly bones: THREE.Object3D[];
  /** Handschuhe und Ärmel aus dem Atelier anziehen (nichts = wie das Team) */
  readonly wear: (w: WearPaint | null) => void;

  constructor(look: HandsLook, mat: THREE.Material = material(look)) {
    this.object = cloneSkinned(source!);
    this.object.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      mesh.material = mat;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
    });
    this.wear = (w) => {
      const next = w && (w.glove || w.outfit) ? material(look, w) : mat;
      this.object.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).material = next;
      });
    };
    this.bones = ARM_JOINTS.map((n) => this.object.getObjectByName(n)!);
  }
}
