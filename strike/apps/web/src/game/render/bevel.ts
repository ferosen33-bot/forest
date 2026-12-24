import * as THREE from 'three';
import type { Brush } from '@strike/shared';

/**
 * Abgefaste Kanten für Kollisionsblöcke (nur Optik).
 * Jede frei liegende Außenkante eines Blocks bekommt eine schmale Fase (wenige Zentimeter), die Licht fängt –
 * Mauerkanten, Gesimse, Bordsteine und Deckungen wirken dadurch nicht mehr wie scharfe Pappkisten.
 * Kanten, an die ein anderer Block grenzt (Wandstücke, Boden unter Häusern), bleiben scharf, damit keine
 * Fugen entstehen. Der Körper wird als Schnitt von Halbräumen gebaut (6 Seiten + je Fase eine 45°-Ebene),
 * jede Fläche ist ein konvexes Vieleck. Die Kollision bleibt der volle Block; die Abweichung an einer Kante
 * ist höchstens die Fasenbreite.
 */

/** Schnelle Punktabfrage „liegt in einem festen, sichtbaren Block?“ über ein Raster in x/z */
export class SolidIndex {
  private cells = new Map<number, Brush[]>();
  private readonly cs = 4;
  constructor(private readonly brushes: readonly Brush[]) {
    for (const b of brushes) {
      if (b.mat === 'clip') continue;
      for (let i = Math.floor(b.min.x / this.cs); i <= Math.floor(b.max.x / this.cs); i++)
        for (let k = Math.floor(b.min.z / this.cs); k <= Math.floor(b.max.z / this.cs); k++) {
          const key = i * 73856093 + k * 19349663;
          let l = this.cells.get(key);
          if (!l) this.cells.set(key, (l = []));
          l.push(b);
        }
    }
  }
  private runs: Map<Brush, number> | null = null;
  /**
   * Dünne Wandstücke in einer Flucht, die aneinanderstoßen (um Fenster und Türen geteilt), gehören zu einer Wand:
   * liefert deren Anfang entlang der Wand-Achse als gemeinsame Kennung.
   */
  runStart(b: Brush): number {
    if (!this.runs) {
      const runs = (this.runs = new Map<Brush, number>());
      const lines = new Map<string, { b: Brush; a0: number; a1: number }[]>();
      for (const q of this.brushes) {
        const w = q.max.x - q.min.x,
          d = q.max.z - q.min.z;
        if (Math.min(w, d) > 0.7 || q.max.y - q.min.y < 0.25 || q.style) continue;
        const x = w >= d;
        const key = `${x ? 'x' : 'z'}${Math.round((x ? q.min.z + q.max.z : q.min.x + q.max.x) * 5)}`;
        let l = lines.get(key);
        if (!l) lines.set(key, (l = []));
        l.push(x ? { b: q, a0: q.min.x, a1: q.max.x } : { b: q, a0: q.min.z, a1: q.max.z });
      }
      const e = 0.13; // Breite der Rahmen zwischen Öffnung und Wandstück
      for (const l of lines.values()) {
        const seen = new Set<number>();
        for (let i = 0; i < l.length; i++) {
          if (seen.has(i)) continue;
          const group = [i];
          seen.add(i);
          for (let k = 0; k < group.length; k++) {
            const p = l[group[k]];
            for (let j = 0; j < l.length; j++) {
              const q = l[j];
              if (seen.has(j) || q.a0 > p.a1 + e || q.a1 < p.a0 - e || q.b.min.y > p.b.max.y + e || q.b.max.y < p.b.min.y - e) continue;
              seen.add(j);
              group.push(j);
            }
          }
          const start = Math.min(...group.map((g) => l[g].a0));
          for (const g of group) runs.set(l[g].b, start);
        }
      }
    }
    const w = b.max.x - b.min.x;
    return this.runs.get(b) ?? (w >= b.max.z - b.min.z ? b.min.x : b.min.z);
  }
  inside(x: number, y: number, z: number, self: Brush): boolean {
    const l = this.cells.get(Math.floor(x / this.cs) * 73856093 + Math.floor(z / this.cs) * 19349663);
    if (!l) return false;
    for (const b of l) {
      if (b === self) continue;
      if (x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z) return true;
    }
    return false;
  }
  private at(x: number, z: number) {
    return this.cells.get(Math.floor(x / this.cs) * 73856093 + Math.floor(z / this.cs) * 19349663) ?? [];
  }
  /** Freie Höhen an dieser Stelle, die unten einen Boden und oben eine Decke haben */
  gaps(x: number, z: number): { y0: number; y1: number; ceiling: Brush }[] {
    const col = this.at(x, z)
      .filter((b) => x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z)
      .sort((p, q) => p.min.y - q.min.y);
    const out: { y0: number; y1: number; ceiling: Brush }[] = [];
    let top: number | null = null;
    for (const b of col) {
      if (top !== null && b.min.y > top + 0.05) out.push({ y0: top, y1: b.min.y, ceiling: b });
      top = top === null ? b.max.y : Math.max(top, b.max.y);
    }
    return out;
  }
  /** Oberkante des höchsten Blocks an dieser Stelle, der nicht über `y` reicht (Boden vor einer Wand) */
  floorBelow(x: number, y: number, z: number): number | null {
    let best: number | null = null;
    for (const b of this.at(x, z)) if (b.max.y <= y && x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && (best === null || b.max.y > best)) best = b.max.y;
    return best;
  }
  /** Liegt höchstens `h` Meter über dem Punkt eine Decke? */
  covered(x: number, y: number, z: number, h: number): boolean {
    return this.at(x, z).some((b) => b.min.y >= y && b.min.y <= y + h && x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z);
  }
}

