// Straßennetz als Raster: Kreuzungen, Fahrspuren (Rechtsverkehr) und Abbiegewege.
// Reine Logik ohne Grafik → testbar. Wird von Verkehr und Polizei benutzt.
import * as THREE from 'three';

/** 0 = +x (Osten), 1 = +z (Süden), 2 = -x (Westen), 3 = -z (Norden) */
export type Dir = 0 | 1 | 2 | 3;
export const DIRS: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export class RoadGraph {
  readonly n: number;
  constructor(readonly centers: number[], readonly lane = 2.6, readonly inset = 9) {
    this.n = centers.length;
  }

  /** Rechte Seite einer Fahrtrichtung (für Rechtsverkehr) */
  static rightOf(d: Dir): Dir {
    return ((d + 1) % 4) as Dir;
  }

  static heading(d: Dir): number {
    return Math.atan2(DIRS[d][0], DIRS[d][1]);
  }

  center(i: number, k: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.centers[i], 0, this.centers[k]);
  }

  inGrid(i: number, k: number): boolean {
    return i >= 0 && k >= 0 && i < this.n && k < this.n;
  }

  validDirs(i: number, k: number): Dir[] {
    return ([0, 1, 2, 3] as Dir[]).filter((d) => this.inGrid(i + DIRS[d][0], k + DIRS[d][1]));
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
    return new THREE.Vector3(this.centers[i] - DIRS[d][0] * this.inset + ox, 0, this.centers[k] - DIRS[d][1] * this.inset + oz);
  }

  /** Punkt kurz nach der Kreuzung auf der Spur in Richtung d */
  exit(i: number, k: number, d: Dir): THREE.Vector3 {
    const [ox, oz] = this.laneOffset(d);
    return new THREE.Vector3(this.centers[i] + DIRS[d][0] * this.inset + ox, 0, this.centers[k] + DIRS[d][1] * this.inset + oz);
  }

  /** Weg durch die Kreuzung: (Bezier-)Punkte von der Einfahrt bis zur Ausfahrt. */
  turnPath(i: number, k: number, dIn: Dir, dOut: Dir): THREE.Vector3[] {
    const a = this.approach(i, k, dIn);
    const b = this.exit(i, k, dOut);
    if (dIn === dOut) return [b];
    // Kontrollpunkt = Schnittpunkt der beiden Spurlinien
    const [ox1, oz1] = this.laneOffset(dIn);
    const [ox2, oz2] = this.laneOffset(dOut);
    const c = new THREE.Vector3(this.centers[i] + ox1 + ox2, 0, this.centers[k] + oz1 + oz2);
    if ((dIn + 2) % 4 === dOut) c.set(this.centers[i], 0, this.centers[k]); // Wenden
    const pts: THREE.Vector3[] = [];
    for (const t of [0.3, 0.55, 0.8]) {
      const u = 1 - t;
      pts.push(new THREE.Vector3(u * u * a.x + 2 * u * t * c.x + t * t * b.x, 0, u * u * a.z + 2 * u * t * c.z + t * t * b.z));
    }
    pts.push(b);
    return pts;
  }

  nearest(x: number, z: number): { i: number; k: number } {
    let i = 0, k = 0, bi = Infinity, bk = Infinity;
    this.centers.forEach((c, idx) => {
      if (Math.abs(c - x) < bi) { bi = Math.abs(c - x); i = idx; }
      if (Math.abs(c - z) < bk) { bk = Math.abs(c - z); k = idx; }
    });
    return { i, k };
  }

  /** Grobe Route über Kreuzungsmitten (erst x, dann z) – für Verfolgungsjagden. */
  route(fromX: number, fromZ: number, toX: number, toZ: number): THREE.Vector3[] {
    const a = this.nearest(fromX, fromZ);
    const b = this.nearest(toX, toZ);
    const pts: THREE.Vector3[] = [this.center(a.i, a.k)];
    let i = a.i;
    while (i !== b.i) { i += Math.sign(b.i - i); pts.push(this.center(i, a.k)); }
    let k = a.k;
    while (k !== b.k) { k += Math.sign(b.k - k); pts.push(this.center(b.i, k)); }
    pts.push(new THREE.Vector3(toX, 0, toZ));
    return pts;
  }
}
