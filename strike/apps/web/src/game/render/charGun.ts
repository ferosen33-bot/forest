import * as THREE from 'three';
import type { ReloadInfo, WeaponDef } from '@strike/shared';
import { MAGS, MagRig, reloadPose } from './magazine';
import { REVOLVER_RELOAD, RevolverRig, revolverPose } from './revolver';
import { buildWeaponModel } from './weaponModels';
import { ARM } from './grips';
import { GRIPS } from './grips.gen';
import type { Grip } from './fparms';

/**
 * Bewegliche Waffenteile der Figuren (Mitspieler, Gegner, Bots): derselbe Ablauf wie in der Ego-Ansicht.
 * Im Normalfall zeigt die Figur das zusammengefasste Modell (wenige Draw Calls); die Fassung mit einzelnen Teilen
 * entsteht erst beim ersten Nachladen und ist nur währenddessen (bzw. beim Repetieren von Hand) sichtbar.
 */

/** Vorgaben für Waffenhaltung und Hände (im Raum des Waffenhalters) */
export interface GunHands {
  /** Waffe zum Nachladen gedreht 0..1 (beim Durchladen wieder gerade) */
  tilt: number;
  /** zusätzliche Verschiebung der gekippten Waffe (Körperraum) */
  shift: THREE.Vector3;
  right: Grasp;
  left: Grasp | null;
}
/** Handgelenk und Ausrichtung der Hand (Hand-Knochen: Finger +Y, Zeigefingerseite +Z) */
export interface Grasp {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  /** Fingerbeugung in Grad, Reihenfolge wie Grip.c */
  c: number[];
}
/** Griffhaltung aus grips.gen.ts, wahlweise mit einem Waffenteil mitbewegt */
function graspOf(g: Grip, move?: THREE.Matrix4): Grasp {
  const y = new THREE.Vector3(...g.f).normalize();
  const x = y.clone().cross(new THREE.Vector3(...g.t)).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(...g.p);
  if (move) m.premultiply(move);
  const out: Grasp = { p: new THREE.Vector3(), q: new THREE.Quaternion(), c: g.c };
  m.decompose(out.p, out.q, new THREE.Vector3());
  return out;
}
/**
 * Handgelenk → mittlerer Knöchel: Die Mittelhand der Figuren ist länger als die der Ego-Arme, für die die Griffe
 * gelöst sind. Deshalb Knöchel statt Handgelenk zur Deckung bringen, sonst stehen die Finger über.
 */
const PALM = { fp: 0.0806 * (ARM.scale / ARM.holder), figure: 0.1165 };
function toFigure(h: Grasp, scale: number) {
  h.p.multiplyScalar(scale).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(h.q), PALM.fp * scale - PALM.figure);
}
const shift = (v: THREE.Vector3) => new THREE.Matrix4().makeTranslation(v.x, v.y, v.z);
const mix = (a: Grasp, b: Grasp, k: number): Grasp => ({ p: a.p.clone().lerp(b.p, k), q: a.q.clone().slerp(b.q, k), c: k <= 0 ? a.c : a.c.map((v, i) => v + ((b.c[i] ?? 0) - v) * k) });
/** Loses Teil (leeres Magazin, Hülse): Lage bereits in der Welt gesetzt */
export type DropPart = (part: THREE.Object3D, vel: THREE.Vector3, life: number, thick?: number) => void;

const ss = THREE.MathUtils.smoothstep;
/** Magazintasche an der Weste, vom Magazinschacht aus gesehen */
const POUCH: Record<string, THREE.Vector3> = { falcon: new THREE.Vector3(-0.16, -0.2, -0.02), any: new THREE.Vector3(-0.1, -0.24, 0.16) };
/** Bullpup: das Magazin sitzt hinter dem Griff und braucht Abstand zur Brust */
const SHIFT: Record<string, THREE.Vector3> = { falcon: new THREE.Vector3(0, 0, -0.17), none: new THREE.Vector3() };

export class CharGun {
  private parts: THREE.Group | null = null;
  private mag: MagRig | null = null;
  private rev: RevolverRig | null = null;
  private shotAge = 9;
  private lastR = -1;
  drop: DropPart = () => undefined;

  constructor(
    private readonly def: WeaponDef,
    private readonly skin: string | undefined,
    /** zusammengefasstes Modell am Waffenhalter */
    private readonly whole: THREE.Group,
  ) {}

  /** gibt es schon die Fassung mit einzelnen Teilen? */
  get split(): boolean {
    return !!this.parts;
  }

  private build() {
    const g = buildWeaponModel(this.def, false, this.skin, true);
    if (!g.userData.glb) return; // Modell noch nicht geladen
    g.scale.copy(this.whole.scale);
    g.visible = false;
    this.whole.parent!.add(g);
    this.parts = g;
    this.rev = RevolverRig.of(g);
    this.mag = MagRig.of(g, this.def);
    this.mag?.away.copy(POUCH[this.def.id] ?? POUCH.any);
  }

