// Fassaden-Details als echte Geometrie: Fensterbänke, Fensterrahmen, Stürze, Art-déco-„Augenbrauen“,
// Fensterläden, Balkone mit Geländer, Klimageräte, Feuertreppen an Backsteinhäusern, Ladentüren mit
// Rahmen, Stufe und Wandleuchte, Drehtüren mit Vordach an Glastürmen, Glasfassaden-Lisenen und
// Dachaufbauten (Wassertanks, Lüftungsanlagen, Antennen).
// Alles instanziert und in Stadtteile aufgeteilt, damit nicht sichtbare Teile weggeschnitten werden.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type DetailKind = 'sill' | 'slab' | 'rail' | 'ac' | 'fin' | 'tank' | 'hvac' | 'vent' | 'antenna' | 'awning'
  | 'frame' | 'lintel' | 'eyebrow' | 'shutter' | 'feDeck' | 'feStairR' | 'feStairL' | 'feLadder'
  | 'door' | 'sconce' | 'revolveGlass' | 'revolveFrame' | 'canopy';

/** Fenster der gemalten Fassade: Unterkante 0,91 m, Oberkante 2,6 m über dem Geschossboden */
export const WIN_TOP = 2.6;
const WIN_H = WIN_TOP - 0.91;
/** Ladentüren in der Erdgeschoss-Textur (Kachel 8 m = zwei Läden à 4 m, Tür bei 72–90 %) */
const SHOP_W = 4;
const SHOP_DOOR = 0.81 * SHOP_W;
const SHOP_DOOR_W = 0.18 * SHOP_W;
const SHOP_DOOR_H = 0.82 * 4.4;

/** Fensterraster der gemalten Fassaden (siehe Textures.facade): 3 m breite Achsen, 3,25 m Geschosse */
export const BAY_W = 3;
export const FLOOR_H = 3.25;
/** Fensterbank-Höhe und Fensteroberkante innerhalb eines Geschosses */
export const SILL_Y = 0.91;

const CHUNKS = 3;

function strip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}

/** Dreiecke entfernen, die zur Wand zeigen (lokal −z) – die sieht nie jemand */
function dropBack(g: THREE.BufferGeometry): THREE.BufferGeometry {
  return dropFaces(g, (n) => n.z < -0.9);
}

/** Dreiecke entfernen, deren Normale die Bedingung erfüllt (verdeckte Flächen) */
function dropFaces(g: THREE.BufferGeometry, hidden: (n: THREE.Vector3) => boolean): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const nor = geo.getAttribute('normal');
  const keep: number[] = [];
  const n = new THREE.Vector3();
  for (let t = 0; t < nor.count; t += 3) if (!hidden(n.fromBufferAttribute(nor, t))) keep.push(t);
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geo.attributes)) {
    const a = geo.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(keep.length * 3 * a.itemSize);
    keep.forEach((t, i) => { for (let v = 0; v < 3; v++) for (let c = 0; c < a.itemSize; c++) arr[(i * 3 + v) * a.itemSize + c] = a.array[(t + v) * a.itemSize + c]; });
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  return out;
}

/** Eine Treppe der Feuerleiter: von (−1,3 | 0) nach (+1,3 | 3,25), mittig 0,8 m vor der Wand */
function fireStair(mirror: boolean): THREE.BufferGeometry {
  const run = 2.6, rise = FLOOR_H, z = 0.8, w = 0.58;
  const ang = Math.atan2(rise, run), len = Math.hypot(run, rise);
  const parts: THREE.BufferGeometry[] = [];
  for (const sz of [-w / 2, w / 2]) {
    parts.push(strip(new THREE.BoxGeometry(len, 0.14, 0.03).rotateZ(ang).translate(0, rise / 2, z + sz))); // Wange
    parts.push(strip(new THREE.BoxGeometry(len, 0.03, 0.03).rotateZ(ang).translate(0, rise / 2 + 0.9, z + sz))); // Handlauf
  }
  const steps = 11;
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    parts.push(strip(new THREE.BoxGeometry(0.2, 0.025, w).translate(-run / 2 + run * t, rise * t, z)));
  }
  const g = mergeGeometries(parts)!;
  if (mirror) {
    g.scale(-1, 1, 1);
    // Spiegeln dreht die Dreiecke um → Reihenfolge wieder richten
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const nor = g.getAttribute('normal') as THREE.BufferAttribute;
    for (let t = 0; t < pos.count; t += 3) {
      for (const a of [pos, nor]) {
        const x = a.getX(t + 1), y = a.getY(t + 1), zz = a.getZ(t + 1);
        a.setXYZ(t + 1, a.getX(t + 2), a.getY(t + 2), a.getZ(t + 2));
        a.setXYZ(t + 2, x, y, zz);
      }
    }
  }
  return g;
}