/** Die 12 Kanten: Achsenpaar (a < b) und Vorzeichen der beiden angrenzenden Seiten */
export const EDGES: { a: number; b: number; sa: number; sb: number }[] = [];
for (const [a, b] of [
  [0, 1],
  [0, 2],
  [1, 2],
])
  for (const sa of [-1, 1]) for (const sb of [-1, 1]) EDGES.push({ a, b, sa, sb });

const AX = (v: THREE.Vector3, i: number) => (i === 0 ? v.x : i === 1 ? v.y : v.z);

/** Welche Kanten liegen frei (rundherum Luft)? Stichproben knapp außerhalb beider Seiten entlang der Kante. */
export function exposedEdges(b: Brush, index: SolidIndex): boolean[] {
  const min = new THREE.Vector3(b.min.x, b.min.y, b.min.z),
    max = new THREE.Vector3(b.max.x, b.max.y, b.max.z);
  const p = [0, 0, 0];
  return EDGES.map(({ a, b: bb, sa, sb }) => {
    const c = 3 - a - bb; // Achse entlang der Kante
    const ea = sa > 0 ? AX(max, a) : AX(min, a),
      eb = sb > 0 ? AX(max, bb) : AX(min, bb);
    const c0 = AX(min, c),
      c1 = AX(max, c);
    for (const t of [0.12, 0.5, 0.88]) {
      p[c] = c0 + (c1 - c0) * t;
      // diagonal außen, außen vor Seite A, außen vor Seite B
      for (const [da, db] of [
        [0.03, 0.03],
        [0.03, -0.08],
        [-0.08, 0.03],
      ]) {
        p[a] = ea + sa * da;
        p[bb] = eb + sb * db;
        if (index.inside(p[0], p[1], p[2], b)) return false;
      }
    }
    return true;
  });
}

export interface Poly {
  pts: THREE.Vector3[];
  n: THREE.Vector3;
  /** Achsen für die Texturkoordinaten (wie GeoBuf.quad) */
  uvAxes: [number, number];
}

const UV_FOR_AXIS: [number, number][] = [
  [2, 1],
  [0, 2],
  [0, 1],
];

/**
 * Abgefaster Quader als konvexe Vielecke. flags[i] = Kante EDGES[i] abfasen; r = Fasenbreite.
 * skipBottom: Unterseite weglassen (steht auf dem Boden).
 */
