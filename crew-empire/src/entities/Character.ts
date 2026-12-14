// Basis für alle Figuren (Boss, Crew-Mitglieder, Rivalen): Bewegung, Leben, Nahkampf.
import * as THREE from 'three';
import { createCharacterModel, type CharacterRig, type Outfit } from './CharacterModel';
import { WEAPONS, type WeaponId } from '../game/Weapons';
import { createWeapon } from './WeaponModel';

/** Wo eine Figur steht: Stadt oder Innenraum (Kollision + Bodenhöhe). */
export interface Ground {
  collision: { resolve(p: { x: number; z: number }, radius: number): void };
  groundHeight(x: number, z: number): number;
}

export type Team = 'crew' | 'rival' | 'civilian' | 'police';

const ringGeo = new THREE.RingGeometry(0.42, 0.55, 32).rotateX(-Math.PI / 2);

const EXIT_TIME = 0.55;

export class Character {
  model: CharacterRig;
  /** Sitzt in einem Fahrzeug (unsichtbar, keine Kollision) */
  inVehicle = false;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  heading = 0;
  radius = 0.38;
  hp: number;
  alive = true;
  koTimer = 0;
  attackCooldown = 0;
  speed = 0;
  name: string;
  /** Rückstoß nach Treffern */
  private knock = new THREE.Vector3();
  private hpBar: THREE.Group;
  private hpFill: THREE.Sprite;
  private hpShowTimer = 0;
  private ring: THREE.Mesh;
  private ringOn: boolean;
  /** sitzt sichtbar auf einem Autositz (Figur hängt dann am Auto) */
  seated = false;
  /** Auto, in dem die Figur gerade sichtbar sitzt */
  seatedIn: { unseat(ch: Character): void } | null = null;
  /** Waffe in der Hand */
  weapon: WeaponId = 'fists';
  private weaponObj: THREE.Group | null = null;
  /** Sekunden, die die Waffe noch angelegt bleibt */
  private aimT = 0;
  private flashT = 0;
  /** Aussteigen: vom Sitz (Weltlage) zur Standposition neben dem Auto gleiten */
  private exit: { t: number; from: THREE.Vector3; yaw: number } | null = null;

