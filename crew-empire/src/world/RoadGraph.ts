// Straßennetz als Raster: Kreuzungen, Fahrspuren (Rechtsverkehr) und Abbiegewege.
// Reine Logik ohne Grafik → testbar. Wird von Verkehr und Polizei benutzt.
import * as THREE from 'three';

/** 0 = +x (Osten), 1 = +z (Süden), 2 = -x (Westen), 3 = -z (Norden) */
export type Dir = 0 | 1 | 2 | 3;
export const DIRS: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Welche Kanten befahrbar sind (für ein Raster, in dem nicht überall Straßen liegen) */
export interface EdgeMask {
  has(i: number, k: number, d: Dir): boolean;
}

export class RoadGraph {
  /** Anzahl Linien (bei quadratischem Raster) – für ältere Aufrufer */
  readonly n: number;
  readonly xs: number[];
  readonly zs: number[];
  readonly nx: number;
  readonly nz: number;
  /** Knoten mit mindestens einer Straße */
  readonly nodes: { i: number; k: number }[] = [];

  /**
   * @param centers Straßenlinien (x; z gleich, wenn `zs` fehlt)
   * @param mask nur diese Kanten sind befahrbar (sonst alle im Raster)
   */
  constructor(centers: number[], readonly lane = 2.6, readonly inset = 9, zs?: number[], readonly mask: EdgeMask | null = null) {
    this.xs = centers;
    this.zs = zs ?? centers;
    this.nx = this.xs.length;
    this.nz = this.zs.length;
    this.n = this.nx;
    for (let i = 0; i < this.nx; i++) for (let k = 0; k < this.nz; k++) {
      if (this.validDirs(i, k).length) this.nodes.push({ i, k });
    }
  }

  /** x-Linien (Kompatibilität) */
  get centers(): number[] {
    return this.xs;
  }

  /** Rechte Seite einer Fahrtrichtung (für Rechtsverkehr) */
  static rightOf(d: Dir): Dir {
    return ((d + 1) % 4) as Dir;
  }

  static heading(d: Dir): number {
    return Math.atan2(DIRS[d][0], DIRS[d][1]);
  }

