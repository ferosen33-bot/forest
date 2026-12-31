import * as THREE from 'three';
import { growthFor, type Growth } from './zombieGrowth';
import { moving } from './blending';
import { createCarriedBomb } from './bomb';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MOVEMENT, clamp, hullHeight, itemOf, type ActionInfo, type EmoteId, type ReloadInfo, type WeaponDef, type Wear } from '@strike/shared';
import { buildWeaponModel } from './weaponModels';
import { ActionTrack } from './actions';
import { CharGun, type DropPart } from './charGun';
import type { WoundKind } from './wounds';
import type { WearPaint } from './paints';
import { RigCharacter, onRigReady, rigReady, type Figure } from './rig';
import type { Blow, SphereWorld } from './ragdoll';
import { AnimThrottle, LOD, animInterval } from './lod';
import { stackTags } from './tagStack';

/**
 * Spielfiguren. Bevorzugt geriggte, animierte Modelle (rig.ts); solange diese laden – oder falls sie nicht
 * geladen werden können – zeigt die Figur die prozedurale Ersatzform. Maße folgen den serverseitigen Hitboxen (Kopf 1.66 m, Brust 1.2–1.44 m,
 * Bauch 0.9–1.12 m, Beine 0.08–0.86 m, Schultern ±0.27 m), damit Treffer dort landen, wo man hinsieht.
 */

export type CharKind = 'raven' | 'aegis' | 'zombie' | 'zombie_fast' | 'zombie_heavy' | 'zombie_spit' | 'zombie_burst' | 'zombie_boss' | 'mother' | 'survivor';

interface Palette {
  cloth: number;
  cloth2: number;
  vest: number;
  skin: number;
  accent: number;
  boots: number;
  helmet: number | null;
  zombie: boolean;
}

const PALETTES: Record<CharKind, Palette> = {
  raven: { cloth: 0x8a7a5c, cloth2: 0x6e6048, vest: 0x2b2a27, skin: 0xc49a7a, accent: 0xff7a1a, boots: 0x2a2420, helmet: null, zombie: false },
  aegis: { cloth: 0x3e4a5c, cloth2: 0x2f394a, vest: 0x1d2633, skin: 0xb98d6c, accent: 0x4cc3ff, boots: 0x1a1d22, helmet: 0x2a3442, zombie: false },
  survivor: { cloth: 0x5b6a4a, cloth2: 0x45523a, vest: 0x3a3226, skin: 0xc89c7c, accent: 0xffd166, boots: 0x2a2420, helmet: null, zombie: false },
  zombie: { cloth: 0x4a4a44, cloth2: 0x3a3834, vest: 0x3a2e2a, skin: 0x7c8a6a, accent: 0x8a1a12, boots: 0x2a2420, helmet: null, zombie: true },
  zombie_fast: { cloth: 0x50463e, cloth2: 0x3c342e, vest: 0x2e2622, skin: 0x8a9478, accent: 0x9a2216, boots: 0x22201e, helmet: null, zombie: true },
  zombie_heavy: { cloth: 0x3a3c40, cloth2: 0x2c2e32, vest: 0x24262a, skin: 0x6a7660, accent: 0x7a1410, boots: 0x1e1e1e, helmet: null, zombie: true },
  zombie_spit: { cloth: 0x3f4a34, cloth2: 0x2e3826, vest: 0x2a2e22, skin: 0x8fa85a, accent: 0x8dff2a, boots: 0x22201e, helmet: null, zombie: true },
  zombie_burst: { cloth: 0x54402e, cloth2: 0x3e2e22, vest: 0x34241c, skin: 0x9a7a5a, accent: 0xff7a1a, boots: 0x22201e, helmet: null, zombie: true },
  zombie_boss: { cloth: 0x6a4a1e, cloth2: 0x3a3228, vest: 0xd06a14, skin: 0x5e6e5a, accent: 0xff2a1a, boots: 0x111111, helmet: 0xe0a21c, zombie: true },
  mother: { cloth: 0x2a1e22, cloth2: 0x1e1418, vest: 0x140e10, skin: 0x5e6e5a, accent: 0xff2a1a, boots: 0x111111, helmet: null, zombie: true },
};

const matCache = new Map<number, THREE.MeshStandardMaterial>();
function mat(color: number, rough = 0.85, metal = 0): THREE.MeshStandardMaterial {
  const key = color * 1000 + Math.round(rough * 100) + metal * 7;
  let m = matCache.get(key);
  if (!m) matCache.set(key, (m = moving(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }))));
  return m;
}

/** Zusammengefasste Körperteile je Figurentyp+Knochen (geteilt zwischen allen Figuren gleichen Typs) */
const mergedParts = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material }[]>();
const vcMats = new Map<string, THREE.MeshStandardMaterial>();
function vcMat(rough: number, metal: number) {
  const k = `${rough}|${metal}`;
  let m = vcMats.get(k);
  if (!m) vcMats.set(k, (m = moving(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal }))));
  return m;
}