  /** `shot`: in diesem Schritt beginnt ein Schuss; `seen`: Figur ist im Bild */
  update(dt: number, reload: ReloadInfo | null, shot: boolean, seen: boolean): GunHands {
    this.shotAge = shot ? 0 : this.shotAge + dt;
    const G = GRIPS[this.def.id] ?? GRIPS.p9;
    const hands: GunHands = { tilt: 0, shift: SHIFT[this.def.id] ?? SHIFT.none, right: graspOf(G.r), left: G.l ? graspOf(G.l) : null };
    const cycling = !reload && !!MAGS[this.def.id]?.manual && this.shotAge < this.def.fireInterval;
    const active = !!reload || cycling;
    if (active && seen && !this.parts) this.build();
    const on = active && !!(this.mag ?? this.rev);
    this.whole.visible = !on;
    if (this.parts) this.parts.visible = on;
    const r = reload ? reload.r : -1;
    if (on) {
      const loaded = reload?.n ?? 0;
      const inGun = reload?.empty ? 0 : Math.max(1, this.def.magSize - loaded);
      if (this.mag) this.updateMag(hands, this.mag, dt, r, inGun, loaded, shot);
      else this.updateRevolver(hands, this.rev!, dt, r, inGun, loaded);
    } else if (reload) hands.tilt = ss(r, 0, 0.15) * (1 - ss(r, 0.85, 1));
    // Kleine Rücksprünge (ungleichmäßige Snapshots) gehören zum selben Nachladen, sonst fiele das Magazin zweimal
    if (!on || r < 0) this.lastR = -1;
    else if (r > this.lastR || r < this.lastR - 0.3) this.lastR = r;
    // Granate tiefer fassen, damit sie für andere sichtbar aus der Faust schaut
    if (this.def.category === 'grenade') hands.right.p.addScaledVector(new THREE.Vector3(0, 0, 1).applyQuaternion(hands.right.q), -0.028);
    for (const h of [hands.right, hands.left]) if (h) toFigure(h, this.whole.scale.x);
    return hands;
  }

  private updateMag(h: GunHands, rig: MagRig, dt: number, r: number, inGun: number, loaded: number, shot: boolean) {
    const id = this.def.id;
    // Das alte Magazin löst sich dort, wo es im letzten Bild war
    if (this.lastR >= 0 && r > this.lastR && reloadPose(id, this.lastR, inGun === 0).mag === 'old' && reloadPose(id, r, inGun === 0).mag !== 'old') {
      const world = this.world();
      const part = world && rig.loose(inGun === 0, world);
      if (part) this.drop(part, rig.outward().multiplyScalar(rig.spec.kind === 'pistol' ? 1 : 0.4), 9);
    }
    if (shot) rig.onShot();
    rig.update(dt, inGun, loaded, this.def.magSize, r);
    const p = rig.pose, G = GRIPS[id], manual = rig.spec.manual;
    h.tilt = p.tilt * (1 - p.toBolt);
    if (!h.left) return;
    if (manual === 'pump') h.left = graspOf(G.l!, rig.boltDelta);
    if (G.m) h.left = mix(h.left, graspOf(G.m, rig.magDelta), p.toMag);
    if (G.b && manual === 'bolt') h.right = mix(h.right, graspOf(G.b, rig.boltDelta), Math.max(p.toBolt, rig.cycle?.hand ?? 0));
    else if (G.b) h.left = mix(h.left, graspOf(G.b, rig.boltDelta), p.toBolt);
  }

  private updateRevolver(h: GunHands, rig: RevolverRig, dt: number, r: number, inGun: number, loaded: number) {
    const E = REVOLVER_RELOAD;
    const passed = (x: number) => this.lastR >= 0 && this.lastR < x && r >= x;
    if (passed(E.eject)) for (const m of rig.spentRounds()) this.dropMesh(m, RevolverRig.spare.spent(), RevolverRig.spare.cartridgeMat);
    if (passed(0.66)) this.dropMesh(rig.loaderMesh, RevolverRig.spare.loader(), RevolverRig.spare.loaderMat);
    rig.update(dt, inGun, loaded, r);
    // Trommel öffnen → ausstoßen → Schnelllader holen und einsetzen → schließen (wie in der Ego-Ansicht)
    const p = revolverPose(r), G = GRIPS.magnum, rest = h.left!;
    const cyl = graspOf(G.m!, shift(rig.shift(p.swing)));
    const rod = graspOf(G.e!, shift(new THREE.Vector3(0, 0, (p.push - 1) * rig.R)));
    const load = graspOf(G.s!, shift(p.loader ?? (r < 0.5 ? new THREE.Vector3(-0.08, -0.2, 0.1) : new THREE.Vector3())));
    h.tilt = p.roll;
    h.left = mix(rest, cyl, ss(r, 0.01, 0.09));
    h.left = mix(h.left, rod, ss(r, 0.18, 0.265));
    h.left = mix(h.left, load, ss(r, 0.34, 0.44));
    h.left = mix(h.left, cyl, ss(r, 0.67, 0.76));
    h.left = mix(h.left, rest, ss(r, 0.85, 0.97));
  }

  private world(): THREE.Object3D | null {
    let o: THREE.Object3D | null = this.whole;
    while (o?.parent) o = o.parent;
    return o === this.whole ? null : o;
  }

  private dropMesh(from: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material) {
    const world = this.world();
    if (!world) return;
    const m = new THREE.Mesh(geo, mat);
    from.updateWorldMatrix(true, false);
    from.matrixWorld.decompose(m.position, m.quaternion, m.scale);
    world.add(m);
    this.drop(m, new THREE.Vector3((Math.random() - 0.5) * 0.5, -0.2, (Math.random() - 0.5) * 0.5), 5);
  }
}
