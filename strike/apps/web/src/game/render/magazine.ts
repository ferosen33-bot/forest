import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponDef } from '@strike/shared';

/**
 * Bewegliche Teile aller Waffen außer dem Revolver in der Ego-Ansicht: Magazin wechseln, Patronen einzeln laden,
 * Schlitten/Verschluss/Pumpgriff. Die Teile sind eigene Knoten im Modell (tools/assets/split_parts.py).
 * Der Ablauf ist eine reine Funktion des Nachlade-Fortschritts r (0..1); der Ton benutzt dieselben Zeitpunkte.
 */

type V = [number, number, number];
type Kind = 'pistol' | 'mag' | 'shells';

/** Zeitpunkte (Anteil am Nachladen): Magazin gelöst, eingerastet, Verschluss */
export const RELOAD: Record<Kind, { out: number; in: number; bolt: number }> = {
  pistol: { out: 0.22, in: 0.56, bolt: 0.78 },
  mag: { out: 0.25, in: 0.6, bolt: 0.8 },
  shells: { out: 0.1, in: 0.76, bolt: 0.84 },
};

export interface MagSpec {
  kind: Kind;
  /** Richtung, in der das Magazin herauskommt (Waffenraum) */
  axis?: V;
  /** Aushängen: Drehung um die vordere Oberkante (gebogene Magazine) */
  rock?: number;
  /** Verschlussweg nach hinten (Meter) */
  travel?: number;
  /** Verschluss läuft beim Schuss mit; bleibt nach dem letzten Schuss offen */
  cycles?: boolean;
  locks?: boolean;
  /** nach jedem Schuss von Hand repetieren (Hand am Kammerstängel bzw. Pumpgriff) */
  manual?: 'bolt' | 'pump';
  /** Modell ohne sichtbares Magazin: einfacher Kasten [Breite, Höhe, Tiefe], Mitte der Bodenplatte */
  box?: { size: V; at: V };
  /** Ladeöffnung (Meter) */
  port?: V;
}

export const MAGS: Record<string, MagSpec> = {
  p9: { kind: 'pistol', axis: [0, -0.94, 0.3], travel: 0.026, cycles: true, locks: true },
  vector45: { kind: 'pistol', axis: [0, -0.94, 0.34], travel: 0.028, cycles: true, locks: true, box: { size: [0.0145, 0.085, 0.032], at: [0.0008, -0.0585, 0.0125] } },
  wasp: { kind: 'mag', axis: [0, -1, 0], travel: 0.035, cycles: true },
  mako: { kind: 'mag', axis: [0, -0.97, -0.24], rock: 0.3 },
  ak: { kind: 'mag', axis: [0, -0.96, -0.28], rock: 0.45, travel: 0.06, cycles: true },
  m4: { kind: 'mag', axis: [0, -1, 0], travel: 0.045 },
  falcon: { kind: 'mag', axis: [0, -1, 0], travel: 0.05 },
  marksman: { kind: 'mag', axis: [0, -1, 0], travel: 0.045, cycles: true },
  awm: { kind: 'mag', axis: [0, -1, 0], travel: 0.07, manual: 'bolt' },
  scout: { kind: 'mag', axis: [0, -1, 0], travel: 0.065, manual: 'bolt', box: { size: [0.02, 0.06, 0.07], at: [0, 0.004, -0.112] } },
  breacher: { kind: 'shells', port: [-0.004, 0.01, -0.165], travel: 0.06, manual: 'pump' },
  tempest: { kind: 'shells', port: [-0.006, 0.026, -0.14], travel: 0.045, cycles: true, locks: true },
};

const ss = THREE.MathUtils.smoothstep;
const bump = (r: number, a: number, b: number, c: number, d: number) => ss(r, a, b) * (1 - ss(r, c, d));

export interface ReloadPose {
  /** Waffe gekippt 0..1 */
  tilt: number;
  /** linke Hand am Magazin bzw. an der Ladeöffnung / am Durchladehebel, 0..1 */
  toMag: number;
  toBolt: number;
  /** Magazin: 0 = eingerastet, 1 = ganz herausgezogen */
  pull: number;
  /** Hand (mit neuem Magazin) unten aus dem Bild 0..1 */
  away: number;
  /** altes Magazin steckt noch / unterwegs ohne Magazin / neues Magazin */
  mag: 'old' | 'none' | 'new';
  /** Verschluss zurückgezogen 0..1 */
  bolt: number;
  /** Patrone, die gerade geladen wird: 0..1 = Weg in die Röhre, −1 = keine */
  shell: number;
}

