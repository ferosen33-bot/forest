// Figuren: normalerweise das echte GLB-Modell (HumanModel). Diese einfache, prozedurale Figur
// (eine Geometrie mit Skelett, 1 Draw Call) springt nur ein, wenn die Modelle nicht geladen werden konnten.
import * as THREE from 'three';
import { Models } from '../world/Models';
import { HumanModel } from './HumanModel';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pose } from '../net/Protocol';

/** Haltung einer Figur: RP-Emotes plus Sitzen im Auto (Fahrer / Mitfahrer) */
export type RigPose = Pose | 'drive' | 'ride' | 'lie';

export type Headwear = 'cap' | 'beanie' | 'bandana' | 'police' | 'none';
export type HairStyle = 'short' | 'long' | 'bun' | 'buzz' | 'curly' | 'bob';

export type Jewelry = 'none' | 'chain' | 'earrings' | 'both';
export type EyeColor = 'dark' | 'brown' | 'hazel' | 'green' | 'blue' | 'grey';

export interface Outfit {
  skin: string;
  hair: string;
  hairStyle?: HairStyle;
  /** Oberteil */
  jacket: string;
  jacketLeather?: boolean;
  /** kurze Ärmel (Unterarme in Hautfarbe) */
  shortSleeves?: boolean;
  pants: string;
  /** Shorts (Unterschenkel in Hautfarbe) */
  shorts?: boolean;
  shoes: string;
  /** Akzent/Erkennungsfarbe (Kappe, Gürtel) */
  accent: string;
  headwear: Headwear;
  glasses?: boolean;
  build?: number;
  height?: number;
  /** Körper: Mann (Standard) oder Frau */
  body?: 'm' | 'f';
  /** Aufdruck auf T-Shirt/Hoodie: 0 = ohne, 1..4 Motiv (sonst aus dem Aussehen abgeleitet) */
  print?: number;
  /** Schmuck */
  jewelry?: Jewelry;
  /** Armbanduhr links (sonst aus dem Aussehen abgeleitet) */
  watch?: boolean;
  /** Augenfarbe (sonst aus dem Aussehen abgeleitet) */
  eyes?: EyeColor;
  /** Vollbart (nur Männer) */
  beard?: boolean;
  /** Art des Oberteils (sonst aus jacketLeather/shortSleeves abgeleitet) */
  top?: 'tee' | 'longsleeve' | 'hoodie' | 'jacket' | 'uniform';
  /** Shirt unter der offenen Jacke */
  shirt?: string;
  /** Jeans statt Stoffhose (sonst nach Farbe) */
  jeans?: boolean;
}

/** Was das Spiel von einer Figur braucht – egal ob GLB-Modell oder einfache Figur. */
export interface CharacterRig {
  readonly root: THREE.Group;
  setVisible(v: boolean): void;
  dispose(): void;
  punch(): void;
  /** Schwung mit dem Schläger (Ersatzfigur: wie ein Schlag) */
  swing(): void;
  hit(): void;
  setKnockedOut(v: boolean): void;
  /** Haltung / Emote (Rollenspiel): tanzen, sitzen, Hände hoch, Handschellen … */
  setPose(p: RigPose): void;
  update(dt: number, speed: number): void;
  /** Becken- und Kopfknochen (zum Ausrichten auf einem Autositz); null = einfache Ersatzfigur */
  seatBones(): { pelvis: THREE.Object3D; head: THREE.Object3D } | null;
  /** Waffe in die rechte Hand (null = keine); `twoHanded` = beim Zielen mit beiden Händen */
  setWeapon(obj: THREE.Object3D | null, twoHanded: boolean): void;
  /** Waffe anlegen (Arme nach vorn) */
  setAim(on: boolean): void;
  /** Regenschirm in der rechten Hand (Farbe) oder weg (null); nur echte Figuren */
  setUmbrella?(color: string | null): void;
}

export function createCharacterModel(o: Outfit): CharacterRig {
  return Models.ready ? new HumanModel(o) : new CharacterModel(o);
}

const BONES = ['root', 'hips', 'chest', 'head', 'uArmL', 'fArmL', 'uArmR', 'fArmR', 'thighL', 'shinL', 'thighR', 'shinR'] as const;
type BoneName = (typeof BONES)[number];

