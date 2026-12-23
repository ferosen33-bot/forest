import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Bewegliche Teile des Revolvers (Basilisk) in der Ego-Ansicht: ausschwenkende Trommel mit einzelnen Patronen,
 * Ausstoßer, Schnelllader, Hahn und Abzug. Die Teile sind eigene Knoten im Modell (convert_guns_textured.mjs, `parts`).
 * Alles ergibt sich aus Schusszahl und Nachlade-Fortschritt; eigener Zustand ist nur die Zeit seit dem letzten Schuss.
 */

/** Zeitpunkte im Nachladen (Anteil 0..1), gemeinsam für Animation und Ton */
export const REVOLVER_RELOAD = { open: 0.16, eject: 0.3, insert: 0.62, close: 0.83 };

export const CHAMBERS = 6;
const STEP = (Math.PI * 2) / CHAMBERS;
const Z = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Vector3();
const ss = THREE.MathUtils.smoothstep;
/** steigt zwischen a und b von 0 auf 1 und fällt zwischen c und d wieder ab */
const bump = (r: number, a: number, b: number, c: number, d: number) => ss(r, a, b) * (1 - ss(r, c, d));

export interface RevolverPose {
  /** Trommel ausgeschwenkt 0..1 */
  swing: number;
  /** Ausstoßer gedrückt 0..1 */
  push: number;
  /** Versatz des Schnellladers zur Trommel (Waffenraum, Meter); null = nicht zu sehen */
  loader: THREE.Vector3 | null;
  /** Mündung hoch (Hülsen fallen heraus) bzw. nach unten (Patronen einsetzen), Waffe zur Seite gekippt */
  up: number;
  down: number;
  roll: number;
}

/** Bewegungsablauf zum Zeitpunkt r (0..1); r < 0 = kein Nachladen */
export function revolverPose(r: number): RevolverPose {
  if (r < 0) return { swing: 0, push: 0, loader: null, up: 0, down: 0, roll: 0 };
  const E = REVOLVER_RELOAD;
  // Der Lader kommt mit der Hand von links unten, setzt an und wird gerade eingeschoben
  const near = ss(r, 0.46, 0.56);
  const loader = r > 0.44 && r < 0.66 ? new THREE.Vector3(-0.08 * (1 - near), -0.2 * (1 - near), 0.1 - 0.055 * near - 0.045 * ss(r, 0.565, E.insert)) : null;
  return {
    swing: ss(r, 0.1, E.open + 0.02) * (1 - ss(r, 0.77, E.close)),
    push: bump(r, 0.275, E.eject, 0.32, 0.36),
    loader,
    up: bump(r, 0.15, 0.25, 0.35, 0.46),
    down: bump(r, 0.4, 0.52, 0.68, 0.8),
    roll: bump(r, 0.02, 0.14, 0.8, 0.95),
  };
}

/** Zustand der Kammer i: Kammer 0 wurde als erste abgefeuert */
export function chamberState(i: number, mag: number, reserve: number, r: number): 'live' | 'spent' | 'empty' | 'loader' {
  const fired = CHAMBERS - Math.min(CHAMBERS, Math.max(0, mag));
  if (i >= fired) return 'live';
  if (r < REVOLVER_RELOAD.eject) return 'spent';
  if (i >= Math.min(fired, reserve)) return 'empty';
  if (r >= REVOLVER_RELOAD.insert) return 'live';
  return revolverPose(r).loader ? 'loader' : 'empty';
}

const paint = (g: THREE.BufferGeometry, hex: number) => {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
};
/** Drehkörper um die Laufachse; Punkte [Radius, Abstand nach vorn], Geschossspitze nach −Z */
const turned = (pts: [number, number][], hex: number, seg = 20) =>
  paint(new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), seg).rotateX(-Math.PI / 2), hex);

/** Maße in Trommelradien, Ursprung = Boden der Hülse */
function cartridge(spent: boolean) {
  const parts = [
    turned([[0, 0], [0.12, 0], [0.12, 0.012]], spent ? 0x6b665c : 0xcfd0cc),
    turned([[0.12, 0.012], [0.14, 0], [0.32, 0], [0.335, 0.02], [0.335, 0.05], [0.26, 0.08], [0.265, 0.12], [0.262, 1.35]], 0xd0a24c),
  ];
  parts.push(
    spent
      ? turned([[0.262, 1.35], [0.235, 1.35], [0.235, 0.15], [0, 0.15]], 0x4a3a20)
      : turned([[0.262, 1.35], [0.25, 1.36], [0.245, 1.5], [0.19, 1.72], [0.11, 1.8], [0, 1.8]], 0xb06a45),
  );
  return mergeGeometries(parts);
}

export const cartridgeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.95, side: THREE.DoubleSide });
const loaderMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 });
let geos: { live: THREE.BufferGeometry; spent: THREE.BufferGeometry; loader: THREE.BufferGeometry } | null = null;
function geometries() {
  geos ??= {
    live: cartridge(false),
    spent: cartridge(true),
    loader: mergeGeometries([
      turned([[0, 0.02], [0.93, 0.02], [0.97, -0.02], [0.97, -0.42], [0.9, -0.5], [0.45, -0.52]], 0x26282b, 32),
      turned([[0.45, -0.52], [0.3, -0.6], [0.3, -0.72], [0.42, -0.78], [0.44, -1.1], [0.36, -1.18], [0, -1.18]], 0xa8322a, 18),
    ]),
  };
  return geos;
}

