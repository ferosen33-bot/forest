// Was über dem Boden ein Dach hat: Gebäude, Markisen, Vordächer, Bushaltestellen, Tankstellendächer,
// Sonnenschirme. Regen endet auf diesen Dächern (Spritzer dort), darunter bleibt der Boden trocken,
// Leute brauchen keinen Schirm und auf der Linse landen keine Tropfen.
import * as THREE from 'three';
import { ATMOS } from './Atmosphere';

const CELL = 16;
/** Seitenlänge der Trocken-Karte um die Kamera (m) und Auflösung */
export const DRY_SIZE = 96;
const DRY_RES = 128;
/** Höhe, die ein Wert 255 in der Trocken-Karte bedeutet */
const DRY_TOP = 32;

interface Rect { x0: number; z0: number; x1: number; z1: number; bottom: number; top: number; overhang: boolean }

/** Namen der instanzierten Meshes, deren Instanzen ein Dach bilden */
const OVERHANG_MESHES = new Set(['detail-slab', 'detail-eyebrow', 'detail-awning', 'detail-canopy', 'bus-shelters', 'parasol-color', 'tower-roof', 'entry-canopy', 'market-awning']);

export class CoverMap {
  private rects: Rect[] = [];
  private cells = new Map<number, number[]>();
  private tex: THREE.DataTexture;
  private data = new Uint8Array(DRY_RES * DRY_RES);
  private bakedX = Infinity;
  private bakedZ = Infinity;
  /** Vordächer in der Nähe der letzten Trocken-Karte (für Tropfen von den Kanten) */
  private nearDrip: number[] = [];

  constructor() {
    this.tex = new THREE.DataTexture(this.data, DRY_RES, DRY_RES, THREE.RedFormat, THREE.UnsignedByteType);
    this.tex.magFilter = THREE.LinearFilter;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping;
    this.tex.needsUpdate = true;
  }

  get count(): number { return this.rects.length; }

  clear(): void {
    this.rects = [];
    this.cells.clear();
    this.bakedX = Infinity;
  }