const REST: ReloadPose = { tilt: 0, toMag: 0, toBolt: 0, pull: 0, away: 0, mag: 'old', bolt: 0, shell: -1 };

/** Zeitpunkte, zu denen die Patronen in der Röhre verschwinden; die letzte immer bei RELOAD.shells.in */
export function shellTimes(n: number): number[] {
  const E = RELOAD.shells;
  const step = Math.min((E.in - E.out) / Math.max(1, n), 0.3);
  return Array.from({ length: n }, (_, i) => E.in - (n - 1 - i) * step);
}

/** Bewegungsablauf zum Zeitpunkt r; `empty` = Waffe war leergeschossen (dann wird auch durchgeladen), n = Zahl der Patronen */
export function reloadPose(id: string, r: number, empty: boolean, n = 1): ReloadPose {
  const s = MAGS[id];
  if (!s || r < 0) return REST;
  const E = RELOAD[s.kind];
  const tilt = bump(r, 0, 0.16, 0.84, 1);
  if (s.kind === 'shells') {
    const times = shellTimes(n), step = n > 1 ? times[1] - times[0] : 0.3;
    const k = times.findIndex((t) => r < t);
    const p = k < 0 ? 1 : 1 - (times[k] - r) / step; // Fortschritt der aktuellen Patrone
    const first = times[0] - step;
    // Hand holt die Patrone von unten, setzt an und schiebt sie mit dem Daumen hinein
    const away = k < 0 ? 0 : k === 0 ? 1 - ss(p, 0.1, 0.55) : bump(p, 0, 0.28, 0.3, 0.62);
    return {
      ...REST,
      tilt,
      toMag: ss(r, Math.max(0.02, first - 0.08), first + step * 0.3) * (1 - ss(r, E.in + 0.005, E.bolt)),
      away,
      shell: k < 0 || p < 0.28 ? -1 : ss(p, 0.66, 1),
      bolt: empty ? (s.locks ? 1 - ss(r, E.bolt, E.bolt + 0.012) : bump(r, E.bolt, E.bolt + 0.035, E.bolt + 0.045, E.bolt + 0.085)) : 0,
    };
  }
  const free = s.kind === 'pistol'; // Magazin fällt auf Knopfdruck, die Hand holt gleich das neue
  const gone = free ? E.out : E.out + 0.1;
  const fetch = free ? 0.36 : 0.42;
  const seat = E.in - 0.055;
  const useHand = !!s.travel && !s.locks && empty;
  return {
    ...REST,
    tilt,
    toMag: (free ? ss(r, 0.1, 0.27) : ss(r, 0.05, E.out - 0.04)) * (1 - ss(r, E.in + 0.05, E.in + (useHand ? 0.14 : 0.25))),
    toBolt: useHand ? bump(r, E.in + 0.05, E.bolt - 0.045, E.bolt + 0.06, 0.98) : 0,
    pull: r < gone ? (free ? 0 : ss(r, E.out, gone + 0.02)) : r < seat ? 1 : 1 - ss(r, seat, E.in),
    away: free ? 1 - ss(r, fetch, seat) : r < gone ? 0 : r < fetch ? ss(r, gone, fetch) : 1 - ss(r, fetch, seat),
    mag: r < gone ? 'old' : r < fetch ? 'none' : 'new',
    bolt: !empty || !s.travel ? 0 : s.locks ? 1 - ss(r, E.bolt, E.bolt + 0.015) : bump(r, E.bolt - 0.035, E.bolt + 0.005, E.bolt + 0.02, E.bolt + 0.035),
  };
}

/** Repetieren von Hand nach dem Schuss: Hand am Hebel, Verschluss gedreht, Verschluss hinten (t = Sekunden seit dem Schuss) */
export function cyclePose(kind: 'bolt' | 'pump', t: number, interval: number): { hand: number; lift: number; back: number; eject: number } {
  const q = t / interval;
  if (kind === 'pump') return { hand: 0, lift: 0, back: bump(q, 0.33, 0.45, 0.5, 0.64), eject: 0.44 };
  return { hand: bump(q, 0.1, 0.27, 0.7, 0.9), lift: bump(q, 0.29, 0.36, 0.6, 0.67), back: bump(q, 0.36, 0.45, 0.49, 0.6), eject: 0.44 };
}

const paint = (g: THREE.BufferGeometry, hex: number) => {
  const c = new THREE.Color(hex), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
};
const turned = (pts: V[] | [number, number][], hex: number) => paint(new THREE.LatheGeometry(pts.map(([r, z]) => new THREE.Vector2(r, z)), 16).rotateX(-Math.PI / 2), hex);