  center(i: number, k: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.xs[i], 0, this.zs[k]);
  }

  inGrid(i: number, k: number): boolean {
    return i >= 0 && k >= 0 && i < this.nx && k < this.nz;
  }

  /** Gibt es von Knoten (i,k) eine Straße in Richtung d? */
  has(i: number, k: number, d: Dir): boolean {
    if (!this.inGrid(i, k) || !this.inGrid(i + DIRS[d][0], k + DIRS[d][1])) return false;
    return this.mask ? this.mask.has(i, k, d) : true;
  }

  validDirs(i: number, k: number): Dir[] {
    return ([0, 1, 2, 3] as Dir[]).filter((d) => this.has(i, k, d));
  }

  /** Nächste Richtung an einer Kreuzung (kein Wenden, wenn es anders geht). */
  nextDir(i: number, k: number, dIn: Dir, rnd: number): Dir {
    const back = ((dIn + 2) % 4) as Dir;
    const opts = this.validDirs(i, k).filter((d) => d !== back);
    if (!opts.length) return back;
    if (opts.includes(dIn) && rnd < 0.5) return dIn;
    return opts[Math.floor(rnd * 997) % opts.length];
  }

  private laneOffset(d: Dir): [number, number] {
    const r = DIRS[RoadGraph.rightOf(d)];
    return [r[0] * this.lane, r[1] * this.lane];
  }

  /** Punkt kurz vor der Kreuzung auf der Spur in Richtung d */
  approach(i: number, k: number, d: Dir): THREE.Vector3 {
    const [ox, oz] = this.laneOffset(d);
    return new THREE.Vector3(this.xs[i] - DIRS[d][0] * this.inset + ox, 0, this.zs[k] - DIRS[d][1] * this.inset + oz);
  }

  /** Punkt kurz nach der Kreuzung auf der Spur in Richtung d */
  exit(i: number, k: number, d: Dir): THREE.Vector3 {
    const [ox, oz] = this.laneOffset(d);
    return new THREE.Vector3(this.xs[i] + DIRS[d][0] * this.inset + ox, 0, this.zs[k] + DIRS[d][1] * this.inset + oz);
  }

  /** Weg durch die Kreuzung: (Bezier-)Punkte von der Einfahrt bis zur Ausfahrt. */
  turnPath(i: number, k: number, dIn: Dir, dOut: Dir): THREE.Vector3[] {
    const a = this.approach(i, k, dIn);
    const b = this.exit(i, k, dOut);
    if (dIn === dOut) return [b];
    // Kontrollpunkt = Schnittpunkt der beiden Spurlinien
    const [ox1, oz1] = this.laneOffset(dIn);
    const [ox2, oz2] = this.laneOffset(dOut);
    const c = new THREE.Vector3(this.xs[i] + ox1 + ox2, 0, this.zs[k] + oz1 + oz2);
    if ((dIn + 2) % 4 === dOut) c.set(this.xs[i], 0, this.zs[k]); // Wenden
    const pts: THREE.Vector3[] = [];
    for (const t of [0.3, 0.55, 0.8]) {
      const u = 1 - t;
      pts.push(new THREE.Vector3(u * u * a.x + 2 * u * t * c.x + t * t * b.x, 0, u * u * a.z + 2 * u * t * c.z + t * t * b.z));
    }
    pts.push(b);
    return pts;
  }

  /** Nächster Knoten mit Straße */
  nearest(x: number, z: number): { i: number; k: number } {
    let best = this.nodes[0] ?? { i: 0, k: 0 }, bd = Infinity;
    for (const nd of this.nodes) {
      const d = (this.xs[nd.i] - x) ** 2 + (this.zs[nd.k] - z) ** 2;
      if (d < bd) { bd = d; best = nd; }
    }
    return { i: best.i, k: best.k };
  }

  /** Kürzeste Knotenfolge (Breitensuche über befahrbare Kanten), Start und Ziel eingeschlossen */
  path(ai: number, ak: number, bi: number, bk: number): { i: number; k: number }[] {
    const id = (i: number, k: number) => i * this.nz + k;
    const prev = new Map<number, number>([[id(ai, ak), -1]]);
    const q: number[] = [id(ai, ak)];
    const goal = id(bi, bk);
    for (let h = 0; h < q.length && !prev.has(goal); h++) {
      const cur = q[h];
      const i = Math.floor(cur / this.nz), k = cur % this.nz;
      // Richtung zum Ziel zuerst → geradlinigere Wege bei gleicher Länge
      const dirs = this.validDirs(i, k).sort((a, b) => {
        const da = Math.abs(i + DIRS[a][0] - bi) + Math.abs(k + DIRS[a][1] - bk);
        const db = Math.abs(i + DIRS[b][0] - bi) + Math.abs(k + DIRS[b][1] - bk);
        return da - db;
      });
      for (const d of dirs) {
        const nid = id(i + DIRS[d][0], k + DIRS[d][1]);
        if (prev.has(nid)) continue;
        prev.set(nid, cur);
        q.push(nid);
      }
    }
    if (!prev.has(goal)) return [{ i: ai, k: ak }];
    const out: { i: number; k: number }[] = [];
    for (let c = goal; c !== -1; c = prev.get(c)!) out.push({ i: Math.floor(c / this.nz), k: c % this.nz });
    return out.reverse();
  }

  /** Route über Kreuzungsmitten entlang der Straßen – für Verfolgungsjagden und das Navi. */
  route(fromX: number, fromZ: number, toX: number, toZ: number): THREE.Vector3[] {
    const a = this.nearest(fromX, fromZ);
    const b = this.nearest(toX, toZ);
    const pts = this.path(a.i, a.k, b.i, b.k).map((p) => this.center(p.i, p.k));
    pts.push(new THREE.Vector3(toX, 0, toZ));
    return pts;
  }
}