// Geometrien einmal anlegen
const G = {
  torso: new RoundedBoxGeometry(0.44, 0.56, 0.26, 3, 0.09),
  collar: new THREE.TorusGeometry(0.11, 0.035, 8, 16),
  hem: new RoundedBoxGeometry(0.45, 0.05, 0.27, 2, 0.02),
  hips: new RoundedBoxGeometry(0.38, 0.2, 0.24, 3, 0.07),
  head: new THREE.SphereGeometry(0.125, 20, 14),
  hair: new THREE.SphereGeometry(0.132, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
  hairLong: new THREE.CapsuleGeometry(0.11, 0.16, 4, 12),
  bun: new THREE.SphereGeometry(0.06, 12, 8),
  curls: new THREE.IcosahedronGeometry(0.15, 1),
  capTop: new THREE.SphereGeometry(0.138, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
  capBrim: new THREE.CylinderGeometry(0.11, 0.11, 0.015, 16, 1, false, -Math.PI / 2, Math.PI),
  policeCap: new THREE.CylinderGeometry(0.15, 0.13, 0.08, 18),
  beanie: new THREE.SphereGeometry(0.14, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.6),
  band: new THREE.TorusGeometry(0.128, 0.022, 6, 20),
  eye: new THREE.SphereGeometry(0.016, 6, 4),
  brow: new THREE.BoxGeometry(0.045, 0.01, 0.01),
  glasses: new RoundedBoxGeometry(0.2, 0.05, 0.03, 2, 0.012),
  nose: new THREE.ConeGeometry(0.018, 0.05, 6),
  neck: new THREE.CylinderGeometry(0.05, 0.06, 0.1, 10),
  upperArm: new THREE.CapsuleGeometry(0.065, 0.22, 4, 10).translate(0, -0.15, 0),
  foreArm: new THREE.CapsuleGeometry(0.055, 0.2, 4, 10).translate(0, -0.13, 0),
  hand: new THREE.SphereGeometry(0.055, 10, 6).scale(1, 1.2, 0.8),
  thigh: new THREE.CapsuleGeometry(0.085, 0.3, 4, 10).translate(0, -0.22, 0),
  shin: new THREE.CapsuleGeometry(0.07, 0.3, 4, 10).translate(0, -0.21, 0),
  shoe: new RoundedBoxGeometry(0.12, 0.09, 0.27, 2, 0.04).translate(0, -0.03, 0.05),
};

/** Ein Material für alle Figuren: Farben kommen aus den Vertex-Farben. */
const sharedMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.02 });

type Part = { geo: THREE.BufferGeometry; bone: BoneName; m: THREE.Matrix4; color: THREE.Color };

export class CharacterModel implements CharacterRig {
  readonly root = new THREE.Group();
  private body: THREE.Group = new THREE.Group();
  private mesh: THREE.SkinnedMesh;
  private bones = {} as Record<BoneName, THREE.Bone>;

  private phase = Math.random() * 10;
  private punchT = 1;
  private punchSide = 1;
  private hitT = 1;
  private koBlend = 0;
  private knockedOut = false;
  private idleT = Math.random() * 10;

