import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assetUrl, track } from './assets';
import { loadGltfJson } from './weaponModels';
import type { ActionPose } from './actions';
import type { Grasp, GunHands } from './charGun';
import { FINGERS } from './fparms';

/**
 * Geriggte, animierte Spielfiguren. Skelett und Animationen: Quaternius „Universal Base Characters“ + „Universal
 * Animation Library“ (CC0). Körper: fertige Modelle von Sketchfab (CC-BY, siehe CREDITS.md), von
 * tools/assets/prepare_figures.py auf dieses Skelett umgerechnet.
 *
 * - Je Figur EIN Netz mit einem Material (Farbe, Normalen, Verdeckung/Rauheit/Metall) → ein Draw Call plus Waffe;
 *   in der Ferne eine einfachere Fassung mit denselben Ecken.
 * - Animation: Unterkörper (Laufen/Ducken/Springen) und Oberkörper (Anschlag) getrennt gemischt;
 *   Arme greifen die Waffe per Zwei-Knochen-IK, der Oberkörper folgt Blick und Neigung.
 */

export const FIGURES = ['aegis', 'raven', 'survivor', 'zman', 'zwoman', 'hazmat', 'mutant'] as const;
export type Figure = (typeof FIGURES)[number];

interface FigureAsset {
  body: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
  /** Rückenfläche in Brusthöhe (Modellraum, hinten = −Z), für getragene Dinge */
  backZ: number;
  /** Augenpunkte im Modellraum (nur Zombies, für das Leuchten) */
  eyes: THREE.BufferGeometry | null;
}

const LOWER = new Set(['root', 'pelvis', 'spine_01', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']);

let skeletonScene: THREE.Object3D | null = null;
let clips = new Map<string, THREE.AnimationClip>();
const figures = new Map<Figure, FigureAsset>();
export let animSpeeds: Record<string, number> = { walk: 0.975, run: 5.357, crouchWalk: 0.75, zWalk: 1.05 };
let ready = false;
let loading: Promise<void> | null = null;
const readyCbs: (() => void)[] = [];

export function rigReady() {
  return ready;
}
export function onRigReady(cb: () => void) {
  if (ready) cb();
  else readyCbs.push(cb);
}

/** Lädt Körper, Animationen und Texturen (vom Ladebildschirm mitgezählt). */
export function preloadCharacters(): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const get = (p: string) => track(loadGltfJson(loader, assetUrl(`characters/${p}`)), `characters/${p}`);
  loading = Promise.all([get('anims.gltf.json'), get('body_male.gltf.json'), ...FIGURES.map((f) => get(`fig_${f}.gltf.json`))])
    .then(([anims, body, ...figs]) => {
      const ex = (anims.parser.json as { extras?: { speeds?: Record<string, number>; restPelvis?: number[] } }).extras;
      if (ex?.speeds) animSpeeds = { ...animSpeeds, ...ex.speeds };
      skeletonScene = body.scene;
      for (const n of ['Eyes', 'Brows']) skeletonScene.getObjectByName(n)?.removeFromParent();
      clips = prepareClips(anims.animations, body.scene, ex?.restPelvis?.[2] ?? 0.9167);
      const toWorld = (skeletonScene.getObjectByName('Body') as THREE.SkinnedMesh).matrixWorld;
      FIGURES.forEach((f, i) => figures.set(f, prepareFigure(f, figs[i].scene, toWorld)));
      ready = true;
      for (const cb of readyCbs.splice(0)) cb();
    })
    .catch((e: unknown) => {
      console.warn('Figuren konnten nicht geladen werden – nutze Ersatzfiguren', e);
    });
  return loading;
}

const texCache = new Map<string, THREE.Texture>();
const texLoader = new THREE.TextureLoader();
function figTex(file: string, srgb: boolean): THREE.Texture {
  let t = texCache.get(file);
  if (t) return t;
  let resolve!: () => void, reject!: (e: unknown) => void;
  void track(new Promise<void>((res, rej) => ((resolve = res), (reject = rej))), `characters/${file}`).catch(() => undefined);
  t = texLoader.load(assetUrl(`characters/${file}`), () => resolve(), undefined, (e) => reject(e));
  t.flipY = false; // glTF-UV-Konvention
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  texCache.set(file, t);
  return t;
}

function prepareFigure(name: Figure, scene: THREE.Object3D, toWorld: THREE.Matrix4): FigureAsset {
  const geo = (n: string) => (scene.getObjectByName(n) as THREE.Mesh).geometry;
  const body = geo('Body');
  const pos = body.getAttribute('position');
  const v = new THREE.Vector3();
  let backZ = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(toWorld);
    if (Math.abs(v.y - 1.25) < 0.12 && Math.abs(v.x) < 0.1) backZ = Math.min(backZ, v.z);
  }
  const orm = figTex(`fig_${name}_orm.jpg`, false);
  const material = new THREE.MeshStandardMaterial({
    name: `fig_${name}`,
    map: figTex(`fig_${name}_col.jpg`, true),
    normalMap: figTex(`fig_${name}_nrm.jpg`, false),
    aoMap: orm,
    roughnessMap: orm,
    metalnessMap: orm,
    roughness: 1,
    metalness: 1,
  });
  if (WITH_ALPHA.has(name)) {
    // Haarsträhnen ausschneiden
    material.alphaMap = figTex(`fig_${name}_alpha.jpg`, false);
    material.alphaTest = 0.45;
    material.side = THREE.DoubleSide;
  }
  const at = scene.userData.eyes as [number, number, number][] | undefined;
  const eyes = at ? mergeGeometries(at.map((p) => new THREE.SphereGeometry(0.0125, 8, 6).translate(...p))) : null;
  return { body, far: geo('BodyLod'), material, backZ, eyes };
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
    tinted.set(key, (m = base.clone()));
    m.color.setHex(tint);
  }
  return m;
}

