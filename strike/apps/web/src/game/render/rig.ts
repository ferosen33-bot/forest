import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EMOTE_TIME, MOVEMENT, hullHeight, type EmoteId } from '@strike/shared';
import { TONES, assetTexture, fitDetail, track } from './assets';
import { loadModel } from './packs';
import { woundable, Wounds, woundSpot, type WoundKind } from './wounds';
import type { ActionPose } from './actions';
import type { Grasp, GunHands } from './charGun';
import { ArmHelpers, addArmHelpers, spreadArmWeights } from './armHelpers';
import { FINGERS } from './fpanim';
import { P, Ragdoll, flatGround, type Blow, type PointName, type Segment, type SphereWorld } from './ragdoll';
import { loadWear, type WearPaint } from './paints';
import { packLater } from './texPack';
import { BALL, Gait, bend, motion, newLegPose, readQ, setMotions, smooth, spot, wrapAngle, type FloorAt, type GaitInput, type Motion } from './gait';

/**
 * Geriggte, animierte Spielfiguren. Skelett und Animationen: Quaternius „Universal Base Characters“ + „Universal
 * Animation Library“ (CC0). Körper: fertige Modelle von Sketchfab (CC-BY, siehe CREDITS.md), von
 * tools/assets/prepare_figures.py auf dieses Skelett umgerechnet.
 *
 * - Je Figur EIN Netz mit einem Material (Farbe, Normalen, Verdeckung/Rauheit/Metall) → ein Draw Call plus Waffe;
 *   in der Ferne eine einfachere Fassung mit denselben Ecken.
 * - Beine, Schwung der Brust und freie Arme: Bewegungsaufnahmen (gait.ts), Standhaltungen, Gesten und Bombe legen aus
 *   der Universal Animation Library; Arme greifen die Waffe per Zwei-Knochen-IK, der Oberkörper folgt Blick und Neigung.
 * - Tod: Fallphysik (ragdoll.ts) aus der aktuellen Haltung statt fester Sturz-Animationen.
 */

export const FIGURES = ['aegis', 'aegis2', 'aegis3', 'aegis4', 'raven', 'raven2', 'raven3', 'raven4', 'survivor', 'survivor2', 'survivor3', 'survivor4', 'zman', 'zwoman', 'hazmat', 'mutant'] as const;
export type Figure = (typeof FIGURES)[number];
/** Figuren der Team-Modi und der Zombie-Karten; geladen wird nur, was der Modus zeigt */
export const TEAM_FIGURES = FIGURES.filter((f) => /^(aegis|raven)/.test(f));
export const ZOMBIE_FIGURES = FIGURES.filter((f) => !/^(aegis|raven)/.test(f));

interface FigureAsset {
  body: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  /** Rückenfläche in Brusthöhe (Modellraum, hinten = −Z), für getragene Dinge */
  backZ: number;
  /** Scheitel (Mitte, oberster Punkt) und Halbmesser des Schädels im Modellraum, für Kopfbedeckungen */
  crown: THREE.Vector4;
  /** Augenpunkte im Modellraum (nur Zombies, für das Leuchten) */
  eyes: THREE.BufferGeometry | null;
}

const LOWER = new Set(['root', 'pelvis', 'spine_01', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']);

let skeletonScene: THREE.Object3D | null = null;
let clips = new Map<string, THREE.AnimationClip>();
const figures = new Map<Figure, FigureAsset>();
let core: Promise<THREE.SkinnedMesh> | null = null;
const wanted = new Map<Figure, Promise<void>>();
const readyCbs = new Map<Figure, (() => void)[]>();

export function rigReady(f: Figure) {
  return figures.has(f);
}
/** Meldet sich, sobald die Figur geladen ist, und fordert sie an, falls sie noch niemand wollte */
export function onRigReady(f: Figure, cb: () => void) {
  if (figures.has(f)) return cb();
  readyCbs.set(f, [...(readyCbs.get(f) ?? []), cb]);
  void loadFigure(f);
}

// Bilder in den Figurendateien als gewöhnliche <img>: Der Browser darf sie nach dem Hochladen wieder verwerfen (32 MB je Bild)
const loader = new GLTFLoader().register((parser) => {
  (parser as unknown as { textureLoader: THREE.TextureLoader }).textureLoader = new THREE.TextureLoader();
  return { name: 'STRIKE_img' };
});
/** Breite der Figurentexturen im Profil „Wettkampf“ und ohne gepackte Texturen (sonst 4096) */
const FIG_COARSE = 2048;
const get = (p: string) => track(loadModel(loader, `characters/${p}`), `characters/${p}`);

/** Skelett und Animationen, für alle Figuren gemeinsam */
function loadCore() {
  return (core ??= Promise.all([get('anims.gltf.json'), get('body_male.gltf.json'), get('motion.gltf.json')]).then(([anims, body, rec]) => {
    const ex = (anims.parser.json as { extras?: { restPelvis?: number[] } }).extras;
    setMotions(rec.animations, (rec.parser.json as { extras: Parameters<typeof setMotions>[1] }).extras);
    skeletonScene = body.scene;
    for (const n of ['Eyes', 'Brows']) skeletonScene.getObjectByName(n)?.removeFromParent();
    clips = prepareClips(anims.animations, body.scene, ex?.restPelvis?.[2] ?? 0.9167);
    const mesh = skeletonScene.getObjectByName('Body') as THREE.SkinnedMesh;
    addArmHelpers(mesh);
    return mesh;
  }));
}

function loadFigure(f: Figure): Promise<void> {
  let p = wanted.get(f);
  if (!p) {
    p = Promise.all([loadCore(), get(`fig_${f}.gltf.json`)])
      .then(([mesh, g]) => {
        const fig = prepareFigure(f, g.scene, mesh.matrixWorld);
        for (const geo of [fig.body, fig.far]) (markWear(geo, mesh), spreadArmWeights(geo, mesh));
        figures.set(f, fig);
        for (const cb of readyCbs.get(f) ?? []) cb();
        readyCbs.delete(f);
      })
      .catch((e: unknown) => {
        console.warn(`Figur ${f} konnte nicht geladen werden – nutze Ersatzfigur`, e);
      });
    wanted.set(f, p);
  }
  return p;
}

const GLOVED = /^(hand|thumb|index|middle|ring|pinky)_/;
const DRESSED = /^(upperarm|lowerarm|thigh|calf)_/;
/** Merkt je Ecke, wie weit sie zu den Händen bzw. zu Ärmeln und Hose gehört. Weste, Kopf und Stiefel bleiben im Teamaussehen */
function markWear(geo: THREE.BufferGeometry, mesh: THREE.SkinnedMesh) {
  const kind = mesh.skeleton.bones.map((b) => (GLOVED.test(b.name) ? 0 : DRESSED.test(b.name) ? 1 : 2));
  const si = geo.getAttribute('skinIndex'),
    sw = geo.getAttribute('skinWeight');
  const out = new Uint8Array(si.count * 4);
  for (let i = 0; i < si.count; i++) {
    const s = [0, 0, 0];
    for (let k = 0; k < 4; k++) s[kind[si.getComponent(i, k)]] += sw.getComponent(i, k);
    out[i * 4] = Math.min(1, s[0]) * 255;
    out[i * 4 + 1] = Math.min(1, s[1]) * 255;
  }
  geo.setAttribute('wear', new THREE.BufferAttribute(out, 4, true));
}

let emoteLoad: Promise<void> | null = null;
/** Gesten der Basis (eigene Datei: im Match braucht sie niemand) */
export function preloadEmotes(): Promise<void> {
  return (emoteLoad ??= Promise.all([loadCore(), get('emotes.gltf.json')])
    .then(([, g]) => {
      const rest = (g.parser.json as { extras?: { restPelvis?: number[] } }).extras?.restPelvis?.[2] ?? 0.9167;
      for (const [n, c] of prepareClips(g.animations, skeletonScene!, rest)) if (!n.includes(':')) emoteClips.set(n, c);
    })
    .catch((e: unknown) => console.warn('Gesten konnten nicht geladen werden', e)));
}
const emoteClips = new Map<string, THREE.AnimationClip>();

/** Lädt Körper, Animationen und Texturen (vom Ladebildschirm mitgezählt). */
export function preloadCharacters(which: readonly Figure[] = FIGURES): Promise<void> {
  return Promise.all(which.map(loadFigure)).then(() => undefined);
}

const texCache = new Map<string, THREE.Texture>();
function figTex(file: string, srgb: boolean): THREE.Texture {
  let t = texCache.get(file);
  if (t) return t;
  const normal = file.endsWith('_nrm.jpg');
  t = assetTexture(`characters/${file}`, {
    srgb,
    pack: normal ? 'normal' : 'color',
    anisotropy: 4,
    flipY: false, // glTF-UV-Konvention
    repeat: false,
    limit: FIG_COARSE,
    tone: normal ? TONES.flat : srgb ? [88, 82, 72] : TONES.dull,
  });
  texCache.set(file, t);
  return t;
}

function prepareFigure(name: Figure, scene: THREE.Object3D, toWorld: THREE.Matrix4): FigureAsset {
  const geo = (n: string) => (scene.getObjectByName(n) as THREE.Mesh).geometry;
  const body = geo('Body');
  const pos = body.getAttribute('position');
  const v = new THREE.Vector3();
  let backZ = 0,
    top = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toWorld);
    if (Math.abs(v.y - 1.25) < 0.12 && Math.abs(v.x) < 0.1) backZ = Math.min(backZ, v.z);
    top = Math.max(top, v.y);
  }
  // Schädel: Streifen 4 bis 9 cm unter dem Scheitel
  const skull = new THREE.Box3();
  for (let i = 0; i < pos.count; i++) if ((v.fromBufferAttribute(pos, i).applyMatrix4(toWorld), v.y > top - 0.09 && v.y < top - 0.04)) skull.expandByPoint(v);
  const mid = skull.getCenter(new THREE.Vector3()),
    crown = new THREE.Vector4(mid.x, top, mid.z, Math.max(skull.max.x - skull.min.x, skull.max.z - skull.min.z) / 2);
  // Texturen in der Datei (Varianten der Teams) oder als Einzeldateien daneben
  const own = (scene.getObjectByName('Body') as THREE.Mesh).material as THREE.MeshStandardMaterial;
  const inside = own.map && own.normalMap && own.roughnessMap;
  if (inside) {
    for (const [t, kind] of [[own.map!, 'color'], [own.normalMap!, 'normal'], [own.roughnessMap!, 'color']] as const) {
      t.anisotropy = 4;
      packLater(t, kind);
      fitDetail(t, FIG_COARSE);
    }
  }
  const orm = inside ? own.roughnessMap! : figTex(`fig_${name}_orm.jpg`, false);
  const material = woundable(new THREE.MeshStandardMaterial({
    name: `fig_${name}`,
    map: inside ? own.map : figTex(`fig_${name}_col.webp`, true),
    normalMap: inside ? own.normalMap : figTex(`fig_${name}_nrm.jpg`, false),
    aoMap: orm,
    roughnessMap: orm,
    metalnessMap: orm,
    roughness: 1,
    metalness: 1,
  }));
  if (inside ? own.emissiveMap : WITH_ALPHA.has(name)) {
    // Haarsträhnen ausschneiden; in der Datei steckt der Ausschnitt an der Stelle des Leuchtbilds
    const cut = inside ? own.emissiveMap! : figTex(`fig_${name}_alpha.jpg`, false);
    if (inside) {
      cut.colorSpace = THREE.NoColorSpace;
      packLater(cut, 'color');
      fitDetail(cut, FIG_COARSE);
    }
    material.alphaMap = cut;
    material.alphaTest = 0.45;
    material.side = THREE.DoubleSide;
  }
  const at = scene.userData.eyes as [number, number, number][] | undefined;
  const eyes = at ? mergeGeometries(at.map((p) => new THREE.SphereGeometry(0.0125, 8, 6).translate(...p))) : null;
  return { body, far: geo('BodyLod'), material, backZ, crown, eyes };
}