const boxGeo = new Map<string, THREE.BoxGeometry>();
function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const k = `${w}:${h}:${d}`;
  let g = boxGeo.get(k);
  if (!g) boxGeo.set(k, (g = new THREE.BoxGeometry(w, h, d)));
  const mesh = new THREE.Mesh(g, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Rückstoß auf Schultern und Arme (1 = Sturmgewehr) */
const KICK_BY: Record<string, number> = { pistol: 0.75, smg: 0.55, rifle: 0.9, lmg: 0.75, dmr: 1.2, shotgun: 1.7, sniper: 1.9 };
const KICK: Record<string, number> = { harrier: 1.5 };

const DOWN = { x: 0, y: -1, z: 0 };
const NO_ACTION: ActionInfo = { pin: 0, thrown: 0, melee: 0 };

export interface CharState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  duck: number;
  alive: boolean;
  onGround: boolean;
  /** Geschwindigkeit in Weltkoordinaten (für Laufanimation) */
  vx: number;
  vz: number;
  firing: boolean;
  reload: ReloadInfo | null;
  planting: boolean;
  weapon: WeaponDef | null;
  attackAnim?: number; // NPC-Zombies: 0..1
  /** Stift gezogen, geworfen, zugeschlagen (aus dem Snapshot) */
  action?: ActionInfo;
  /** trägt die Bombe (auf dem Rücken sichtbar) */
  bomb?: boolean;
}

const _tag = new THREE.Vector3();
/** Namenstafel in fester Bildschirmgröße: Breite, Höhe, Abstand über dem Kopf und Zeilenhöhe in Tafelhöhen */
const TAG_W = 0.176,
  TAG_H = 0.033,
  TAG_LIFT = -0.45,
  TAG_ROW = 0.68;

export class CharacterModel {
  readonly root = new THREE.Group();
  private body = new THREE.Group(); // dreht mit yaw, enthält alles
  private pelvis = new THREE.Group();
  private spine = new THREE.Group();
  private head = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private kneeL = new THREE.Group();
  private kneeR = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private elbowL = new THREE.Group();
  private elbowR = new THREE.Group();
  private weaponHolder: THREE.Object3D = new THREE.Group();
  private weaponId = '';
  private phase = 0;
  private deadT = -1;
  private deathDir = 1;
  private recoil = 0;
  private wasFiring = false;
  readonly scale: number;
  nameTag: THREE.Sprite | null = null;
  /** Breite des Namens als Anteil der Tafel (für `placeNames`) */
  private tagW = 1;
  private marker: THREE.Sprite | null = null;

  private rig: RigCharacter | null = null;
  /** Körper samt Haltung (für Umrisse durch Wände) */
  get skin() {
    return this.rig?.mesh ?? null;
  }
  private disposed = false;
  private lastState: CharState | null = null;
  private carried: THREE.Object3D | null = null;
  // Detailstufe (lod.ts)
  private throttle: AnimThrottle;
  private lodInterval = 1;
  private lodFar = false;
  private shadowOn = true;
  private shadowKey = '';
  private lodAlive = true;
  private lodFiring = false;

  constructor(
    readonly kind: CharKind,
    scale = 1,
    readonly seed = 0,
    /** Aussehen innerhalb des Teams (0–3), damit Mitspieler nicht alle gleich aussehen */
    readonly look = 0,
  ) {
    this.scale = scale;
    this.throttle = new AnimThrottle(Math.abs(seed) % LOD.offscreen);
    this.root.add(this.body);
    this.root.scale.setScalar(scale);
    const fig = this.rigSpec().figure;
    if (rigReady(fig)) this.buildRig();
    else {
      this.buildBoxes();
      onRigReady(fig, () => {
        if (!this.disposed) this.upgrade();
      });
    }
  }

  /** Figur und Färbung je Typ; gewöhnliche Zombies wechseln je nach Spieler */
  private rigSpec(): { figure: Figure; tint?: number; glow?: number } {
    const n = Math.imul(this.seed + 7, 2654435761) >>> 0;
    switch (this.kind) {
      case 'raven':
      case 'aegis':
      case 'survivor':
        return { figure: this.look ? (`${this.kind}${this.look + 1}` as Figure) : this.kind };
      case 'zombie_fast':
        return { figure: 'zwoman', glow: 0xd8ff6a };
      case 'zombie_heavy':
        return { figure: 'hazmat', glow: 0xd8ff6a };
      case 'zombie_spit':
        return { figure: 'zman', tint: 0xb4d890, glow: 0x9dff3a };
      case 'zombie_burst':
        return { figure: 'zman', tint: 0xe8b890, glow: 0xff8a2a };
      case 'zombie_boss':
        return { figure: 'mutant', glow: 0xffa21a };
      case 'mother':
        return { figure: 'mutant', glow: 0xff2a1a };
      default:
        return { figure: (['zman', 'zwoman', 'hazmat'] as const)[n % 3], glow: 0xd8ff6a };
    }
  }

