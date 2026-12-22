import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { assetUrl, track } from './assets';
import { loadGltfJson } from './weaponModels';

/**
 * Ego-Arme (Handschuhe + Kampfhemd): „Gloves for fps game“ von bobeer (CC-BY 4.0, siehe CREDITS.md), aufbereitet von
 * tools/assets/prepare_fparms.py. Zombies: „ZOMBIE HAND“ von Colin.Greenall (CC-BY 4.0), aufbereitet von
 * tools/assets/prepare_zombie_arms.py, mit denselben Knochen. Alle Knochen sind in der Bind-Pose achsparallel (Einheitsdrehung), der linke Arm
 * liegt bei +X, die Arme hängen nach −Y, Daumen zeigen nach +Z.
 */
export type ArmLook = 'raven' | 'aegis' | 'survivor' | 'zombie';
/** Armmodelle: Handschuhe + Kampfhemd bzw. verweste Zombie-Arme */
export type ArmModel = 'fparms' | 'zombiearms';
export const armModel = (look: ArmLook): ArmModel => (look === 'zombie' ? 'zombiearms' : 'fparms');
export type Side = 'l' | 'r';
export const FINGERS = ['index', 'middle', 'ring', 'pinky', 'thumb'] as const;

/**
 * Haltung einer Hand im Raum der Waffe: Handgelenk, Richtung der Mittelhand (Handgelenk → mittlerer Knöchel),
 * Richtung kleiner Finger → Zeigefinger und Beugung in Grad (je Finger 3 Gelenke, Reihenfolge wie FINGERS;
 * danach Schwenk des Daumens zur Handfläche und Abspreizen des Zeigefingers).
 */
export interface Grip {
  p: [number, number, number];
  f: [number, number, number];
  t: [number, number, number];
  c: number[];
}

/** Haltung in Weltkoordinaten (Drehung = Handknochen relativ zur Bind-Pose) */
export interface HandTarget {
  pos: THREE.Vector3;
  rot: THREE.Quaternion;
  curl: number[];
}

export interface ArmFrame {
  scale: number;
  /** Schultergelenke und Ellbogenrichtung im Kameraraum */
  shoulder: Record<Side, readonly number[]>;
  pole: Record<Side, readonly number[]>;
}

interface Rest {
  upper: THREE.Vector3;
  la: number;
  lb: number;
  /** Bind-Basis der Hand (Mittelhand, Daumenseite) */
  handInv: THREE.Quaternion;
  /** Beugeachse je Fingerglied */
  axis: THREE.Vector3[];
}

const sources = new Map<ArmModel, { scene: THREE.Object3D; rest: Record<Side, Rest> }>();
const loading = new Map<ArmModel, Promise<void>>();
const waiting: [ArmModel, () => void][] = [];
const LOOKS: Record<ArmModel, ArmLook[]> = { fparms: ['raven', 'aegis', 'survivor'], zombiearms: ['zombie'] };

export const fpArmsReady = (model: ArmModel = 'fparms') => sources.has(model);
/** Ruft `cb`, sobald das Modell da ist (lädt es bei Bedarf nach) */
export function onFpArmsReady(cb: () => void, model: ArmModel = 'fparms') {
  if (sources.has(model)) return cb();
  waiting.push([model, cb]);
  void preloadFpArms(model);
}

/** Modell übernehmen und Ruhemaße bestimmen */
export function initFpArms(scene: THREE.Object3D, model: ArmModel = 'fparms') {
  scene.updateMatrixWorld(true);
  sources.set(model, { scene, rest: { l: measure(scene, 'l'), r: measure(scene, 'r') } });
}

export function preloadFpArms(model: ArmModel = 'fparms'): Promise<void> {
  const running = loading.get(model);
  if (running) return running;
  const f = `characters/${model}.gltf.json`;
  const p = track(loadGltfJson(new GLTFLoader(), assetUrl(f)), f)
    .then((g) => {
      initFpArms(g.scene, model);
      // Texturen vorladen (zählen für den Ladebildschirm)
      for (const l of LOOKS[model]) material(l);
      for (let i = waiting.length - 1; i >= 0; i--) if (waiting[i][0] === model) waiting.splice(i, 1)[0][1]();
    })
    .catch((e: unknown) => console.warn('Ego-Arme konnten nicht geladen werden – nutze Ersatzarme', e));
  loading.set(model, p);
  return p;
}