export class RevolverRig {
  private crane = new THREE.Group();
  private cyl = new THREE.Group();
  private ejector = new THREE.Group();
  private hammer = new THREE.Group();
  private trigger = new THREE.Group();
  private rounds: THREE.Mesh[] = [];
  private loader: THREE.Mesh;
  /** Trommelradius, zugleich Maßeinheit für alle Teile */
  readonly R: number;
  /** Mitte der Trommel (geschlossen) */
  readonly center: THREE.Vector3;
  private back: number;
  private shotAge = 1;

  /** null, solange das Ersatzmodell angezeigt wird */
  static of(weapon: THREE.Group): RevolverRig | null {
    return weapon.userData.glb && weapon.getObjectByName('cylinder') ? new RevolverRig(weapon) : null;
  }

  private constructor(weapon: THREE.Group) {
    weapon.updateWorldMatrix(true, true);
    const inv = weapon.matrixWorld.clone().invert();
    const box = (n: string) => {
      const o = weapon.getObjectByName(n) as THREE.Mesh;
      o.geometry.computeBoundingBox();
      return o.geometry.boundingBox!.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    };
    const b = box('cylinder');
    this.center = b.getCenter(new THREE.Vector3());
    this.R = (b.max.x - b.min.x) / 2;
    this.back = b.max.z;
    const R = this.R;
    const at = (g: THREE.Group, parent: THREE.Object3D, x: number, y: number, z: number, part?: string) => {
      parent.add(g);
      g.position.set(x, y, z);
      g.updateWorldMatrix(true, false);
      if (part) g.attach(weapon.getObjectByName(part)!);
    };
    // Schwenkachse liegt unter der Trommel, parallel zum Lauf
    at(this.crane, weapon, this.center.x - 0.141 * R, this.center.y - 1.348 * R, 0, 'crane');
    at(this.cyl, this.crane, 0.141 * R, 1.348 * R, 0, 'cylinder');
    at(this.ejector, this.cyl, 0, 0, 0, 'ejector');
    const h = box('hammer'), t = box('trigger');
    at(this.hammer, weapon, 0, h.min.y + (h.max.y - h.min.y) * 0.25, h.min.z + (h.max.z - h.min.z) * 0.53, 'hammer');
    at(this.trigger, weapon, 0, t.max.y - 0.15 * R, t.max.z - 0.15 * R, 'trigger');
    const g = geometries();
    for (let i = 0; i < CHAMBERS; i++) {
      const m = new THREE.Mesh(g.live, cartridgeMat);
      m.scale.setScalar(R);
      this.cyl.add(m);
      this.rounds.push(m);
    }
    this.loader = new THREE.Mesh(g.loader, loaderMat);
    this.loader.scale.setScalar(R);
    this.cyl.add(this.loader);
  }

  onShot() {
    this.shotAge = 0;
  }

  /** Verschiebung der Trommelmitte durch das Ausschwenken (die Hand geht mit) */
  shift(swing: number): THREE.Vector3 {
    const v = new THREE.Vector3(0.141 * this.R, 1.348 * this.R, 0);
    return v.clone().applyAxisAngle(Z, swing * SWING).sub(v);
  }

  /** Hülsen und leerer Schnelllader fallen als freie Teile weiter (Viewmodel) */
  static readonly spare = { spent: () => geometries().spent, loader: () => geometries().loader, cartridgeMat, loaderMat };

  /** Lage der abgefeuerten Hülsen bzw. des Laders in der Welt */
  spentRounds(): THREE.Mesh[] {
    return this.rounds.filter((m) => m.visible && m.geometry === geometries().spent);
  }
  get loaderMesh(): THREE.Mesh {
    return this.loader;
  }

  update(dt: number, mag: number, reserve: number, r: number, pose = revolverPose(r)) {
    this.shotAge += dt;
    const g = geometries();
    const fired = CHAMBERS - Math.min(CHAMBERS, Math.max(0, mag));
    // Abzug dreht die Trommel um eine Kammer weiter und spannt den Hahn; sichtbar ist das Ende der Bewegung
    const turn = r < 0 && fired > 0 ? 1 - ss(this.shotAge, 0, 0.09) : 0;
    const spin = -(fired - turn) * STEP;
    this.crane.rotation.z = pose.swing * SWING;
    this.cyl.rotation.z = spin;
    this.ejector.position.z = pose.push * 0.95 * this.R;
    this.hammer.rotation.x = 0.62 * (1 - ss(this.shotAge, 0, 0.05));
    this.trigger.rotation.x = -0.3 * (1 - ss(this.shotAge, 0.05, 0.16));
    const off = pose.loader?.clone().applyAxisAngle(Z, -(spin + pose.swing * SWING));
    this.rounds.forEach((m, i) => {
      const st = chamberState(i, mag, reserve, r);
      const a = (i + 1) * STEP;
      m.visible = st !== 'empty';
      m.geometry = st === 'spent' ? g.spent : g.live;
      m.position.set(-Math.sin(a) * 0.658 * this.R, Math.cos(a) * 0.658 * this.R, this.back + 0.05 * this.R);
      if (st === 'loader') m.position.add(off ?? ZERO);
      // Der Stern hebt alle Patronen an; volle rutschen danach zurück
      else if (r < 0.4) m.position.z += pose.push * 0.95 * this.R;
    });
    this.loader.visible = !!off;
    if (off) this.loader.position.set(off.x, off.y, this.back + 0.05 * this.R + off.z);
  }
}

/** Schwenkwinkel der Trommel nach links */
const SWING = 1.66;
