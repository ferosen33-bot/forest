import * as THREE from 'three';
import { activeWeapon, clamp, type GunState, type WeaponDef } from '@strike/shared';
import { buildWeaponModel } from './weaponModels';
import type { ThemeDef } from './mapRenderer';

/**
 * Erste-Person-Waffe mit Händen in eigener Szene (wird über die Welt gezeichnet, kein Clipping in Wände).
 * Animationen: Ziehen, Laufen/Wippen, Schwanken, Rückstoß, Nachladen, Ansehen, Messer, Granatenwurf.
 */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private holder = new THREE.Group();
  private sway = new THREE.Group();
  private weapon: THREE.Group | null = null;
  private weaponId = '';
  private arms = new THREE.Group();
  private muzzleSprite: THREE.Sprite;
  private muzzleLight: THREE.PointLight;
  private flashT = 1;
  private kick = 0;
  private kickRot = 0;
  private bobT = 0;
  private lastYaw = 0;
  private lastPitch = 0;
  private swayX = 0;
  private swayY = 0;
  private slash = 1;
  private throwT = 1;
  inspectT = 1;
  visible = true;

  constructor(fov: number, theme: ThemeDef | null, team: 'raven' | 'aegis' | 'zombie' | 'survivor') {
    this.camera = new THREE.PerspectiveCamera(fov, 16 / 9, 0.01, 10);
    this.scene.add(this.camera);
    this.camera.add(this.sway);
    this.sway.add(this.holder);
    const hemi = new THREE.HemisphereLight(theme?.hemiSky ?? 0xcfe0ff, theme?.hemiGround ?? 0x554433, (theme?.hemiIntensity ?? 0.9) * 1.1);
    const key = new THREE.DirectionalLight(theme?.sunColor ?? 0xffffff, Math.min(2.4, (theme?.sunIntensity ?? 2) * 0.8 + 0.4));
    key.position.set(0.6, 1, 0.4);
    const rim = new THREE.DirectionalLight(0xaac8ff, 0.5);
    rim.position.set(-1, 0.4, -0.6);
    this.scene.add(hemi, key, rim);
    // Hände/Ärmel
    const sleeve = new THREE.MeshStandardMaterial({ color: team === 'aegis' ? 0x2f394a : team === 'raven' ? 0x6e6048 : team === 'zombie' ? 0x5e6e5a : 0x45523a, roughness: 0.85 });
    const glove = new THREE.MeshStandardMaterial({ color: team === 'zombie' ? 0x6a7a5a : 0x1c1c1c, roughness: 0.7 });
    // Unterarme verlaufen von der Hand schräg nach hinten-unten aus dem Bild (nie durch die Kamera-Nahebene)
    const mkArm = (x: number, y: number, z: number, rotY: number) => {
      const a = new THREE.Group();
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.36), sleeve);
      s.position.z = 0.2;
      const h = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.05, 0.085), glove);
      h.position.z = 0.0;
      a.add(s, h);
      a.position.set(x, y, z);
      a.rotation.set(0.95, rotY, 0, 'YXZ');
      return a;
    };
    this.arms.add(mkArm(0.01, -0.06, 0.04, 0.35), mkArm(-0.04, -0.03, -0.3, -0.45));
    this.holder.add(this.arms);
    this.holder.scale.setScalar(0.85);
    this.muzzleSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flareTexture(), color: 0xffd9a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }),
    );
    this.muzzleSprite.visible = false;
    this.muzzleLight = new THREE.PointLight(0xffb060, 0, 2, 2);
    this.scene.add(this.muzzleLight);
    this.holder.add(this.muzzleSprite);
  }

  setFov(f: number) {
    this.camera.fov = f;
    this.camera.updateProjectionMatrix();
  }

  private setWeapon(def: WeaponDef) {
    if (def.id === this.weaponId) return;
    this.weaponId = def.id;
    if (this.weapon) this.holder.remove(this.weapon);
    this.weapon = buildWeaponModel(def, true);
    this.holder.add(this.weapon);
    const knife = def.category === 'knife';
    const nade = def.category === 'grenade';
    this.arms.children[1].visible = !knife && !nade && def.category !== 'pistol' ? true : def.category === 'pistol';
    this.arms.children[1].position.set(def.category === 'pistol' ? -0.025 : -0.035, def.category === 'pistol' ? -0.05 : -0.02, def.category === 'pistol' ? 0.03 : -def.visual.length * 0.5);
    this.slash = 1;
    this.throwT = 1;
  }

  onShot(def: WeaponDef) {
    const strong = def.category === 'sniper' || def.category === 'shotgun' ? 1.8 : def.category === 'pistol' ? 0.9 : 1;
    this.kick = Math.min(1.5, this.kick + 0.6 * strong);
    this.kickRot = Math.min(1.5, this.kickRot + 0.5 * strong);
    if (def.category !== 'knife' && def.category !== 'grenade') this.flashT = 0;
  }
  onMelee() {
    this.slash = 0;
  }
  onThrow() {
    this.throwT = 0;
  }
  inspect() {
    if (this.inspectT >= 1) this.inspectT = 0;
  }

  /** Muzzle-Position in Weltkoordinaten der Viewmodel-Szene ist nicht die der Welt; für Tracer nutzt das Spiel die Augposition. */
  update(dt: number, t: number, gun: GunState, s: { speed: number; onGround: boolean; yaw: number; pitch: number; duck: number; scoped: boolean; bob: boolean }) {
    const def: WeaponDef | null = activeWeapon(gun) ?? null;
    if (def) this.setWeapon(def);
    this.holder.visible = this.visible && !s.scoped && !!def;
    // Grundposition
    // Waffe rechts unten, Mündung leicht zur Bildmitte gedreht (Modelle sind in echter Größe gebaut)
    const base = new THREE.Vector3(0.2, -0.2, -0.3);
    if (def?.category === 'pistol') base.set(0.15, -0.15, -0.34);
    if (def?.category === 'knife') base.set(0.17, -0.17, -0.3);
    if (def?.category === 'grenade') base.set(0.16, -0.17, -0.28);
    // Ziehen
    const draw = gun.drawEnd > gun.time ? clamp((gun.drawEnd - gun.time) / Math.max(0.1, def?.drawTime ?? 0.5), 0, 1) : 0;
    // Nachladen
    const reloading = gun.reloadEnd > 0 && def ? clamp(1 - (gun.reloadEnd - gun.time) / def.reloadTime, 0, 1) : -1;
    // Laufen
    const sp = clamp(s.speed / 6.2, 0, 1.2) * (s.onGround ? 1 : 0.2);
    this.bobT += dt * (6 + sp * 5) * (sp > 0.05 ? 1 : 0.25);
    const bobAmp = s.bob ? 0.012 * sp + 0.002 : 0.002;
    // Schwanken durch Mausbewegung
    let dyaw = s.yaw - this.lastYaw;
    if (dyaw > Math.PI) dyaw -= Math.PI * 2;
    if (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const dpitch = s.pitch - this.lastPitch;
    this.lastYaw = s.yaw;
    this.lastPitch = s.pitch;
    this.swayX = THREE.MathUtils.lerp(this.swayX, clamp(dyaw * 2.2, -0.06, 0.06), 1 - Math.exp(-dt * 10));
    this.swayY = THREE.MathUtils.lerp(this.swayY, clamp(dpitch * 2.2, -0.06, 0.06), 1 - Math.exp(-dt * 10));
    this.kick = Math.max(0, this.kick - dt * 9);
    this.kickRot = Math.max(0, this.kickRot - dt * 7);
    const pos = base.clone();
    pos.x += Math.sin(this.bobT) * bobAmp + this.swayX * 0.6;
    pos.y += -Math.abs(Math.cos(this.bobT)) * bobAmp * 0.8 - this.swayY * 0.6 - draw * 0.25 - s.duck * 0.01;
    pos.z += this.kick * 0.045;
    let rx = this.kickRot * 0.09 + draw * -0.8,
      ry = this.swayX * 1.4 + (def && def.category !== 'knife' ? 0.06 : 0),
      rz = -this.swayX * 0.8;
    if (reloading >= 0) {
      const k = Math.sin(reloading * Math.PI);
      rx -= k * 0.5;
      rz += k * 0.6;
      pos.y -= k * 0.06;
    }
    if (this.slash < 1) {
      this.slash = Math.min(1, this.slash + dt * 3.5);
      const k = Math.sin(this.slash * Math.PI);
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
    // Mündungsfeuer
    if (this.flashT < 1 && this.weapon) {
      this.flashT += dt / 0.045;
      const mz = this.weapon.getObjectByName('muzzle');
      if (mz) {
        this.muzzleSprite.position.copy(mz.position).add(this.weapon.position);
        this.muzzleSprite.scale.setScalar(0.12 + Math.random() * 0.06);
        this.muzzleSprite.material.rotation = Math.random() * Math.PI;
        this.muzzleSprite.visible = this.holder.visible;
        this.muzzleLight.intensity = 3 * (1 - this.flashT);
        this.muzzleLight.position.set(0.1, -0.05, -0.6);
      }
    } else {
      this.muzzleSprite.visible = false;
      this.muzzleLight.intensity = 0;
    }
    void t;
  }
}

let flare: THREE.Texture | null = null;
function flareTexture() {
  if (flare) return flare;
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, 'rgba(255,250,220,1)');
  g.addColorStop(0.3, 'rgba(255,190,90,0.8)');
  g.addColorStop(1, 'rgba(255,120,20,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  // Strahlen
  ctx.strokeStyle = 'rgba(255,220,150,0.7)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(s / 2, s / 2);
    ctx.lineTo(s / 2 + Math.cos(a) * s * 0.48, s / 2 + Math.sin(a) * s * 0.48);
    ctx.stroke();
  }
  flare = new THREE.CanvasTexture(c);
  flare.colorSpace = THREE.SRGBColorSpace;
  return flare;
}