const DOWN = new THREE.Vector3(0, -1, 0);
/** Achse des Ellbogenscharniers in der Bind-Pose (Unterarm beugt nach vorne) */
const HINGE = new THREE.Vector3(-1, 0, 0);

/** Drehung, die die X-Achse auf `a` und die Y-Achse auf den zu `a` senkrechten Anteil von `b` legt */
export function basisQuat(a: THREE.Vector3, b: THREE.Vector3, out = new THREE.Quaternion()) {
  const x = a.clone().normalize();
  const y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
  return out.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
}

function measure(scene: THREE.Object3D, s: Side): Rest {
  const at = (n: string) => scene.getObjectByName(`${n}_${s}`)!.getWorldPosition(new THREE.Vector3());
  const sh = at('upperarm'),
    el = at('lowerarm'),
    wr = at('hand');
  const palm = new THREE.Vector3(s === 'l' ? -1 : 1, 0, 0);
  const axis: THREE.Vector3[] = [];
  for (const f of FINGERS) {
    const d = at(`${f}_03`).sub(at(`${f}_01`)).normalize();
    // Finger beugen zur Handfläche, der Daumen quer über die Handfläche zu den Fingern hin
    const to = f === 'thumb' ? palm.clone().add(new THREE.Vector3(0, -0.35, -0.9)) : palm;
    axis.push(new THREE.Vector3().crossVectors(d, to).normalize());
  }
  return {
    upper: sh,
    la: sh.distanceTo(el),
    lb: el.distanceTo(wr),
    handInv: basisQuat(at('middle_01').sub(wr), at('index_01').sub(at('pinky_01'))).invert(),
    axis,
  };
}

