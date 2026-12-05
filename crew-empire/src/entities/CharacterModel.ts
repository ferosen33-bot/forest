// Prozedurale Figur mit Gelenken (Hüfte, Knie, Schultern, Ellbogen, Kopf) und
// prozeduralen Animationen: Stehen, Gehen, Rennen, Schlagen, Treffer, K.O.
// Später kannst du hier ein echtes GLB-Modell mit Skelett laden (GLTFLoader + AnimationMixer)
// und dieselbe Schnittstelle (update / punch / hit / setKnockedOut) behalten.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export interface Outfit {
  skin: string;
  jacket: string;
  jacketLeather?: boolean;
  pants: string;
  shoes: string;
  hair: string;
  /** Kopfbedeckung/Erkennungszeichen in Gangfarbe */
  accent: string;
  headwear: 'cap' | 'beanie' | 'bandana' | 'none';
  build?: number; // 0.9 = schmal, 1.15 = breit
  height?: number;
}

// Geometrien einmal erzeugen und für alle Figuren teilen
const G = {
  torso: new RoundedBoxGeometry(0.44, 0.56, 0.26, 3, 0.09),
  collar: new THREE.TorusGeometry(0.11, 0.035, 8, 16),
  hips: new RoundedBoxGeometry(0.38, 0.2, 0.24, 3, 0.07),
  head: new THREE.SphereGeometry(0.125, 24, 18),
  hair: new THREE.SphereGeometry(0.132, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
  capTop: new THREE.SphereGeometry(0.138, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
  capBrim: new THREE.CylinderGeometry(0.11, 0.11, 0.015, 20, 1, false, -Math.PI / 2, Math.PI),
  beanie: new THREE.SphereGeometry(0.14, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.6),
  eye: new THREE.SphereGeometry(0.016, 8, 6),
  nose: new THREE.ConeGeometry(0.018, 0.05, 6),
  neck: new THREE.CylinderGeometry(0.05, 0.06, 0.1, 12),
  upperArm: new THREE.CapsuleGeometry(0.065, 0.22, 4, 12).translate(0, -0.15, 0),
  foreArm: new THREE.CapsuleGeometry(0.055, 0.2, 4, 12).translate(0, -0.13, 0),
  hand: new THREE.SphereGeometry(0.055, 12, 8).scale(1, 1.2, 0.8),
  thigh: new THREE.CapsuleGeometry(0.085, 0.3, 4, 12).translate(0, -0.22, 0),
  shin: new THREE.CapsuleGeometry(0.07, 0.3, 4, 12).translate(0, -0.21, 0),
  shoe: new RoundedBoxGeometry(0.12, 0.09, 0.27, 2, 0.04).translate(0, -0.03, 0.05),
};

const matCache = new Map<string, THREE.Material>();
function mat(key: string, make: () => THREE.Material): THREE.Material {
  let m = matCache.get(key);
  if (!m) matCache.set(key, (m = make()));
  return m;
}

function fabric(color: string): THREE.Material {
  return mat(`fabric-${color}`, () => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.85, sheen: 0.8, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35),
  }));
}
function leather(color: string): THREE.Material {
  return mat(`leather-${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.38, clearcoat: 0.5, clearcoatRoughness: 0.3 }));
}
function skinMat(color: string): THREE.Material {
  return mat(`skin-${color}`, () => new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, sheen: 0.25, sheenColor: new THREE.Color('#ff9a7a') }));
}
function plain(color: string, rough = 0.6): THREE.Material {
  return mat(`plain-${color}-${rough}`, () => new THREE.MeshStandardMaterial({ color, roughness: rough }));
}

type Limb = { upper: THREE.Group; lower: THREE.Group };

export class CharacterModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private hips = new THREE.Group();
  private chest = new THREE.Group();
  private head = new THREE.Group();
  private armL!: Limb;
  private armR!: Limb;
  private legL!: Limb;
  private legR!: Limb;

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
    this.body.add(this.hips);
    this.hips.position.y = 0.95;

    const jacketM = o.jacketLeather ? leather(o.jacket) : fabric(o.jacket);
    const pantsM = fabric(o.pants);
    const skin = skinMat(o.skin);
    const shoeM = plain(o.shoes, 0.5);

    const pelvis = this.mesh(G.hips, pantsM);
    this.hips.add(pelvis);

    this.hips.add(this.chest);
    this.chest.position.y = 0.08;
    const torso = this.mesh(G.torso, jacketM);
    torso.position.y = 0.3;
    this.chest.add(torso);
    const collar = this.mesh(G.collar, jacketM);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.58;
    this.chest.add(collar);
    // Gürtel/Saum in Akzentfarbe als Gang-Erkennungszeichen
    const hem = this.mesh(new RoundedBoxGeometry(0.45, 0.05, 0.27, 2, 0.02), plain(o.accent, 0.5));
    hem.position.y = 0.05;
    this.chest.add(hem);

    const neck = this.mesh(G.neck, skin);
    neck.position.y = 0.62;
    this.chest.add(neck);
    this.chest.add(this.head);
    this.head.position.y = 0.76;
    const headM = this.mesh(G.head, skin);
    headM.scale.set(1, 1.12, 1.05);
    this.head.add(headM);
    const eyeM = plain('#111', 0.2);
    for (const s of [-1, 1]) {
      const e = this.mesh(G.eye, eyeM, false);
      e.position.set(0.045 * s, 0.02, 0.118);
      this.head.add(e);
    }
    const nose = this.mesh(G.nose, skin, false);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.01, 0.135);
    this.head.add(nose);

    const hair = this.mesh(G.hair, plain(o.hair, 0.8));
    hair.position.y = 0.012;
    hair.rotation.x = -0.25;
    this.head.add(hair);
    if (o.headwear === 'cap') {
      const capM = fabric(o.accent);
      const top = this.mesh(G.capTop, capM);
      top.position.y = 0.03;
      this.head.add(top);
      const brim = this.mesh(G.capBrim, capM);
      brim.position.set(0, 0.035, 0.11);
      this.head.add(brim);
    } else if (o.headwear === 'beanie') {
      const b = this.mesh(G.beanie, fabric(o.accent));
      b.position.y = 0.01;
      this.head.add(b);
    } else if (o.headwear === 'bandana') {
      const band = this.mesh(new THREE.TorusGeometry(0.128, 0.022, 8, 24), fabric(o.accent));
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.05;
      this.head.add(band);
    }

    this.armL = this.limb(this.chest, -0.27, 0.52, G.upperArm, G.foreArm, jacketM, jacketM, 0.29, G.hand, skin, -0.25);
    this.armR = this.limb(this.chest, 0.27, 0.52, G.upperArm, G.foreArm, jacketM, jacketM, 0.29, G.hand, skin, -0.25);
    this.legL = this.limb(this.hips, -0.1, -0.03, G.thigh, G.shin, pantsM, pantsM, 0.44, G.shoe, shoeM, -0.42);
    this.legR = this.limb(this.hips, 0.1, -0.03, G.thigh, G.shin, pantsM, pantsM, 0.44, G.shoe, shoeM, -0.42);
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, shadow = true): THREE.Mesh {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    return mesh;
  }

  private limb(parent: THREE.Object3D, x: number, y: number, ug: THREE.BufferGeometry, lg: THREE.BufferGeometry,
    um: THREE.Material, lm: THREE.Material, upperLen: number, endG: THREE.BufferGeometry, endM: THREE.Material, endY: number): Limb {
    const upper = new THREE.Group();
    upper.position.set(x, y, 0);
    upper.add(this.mesh(ug, um));
    parent.add(upper);
    const lower = new THREE.Group();
    lower.position.y = -upperLen;
    lower.add(this.mesh(lg, lm));
    const end = this.mesh(endG, endM);
    end.position.y = endY;
    lower.add(end);
    upper.add(lower);
    return { upper, lower };
  }

  punch(): void {
    this.punchT = 0;
    this.punchSide = -this.punchSide;
  }

  hit(): void {
    this.hitT = 0;
  }

  setKnockedOut(v: boolean): void {
    this.knockedOut = v;
  }

  /** @param speed aktuelle Geschwindigkeit in m/s */
  update(dt: number, speed: number): void {
    const run = THREE.MathUtils.clamp(speed / 7, 0, 1);
    const move = THREE.MathUtils.clamp(speed / 2, 0, 1);
    this.phase += dt * (5 + speed * 1.25);
    this.idleT += dt;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);

    // Beine
    const swing = (0.55 + run * 0.35) * move;
    this.legL.upper.rotation.x = s * swing;
    this.legR.upper.rotation.x = -s * swing;
    this.legL.lower.rotation.x = Math.max(0, -c) * (0.6 + run * 0.9) * move + 0.05;
    this.legR.lower.rotation.x = Math.max(0, c) * (0.6 + run * 0.9) * move + 0.05;

    // Arme schwingen gegengleich, beim Rennen angewinkelt
    const armSwing = (0.45 + run * 0.5) * move;
    const breathe = Math.sin(this.idleT * 1.8) * 0.03;
    this.armL.upper.rotation.set(-s * armSwing, 0, 0.12 + breathe);
    this.armR.upper.rotation.set(s * armSwing, 0, -0.12 - breathe);
    this.armL.lower.rotation.x = -(0.25 + run * 1.0);
    this.armR.lower.rotation.x = -(0.25 + run * 1.0);

    // Oberkörper: Wippen, leichtes Vorbeugen beim Rennen
    this.hips.position.y = 0.95 + Math.abs(s) * 0.05 * move - 0.02 * run + breathe * 0.3;
    this.chest.rotation.set(run * 0.18, s * 0.1 * move, 0);
    this.head.rotation.set(-run * 0.12, 0, 0);

    // Schlag: Faust schnellt nach vorne, Oberkörper dreht mit
    if (this.punchT < 1) {
      this.punchT = Math.min(1, this.punchT + dt / 0.32);
      const k = Math.sin(this.punchT * Math.PI);
      const arm = this.punchSide > 0 ? this.armR : this.armL;
      arm.upper.rotation.x = -1.55 * k + arm.upper.rotation.x * (1 - k);
      arm.upper.rotation.z = (this.punchSide > 0 ? -0.15 : 0.15) * k;
      arm.lower.rotation.x = -0.25 * k + arm.lower.rotation.x * (1 - k) * 0.8;
      this.chest.rotation.y += 0.45 * k * -this.punchSide;
      const guard = this.punchSide > 0 ? this.armL : this.armR;
      guard.upper.rotation.x = -0.9 * k + guard.upper.rotation.x * (1 - k);
      guard.lower.rotation.x = -1.8 * k + guard.lower.rotation.x * (1 - k);
    }
    // Treffer: zurückzucken
    if (this.hitT < 1) {
      this.hitT = Math.min(1, this.hitT + dt / 0.3);
      const k = Math.sin(this.hitT * Math.PI);
      this.chest.rotation.x -= 0.35 * k;
      this.head.rotation.x -= 0.3 * k;
    }
    // K.O.: nach hinten umfallen
    const target = this.knockedOut ? 1 : 0;
    this.koBlend += (target - this.koBlend) * Math.min(1, dt * (this.knockedOut ? 6 : 3));
    this.body.rotation.x = -this.koBlend * Math.PI * 0.5;
    this.body.position.y = this.koBlend * 0.18;
    this.body.position.z = this.koBlend * 0.6;
    if (this.koBlend > 0.01) {
      this.armL.upper.rotation.z = 0.12 + this.koBlend * 1.2;
      this.armR.upper.rotation.z = -0.12 - this.koBlend * 1.2;
    }
  }
}