/** Geometrien in Einheitsmaßen; lokale +z-Achse = Fassadennormale (nach außen) */
function geometries(): Record<DetailKind, THREE.BufferGeometry> {
  const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => strip(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const cyl = (rt: number, rb: number, h: number, seg: number, x = 0, y = 0, z = 0) => strip(new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z));
  // Geländer: Handlauf, Fußleiste, senkrechte Stäbe (Breite 1 → wird skaliert)
  // Geländer: Handlauf, Fußleiste, Pfosten an den Enden, dazwischen Lochblech-Füllung (wenige Dreiecke)
  // Pfosten und Füllung stecken oben/unten in Handlauf und Fußleiste → diese Flächen weglassen
  const noCaps = (g: THREE.BufferGeometry, sides = false) => dropFaces(g, (n) => Math.abs(n.y) > 0.9 || (sides && Math.abs(n.x) > 0.9));
  const rail: THREE.BufferGeometry[] = [box(1, 0.05, 0.05, 0, 1.0, 0), box(1, 0.06, 0.04, 0, 0.12, 0),
    noCaps(box(0.04, 0.9, 0.04, -0.48, 0.56, 0)), noCaps(box(0.04, 0.9, 0.04, 0.48, 0.56, 0)), noCaps(box(0.94, 0.78, 0.012, 0, 0.56, 0), true)];
  // Klimagerät mit Lüftergitter
  const ac = [box(0.8, 0.55, 0.36, 0, 0, 0.18), cyl(0.17, 0.17, 0.02, 14, 0.14, 0, 0.37).rotateX(Math.PI / 2), box(0.2, 0.04, 0.3, 0, -0.3, 0.15)];
  // Wassertank auf Stelzen mit Kegeldach
  const tank: THREE.BufferGeometry[] = [cyl(1, 1, 2.2, 16, 0, 2.3, 0), strip(new THREE.ConeGeometry(1.08, 0.7, 16).translate(0, 3.75, 0))];
  for (const [x, z] of [[0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) tank.push(box(0.1, 1.2, 0.1, x, 0.6, z));
  tank.push(box(1.7, 0.08, 1.7, 0, 1.2, 0));
  // Lüftungsanlage: Kasten mit zwei Ventilatoren oben
  const hvac = [box(1, 1, 1, 0, 0.5, 0), cyl(0.32, 0.32, 0.06, 16, 0.24, 1.02, 0), cyl(0.32, 0.32, 0.06, 16, -0.24, 1.02, 0), box(1.04, 0.06, 1.04, 0, 0.75, 0)];
  // Lüftungshaube (Pilz) und Antenne mit Schüssel
  const vent = [cyl(0.12, 0.12, 0.6, 8, 0, 0.3, 0), cyl(0.28, 0.05, 0.2, 10, 0, 0.66, 0)];
  const antenna = [cyl(0.03, 0.04, 3.2, 6, 0, 1.6, 0), box(0.9, 0.03, 0.03, 0, 2.6, 0), box(0.6, 0.03, 0.03, 0, 3.0, 0),
    strip(new THREE.SphereGeometry(0.35, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.4).rotateX(-1.2).translate(0, 1.4, 0.2))];
  // Markise: schräges Tuch mit Volant vorne (Breite 1, Tiefe 1)
  const awn = [strip(new THREE.PlaneGeometry(1, 1.05, 1, 1).rotateX(-Math.PI / 2 + 0.38).translate(0, -0.19, 0.5)), box(1, 0.22, 0.02, 0, -0.48, 0.97)];
  // Fensterrahmen (Laibung + Sturz) für 1,68 m breite Fenster, Unterkante bei y = 0
  const fw = BAY_W * 0.56;
  const frame = dropBack(mergeGeometries([
    box(fw + 0.2, 0.13, 0.1, 0, WIN_H + 0.065, 0.05),
    box(0.09, WIN_H, 0.07, -fw / 2 - 0.045, WIN_H / 2, 0.035),
    box(0.09, WIN_H, 0.07, fw / 2 + 0.045, WIN_H / 2, 0.035),
  ])!);
  // Feuertreppe: Gitterrost-Plattform mit Winkelprofilen und zwei Konsolen
  const deck = [box(5.8, 0.05, 1.15, 0, 0, 0.6), box(5.8, 0.08, 0.04, 0, -0.04, 1.17), box(0.05, 0.08, 1.15, -2.9, -0.04, 0.6), box(0.05, 0.08, 1.15, 2.9, -0.04, 0.6)];
  for (const x of [-2.1, 2.1]) deck.push(strip(new THREE.BoxGeometry(0.05, 1.5, 0.05).rotateX(0.66).translate(x, -0.55, 0.45)));
  // Leiter unter der untersten Plattform
  const ladder = [box(0.04, 2.4, 0.04, -0.22, -1.2, 0), box(0.04, 2.4, 0.04, 0.22, -1.2, 0)];
  for (let i = 0; i < 8; i++) ladder.push(box(0.44, 0.025, 0.025, 0, -0.15 - i * 0.3, 0));
  // Ladentür: Rahmen, Sturz, Stufe, Griffstange, Trittblech (Mitte der Tür bei x = 0, Boden y = 0)
  const dw = SHOP_DOOR_W, dh = SHOP_DOOR_H;
  const door = dropBack(mergeGeometries([
    box(0.1, dh - 0.18, 0.1, -dw / 2 - 0.05, 0.18 + (dh - 0.18) / 2, 0.05),
    box(0.1, dh - 0.18, 0.1, dw / 2 + 0.05, 0.18 + (dh - 0.18) / 2, 0.05),
    box(dw + 0.3, 0.16, 0.13, 0, dh + 0.08, 0.065),
    box(dw + 0.5, 0.12, 0.42, 0, 0.24, 0.21),
    box(0.035, 0.7, 0.05, dw * 0.28, 1.3, 0.035),
    box(dw - 0.06, 0.25, 0.015, 0, 0.32, 0.008),
  ])!);
  // Wandleuchte neben der Tür
  const sconce = dropBack(box(0.13, 0.22, 0.14, 0, -0.04, 0.07));
  // Drehtür: Glaszylinder mit vier Flügeln; Rahmen: Deckel, Bodenring, Achse
  const revolveGlass = mergeGeometries([
    strip(new THREE.CylinderGeometry(1.05, 1.05, 2.5, 20, 1, true, -Math.PI / 2, Math.PI).translate(0, 1.43, 0)),
    strip(new THREE.PlaneGeometry(1.0, 2.4).translate(0.5, 1.4, 0).rotateY(0.6)),
    strip(new THREE.PlaneGeometry(1.0, 2.4).translate(0.5, 1.4, 0).rotateY(0.6 + Math.PI / 2)),
    strip(new THREE.PlaneGeometry(1.0, 2.4).translate(0.5, 1.4, 0).rotateY(0.6 + Math.PI)),
    strip(new THREE.PlaneGeometry(1.0, 2.4).translate(0.5, 1.4, 0).rotateY(0.6 + Math.PI * 1.5)),
  ])!;
  const revolveFrame = mergeGeometries([
    strip(new THREE.CylinderGeometry(1.12, 1.12, 0.32, 20, 1, false, -Math.PI / 2, Math.PI).translate(0, 2.84, 0)),
    strip(new THREE.CylinderGeometry(1.1, 1.1, 0.04, 20, 1, false, -Math.PI / 2, Math.PI).translate(0, 0.2, 0)),
    cyl(0.05, 0.05, 2.5, 8, 0, 1.43, 0),
  ])!;
  // Vordach mit zwei Zugstangen (Breite 1 → wird skaliert)
  const canopy = mergeGeometries([box(1, 0.16, 2.2, 0, 0, 1.1), box(1.02, 0.05, 0.05, 0, -0.08, 2.18),
    strip(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 6).rotateX(-0.85).translate(-0.4, 0.86, 1.0)),
    strip(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 6).rotateX(-0.85).translate(0.4, 0.86, 1.0))])!;
  return {
    frame, lintel: dropBack(box(1, 1, 1, 0, 0, 0.5)), eyebrow: dropBack(box(1, 1, 1, 0, 0, 0.5)),
    shutter: shutterGeometry(),
    feDeck: mergeGeometries(deck)!, feStairR: fireStair(false), feStairL: fireStair(true), feLadder: mergeGeometries(ladder)!,
    door, sconce, revolveGlass, revolveFrame, canopy,
    sill: dropBack(box(1, 1, 1)),
    slab: box(1, 1, 1),
    rail: mergeGeometries(rail)!,
    ac: mergeGeometries(ac)!,
    fin: box(1, 1, 1),
    tank: mergeGeometries(tank)!,
    hvac: mergeGeometries(hvac)!,
    vent: mergeGeometries(vent)!,
    antenna: mergeGeometries(antenna)!,
    awning: mergeGeometries(awn)!,
  };
}