const mats = new Map<ArmLook, THREE.MeshStandardMaterial>();
const texs = new Map<string, THREE.Texture>();
function material(look: ArmLook) {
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
    texs.set(n, t);
    return t;
  };
  const md = armModel(look);
  const orm = tex(`${md}_orm.jpg`, false);
  m = new THREE.MeshStandardMaterial({
    map: tex(look === 'zombie' ? 'zombiearms_col.jpg' : `fparms_${look}.jpg`, true),
    normalMap: tex(`${md}_normal.jpg`, false),
    roughnessMap: orm,
    aoMap: orm,
    roughness: 1,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  // Die Poren der Zombie-Haut sind im Original deutlich schwächer eingestellt
  if (look === 'zombie') m.normalScale.setScalar(0.6);
  mats.set(look, m);
  return m;
}

const _q = new THREE.Quaternion();

/** Handhaltung aus dem Waffenraum in die Welt */
export function gripToWorld(g: Grip, s: Side, m: THREE.Matrix4, off?: THREE.Vector3, model: ArmModel = 'fparms'): HandTarget {
  const v = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
  const pos = v(g.p);
  if (off) pos.add(off);
  const rot = basisQuat(v(g.f).transformDirection(m), v(g.t).transformDirection(m)).multiply(sources.get(model)!.rest[s].handInv);
  return { pos: pos.applyMatrix4(m), rot, curl: g.c };
}

export function mixTargets(a: HandTarget, b: HandTarget, k: number): HandTarget {
  if (k <= 0) return a;
  if (k >= 1) return b;
  return { pos: a.pos.clone().lerp(b.pos, k), rot: a.rot.clone().slerp(b.rot, k), curl: a.curl.map((c, i) => c + (b.curl[i] - c) * k) };
}

export class FpArms {
  readonly object: THREE.Object3D;
  readonly bones: Record<string, THREE.Object3D> = {};
  private rest: Record<Side, Rest>;

  constructor(look: ArmLook, mat: THREE.Material = material(look)) {
    const src = sources.get(armModel(look))!;
    this.rest = src.rest;
    this.object = cloneSkinned(src.scene);
    // Modell schaut nach +Z, die Kamera nach −Z
    this.object.rotation.y = Math.PI;
    this.object.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o;
      const mesh = o as THREE.SkinnedMesh;
      if (mesh.isSkinnedMesh) {
        mesh.material = mat;
        mesh.frustumCulled = false;
      }
    });
  }

  update(right: HandTarget | null, left: HandTarget | null, o: ArmFrame) {
    this.object.scale.setScalar(o.scale);
    this.object.updateWorldMatrix(true, false);
    const inv = this.object.matrixWorld.clone().invert();
    const invQ = this.object.getWorldQuaternion(new THREE.Quaternion()).invert();
    const par = this.object.parent!.matrixWorld;
    this.solve('r', right, o, par, inv, invQ);
    this.solve('l', left, o, par, inv, invQ);
    this.object.updateMatrixWorld(true);
  }

  /** Zwei-Knochen-IK im Modellraum mit Scharnier-Ellbogen; Unterarmdrehung sitzt auf dem Drehknochen */
  private solve(s: Side, t: HandTarget | null, o: ArmFrame, par: THREE.Matrix4, inv: THREE.Matrix4, invQ: THREE.Quaternion) {
    const R = this.rest[s];
    const B = this.bones;
    const cam = (a: readonly number[]) => new THREE.Vector3(a[0], a[1], a[2]).applyMatrix4(par).applyMatrix4(inv);
    const sh = cam(o.shoulder[s]);
    const pole = cam([0, 1, 2].map((i) => o.shoulder[s][i] + o.pole[s][i])).sub(sh);
    const up = B[`upperarm_${s}`];
    // ohne Aufgabe: Arm hängt unterhalb des Bildes
    const target = t ? t.pos.clone().applyMatrix4(inv) : sh.clone().addScaledVector(DOWN, R.la + R.lb);
    const dir = target.clone().sub(sh);
    const reach = (R.la + R.lb) * 0.9995;
    // außer Reichweite: Schulter rückt nach, damit die Hand immer am Griff bleibt
    if (dir.length() > reach) sh.copy(target).addScaledVector(dir, -reach / dir.length());
    const d = Math.min(dir.length(), reach);
    dir.normalize();
    const cosA = Math.min(1, Math.max(-1, (R.la * R.la + d * d - R.lb * R.lb) / (2 * R.la * d)));
    pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const el = sh.clone().addScaledVector(dir, R.la * cosA).addScaledVector(pole, R.la * Math.sqrt(1 - cosA * cosA));
    const dU = el.clone().sub(sh).normalize();
    const dL = target.clone().sub(el).normalize();
    const hinge = new THREE.Vector3().crossVectors(dU, dL);
    if (hinge.lengthSq() < 1e-8) hinge.crossVectors(pole, dU);
    hinge.normalize();
    const bindInv = basisQuat(DOWN, HINGE).invert();
    const qU = basisQuat(dU, hinge).multiply(bindInv);
    const qL = basisQuat(dL, hinge).multiply(bindInv);
    up.position.copy(sh);
    up.quaternion.copy(qU);
    B[`lowerarm_${s}`].quaternion.copy(qU).invert().multiply(qL);
    const tw = B[`twist_${s}`],
      hand = B[`hand_${s}`];
    if (!t) {
      tw.quaternion.identity();
      hand.quaternion.identity();
      return;
    }
    // Drehung der Hand gegenüber dem Unterarm in Drehung um die Unterarmachse und Knick zerlegen. Den Großteil der
    // Drehung macht der ganze Arm mit (Ober- und Unterarm rollen um ihre eigene Achse), sonst schnürt der Ärmel ein.
    const rel = invQ.clone().multiply(t.rot).premultiply(_q.copy(qL).invert());
    const roll = new THREE.Quaternion(0, rel.y, 0, rel.w).normalize();
    up.quaternion.multiply(roll);
    B[`lowerarm_${s}`].quaternion.copy(up.quaternion).invert().multiply(qL).multiply(roll);
    tw.quaternion.identity();
    hand.quaternion.copy(roll).invert().multiply(rel);
    FINGERS.forEach((f, i) => {
      for (let k = 0; k < 3; k++) B[`${f}_0${k + 1}_${s}`].quaternion.setFromAxisAngle(R.axis[i], (t.curl[i * 3 + k] * Math.PI) / 180);
    });
    // Zeigefinger: seitlich abspreizen (Abzug liegt höher als die Griffachse)
    B[`index_01_${s}`].quaternion.premultiply(_q.setFromAxisAngle(HINGE, ((t.curl[16] ?? 0) * Math.PI) / 180));
    // Daumen: zusätzlich um die Mittelhand schwenken (Opposition)
    B[`thumb_01_${s}`].quaternion.premultiply(_q.setFromAxisAngle(DOWN, ((s === 'l' ? 1 : -1) * (t.curl[15] ?? 0) * Math.PI) / 180));
  }

  dispose() {
    this.object.removeFromParent();
  }
}