/** Becken-Translation auf die Beinlänge des Körpers skalieren, jede Animation in Unter-/Oberkörper teilen */
function prepareClips(raw: THREE.AnimationClip[], scene: THREE.Object3D, restPelvisZ: number) {
  const k = scene.getObjectByName('pelvis')!.position.z / restPelvisZ;
  const out = new Map<string, THREE.AnimationClip>();
  for (const c of raw) {
    const tracks = c.tracks.map((t) => {
      if (t.name === 'pelvis.position') {
        const n = t.clone();
        for (let i = 0; i < n.values.length; i++) n.values[i] *= k;
        return n;
      }
      return t;
    });
    const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
    out.set(c.name, new THREE.AnimationClip(c.name, c.duration, tracks));
    out.set(`${c.name}:lo`, new THREE.AnimationClip(`${c.name}:lo`, c.duration, tracks.filter((t) => LOWER.has(bone(t)))));
    out.set(`${c.name}:up`, new THREE.AnimationClip(`${c.name}:up`, c.duration, tracks.filter((t) => !LOWER.has(bone(t)))));
  }
  return out;
}

const WITH_ALPHA = new Set<Figure>(['zman', 'zwoman', 'hazmat']);
const glow = new Map<number, THREE.MeshStandardMaterial>();
function glowMaterial(color: number) {
  let m = glow.get(color);
  if (!m) glow.set(color, (m = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: color, emissiveIntensity: 2.6, roughness: 0.3 })));
  return m;
}

const tinted = new Map<string, THREE.MeshStandardMaterial>();
function figMaterial(f: Figure, tint?: number) {
  const base = figures.get(f)!.material;
  if (tint === undefined) return base;
  const key = `${f}:${tint}`;
  let m = tinted.get(key);
  if (!m) {
    tinted.set(key, (m = woundable(base.clone())));
    m.color.setHex(tint);
  }
  return m;
}

const worn = new Map<string, THREE.MeshStandardMaterial>();
/** Material einer Figur mit Handschuhen und Kleidung */
function wornMaterial(base: THREE.MeshStandardMaterial, w: WearPaint) {
  const key = `${base.uuid}:${w.glove ?? ''}:${w.outfit ?? ''}:${w.full}`;
  void loadWear(w);
  let m = worn.get(key);
  if (!m) {
    m = base.clone();
    m.userData.wear = w;
    worn.set(key, (m = woundable(m)));
  }
  return m;
}

// ------------------------------------------------------------------ IK

const _woundP = new THREE.Vector3();
const _v1 = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3(),
  _v4 = new THREE.Vector3(),
  _v5 = new THREE.Vector3(),
  _q1 = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _q3 = new THREE.Quaternion(),
  _turnP = new THREE.Quaternion();

/** Dreht einen Knochen (Welt-Delta von → nach) */
function rotateBoneWorld(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  _q1.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

/** Dreht einen Knochen um eine Weltachse. Die Matrizen darunter rechnet der Aufrufer am Ende einmal neu (`fitHead`) */
function rotateBoneAxis(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  if (Math.abs(angle) < 1e-5) return;
  _q1.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
}

/** Anteil, mit dem das Schlüsselbein der Hand folgt */
const SHRUG = 0.25;

/** Analytische Zwei-Knochen-IK (Oberarm–Unterarm–Hand) mit Pol-Punkt für die Ellbogenrichtung. */
function solveArm(upper: THREE.Bone, lower: THREE.Bone, end: THREE.Bone, target: THREE.Vector3, pole: THREE.Vector3) {
  const A = upper.getWorldPosition(_v1);
  const B = lower.getWorldPosition(_v2);
  const C = end.getWorldPosition(_v3);
  const la = A.distanceTo(B),
    lb = B.distanceTo(C);
  const dir = _v4.subVectors(target, A);
  const d = Math.min(Math.max(dir.length(), 1e-3), (la + lb) * 0.999);
  dir.normalize();
  const cosA = Math.min(1, Math.max(-1, (la * la + d * d - lb * lb) / (2 * la * d)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const pv = _v5.subVectors(pole, A);
  pv.addScaledVector(dir, -pv.dot(dir));
  if (pv.lengthSq() < 1e-8) pv.set(0, -1, 0);
  pv.normalize();
  const Bn = pv.multiplyScalar(la * sinA).addScaledVector(dir, la * cosA).add(A);
  const from = new THREE.Vector3().subVectors(B, A);
  const to = new THREE.Vector3().subVectors(Bn, A);
  rotateBoneWorld(upper, from, to);
  const B2 = lower.getWorldPosition(new THREE.Vector3());
  const C2 = end.getWorldPosition(new THREE.Vector3());
  const T = new THREE.Vector3().copy(A).addScaledVector(dir, d);
  rotateBoneWorld(lower, C2.sub(B2), T.sub(B2));
}

// ------------------------------------------------------------------ Instanz

export interface RigInput {
  yaw: number;
  pitch: number;
  duck: number;
  alive: boolean;
  onGround: boolean;
  fwd: number;
  side: number;
  speed: number;
  armed: 'gun' | 'pistol' | 'melee' | 'none';
  firing: boolean;
  /** Waffenneigung und Griffe beider Hände (null = keine Waffe zu sehen) */
  gun: GunHands | null;
  planting: boolean;
  attack: number;
  /** Wurf-/Messerbewegung und Ziehen der Waffe */
  action: ActionPose;
  /** Granate ist gerade aus der Hand */
  empty: boolean;
  zombie: boolean;
  /** Sinkgeschwindigkeit beim Aufkommen (m/s), nur im Bild der Landung */
  landed?: number;
  /** Steigen/Fallen in der Luft (m/s) */
  vy?: number;
  /** Boden unter den Füßen (Stufen, Kanten); fehlt in der Ferne */
  floor?: FloorAt | null;
}

/** Skelettknochen → Punkt bzw. Segment des fallenden Körpers */
const POINT_BONES: Record<Exclude<PointName, 'head'>, string> = {
  hipL: 'thigh_l', hipR: 'thigh_r', waist: 'spine_02', neck: 'neck_01', shL: 'upperarm_l', shR: 'upperarm_r', elL: 'lowerarm_l', elR: 'lowerarm_r',
  haL: 'hand_l', haR: 'hand_r', knL: 'calf_l', knR: 'calf_r', ftL: 'foot_l', ftR: 'foot_r', toL: 'ball_l', toR: 'ball_r',
};
/** in Reihenfolge vom Becken nach außen: Knochen, übergeordneter Knochen, Segment, zweites Segment und Anteil */
const FALL_BONES: [string, string | null, Segment, Segment?, number?][] = [
  ['pelvis', null, 'pelvis'],
  ['spine_01', 'pelvis', 'pelvis', 'chest', 0.2],
  ['spine_02', 'spine_01', 'pelvis', 'chest', 0.88],
  ['spine_03', 'spine_02', 'chest'],
  ['neck_01', 'spine_03', 'chest', 'head', 0.5],
  ['Head', 'neck_01', 'head'],
  ...(['l', 'r'] as const).flatMap((s): [string, string, Segment][] => {
    const S = s === 'l' ? 'L' : 'R';
    return [
      [`clavicle_${s}`, 'spine_03', 'chest'],
      [`upperarm_${s}`, `clavicle_${s}`, `ua${S}`],
      [`lowerarm_${s}`, `upperarm_${s}`, `fa${S}`],
      [`hand_${s}`, `lowerarm_${s}`, `fa${S}`],
      [`thigh_${s}`, 'pelvis', `th${S}`],
      [`calf_${s}`, `thigh_${s}`, `ca${S}`],
      [`foot_${s}`, `calf_${s}`, `fo${S}`],
    ];
  }),
];
/** Kopfmitte über dem Kopfgelenk */
const SKULL = 0.1;
interface Fall {
  body: Ragdoll;
  bones: { bone: THREE.Bone; parent: string | null; seg: Segment; seg2?: Segment; k: number; q0: THREE.Quaternion; local: THREE.Quaternion; now: THREE.Quaternion }[];
  /** Becken-Ursprung zur Hüftmitte */
  offset: THREE.Vector3;
  pelvis: THREE.Vector3;
  rootQ: THREE.Quaternion;
}

/** Oberschenkel und Unterschenkel der Figuren (m) */
const THIGH = 0.4288,
  CALF = 0.4588,
  LEG = THIGH + CALF;
const softReach = (d: number, l: number) => (d < l * 0.975 ? d : l * (1 - 0.025 * Math.exp(-(d - l * 0.975) / (l * 0.025))));
/** Höhe des Zehengelenks über dem Boden, wenn der Fuß flach steht */
const BALL_UP = 0.012;
const ARM_BONES = ['clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r'];
const ZOMBIE_BONES = ['neck_01', 'Head', ...ARM_BONES];
/** Krallenhaltung der Zombie-Finger (Reihenfolge wie Grip.c) */
const CLAWS = [34, 46, 30, 30, 50, 34, 26, 48, 36, 38, 44, 32, 6, 22, 24, 6, 4];

const UP = new THREE.Vector3(0, 1, 0);
const _leanE = new THREE.Euler();
const POSED = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', ...['l', 'r'].flatMap((s) => [`clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`])];
/** locker gekrümmte Finger der freien Hand (Reihenfolge wie Grip.c) */
const RELAXED = [16, 24, 14, 22, 28, 18, 28, 32, 20, 34, 36, 22, 8, 14, 12, 0, 0];

/** Brustdrehung im Gewehranschlag (rad) */
const BLADE = 0.42;
const SPINE = ['spine_01', 'spine_02', 'spine_03'] as const;
const NECK = ['neck_01', 'Head'] as const;
/** Brust und Kopf im ruhigen Stand (Körperraum): Ausgangshaltung mit Waffe in jeder Bewegung */
let stance: { chest: THREE.Quaternion; head: THREE.Quaternion } | null = null;

const _qT = new THREE.Quaternion(),
  _qC = new THREE.Quaternion(),
  _bz = new THREE.Vector3();
const _attachM = new THREE.Matrix4();
const _attachQ = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);

/**
 * Fingergelenke so beugen wie bei den Ego-Armen (fpanim.ts): Beide Skelette haben in Ruhe gestreckte Finger, dort
 * hängt die Hand nach unten (Finger −Y, Handfläche zum Körper), hier zeigt sie in der T-Pose nach außen.
 */
interface FingerJoint {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  axis: THREE.Vector3;
  /** Index der Beugung in Grip.c */
  i: number;
  /** zusätzliche Drehung am Grundgelenk: Abspreizen des Zeigefingers bzw. Schwenk des Daumens */
  extra?: { axis: THREE.Vector3; i: number };
}
function fingerJoints(bones: Record<string, THREE.Bone>, side: 'l' | 'r', toModel: THREE.Matrix4): FingerJoint[] {
  const sg = side === 'l' ? 1 : -1;
  const at = (n: string) => bones[`${n}_${side}`].getWorldPosition(new THREE.Vector3()).applyMatrix4(toModel);
  const out: FingerJoint[] = [];
  const dir = new THREE.Vector3(sg, 0, 0);
  const palm = new THREE.Vector3(0, -1, 0);
  FINGERS.forEach((f, n) => {
    const d = at(`${f}_03`).sub(at(`${f}_01`)).normalize();
    const to = f === 'thumb' ? palm.clone().add(new THREE.Vector3(0.35 * sg, 0, -0.9)) : palm;
    const axis = new THREE.Vector3().crossVectors(d, to).normalize();
    for (let k = 0; k < 3; k++) {
      const bone = bones[`${f}_0${k + 1}_${side}`];
      const inv = new THREE.Matrix4().multiplyMatrices(toModel, bone.parent!.matrixWorld).invert();
      const local = (v: THREE.Vector3) => v.clone().transformDirection(inv);
      const j: FingerJoint = { bone, rest: bone.quaternion.clone(), axis: local(axis), i: n * 3 + k };
      if (k === 0 && f === 'index') j.extra = { axis: local(new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, 1))), i: 16 };
      if (k === 0 && f === 'thumb') j.extra = { axis: local(new THREE.Vector3(1, 0, 0)), i: 15 };
      out.push(j);
    }
  });
  return out;
}