const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.9 });
const plastic = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 });
const steel = new THREE.MeshStandardMaterial({ color: 0x33363a, roughness: 0.42, metalness: 0.8, side: THREE.DoubleSide });
const shiny = new THREE.MeshStandardMaterial({ color: 0xa9adb0, roughness: 0.28, metalness: 1 });
let geos: { round: THREE.BufferGeometry; pistol: THREE.BufferGeometry; shell: THREE.BufferGeometry } | null = null;
/** Patronen: Spitze nach −Z, Länge 1, Mitte im Ursprung (Radien passend zur Länge) */
function geometries() {
  geos ??= {
    round: mergeGeometries([
      turned([[0, -0.5], [0.1, -0.5], [0.1, -0.47], [0.085, -0.46], [0.1, -0.42], [0.092, 0.05], [0.062, 0.13], [0.06, 0.2]], 0xc99b45),
      turned([[0.06, 0.2], [0.056, 0.28], [0.03, 0.42], [0, 0.5]], 0xb06a45),
    ]),
    pistol: mergeGeometries([turned([[0, -0.5], [0.17, -0.5], [0.17, -0.45], [0.14, -0.43], [0.17, -0.38], [0.165, 0.15]], 0xc99b45), turned([[0.165, 0.15], [0.15, 0.3], [0.09, 0.45], [0, 0.5]], 0xb06a45)]),
    shell: mergeGeometries([turned([[0, -0.5], [0.165, -0.5], [0.165, -0.47], [0.148, -0.46], [0.148, -0.24]], 0xc9a24a), turned([[0.146, -0.24], [0.146, 0.44], [0.11, 0.5], [0.04, 0.46], [0, 0.45]], 0xa8261e)]),
  };
  return geos;
}
/** Schrotpatrone (Meter), auch als ausgeworfene Hülse */
const SHELL_LEN = 0.058;
/** Materialien, die erst beim Nachladen auftauchen (Shader vorab übersetzen) */
export const reloadMaterials: THREE.Material[] = [metal, steel, plastic, shiny];

export const spareShell = { geo: () => geometries().shell, mat: plastic, len: SHELL_LEN };

/** Grenzen der tatsächlich gezeichneten Punkte im Raum `inv` (die Teile teilen sich die Punktliste der ganzen Waffe) */
function drawnPoints(o: THREE.Mesh, inv: THREE.Matrix4): THREE.Vector3[] {
  const P = o.geometry.getAttribute('position'), I = o.geometry.index!;
  const M = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld);
  return [...new Set(Array.from({ length: I.count }, (_, i) => I.getX(i)))].map((i) => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(M));
}

export class MagRig {
  readonly spec: MagSpec;
  private readonly id: string;
  private mag: THREE.Group | null = null;
  private bolt: THREE.Group | null = null;
  private shell: THREE.Mesh | null = null;
  private rounds: THREE.Object3D[] = [];
  private pivot = new THREE.Vector3();
  private boltAt = new THREE.Vector3();
  private readonly axis: THREE.Vector3;
  /** Weg, bis das Magazin frei ist */
  private depth = 0;
  private shotAge = 9;
  private readonly interval: number;
  /** zuletzt berechneter Ablauf (für Hände und Neigung) */
  pose: ReloadPose = REST;
  cycle: ReturnType<typeof cyclePose> | null = null;
  /** Lageänderung gegenüber der Ruhelage im Waffenraum: Hand am Magazin / am Verschluss */
  readonly magDelta = new THREE.Matrix4();
  readonly boltDelta = new THREE.Matrix4();
  /** woher die Hand das neue Magazin holt (Versatz zur Waffe) */
  readonly away = AWAY.clone();

  /** null, solange das Ersatzmodell angezeigt wird, und für Waffen ohne Magazin */
  static of(weapon: THREE.Group, def: WeaponDef): MagRig | null {
    return MAGS[def.id] && weapon.userData.glb ? new MagRig(weapon, def) : null;
  }