  private buildRig() {
    const sp = this.rigSpec();
    this.rig = new RigCharacter(sp.figure, sp);
    this.body.add(this.rig.object, this.rig.weaponHolder);
    this.weaponHolder = this.rig.weaponHolder;
    this.rig.setWear(this.worn);
    this.growth = growthFor(this.kind, this.rig);
  }

  /** Auswüchse der besonderen Zombies (LETZTE SCHICHT): schwellen an, wenn sie gleich zuschlagen */
  private growth: Growth | null = null;
  swell(k: number) {
    this.growth?.set(k);
  }

  /** Ersatzfigur gegen das geriggte Modell tauschen, sobald es geladen ist */
  private upgrade() {
    this.body.clear();
    this.carried = null;
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    const wid = this.weaponId;
    this.weaponId = '';
    this.buildRig();
    if (this.lastState) {
      this.setWeapon(this.lastState.weapon);
      this.update(this.lastState, 0, 0);
    } else if (wid) this.weaponId = '';
  }

  private buildBoxes() {
    const kind = this.kind;
    const P = PALETTES[kind];
    const cloth = mat(P.cloth),
      cloth2 = mat(P.cloth2),
      vest = mat(P.vest, 0.7),
      skin = mat(P.skin, 0.75),
      accent = mat(P.accent, 0.5),
      boots = mat(P.boots, 0.9);
    this.body.add(this.pelvis);
    this.pelvis.position.y = 0.9;
    // Becken
    this.pelvis.add(box(0.34, 0.16, 0.22, cloth2, 0, 0, 0));
    // Beine (Pivot an der Hüfte)
    for (const [leg, knee, sx] of [
      [this.legL, this.kneeL, -0.11],
      [this.legR, this.kneeR, 0.11],
    ] as const) {
      leg.position.set(sx, -0.02, 0);
      this.pelvis.add(leg);
      leg.add(box(0.16, 0.44, 0.17, cloth, 0, -0.22, 0));
      if (!P.zombie) leg.add(box(0.17, 0.12, 0.06, mat(0x1a1a1a), 0, -0.4, -0.08)); // Knieschoner
      knee.position.y = -0.44;
      leg.add(knee);
      knee.add(box(0.14, 0.4, 0.15, cloth, 0, -0.2, 0));
      knee.add(box(0.15, 0.1, 0.26, boots, 0, -0.41, -0.04));
    }
    // Wirbelsäule (Oberkörper) – dreht anteilig mit der Blickneigung
    this.spine.position.y = 0.08;
    this.pelvis.add(this.spine);
    this.spine.add(box(0.36, 0.24, 0.24, cloth, 0, 0.12, 0)); // Bauch 0.9–1.12
    this.spine.add(box(0.46, 0.34, 0.28, cloth, 0, 0.42, 0)); // Brust 1.2–1.44
    if (!P.zombie) {
      this.spine.add(box(0.48, 0.38, 0.32, vest, 0, 0.4, 0));
      this.spine.add(box(0.1, 0.12, 0.06, vest, -0.12, 0.2, -0.17)); // Taschen
      this.spine.add(box(0.1, 0.12, 0.06, vest, 0.12, 0.2, -0.17));
      this.spine.add(box(0.06, 0.06, 0.02, accent, -0.2, 0.52, -0.165)); // Abzeichen
      if (kind === 'raven') this.spine.add(box(0.34, 0.32, 0.14, mat(0x3a3428), 0, 0.42, 0.21)); // Rucksack
    } else {
      // zerrissene Kleidung, Wunden
      this.spine.add(box(0.2, 0.14, 0.02, accent, 0.06, 0.32, -0.145));
      this.spine.add(box(0.12, 0.08, 0.02, mat(0x5a0a08), -0.12, 0.1, -0.125));
    }
    // Kopf
    this.head.position.y = 0.68;
    this.spine.add(this.head);
    this.head.add(box(0.12, 0.1, 0.12, skin, 0, -0.04, 0)); // Hals
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), skin);
    skull.position.y = 0.1;
    skull.castShadow = true;
    this.head.add(skull);
    if (P.helmet !== null) {
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 10, 0, Math.PI * 2, 0, Math.PI / 1.9), mat(P.helmet, 0.6, 0.2));
      helm.position.y = 0.12;
      helm.castShadow = true;
      this.head.add(helm);
      this.head.add(box(0.2, 0.05, 0.04, mat(0x111418, 0.2, 0.5), 0, 0.12, -0.12)); // Visier
    } else if (!P.zombie) {
      // Sturmhaube + Brille
      const hood = new THREE.Mesh(new THREE.SphereGeometry(0.132, 16, 10), mat(0x22201c));
      hood.position.y = 0.1;
      hood.scale.set(1, 1.02, 1);
      this.head.add(hood);
      this.head.add(box(0.22, 0.06, 0.05, mat(0x0c0c0c, 0.15, 0.4), 0, 0.13, -0.115));
      this.head.add(box(0.05, 0.04, 0.02, accent, 0.11, 0.2, -0.05));
    } else {
      // Zombie: leuchtende Augen
      const eyeMat = moving(new THREE.MeshStandardMaterial({ color: 0x111111, emissive: kind === 'mother' ? 0xff2a1a : 0xd8ff6a, emissiveIntensity: 3 }));
      this.head.add(box(0.035, 0.02, 0.02, eyeMat, -0.045, 0.12, -0.12));
      this.head.add(box(0.035, 0.02, 0.02, eyeMat, 0.045, 0.12, -0.12));
    }
    // Arme (Pivot an der Schulter)
    for (const [arm, elbow, sx] of [
      [this.armL, this.elbowL, -0.29],
      [this.armR, this.elbowR, 0.29],
    ] as const) {
      arm.position.set(sx, 0.56, 0);
      this.spine.add(arm);
      arm.add(box(0.13, 0.3, 0.13, cloth, 0, -0.15, 0));
      elbow.position.y = -0.3;
      arm.add(elbow);
      elbow.add(box(0.11, 0.28, 0.11, P.zombie ? skin : cloth2, 0, -0.14, 0));
      elbow.add(box(0.1, 0.1, 0.1, P.zombie ? skin : mat(0x1c1c1c), 0, -0.31, 0)); // Hand/Handschuh
    }
    this.weaponHolder.position.set(0.12, 0.36, -0.32);
    this.spine.add(this.weaponHolder);
    this.mergeParts();
  }

  /**
   * Performance: alle Teile eines Knochens (gleiche Rauheit/Metallizität) zu EINEM Mesh mit Vertex-Farben
   * zusammenfassen – halbiert die Draw Calls je Figur (Haupt- und Schattenpass). Die zusammengefasste
   * Geometrie wird je Figurentyp und Knochen geteilt. Leuchtende Teile (Zombie-Augen) bleiben einzeln.
   */
  private mergeParts() {
    const bones: Record<string, THREE.Group> = {
      pelvis: this.pelvis, spine: this.spine, head: this.head, legL: this.legL, legR: this.legR,
      kneeL: this.kneeL, kneeR: this.kneeR, armL: this.armL, armR: this.armR, elbowL: this.elbowL, elbowR: this.elbowR,
    };
    for (const [name, bone] of Object.entries(bones)) {
      const key = `${this.kind}:${name}`;
      let parts = mergedParts.get(key);
      const meshes = bone.children.filter((c): c is THREE.Mesh => {
        const m = c as THREE.Mesh;
        const mt = m.material as THREE.MeshStandardMaterial;
        return !!m.isMesh && !Array.isArray(mt) && !(mt.emissiveIntensity > 0 && mt.emissive.getHex() !== 0);
      });
      if (meshes.length < 2) continue;
      if (!parts) {
        const byMat = new Map<string, THREE.BufferGeometry[]>();
        for (const m of meshes) {
          const mt = m.material as THREE.MeshStandardMaterial;
          const k = `${mt.roughness}|${mt.metalness}`;
          m.updateMatrix();
          const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
          const n = g.getAttribute('position').count;
          const col = new Float32Array(n * 3);
          for (let i = 0; i < n; i++) col.set([mt.color.r, mt.color.g, mt.color.b], i * 3);
          g.setAttribute('color', new THREE.BufferAttribute(col, 3));
          let l = byMat.get(k);
          if (!l) byMat.set(k, (l = []));
          l.push(g);
        }
        parts = [];
        for (const [k, geos] of byMat) {
          const geo = mergeGeometries(geos, false);
          for (const g of geos) g.dispose();
          if (!geo) continue;
          const [rough, metal] = k.split('|').map(Number);
          parts.push({ geo, mat: vcMat(rough, metal) });
        }
        mergedParts.set(key, parts);
      }
      for (const m of meshes) bone.remove(m);
      for (const pt of parts) {
        const mesh = new THREE.Mesh(pt.geo, pt.mat);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.name = `part:${name}`;
        bone.add(mesh);
      }
    }
  }

  /** Bombe auf dem Rücken (am Rucksack) ein-/ausblenden */
  private setCarriedBomb(on: boolean) {
    if (!this.rig) return;
    if (on && !this.carried) {
      const g = createCarriedBomb();
      // aufrecht auf der Rückenplatte, Oberseite nach hinten; Modellraum: hinten = -Z
      if (this.rig.attach(g, 'spine_03', new THREE.Vector3(0, 1.17, this.rig.backZ - 0.004), new THREE.Euler(-Math.PI / 2, -Math.PI / 2, 0))) this.carried = g;
    }
    if (this.carried) this.carried.visible = on;
  }

  private worn: WearPaint | null = null;
  /** Handschuhe und Kleidung; darf in jedem Bild aufgerufen werden */
  setWear(w: Wear | undefined, full = false) {
    const g = itemOf(w?.glove)?.paint,
      o = itemOf(w?.outfit)?.paint;
    if (g === this.worn?.glove && o === this.worn?.outfit && (!this.worn || full === this.worn.full)) return;
    this.worn = g || o ? { glove: g, outfit: o, full } : null;
    this.rig?.setWear(this.worn);
  }

  /** Skin je Waffe dieses Spielers (aus der Spielerliste) */
  skinOf: (weaponId: string) => string | undefined = () => undefined;

  /** Loses Magazin bzw. Hülse an die Welt übergeben */
  onDrop: DropPart = (part) => part.removeFromParent();
  private gun: CharGun | null = null;
  private readonly track = new ActionTrack();
  private held: WeaponDef | null = null;
  /** Schlag eines Spieler-Zombies, klingt ab 1..0 */
  private strike = 0;

  setWeapon(def: WeaponDef | null) {
    const skin = def ? this.skinOf(def.id) : undefined;
    const id = def ? `${def.id}:${skin ?? ''}` : '';
    if (id === this.weaponId) return;
    this.weaponId = id;
    this.weaponHolder.clear();
    this.gun = null;
    if (def && def.id !== 'claws') {
      const m = buildWeaponModel(def, false, skin);
      // Granaten etwas größer, damit man sie in der Hand erkennt
      m.scale.setScalar(!this.rig ? 0.85 : def.category === 'grenade' ? 1.3 : 0.9);
      m.traverse((o) => ((o as THREE.Mesh).castShadow = true));
      this.weaponHolder.add(m);
      if (this.rig) {
        this.gun = new CharGun(def, skin, m, this.rig.figure);
        this.gun.drop = (part, vel, life) => this.onDrop(part, vel, life);
      }
    }
  }

  /** Detailstufe nach Kameraabstand setzen (vor update aufrufen). */
  setLod(dist: number, onScreen: boolean) {
    this.lodInterval = animInterval(dist, onScreen);
    this.shadowOn = dist <= LOD.shadow;
    this.lodFar = dist > LOD.mesh;
  }

  /** Aktuelles Animationsintervall (für Tests/Diagnose) */
  get animEvery(): number {
    return this.lodInterval;
  }

  /** Schattenwurf an/aus; merkt sich, welche Teile ursprünglich Schatten werfen. */
  private applyShadow() {
    const key = `${this.shadowOn}|${this.weaponId}|${this.rig ? 1 : 0}|${this.carried ? 1 : 0}|${this.gun?.split ? 1 : 0}`;
    if (key === this.shadowKey) return;
    this.shadowKey = key;
    const on = this.shadowOn;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.userData.cs === undefined) m.userData.cs = m.castShadow;
      m.castShadow = on && m.userData.cs;
    });
  }

  /** Tödlicher Treffer dieses Spielers, falls gerade gemeldet */
  blowOf: () => Blow | null = () => null;
  /** Kollision der Map für fallende Körper */
  world: SphereWorld | null = null;
  /** Bodenhöhe unter einem Fuß: von Stufenhöhe über der Figur nach unten */
  private readonly floorAt = (x: number, y: number, z: number) => {
    const h = this.world?.raycast?.({ x, y: y + 0.5, z }, DOWN, 0.95);
    return h && h.t > 0.02 ? y + 0.5 - h.t : null;
  };
  /** Ort und Richtung im Moment des Todes: Leichen bewegen sich nur noch durch ihre Fallphysik */
  private grave: { x: number; y: number; z: number; yaw: number } | null = null;
  private living = false;
  private vy = 0;
  private lastY = 0;
  private landed = 0;
  private lastShot = 9;

  /** Schuss dieser Figur (Ereignis vom Server, im Takt mit Mündungsfeuer und Knall) */
  shot() {
    if (!this.rig || !this.held || !this.lastState?.alive) return;
    this.lastShot = 0;
    this.rig.kick(KICK[this.held.id] ?? KICK_BY[this.held.category] ?? 0);
  }

  /** Geste auf der Basis */
  emote(id: EmoteId) {
    this.rig?.emote(id);
  }
  get emoting() {
    return this.rig?.emoting ?? null;
  }

  /** Zeitsprung (Ende der Killcam): Wer tot ist, liegt schon – er fällt nicht noch einmal */
  jumpCut() {
    this.living = false;
    this.grave = null;
    this.rig?.relocate();
  }

  /** false: Der Server legt die Waffe selbst in die Welt (groundWeapons.ts) */
  dropsWeapon = true;
  private dropWeapon(vel: THREE.Vector3) {
    const m = this.weaponHolder.visible ? this.weaponHolder.children.find((c) => c.visible) : undefined;
    if (m && this.dropsWeapon) {
      m.updateWorldMatrix(true, false);
      m.matrixWorld.decompose(m.position, m.quaternion, m.scale);
      this.root.parent?.add(m);
      m.visible = true;
      this.onDrop(m, vel.clone().multiplyScalar(0.6).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.2, (Math.random() - 0.5) * 0.8)), 14, 0.028);
    }
    this.weaponHolder.clear();
    this.weaponId = '';
    this.gun = null;
  }

  update(s: CharState, dt: number, t: number) {
    const wasAlive = this.living;
    this.living = s.alive;
    this.lastState = s;
    if (this.rig && !s.alive) {
      const G = this.grave;
      if (G && Math.hypot(s.x - G.x, s.y - G.y, s.z - G.z) > 2.5) {
        this.grave = null;
        this.rig.relocate();
      }
      this.grave ??= { x: s.x, y: s.y, z: s.z, yaw: s.yaw };
    } else this.grave = null;
    const at = this.grave ?? s;
    this.root.position.set(at.x, at.y, at.z);
    this.body.rotation.y = at.yaw;
    const P = PALETTES[this.kind];
    if (this.rig) {
      this.lastShot += dt;
      if (s.alive && dt > 0) {
        // Aufkommen nach einem Sprung oder Sturz
        const v = Math.abs(s.y - this.lastY) > 2 ? 0 : (s.y - this.lastY) / dt;
        if (!s.onGround) this.vy += (v - this.vy) * Math.min(1, dt * 25);
        else {
          if (this.vy < -1) this.landed = -this.vy;
          this.vy = 0;
        }
      }
      this.lastY = s.y;
      if (!s.alive && wasAlive) {
        const vel = new THREE.Vector3(s.vx, Math.max(-6, Math.min(3, this.vy)), s.vz).clampLength(0, 6.5);
        this.rig.deathVel.copy(vel);
        this.rig.blow = this.blowOf();
        this.rig.ground = this.world;
        this.root.updateMatrixWorld(true);
        this.dropWeapon(vel);
        this.vy = this.landed = 0;
      } else if (!s.alive && this.rig.unseen) this.rig.ground = this.world;
      const act = s.action ?? NO_ACTION;
      let started = false;
      if (!s.alive) {
        this.track.reset();
        this.held = null;
      } else if (P.zombie) {
        started = this.track.input(act);
        this.strike = started ? 1 : Math.max(0, this.strike - dt * 1.9);
      } else {
        started = this.track.input(act);
        // Beim Wurf ist die Hand leer: Der Server meldet schon die nächste Waffe, gezeigt wird sie erst danach
        const next = act.thrown && this.held?.category === 'grenade' ? this.held : s.weapon;
        if (this.held && next && next.id !== this.held.id && !act.thrown) this.track.draw();
        this.held = next;
      }
      const weapon = P.zombie ? s.weapon : this.held;
      if (s.alive) this.setWeapon(weapon);
      this.setCarriedBomb(!!s.bomb && s.alive);
      const speed = Math.hypot(s.vx, s.vz);
      const cat = weapon?.category;
      const armed = P.zombie || !weapon ? 'none' : cat === 'pistol' ? 'pistol' : cat === 'knife' || cat === 'grenade' ? 'melee' : 'gun';
      this.rig.setFar(this.lodFar);
      this.applyShadow();
      // Zustandswechsel (Tod, erster Schuss) sofort zeigen, sonst nach Detailstufe drosseln
      const shot = s.firing && !this.lodFiring;
      if (shot && this.lastShot > 0.3) this.shot();
      const force = dt === 0 || s.alive !== this.lodAlive || shot || started;
      this.lodAlive = s.alive;
      this.lodFiring = s.firing;
      const adt = this.throttle.step(dt, this.lodInterval, force);
      if (adt === null) return;
      const gun = s.alive && !P.zombie && !s.planting ? (this.gun?.update(adt, s.reload, shot, this.lodInterval < LOD.offscreen) ?? null) : null;
      this.rig.update(
        {
          yaw: s.yaw,
          pitch: s.pitch,
          duck: s.duck,
          alive: s.alive,
          onGround: s.onGround,
          fwd: s.vx * -Math.sin(s.yaw) + s.vz * -Math.cos(s.yaw),
          side: s.vx * Math.cos(s.yaw) - s.vz * Math.sin(s.yaw),
          speed,
          armed,
          firing: s.firing,
          gun,
          planting: s.planting,
          attack: Math.max(s.attackAnim ?? 0, this.strike),
          action: this.track.update(adt),
          empty: act.thrown !== 0,
          zombie: P.zombie,
          landed: this.landed,
          vy: this.vy,
          floor: this.lodInterval < LOD.offscreen && !this.lodFar ? this.floorAt : null,
        },
        adt,
      );
      this.landed = 0;
      return;
    }
    if (!s.alive) {
      if (this.deadT < 0) {
        this.deadT = 0;
        this.deathDir = Math.random() < 0.5 ? -1 : 1;
      }
      this.deadT += dt;
      const k = clamp(this.deadT / 0.45, 0, 1);
      const e = 1 - (1 - k) * (1 - k);
      this.body.rotation.x = -e * 1.45;
      this.body.rotation.z = e * 0.25 * this.deathDir;
      this.body.position.y = -e * 0.0;
      this.pelvis.position.y = 0.9 - e * 0.72;
      this.legL.rotation.x = e * 0.5;
      this.legR.rotation.x = e * 0.2;
      this.kneeL.rotation.x = e * 0.6;
      this.armL.rotation.x = -e * 2.4;
      this.armR.rotation.x = -e * 2.0;
      this.armL.rotation.z = -e * 0.5;
      this.armR.rotation.z = e * 0.5;
      this.weaponHolder.visible = false;
      return;
    }
    this.deadT = -1;
    this.body.rotation.x = 0;
    this.body.rotation.z = 0;
    this.weaponHolder.visible = true;
    this.setWeapon(s.weapon);
    // Laufbewegung relativ zur Blickrichtung
    const speed = Math.hypot(s.vx, s.vz);
    const fwd = s.vx * -Math.sin(s.yaw) + s.vz * -Math.cos(s.yaw); // >0 vorwärts
    const side = s.vx * Math.cos(s.yaw) - s.vz * Math.sin(s.yaw);
    const run = clamp(speed / MOVEMENT.runSpeed, 0, 1.3);
    this.phase += dt * (4 + speed * 1.55) * (fwd < -0.3 ? -1 : 1);
    const amp = s.onGround ? run * 0.75 : 0.15;
    const swing = Math.sin(this.phase) * amp;
    // Ducken: Knie beugen, Becken senken (Kopfhöhe ≈ Hitbox-Kopf beim Ducken)
    const duck = s.duck;
    const hipY = 0.9 * (hullHeight(duck) / MOVEMENT.standHeight) + duck * 0.06;
    this.pelvis.position.y = hipY;
    const bend = duck * 1.25;
    const sideLean = clamp(side / MOVEMENT.runSpeed, -1, 1) * 0.25;
    this.legL.rotation.set(-bend * 0.9 + swing, 0, -sideLean * 0.4);
    this.legR.rotation.set(-bend * 0.9 - swing, 0, -sideLean * 0.4);
    this.kneeL.rotation.x = bend * 1.6 + Math.max(0, -Math.sin(this.phase)) * amp * 1.2;
    this.kneeR.rotation.x = bend * 1.6 + Math.max(0, Math.sin(this.phase)) * amp * 1.2;
    if (!s.onGround) {
      this.legL.rotation.x -= 0.5;
      this.kneeL.rotation.x += 0.9;
      this.legR.rotation.x -= 0.2;
      this.kneeR.rotation.x += 0.5;
    }
    // Oberkörper: Neigung folgt dem Zielwinkel, beim Ducken leicht vorgebeugt
    const lean = duck * 0.35;
    this.spine.rotation.set(lean + s.pitch * 0.45, 0, Math.sin(this.phase) * amp * 0.06);
    this.head.rotation.x = s.pitch * 0.55 - lean * 0.6;
    // Atmen
    this.spine.position.y = 0.08 + Math.sin(t * 2.1) * 0.005;
    if (s.firing && !this.wasFiring) this.recoil = 1;
    this.wasFiring = s.firing;
    this.recoil = Math.max(0, this.recoil - dt * 8);
    if (P.zombie) {
      // Arme nach vorn gestreckt, Angriff schlägt zu
      const atk = s.attackAnim ?? 0;
      const reach = -1.35 + Math.sin(this.phase * 0.5) * 0.12 - atk * 0.8;
      this.armL.rotation.set(reach, 0, 0.1);
      this.armR.rotation.set(reach + Math.sin(this.phase * 0.5 + 1) * 0.15, 0, -0.1);
      this.elbowL.rotation.x = -0.2;
      this.elbowR.rotation.x = -0.25 - atk * 0.5;
      this.spine.rotation.x += 0.25;
    } else {
      // Waffe im Anschlag
      const k = s.weapon?.category === 'pistol' ? 1 : 0;
      const rec = this.recoil * 0.12;
      this.armR.rotation.set(-1.25 - rec + (s.reload ? 0.5 : 0), 0, 0.05);
      this.elbowR.rotation.x = -0.55 + k * 0.4;
      this.armL.rotation.set(-1.15 - rec * 0.6 - (s.reload ? Math.sin(t * 10) * 0.2 : 0), 0, -0.55 + k * 0.35);
      this.elbowL.rotation.x = -0.9 + k * 0.5;
      this.weaponHolder.position.z = -0.32 + rec * 0.3;
      this.weaponHolder.rotation.x = s.reload ? 0.5 : 0;
      if (s.planting) {
        this.armR.rotation.x = -0.4;
        this.armL.rotation.x = -0.4;
        this.weaponHolder.visible = false;
      }
    }
  }

  setNameTag(text: string | null, color = '#cfe8ff') {
    for (const t of [this.nameTag, this.marker])
      if (t) {
        this.root.remove(t);
        t.material.map?.dispose();
        t.material.dispose();
      }
    this.nameTag = this.marker = null;
    if (!text) return;
    // Beide in fester Bildschirmgröße: nah wird nichts riesig, fern bleibt es lesbar
    const sprite = (w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      draw(c.getContext('2d')!);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false, fog: false }));
      s.position.y = 2.02;
      s.renderOrder = 10;
      s.visible = false;
      this.root.add(s);
      return s;
    };
    this.nameTag = sprite(256, 48, (g) => {
      g.font = '600 25px "Segoe UI", system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 6;
      g.strokeStyle = 'rgba(0,0,0,0.75)';
      this.tagW = Math.min(244, g.measureText(text).width + 8) / 256;
      g.strokeText(text, 128, 24, 244);
      g.fillStyle = color;
      g.fillText(text, 128, 24, 244);
    });
    this.nameTag.scale.set(TAG_W, TAG_H, 1);
    this.nameTag.center.set(0.5, TAG_LIFT);
    this.marker = sprite(32, 32, (g) => {
      g.beginPath();
      g.moveTo(5, 8);
      g.lineTo(27, 8);
      g.lineTo(16, 25);
      g.closePath();
      g.lineWidth = 5;
      g.strokeStyle = 'rgba(0,0,0,0.75)';
      g.stroke();
      g.fillStyle = color;
      g.fill();
    });
    this.marker.scale.set(0.015, 0.015, 1);
    this.marker.center.set(0.5, 0);
  }

  /**
   * Markierung über Mitspielern: ein kleines Dreieck, der Name nur beim Hinsehen. Verschwindet dicht vor der Kamera und
   * hinter der Anzeige am oberen Bildrand.
   */
  updateNameTag(camera: THREE.Camera, dist: number, wide: number) {
    const tag = this.nameTag,
      mark = this.marker;
    if (!tag || !mark) return;
    const alive = !!this.lastState?.alive;
    _tag.set(this.root.position.x, this.root.position.y + 2.02, this.root.position.z).project(camera);
    const show = alive && dist > 1.6 && _tag.z < 1 && !(_tag.y > 0.72 && Math.abs(_tag.x) < 0.62);
    // Abstand zur Bildmitte in halben Bildhöhen
    const off = Math.hypot(_tag.x * wide, _tag.y + (1.1 / Math.max(2, dist)) * 0.9);
    const near = off < 0.3 ? 1 : 0;
    mark.visible = show;
    tag.visible = show && near > 0;
    mark.material.opacity = near ? 0.95 : dist > 40 ? 0.35 : 0.6;
    this.tagAt = tag.visible ? { x: _tag.x * wide, y: _tag.y - TAG_LIFT * TAG_H * camera.projectionMatrix.elements[5], dist } : null;
  }
  private tagAt: { x: number; y: number; dist: number } | null = null;

  /** Nach allen `updateNameTag`: Namen in derselben Richtung übereinander stellen statt aufeinander */
  static placeNames(models: Iterable<CharacterModel>, camera: THREE.Camera) {
    const list = [...models].filter((m) => m.nameTag?.visible && m.tagAt);
    if (!list.length) return;
    const f = camera.projectionMatrix.elements[5]; // Sprites fester Größe: Maß × f = halbe Bildhöhen
    const up = stackTags(list.map((m) => ({ ...m.tagAt!, w: (m.tagW * TAG_W * f) / 2, h: TAG_H * TAG_ROW * f })));
    list.forEach((m, i) => {
      if (up[i] < 0) m.nameTag!.visible = false;
      else m.nameTag!.center.y = TAG_LIFT - up[i] / (TAG_H * f);
    });
  }

  /** Treffer-Reaktion; dir = Flugrichtung des Geschosses (Weltkoordinaten) */
  flinch(dir: THREE.Vector3, head: boolean, damage: number) {
    if (!this.rig || !this.lastState?.alive) return;
    const yaw = this.lastState.yaw;
    // Blickrichtung (-sin, -cos); ein Schuss von vorn fliegt entgegen der Blickrichtung
    const fromFront = -(dir.x * -Math.sin(yaw) + dir.z * -Math.cos(yaw));
    const fromRight = -(dir.x * Math.cos(yaw) - dir.z * Math.sin(yaw));
    this.rig.flinch(fromFront, fromRight, head, 0.35 + damage / 60);
  }

  wound(point: THREE.Vector3, dir: THREE.Vector3, kind: WoundKind, strength: number, count = 1) {
    return this.rig?.wound(point, dir, kind, strength, count) ?? null;
  }
  takeRest() {
    return this.rig?.takeRest() ?? null;
  }

  dispose() {
    this.disposed = true;
    this.rig?.dispose();
    this.setNameTag(null);
    this.root.removeFromParent();
  }
}