  /** Dach als Rechteck (Draufsicht) mit Unter- und Oberkante; `overhang` = man kann darunter stehen */
  add(x0: number, z0: number, x1: number, z1: number, bottom: number, top: number, overhang: boolean): void {
    const i = this.rects.length;
    this.rects.push({ x0, z0, x1, z1, bottom, top, overhang });
    this.bakedX = Infinity;
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = cx * 73856093 ^ cz * 19349663;
        let l = this.cells.get(k);
        if (!l) { l = []; this.cells.set(k, l); }
        l.push(i);
      }
    }
  }

  addBox(b: THREE.Box3, overhang: boolean): void {
    // Unterkante: bei Haltestellen und Pfosten reicht das Modell bis zum Boden – das Dach ist oben
    this.add(b.min.x, b.min.z, b.max.x, b.max.z, overhang ? Math.max(b.min.y, b.max.y - 0.8) : 0, b.max.y, overhang);
  }

  private near(x: number, z: number): number[] | undefined {
    return this.cells.get(Math.floor(x / CELL) * 73856093 ^ Math.floor(z / CELL) * 19349663);
  }

  /** Höhe, auf der ein Regentropfen bei (x, z) landet (das höchste Dach darüber), sonst `ground` */
  landing(x: number, z: number, ground: number): number {
    const l = this.near(x, z);
    let y = ground;
    if (!l) return y;
    for (const i of l) {
      const r = this.rects[i];
      if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 && r.top > y) y = r.top;
    }
    return y;
  }

  /** Steht man bei (x, y, z) im Trockenen (ein Dach mindestens `head` m über den Füßen)? */
  covered(x: number, y: number, z: number, head = 1.2): boolean {
    const l = this.near(x, z);
    if (!l) return false;
    for (const i of l) {
      const r = this.rects[i];
      if (r.overhang && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1 && r.bottom > y + head * 0.5 && r.bottom < y + 12) return true;
    }
    return false;
  }

  /** Dächer aus den fertig gebauten Meshes der Stadt einsammeln (Instanzen einzeln) */
  collect(root: THREE.Object3D): void {
    const box = new THREE.Box3(), m = new THREE.Matrix4(), w = new THREE.Matrix4();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!OVERHANG_MESHES.has(o.name)) return;
      const mesh = o as THREE.Mesh;
      const g = mesh.geometry;
      if (!g) return;
      if (!g.boundingBox) g.computeBoundingBox();
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) {
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, m);
          w.multiplyMatrices(im.matrixWorld, m);
          box.copy(g.boundingBox!).applyMatrix4(w);
          this.addBox(box, true);
        }
      } else {
        box.copy(g.boundingBox!).applyMatrix4(mesh.matrixWorld);
        this.addBox(box, true);
      }
    });
  }

  /** Trocken-Karte um (cx, cz) neu zeichnen, wenn man sich weit genug bewegt hat */
  bake(cx: number, cz: number): void {
    if (Math.abs(cx - this.bakedX) < 12 && Math.abs(cz - this.bakedZ) < 12) return;
    cx = Math.round(cx); cz = Math.round(cz);
    this.bakedX = cx; this.bakedZ = cz;
    const d = this.data;
    d.fill(0);
    const half = DRY_SIZE / 2, k = DRY_RES / DRY_SIZE;
    const seen = new Set<number>();
    this.nearDrip = [];
    for (let gx = Math.floor((cx - half) / CELL); gx <= Math.floor((cx + half) / CELL); gx++) {
      for (let gz = Math.floor((cz - half) / CELL); gz <= Math.floor((cz + half) / CELL); gz++) {
        const l = this.cells.get(gx * 73856093 ^ gz * 19349663);
        if (!l) continue;
        for (const i of l) {
          if (seen.has(i)) continue;
          seen.add(i);
          const r = this.rects[i];
          if (!r.overhang) continue;
          if (r.x1 - r.x0 < 30 && r.z1 - r.z0 < 30) this.nearDrip.push(i);
          const v = Math.max(1, Math.min(255, Math.round((r.top / DRY_TOP) * 255)));
          // 1 Pixel Rand frei lassen, damit außerhalb der Karte nichts als trocken gilt
          const px0 = Math.max(1, Math.ceil((r.x0 - cx + half) * k)), px1 = Math.min(DRY_RES - 2, Math.floor((r.x1 - cx + half) * k));
          const pz0 = Math.max(1, Math.ceil((r.z0 - cz + half) * k)), pz1 = Math.min(DRY_RES - 2, Math.floor((r.z1 - cz + half) * k));
          for (let pz = pz0; pz <= pz1; pz++) for (let px = px0; px <= px1; px++) {
            const o = pz * DRY_RES + px;
            if (v > d[o]) d[o] = v;
          }
        }
      }
    }
    this.tex.needsUpdate = true;
    ATMOS.dryMap.value = this.tex;
    ATMOS.dryOrigin.value.set(cx, cz);
    ATMOS.drySize.value = DRY_SIZE;
  }

  /** Zufälliger Punkt auf der Unterkante eines nahen Vordachs (dort tropft bei Regen Wasser herunter) */
  dripPoint(out: THREE.Vector3, cx: number, cz: number, r: number): boolean {
    if (!this.nearDrip.length) return false;
    const rc = this.rects[this.nearDrip[Math.floor(Math.random() * this.nearDrip.length)]];
    const side = Math.floor(Math.random() * 4), t = Math.random();
    const x = side < 2 ? rc.x0 + (rc.x1 - rc.x0) * t : side === 2 ? rc.x0 : rc.x1;
    const z = side >= 2 ? rc.z0 + (rc.z1 - rc.z0) * t : side === 0 ? rc.z0 : rc.z1;
    if (Math.abs(x - cx) > r || Math.abs(z - cz) > r) return false;
    out.set(x, rc.bottom, z);
    return true;
  }
}

export const COVER = new CoverMap();