export class RigCharacter {
  readonly object: THREE.Object3D;
  readonly skeleton: THREE.Skeleton;
  private mixer: THREE.AnimationMixer;
  private act = new Map<string, THREE.AnimationAction>();
  private w = new Map<string, number>();
  private bones: Record<string, THREE.Bone> = {};
  private fingers: Record<'l' | 'r', FingerJoint[]>;
  /** nachträglich gedrehte Knochen mit ihrer Haltung aus der Animation */
  private posed: { bone: THREE.Bone; clean: THREE.Quaternion }[];
  private fall: Fall | null = null;
  private posedOnce = false;
  /** Worauf Körper fallen (null = ebener Boden in Fußhöhe) */
  ground: SphereWorld | null = null;
  /** Rückstoß als gedämpfte Feder: Weg und Tempo */
  private kickX = 0;
  private kickV = 0;
  private kickSide = 0;
  /** Zeit seit dem letzten Schuss (Abzugsfinger) */
  private pull = 9;
  /** Beinarbeit aus Bewegungsaufnahmen */
  readonly gait = new Gait();
  private readonly still = newLegPose();
  private readonly pelvisAt = new THREE.Vector3();
  /** Gangarten dieser Figur (nur Zombies): jeder läuft anders */
  private readonly style: { walk: string; run: string; idle: string; beat: number };
  private hit = 0;
  private hitClip = 'zHit1';
  /** geglättetes Tempo und Neigung beim Anlaufen/Bremsen */
  private vF = 0;
  private vS = 0;
  private leanF = 0;
  private leanS = 0;
  /** Abfedern nach der Landung: Weg nach unten (m) und Tempo */
  private dip = 0;
  private dipV = 0;
  /** Treffer-Zucken als gedämpfte Federn: Rückneigung (+ = nach hinten), Drehung um die Hochachse, Kopf */
  private fl = { back: 0, twist: 0, head: 0 };
  private flV = { back: 0, twist: 0, head: 0 };
  /** Der Oberkörper folgt schnellen Drehungen einen Moment später */
  private lagYaw = 0;
  private lastYaw: number | null = null;
  /** Waffenhalter im Körper-Raum (vorne = -Z); wird von update() platziert */
  readonly weaponHolder = new THREE.Group();
  /** Rückenfläche in Brusthöhe (Modellraum) */
  readonly backZ: number;
  /** Scheitel und Halbmesser des Schädels (Modellraum) */
  readonly crown: THREE.Vector4;
  readonly mesh: THREE.SkinnedMesh;
  private readonly arms: ArmHelpers;
  private readonly wounds: Wounds;
  private far = false;
  private tint?: number;
  private bindMatrix = new THREE.Matrix4();