/** Fensterladen mit Lamellen (eigene UVs für die Lamellen-Textur), Unterkante y = 0 */
function shutterGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.46, WIN_H, 0.04).translate(0, WIN_H / 2, 0.02);
  return dropBack(g.index ? g.toNonIndexed() : g);
}

function louverTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 256;
  const x = c.getContext('2d')!;
  x.fillStyle = '#ffffff';
  x.fillRect(0, 0, 64, 256);
  x.fillStyle = '#9a9a9a';
  x.fillRect(0, 0, 64, 8); x.fillRect(0, 248, 64, 8); x.fillRect(0, 0, 6, 256); x.fillRect(58, 0, 6, 256);
  x.fillRect(0, 124, 64, 8);
  for (let y = 12; y < 244; y += 9) {
    if (y > 118 && y < 134) continue;
    x.fillStyle = '#b8b8b8'; x.fillRect(6, y, 52, 3);
    x.fillStyle = '#e8e8e8'; x.fillRect(6, y + 3, 52, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const SHUTTER_COLORS = ['#2f5d50', '#3b5e8c', '#7c4a2a', '#2b2d30', '#4f7f6f', '#8c3b3b'].map((c) => new THREE.Color(c));

export class FacadeDetails {
  private sconceMat: THREE.MeshBasicMaterial | null = null;
  private lists = new Map<DetailKind, { m: THREE.Matrix4; c?: THREE.Color }[][]>();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  /** begehbare Türen: Ladentüren im Erdgeschoss und Drehtüren der Bürotürme (Weltlage, Außen-Normale) */
  readonly doors: { x: number; z: number; nx: number; nz: number; kind: 'shop' | 'lobby' }[] = [];

  /** lite = schwache Geräte: keine Fensterbänke, Rahmen und Klimageräte. `collide` meldet begehbare Hindernisse. */
  constructor(private half: number, private lite = false, private collide: (b: { minX: number; minZ: number; maxX: number; maxZ: number }) => void = () => {}) {}

  /** Wandleuchten nachts heller */
  setNight(n: number): void {
    this.sconceMat?.color.setRGB(5, 3.4, 1.8).multiplyScalar(0.06 + n * 0.94);
  }

  /** Teil an Position (x, y, z) mit Drehung `yaw` und Maßen (sx, sy, sz) hinzufügen */
  add(kind: DetailKind, x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1, color?: THREE.Color): void {
    let l = this.lists.get(kind);
    if (!l) { l = Array.from({ length: CHUNKS * CHUNKS }, () => []); this.lists.set(kind, l); }
    const cx = Math.min(CHUNKS - 1, Math.max(0, Math.floor(((x + this.half) / (2 * this.half)) * CHUNKS)));
    const cz = Math.min(CHUNKS - 1, Math.max(0, Math.floor(((z + this.half) / (2 * this.half)) * CHUNKS)));
    this.q.setFromAxisAngle(this.up, yaw);
    l[cz * CHUNKS + cx].push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(sx, sy, sz)), c: color });
  }

  /**
   * Details für eine Fassadenwand von a nach b (Normale n), Fassade beginnt bei y0 und endet bei h.
   * `rng` liefert 0..1. Gibt die Anzahl der Teile zurück.
   */
  wall(ax: number, az: number, bx: number, bz: number, nx: number, nz: number, y0: number, h: number,
    style: 'brick' | 'concrete' | 'glass' | 'stucco' | 'deco', onStreet: boolean, rng: () => number, storeU = -1): void {
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const yaw = Math.atan2(nx, nz);
    const bays = Math.floor(len / BAY_W);
    const floors = Math.floor((h - y0) / FLOOR_H + 0.01);
    const at = (s: number, out = 0) => [ax + dx * s + nx * out, az + dz * s + nz * out] as const;
    // Ladentüren: 3D-Rahmen, Stufe und Wandleuchte genau über den gemalten Türen der Erdgeschoss-Textur
    if (onStreet && storeU >= 0) {
      for (let m = -1; m * SHOP_W < len + SHOP_W; m++) {
        const s = (m - storeU * 2) * SHOP_W + SHOP_DOOR;
        if (s < 0.7 || s > len - 0.7) continue;
        const [px, pz] = at(s, 0.01);
        if (!this.lite) this.add('door', px, 0, pz, yaw);
        this.doors.push({ x: px, z: pz, nx, nz, kind: 'shop' });
        if (s > 1.2) { const [lx, lz] = at(s - SHOP_DOOR_W / 2 - 0.42, 0.01); this.add('sconce', lx, 2.75, lz, yaw); }
      }
    }
    if (style === 'glass') {
      // senkrechte Lisenen an jeder Achse – über die ganze Höhe
      for (let k = 1; k < bays; k++) {
        const s = k * BAY_W;
        this.add('fin', ax + dx * s + nx * 0.14, y0 + (h - y0) / 2, az + dz * s + nz * 0.14, yaw, 0.12, h - y0, 0.28);
      }
      // Lobby ohne Laden: Drehtür mit Vordach in der Wandmitte
      if (onStreet && storeU < 0 && len > 9) {
        const s = Math.round(len / 2 / BAY_W) * BAY_W;
        const [px, pz] = at(s);
        this.add('revolveGlass', px, 0, pz, yaw);
        this.doors.push({ x: px, z: pz, nx, nz, kind: 'lobby' });
        this.add('revolveFrame', px, 0, pz, yaw);
        this.add('canopy', px, 3.35, pz, yaw, 5.2, 1, 1);
        const ex = Math.abs(dx) * 1.15 + Math.abs(nx) * 1.1, ez = Math.abs(dz) * 1.15 + Math.abs(nz) * 1.1;
        this.collide({ minX: px - ex, minZ: pz - ez, maxX: px + ex, maxZ: pz + ez });
      }
      return;
    }
    if (!onStreet) return;
    const maxF = Math.min(floors, 9);
    const winW = style === 'deco' ? BAY_W * 0.72 : BAY_W * 0.56;
    const balcony = style !== 'brick' && rng() < 0.5;
    const balEvery = rng() < 0.5 ? 1 : 2;
    const balOff = Math.floor(rng() * 2);
    const shutters = style === 'stucco' && rng() < 0.45;
    const shutterColor = SHUTTER_COLORS[Math.floor(rng() * SHUTTER_COLORS.length)];
    // Feuertreppe über zwei Fensterachsen an Backsteinhäusern mit mindestens drei Obergeschossen
    let fe0 = -1;
    if (style === 'brick' && bays >= 4 && maxF >= 3 && rng() < 0.65) {
      fe0 = 1 + Math.floor(rng() * (bays - 3));
      const cs = (fe0 + 1) * BAY_W;
      const first = y0 >= 3 ? 0 : 1;
      for (let f = first; f < maxF; f++) {
        const fy = y0 + f * FLOOR_H;
        const [px, pz] = at(cs);
        this.add('feDeck', px, fy, pz, yaw);
        this.add('rail', px + nx * 1.17, fy + 0.03, pz + nz * 1.17, yaw, 5.8, 1, 1);
        for (const sd of [-1, 1]) {
          const [rx, rz] = at(cs + sd * 2.9, 0.6);
          this.add('rail', rx, fy + 0.03, rz, yaw + Math.PI / 2, 1.15, 1, 1);
        }
        if (f < maxF - 1) this.add(f % 2 ? 'feStairL' : 'feStairR', px, fy, pz, yaw);
        if (f === first && fy > 2.6) { const [lx, lz] = at(cs + 2.2, 1.0); this.add('feLadder', lx, fy, lz, yaw); }
      }
    }
    for (let k = 0; k < bays; k++) {
      const s = k * BAY_W + BAY_W / 2;
      const px = ax + dx * s, pz = az + dz * s;
      const balCol = balcony && (k + balOff) % balEvery === 0 && k > 0 && k < bays - 1;
      for (let f = 0; f < maxF; f++) {
        const fy = y0 + f * FLOOR_H;
        if (balCol && f >= 1 && f < floors - 1) {
          // Balkon: Platte auf Geschosshöhe + Geländer vorne und seitlich
          const dep = 1.1, wid = BAY_W * 0.86;
          this.add('slab', px + nx * dep / 2, fy + 0.06, pz + nz * dep / 2, yaw, wid, 0.16, dep);
          this.add('rail', px + nx * (dep - 0.03), fy + 0.14, pz + nz * (dep - 0.03), yaw, wid, 1, 1);
          for (const sd of [-1, 1]) {
            this.add('rail', px + dx * sd * wid / 2 + nx * dep / 2, fy + 0.14, pz + dz * sd * wid / 2 + nz * dep / 2, yaw + Math.PI / 2, dep, 1, 1);
          }
          continue;
        }
        if (this.lite) continue;
        // Fensterbank
        this.add('sill', px + nx * 0.07, fy + SILL_Y - 0.04, pz + nz * 0.07, yaw, winW + 0.2, 0.07, 0.16);
        // Rahmen je nach Baustil: Laibung, steinerner Sturz, Art-déco-Augenbraue, Fensterläden
        const wy = fy + SILL_Y;
        if (style === 'concrete' || style === 'stucco') this.add('frame', px, wy, pz, yaw);
        else if (style === 'brick') this.add('lintel', px, wy + WIN_H + 0.11, pz, yaw, winW + 0.36, 0.22, 0.08);
        else if (style === 'deco') this.add('eyebrow', px, wy + WIN_H + 0.16, pz, yaw, winW + 0.5, 0.07, 0.42);
        if (shutters) {
          for (const sd of [-1, 1]) {
            const [sx, sz] = at(k * BAY_W + BAY_W / 2 + sd * (winW / 2 + 0.33), 0.01);
            this.add('shutter', sx, wy, sz, yaw, 1, 1, 1, shutterColor);
          }
        }
        const feBay = fe0 >= 0 && (k === fe0 || k === fe0 + 1);
        // gelegentlich ein Klimagerät unter dem Fenster
        if (!feBay && style !== 'deco' && rng() < 0.07) {
          const side = (rng() - 0.5) * winW * 0.5;
          this.add('ac', px + dx * side, fy + SILL_Y - 0.5, pz + dz * side, yaw);
        }
      }
    }
  }

  /** Dachaufbauten auf einem Gebäude */
  roof(x0: number, z0: number, x1: number, z1: number, h: number, style: string, rng: () => number): void {
    const w = x1 - x0, d = z1 - z0;
    const pick = (m: number) => m + rng() * Math.max(0.1, 1 - 2 * m);
    const n = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const x = x0 + w * pick(0.2), z = z0 + d * pick(0.2);
      const r = rng();
      if (r < 0.35 && style !== 'glass' && h < 45) this.add('tank', x, h, z, rng() * Math.PI, 1, 1, 1);
      else if (r < 0.8) this.add('hvac', x, h, z, Math.round(rng() * 2) * Math.PI / 2, 1.4 + rng() * 1.6, 0.9 + rng() * 0.6, 1.2 + rng());
      else this.add('antenna', x, h, z, rng() * Math.PI * 2);
    }
    const vents = Math.floor(rng() * 4);
    for (let i = 0; i < vents; i++) this.add('vent', x0 + w * pick(0.12), h, z0 + d * pick(0.12), 0);
  }

  /** Alle Teile als instanzierte Meshes in die Gruppe hängen */
  build(group: THREE.Group): number {
    const geo = geometries();
    const light = new THREE.MeshStandardMaterial({ color: '#d9d3c8', roughness: 0.8 });
    const metal = new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.45, metalness: 0.7 });
    const unit = new THREE.MeshStandardMaterial({ color: '#c4c5c2', roughness: 0.55, metalness: 0.35 });
    const glassFin = new THREE.MeshStandardMaterial({ color: '#8f99a3', roughness: 0.3, metalness: 0.85 });
    const tankMat = new THREE.MeshStandardMaterial({ color: '#6b5440', roughness: 0.9 });
    const cloth = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    const stone = new THREE.MeshStandardMaterial({ color: '#cfc6b4', roughness: 0.85 });
    const trim = new THREE.MeshStandardMaterial({ color: '#efeae1', roughness: 0.7 });
    const iron = new THREE.MeshStandardMaterial({ color: '#23262a', roughness: 0.6, metalness: 0.6 });
    const doorFrame = new THREE.MeshStandardMaterial({ color: '#3a3936', roughness: 0.5, metalness: 0.55 });
    const shutter = new THREE.MeshStandardMaterial({ map: louverTexture(), roughness: 0.75 });
    this.sconceMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.4, 1.8) });
    const glass = new THREE.MeshStandardMaterial({ color: '#bcd6e0', transparent: true, opacity: 0.3, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const steel = new THREE.MeshStandardMaterial({ color: '#b7bcc2', roughness: 0.3, metalness: 0.9 });
    const mat: Record<DetailKind, THREE.Material> = {
      sill: light, slab: light, rail: metal, ac: unit, fin: glassFin, tank: tankMat, hvac: unit, vent: metal, antenna: metal, awning: cloth,
      frame: trim, lintel: stone, eyebrow: trim, shutter, feDeck: iron, feStairR: iron, feStairL: iron, feLadder: iron,
      door: doorFrame, sconce: this.sconceMat, revolveGlass: glass, revolveFrame: steel, canopy: steel,
    };
    const shadow: Partial<Record<DetailKind, boolean>> = { slab: true, tank: true, hvac: true, fin: true, awning: true, eyebrow: true, feDeck: true, feStairR: true, feStairL: true, canopy: true };
    let total = 0;
    for (const [kind, chunks] of this.lists) {
      for (const list of chunks) {
        if (!list.length) continue;
        const im = new THREE.InstancedMesh(geo[kind], mat[kind], list.length);
        list.forEach((e, i) => { im.setMatrixAt(i, e.m); if (e.c) im.setColorAt(i, e.c); });
        im.castShadow = !!shadow[kind];
        im.receiveShadow = true;
        im.computeBoundingSphere();
        im.name = 'detail-' + kind;
        group.add(im);
        total += list.length;
      }
    }
    return total;
  }
}