  constructor(
    public team: Team,
    outfit: Outfit,
    public maxHp: number,
    ringColor: THREE.ColorRepresentation | null,
    name = '',
  ) {
    this.name = name;
    this.hp = maxHp;
    this.model = createCharacterModel(outfit);

    // Farbiger Ring unter der Figur → Freund/Feind auf dem kleinen Bildschirm sofort erkennbar
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(ringColor ?? 0xffffff).multiplyScalar(2), transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.ring.position.y = 0.04;
    this.ringOn = ringColor !== null;
    this.ring.visible = this.ringOn;
    this.model.root.add(this.ring);

    // Lebensbalken (Sprites schauen immer zur Kamera)
    this.hpBar = new THREE.Group();
    this.hpBar.position.y = 2.15;
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, opacity: 0.6, transparent: true, depthWrite: false }));
    bg.center.set(0, 0.5);
    bg.scale.set(0.9, 0.09, 1);
    bg.position.x = -0.45;
    this.hpFill = new THREE.Sprite(new THREE.SpriteMaterial({ color: team === 'crew' ? 0x55ff9a : team === 'police' ? 0x4aa3ff : 0xff4a4a, depthWrite: false }));
    this.hpFill.center.set(0, 0.5);
    this.hpFill.scale.set(0.86, 0.06, 1);
    this.hpFill.position.set(-0.43, 0, 0.001);
    this.hpBar.add(bg, this.hpFill);
    this.hpBar.visible = false;
    this.model.root.add(this.hpBar);
  }

  get object(): THREE.Object3D {
    return this.model.root;
  }

  /** Auf einen Autositz setzen / wieder aufstehen: Ring und Lebensbalken ausblenden */
  setSeated(on: boolean): void {
    this.seated = on;
    this.ring.visible = this.ringOn && !on;
    if (on) this.hpBar.visible = false;
  }

  /** Beim Aussteigen aufrufen: die Figur rutscht von dieser Lage (Sitz) zu ihrer neuen Position */
  beginExit(from: THREE.Vector3, yaw: number): void {
    this.exit = { t: 0, from: from.clone(), yaw };
  }

  get exiting(): boolean {
    return this.exit !== null;
  }

  /** Neues Aussehen (Charakter-Editor): Modell austauschen, Ring & Lebensbalken mitnehmen. */
  setOutfit(outfit: Outfit): void {
    const old = this.model.root;
    const parent = old.parent;
    this.model.dispose();
    this.model = createCharacterModel(outfit);
    this.model.root.add(this.ring, this.hpBar);
    this.model.root.position.copy(old.position);
    this.model.root.rotation.copy(old.rotation);
    old.removeFromParent();
    parent?.add(this.model.root);
    if (this.weaponObj) this.model.setWeapon(this.weaponObj, WEAPONS[this.weapon].twoHanded);
  }

  /** Waffe in die Hand nehmen (Fäuste = weglegen) */
  setWeapon(id: WeaponId): void {
    if (id === this.weapon) return;
    this.weapon = id;
    this.weaponObj = createWeapon(id);
    this.model.setWeapon(this.weaponObj, WEAPONS[id].twoHanded);
    this.aimT = 0;
  }

  /** Nahkampf-Animation: mit Schläger ausholen, sonst Faustschlag */
  strike(): void {
    if (this.weapon === 'bat') this.model.swing();
    else this.model.punch();
  }

  /** Waffe für eine Weile anlegen (beim Schießen) */
  aim(seconds = 1.6): void {
    this.aimT = Math.max(this.aimT, seconds);
  }

  get aiming(): boolean {
    return this.aimT > 0;
  }

  /** Mündung in Weltkoordinaten (ohne Waffe: Brusthöhe vor der Figur) */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    const w = this.weaponObj;
    if (w && w.parent && w.visible) {
      w.updateWorldMatrix(true, false);
      return out.copy(w.userData.muzzle as THREE.Vector3).applyMatrix4(w.matrixWorld);
    }
    return out.set(this.position.x + Math.sin(this.heading) * 0.5, this.position.y + 1.35, this.position.z + Math.cos(this.heading) * 0.5);
  }

  /** Mündungsfeuer kurz aufblitzen lassen */
  flash(): void {
    const f = this.weaponObj?.userData.flash as THREE.Sprite | undefined;
    if (!f) return;
    f.visible = true;
    f.material.rotation = Math.random() * Math.PI;
    this.flashT = 0.05;
  }

  /** Bewegt die Figur in Richtung `dir` (wird normalisiert) mit `speed` m/s. */
  move(dir: THREE.Vector3, speed: number, dt: number, turnRate = 12): void {
    if (!this.alive) return;
    const len = Math.hypot(dir.x, dir.z);
    const target = this.velocity.set(0, 0, 0);
    if (len > 0.001) {
      target.set((dir.x / len) * speed, 0, (dir.z / len) * speed);
      const desired = Math.atan2(target.x, target.z);
      this.turnTowards(desired, turnRate * dt);
    }
    this.position.x += target.x * dt;
    this.position.z += target.z * dt;
    this.speed = len > 0.001 ? speed : 0;
  }

  turnTowards(angle: number, maxStep: number): void {
    let d = angle - this.heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.heading += THREE.MathUtils.clamp(d, -maxStep, maxStep);
  }

  faceTowards(p: THREE.Vector3): void {
    this.heading = Math.atan2(p.x - this.position.x, p.z - this.position.z);
  }

  canAttack(): boolean {
    return this.alive && this.attackCooldown <= 0;
  }

  /** Schlag auf ein Ziel. Gibt true zurück, wenn das Ziel dadurch K.O. ging. */
  attack(target: Character, damage: number, cooldown: number): boolean {
    this.attackCooldown = cooldown;
    this.faceTowards(target.position);
    this.strike();
    return target.takeDamage(damage, this.position);
  }

  takeDamage(amount: number, from: THREE.Vector3): boolean {
    if (!this.alive) return false;
    this.hp = Math.max(0, this.hp - amount);
    this.hpShowTimer = 4;
    this.model.hit();
    const away = this.position.clone().sub(from).setY(0);
    if (away.lengthSq() > 1e-4) this.knock.add(away.normalize().multiplyScalar(3.2));
    if (this.hp <= 0) {
      this.knockOut();
      return true;
    }
    return false;
  }

  knockOut(): void {
    this.alive = false;
    this.hp = 0;
    this.koTimer = 0;
    this.speed = 0;
    this.model.setKnockedOut(true);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.15;
  }

  revive(hpFraction = 1): void {
    this.alive = true;
    this.hp = Math.max(1, Math.round(this.maxHp * hpFraction));
    this.model.setKnockedOut(false);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = 0.8;
  }

  heal(amount: number): void {
    if (!this.alive) return;
    this.hp = Math.min(this.maxHp, this.hp + amount);
  }

  update(dt: number, city: Ground): void {
    if (this.weaponObj) this.weaponObj.visible = !this.inVehicle && !this.seated;
    if (this.inVehicle) return;
    this.attackCooldown -= dt;
    if (this.flashT > 0) {
      this.flashT -= dt;
      const f = this.weaponObj?.userData.flash as THREE.Sprite | undefined;
      if (this.flashT <= 0 && f) f.visible = false;
    }
    this.aimT = Math.max(0, this.aimT - dt);
    this.model.setAim(this.aimT > 0 && this.alive);
    if (!this.alive) this.koTimer += dt;
    // Rückstoß abklingen lassen
    if (this.knock.lengthSq() > 1e-4) {
      this.position.addScaledVector(this.knock, dt);
      this.knock.multiplyScalar(Math.max(0, 1 - dt * 8));
    }
    city.collision.resolve(this.position, this.radius);
    const gy = city.groundHeight(this.position.x, this.position.z);
    this.position.y += (gy - this.position.y) * Math.min(1, dt * 18);

    const root = this.model.root;
    root.position.copy(this.position);
    root.rotation.y = this.heading;
    const ex = this.exit;
    if (ex) {
      // zu weit weg (z. B. Festnahme, Teleport) → kein Gleiten
      if (ex.t === 0 && ex.from.distanceToSquared(this.position) > 36) this.exit = null;
      else {
        ex.t = Math.min(1, ex.t + dt / EXIT_TIME);
        const k = ex.t * ex.t * (3 - 2 * ex.t);
        // erst hochkommen (Kopf unter dem Türrahmen), dann seitlich hinaus
        const ky = Math.min(1, k * 1.6);
        root.position.set(
          ex.from.x + (this.position.x - ex.from.x) * k,
          ex.from.y + (this.position.y - ex.from.y) * ky,
          ex.from.z + (this.position.z - ex.from.z) * k,
        );
        const d = Math.atan2(Math.sin(this.heading - ex.yaw), Math.cos(this.heading - ex.yaw));
        root.rotation.y = ex.yaw + d * k;
        if (ex.t >= 1) this.exit = null;
      }
    }
    this.model.update(dt, this.alive ? (this.exit ? 0 : this.speed) : 0);

    this.hpShowTimer -= dt;
    this.hpBar.visible = this.alive && (this.hpShowTimer > 0 || ((this.team === 'rival' || this.team === 'police') && this.hp < this.maxHp));
    this.hpFill.scale.x = 0.86 * (this.hp / this.maxHp);
  }

  dispose(): void {
    this.model.root.removeFromParent();
    this.model.dispose();
    (this.ring.material as THREE.Material).dispose();
  }
}

/** Trennt Figuren voneinander, damit sie nicht ineinander stehen. */
export function separate(chars: Character[]): void {
  for (let i = 0; i < chars.length; i++) {
    const a = chars[i];
    if (!a.alive || a.inVehicle) continue;
    for (let j = i + 1; j < chars.length; j++) {
      const b = chars[j];
      if (!b.alive || b.inVehicle) continue;
      if (Math.abs(b.position.x - a.position.x) > 1 || Math.abs(b.position.z - a.position.z) > 1) continue;
      const dx = b.position.x - a.position.x;
      const dz = b.position.z - a.position.z;
      const min = a.radius + b.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = (min - d) * 0.5;
        a.position.x -= (dx / d) * push;
        a.position.z -= (dz / d) * push;
        b.position.x += (dx / d) * push;
        b.position.z += (dz / d) * push;
      }
    }
  }
}
