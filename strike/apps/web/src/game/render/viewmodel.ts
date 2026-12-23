import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { activeHeld, activeWeapon, clamp, type GunState, type WeaponDef } from '@strike/shared';
import { buildWeaponModel } from './weaponModels';
import { FpArms, armModel, gripToWorld, mixTargets, onFpArmsReady, type HandTarget, type Side } from './fparms';
import { ARM as FP, WEAPON_POSE, ZOMBIE } from './grips';
import { GRIPS } from './grips.gen';
import { REVOLVER_RELOAD, RevolverRig, revolverPose } from './revolver';
import { MagRig, RELOAD, reloadPose, spareShell } from './magazine';
import type { ThemeDef } from './themes';
import { flashAtlas, shuffleFlash } from './flash';
import { kickOf, Shock } from '../recoil';

/** Gedämpfte Feder (je Achse), für Rückstoß, Landen und Wechsel – überschwingt leicht wie eine echte Waffe in der Hand. */
class Spring3 {
  readonly v = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  constructor(
    private k: number,
    private damp: number,
  ) {}
  step(dt: number) {
    // semi-implizit, in kleinen Schritten (stabil auch bei 30 FPS)
    let t = dt;
    while (t > 0) {
      const h = Math.min(t, 1 / 240);
      this.vel.addScaledVector(this.v, -this.k * h);
      this.vel.multiplyScalar(Math.max(0, 1 - this.damp * h));
      this.v.addScaledVector(this.vel, h);
      t -= h;
    }
  }
}

interface Casing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
}

/** Haltung beim Magazinwechsel: Drehung und Verschiebung gegenüber der Grundhaltung */
const RELOAD_VIEW: Record<string, { rot: [number, number, number]; pos: [number, number, number] }> = {
  pistol: { rot: [0.35, 0.3, -0.35], pos: [-0.03, 0.05, 0] },
  mag: { rot: [0.2, 0.26, -0.5], pos: [-0.01, 0.03, 0] },
  shells: { rot: [0.2, 0.26, -0.8], pos: [-0.02, 0.035, 0] },
  wasp: { rot: [0.3, 0.28, -0.45], pos: [-0.04, 0.09, -0.03] },
  // Bullpup: das Magazin sitzt hinter dem Griff, die Waffe muss weiter nach vorn
  falcon: { rot: [0.32, 0.22, -0.5], pos: [-0.07, 0.05, -0.18] },
  // lange Läufe: flacher und tiefer, damit das Fadenkreuz frei bleibt
  awm: { rot: [0.17, 0.2, -0.5], pos: [0, 0.02, 0.02] },
  scout: { rot: [0.17, 0.2, -0.4], pos: [0, 0.01, 0.02] },
  marksman: { rot: [0.2, 0.22, -0.5], pos: [-0.01, 0.02, 0] },
  ak: { rot: [0.24, 0.26, -0.5], pos: [-0.03, 0.035, 0] },
};

/** Stärke des Mündungsfeuers (t = 0…1). Nie unter 0: Eine negative Lichtstärke färbt Arme und Waffe ein Bild lang blau-schwarz. */
export const flashLevel = (t: number) => Math.max(0, 1 - t);

