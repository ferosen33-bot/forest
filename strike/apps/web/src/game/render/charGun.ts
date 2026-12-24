import * as THREE from 'three';
import { reloadSeconds, type ReloadInfo, type WeaponDef } from '@strike/shared';
import { FpPlayer, SoftClock, fpData, reloadFrame, reloadPlan, shotFrame, stillFrame, type Frame, type ReloadPlan } from './fpanim';
import { GRIP_FIT } from './gripFit';
import { buildWeaponModel } from './weaponModels';

/**
 * Hände und bewegliche Waffenteile der Figuren (Mitspieler, Gegner, Bots): dieselben Bewegungen wie in der Ego-Ansicht,
 * nur auf die Waffe statt auf die Kamera bezogen. Im Normalfall zeigt die Figur das zusammengefasste Modell (wenige
 * Draw Calls); die Fassung mit einzelnen Teilen entsteht erst beim ersten Nachladen und ist nur währenddessen
 * (bzw. beim Repetieren von Hand) sichtbar.
 */

/** Vorgaben für Waffenhaltung und Hände (im Raum des Waffenhalters) */
export interface GunHands {
  /** Waffe zum Nachladen gedreht 0..1 */
  tilt: number;
  right: Grasp;
  left: Grasp | null;
}
/** Handgelenk und Ausrichtung der Hand (Hand-Knochen: Finger +Y, Zeigefingerseite +Z) */
export interface Grasp {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  /** Fingerbeugung in Grad: je Finger 3 Gelenke (Reihenfolge wie FINGERS), Schwenk des Daumens, Abspreizen des Zeigefingers */
  c: number[];
}
/**
 * Handgelenk → mittlerer Knöchel (m): Die Mittelhand der Figuren ist länger als die der Ego-Arme. Deshalb Knöchel statt
 * Handgelenk zur Deckung bringen, sonst stehen die Finger über.
 */
const PALM = { fp: 0.0945, figure: 0.1165 };
/** Haltung, solange das Modell noch lädt */
const REST: Grasp = { p: new THREE.Vector3(0.03, 0.012, 0.064), q: new THREE.Quaternion(-0.7, 0, 0, 0.71), c: [0, 60, 50, 60, 60, 40, 60, 60, 40, 60, 60, 40, 0, 20, 20, 25, 0] };
/** Loses Teil (leeres Magazin, Hülse): Lage bereits in der Welt gesetzt */
export type DropPart = (part: THREE.Object3D, vel: THREE.Vector3, life: number, thick?: number) => void;

const ss = THREE.MathUtils.smoothstep;

export class CharGun {
  private parts: THREE.Group | null = null;
  private nodes: (THREE.Object3D | null)[] = [];
  private player: FpPlayer | null = null;
  private rest: { right: Grasp; left: Grasp | null } | null = null;
  private shotAge = 9;
  /** Sekunden seit Beginn des Nachladens (im Snapshot steht nur der Anteil, 32-mal je Sekunde) */
  private clock = new SoftClock();
  private lastT = -1;
  /** Ausblenden der letzten Bewegung (s) */
  private settle = 0;
  drop: DropPart = () => undefined;

  constructor(
    private readonly def: WeaponDef,
    private readonly skin: string | undefined,
    /** zusammengefasstes Modell am Waffenhalter */
    private readonly whole: THREE.Group,
    /** Figur (die Handschuhe sind verschieden dick) */
    private readonly figure = 'aegis',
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
    this.nodes = this.player!.d.meta.parts.map((n) => g.getObjectByName(n) ?? null);
  }

  /** `shot`: in diesem Schritt beginnt ein Schuss; `seen`: Figur ist im Bild */
  update(dt: number, reload: ReloadInfo | null, shot: boolean, seen: boolean): GunHands {
    this.shotAge = shot ? 0 : this.shotAge + dt;
    if (!this.player) {
      const d = fpData(this.def.id);
      if (!d) return { tilt: 0, right: { ...REST, p: REST.p.clone() }, left: null };
      this.player = new FpPlayer(d);
      this.raw = this.hands();
      this.rest = this.fitted(this.raw);
    }
    const P = this.player, m = P.d.meta, def = this.def;
    const cycle = !reload && m.clips.cycle ? shotFrame(P.d, this.shotAge, def.fireInterval, false) : null;
    const active = !!reload || !!cycle;
    if (active && seen && !this.parts) this.build();
    const on = active && !!this.parts;
    this.whole.visible = !on;
    if (this.parts) this.parts.visible = on;
    const len = reload ? reloadSeconds(def, reload.empty, reload.n) : 0;
    if (reload) this.clock.follow(dt, reload.r * len);
    else this.clock.stop();
    const t = this.clock.t, r = reload ? Math.min(1, t / len) : -1;
    let hands = this.rest!;
    if (active || this.settle > 0) {
      const f: Frame = (reload && reloadFrame(P.d, def, t, reload.empty, reload.n)) || cycle || stillFrame('idle', m.clips.idle![0], 0.15);
      P.update(dt, f);
      this.settle = active ? 0.2 : this.settle - dt;
      hands = this.fitted(this.hands());
      if (on) this.move();
    }
    if (reload && on) this.fall(reloadPlan(def, reload.empty, reload.n), t);
    // Kleine Rücksprünge (ungleichmäßige Snapshots) gehören zum selben Nachladen, sonst fiele das Magazin zweimal
    if (!on || !reload) this.lastT = -1;
    else if (t > this.lastT || t < this.lastT - 0.6) this.lastT = t;
    const copy = (g: Grasp | null) => g && { p: g.p.clone(), q: g.q.clone(), c: g.c };
    return { tilt: r < 0 ? 0 : ss(r, 0, 0.15) * (1 - ss(r, 0.85, 1)), right: copy(hands.right)!, left: copy(hands.left) };
  }