// ------------------------------------------------------------------ IK

const _v1 = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3(),
  _v4 = new THREE.Vector3(),
  _v5 = new THREE.Vector3(),
  _q1 = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _q3 = new THREE.Quaternion();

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

/** Dreht einen Knochen um eine Weltachse */
function rotateBoneAxis(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  if (Math.abs(angle) < 1e-5) return;
  _q1.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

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
}

const UP = new THREE.Vector3(0, 1, 0);
const POSED = ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head', ...['l', 'r'].flatMap((s) => [`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`])];
/** locker gekrümmte Finger der freien Hand (Reihenfolge wie Grip.c) */
const RELAXED = [16, 24, 14, 22, 28, 18, 28, 32, 20, 34, 36, 22, 8, 14, 12, 0, 0];

const _attachM = new THREE.Matrix4();
const _attachQ = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);

/**
 * Fingergelenke so beugen wie bei den Ego-Armen (grips.gen.ts): Beide Skelette haben in Ruhe gestreckte Finger, dort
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
  private legYaw = 0;
  /** nachträglich gedrehte Knochen mit ihrer Haltung aus der Animation */
  private posed: { bone: THREE.Bone; clean: THREE.Quaternion }[];
  private deadT = -1;
  private recoil = 0;
  private wasFiring = false;
  /** Treffer-Zucken: Rückneigung (+ = nach hinten), Drehung um die Hochachse, Kopf */
  private fl = { back: 0, twist: 0, head: 0 };
  /** Waffenhalter im Körper-Raum (vorne = -Z); wird von update() platziert */
  readonly weaponHolder = new THREE.Group();
  /** Rückenfläche in Brusthöhe (Modellraum) */
  readonly backZ: number;
  private mesh: THREE.SkinnedMesh;
  private far = false;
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
    this.posed = POSED.map((n) => ({ bone: this.bones[n], clean: this.bones[n].quaternion.clone() }));
    this.mesh = this.object.getObjectByName('Body') as THREE.SkinnedMesh;
    this.mesh.geometry = fig.body;
    this.mesh.material = figMaterial(figure, look.tint);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.skeleton = this.mesh.skeleton;
    this.bindMatrix.copy(this.mesh.bindMatrix);
    this.backZ = fig.backZ;
    if (fig.eyes && look.glow !== undefined) this.attach(new THREE.Mesh(fig.eyes, glowMaterial(look.glow)), 'Head', new THREE.Vector3());
    this.mixer = new THREE.AnimationMixer(this.object);
    for (const [name, clip] of clips) {
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      a.setEffectiveWeight(0);
      if (/^(death|death2|throw|melee|zAttack)/.test(name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      a.play();
      this.act.set(name, a);
      this.w.set(name, 0);
    }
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
    this.mixer.update(dt);
    for (const p of this.posed) p.clean.copy(p.bone.quaternion);
  }

  update(s: RigInput, dt: number) {
    const T: Record<string, number> = {};
    if (!s.alive) {
      if (this.deadT < 0) {
        this.deadT = 0;
        const name = Math.random() < 0.6 ? 'death' : 'death2';
        const a = this.act.get(name)!;
        a.reset().play();
        this.deathClip = name;
        // Tod sofort überblenden
        for (const [n, x] of this.act) if (n !== name) (x.setEffectiveWeight(0), this.w.set(n, 0));
      }
      this.deadT += dt;
      T[this.deathClip] = 1;
      this.blend(T, dt, 30);
      this.weaponHolder.visible = false;
      this.object.rotation.y = Math.PI;
      this.animate(dt);
      return;
    }
    if (this.deadT >= 0) {
      this.deadT = -1;
      for (const n of ['death', 'death2']) (this.act.get(n)!.setEffectiveWeight(0), this.w.set(n, 0));
    }
    // ---------------- Unterkörper
    const moving = s.speed > 0.35 && s.onGround;
    let ang = Math.atan2(s.side, Math.max(1e-3, Math.abs(s.fwd))) * (s.fwd < -0.1 ? -1 : 1);
    if (!moving) ang = 0;
    const backwards = moving && s.fwd < -0.1;
    ang = Math.max(-1.2, Math.min(1.2, ang));
    this.legYaw += (ang - this.legYaw) * (1 - Math.exp(-10 * dt));
    if (dt <= 0) this.legYaw = ang;
    const dir = backwards ? -1 : 1;
    const crouch = Math.min(1, s.duck);
    if (s.zombie) {
      const fast = s.speed > 3.2;
      const lo = moving ? (fast ? 'run:lo' : 'zWalk:lo') : 'zIdle:lo';
      T[lo] = 1;
      T[moving ? 'zWalk:up' : 'zIdle:up'] = 1;
      this.act.get('zWalk:lo')!.timeScale = this.act.get('zWalk:up')!.timeScale = Math.min(3, Math.max(0.6, s.speed / animSpeeds.zWalk));
      this.act.get('run:lo')!.timeScale = Math.min(1.5, Math.max(0.6, s.speed / animSpeeds.run));
      if (s.attack > 0) {
        T['zAttack:up'] = Math.min(1, s.attack * 3);
        T[moving ? 'zWalk:up' : 'zIdle:up'] = 1 - T['zAttack:up'];
        const a = this.act.get('zAttack:up')!;
        a.paused = true;
        a.time = (1 - s.attack) * a.getClip().duration;
      }
    } else if (s.planting) {
      T['plant'] = 1;
    } else if (!s.onGround) {
      T['jump:lo'] = 1;
    } else {
      const run = moving ? smooth(1.4, 2.8, s.speed) : 0;
      const walk = moving ? 1 - run : 0;
      const idle = moving ? 0 : 1;
      T['idle:lo'] = idle * (1 - crouch);
      T['walk:lo'] = walk * (1 - crouch);
      T['run:lo'] = run * (1 - crouch);
      T['crouch:lo'] = (moving ? 0 : 1) * crouch;
      T['crouchWalk:lo'] = (moving ? 1 : 0) * crouch;
      this.act.get('walk:lo')!.timeScale = this.act.get('walk:up')!.timeScale = dir * Math.min(2.2, Math.max(0.6, s.speed / animSpeeds.walk));
      this.act.get('run:lo')!.timeScale = this.act.get('run:up')!.timeScale = dir * Math.min(1.5, Math.max(0.55, s.speed / animSpeeds.run));
      this.act.get('walk:up')!.time = this.act.get('walk:lo')!.time;
      this.act.get('run:up')!.time = this.act.get('run:lo')!.time;
      this.act.get('crouchWalk:lo')!.timeScale = dir * Math.min(2.4, Math.max(0.6, s.speed / animSpeeds.crouchWalk));
    }
    // ---------------- Oberkörper
    if (!s.zombie && !s.planting) {
      // Oberkörper aus der Laufanimation (Atmen/Wippen); Arme greift danach die IK an die Waffe
      T[!s.onGround ? 'jump:up' : moving ? (s.speed > 2.2 ? 'run:up' : 'walk:up') : 'idle:up'] = 1;
    }
    this.blend(T, dt);
    this.animate(dt);

    // ---------------- Nachbearbeitung: Beine in Laufrichtung, Oberkörper zum Ziel
    const legs = s.zombie || s.planting ? 0 : this.legYaw;
    this.object.rotation.y = Math.PI - legs;
    this.object.updateMatrixWorld(true);
    const B = this.bones;
    if (legs !== 0) for (const n of ['spine_01', 'spine_02', 'spine_03']) rotateBoneAxis(B[n], UP, legs / 3);
    // Treffer-Zucken klingt schnell ab (additiv auf die Blickneigung)
    const F = this.fl;
    const k = Math.exp(-dt * 9);
    F.back *= k;
    F.twist *= k;
    F.head *= k;
    const root = this.object.parent!;
    const right = _v1.set(1, 0, 0).transformDirection(root.matrixWorld).clone();
    if (s.zombie || s.planting) {
      this.weaponHolder.visible = false;
      if (s.alive) {
        rotateBoneAxis(B.spine_03, right, F.back * 0.8);
        rotateBoneAxis(B.Head, right, F.head);
        if (F.twist) rotateBoneAxis(B.spine_03, UP, -F.twist);
      }
      return;
    }
    // Blickneigung: Brust/Hals/Kopf nach rechts-Achse des Körpers drehen
    const p = s.pitch;
    rotateBoneAxis(B.spine_02, right, p * 0.22 + F.back * 0.5);
    rotateBoneAxis(B.spine_03, right, p * 0.25 + F.back * 0.6);
    rotateBoneAxis(B.neck_01, right, p * 0.18);
    rotateBoneAxis(B.Head, right, p * 0.2 + F.head);
    if (F.twist) rotateBoneAxis(B.spine_03, UP, -F.twist);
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
    if (s.armed === 'none') {
      this.weaponHolder.visible = false;
      return;
    }
    this.weaponHolder.visible = !s.empty;
    // Rückstoß / Nachladen
    if (s.firing && !this.wasFiring) this.recoil = 1;
    this.wasFiring = s.firing;
    this.recoil = Math.max(0, this.recoil - dt * 9);
    // Nachladen: Magazinschacht nach links zur Hand drehen, Waffe etwas heranziehen
    const tilt = s.gun?.tilt ?? 0;
    // Waffe relativ zur Brust in Körperkoordinaten
    const chest = B.spine_03.getWorldPosition(new THREE.Vector3());
    root.worldToLocal(chest);
    const pistol = s.armed === 'pistol';
    const melee = s.armed === 'melee';
    const off = pistol ? new THREE.Vector3(0.05, 0.1, -0.46) : melee ? A.off.clone() : new THREE.Vector3(0.1, 0.13, -0.24);
    off.z += this.recoil * 0.035 + tilt * (pistol ? 0.1 : 0.03);
    off.y -= tilt * 0.03;
    if (tilt) off.add(_v2.copy(s.gun!.shift).multiplyScalar(tilt));
    if (A.dip) off.add(_v2.set(0, -0.26, 0.06).multiplyScalar(A.dip));
    const aimQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(p + tilt * 0.3 + this.recoil * 0.06, tilt * 0.2, -tilt * 0.45));
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(_v2.set(1, 0, 0), p);
    if (melee) aimQ.multiply(_q1.setFromEuler(A.rot));
    if (A.dip) aimQ.multiply(_q1.setFromAxisAngle(_v2.set(1, 0, 0), -0.6 * A.dip));
    off.applyQuaternion(pitchQ);
    this.weaponHolder.position.copy(chest).add(off);
    this.weaponHolder.quaternion.copy(aimQ);
    this.weaponHolder.updateMatrixWorld(true);
    // Hände an die Waffe (IK); Ellbogen nach unten/außen
    const bodyPt = (x: number, y: number, z: number) => root.localToWorld(new THREE.Vector3(x, y, z));
    const holdQ = this.weaponHolder.getWorldQuaternion(new THREE.Quaternion());
    const curl = (side: 'l' | 'r', c: number[], grip: number) => {
      for (const j of this.fingers[side]) {
        j.bone.quaternion.copy(j.rest).premultiply(_q1.setFromAxisAngle(j.axis, (c[j.i] * grip * Math.PI) / 180));
        if (j.extra) j.bone.quaternion.premultiply(_q1.setFromAxisAngle(j.extra.axis, ((c[j.extra.i] ?? 0) * Math.PI) / 180));
      }
    };
    const place = (side: 'l' | 'r', g: Grasp, pole: THREE.Vector3, grip = 1) => {
      const hand = B[`hand_${side}`];
      solveArm(B[`upperarm_${side}`], B[`lowerarm_${side}`], hand, this.weaponHolder.localToWorld(g.p.clone()), pole);
      hand.quaternion.copy(hand.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(holdQ).multiply(g.q));
      curl(side, g.c, grip);
      hand.updateMatrixWorld(true);
    };
    if (!s.gun) return;
    // Zum Ausholen über Kopf zeigt der Ellbogen nach außen statt nach unten
    const over = melee ? Math.max(0, Math.min(1, A.off.y / 0.3)) : 0;
    place('r', s.gun.right, bodyPt(chest.x + 0.6 + over * 0.6, chest.y - 1.2 + over * 1.1, chest.z + 0.4 - over * 0.3), 1 - A.open);
    if (melee) {
      curl('l', RELAXED, 1);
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

  private deathClip = 'death';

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
    this.fl.back = Math.max(-0.5, Math.min(0.5, this.fl.back + back * 0.35 * a));
    this.fl.twist = Math.max(-0.5, Math.min(0.5, this.fl.twist + side * 0.3 * a));
    if (head) this.fl.head = Math.max(-0.7, Math.min(0.7, this.fl.head + (back >= 0 ? 0.55 : -0.45) * a));
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
  }
}

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