  constructor(o: Outfit) {
    const build = o.build ?? 1;
    const height = o.height ?? 1;
    this.root.add(this.body);
    this.body.scale.set(build, height, build);

    for (const n of BONES) this.bones[n] = new THREE.Bone();
    const B = this.bones;
    B.root.add(B.hips);
    B.hips.position.y = 0.95;
    B.hips.add(B.chest);
    B.chest.position.y = 0.08;
    B.chest.add(B.head);
    B.head.position.y = 0.76;
    B.chest.add(B.uArmL, B.uArmR);
    B.uArmL.position.set(-0.27, 0.52, 0);
    B.uArmR.position.set(0.27, 0.52, 0);
    B.uArmL.add(B.fArmL);
    B.uArmR.add(B.fArmR);
    B.fArmL.position.y = B.fArmR.position.y = -0.29;
    B.hips.add(B.thighL, B.thighR);
    B.thighL.position.set(-0.1, -0.03, 0);
    B.thighR.position.set(0.1, -0.03, 0);
    B.thighL.add(B.shinL);
    B.thighR.add(B.shinR);
    B.shinL.position.y = B.shinR.position.y = -0.44;

    const c = (hex: string) => new THREE.Color(hex);
    const skin = c(o.skin);
    const top = c(o.jacket);
    const pants = c(o.pants);
    const accent = c(o.accent);
    const parts: Part[] = [];
    const add = (geo: THREE.BufferGeometry, bone: BoneName, color: THREE.Color, pos: [number, number, number] = [0, 0, 0],
      rot: [number, number, number] = [0, 0, 0], scale: [number, number, number] = [1, 1, 1]) => {
      const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...scale));
      parts.push({ geo, bone, m, color });
    };

    add(G.hips, 'hips', pants);
    add(G.torso, 'chest', top, [0, 0.3, 0]);
    add(G.collar, 'chest', top.clone().multiplyScalar(0.85), [0, 0.58, 0], [Math.PI / 2, 0, 0]);
    add(G.hem, 'chest', accent, [0, 0.05, 0]);
    add(G.neck, 'chest', skin, [0, 0.62, 0]);

    add(G.head, 'head', skin, [0, 0, 0], [0, 0, 0], [1, 1.12, 1.05]);
    const dark = c('#111111');
    for (const s of [-1, 1]) {
      add(G.eye, 'head', dark, [0.045 * s, 0.02, 0.118]);
      add(G.brow, 'head', c(o.hair).multiplyScalar(0.7), [0.045 * s, 0.05, 0.12], [0, 0, -0.15 * s]);
    }
    add(G.nose, 'head', skin.clone().multiplyScalar(0.92), [0, -0.01, 0.135], [Math.PI / 2, 0, 0]);
    if (o.glasses) add(G.glasses, 'head', c('#0a0a0c'), [0, 0.025, 0.128]);

    const hair = c(o.hair);
    const style = o.hairStyle ?? 'short';
    if (style !== 'buzz' || o.headwear === 'none') add(G.hair, 'head', hair, [0, 0.012, 0], [-0.25, 0, 0], style === 'buzz' ? [0.98, 0.9, 0.98] : [1, 1, 1]);
    if (style === 'long') add(G.hairLong, 'head', hair, [0, -0.07, -0.07], [0.15, 0, 0], [1.15, 1, 0.6]);
    if (style === 'bun') add(G.bun, 'head', hair, [0, 0.1, -0.1]);
    if (style === 'curly' && o.headwear === 'none') add(G.curls, 'head', hair, [0, 0.05, -0.01], [0, 0, 0], [1, 0.8, 1]);

    if (o.headwear === 'cap') {
      add(G.capTop, 'head', accent, [0, 0.03, 0]);
      add(G.capBrim, 'head', accent, [0, 0.035, 0.11]);
    } else if (o.headwear === 'beanie') {
      add(G.beanie, 'head', accent, [0, 0.01, 0]);
    } else if (o.headwear === 'bandana') {
      add(G.band, 'head', accent, [0, 0.05, 0], [Math.PI / 2, 0, 0]);
    } else if (o.headwear === 'police') {
      add(G.policeCap, 'head', top, [0, 0.12, 0]);
      add(G.capBrim, 'head', dark, [0, 0.09, 0.1]);
    }

    const foreArm = o.shortSleeves ? skin : top;
    for (const side of ['L', 'R'] as const) {
      add(G.upperArm, `uArm${side}`, top);
      add(G.foreArm, `fArm${side}`, foreArm);
      add(G.hand, `fArm${side}`, skin, [0, -0.25, 0]);
      add(G.thigh, `thigh${side}`, pants);
      add(G.shin, `shin${side}`, o.shorts ? skin : pants);
      add(G.shoe, `shin${side}`, c(o.shoes), [0, -0.42, 0]);
    }

    // Alle Teile in die Ruhepose (Modellraum) bringen und zu einer Geometrie verschmelzen
    B.root.updateMatrixWorld(true);
    const geos = parts.map((p) => {
      const g = (p.geo.index ? p.geo.toNonIndexed() : p.geo.clone());
      g.deleteAttribute('uv');
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(B[p.bone].matrixWorld, p.m));
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      const si = new Uint16Array(n * 4);
      const sw = new Float32Array(n * 4);
      const bi = BONES.indexOf(p.bone);
      for (let i = 0; i < n; i++) {
        col[i * 3] = p.color.r; col[i * 3 + 1] = p.color.g; col[i * 3 + 2] = p.color.b;
        si[i * 4] = bi;
        sw[i * 4] = 1;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      return g;
    });
    const merged = mergeGeometries(geos)!;
    geos.forEach((g) => g.dispose());

    this.mesh = new THREE.SkinnedMesh(merged, sharedMaterial);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.add(B.root);
    this.mesh.bind(new THREE.Skeleton(BONES.map((n) => B[n])));
    // feste Hüllkugel: Figur kann umfallen, ohne fälschlich weggeschnitten zu werden
    merged.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
    this.body.add(this.mesh);
  }

  setVisible(v: boolean): void {
    this.root.visible = v;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.skeleton.dispose();
  }

  punch(): void {
    this.punchT = 0;
    this.punchSide = -this.punchSide;
  }

  swing(): void {
    this.punch();
  }

  hit(): void {
    this.hitT = 0;
  }

  setKnockedOut(v: boolean): void {
    this.knockedOut = v;
  }

  seatBones(): null {
    return null;
  }

  setPose(_p: RigPose): void {
    /* einfache Ersatzfigur: keine Emotes */
  }

  private weapon: THREE.Object3D | null = null;
  private aiming = false;

  setWeapon(obj: THREE.Object3D | null): void {
    this.weapon?.removeFromParent();
    this.weapon = obj;
    if (obj) {
      // Unterarm zeigt in Ruhe nach unten: Lauf entlang −y des Knochens
      obj.position.set(0, -0.3, 0.02);
      obj.rotation.set(Math.PI / 2, 0, 0);
      this.bones.fArmR.add(obj);
    }
  }

  setAim(on: boolean): void {
    this.aiming = on;
  }

  /** @param speed aktuelle Geschwindigkeit in m/s */
  update(dt: number, speed: number): void {
    const B = this.bones;
    const run = THREE.MathUtils.clamp(speed / 7, 0, 1);
    const move = THREE.MathUtils.clamp(speed / 1.6, 0, 1);
    this.phase += dt * (4.5 + speed * 1.3);
    this.idleT += dt;
    const s = Math.sin(this.phase);
    const co = Math.cos(this.phase);

    const swing = (0.5 + run * 0.4) * move;
    B.thighL.rotation.set(s * swing, 0, 0);
    B.thighR.rotation.set(-s * swing, 0, 0);
    B.shinL.rotation.x = Math.max(0, -co) * (0.6 + run * 0.9) * move + 0.05;
    B.shinR.rotation.x = Math.max(0, co) * (0.6 + run * 0.9) * move + 0.05;

    const armSwing = (0.4 + run * 0.55) * move;
    const breathe = Math.sin(this.idleT * 1.8) * 0.03;
    B.uArmL.rotation.set(-s * armSwing, 0, 0.12 + breathe);
    B.uArmR.rotation.set(s * armSwing, 0, -0.12 - breathe);
    B.fArmL.rotation.set(-(0.25 + run * 1.0), 0, 0);
    B.fArmR.rotation.set(-(0.25 + run * 1.0), 0, 0);

    B.hips.position.y = 0.95 + Math.abs(s) * 0.05 * move - 0.02 * run + breathe * 0.3;
    B.hips.rotation.set(0, s * 0.08 * move, 0);
    B.chest.rotation.set(run * 0.18, -s * 0.16 * move, 0);
    B.head.rotation.set(-run * 0.12, Math.sin(this.idleT * 0.4) * 0.15 * (1 - move), 0);

    if (this.punchT < 1) {
      this.punchT = Math.min(1, this.punchT + dt / 0.32);
      const k = Math.sin(this.punchT * Math.PI);
      const [uA, fA, uG, fG] = this.punchSide > 0 ? [B.uArmR, B.fArmR, B.uArmL, B.fArmL] : [B.uArmL, B.fArmL, B.uArmR, B.fArmR];
      uA.rotation.x = -1.55 * k + uA.rotation.x * (1 - k);
      uA.rotation.z = (this.punchSide > 0 ? -0.15 : 0.15) * k;
      fA.rotation.x = -0.25 * k + fA.rotation.x * (1 - k) * 0.8;
      B.chest.rotation.y += 0.45 * k * -this.punchSide;
      uG.rotation.x = -0.9 * k + uG.rotation.x * (1 - k);
      fG.rotation.x = -1.8 * k + fG.rotation.x * (1 - k);
    }
    if (this.hitT < 1) {
      this.hitT = Math.min(1, this.hitT + dt / 0.3);
      const k = Math.sin(this.hitT * Math.PI);
      B.chest.rotation.x -= 0.35 * k;
      B.head.rotation.x -= 0.3 * k;
    }
    if (this.aiming && !this.knockedOut) {
      B.uArmR.rotation.set(-1.5, 0, -0.05);
      B.fArmR.rotation.set(0, 0, 0);
    }
    const target = this.knockedOut ? 1 : 0;
    this.koBlend += (target - this.koBlend) * Math.min(1, dt * (this.knockedOut ? 6 : 3));
    this.body.rotation.x = -this.koBlend * Math.PI * 0.5;
    this.body.position.y = this.koBlend * 0.18;
    this.body.position.z = this.koBlend * 0.6;
    if (this.koBlend > 0.01) {
      B.uArmL.rotation.z = 0.12 + this.koBlend * 1.2;
      B.uArmR.rotation.z = -0.12 - this.koBlend * 1.2;
    }
  }
}