  /** Haltung aus der Ego-Ansicht, noch nicht an die größeren Hände der Figuren angepasst */
  raw: { right: Grasp; left: Grasp | null } | null = null;

  /** Finger und Handfläche an die Waffe legen, solange die Hand an ihrem Griff ist */
  private fitted(h: { right: Grasp; left: Grasp | null }) {
    const F = GRIP_FIT[this.figure]?.[this.def.id], raw = this.raw!;
    const lay = (g: Grasp, home: Grasp, [d, c]: number[][]): Grasp => {
      const w = 1 - ss(g.p.distanceTo(home.p), 0.012, 0.06);
      if (w <= 0) return g;
      return { p: g.p.clone().add(_d.fromArray(d).multiplyScalar(w)), q: g.q, c: g.c.map((v, i) => v + (c[i] - home.c[i]) * w) };
    };
    return { right: F ? lay(h.right, raw.right, F.r) : h.right, left: h.left && raw.left && F?.l ? lay(h.left, raw.left, F.l) : h.left };
  }

  /** Hände im Raum des Waffenhalters */
  private hands() {
    const P = this.player!, L = (this.whole.userData.length as number | undefined) ?? this.def.visual.length, s = this.whole.scale.x;
    const get = (side: 'r' | 'l'): Grasp => {
      const h = P.hand(side);
      h.p.multiplyScalar(L * s).addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(h.q), PALM.fp * s - PALM.figure);
      return h;
    };
    const one = this.def.category === 'knife' || this.def.category === 'grenade';
    return { right: get('r'), left: one ? null : get('l') };
  }

  /** Teile der Waffe wie in der Ego-Ansicht bewegen */
  private move() {
    this.player!.apply([], HIDDEN, this.nodes);
  }

  /** Altes Magazin bzw. leere Hülsen lösen sich, wenn die Hand unten ist */
  private fall(plan: ReloadPlan, t: number) {
    if (plan.out === undefined) return;
    const names = this.player!.d.meta.parts;
    const revolver = names.includes('cylinder');
    const at = revolver ? plan.out : plan.out + (plan.in[0] - plan.out) * 0.45;
    if (this.lastT < 0 || this.lastT >= at || t < at) return;
    let world: THREE.Object3D | null = this.whole;
    while (world.parent) world = world.parent;
    if (world === this.whole) return;
    for (const n of revolver ? names.filter((n) => n.startsWith('bullet')) : ['mag']) {
      const part = this.nodes[names.indexOf(n)] as THREE.Mesh | null;
      if (part) this.drop(loose(part, world), new THREE.Vector3((Math.random() - 0.5) * 0.4, -0.3, (Math.random() - 0.5) * 0.4), revolver ? 5 : 9);
    }
  }
}

const HIDDEN = new THREE.Object3D();
const _d = new THREE.Vector3();
const middles = new WeakMap<THREE.BufferGeometry, THREE.Vector3>();
/** Kopie eines Waffenteils in der Welt, Ursprung in seiner Mitte (alle Teile teilen sich die Punktliste der Waffe) */
function loose(part: THREE.Mesh, world: THREE.Object3D): THREE.Group {
  let c = middles.get(part.geometry);
  if (!c) {
    const P = part.geometry.getAttribute('position'), I = part.geometry.index!, b = new THREE.Box3(), v = new THREE.Vector3();
    for (let i = 0; i < I.count; i++) b.expandByPoint(v.fromBufferAttribute(P, I.getX(i)));
    middles.set(part.geometry, (c = b.getCenter(new THREE.Vector3())));
  }
  const g = new THREE.Group(), m = new THREE.Mesh(part.geometry, part.material);
  m.position.copy(c).negate();
  m.castShadow = true;
  g.add(m);
  part.updateWorldMatrix(true, false);
  part.matrixWorld.decompose(g.position, g.quaternion, g.scale);
  g.position.copy(c).applyMatrix4(part.matrixWorld);
  world.updateWorldMatrix(true, false);
  g.applyMatrix4(world.matrixWorld.clone().invert());
  world.add(g);
  return g;
}
