// Fassaden-Details als echte Geometrie: Fensterbänke, Balkone mit Geländer, Klimageräte,
// Glasfassaden-Lisenen und Dachaufbauten (Wassertanks, Lüftungsanlagen, Antennen).
// Alles instanziert und in Stadtteile aufgeteilt, damit nicht sichtbare Teile weggeschnitten werden.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type DetailKind = 'sill' | 'slab' | 'rail' | 'ac' | 'fin' | 'tank' | 'hvac' | 'vent' | 'antenna' | 'awning';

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

/** Geometrien in Einheitsmaßen; lokale +z-Achse = Fassadennormale (nach außen) */
function geometries(): Record<DetailKind, THREE.BufferGeometry> {
  const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => strip(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const cyl = (rt: number, rb: number, h: number, seg: number, x = 0, y = 0, z = 0) => strip(new THREE.CylinderGeometry(rt, rb, h, seg).translate(x, y, z));
  // Geländer: Handlauf, Fußleiste, senkrechte Stäbe (Breite 1 → wird skaliert)
  // Geländer: Handlauf, Fußleiste, Pfosten an den Enden, dazwischen Lochblech-Füllung (wenige Dreiecke)
  const rail: THREE.BufferGeometry[] = [box(1, 0.05, 0.05, 0, 1.0, 0), box(1, 0.06, 0.04, 0, 0.12, 0),
    box(0.04, 0.9, 0.04, -0.48, 0.56, 0), box(0.04, 0.9, 0.04, 0.48, 0.56, 0), box(0.94, 0.78, 0.012, 0, 0.56, 0)];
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
  return {
    sill: box(1, 1, 1),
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

export class FacadeDetails {
  private lists = new Map<DetailKind, { m: THREE.Matrix4; c?: THREE.Color }[][]>();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);

  /** lite = schwache Geräte: keine Fensterbänke und Klimageräte */
  constructor(private half: number, private lite = false) {}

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
    style: 'brick' | 'concrete' | 'glass' | 'stucco' | 'deco', onStreet: boolean, rng: () => number): void {
    const len = Math.hypot(bx - ax, bz - az);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const yaw = Math.atan2(nx, nz);
    const bays = Math.floor(len / BAY_W);
    const floors = Math.floor((h - y0) / FLOOR_H + 0.01);
    if (style === 'glass') {
      // senkrechte Lisenen an jeder Achse – über die ganze Höhe
      for (let k = 1; k < bays; k++) {
        const s = k * BAY_W;
        this.add('fin', ax + dx * s + nx * 0.14, y0 + (h - y0) / 2, az + dz * s + nz * 0.14, yaw, 0.12, h - y0, 0.28);
      }
      return;
    }
    if (!onStreet) return;
    const maxF = Math.min(floors, 9);
    const winW = style === 'deco' ? BAY_W * 0.72 : BAY_W * 0.56;
    const balcony = style !== 'brick' && rng() < 0.5;
    const balEvery = rng() < 0.5 ? 1 : 2;
    const balOff = Math.floor(rng() * 2);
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
        // gelegentlich ein Klimagerät unter dem Fenster
        if (style !== 'deco' && rng() < 0.07) {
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
    const mat: Record<DetailKind, THREE.Material> = {
      sill: light, slab: light, rail: metal, ac: unit, fin: glassFin, tank: tankMat, hvac: unit, vent: metal, antenna: metal, awning: cloth,
    };
    const shadow: Partial<Record<DetailKind, boolean>> = { slab: true, tank: true, hvac: true, fin: true, awning: true };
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