/**
 * Erste-Person-Waffe mit Händen in eigener Szene (wird über die Welt gezeichnet, kein Clipping in Wände).
 * Animationen: Ziehen, Laufen/Wippen, Schwanken, Feder-Rückstoß, Nachladen (Magazin raus/rein), Landen,
 * Ansehen, Messer, Granatenwurf; Hülsenauswurf und Mündungsfeuer.
 */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private holder = new THREE.Group();
  private sway = new THREE.Group();
  private weapon: THREE.Group | null = null;
  private def: WeaponDef | null = null;
  private rightArm: THREE.Group;
  private leftArm: THREE.Group;
  /** echte Arme; bis sie geladen sind, die einfachen Box-Arme */
  private fpArms: FpArms | null = null;
  /** Zombie: Schlag wechselt zwischen rechter und linker Hand */
  private readonly zombie: boolean;
  private slashSide: Side = 'l';
  private twitchT = 0;
  private disposed = false;
  private muzzleSprite: THREE.Sprite;
  private muzzleSprite2: THREE.Sprite;
  private muzzleLight: THREE.PointLight;
  private flashT = 1;
  private posSpring = new Spring3(210, 13);
  private rotSpring = new Spring3(170, 11);
  /** Rückstoß der Waffe in der Hand: zurück, hoch, Mündung hoch, seitlich, verkantet */
  private kick = { back: new Shock(48, 0.6), up: new Shock(48, 0.7), pitch: new Shock(48, 0.55), yaw: new Shock(40, 0.5), roll: new Shock(36, 0.45) };
  /** Dauerfeuer drückt die Waffe zusätzlich nach hinten (0…1), `held` folgt weich */
  private heat = 0;
  private held = 0;
  private sinceShot = 9;
  private flashSize = 1;
  private bobT = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private swayX = 0;
  private swayY = 0;
  private slash = 1;
  private throwT = 1;
  private wasOnGround = true;
  private lastReload = -1;
  private casings: Casing[] = [];
  /** bewegliche Teile des Revolvers; null bei allen anderen Waffen */
  private revolver: RevolverRig | null = null;
  /** Magazin, Verschluss und Patronen der übrigen Waffen; null bei Messer, Granaten und Ersatzmodell */
  private magRig: MagRig | null = null;
  /** herausfallendes Magazin (Kameraraum) */
  private fallen: { part: THREE.Group; vel: THREE.Vector3; spin: THREE.Vector3; life: number } | null = null;
  private casingGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 8);
  private brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 1 });
  inspectT = 1;
  /** Lage der Waffe im Bild laut Einstellungen: rechts, hoch, vor (m) */
  readonly offset = new THREE.Vector3();
  visible = true;

  private readonly hemi: THREE.HemisphereLight;
  private readonly key: THREE.DirectionalLight;
  private readonly keyBase: number;
  private readonly envBase: number;

  /**
   * Licht an der Kameraposition auf Waffe und Arme übertragen: Einstrahlung von oben und unten (aus dem Lichtvolumen),
   * `level` = Helligkeit im Verhältnis zum Freien, `sun` = Anteil direkter Sonne (0 im Schatten).
   */
  setLight(up: THREE.Color, down: THREE.Color, level: number, sun: number) {
    // Rest kommt aus der (gedämpften) Umgebungsspiegelung
    this.hemi.intensity = 0.68;
    this.hemi.color.copy(up);
    this.hemi.groundColor.copy(down);
    // Spiegelungen bleiben etwas heller als der Raum, sonst wird Metall im Dunkeln zur schwarzen Fläche
    this.scene.environmentIntensity = this.envBase * Math.min(1.15, 0.22 + 0.78 * level);
    this.key.intensity = this.keyBase * (0.12 + 0.88 * sun);
  }

  constructor(fov: number, theme: ThemeDef | null, team: 'raven' | 'aegis' | 'zombie' | 'survivor') {
    this.camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.sway);
    this.sway.add(this.holder);
    // Himmel-/Bodenfarbe nur halb übernehmen (sonst färbt der Himmel die Waffe blau)
    const hemiSky = new THREE.Color(theme?.hemiSky ?? 0xcfe0ff).lerp(new THREE.Color(0xe8e4dc), 0.55);
    const hemi = (this.hemi = new THREE.HemisphereLight(hemiSky, theme?.hemiGround ?? 0x554433, (theme?.hemiIntensity ?? 0.9) * 0.55));
    const key = (this.key = new THREE.DirectionalLight(theme?.sunColor ?? 0xffffff, Math.min(2.6, (theme?.sunIntensity ?? 2) * 0.75 + 0.5)));
    this.keyBase = key.intensity;
    key.position.set(0.6, 1, 0.4);
    const rim = new THREE.DirectionalLight(0xaac8ff, 0.6);
    rim.position.set(-1, 0.4, -0.6);
    this.scene.add(hemi, key, rim);
    this.scene.environmentIntensity = this.envBase = theme?.night ? 0.35 : 0.55;
    // Arme: Ärmel (Teamfarbe) + Handschuhe, abgerundet
    const sleeve = new THREE.MeshStandardMaterial({ color: team === 'aegis' ? 0x2b3546 : team === 'raven' ? 0x6b5d44 : team === 'zombie' ? 0x56664f : 0x44513a, roughness: 0.9 });
    const cuff = new THREE.MeshStandardMaterial({ color: team === 'aegis' ? 0x1d2430 : team === 'raven' ? 0x4a3f2d : 0x2d3328, roughness: 0.95 });
    const glove = new THREE.MeshStandardMaterial({ color: team === 'zombie' ? 0x6f7f5c : 0x1b1c1e, roughness: 0.75, metalness: 0.05 });
    const knuckle = new THREE.MeshStandardMaterial({ color: team === 'zombie' ? 0x5c6b4c : 0x2a2b2e, roughness: 0.6 });
    const mkArm = () => {
      const a = new THREE.Group();
      // Hand (Ursprung = Griffpunkt), Finger um den Griff gelegt
      const palm = new THREE.Mesh(new RoundedBoxGeometry(0.05, 0.062, 0.075, 3, 0.016), glove);
      palm.position.set(0, -0.012, 0.012);
      const fingers = new THREE.Mesh(new RoundedBoxGeometry(0.056, 0.026, 0.05, 3, 0.011), knuckle);
      fingers.position.set(0, 0.004, -0.03);
      const thumb = new THREE.Mesh(new RoundedBoxGeometry(0.02, 0.02, 0.05, 2, 0.008), glove);
      thumb.position.set(-0.026, 0.02, -0.008);
      thumb.rotation.y = 0.3;
      // Unterarm: verjüngter Zylinder schräg nach hinten unten
      const fore = new THREE.Group();
      fore.position.set(0, -0.02, 0.05);
      fore.rotation.x = 0.95;
      const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.034, 0.05, 12), cuff);
      wrist.rotation.x = Math.PI / 2;
      wrist.position.z = 0.02;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 0.38, 14), sleeve);
      arm.rotation.x = Math.PI / 2;
      arm.position.z = 0.23;
      fore.add(wrist, arm);
      a.add(palm, fingers, thumb, fore);
      return a;
    };
    this.rightArm = mkArm();
    this.leftArm = mkArm();
    this.leftArm.scale.x = -1; // gespiegelt
    this.holder.add(this.rightArm, this.leftArm);
    this.holder.scale.setScalar(FP.holder);
    const makeArms = () => {
      if (this.disposed) return;
      this.fpArms = new FpArms(team);
      this.camera.add(this.fpArms.object);
      this.rightArm.visible = this.leftArm.visible = false;
    };
    this.zombie = team === 'zombie';
    onFpArmsReady(makeArms, armModel(team));
    this.muzzleSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashAtlas(), color: new THREE.Color(0xffe2b8).multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.muzzleSprite2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashAtlas(), color: new THREE.Color(0xffb26a).multiplyScalar(1.6), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    this.muzzleSprite.visible = this.muzzleSprite2.visible = false;
    this.muzzleSprite.renderOrder = this.muzzleSprite2.renderOrder = 10;
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 2.5, 2);
    this.scene.add(this.muzzleLight);
    this.holder.add(this.muzzleSprite, this.muzzleSprite2);
  }

  /**
   * Hände per IK an die Waffe: Griffhaltung je Waffe aus grips.gen.ts. Beim Nachladen geht die linke Hand mit dem
   * Magazin bzw. Durchladehebel mit; an Repetierern bedient die rechte Hand den Kammerstängel.
   */
  private updateArms(revolver: number) {
    this.camera.updateMatrixWorld(true);
    const M = this.holder.matrixWorld;
    const g = GRIPS[this.def!.id] ?? GRIPS.p9;
    let right = gripToWorld(g.r, 'r', M);
    // Abzug: Zeigefinger krümmt sich kurz beim Schuss
    if (this.flashT < 1 && right.curl[16]) {
      right.curl = [...right.curl];
      right.curl[1] += 9;
    }
    if (revolver >= 0) {
      // Zeigefinger vom Abzug, Daumen aus dem Weg der Hülsen
      const k = revolverPose(revolver).roll;
      const free = [-8, 12, 8, ...right.curl.slice(3, 12), -30, -8, -5, -20, right.curl[16]];
      right.curl = right.curl.map((c, i) => c + (free[i] - c) * k);
    }
    let left = g.l ? gripToWorld(g.l, 'l', M) : null;
    const rig = this.magRig;
    if (rig && left) {
      const at = (d: THREE.Matrix4) => new THREE.Matrix4().multiplyMatrices(M, d);
      if (rig.spec.manual === 'pump') left = gripToWorld(g.l!, 'l', at(rig.boltDelta));
      if (g.m) left = mixTargets(left, gripToWorld(g.m, 'l', at(rig.magDelta)), rig.pose.toMag);
      if (g.b && rig.spec.manual === 'bolt') right = mixTargets(right, gripToWorld(g.b, 'r', at(rig.boltDelta)), Math.max(rig.pose.toBolt, rig.cycle?.hand ?? 0));
      else if (g.b) left = mixTargets(left, gripToWorld(g.b, 'l', at(rig.boltDelta)), rig.pose.toBolt);
    }
    if (left && revolver >= 0) left = this.revolverHand(left, revolver, M);
    this.fpArms!.update(right, left, this.def!.category === 'pistol' ? FP.pistol : FP.rifle);
  }

  /** Linke Hand beim Nachladen des Revolvers: Trommel öffnen → ausstoßen → Schnelllader holen und einsetzen → schließen */
  private revolverHand(grip: HandTarget, r: number, M: THREE.Matrix4): HandTarget {
    const g = GRIPS.magnum;
    const p = revolverPose(r);
    const e = (a: number, b: number) => THREE.MathUtils.smoothstep(r, a, b);
    const cyl = gripToWorld(g.m!, 'l', M, this.revolver!.shift(p.swing));
    const rod = gripToWorld(g.e!, 'l', M, new THREE.Vector3(0, 0, (p.push - 1) * this.revolver!.R));
    const away = gripToWorld(g.s!, 'l', M, new THREE.Vector3(-0.08, -0.2, 0.1));
    const load = p.loader ? gripToWorld(g.s!, 'l', M, p.loader) : r < 0.5 ? away : gripToWorld(g.s!, 'l', M);
    let t = mixTargets(grip, cyl, e(0.01, 0.09));
    t = mixTargets(t, rod, e(0.18, 0.265));
    t = mixTargets(t, load, e(0.34, 0.44));
    t = mixTargets(t, cyl, e(0.67, 0.76));
    return mixTargets(t, grip, e(0.85, 0.97));
  }

  /** Beide Klauen vor dem Bild; beim Angriff holt eine Hand aus und reißt quer über das Bild */
  private updateZombieArms(dt: number) {
    this.camera.updateMatrixWorld(true);
    this.twitchT += dt;
    const M = this.holder.matrixWorld;
    const T = this.twitchT;
    const hand = (s: Side) => {
      const m = s === 'r' ? 1 : -1;
      const ph = s === 'r' ? 0 : 2.1;
      const at = (h: (typeof ZOMBIE)['idle' | 'raise' | 'strike']) => {
        // Finger zucken unabhängig voneinander
        const c = Array.from({ length: 17 }, (_, i) => {
          if (i > 14) return 0;
          const f = Math.floor(i / 3);
          const w = Math.sin(T * (1.3 + f * 0.37) + f * 1.9 + ph) * 3 + Math.max(0, Math.sin(T * 0.9 + f * 0.5 + ph) - 0.85) * 60;
          return h.curl * (f === 4 ? 0.4 : 1) + w * (f === 4 ? 0.4 : 1);
        });
        return gripToWorld({ p: [h.p[0] * m, h.p[1], h.p[2]], f: [h.f[0] * m, h.f[1], h.f[2]], t: [h.t[0] * m, h.t[1], h.t[2]], c }, s, M, undefined, 'zombiearms');
      };
      const idle = at(ZOMBIE.idle);
      idle.pos.y += Math.sin(T * 1.6 + ph) * 0.004;
      if (this.slash >= 1 || s !== this.slashSide) return idle;
      const e = (a: number, b: number) => THREE.MathUtils.smoothstep(this.slash, a, b);
      return mixTargets(mixTargets(mixTargets(idle, at(ZOMBIE.raise), e(0, 0.22)), at(ZOMBIE.strike), e(0.22, 0.5)), idle, e(0.6, 1));
    };
    this.fpArms!.update(hand('r'), hand('l'), ZOMBIE.arm);
  }

  setFov(f: number) {
    this.camera.fov = f;
    this.camera.updateProjectionMatrix();
  }

  /** Skin je Waffe (eigene Auswahl aus den Einstellungen) */
  skinOf: (weaponId: string) => string | undefined = () => undefined;
  private weaponKey = '';

  private setWeapon(def: WeaponDef) {
    const skin = this.skinOf(def.id);
    const key = `${def.id}:${skin ?? ''}`;
    if (key === this.weaponKey) return;
    this.weaponKey = key;
    this.def = def;
    if (this.weapon) this.holder.remove(this.weapon);
    // Zombie-Klauen: keine Waffe in der Hand – die (infizierten) Hände selbst sind die Waffe
    this.weapon = def.id === 'claws' ? new THREE.Group() : buildWeaponModel(def, true, skin);
    const pose = WEAPON_POSE[def.id];
    if (pose) this.weapon.rotation.set(...pose);
    this.holder.add(this.weapon);
    this.revolver = null;
    this.magRig = null;
    this.dropFallen();
    this.slash = 1;
    this.throwT = 1;
    // Waffenwechsel: kurzes Einfedern von unten
    this.rotSpring.vel.x -= 4;
    this.posSpring.vel.y -= 0.4;
  }

  onShot(def: WeaponDef) {
    const cat = def.category;
    if (cat === 'knife' || cat === 'grenade') return;
    // Harter Ruck nach hinten, der schon im nächsten Bild zu sehen ist und vor dem nächsten Schuss abklingt
    const k = kickOf(def),
      K = this.kick;
    K.back.w = K.up.w = K.pitch.w = k.w;
    K.yaw.w = k.w * 0.85;
    K.roll.w = k.w * 0.75;
    const side = () => (Math.random() < 0.5 ? -1 : 1) * (0.45 + Math.random() * 0.55);
    K.back.hit(k.back * (0.9 + Math.random() * 0.2));
    K.up.hit(k.up);
    K.pitch.hit(k.pitch * (0.85 + Math.random() * 0.3));
    K.yaw.hit(k.yaw * side());
    K.roll.hit(k.roll * side());
    this.heat = Math.min(1, this.heat + (def.auto ? 0.2 : 0));
    this.sinceShot = 0;
    this.flashSize = k.flash;
    this.flashT = 0;
    shuffleFlash(this.muzzleSprite.material);
    shuffleFlash(this.muzzleSprite2.material);
    // Repetierer und Pumpflinte werfen erst beim Durchladen aus, der Revolver (Basilisk) gar nicht
    if (!this.magRig?.spec.manual && def.id !== 'magnum') this.ejectCasing(cat === 'shotgun');
    this.revolver?.onShot();
    this.magRig?.onShot();
  }
  /**
   * Mündung in Weltkoordinaten der Spielkamera, genau dort, wo sie im Bild zu sehen ist (die Waffe hat ein eigenes
   * Sichtfeld). null, wenn keine Waffe zu sehen ist (Zielfernrohr).
   */
  muzzleIn(cam: THREE.PerspectiveCamera, out: THREE.Vector3): THREE.Vector3 | null {
    const mz = this.holder.visible ? this.weapon?.getObjectByName('muzzle') : undefined;
    if (!mz) return null;
    mz.getWorldPosition(out).applyMatrix4(this.camera.matrixWorldInverse);
    const f = Math.tan((cam.fov * Math.PI) / 360) / Math.tan((this.camera.fov * Math.PI) / 360);
    out.x *= f;
    out.y *= f;
    cam.updateMatrixWorld();
    return out.applyMatrix4(cam.matrixWorld);
  }
  onMelee() {
    this.slash = 0;
    this.slashSide = this.slashSide === 'r' ? 'l' : 'r';
  }
  onThrow() {
    this.throwT = 0;
  }
  inspect() {
    if (this.inspectT >= 1) this.inspectT = 0;
  }

  /** freies Teil aus dem Vorrat (höchstens 14 gleichzeitig) */
  private casing(geo: THREE.BufferGeometry, mat: THREE.Material): Casing {
    let c = this.casings.find((x) => x.life <= 0);
    if (!c) {
      if (this.casings.length >= 14) c = this.casings[0];
      else {
        c = { mesh: new THREE.Mesh(this.casingGeo, this.brass), vel: new THREE.Vector3(), spin: new THREE.Vector3(), life: 0 };
        this.camera.add(c.mesh);
        this.casings.push(c);
      }
    }
    c.mesh.geometry = geo;
    c.mesh.material = mat;
    c.mesh.scale.setScalar(1);
    c.mesh.visible = true;
    return c;
  }

  /** Teil des Revolvers löst sich an seiner aktuellen Stelle und fällt (Kameraraum) */
  private dropPart(from: THREE.Mesh, geo: THREE.BufferGeometry, mat: THREE.Material, along: number) {
    const c = this.casing(geo, mat);
    from.updateWorldMatrix(true, false);
    const m = this.camera.matrixWorld.clone().invert().multiply(from.matrixWorld);
    m.decompose(c.mesh.position, c.mesh.quaternion, c.mesh.scale);
    // Achse der Trommel nach hinten
    c.vel.set(0, 0, 1).applyQuaternion(c.mesh.quaternion).multiplyScalar(along);
    c.vel.x += (Math.random() - 0.5) * 0.16;
    c.spin.set((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 9);
    c.life = 0.8;
  }

  /** Hülse aus dem Auswurffenster (rechts am Gehäuse) – im Kameraraum, fliegt nach rechts oben weg. */
  private ejectCasing(shell: boolean) {
    if (!this.weapon || !this.def) return;
    const c = this.casing(shell ? spareShell.geo() : this.casingGeo, shell ? spareShell.mat : this.brass);
    if (shell) c.mesh.scale.setScalar(spareShell.len);
    const port = new THREE.Vector3(0.018, 0.045, -0.14 * this.def.visual.length - 0.02);
    this.holder.updateMatrix();
    this.sway.updateMatrix();
    port.applyMatrix4(this.holder.matrix).applyMatrix4(this.sway.matrix);
    c.mesh.position.copy(port);
    c.mesh.rotation.set(Math.random() * 3, 0, Math.PI / 2);
    c.vel.set(1.1 + Math.random() * 0.5, 0.9 + Math.random() * 0.4, 0.25 + Math.random() * 0.2);
    c.spin.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, 20 + Math.random() * 15);
    c.life = 0.7;
  }

  update(dt: number, t: number, gun: GunState, s: { speed: number; onGround: boolean; yaw: number; pitch: number; duck: number; scoped: boolean; bob: boolean }) {
    const def: WeaponDef | null = activeWeapon(gun) ?? null;
    if (def) this.setWeapon(def);
    this.holder.visible = this.visible && !s.scoped && !!def;
    const cat = def?.category;
    // Grundposition (rechts unten, Mündung leicht zur Bildmitte)
    // Gewehre etwas weiter weg und tiefer: Ärmel und Schaft lassen mehr vom Bild frei
    const base = new THREE.Vector3(0.205, -0.195, -0.375);
    if (cat === 'pistol') base.set(0.15, -0.15, -0.36);
    if (cat === 'sniper') base.set(0.195, -0.18, -0.335);
    if (cat === 'knife') base.set(0.17, -0.17, -0.3);
    if (cat === 'grenade') base.set(0.13, -0.115, -0.3);
    // Zombie-Hände: Angaben direkt im Kameraraum
    if (this.zombie) base.set(0, 0, 0);
    else base.add(this.offset);
    // Ziehen
    const draw = gun.drawEnd > gun.time ? clamp((gun.drawEnd - gun.time) / Math.max(0.1, def?.drawTime ?? 0.5), 0, 1) : 0;
    // Nachladen (0..1)
    const reloading = gun.reloadEnd > 0 && def ? clamp(1 - (gun.reloadEnd - gun.time) / def.reloadTime, 0, 1) : -1;
    const isRevolver = def?.id === 'magnum';
    if (isRevolver) {
      this.revolver ??= RevolverRig.of(this.weapon!);
      const held = activeHeld(gun);
      // Beim Ausstoßen fallen die leeren Hülsen heraus, nach dem Einsetzen der leere Schnelllader
      const passed = (x: number) => this.lastReload >= 0 && this.lastReload < x && reloading >= x;
      if (this.revolver && passed(REVOLVER_RELOAD.eject)) for (const m of this.revolver.spentRounds()) this.dropPart(m, RevolverRig.spare.spent(), RevolverRig.spare.cartridgeMat, 0.3 + Math.random() * 0.2);
      if (this.revolver && passed(0.66)) this.dropPart(this.revolver.loaderMesh, RevolverRig.spare.loader(), RevolverRig.spare.loaderMat, 0.45);
      this.revolver?.update(dt, held?.mag ?? 0, held?.reserve ?? 0, reloading);
    }
    if (def && this.weapon) this.magRig ??= MagRig.of(this.weapon, def);
    const rig = this.magRig;
    if (rig) {
      const held = activeHeld(gun);
      const was = rig.pose.mag;
      const mag = held?.mag ?? 0;
      // Das alte Magazin löst sich dort, wo es im letzten Bild war
      if (this.lastReload >= 0 && was === 'old' && reloadPose(def!.id, reloading, mag === 0).mag !== 'old') this.dropMagazine(rig, mag === 0);
      rig.update(dt, mag, held?.reserve ?? 0, def!.magSize, reloading);
      if (rig.ejected) this.ejectCasing(cat === 'shotgun');
    }
    const seated = rig ? RELOAD[rig.spec.kind].in : 0.62;
    if (rig?.spec.kind !== 'shells' && reloading >= 0 && this.lastReload >= 0 && this.lastReload < seated && reloading >= seated) {
      // Magazin rastet ein: kleiner Ruck
      this.posSpring.vel.y += 0.35;
      this.rotSpring.vel.x -= 2.5;
    }
    this.lastReload = reloading;
    // Landen: Einfedern
    if (s.onGround && !this.wasOnGround) {
      this.posSpring.vel.y -= 0.7;
      this.rotSpring.vel.x -= 3;
    }
    this.wasOnGround = s.onGround;
    // Laufen: Achter-Bewegung
    const sp = clamp(s.speed / 6.2, 0, 1.2) * (s.onGround ? 1 : 0.15);
    this.bobT += dt * (5.5 + sp * 5.5) * (sp > 0.05 ? 1 : 0.2);
    const bobAmp = s.bob ? 0.011 * sp : 0;
    const breathe = Math.sin(t * 1.4) * 0.0025;
    // Schwanken durch Mausbewegung (Waffe hängt der Blickrichtung nach)
    let dyaw = s.yaw - this.lastYaw;
    if (dyaw > Math.PI) dyaw -= Math.PI * 2;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const dpitch = s.pitch - this.lastPitch;
    this.lastYaw = s.yaw;
    this.lastPitch = s.pitch;
    this.swayX = THREE.MathUtils.lerp(this.swayX, clamp(dyaw * 2.0, -0.07, 0.07), 1 - Math.exp(-dt * 9));
    this.swayY = THREE.MathUtils.lerp(this.swayY, clamp(dpitch * 2.0, -0.07, 0.07), 1 - Math.exp(-dt * 9));
    this.posSpring.step(dt);
    this.rotSpring.step(dt);
    const K = this.kick;
    for (const s of [K.back, K.up, K.pitch, K.yaw, K.roll]) s.step(dt);
    this.sinceShot += dt;
    if (this.sinceShot > 0.13) this.heat *= Math.exp(-dt * 9);
    this.held += (this.heat - this.held) * (1 - Math.exp(-dt / 0.05));
    const pos = base.clone();
    pos.x += Math.sin(this.bobT) * bobAmp + this.swayX * 0.5;
    pos.y += Math.sin(this.bobT * 2) * bobAmp * 0.55 + breathe - this.swayY * 0.5 - draw * 0.25 - s.duck * 0.012;
    pos.add(this.posSpring.v.clone().multiplyScalar(0.12));
    pos.z += K.back.v + this.held * 0.014;
    pos.y += K.up.v - this.held * 0.004;
    let rx = this.rotSpring.v.x * 0.045 + draw * -0.8 + breathe * 2 + K.pitch.v + this.held * 0.018,
      ry = this.swayX * 1.3 + this.rotSpring.v.y * 0.02 + (def && cat !== 'knife' ? 0.05 : 0) + K.yaw.v,
      rz = -this.swayX * 0.9 + this.rotSpring.v.z * 0.02 + Math.sin(this.bobT) * bobAmp * 1.5 + K.roll.v;
    // linke Hand: am Vorderschaft (Gewehre) bzw. stützend am Griff (Pistolen)
    const L = def?.visual.length ?? 0.5;
    const mz = this.weapon?.getObjectByName('muzzle');
    const leftBase = new THREE.Vector3();
    if (cat === 'pistol') leftBase.set(-0.012, -0.03, 0.012);
    else leftBase.set(0, (mz?.position.y ?? 0.04) - 0.04, (mz?.position.z ?? -L * 0.8) * (cat === 'sniper' ? 0.5 : cat === 'shotgun' ? 0.62 : 0.56));
    const left = leftBase.clone();
    let leftRot = cat === 'pistol' ? 0.15 : 0;
    if (reloading >= 0 && this.revolver && isRevolver) {
      const p = revolverPose(reloading);
      // linke Seite zum Spieler drehen, etwas näher heran
      rx += p.up * 0.6 - p.down * 0.2;
      rz += p.roll * 0.1;
      ry += p.roll * 0.6;
      pos.x -= p.roll * 0.03;
      pos.y += p.roll * 0.035 - p.up * 0.065;
      pos.z += p.roll * 0.03;
    } else if (reloading >= 0 && this.magRig) {
      const p = this.magRig.pose;
      const V = RELOAD_VIEW[def!.id] ?? RELOAD_VIEW[this.magRig.spec.kind];
      // Magazinschacht zum Spieler drehen und anheben, zum Durchladen wieder aufrichten
      const a = p.tilt * (1 - p.toBolt), b = p.toBolt;
      rx += V.rot[0] * a + 0.1 * b;
      ry += V.rot[1] * a + 0.1 * b;
      rz += V.rot[2] * a + 0.22 * b;
      pos.x += V.pos[0] * a - 0.02 * b;
      pos.y += V.pos[1] * a - 0.005 * b;
      pos.z += V.pos[2] * a - 0.05 * b;
    } else if (reloading >= 0 && def) {
      // Phasen: kippen → Magazin raus (Hand nach unten) → neues rein → zurück
      const tilt = Math.sin(clamp(reloading / 0.2, 0, 1) * Math.PI * 0.5) * (1 - clamp((reloading - 0.8) / 0.2, 0, 1));
      rx += tilt * 0.18;
      rz += tilt * 0.55;
      ry -= tilt * 0.12;
      pos.y -= tilt * 0.035;
      pos.x -= tilt * 0.03;
      const magZ = cat === 'pistol' ? 0.01 : -L * 0.16;
      const toMag = clamp((reloading - 0.1) / 0.15, 0, 1);
      const out = clamp((reloading - 0.25) / 0.17, 0, 1) - clamp((reloading - 0.45) / 0.17, 0, 1);
      const back = clamp((reloading - 0.68) / 0.2, 0, 1);
      left.lerp(new THREE.Vector3(0, -0.05, magZ), toMag * (1 - back));
      left.y -= out * 0.22;
      leftRot += out * 0.6;
    }
    if (this.slash < 1) {
      this.slash = Math.min(1, this.slash + dt * (this.zombie ? 2.2 : 3.5));
      const k = Math.sin(this.slash * Math.PI) * (this.zombie ? 0.08 : 1);
      ry += k * 1.1;
      rx -= k * 0.4;
      pos.x -= k * 0.12;
      pos.z -= k * 0.08;
    }
    if (this.throwT < 1) {
      this.throwT = Math.min(1, this.throwT + dt * 2.5);
      const k = Math.sin(this.throwT * Math.PI);
      rx -= k * 1.2;
      pos.z -= k * 0.25;
      pos.y += k * 0.08;
    } else if (gun.pin) {
      pos.y += 0.04;
      rx += 0.3;
    }
    if (this.inspectT < 1) {
      this.inspectT = Math.min(1, this.inspectT + dt * 0.4);
      const k = Math.sin(this.inspectT * Math.PI);
      ry += k * 1.2;
      rz += k * 0.5;
      pos.x -= k * 0.05;
    }
    this.holder.position.copy(pos);
    this.holder.rotation.set(rx, ry, rz);
    const useLeft = cat !== 'knife' && cat !== 'grenade';
    if (this.fpArms) {
      this.fpArms.object.visible = this.holder.visible;
      if (this.holder.visible) {
        if (this.zombie) this.updateZombieArms(dt);
        else this.updateArms(isRevolver && this.revolver ? reloading : -1);
      }
    } else {
      this.rightArm.position.set(0, 0, 0);
      this.rightArm.visible = true;
      this.leftArm.visible = useLeft;
      this.leftArm.position.copy(left);
      this.leftArm.rotation.set(leftRot, 0, cat === 'pistol' ? 0.25 : 0.35);
    }
    // Mündungsfeuer
    if (this.flashT < 1 && mz && this.holder.visible) {
      this.flashT += dt / 0.042;
      const big = this.flashSize;
      const k = flashLevel(this.flashT);
      this.holder.worldToLocal(mz.getWorldPosition(this.muzzleSprite.position));
      this.muzzleSprite.scale.setScalar(0.24 * big * (0.75 + k * 0.35));
      this.muzzleSprite2.position.copy(this.muzzleSprite.position).add(new THREE.Vector3(0, 0, -0.07 * big));
      this.muzzleSprite2.scale.setScalar(0.17 * big);
      this.muzzleSprite.material.opacity = Math.min(1, k * 1.6);
      this.muzzleSprite2.material.opacity = k * 0.7;
      this.muzzleSprite.visible = this.muzzleSprite2.visible = true;
      // sitzt vor der Mündung: ein warmer Schimmer auf Lauf und Hand, keine überstrahlten Arme
      this.muzzleLight.intensity = 0.32 * k * big;
      this.muzzleLight.position.copy(this.muzzleSprite.position).setZ(this.muzzleSprite.position.z - 0.04);
      this.holder.localToWorld(this.muzzleLight.position);
    } else {
      this.muzzleSprite.visible = this.muzzleSprite2.visible = false;
      this.muzzleLight.intensity = 0;
    }
    // Hülsen
    for (const c of this.casings) {
      if (c.life <= 0) continue;
      c.life -= dt;
      c.vel.y -= 9.8 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      c.mesh.visible = c.life > 0 && this.holder.visible;
    }
    const f = this.fallen;
    if (f) {
      f.life -= dt;
      f.vel.y -= 9.8 * dt;
      f.part.position.addScaledVector(f.vel, dt);
      // erst frei drehen, wenn es aus dem Schacht ist
      const k = dt * clamp((0.75 - f.life) * 8, 0, 1);
      f.part.rotateX(f.spin.x * k).rotateY(f.spin.y * k).rotateZ(f.spin.z * k);
      f.part.visible = this.holder.visible;
      if (f.life <= 0) this.dropFallen();
    }
  }

  private dropMagazine(rig: MagRig, empty: boolean) {
    this.dropFallen();
    this.camera.updateMatrixWorld(true);
    const part = rig.loose(empty, this.camera);
    if (!part) return;
    const vel = rig.outward().transformDirection(this.camera.matrixWorld.clone().invert()).multiplyScalar(rig.spec.kind === 'pistol' ? 1.1 : 0.5);
    this.fallen = { part, vel, spin: new THREE.Vector3(2.2 + Math.random() * 1.5, (Math.random() - 0.5) * 2, 1.5 + Math.random()), life: 0.8 };
  }
  private dropFallen() {
    // Geometrie und Material gehören der Waffe, hier wird nur die Kopie ausgehängt
    this.fallen?.part.removeFromParent();
    this.fallen = null;
  }

  dispose() {
    this.disposed = true;
    this.fpArms?.dispose();
    this.casingGeo.dispose();
  }
}

let vmEnv: THREE.Texture | null = null;
/**
 * Neutrale Studio-Umgebung für die Waffe in der Hand: Würde sie den (blauen) Himmel spiegeln,
 * sähen dunkle Metalle bläulich-verchromt aus. Einmal erzeugt, für alle Viewmodels geteilt.
 */
export function viewmodelEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  if (vmEnv) return vmEnv;
  const pm = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  vmEnv = pm.fromScene(room, 0.04).texture;
  room.dispose();
  pm.dispose();
  return vmEnv;
}