  private constructor(weapon: THREE.Group, def: WeaponDef) {
    this.id = def.id;
    this.interval = def.fireInterval;
    const s = (this.spec = MAGS[def.id]);
    this.axis = new THREE.Vector3(...(s.axis ?? [0, -1, 0])).normalize();
    weapon.updateWorldMatrix(true, true);
    const inv = weapon.matrixWorld.clone().invert();
    const group = (at: THREE.Vector3, part?: THREE.Object3D) => {
      const g = new THREE.Group();
      g.position.copy(at);
      weapon.add(g);
      g.updateWorldMatrix(true, false);
      if (part) g.attach(part);
      return g;
    };
    const b = weapon.getObjectByName('bolt') ?? weapon.getObjectByName('slide') ?? weapon.getObjectByName('pump');
    if (b) {
      const box = new THREE.Box3().setFromPoints(drawnPoints(b as THREE.Mesh, inv));
      box.getCenter(this.boltAt);
      if (s.manual === 'bolt') this.boltAt.x = 0; // Drehachse = Verschlussachse
      this.bolt = group(this.boltAt, b);
      if (s.manual === 'bolt') {
        // Verschlusszylinder: steckt geschlossen im Gehäuse, sichtbar erst beim Zurückziehen
        const c = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.1, 16).rotateX(Math.PI / 2), shiny);
        c.position.z = -0.045;
        this.bolt.add(c);
      }
    }
    if (s.kind === 'shells') {
      this.shell = new THREE.Mesh(geometries().shell, plastic);
      this.shell.scale.setScalar(SHELL_LEN);
      this.shell.visible = false;
      weapon.add(this.shell);
      return;
    }
    // Quer zur Auszugsrichtung: x seitlich, u nach vorn
    const u = new THREE.Vector3(1, 0, 0).cross(this.axis).normalize();
    if (u.z > 0) u.negate();
    let top: THREE.Vector3, wide: number, deep: number, part: THREE.Object3D;
    if (s.box) {
      const [w, h, d] = s.box.size;
      wide = w;
      deep = d;
      part = new THREE.Group();
      const body = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, w * 0.22), steel);
      body.position.y = h / 2;
      const foot = new THREE.Mesh(new RoundedBoxGeometry(w * 1.12, 0.005, d * 1.06, 2, 0.0018), steel);
      const rib = new THREE.Mesh(new RoundedBoxGeometry(w * 1.05, h * 0.7, d * 0.12, 2, 0.001), steel);
      rib.position.set(0, h * 0.42, d * 0.12);
      part.add(body, foot, rib);
      part.position.set(...s.box.at);
      part.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), this.axis.clone().negate(), u.clone().negate()));
      weapon.add(part);
      part.updateWorldMatrix(true, true);
      top = new THREE.Vector3(...s.box.at).addScaledVector(this.axis, -h);
      this.depth = h;
    } else {
      part = weapon.getObjectByName('mag')!;
      const pts = drawnPoints(part as THREE.Mesh, inv);
      const along = pts.map((p) => p.dot(this.axis));
      const lo = Math.min(...along), hi = Math.max(...along);
      const box = new THREE.Box3();
      let f0 = 1e9, f1 = -1e9;
      pts.forEach((p, i) => {
        if (along[i] > lo + (hi - lo) * 0.14) return;
        box.expandByPoint(p);
        f0 = Math.min(f0, p.dot(u));
        f1 = Math.max(f1, p.dot(u));
      });
      wide = box.max.x - box.min.x;
      deep = f1 - f0;
      top = new THREE.Vector3((box.min.x + box.max.x) / 2, 0, 0).addScaledVector(this.axis, lo).addScaledVector(u, (f0 + f1) / 2);
      this.depth = Math.min(0.11, hi - lo);
    }
    this.pivot.copy(top).addScaledVector(u, deep / 2);
    this.mag = group(this.pivot, part);
    // oberste Patronen und dunkle Abdeckung der offenen Oberkante
    const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), this.axis.clone().negate(), u.clone().negate()));
    const cap = new THREE.Mesh(new RoundedBoxGeometry(wide * 0.86, 0.004, deep * 0.92, 1, 0.001), steel);
    cap.position.copy(top).sub(this.pivot).addScaledVector(this.axis, 0.0035);
    cap.quaternion.copy(q);
    this.mag.add(cap);
    const pistol = def.category === 'pistol' || def.category === 'smg';
    const len = deep * 0.84, rad = (pistol ? 0.17 : 0.1) * len;
    const side = Math.max(0, wide / 2 - rad * 1.25);
    [[-0.5, 0.35], [0.5, 1.0]].forEach(([x, y]) => {
      const m = new THREE.Mesh(pistol ? geometries().pistol : geometries().round, metal);
      m.scale.setScalar(len);
      m.position.copy(top).sub(this.pivot).addScaledVector(this.axis, -rad * (y - 0.7));
      m.position.x += x * side;
      m.quaternion.copy(q);
      this.mag!.add(m);
      this.rounds.push(m);
    });
  }

  onShot() {
    this.shotAge = 0;
  }

  /** Das leere bzw. angebrochene Magazin als loses Teil: Ursprung in seiner Mitte, Lage wie gerade an der Waffe */
  loose(empty: boolean, space: THREE.Object3D): THREE.Group | null {
    if (!this.mag) return null;
    const g = new THREE.Group();
    this.mag.updateWorldMatrix(true, true);
    const c = this.axis.clone().multiplyScalar(this.depth / 2).applyMatrix4(this.mag.matrixWorld);
    this.mag.getWorldQuaternion(g.quaternion);
    this.mag.getWorldScale(g.scale);
    g.position.copy(c);
    const copy = this.mag.clone(true);
    // Reihenfolge der Kinder bleibt beim Kopieren erhalten
    this.rounds.forEach((r) => (copy.children[this.mag!.children.indexOf(r)].visible = !empty));
    copy.position.copy(this.axis).multiplyScalar(-this.depth / 2);
    copy.quaternion.identity();
    copy.visible = true;
    g.add(copy);
    space.updateWorldMatrix(true, false);
    g.applyMatrix4(space.matrixWorld.clone().invert());
    space.add(g);
    return g;
  }

  /** Bewegungsrichtung des fallenden Magazins in der Welt */
  outward(): THREE.Vector3 {
    return this.axis.clone().transformDirection(this.mag!.parent!.matrixWorld);
  }

  /** Verschluss hat im letzten Schritt die Auswurfstellung erreicht */
  ejected = false;

  update(dt: number, mag: number, reserve: number, magSize: number, r: number) {
    const before = this.shotAge;
    this.shotAge += dt;
    const s = this.spec;
    const p = (this.pose = reloadPose(this.id, r, mag === 0, Math.max(1, Math.min(magSize - mag, reserve))));
    this.cycle = s.manual && r < 0 && mag > 0 && this.shotAge < this.interval ? cyclePose(s.manual, this.shotAge, this.interval) : null;
    this.ejected = !!this.cycle && before < this.cycle.eject * this.interval && this.shotAge >= this.cycle.eject * this.interval;
    if (this.bolt) {
      let back = r >= 0 ? p.bolt : (this.cycle?.back ?? 0);
      let lift = this.cycle?.lift ?? 0;
      if (r >= 0 && s.manual === 'bolt') lift = mag === 0 ? bump(r, 0.72, 0.765, 0.835, 0.86) : 0;
      if (s.cycles) back = Math.max(back, bump(this.shotAge, -0.001, 0.016, 0.03, 0.065));
      if (s.locks && mag === 0 && r < 0) back = Math.max(back, ss(this.shotAge, 0, 0.016));
      this.bolt.position.copy(this.boltAt);
      this.bolt.position.z += back * (s.travel ?? 0);
      this.bolt.rotation.z = lift * 0.95;
      this.delta(this.bolt, this.boltAt, this.boltDelta);
    }
    if (this.mag) {
      this.mag.visible = p.mag !== 'none' || r < 0;
      this.mag.position.copy(this.pivot).addScaledVector(this.axis, p.pull * this.depth * 1.05).add(this.away.clone().multiplyScalar(p.away));
      // erst aushängen, dann ziehen; das neue wird ebenso schräg angesetzt
      this.mag.rotation.set((s.rock ?? 0.08) * Math.min(1, p.pull * 1.6) - p.away * 0.35, 0, p.away * 0.3);
      for (const m of this.rounds) m.visible = p.mag === 'new' || mag > 0;
      this.delta(this.mag, this.pivot, this.magDelta);
    } else if (this.shell) {
      const port = new THREE.Vector3(...s.port!);
      this.shell.visible = r >= 0 && p.shell >= 0 && p.shell < 0.97;
      const k = Math.max(0, p.shell);
      // Hand schiebt am Ende etwas nach
      const hand = new THREE.Vector3(-0.006 * (1 - k), -0.044 + 0.03 * k, 0.03 - 0.04 * k).add(this.away.clone().multiplyScalar(p.away));
      this.magDelta.makeTranslation(hand);
      this.shell.position.copy(port).add(this.away.clone().multiplyScalar(p.away)).add(new THREE.Vector3(-0.004 * (1 - k), -0.018 + 0.022 * k, 0.014 - 0.055 * k));
      this.shell.rotation.x = 0.28 * (1 - k);
    }
  }

  private delta(o: THREE.Object3D, rest: THREE.Vector3, out: THREE.Matrix4) {
    o.updateMatrix();
    out.copy(o.matrix).multiply(new THREE.Matrix4().makeTranslation(-rest.x, -rest.y, -rest.z));
  }
}

/** Hand holt das neue Magazin von links unten, außerhalb des Bildes */
const AWAY = new THREE.Vector3(-0.07, -0.25, 0.09);