export function chamferedBox(min: THREE.Vector3, max: THREE.Vector3, flags: boolean[], r: number, skipBottom: boolean): Poly[] {
  const planes: { n: THREE.Vector3; d: number; uv: [number, number]; side: number }[] = [];
  for (let ax = 0; ax < 3; ax++)
    for (const s of [-1, 1]) {
      const n = new THREE.Vector3();
      n.setComponent(ax, s);
      planes.push({ n, d: s > 0 ? AX(max, ax) : -AX(min, ax), uv: UV_FOR_AXIS[ax], side: ax * 2 + (s > 0 ? 1 : 0) });
    }
  EDGES.forEach((e, i) => {
    if (!flags[i]) return;
    const n = new THREE.Vector3();
    n.setComponent(e.a, e.sa);
    n.setComponent(e.b, e.sb);
    const ea = e.sa > 0 ? AX(max, e.a) : AX(min, e.a),
      eb = e.sb > 0 ? AX(max, e.b) : AX(min, e.b);
    const d = (e.sa * ea + e.sb * eb - r) / Math.SQRT2;
    n.multiplyScalar(1 / Math.SQRT2);
    // Textur wie die senkrechte Seite (bei Ober-/Unterkanten), sonst wie Seite A
    const uvAx = e.a === 1 ? e.b : e.b === 1 ? e.a : e.a;
    planes.push({ n, d, uv: UV_FOR_AXIS[uvAx], side: -1 });
  });
  const center = min.clone().add(max).multiplyScalar(0.5);
  const big = min.distanceTo(max) * 2 + 1;
  const out: Poly[] = [];
  const u = new THREE.Vector3(),
    v = new THREE.Vector3();
  for (let i = 0; i < planes.length; i++) {
    const P = planes[i];
    if (skipBottom && P.side === 2) continue; // -y
    // großes Quadrat auf der Ebene, gegen den Uhrzeigersinn um n
    const helper = Math.abs(P.n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    u.crossVectors(helper, P.n).normalize();
    v.crossVectors(P.n, u).normalize();
    const o = center.clone().addScaledVector(P.n, P.d - P.n.dot(center));
    let poly = [
      o.clone().addScaledVector(u, -big).addScaledVector(v, -big),
      o.clone().addScaledVector(u, big).addScaledVector(v, -big),
      o.clone().addScaledVector(u, big).addScaledVector(v, big),
      o.clone().addScaledVector(u, -big).addScaledVector(v, big),
    ];
    for (let j = 0; j < planes.length && poly.length >= 3; j++) {
      if (j === i) continue;
      poly = clip(poly, planes[j].n, planes[j].d);
    }
    if (poly.length < 3 || area(poly, P.n) < 1e-6) continue;
    out.push({ pts: poly, n: P.n.clone(), uvAxes: P.uv });
  }
  return out;
}

function clip(poly: THREE.Vector3[], n: THREE.Vector3, d: number): THREE.Vector3[] {
  const res: THREE.Vector3[] = [];
  const eps = 1e-6;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k],
      b = poly[(k + 1) % poly.length];
    const da = n.dot(a) - d,
      db = n.dot(b) - d;
    if (da <= eps) res.push(a);
    if ((da <= eps && db > eps) || (da > eps && db <= eps)) {
      const t = da / (da - db);
      res.push(a.clone().lerp(b, t));
    }
  }
  // doppelte Punkte entfernen
  return res.filter((p, k) => p.distanceToSquared(res[(k + 1) % res.length]) > 1e-10);
}

function area(poly: THREE.Vector3[], n: THREE.Vector3): number {
  const acc = new THREE.Vector3();
  for (let k = 1; k + 1 < poly.length; k++) acc.add(new THREE.Vector3().subVectors(poly[k], poly[0]).cross(new THREE.Vector3().subVectors(poly[k + 1], poly[0])));
  return Math.abs(acc.dot(n)) / 2;
}

/** Fasenbreite je Blockgröße: große Bauteile 5 cm, schmale weniger; sehr dünne gar nicht */
export function bevelSize(b: Brush): number {
  const m = Math.min(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z);
  if (m < 0.12) return 0;
  return Math.min(0.05, m * 0.12);
}