  constructor(
    readonly figure: Figure,
    look: { tint?: number; glow?: number } = {},
  ) {
    const fig = figures.get(figure)!;
    this.object = cloneSkinned(skeletonScene!);
    this.object.rotation.y = Math.PI; // Modell schaut nach +Z, Spiel nach -Z
    this.object.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
    });
    // Drehachsen in der Ruhehaltung bestimmen (vor der ersten Animation, ohne die Drehung der Figur)
    this.object.updateMatrixWorld(true);
    const toModel = this.object.matrixWorld.clone().invert();
    this.fingers = { l: fingerJoints(this.bones, 'l', toModel), r: fingerJoints(this.bones, 'r', toModel) };
    this.arms = new ArmHelpers(this.object);
    this.posed = POSED.map((n) => ({ bone: this.bones[n], clean: this.bones[n].quaternion.clone() }));
    this.pelvisAt.copy(this.bones.pelvis.position);
    const pick = (n: number) => 1 + Math.floor(Math.random() * n);
    this.style = { walk: `zWalk${pick(4)}`, run: `zRun${pick(5)}`, idle: `zIdle${pick(2)}`, beat: 0.92 + Math.random() * 0.16 };
    this.mesh = this.object.getObjectByName('Body') as THREE.SkinnedMesh;
    this.mesh.geometry = fig.body;
    this.mesh.material = figMaterial(figure, (this.tint = look.tint));
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.wounds = new Wounds(this.mesh, look.glow !== undefined);
    this.skeleton = this.mesh.skeleton;
    this.bindMatrix.copy(this.mesh.bindMatrix);
    this.backZ = fig.backZ;
    this.crown = fig.crown;
    if (fig.eyes && look.glow !== undefined) this.attach(new THREE.Mesh(fig.eyes, glowMaterial(look.glow)), 'Head', new THREE.Vector3());
    this.mixer = new THREE.AnimationMixer(this.object);
    for (const [name, clip] of clips) {
      if (name.startsWith('death')) continue;
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      a.setEffectiveWeight(0);
      if (/^(throw|melee)/.test(name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      a.play();
      this.act.set(name, a);
      this.w.set(name, 0);
    }
    if (!stance) {
      this.blend({ 'idle:lo': 1, 'idle:up': 1 }, 0);
      this.animate(0);
      this.object.updateMatrixWorld(true);
      stance = { chest: this.bones.spine_03.getWorldQuaternion(new THREE.Quaternion()), head: this.bones.Head.getWorldQuaternion(new THREE.Quaternion()) };
      this.blend({}, 0);
    }
  }

  private wearKey = '';
  /** Handschuhe und Kleidung (nichts = Aussehen des Teams) */
  setWear(w: WearPaint | null) {
    const key = w && (w.glove || w.outfit) ? `${w.glove ?? ''}:${w.outfit ?? ''}:${w.full}` : '';
    if (key === this.wearKey) return;
    this.wearKey = key;
    this.wounds.clear();
    const base = figMaterial(this.figure, this.tint);
    this.mesh.material = key ? wornMaterial(base, w!) : base;
  }

  /** Einfachere Fassung für die Ferne */
  setFar(on: boolean) {
    if (on === this.far) return;
    this.far = on;
    const f = figures.get(this.figure)!;
    this.mesh.geometry = on ? f.far : f.body;
  }

  /** Gewichte weich nachführen */
  private blend(targets: Record<string, number>, dt: number, rate = 12) {
    const k = 1 - Math.exp(-rate * dt);
    for (const [name, a] of this.act) {
      const tgt = targets[name] ?? 0;
      const cur = this.w.get(name)!;
      const nw = dt <= 0 ? tgt : cur + (tgt - cur) * k;
      this.w.set(name, nw < 1e-3 && tgt === 0 ? 0 : nw);
      a.setEffectiveWeight(this.w.get(name)!);
    }
  }

  /**
   * Animation einen Schritt weiter. Der Mixer schreibt einen Knochen nur, wenn sich sein Wert geändert hat – ohne
   * Rücksetzen würden sich die nachträglichen Drehungen (Blick, Schwung, IK) auf ruhenden Knochen aufsummieren.
   */
  private animate(dt: number) {
    for (const p of this.posed) p.bone.quaternion.copy(p.clean);
    this.bones.pelvis.position.copy(this.pelvisAt);
    this.mixer.update(dt);
    for (const p of this.posed) p.clean.copy(p.bone.quaternion);
    this.pelvisAt.copy(this.bones.pelvis.position);
  }

  update(s: RigInput, dt: number) {
    this.wounds.update(dt);
    if (!s.alive && this.fall && this.rested) return;
    this.pose(s, dt);
    this.arms.update();
  }

  // ------------------------------------------------------------------ Gesten

  private em: { id: EmoteId; t: number } | null = null;
  /** Gewicht der Geste (0..1): so weit treten Blick, Haltung und lockere Arme zurück */
  private emW = 0;
  private emClip = '';
  /** Geste beginnen; sie endet von selbst oder beim Loslaufen */
  emote(id: EmoteId) {
    this.em = { id, t: 0 };
    const clip = emoteClips.get(id);
    if (!clip) return;
    let a = this.act.get(id);
    if (!a) {
      a = this.mixer.clipAction(clip);
      a.enabled = true;
      a.setEffectiveWeight(0);
      this.act.set(id, a);
      this.w.set(id, 0);
    }
    this.emClip = id;
    a.reset().play();
    a.setEffectiveWeight(this.w.get(id)!);
  }
  get emoting() {
    return this.em?.id ?? null;
  }

  /** Winken und Jubeln: Arme über die Armsteuerung führen (k = Gewicht) */
  private gesture(k: number, t: number, root: THREE.Object3D, chest: THREE.Vector3) {
    const B = this.bones;
    const arm = (side: 'l' | 'r', x: number, y: number, z: number, elbow: [number, number, number], roll: number) => {
      const s = side === 'r' ? 1 : -1;
      const at = (a: number, b: number, c: number) => root.localToWorld(new THREE.Vector3(chest.x + a * s, chest.y + b, chest.z + c));
      const hand = B[`hand_${side}`];
      const to = hand.getWorldPosition(new THREE.Vector3()).lerp(at(x, y, z), k);
      solveArm(B[`upperarm_${side}`], B[`lowerarm_${side}`], hand, to, at(...elbow));
      this.arms.align(side);
      // Handfläche nach vorn, Finger nach oben (roll neigt sie zur Seite)
      const p = (n: string) => B[`${n}_${side}`].getWorldPosition(new THREE.Vector3());
      const wrist = p('hand');
      const up0 = p('middle_01').sub(wrist).normalize();
      const side0 = p('index_01').sub(p('pinky_01'));
      side0.addScaledVector(up0, -side0.dot(up0)).normalize();
      const up1 = new THREE.Vector3(Math.sin(roll) * s, Math.cos(roll), 0).transformDirection(root.matrixWorld);
      // Daumen zeigt zum Kopf
      const side1 = new THREE.Vector3(-s, 0, 0).transformDirection(root.matrixWorld);
      side1.addScaledVector(up1, -side1.dot(up1)).normalize();
      const basis = (u: THREE.Vector3, v: THREE.Vector3) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(v, u, new THREE.Vector3().crossVectors(v, u)));
      const turn = basis(up1, side1).multiply(basis(up0, side0).invert());
      const q = hand.getWorldQuaternion(new THREE.Quaternion());
      q.slerp(turn.multiply(q), k);
      hand.quaternion.copy(hand.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
      hand.updateMatrixWorld(true);
    };
    if (this.lastGesture === 'wave') {
      const w = Math.sin(t * 9.5);
      arm('r', 0.36 + w * 0.11, 0.42 - Math.abs(w) * 0.02, -0.12, [0.95, -0.35, -0.05], w * 0.42);
    } else {
      const b = Math.abs(Math.sin(t * 6.2));
      for (const side of ['l', 'r'] as const) arm(side, 0.24 + 0.05 * b, 0.5 + 0.13 * b, -0.06, [0.8, 0.1, 0.1], 0.12);
    }
  }

  private pose(s: RigInput, dt: number) {
    const T: Record<string, number> = {};
    if (!s.alive) {
      if (!this.fall) this.die();
      this.fall!.body.step(dt);
      this.layDown();
      return;
    }
    if (this.fall) this.revive();
    this.posedOnce = true;
    const moving = s.speed > 0.35 && s.onGround && !s.planting;
    const crouch = Math.min(1, s.duck);
    // ---------------- Ruhende Haltungen: Stand, Hocke, Bombe legen
    if (s.planting) T.plant = 1;
    else {
      T['idle:lo'] = 1 - crouch;
      T['crouch:lo'] = crouch;
      T['idle:up'] = 1;
    }
    // ---------------- Geste: ganzer Körper aus der Aufnahme oder nur die Arme
    if (this.em) {
      this.em.t += dt;
      const len = EMOTE_TIME[this.em.id];
      if (moving || !s.onGround || !s.alive || s.duck > 0.4 || (len && this.em.t > len)) this.em = null;
    }
    const clip = this.em && emoteClips.has(this.em.id) ? this.em.id : '';
    if (clip) {
      for (const n in T) delete T[n];
      T[clip] = 1;
    }
    this.blend(T, dt, clip || this.emW > 0.02 ? 8 : 12);
    this.emW = this.emClip ? this.w.get(this.emClip)! : 0;
    this.gestW += ((this.em && !clip ? 1 : 0) - this.gestW) * (1 - Math.exp(-9 * dt));
    if (this.em && !clip) this.gestT = this.em.t;
    this.animate(dt);

    // ---------------- Beine und Becken aus den Aufnahmen
    const root = this.object.parent!;
    this.object.position.set(0, 0, 0);
    this.object.rotation.set(0, Math.PI, 0);
    root.updateWorldMatrix(true, false);
    this.object.updateMatrixWorld(true);
    this.walk(s, root, moving, dt);
    const G = this.gait;
    this.upright = G.run * G.move * (1 - crouch);
    this.step = G.step;
    // kurz nach dem Auftreten (Füße weit auseinander) sackt die Waffe ab, beim Durchschwingen steigt sie
    this.beat = (0.5 - this.step * this.step) * G.move;
    this.lean(s, dt);
    this.object.updateMatrixWorld(true);
    const B = this.bones;
    this.springs(s, dt);
    const F = this.fl;
    const right = _v1.set(1, 0, 0).transformDirection(root.matrixWorld).clone();
    if (s.zombie || s.planting) {
      this.weaponHolder.visible = false;
      if (s.zombie) this.shamble(s, root, dt);
      rotateBoneAxis(B.spine_03, right, F.back * 0.8);
      rotateBoneAxis(B.Head, right, F.head);
      if (F.twist) rotateBoneAxis(B.spine_03, UP, -F.twist);
      if (s.zombie) this.fitHead(root, s, dt);
      else B.spine_01.updateMatrixWorld(true);
      this.legs(dt);
      return;
    }
    const loose = s.armed === 'none' || s.armed === 'melee';
    if (loose) this.swingArms(1 - this.emW);
    this.steady(s, root, dt);
    if (loose) this.easeElbows(root, s.armed === 'none');
    // Blickneigung: Brust/Hals/Kopf nach rechts-Achse des Körpers drehen
    const p = s.pitch * (1 - this.emW);
    rotateBoneAxis(B.spine_02, right, p * 0.22 + F.back * 0.5);
    rotateBoneAxis(B.spine_03, right, p * 0.25 + F.back * 0.6);
    rotateBoneAxis(B.neck_01, right, p * 0.18);
    rotateBoneAxis(B.Head, right, p * 0.2 + F.head);
    if (F.twist) rotateBoneAxis(B.spine_03, UP, -F.twist);
    // Rückstoß drückt die rechte Schulter zurück; der Hals gleicht aus, der Kopf bleibt auf dem Ziel
    this.recoil(dt);
    const K = this.kickX;
    if (Math.abs(K) > 1e-3) {
      rotateBoneAxis(B.spine_03, right, K * 0.04);
      rotateBoneAxis(B.spine_03, UP, -K * 0.055);
      rotateBoneAxis(B.neck_01, right, -K * 0.034);
      rotateBoneAxis(B.neck_01, UP, K * 0.055);
    }
    // Schwung aus dem Oberkörper um die Achse durch den Kopf: Er bleibt an seinem Platz und auf dem Ziel
    const A = s.action;
    if (A.twist || A.lean) {
      rotateBoneAxis(B.spine_02, right, -A.lean);
      const axis = B.Head.getWorldPosition(new THREE.Vector3()).sub(B.spine_01.getWorldPosition(_v2)).normalize();
      rotateBoneAxis(B.spine_01, axis, A.twist * 0.9);
      rotateBoneAxis(B.spine_03, axis, A.twist * 0.1);
      rotateBoneAxis(B.neck_01, axis, -A.twist);
      rotateBoneAxis(B.neck_01, right, A.lean);
    }
    this.fitHead(root, s, dt);
    this.legs(dt);
    if (s.armed === 'none') {
      this.weaponHolder.visible = false;
      this.freeHands(root);
      return;
    }
    this.weaponHolder.visible = !s.empty;
    // Nachladen: Magazinschacht nach links zur Hand drehen, Waffe etwas heranziehen
    const tilt = s.gun?.tilt ?? 0;
    // Waffe relativ zur Brust in Körperkoordinaten
    const chest = B.spine_03.getWorldPosition(new THREE.Vector3());
    root.worldToLocal(chest);
    const pistol = s.armed === 'pistol';
    const melee = s.armed === 'melee';
    const off = pistol ? new THREE.Vector3(0.05, 0.1, -0.46) : melee ? A.off.clone() : new THREE.Vector3(0.105, 0.12, -0.345);
    off.z += K * 0.034 + tilt * (pistol ? 0.1 : 0.03);
    off.y -= tilt * 0.03;
    if (A.dip) off.add(_v2.set(0, -0.26, 0.06).multiplyScalar(A.dip));
    // Laufen: Waffe wippt im Schritt mit und hängt beim Rennen etwas tiefer, solange nicht geschossen wird
    const ready = s.firing || this.pull < 0.6 || tilt > 0 ? 1 : 0;
    this.raised += (ready - this.raised) * (1 - Math.exp(-dt * (ready ? 22 : 5)));
    const low = melee ? 0 : this.upright * (1 - this.raised);
    const calm = 1 - 0.7 * this.raised;
    off.x += this.step * 0.012 * calm;
    off.y += this.beat * 0.022 * calm - low * 0.05;
    if (melee) off.add(_v2.set(-0.02, 0.02, -0.07).multiplyScalar(this.step * this.upright));
    const aimQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(p + tilt * 0.3 + K * (pistol ? 0.13 : 0.035), tilt * 0.2 + this.kickSide * K, -tilt * 0.45));
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(_v2.set(1, 0, 0), p);
    aimQ.multiply(_q1.setFromEuler(_leanE.set(-this.beat * 0.03 * calm - low * 0.1 - this.dip * 1.6, this.step * 0.025 * calm + low * 0.06 + this.lagYaw * 0.3, -this.step * 0.04 * calm - this.lagYaw * 0.35, 'XYZ')));
    off.y -= this.dip * 0.4;
    if (melee) aimQ.multiply(_q1.setFromEuler(A.rot));
    if (A.dip) aimQ.multiply(_q1.setFromAxisAngle(_v2.set(1, 0, 0), -0.6 * A.dip));
    off.applyQuaternion(pitchQ);
    this.weaponHolder.position.copy(chest).add(off);
    this.weaponHolder.quaternion.copy(aimQ);
    this.weaponHolder.updateMatrixWorld(true);
    if (s.gun?.left && !melee) {
      // Liegt der vordere Griff zu weit weg, kommt die Waffe näher heran, statt dass der linke Arm durchgestreckt ist
      const sh = B.upperarm_l.getWorldPosition(_v1), el = B.lowerarm_l.getWorldPosition(_v2);
      const arm = sh.distanceTo(el) + el.distanceTo(B.hand_l.getWorldPosition(_v3));
      const far = sh.distanceTo(this.weaponHolder.localToWorld(_v3.copy(s.gun.left.p))) / arm - 0.9;
      // weicher Einsatz, damit nichts ruckt
      const pull = Math.min(0.1, far > 0 ? (far * far) / (far + 0.03) : 0) * arm;
      if (pull > 1e-4) {
        this.weaponHolder.position.add(_v3.set(0, 0, pull / root.getWorldScale(_v2).x).applyQuaternion(aimQ));
        this.weaponHolder.updateMatrixWorld(true);
      }
    }
    // Hände an die Waffe (IK); Ellbogen nach unten/außen
    const bodyPt = (x: number, y: number, z: number) => root.localToWorld(new THREE.Vector3(x, y, z));
    const holdQ = this.weaponHolder.getWorldQuaternion(new THREE.Quaternion());
    const place = (side: 'l' | 'r', g: Grasp, pole: THREE.Vector3, grip = 1) => {
      const hand = B[`hand_${side}`];
      const to = this.weaponHolder.localToWorld(g.p.clone());
      // Das Schlüsselbein geht ein Stück mit zur Waffe
      const cl = B[`clavicle_${side}`];
      const from = B[`upperarm_${side}`].getWorldPosition(new THREE.Vector3()).sub(cl.getWorldPosition(_v5));
      const reach = to.clone().sub(_v5).normalize().multiplyScalar(from.length());
      rotateBoneWorld(cl, from, reach.lerp(from, 1 - SHRUG).clone());
      const q = holdQ.clone().multiply(g.q);
      // Ellbogen in die Verlängerung der Hand schieben, dann knickt das Handgelenk am wenigsten
      pole.lerp(_v5.set(0, -0.8, 0).applyQuaternion(q).add(to), 0.5);
      solveArm(B[`upperarm_${side}`], B[`lowerarm_${side}`], hand, to, pole);
      this.arms.align(side);
      hand.quaternion.copy(hand.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(q));
      this.curl(side, g.c, grip);
      hand.updateMatrixWorld(true);
    };
    if (!s.gun) return;
    // Zum Ausholen über Kopf zeigt der Ellbogen nach außen statt nach unten
    const over = melee ? Math.max(0, Math.min(1, A.off.y / 0.3)) : 0;
    const grip = melee ? s.gun.right : { ...s.gun.right, c: this.trigger(s.gun.right.c) };
    const out = s.armed === 'gun' ? 0.35 : 0;
    place('r', grip, bodyPt(chest.x + 0.75 + out + over * 0.45, chest.y - 1.2 + out + over * 1.1, chest.z + 0.4 - over * 0.3), 1 - A.open);
    if (melee) {
      // beim Rennen eine lockere Faust statt gespreizter Finger
      this.curl('l', RELAXED, 1 + 0.9 * this.upright);
      // freie Hand: Stift ziehen, Gegengewicht beim Ausholen
      if (A.leftW > 0.01) {
        const hand = B.hand_l.getWorldPosition(new THREE.Vector3());
        const to = root.localToWorld(_v2.copy(A.left).applyQuaternion(pitchQ).add(chest).clone());
        solveArm(B.upperarm_l, B.lowerarm_l, B.hand_l, hand.lerp(to, A.leftW), bodyPt(chest.x - 0.6, chest.y - 1.2, chest.z + 0.3));
      }
      return;
    }
    if (!s.gun.left) return;
    place('l', s.gun.left, bodyPt(chest.x - 0.6, chest.y - 1.2, chest.z + 0.3));
  }

  private gestW = 0;
  private gestT = 0;
  /** Ohne Waffe: locker gekrümmte Finger, dazu Winken und Jubeln */
  private freeHands(root: THREE.Object3D) {
    const k = 1 - this.emW;
    if (k > 0.01)
      for (const side of ['l', 'r'] as const) {
        const open = this.gestW > 0.02 && (side === 'r' || this.lastGesture === 'cheer') ? this.gestW : 0;
        const grip = (1 + 0.9 * this.upright) * (1 - 0.85 * open);
        for (const j of this.fingers[side]) {
          _q2.copy(j.rest).premultiply(_q1.setFromAxisAngle(j.axis, (RELAXED[j.i] * grip * Math.PI) / 180));
          j.bone.quaternion.slerp(_q2, k);
        }
      }
    if (this.em && !emoteClips.has(this.em.id)) this.lastGesture = this.em.id;
    if (this.gestW < 0.01 || !this.lastGesture) return;
    const chest = root.worldToLocal(this.bones.spine_03.getWorldPosition(new THREE.Vector3()));
    this.gesture(this.gestW, this.gestT, root, chest); // klingt nach dem Ende noch kurz aus
  }
  private lastGesture: EmoteId | null = null;

  /**
   * Gelenke einer Kette gleichmäßig drehen, bis der letzte Knochen die Welt-Drehung `to` hat. Alle drehen um dieselbe Achse,
   * deshalb reichen die Drehungen von vorher: Die Matrizen darunter werden nur einmal neu berechnet.
   */
  private turn(bones: readonly string[], to: THREE.Quaternion, w = 1) {
    const B = this.bones,
      first = B[bones[0]];
    const up = first.parent!.getWorldQuaternion(_turnP);
    _q2.copy(up);
    for (const n of bones) _q2.multiply(B[n].quaternion);
    const d = _q1.copy(_q2).invert().premultiply(to);
    if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w);
    const sin = Math.hypot(d.x, d.y, d.z);
    if (sin < 1e-5) return void first.updateMatrixWorld(true);
    const axis = new THREE.Vector3(d.x, d.y, d.z).divideScalar(sin),
      angle = ((2 * Math.atan2(sin, d.w)) / bones.length) * w;
    if (Math.abs(angle) >= 1e-5) {
      const R = _q3.setFromAxisAngle(axis, angle);
      for (const n of bones) {
        const q = B[n].quaternion,
          own = _q2.copy(q);
        // lokal = Eltern⁻¹ · R · Eltern · lokal, mit der Lage vor dem Drehen
        q.premultiply(up).premultiply(R).premultiply(_q1.copy(up).invert());
        up.multiply(own);
      }
    }
    first.updateMatrixWorld(true);
  }

  /**
   * Oberkörper mit Waffe: Die Brust bleibt in der Haltung des Anschlags, neigt sich mit dem Tempo nach vorn und schwingt
   * so gegen die Beine wie in der Aufnahme – mit Waffe gedämpft, sonst wandert der Lauf. Der Kopf bleibt auf dem Ziel.
   */
  private steady(s: RigInput, root: THREE.Object3D, dt: number) {
    const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
    const free = s.armed === 'melee' || s.armed === 'none';
    const G = this.gait,
      crouch = Math.min(1, s.duck),
      go = G.move * Math.max(G.run, 0.4) * (1 - crouch);
    // Gewehr: linke Schulter vor, rechte zurück, sonst klemmt der rechte Arm zwischen Schulter und Griff
    this.blade += ((s.armed === 'gun' ? BLADE : 0) - this.blade) * (dt <= 0 ? 1 : 1 - Math.exp(-10 * dt));
    const ahead = s.fwd / Math.max(1.4, s.speed),
      aside = s.side / Math.max(1.4, s.speed);
    // Schwung der Aufnahme (Körperraum) → Raum der Figur (vorne = −z)
    const w = G.pose.sway;
    const r = _leanE.setFromQuaternion(_q3.set(-w.x, w.y, -w.z, w.w), 'YXZ');
    const swing = _q2.setFromEuler(free ? r.set(r.x * 0.45, r.y * 1.25, r.z * 0.5, 'YXZ') : r.set(r.x * 0.25, r.y * 0.55, r.z * 0.35, 'YXZ')).clone();
    const want = new THREE.Quaternion()
      .setFromEuler(_leanE.set(-(0.05 + 0.13 * Math.max(0, ahead) - 0.03 * Math.min(0, ahead)) * go - 0.3 * crouch - this.dip * 1.5 - 0.06 * G.fly, this.lagYaw * 0.8, -aside * 0.05 * go, 'YXZ'))
      .multiply(swing)
      .multiply(_q3.setFromAxisAngle(UP, -this.blade))
      .multiply(stance!.chest);
    const k = 1 - this.emW;
    this.turn(SPINE, rootQ.clone().multiply(want), k);
    const head = new THREE.Quaternion().setFromEuler(_leanE.set(-0.05 * go - 0.06 * crouch, 0, aside * 0.015 * go)).multiply(stance!.head);
    this.turn(NECK, rootQ.multiply(head), k);
  }

  /** Freie Arme schwingen wie in der Aufnahme */
  private swingArms(w: number) {
    const G = this.gait;
    this.play('armsWalk', G.phase, true, G.move * (1 - G.run) * 0.75 * w, ARM_BONES);
    this.play('runF', G.phase, true, G.move * G.run * 0.9 * w, ARM_BONES);
    if (G.fly > 0.01) this.play(G.run > 0.5 ? 'leap' : 'hop', G.airT, false, G.fly * 0.55 * w, ARM_BONES);
    this.bones.spine_03.updateMatrixWorld(true);
  }
  /** Hängende Arme sind nie ganz durchgestreckt: kurz vor der Streckung bleibt der Ellbogen leicht gebeugt */
  private easeElbows(root: THREE.Object3D, both: boolean) {
    const B = this.bones,
      w = 1 - this.emW;
    for (const side of both ? (['l', 'r'] as const) : (['l'] as const)) {
      const sh = B[`upperarm_${side}`].getWorldPosition(new THREE.Vector3()),
        el = B[`lowerarm_${side}`].getWorldPosition(_v2),
        hand = B[`hand_${side}`].getWorldPosition(new THREE.Vector3());
      const l = sh.distanceTo(el) + el.distanceTo(hand),
        d = sh.distanceTo(hand) / l,
        over = d - 0.94;
      if (over <= 0) continue;
      const to = 0.94 + 0.035 * (1 - Math.exp(-over / 0.035));
      const x = side === 'l' ? -1 : 1;
      const pole = root.localToWorld(_v3.set(x * 0.55, 0.9, 1.4)).clone();
      const q = B[`hand_${side}`].getWorldQuaternion(new THREE.Quaternion());
      solveArm(B[`upperarm_${side}`], B[`lowerarm_${side}`], B[`hand_${side}`], hand.sub(sh).multiplyScalar(1 + (to / d - 1) * w).add(sh), pole);
      B[`hand_${side}`].quaternion.copy(B[`lowerarm_${side}`].getWorldQuaternion(_q1).invert().multiply(q));
      B[`hand_${side}`].updateMatrixWorld(true);
    }
  }
  private play(name: string, t: number, wrap: boolean, w: number, bones: readonly string[]) {
    if (w < 0.004) return;
    const m = motion(name),
      at = spot(m, t, wrap);
    for (const n of bones) {
      const q = m.tracks[n]?.q;
      if (q) this.bones[n].quaternion.slerp(readQ(q, at, _q1), Math.min(1, w));
    }
  }

  /** Zombies: Haltung, Kopf und Arme der eigenen Gangart, Schläge aus mehreren Aufnahmen */
  private shamble(s: RigInput, root: THREE.Object3D, dt: number) {
    const G = this.gait,
      chest = _q3.set(0, 0, 0, 1).clone();
    const layer = (m: Motion, t: number, wrap: boolean, w: number, trunk = 1) => {
      if (w < 0.004) return;
      const at = spot(m, t, wrap);
      chest.slerp(readQ(m.tracks.chest.q!, at, _q1), Math.min(1, w) * trunk);
      this.play(m.name, t, wrap, w, ZOMBIE_BONES);
    };
    this.idleT += dt * this.style.beat;
    const idle = motion(this.style.idle);
    layer(idle, this.idleT / idle.dur, true, 1);
    // Arme und Rumpf kommen träger in Gang als die Beine
    const k = dt <= 0 ? 1 : 1 - Math.exp(-6 * dt);
    this.zGo += (G.move - this.zGo) * k;
    this.zRun += (G.run - this.zRun) * k;
    layer(motion(this.style.walk), G.phase, true, this.zGo);
    layer(motion(this.style.run), G.phase, true, this.zGo * this.zRun);
    // Schlag: bei jedem neuen Angriff eine andere Aufnahme, der Treffer sitzt kurz nach dem Beginn
    if (s.attack > this.hit + 0.3) this.hitClip = `zHit${1 + ((+this.hitClip.slice(4) + Math.floor(Math.random() * 3)) % 4)}`;
    this.hit = s.attack;
    let strike = 0;
    if (s.attack > 0) {
      const p = 1 - s.attack;
      strike = smooth(0, 0.12, p + 0.05) * (1 - smooth(0.68, 1, p));
      layer(motion(this.hitClip), 0.14 + p * 0.86, false, strike, 0.7);
    }
    const rootQ = root.getWorldQuaternion(new THREE.Quaternion());
    this.turn(SPINE, _qT.copy(rootQ).multiply(_q3.setFromAxisAngle(UP, Math.PI)).multiply(chest));
    // Kopf hebt sich zum Opfer, statt mit der Brust zum Boden zu zeigen
    this.turn(NECK, rootQ.multiply(stance!.head), 0.3 + 0.25 * this.zGo + 0.35 * strike);
    this.curl('l', CLAWS, 1);
    this.curl('r', CLAWS, 1);
  }
  private zGo = 0;
  private zRun = 0;
  private idleT = Math.random() * 9;

  /** Fingergelenke beugen */
  private curl(side: 'l' | 'r', c: number[], grip: number) {
    for (const j of this.fingers[side]) {
      j.bone.quaternion.copy(j.rest).premultiply(_q1.setFromAxisAngle(j.axis, (c[j.i] * grip * Math.PI) / 180));
      if (j.extra) j.bone.quaternion.premultiply(_q1.setFromAxisAngle(j.extra.axis, ((c[j.extra.i] ?? 0) * Math.PI) / 180));
    }
  }

  private blade = 0;
  private step = 0;
  private beat = 0;
  /** Zeit seit dem letzten Schuss: Beim Rennen hängt die Waffe etwas tiefer, zum Schießen kommt sie hoch */
  private raised = 0;

  // ------------------------------------------------------------------ Beine

  private readonly gin: GaitInput = { vx: 0, vz: 0, speed: 0, moving: false, onGround: true, vy: 0, duck: 0, scale: 1, x: 0, y: 0, z: 0, yaw: 0, sx: 0, sz: 0, stillW: 0 };
  private restW = 0;
  /** Beinarbeit weiterrechnen und das Becken setzen */
  private walk(s: RigInput, root: THREE.Object3D, moving: boolean, dt: number) {
    const i = this.gin,
      B = this.bones,
      e = root.matrixWorld.elements;
    // ohne Waffe, in der Hocke und beim Legen steht die Figur wie in der ruhenden Haltung, sonst im Anschlag
    const rest = s.planting || (s.armed === 'none' && !s.zombie) ? 1 : Math.min(1, s.duck);
    this.restW += (rest - this.restW) * (dt <= 0 ? 1 : 1 - Math.exp(-12 * dt));
    this.readStill();
    i.vx = -s.side;
    i.vz = s.fwd;
    i.speed = s.speed;
    i.moving = moving;
    i.onGround = s.onGround;
    i.vy = s.vy ?? 0;
    i.duck = s.planting ? 0 : Math.min(1, s.duck);
    i.x = e[12];
    i.y = e[13];
    i.z = e[14];
    i.scale = Math.hypot(e[4], e[5], e[6]);
    i.yaw = Math.atan2(e[8], e[10]) + Math.PI;
    i.sx = -this.fit.x;
    i.sz = -this.fit.z;
    i.stand = s.zombie ? this.style.idle : 'stand';
    i.walk = s.zombie ? this.style.walk : undefined;
    i.run = s.zombie ? this.style.run : undefined;
    i.still = this.still;
    i.stillW = this.restW;
    i.floor = s.floor;
    this.gait.update(i, dt);
    const o = this.gait.pose,
      w = this.emW,
      pel = B.pelvis;
    const q = _q2.copy(o.pelvis);
    if (w > 0.001) q.slerp(this.still.pelvis, w);
    pel.parent!.getWorldQuaternion(_q3).invert();
    pel.quaternion.copy(_q3.multiply(this.object.getWorldQuaternion(_q1)).multiply(q));
    // nur was hier gebraucht wird; den ganzen Körper rechnet `pose` nach dem Neigen neu
    for (const b of [pel, B.thigh_l, B.thigh_r]) b.updateWorldMatrix(false, false);
    // Hüftgelenke an die Stelle der Aufnahme schieben
    const mid = _v1.setFromMatrixPosition(B.thigh_l.matrixWorld).add(_v2.setFromMatrixPosition(B.thigh_r.matrixWorld)).multiplyScalar(0.5);
    const to = this.object.localToWorld(_v3.copy(o.hip).lerp(this.still.hip, w));
    const par = pel.parent!;
    pel.position.add(par.worldToLocal(to).sub(par.worldToLocal(mid)));
  }

  /** Beinhaltung der ruhenden Animation (Stand ohne Waffe, Hocke, Bombe, Geste) in den Körperraum übertragen */
  private readStill() {
    const S = this.still,
      B = this.bones,
      inv = _attachM.copy(this.object.matrixWorld).invert();
    this.object.getWorldQuaternion(_q3).invert();
    const at = (n: string, out: THREE.Vector3) => out.setFromMatrixPosition(B[n].matrixWorld).applyMatrix4(inv);
    at('thigh_l', S.hip).add(at('thigh_r', _v1)).multiplyScalar(0.5);
    B.pelvis.getWorldQuaternion(S.pelvis).premultiply(_q3);
    S.sway.set(0, 0, 0, 1);
    (['l', 'r'] as const).forEach((n, k) => {
      const f = S.foot[k];
      at(`foot_${n}`, f.p);
      at(`calf_${n}`, f.knee);
      B[`foot_${n}`].getWorldQuaternion(f.q).premultiply(_q3);
      f.ball.copy(B[`ball_${n}`].quaternion);
    });
    bend(S);
  }

  /** Beine von der Hüfte zu den Füßen: Ballen am Boden fest, die Ferse hebt sich, wenn das Bein sonst nicht reicht */
  private legs(dt: number) {
    const G = this.gait,
      B = this.bones,
      i = this.gin,
      K = i.scale,
      max = LEG * 0.996 * K,
      em = this.emW;
    const foot = this.footW;
    let need = 0;
    for (let k = 0; k < 2; k++) {
      const F = G.feet[k],
        f = G.pose.foot[k],
        o = foot[k];
      _q1.setFromAxisAngle(UP, F.yaw);
      o.q.copy(_q1).multiply(f.q);
      const toBall = o.toBall.set(0, BALL * K, 0).applyQuaternion(o.q);
      o.ankle.set(F.at.x - toBall.x, i.y + (f.p.y + F.lift) * K + F.floor, F.at.z - toBall.z);
      o.line.copy(f.line).applyQuaternion(_q1);
      o.pole.copy(f.pole).applyQuaternion(_q1);
      if (em > 0.001) {
        const S = this.still.foot[k];
        o.ankle.lerp(this.object.localToWorld(_v1.copy(S.p)), em);
        this.object.getWorldQuaternion(_q2);
        o.q.slerp(_q3.copy(_q2).multiply(S.q), em);
        o.line.lerp(_v1.copy(S.line).applyQuaternion(_q2), em).normalize();
        o.pole.lerp(_v1.copy(S.pole).applyQuaternion(_q2), em).normalize();
        toBall.set(0, BALL * K, 0).applyQuaternion(o.q);
      } else if (i.onGround) {
        // Zehen nicht in den Boden: Fuß flacher stellen, der Ballen bleibt an seiner Stelle
        const h = i.y + F.floor + BALL_UP * K - o.ankle.y;
        if (toBall.y < h) {
          _v1.copy(toBall).normalize();
          // höchstens 40° drehen, den Rest hebt der Knöchel
          const l = BALL * K,
            from = Math.asin(Math.max(-1, toBall.y / l)),
            to = Math.min(from + 0.7, Math.asin(Math.max(-1, Math.min(0, h / l))));
          _v2.set(toBall.x + Math.sin(F.yaw) * 0.02, 0, toBall.z + Math.cos(F.yaw) * 0.02).setLength(Math.cos(to) * l);
          toBall.set(_v2.x, Math.sin(to) * l, _v2.z);
          o.ankle.y += Math.max(0, h - toBall.y);
          o.q.premultiply(_q2.setFromUnitVectors(_v1, _v2.copy(toBall).normalize()));
          o.ankle.x = F.at.x - toBall.x;
          o.ankle.z = F.at.z - toBall.z;
        }
      }
      o.ball.copy(o.ankle).add(toBall);
      const hip = o.hip.setFromMatrixPosition(B[k ? 'thigh_r' : 'thigh_l'].matrixWorld);
      // Ferse heben
      if (hip.distanceTo(o.ankle) > max) {
        _v1.copy(toBall).normalize();
        for (let n = 0; n < 4; n++) {
          _v2.subVectors(o.ankle, hip).setLength(max).add(hip);
          o.ankle.copy(_v3.subVectors(_v2, o.ball).setLength(BALL * K).add(o.ball));
        }
        o.q.premultiply(_q1.setFromUnitVectors(_v1, _v2.subVectors(o.ball, o.ankle).normalize()));
        const far = hip.distanceTo(o.ankle);
        if (far > max && (F.down || (i.onGround && f.p.y < G.pose.foot[1 - k].p.y))) {
          // Hüfte senken, bis der stehende Fuß erreicht ist
          const flat = Math.hypot(o.ankle.x - hip.x, o.ankle.z - hip.z);
          need = Math.max(need, hip.y - o.ankle.y - Math.sqrt(Math.max(0.01, max * max - flat * flat)));
        }
      }
    }
    need = Math.min(0.055 * K, need);
    this.sink += (need - this.sink) * (dt <= 0 ? 1 : 1 - Math.exp(-(need > this.sink ? 30 : 10) * dt));
    if (this.sink > 1e-3) {
      this.object.position.y -= this.sink / K;
      this.object.updateMatrixWorld(true);
    }
    for (let k = 0; k < 2; k++) {
      const o = foot[k],
        s = k ? 'r' : 'l';
      const thigh = B[`thigh_${s}`],
        calf = B[`calf_${s}`],
        ft = B[`foot_${s}`];
      const hip = o.hip.setFromMatrixPosition(thigh.matrixWorld);
      const a = THIGH * K,
        b = CALF * K;
      const dir = _v1.subVectors(o.ankle, hip),
        // kurz vor der vollen Streckung weich auslaufen, sonst schlägt das Knie durch
        d = softReach(Math.max(dir.length(), 0.25 * K), a + b);
      dir.normalize();
      // Beugerichtung der Aufnahme, mit dem Bein mitgedreht
      const pole = _v2.copy(o.pole).applyQuaternion(_q1.setFromUnitVectors(o.line, dir));
      pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const cos = Math.min(1, Math.max(-1, (a * a + d * d - b * b) / (2 * a * d))),
        sin = Math.sqrt(1 - cos * cos);
      const x = _v4.crossVectors(pole, dir).normalize();
      const up = _v3.copy(dir).multiplyScalar(cos).addScaledVector(pole, sin); // Oberschenkel
      const lo = _v5.copy(dir).multiplyScalar(d).addScaledVector(up, -a).normalize(); // Unterschenkel
      const qT = _qT.setFromRotationMatrix(_attachM.makeBasis(x, up, _bz.crossVectors(x, up)));
      const qC = _qC.setFromRotationMatrix(_attachM.makeBasis(x, lo, _bz.crossVectors(x, lo)));
      thigh.quaternion.copy(thigh.parent!.getWorldQuaternion(_q1).invert().multiply(qT));
      calf.quaternion.copy(_q1.copy(qT).invert().multiply(qC));
      ft.quaternion.copy(_q1.copy(qC).invert().multiply(o.q));
      B[`ball_${s}`].quaternion.copy(G.pose.foot[k].ball);
      if (em > 0.001) B[`ball_${s}`].quaternion.slerp(this.still.foot[k].ball, em);
      thigh.updateMatrixWorld(true);
    }
  }
  private sink = 0;
  private readonly footW = [0, 1].map(() => ({ ankle: new THREE.Vector3(), ball: new THREE.Vector3(), toBall: new THREE.Vector3(), line: new THREE.Vector3(), pole: new THREE.Vector3(), hip: new THREE.Vector3(), q: new THREE.Quaternion() }));

  /** Federn: Treffer-Zucken, Abfedern nach der Landung, Nachlaufen des Oberkörpers beim Drehen */
  private springs(s: RigInput, dt: number) {
    if (s.landed && s.landed > 1.5) this.dipV += Math.min(1.5, (s.landed - 0.8) * 0.2);
    const yaw = this.gin.yaw;
    const turned = this.lastYaw === null || dt <= 0 ? 0 : wrapAngle(yaw - this.lastYaw);
    this.lastYaw = yaw;
    this.lagYaw = Math.max(-0.22, Math.min(0.22, (this.lagYaw - turned) * Math.exp(-11 * dt)));
    for (let t = Math.min(dt, 0.25); t > 1e-6; ) {
      const h = Math.min(t, 1 / 120);
      for (const k of ['back', 'twist', 'head'] as const) {
        this.flV[k] += (-260 * this.fl[k] - 19 * this.flV[k]) * h;
        this.fl[k] += this.flV[k] * h;
      }
      this.dipV += (-210 * this.dip - 20 * this.dipV) * h;
      this.dip = Math.max(-0.01, Math.min(0.09, this.dip + this.dipV * h));
      t -= h;
    }
  }

  /** Schuss: Stärke 1 = Sturmgewehr */
  kick(strength: number) {
    this.kickV += 55 * strength;
    this.kickSide = (Math.random() - 0.5) * 0.03;
    this.pull = 0;
  }
  private recoil(dt: number) {
    this.pull += dt;
    for (let t = Math.min(dt, 0.25); t > 1e-6; ) {
      const h = Math.min(t, 1 / 120);
      this.kickV += (-900 * this.kickX - 36 * this.kickV) * h;
      this.kickX += this.kickV * h;
      t -= h;
    }
  }
  /** Zeigefinger: liegt locker am Abzug, krümmt sich beim Schuss */
  private trigger(c: number[]): number[] {
    const k = 1 - smooth(0.05, 0.16, this.pull);
    const add = -11 + 17 * k;
    return c.map((v, i) => (i < 3 ? v + add * (i === 2 ? 0.5 : 1) : v));
  }

  /**
   * Kopf dorthin bringen, wo der Server ihn trifft (hitbox.ts): Figur waagerecht nachführen und anheben oder senken;
   * die Füße bleiben danach am Boden (`legs`). Vom Auf und Ab beim Laufen und vom Federn bleiben nur wenige Zentimeter.
   */
  private fitHead(root: THREE.Object3D, s: RigInput, dt: number) {
    const B = this.bones;
    const e = root.worldToLocal(B.Head.localToWorld(_v1.set(0, SKULL, 0)));
    const y = 1.66 * (hullHeight(s.duck) / MOVEMENT.standHeight) + Math.max(-0.015, Math.min(0.015, this.gait.bob * 0.4)) - Math.min(0.065, this.dip) - 0.03 * this.upright;
    // kleine Schwünge bleiben, größere Abweichungen (Anlaufen, Hocken) werden schnell ausgeglichen
    const err = Math.hypot(e.x, e.z + 0.02);
    const k = dt <= 0 ? 1 : 1 - Math.exp(-(8 + 34 * smooth(0.015, 0.05, err)) * dt);
    // object.position enthält schon die Neigung um den Kopf, die ihn nicht verschiebt
    const own = 1 - this.emW; // eine Geste darf den Kopf bewegen
    this.fit.x += (Math.max(-0.3, Math.min(0.3, this.fit.x - e.x)) * own - this.fit.x) * k;
    this.fit.z += (Math.max(-0.3, Math.min(0.3, this.fit.z - 0.02 - e.z)) * own - this.fit.z) * k;
    this.object.position.y += Math.max(-0.45, Math.min(0.45, y - e.y)) * own;
    this.object.updateMatrixWorld(true);
  }
  private readonly fit = { x: 0, z: 0 };
  /** Anteil Laufzyklus */
  private upright = 0;

  /** Anlaufen und Bremsen: Körper legt sich in die Bewegung, gedreht um den Kopf, damit er in seiner Trefferzone bleibt */
  private lean(s: RigInput, dt: number) {
    if (dt <= 0 || s.zombie || s.planting) {
      this.vF = s.fwd;
      this.vS = s.side;
      this.leanF = this.leanS = 0;
      this.object.position.set(this.fit.x, 0, this.fit.z);
      return;
    }
    const k = 1 - Math.exp(-6.5 * dt),
      j = 1 - Math.exp(-14 * dt);
    this.vF += (s.fwd - this.vF) * k;
    this.vS += (s.side - this.vS) * k;
    const lim = (v: number) => Math.max(-0.13, Math.min(0.13, v * 0.04)) * (1 - 0.6 * s.duck);
    this.leanF += (lim(s.fwd - this.vF) - this.leanF) * j;
    this.leanS += (lim(s.side - this.vS) - this.leanS) * j;
    const h = 1.66 - 0.45 * s.duck;
    _q1.setFromEuler(_leanE.set(-this.leanF, 0, -this.leanS));
    this.object.quaternion.premultiply(_q1);
    this.object.position.set(this.fit.x, h, this.fit.z).sub(_v2.set(0, h, 0).applyQuaternion(_q1));
  }

  // ------------------------------------------------------------------ Tod

  /** Vor dem ersten Bild als Leiche setzen: Tempo und tödlicher Treffer */
  deathVel = new THREE.Vector3();
  blow: Blow | null = null;

  /** Fällt der Körper noch? */
  get falling() {
    return !!this.fall && !this.fall.body.asleep;
  }
  /** Tod nicht gesehen: gleich liegend zeigen */
  get unseen() {
    return !this.posedOnce;
  }

  private die() {
    const seen = this.posedOnce;
    if (!seen) {
      this.object.rotation.set(0, Math.PI, 0);
      this.blend({ 'idle:lo': 1, 'idle:up': 1 }, 0);
      this.animate(0);
    }
    const B = this.bones;
    this.object.updateWorldMatrix(true, true);
    const pts = {} as Record<PointName, THREE.Vector3>;
    for (const [k, n] of Object.entries(POINT_BONES)) pts[k as PointName] = B[n].getWorldPosition(new THREE.Vector3());
    pts.head = B.Head.localToWorld(new THREE.Vector3(0, SKULL, 0));
    const scale = this.object.getWorldScale(new THREE.Vector3()).y;
    const ground = this.ground ?? flatGround(this.object.parent!.getWorldPosition(new THREE.Vector3()).y);
    const mid = pts.hipL.clone().add(pts.hipR).multiplyScalar(0.5);
    this.fall = {
      body: new Ragdoll(pts, ground, scale, seen ? this.deathVel : undefined, seen ? this.blow : null),
      bones: FALL_BONES.map(([n, parent, seg, seg2, k]) => ({ bone: B[n], parent, seg, seg2, k: k ?? 0, q0: B[n].getWorldQuaternion(new THREE.Quaternion()), local: B[n].quaternion.clone(), now: new THREE.Quaternion() })),
      offset: B.pelvis.getWorldPosition(new THREE.Vector3()).sub(mid),
      pelvis: B.pelvis.position.clone(),
      rootQ: B.pelvis.parent!.getWorldQuaternion(new THREE.Quaternion()).invert(),
    };
    this.sphere = this.mesh.boundingSphere;
    this.mesh.boundingSphere = new THREE.Sphere();
    this.weaponHolder.visible = false;
    this.rested = false;
    if (!seen) this.fall.body.settle();
  }
  private sphere: THREE.Sphere | null = null;
  private rested = false;

  /** Skelett auf den fallenden Körper legen */
  private layDown() {
    const F = this.fall!;
    if (this.rested) return;
    this.rested = F.body.asleep;
    const { turn } = F.body;
    const world = new Map<string, THREE.Quaternion>();
    for (const b of F.bones) {
      _q1.copy(turn[b.seg]);
      if (b.seg2) _q1.slerp(turn[b.seg2], b.k);
      b.now.copy(_q1).multiply(b.q0);
      b.bone.quaternion.copy(b.parent ? _q2.copy(world.get(b.parent)!).invert() : F.rootQ).multiply(b.now);
      world.set(b.bone.name, b.now);
    }
    const mid = F.body.at(P.hipL, _v1).add(F.body.at(P.hipR, _v2)).multiplyScalar(0.5);
    mid.add(_v2.copy(F.offset).applyQuaternion(turn.pelvis));
    this.bones.pelvis.position.copy(this.bones.pelvis.parent!.worldToLocal(mid));
    // Hüllkugel mitführen, sonst verschwindet die Leiche am Bildrand
    const S = this.mesh.boundingSphere!;
    S.center.copy(this.mesh.worldToLocal(F.body.at(P.waist, _v1)));
    S.radius = (1.25 * F.body.scale) / this.mesh.matrixWorld.getMaxScaleOnAxis();
  }

  /**
   * Treffer auf der Oberfläche: Einschuss an der Stelle, die ein Schuss durch `point` (Welt) trifft, bei starken
   * Waffen auch der Austritt. Liefert die Stelle in der Welt.
   */
  wound(point: THREE.Vector3, dir: THREE.Vector3, kind: WoundKind, strength: number, count = 1): THREE.Vector3 | null {
    this.object.updateWorldMatrix(true, true);
    const at = woundSpot(this.mesh, point, dir);
    if (!at) return null;
    this.wounds.add(at.bind, kind, strength);
    for (let i = 1; i < Math.min(count, 5); i++) {
      const q = _woundP.copy(point);
      q.x += (Math.random() - 0.5) * 0.3;
      q.y += (Math.random() - 0.5) * 0.4;
      q.z += (Math.random() - 0.5) * 0.3;
      const s = woundSpot(this.mesh, q, dir, false, 0.15);
      if (s) this.wounds.add(s.bind, kind, strength);
    }
    if (kind === 'bullet' && strength > 0.7) {
      const out = woundSpot(this.mesh, point, dir, true);
      if (out) this.wounds.add(out.bind, 'bullet', strength * 1.3);
    }
    return at.world;
  }
  /** Einmalig, sobald eine verwundete Figur liegen bleibt: Stelle für die Blutlache */
  takeRest(): THREE.Vector3 | null {
    if (!this.fall || !this.rested || this.restTaken || !this.wounds.count) return null;
    this.restTaken = true;
    return this.fall.body.at(P.waist, new THREE.Vector3()).lerp(this.fall.body.at(P.head, new THREE.Vector3()), 0.35);
  }
  private restTaken = false;

  /** Wieder aufstehen (nächste Runde): Knochen zurücksetzen, die der Mixer nicht von selbst neu schreibt */
  private revive() {
    const F = this.fall!;
    for (const b of F.bones) b.bone.quaternion.copy(b.local);
    this.bones.pelvis.position.copy(F.pelvis);
    // null: three berechnet sie beim nächsten Bild neu
    this.mesh.boundingSphere = this.sphere as THREE.Sphere;
    this.fall = null;
    this.restTaken = false;
    this.wounds.clear();
    this.blow = null;
    this.kickX = this.kickV = this.leanF = this.leanS = 0;
    this.dip = this.dipV = this.sink = 0;
    this.gait.reset();
  }
  /** Leiche liegt plötzlich woanders (Karte/Runde gewechselt): beim nächsten Bild neu ablegen */
  relocate() {
    if (this.fall) this.revive();
    this.posedOnce = false;
  }

  /** Treffer: back = Anteil von vorne (+1) bis hinten (−1), side = von rechts (+1) / links (−1) */
  /**
   * Objekt an einen Knochen hängen. pos/rot sind im Modellraum der Bind-Pose angegeben
   * (vorne = +Z), das Objekt folgt danach jeder Animation.
   */
  attach(obj: THREE.Object3D, boneName: string, pos: THREE.Vector3, rot = new THREE.Euler()): boolean {
    const bone = this.bones[boneName];
    const i = bone ? this.skeleton.bones.indexOf(bone) : -1;
    if (!bone || i < 0) return false;
    _attachM.compose(pos, _attachQ.setFromEuler(rot), _one);
    obj.matrixAutoUpdate = false;
    obj.matrix.copy(this.skeleton.boneInverses[i]!).multiply(this.bindMatrix).multiply(_attachM);
    bone.add(obj);
    return true;
  }

  flinch(back: number, side: number, head: boolean, strength: number) {
    const a = Math.min(1, strength);
    const hit = (k: 'back' | 'twist' | 'head', v: number) => (this.flV[k] = Math.max(-14, Math.min(14, this.flV[k] + v * a)));
    hit('back', back * 8.5);
    hit('twist', side * 8);
    if (head) hit('head', back >= 0 ? 13 : -11);
  }

  dispose() {
    this.wounds.clear();
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
  }
}
