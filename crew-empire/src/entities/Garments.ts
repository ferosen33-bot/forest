// Echte Kleidung als eigene 3D-Meshes: T-Shirt, Langarm, Hoodie (mit Kapuze, Bauchtasche, Kordeln),
// Lederjacke (offen, mit Kragen und Reißverschluss), Polizeihemd (Kragen, Brusttaschen, Abzeichen),
// Jeans/Stoffhose/Shorts mit Gürtel.
//
// Die Teile werden einmal je Körper aus dem Körper-Mesh abgeleitet: Bereich ausschneiden (saubere
// Säume statt Zacken), nach außen versetzen, glätten (Stoff liegt über den Muskeln statt in jeder Mulde),
// Säume ausstellen und Falten einarbeiten, Saumkanten mit Dicke versehen. Die Kleidung nutzt das Skelett
// des Körpers und bewegt sich mit jeder Animation mit. Stoffstruktur (Strick, Denim, Leder), Nähte,
// Bündchen und Knöpfe zeichnet der Shader.
import * as THREE from 'three';
import type { BodyAsset } from '../world/Models';
import type { Outfit } from './CharacterModel';
import { atmosUniforms } from '../world/Atmosphere';
import { printAtlas, printOf } from './Prints';

export type TopKind = 'tee' | 'longsleeve' | 'hoodie' | 'jacket' | 'uniform';
export type BottomKind = 'jeans' | 'pants' | 'shorts';

export function topKindOf(o: Outfit): TopKind {
  if (o.top) return o.top;
  if (o.headwear === 'police') return 'uniform';
  if (o.jacketLeather) return 'jacket';
  return o.shortSleeves ? 'tee' : 'hoodie';
}

export function bottomKindOf(o: Outfit): BottomKind {
  if (o.shorts) return 'shorts';
  if (o.jeans !== undefined) return o.jeans ? 'jeans' : 'pants';
  const hsl = new THREE.Color(o.pants).getHSL({ h: 0, s: 0, l: 0 });
  return hsl.h > 0.5 && hsl.h < 0.7 && hsl.s > 0.25 ? 'jeans' : 'pants';
}

export function shortSleevesOf(o: Outfit, top: TopKind): boolean {
  return top === 'tee' || (top === 'uniform' && !!o.shortSleeves);
}

/** Teile-Kennungen (Shader wählt danach Farbe und Material) */
const PART = { top: 0, pocket: 1, hood: 2, string: 3, pants: 4, belt: 5, metal: 6, badge: 7, collar: 8, shoe: 9 } as const;

// ---------------------------------------------------------------- Geometrie-Bausteine

/** Dreiecksnetz mit Körperposition (Ruhelage, Meter), Normale und Skin-Gewichten je Vertex */
class Soup {
  P: number[] = [];
  N: number[] = [];
  S: number[] = [];
  W: number[] = [];
  T: number[] = [];
  get n(): number {
    return this.P.length / 3;
  }
  add(px: number, py: number, pz: number, nx: number, ny: number, nz: number, s: ArrayLike<number>, w: ArrayLike<number>): number {
    this.P.push(px, py, pz);
    this.N.push(nx, ny, nz);
    for (let k = 0; k < 4; k++) {
      this.S.push(s[k] ?? 0);
      this.W.push(w[k] ?? 0);
    }
    return this.n - 1;
  }
  copyFrom(src: Soup, i: number): number {
    return this.add(src.P[i * 3], src.P[i * 3 + 1], src.P[i * 3 + 2], src.N[i * 3], src.N[i * 3 + 1], src.N[i * 3 + 2],
      src.S.slice(i * 4, i * 4 + 4), src.W.slice(i * 4, i * 4 + 4));
  }
  lerpFrom(src: Soup, a: number, b: number, t: number): number {
    const P = src.P, N = src.N;
    const l = (arr: number[], k: number) => arr[a * 3 + k] * (1 - t) + arr[b * 3 + k] * t;
    let nx = l(N, 0), ny = l(N, 1), nz = l(N, 2);
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    const [s, w] = mixSkin(src, a, b, t);
    return this.add(l(P, 0), l(P, 1), l(P, 2), nx, ny, nz, s, w);
  }
}

function mixSkin(src: Soup, a: number, b: number, t: number): [number[], number[]] {
  const m = new Map<number, number>();
  for (let k = 0; k < 4; k++) {
    const wa = src.W[a * 4 + k] * (1 - t), wb = src.W[b * 4 + k] * t;
    if (wa > 0) m.set(src.S[a * 4 + k], (m.get(src.S[a * 4 + k]) ?? 0) + wa);
    if (wb > 0) m.set(src.S[b * 4 + k], (m.get(src.S[b * 4 + k]) ?? 0) + wb);
  }
  const e = [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const sum = e.reduce((s, x) => s + x[1], 0) || 1;
  const s = [0, 0, 0, 0], w = [0, 0, 0, 0];
  e.forEach(([i, v], k) => { s[k] = i; w[k] = v / sum; });
  return [s, w];
}

type Field = (x: number, y: number, z: number) => number;

/** Schneidet das Netz entlang f = 0 und behält f ≥ 0 – die Schnittkante wird glatt, nicht gezackt. */
function clip(src: Soup, f: Field): Soup {
  const out = new Soup();
  const n = src.n;
  const fv = new Float64Array(n);
  for (let i = 0; i < n; i++) fv[i] = f(src.P[i * 3], src.P[i * 3 + 1], src.P[i * 3 + 2]);
  const map = new Int32Array(n).fill(-1);
  const keep = (i: number) => (map[i] >= 0 ? map[i] : (map[i] = out.copyFrom(src, i)));
  const edges = new Map<number, number>();
  const cut = (a: number, b: number) => {
    const key = a < b ? a * n + b : b * n + a;
    let v = edges.get(key);
    if (v === undefined) {
      v = out.lerpFrom(src, a, b, fv[a] / (fv[a] - fv[b]));
      edges.set(key, v);
    }
    return v;
  };
  const T = src.T;
  for (let t = 0; t < T.length; t += 3) {
    let v = [T[t], T[t + 1], T[t + 2]];
    const ins = v.map((i) => fv[i] >= 0);
    const cnt = ins.filter(Boolean).length;
    if (cnt === 0) continue;
    if (cnt === 3) { out.T.push(keep(v[0]), keep(v[1]), keep(v[2])); continue; }
    // so drehen, dass der „Einzelne“ vorne steht (Umlaufsinn bleibt)
    const single = cnt === 1 ? ins.indexOf(true) : ins.indexOf(false);
    v = [v[single], v[(single + 1) % 3], v[(single + 2) % 3]];
    if (cnt === 1) out.T.push(keep(v[0]), cut(v[0], v[1]), cut(v[0], v[2]));
    else {
      // v[0] liegt außen, v[1] und v[2] innen
      const a = cut(v[2], v[0]), b = cut(v[0], v[1]);
      out.T.push(keep(v[1]), keep(v[2]), a, keep(v[1]), a, b);
    }
  }
  return out;
}

/** Nachbarn und Randkanten (gerichtet wie im Dreieck) */
function topology(s: Soup): { nb: number[][]; rim: [number, number][]; rimNb: number[][] } {
  const n = s.n;
  const count = new Map<number, number>();
  const dir = new Map<number, [number, number]>();
  const nbs: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  const T = s.T;
  for (let t = 0; t < T.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = T[t + k], b = T[t + ((k + 1) % 3)];
      nbs[a].add(b);
      nbs[b].add(a);
      const key = a < b ? a * n + b : b * n + a;
      count.set(key, (count.get(key) ?? 0) + 1);
      dir.set(key, [a, b]);
    }
  }
  const rim: [number, number][] = [];
  const rimNb: number[][] = Array.from({ length: n }, () => []);
  for (const [key, c] of count) {
    if (c !== 1) continue;
    const [a, b] = dir.get(key)!;
    rim.push([a, b]);
    rimNb[a].push(b);
    rimNb[b].push(a);
  }
  return { nb: nbs.map((x) => [...x]), rim, rimNb };
}

function vertexNormals(pos: ArrayLike<number>, T: number[], n: number): Float32Array {
  const N = new Float32Array(n * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < T.length; t += 3) {
    const i = T[t], j = T[t + 1], k = T[t + 2];
    a.set(pos[j * 3] - pos[i * 3], pos[j * 3 + 1] - pos[i * 3 + 1], pos[j * 3 + 2] - pos[i * 3 + 2]);
    b.set(pos[k * 3] - pos[i * 3], pos[k * 3 + 1] - pos[i * 3 + 1], pos[k * 3 + 2] - pos[i * 3 + 2]);
    c.crossVectors(a, b);
    for (const v of [i, j, k]) { N[v * 3] += c.x; N[v * 3 + 1] += c.y; N[v * 3 + 2] += c.z; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l;
  }
  return N;
}

interface ShellOpts {
  /** Abstand vom Körper je Vertex (Meter) */
  t: (x: number, y: number, z: number) => number;
  /** wie weit der Stoff zusätzlich über Mulden spannen darf */
  slack: number;
  iters: number;
  /** Ausstellen/Falten nach dem Glätten: schreibt einen Versatz in out */
  disp?: (x: number, y: number, z: number, nx: number, ny: number, nz: number, out: THREE.Vector3) => void;
}

/** Versetzt das Netz nach außen und glättet es (Stoff spannt über Muskeln). Gibt Positionen + Abstände zurück. */
function shell(s: Soup, o: ShellOpts): { q: Float32Array; tv: Float32Array; topo: ReturnType<typeof topology> } {
  const n = s.n, P = s.P, N = s.N;
  const topo = topology(s);
  const q = new Float32Array(n * 3);
  const tv = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = o.t(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    tv[i] = t;
    for (let k = 0; k < 3; k++) q[i * 3 + k] = P[i * 3 + k] + N[i * 3 + k] * t;
  }
  const tmp = new Float32Array(n * 3);
  for (let it = 0; it < o.iters; it++) {
    for (let i = 0; i < n; i++) {
      const nb = topo.rimNb[i].length ? topo.rimNb[i] : topo.nb[i];
      let x = 0, y = 0, z = 0;
      for (const j of nb) { x += q[j * 3]; y += q[j * 3 + 1]; z += q[j * 3 + 2]; }
      const c = nb.length || 1;
      tmp[i * 3] = q[i * 3] * 0.45 + (x / c) * 0.55;
      tmp[i * 3 + 1] = q[i * 3 + 1] * 0.45 + (y / c) * 0.55;
      tmp[i * 3 + 2] = q[i * 3 + 2] * 0.45 + (z / c) * 0.55;
    }
    // nie in den Körper und nicht zu weit weg
    for (let i = 0; i < n; i++) {
      const dx = tmp[i * 3] - P[i * 3], dy = tmp[i * 3 + 1] - P[i * 3 + 1], dz = tmp[i * 3 + 2] - P[i * 3 + 2];
      const d = dx * N[i * 3] + dy * N[i * 3 + 1] + dz * N[i * 3 + 2];
      const lo = tv[i] * 0.9, hi = tv[i] + o.slack;
      const fix = d < lo ? lo - d : d > hi ? hi - d : 0;
      for (let k = 0; k < 3; k++) q[i * 3 + k] = tmp[i * 3 + k] + N[i * 3 + k] * fix;
    }
  }
  if (o.disp) {
    const d = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      d.set(0, 0, 0);
      o.disp(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], N[i * 3], N[i * 3 + 1], N[i * 3 + 2], d);
      q[i * 3] += d.x; q[i * 3 + 1] += d.y; q[i * 3 + 2] += d.z;
      tv[i] += d.length();
    }
  }
  return { q, tv, topo };
}

/** Saumkante gerade ziehen: nahe am Saum nur quer versetzen, nicht entlang der Saum-Achse (axis 0 = x, 1 = y) */
function flatHem(s: Soup, sh: ReturnType<typeof shell>, axis: 0 | 1, dist: (x: number, y: number, z: number) => number, width = 0.04): void {
  for (let i = 0; i < s.n; i++) {
    const d = dist(s.P[i * 3], s.P[i * 3 + 1], s.P[i * 3 + 2]);
    if (d > width) continue;
    const w = 1 - ss(d, 0, width);
    sh.q[i * 3 + axis] += (s.P[i * 3 + axis] - sh.q[i * 3 + axis]) * w;
  }
}

/** Gewichte nahe einem Saum auf einen Knochen festlegen (sonst zackt die Kante in Posen) */
function pinSkin(s: Soup, dist: (x: number, y: number, z: number) => number, boneOf: (x: number) => number, width: number): void {
  for (let i = 0; i < s.n; i++) {
    const x = s.P[i * 3];
    const d = dist(x, s.P[i * 3 + 1], s.P[i * 3 + 2]);
    if (d > width) continue;
    const w = 1 - ss(d, width * 0.5, width);
    const b = boneOf(x);
    const [si, sw] = mixSkin({ S: [...s.S.slice(i * 4, i * 4 + 4), b, 0, 0, 0], W: [...s.W.slice(i * 4, i * 4 + 4), 1, 0, 0, 0] } as unknown as Soup, 0, 1, w);
    for (let k = 0; k < 4; k++) { s.S[i * 4 + k] = si[k]; s.W[i * 4 + k] = sw[k]; }
  }
}

/** Ergebnis-Sammler: Position (Ruhelage), Normale, Skin, Saum-Abstände + Teil */
class Out {
  R: number[] = [];
  N: number[] = [];
  S: number[] = [];
  W: number[] = [];
  G: number[] = [];
  T: number[] = [];
  get n(): number {
    return this.R.length / 3;
  }
  add(r: ArrayLike<number>, ro: number, nrm: ArrayLike<number>, no: number, s: ArrayLike<number>, so: number, w: ArrayLike<number>, wo: number, g: number[]): number {
    this.R.push(r[ro], r[ro + 1], r[ro + 2]);
    this.N.push(nrm[no], nrm[no + 1], nrm[no + 2]);
    for (let k = 0; k < 4; k++) { this.S.push(s[so + k]); this.W.push(w[wo + k]); }
    this.G.push(...g);
    return this.n - 1;
  }
}

type Band = (x: number, y: number, z: number) => [number, number, number];

/**
 * Schreibt ein versetztes Teil in den Sammler, mit Saumkanten (Dicke) an allen offenen Rändern.
 * Gibt eine neue Soup zurück, die auf der Stoffoberfläche liegt (für aufgesetzte Teile wie Taschen).
 */
function emitShell(out: Out, s: Soup, sh: ReturnType<typeof shell>, band: Band, part: number): Soup {
  const n = s.n;
  const nrm = vertexNormals(sh.q, s.T, n);
  const base = out.n;
  const surface = new Soup();
  for (let i = 0; i < n; i++) {
    const g = band(s.P[i * 3], s.P[i * 3 + 1], s.P[i * 3 + 2]);
    out.add(sh.q, i * 3, nrm, i * 3, s.S, i * 4, s.W, i * 4, [g[0], g[1], g[2], part]);
    surface.add(sh.q[i * 3], sh.q[i * 3 + 1], sh.q[i * 3 + 2], nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2], s.S.slice(i * 4, i * 4 + 4), s.W.slice(i * 4, i * 4 + 4));
  }
  for (const t of s.T) out.T.push(base + t);
  surface.T = s.T.slice();
  // Saumkanten: Stoff „klappt“ an der Kante nach innen bis kurz vor den Körper
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const q = sh.q;
  for (const [i, j] of sh.topo.rim) {
    // Kante zeigt zurück zum Körperpunkt (gerade nach innen, nicht schräg entlang der Normale)
    const qi = [q[i * 3], q[i * 3 + 1], q[i * 3 + 2]], qj = [q[j * 3], q[j * 3 + 1], q[j * 3 + 2]];
    const P = s.P;
    const ii = [0, 1, 2].map((k) => P[i * 3 + k] + (qi[k] - P[i * 3 + k]) * 0.12);
    const ij = [0, 1, 2].map((k) => P[j * 3 + k] + (qj[k] - P[j * 3 + k]) * 0.12);
    // Umlauf j → i (Gegenrichtung der Randkante) hält die Außenseite außen
    a.fromArray(qi).sub(b.fromArray(qj));
    c.fromArray(ii).sub(b);
    const fn = new THREE.Vector3().crossVectors(a, c).normalize().toArray();
    const gi = band(s.P[i * 3], s.P[i * 3 + 1], s.P[i * 3 + 2]), gj = band(s.P[j * 3], s.P[j * 3 + 1], s.P[j * 3 + 2]);
    const vj = out.add(qj, 0, fn, 0, s.S, j * 4, s.W, j * 4, [gj[0], gj[1], gj[2], part]);
    const vi = out.add(qi, 0, fn, 0, s.S, i * 4, s.W, i * 4, [gi[0], gi[1], gi[2], part]);
    const wi = out.add(ii, 0, fn, 0, s.S, i * 4, s.W, i * 4, [gi[0], gi[1], gi[2], part]);
    const wj = out.add(ij, 0, fn, 0, s.S, j * 4, s.W, j * 4, [gj[0], gj[1], gj[2], part]);
    out.T.push(vj, vi, wi, vj, wi, wj);
  }
  return surface;
}

/** Fester Körper (Schnalle, Abzeichen, Kordeln …) an einem oder zwei Knochen */
function emitGeometry(out: Out, geo: THREE.BufferGeometry, m: THREE.Matrix4, skin: [number, number][], part: number): void {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(m);
  g.computeVertexNormals();
  const p = g.attributes.position, nr = g.attributes.normal;
  const s = [0, 0, 0, 0], w = [0, 0, 0, 0];
  skin.forEach(([i, v], k) => { s[k] = i; w[k] = v; });
  const base = out.n;
  for (let i = 0; i < p.count; i++) {
    out.add([p.getX(i), p.getY(i), p.getZ(i)], 0, [nr.getX(i), nr.getY(i), nr.getZ(i)], 0, s, 0, w, 0, [1, 1, 1, part]);
    out.T.push(base + i);
  }
}

/** Röhre entlang einer Kurve (Kapuze, Kragen, Kordel). section(u, φ) liefert den Punkt. */
function emitTube(out: Out, segs: number, sides: number, point: (u: number, phi: number) => THREE.Vector3, skin: (u: number) => [number, number][], part: number): void {
  const pos: number[] = [];
  const T: number[] = [];
  for (let i = 0; i <= segs; i++) {
    for (let j = 0; j < sides; j++) {
      const v = point(i / segs, (j / sides) * Math.PI * 2);
      pos.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < segs; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * sides + j, b = i * sides + ((j + 1) % sides), c = a + sides, d = b + sides;
      T.push(a, c, b, b, c, d);
    }
  }
  const nrm = vertexNormals(pos, T, pos.length / 3);
  const base = out.n;
  for (let i = 0; i <= segs; i++) {
    const sk = skin(i / segs);
    const s = [0, 0, 0, 0], w = [0, 0, 0, 0];
    sk.forEach(([b, v], k) => { s[k] = b; w[k] = v; });
    for (let j = 0; j < sides; j++) {
      const v = i * sides + j;
      out.add(pos, v * 3, nrm, v * 3, s, 0, w, 0, [1, 1, 1, part]);
    }
  }
  for (const t of T) out.T.push(base + t);
}

// ---------------------------------------------------------------- Körper-Vorbereitung

/** Körperdaten als einfache Arrays – lassen sich an den Worker schicken */
export interface GarmentInput {
  P: Float32Array;
  S: Uint16Array;
  W: Float32Array;
  T: Uint32Array;
  L: BodyAsset['lines'];
  bones: string[];
  /** je Knochen 16 Werte: Ruhelage-Matrix Mesh-Raum → Figurenraum */
  C: Float32Array;
  feet: { bone: string; min: number[]; max: number[] }[];
}

interface Ctx {
  base: Soup;
  L: BodyAsset['lines'];
  /** Rumpfmitte (z) */
  cz: number;
  neck: { cz: number; rx: number; rz: number; y: number };
  bone: (name: string) => number;
  C: THREE.Matrix4[];
  frontZ: (x: number, y: number) => number;
  feet: { bone: string; box: THREE.Box3 }[];
  /** Knochen der Körperseite, auf der x liegt (z. B. side(x, 'calf') → calf_l/calf_r) */
  side: (x: number, prefix: string) => number;
}

const inputCache = new WeakMap<BodyAsset, GarmentInput>();

/** Einmal je Körper (Hauptthread): Vertices an UV-Nähten zusammenführen, Skin + Matrizen einsammeln */
export function garmentInput(asset: BodyAsset): GarmentInput {
  const hit = inputCache.get(asset);
  if (hit) return hit;
  let body: THREE.SkinnedMesh | undefined;
  asset.gltf.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!body && m.isSkinnedMesh && m.geometry.attributes.cloth) body = m;
  });
  const bodyMesh = body!;
  const g = bodyMesh.geometry;
  const rest = g.attributes.rest as THREE.BufferAttribute;
  const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const P: number[] = [], S: number[] = [], W: number[] = [], T: number[] = [];
  const key = new Map<string, number>();
  const remap = new Int32Array(rest.count);
  for (let i = 0; i < rest.count; i++) {
    const x = rest.getX(i), y = rest.getY(i), z = rest.getZ(i);
    const k = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let v = key.get(k);
    if (v === undefined) {
      v = P.length / 3;
      P.push(x, y, z);
      let sum = 0;
      for (let c = 0; c < 4; c++) sum += sw.getComponent(i, c);
      for (let c = 0; c < 4; c++) { S.push(si.getComponent(i, c)); W.push(sw.getComponent(i, c) / (sum || 1)); }
      key.set(k, v);
    }
    remap[i] = v;
  }
  const idx = g.index!;
  for (let t = 0; t < idx.count; t += 3) {
    const a = remap[idx.getX(t)], b = remap[idx.getX(t + 1)], c = remap[idx.getX(t + 2)];
    if (a !== b && b !== c && a !== c) T.push(a, b, c);
  }
  // Mesh-Raum → Figurenraum je Knochen (Ruhelage); Meshopt-Quantisierung steckt in den Bind-Matrizen
  asset.gltf.scene.updateMatrixWorld(true);
  const bones = bodyMesh.skeleton.bones;
  const C = new Float32Array(bones.length * 16);
  bones.forEach((b, i) => {
    new THREE.Matrix4()
      .copy(bodyMesh.matrixWorld)
      .multiply(bodyMesh.bindMatrixInverse)
      .multiply(new THREE.Matrix4().multiplyMatrices(b.matrixWorld, bodyMesh.skeleton.boneInverses[i]))
      .multiply(bodyMesh.bindMatrix)
      .toArray(C, i * 16);
  });
  const inp: GarmentInput = {
    P: new Float32Array(P), S: new Uint16Array(S), W: new Float32Array(W), T: new Uint32Array(T),
    L: { ...asset.lines }, bones: bones.map((b) => b.name), C,
    feet: asset.feet.map((f) => ({ bone: f.bone, min: f.box.min.toArray(), max: f.box.max.toArray() })),
  };
  inputCache.set(asset, inp);
  return inp;
}

const ctxCache = new WeakMap<GarmentInput, Ctx>();

function makeCtx(inp: GarmentInput): Ctx {
  const hit = ctxCache.get(inp);
  if (hit) return hit;
  const base = new Soup();
  base.P = Array.from(inp.P);
  base.S = Array.from(inp.S);
  base.W = Array.from(inp.W);
  base.T = Array.from(inp.T);
  base.N = Array.from(vertexNormals(base.P, base.T, base.n));
  const L = inp.L;
  // Rumpfmitte und Hals vermessen
  let zmin = Infinity, zmax = -Infinity, nzmin = Infinity, nzmax = -Infinity, nrx = 0;
  for (let i = 0; i < base.n; i++) {
    const x = base.P[i * 3], y = base.P[i * 3 + 1], z = base.P[i * 3 + 2];
    if (Math.abs(x) < 0.15 && y > L.waist && y < L.waist + 0.2) { zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
    if (Math.abs(y - L.neck) < 0.012 && Math.abs(x) < 0.1) { nzmin = Math.min(nzmin, z); nzmax = Math.max(nzmax, z); nrx = Math.max(nrx, Math.abs(x)); }
  }
  const bone = (name: string) => Math.max(0, inp.bones.indexOf(name));
  const C = inp.bones.map((_b, i) => new THREE.Matrix4().fromArray(inp.C, i * 16));
  const frontZ = (x: number, y: number) => {
    let best = -Infinity;
    for (let i = 0; i < base.n; i++) {
      if (Math.abs(base.P[i * 3] - x) < 0.025 && Math.abs(base.P[i * 3 + 1] - y) < 0.02) best = Math.max(best, base.P[i * 3 + 2]);
    }
    return best;
  };
  const feet = inp.feet.map((f) => ({ bone: f.bone, box: new THREE.Box3(new THREE.Vector3().fromArray(f.min), new THREE.Vector3().fromArray(f.max)) }));
  const lf = feet.find((f) => f.bone.endsWith('_l'));
  const lx = lf ? lf.box.getCenter(new THREE.Vector3()).x : 1;
  const ctx: Ctx = {
    base, L, cz: (zmin + zmax) / 2,
    neck: { cz: (nzmin + nzmax) / 2, rx: nrx, rz: (nzmax - nzmin) / 2, y: L.neck },
    bone, C, frontZ, feet,
    side: (x, prefix) => bone(prefix + (Math.sign(x) === Math.sign(lx) ? '_l' : '_r')),
  };
  ctxCache.set(inp, ctx);
  return ctx;
}

function context(asset: BodyAsset): Ctx {
  return makeCtx(garmentInput(asset));
}

// ---------------------------------------------------------------- Kleidungsstücke

const ss = THREE.MathUtils.smoothstep;
const bump = (v: number, a: number, b: number) => ss(v, a, a + (b - a) * 0.3) * (1 - ss(v, a + (b - a) * 0.6, b));
const BIG = 9;

/** horizontal nach außen (für Säume am Rumpf und an den Beinen) */
function radialXZ(nx: number, nz: number, amt: number, out: THREE.Vector3): void {
  const l = Math.hypot(nx, nz) || 1;
  out.x += (nx / l) * amt;
  out.z += (nz / l) * amt;
}
/** quer zum Arm nach außen (Arme liegen in der Ruhelage entlang x) */
function radialYZ(ny: number, nz: number, amt: number, out: THREE.Vector3): void {
  const l = Math.hypot(ny, nz) || 1;
  out.y += (ny / l) * amt;
  out.z += (nz / l) * amt;
}

/**
 * Lässt den Stoff unterhalb von hangY senkrecht fallen: Querschnitt auf Höhe hangY als Profil
 * (Radius je Winkel um die Rumpfmitte), darunter wird nie enger als dieses Profil. Danach Saum-Versatz.
 */
function drape(s: Soup, sh: ReturnType<typeof shell>, c: Ctx, hangY: number, use: (x: number, y: number) => boolean, hem: (dh: number) => number, hemY: number): void {
  const BINS = 72;
  const prof = new Float32Array(BINS).fill(0);
  const n = s.n, q = sh.q, P = s.P;
  const ang = (x: number, z: number) => Math.floor(((Math.atan2(x, z - c.cz) / (Math.PI * 2) + 1) % 1) * BINS) % BINS;
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1];
    if (!use(x, y) || Math.abs(y - hangY) > 0.015) continue;
    const qx = q[i * 3], qz = q[i * 3 + 2];
    const b = ang(qx, qz);
    prof[b] = Math.max(prof[b], Math.hypot(qx, qz - c.cz));
  }
  // Lücken füllen und glätten (rundum)
  for (let pass = 0; pass < 3; pass++) {
    const cp = prof.slice();
    for (let b = 0; b < BINS; b++) {
      const l = cp[(b + BINS - 1) % BINS], r = cp[(b + 1) % BINS];
      prof[b] = cp[b] > 0 ? Math.max(cp[b], (l + r) * 0.5 * 0.985) : Math.max(l, r) * 0.99;
    }
  }
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1];
    if (!use(x, y)) continue;
    let qx = q[i * 3], qz = q[i * 3 + 2] - c.cz;
    let r = Math.hypot(qx, qz) || 1e-6;
    if (y < hangY) {
      const w = ss(hangY - y, 0, 0.06);
      const target = prof[ang(qx, qz + c.cz)];
      if (target > r) r = r + (target - r) * w;
      // etwas Luft über Hüfte und Po (Beine drehen sich beim Stehen und Gehen darunter)
      r += 0.008 * w;
    }
    r += hem(y - hemY);
    const l = Math.hypot(qx, qz) || 1e-6;
    qx = (qx / l) * r;
    qz = (qz / l) * r;
    q[i * 3] = qx;
    q[i * 3 + 2] = qz + c.cz;
  }
  // Falten vom Umlegen glätten (nur im fallenden Teil)
  const tmp = new Float32Array(q.length);
  for (let it = 0; it < 6; it++) {
    tmp.set(q);
    for (let i = 0; i < n; i++) {
      const x = P[i * 3], y = P[i * 3 + 1];
      if (!use(x, y) || y > hangY + 0.04) continue;
      const nb = sh.topo.rimNb[i].length ? sh.topo.rimNb[i] : sh.topo.nb[i];
      let ax = 0, az = 0;
      for (const j of nb) { ax += tmp[j * 3]; az += tmp[j * 3 + 2]; }
      const k = nb.length || 1;
      q[i * 3] = tmp[i * 3] * 0.5 + (ax / k) * 0.5;
      q[i * 3 + 2] = tmp[i * 3 + 2] * 0.5 + (az / k) * 0.5;
    }
  }
  // Was frei fällt, hängt am Becken – sonst zerren die Oberschenkel den Saum mit
  const pelvis = c.bone('pelvis'), spine1 = c.bone('spine_01');
  for (let i = 0; i < n; i++) {
    const x = P[i * 3], y = P[i * 3 + 1];
    sh.tv[i] = Math.hypot(q[i * 3] - P[i * 3], q[i * 3 + 1] - P[i * 3 + 1], q[i * 3 + 2] - P[i * 3 + 2]);
    if (!use(x, y) || y > hangY) continue;
    const w = ss(hangY - y, 0, 0.05) * 0.6;
    const [si, sw] = mixSkin({ S: [...s.S.slice(i * 4, i * 4 + 4), pelvis, spine1, 0, 0], W: [...s.W.slice(i * 4, i * 4 + 4), 0.85, 0.15, 0, 0] } as unknown as Soup, 0, 1, w);
    for (let k = 0; k < 4; k++) { s.S[i * 4 + k] = si[k]; s.W[i * 4 + k] = sw[k]; }
  }
}

function buildTop(out: Out, c: Ctx, kind: TopKind, short: boolean): number {
  const L = c.L;
  const hemY = { tee: L.waist - 0.075, longsleeve: L.waist - 0.075, hoodie: L.waist - 0.08, jacket: L.waist - 0.065, uniform: L.waist - 0.004 }[kind];
  const sleeveEnd = short ? L.shoulder + (L.elbow - L.shoulder) * (kind === 'uniform' ? 0.62 : 0.55) : L.wrist - 0.006;
  const crew = (x: number, z: number) => L.neck - 0.028 * ss(z, -0.03, 0.07) * (1 - ss(Math.abs(x), 0.03, 0.11)) + ss(Math.abs(x), 0.05, 0.14) * 0.05;
  const neckY = kind === 'tee' || kind === 'longsleeve' ? crew
    : kind === 'uniform' ? (x: number, z: number) => crew(x, z) - 0.035 * ss(z - c.cz, 0.0, 0.08) * (1 - ss(Math.abs(x), 0.0, 0.06))
      : (x: number) => L.neck + 0.004 + ss(Math.abs(x), 0.05, 0.14) * 0.05;
  const isArm = (x: number, y: number) => Math.abs(x) > L.shoulder - 0.005 && y > L.waist + 0.12;
  const openW = (y: number) => 0.014 + 0.055 * ss(y, hemY + 0.12, L.neck);
  const fOpen: Field = (x, y, z) => Math.max(Math.abs(x) - openW(y), c.cz - 0.01 - z);

  let s = clip(c.base, (_x, y) => y - hemY);
  s = clip(s, (x, y, z) => neckY(x, z) - y);
  s = clip(s, (x) => sleeveEnd - Math.abs(x));
  if (kind === 'jacket') s = clip(s, fOpen);

  pinSkin(s, (x, y) => (isArm(x, y) ? sleeveEnd - Math.abs(x) : BIG), (x) => c.side(x, short ? 'upperarm' : 'lowerarm'), 0.06);
  const thick = { tee: 0.009, longsleeve: 0.01, hoodie: 0.02, jacket: 0.018, uniform: 0.008 }[kind];
  const sh = shell(s, {
    // unten etwas weiter, damit der Hosenbund nie durchscheint (außer beim eingesteckten Hemd)
    t: (_x, y) => thick + (kind === 'tee' || kind === 'longsleeve' ? 0.006 * (1 - ss(y, L.waist + 0.03, L.waist + 0.09)) : 0),
    slack: kind === 'hoodie' ? 0.045 : kind === 'jacket' ? 0.04 : 0.03,
    iters: kind === 'uniform' ? 18 : 34,
    disp: (x, y, _z, _nx, ny, nz, d) => {
      if (!isArm(x, y)) return;
      const da = sleeveEnd - Math.abs(x);
      if (short) radialYZ(ny, nz, (kind === 'uniform' ? 0.01 : 0.013) * (1 - ss(da, 0, 0.09)), d);
      else if (kind === 'jacket' || kind === 'hoodie') {
        // Bündchen eng, darüber staut sich der Stoff
        radialYZ(ny, nz, 0.009 * bump(da, 0.04, 0.2) + 0.0025 * Math.sin(da * Math.PI * 2 / 0.03) * bump(da, 0.045, 0.17), d);
      } else radialYZ(ny, nz, 0.005 * bump(da, 0.03, 0.16) + 0.0018 * Math.sin(da * Math.PI * 2 / 0.028) * bump(da, 0.03, 0.14), d);
    },
  });
  // Stoff fällt von der Hüfte gerade nach unten (statt in jede Mulde zwischen den Beinen zu kriechen),
  // danach Saum ausstellen bzw. Bündchen anlegen
  if (kind !== 'uniform') drape(s, sh, c, L.waist + 0.03, (x, y) => !isArm(x, y), (dh) => {
    if (kind === 'tee' || kind === 'longsleeve') return 0.013 * (1 - ss(dh, 0, 0.14));
    if (kind === 'hoodie') return 0.012 * bump(dh, 0.045, 0.2) - 0.004 * (1 - ss(dh, 0.04, 0.05)) + 0.002 * Math.sin(dh * Math.PI * 2 / 0.036) * bump(dh, 0.05, 0.17);
    return 0.007 * bump(dh, 0.035, 0.18);
  }, hemY);
  else {
    const n = s.n;
    for (let i = 0; i < n; i++) {
      const x = s.P[i * 3], y = s.P[i * 3 + 1];
      if (isArm(x, y)) continue;
      const v = new THREE.Vector3();
      radialXZ(s.N[i * 3], s.N[i * 3 + 2], 0.005 * bump(y - hemY, 0.03, 0.11), v);
      sh.q[i * 3] += v.x; sh.q[i * 3 + 2] += v.z;
    }
  }
  flatHem(s, sh, 1, (x, y) => (isArm(x, y) ? BIG : y - hemY));
  flatHem(s, sh, 0, (x, y) => (isArm(x, y) ? sleeveEnd - Math.abs(x) : BIG), 0.03);
  const band: Band = (x, y, z) => [
    Math.min(y - hemY, isArm(x, y) ? sleeveEnd - Math.abs(x) : BIG),
    neckY(x, z) - y,
    kind === 'jacket' ? fOpen(x, y, z) : BIG,
  ];
  const surface = emitShell(out, s, sh, band, PART.top);

  const spine3 = c.bone('spine_03'), spine2 = c.bone('spine_02'), neck = c.bone('neck_01'), pelvis = c.bone('pelvis');
  const nk = c.neck;
  if (kind === 'hoodie') {
    // Bauchtasche (Känguru-Tasche) auf dem Stoff
    const y0 = hemY + 0.05, y1 = hemY + 0.21;
    let p = clip(surface, (_x, y) => y - y0);
    p = clip(p, (_x, y) => y1 - y);
    p = clip(p, (x, y) => 0.155 - (y - y0) * 0.28 - Math.abs(x));
    p = clip(p, (_x, _y, z) => z - c.cz);
    const ps = shell(p, { t: () => 0.0055, slack: 0.002, iters: 3 });
    emitShell(out, p, ps, (x, y) => [BIG, BIG, Math.min(y - y0, y1 - y, 0.155 - (y - y0) * 0.28 - Math.abs(x))], PART.pocket);
    // Kapuze liegt als dicke Rolle um den Hals
    const th0 = 0.6, th1 = Math.PI * 2 - 0.6;
    emitTube(out, 34, 12, (u, phi) => {
      const th = th0 + (th1 - th0) * u;
      const back = (1 - Math.cos(th)) / 2;
      const taper = ss(Math.min(u, 1 - u), 0, 0.14);
      const a = (0.02 + 0.03 * back ** 1.4) * (0.35 + 0.65 * taper), b = (0.018 + 0.032 * back) * (0.35 + 0.65 * taper);
      const rr = nk.rx + 0.026 + a * 0.9;
      const rz = nk.rz + 0.026 + a * 0.9;
      const cy = nk.y - 0.012 - 0.05 * back * back;
      const sx = Math.sin(th), cz = Math.cos(th);
      const rad = new THREE.Vector3(sx, 0, cz).normalize();
      return new THREE.Vector3(sx * rr, cy, nk.cz + cz * rz).addScaledVector(rad, a * Math.cos(phi)).add(new THREE.Vector3(0, b * Math.sin(phi), 0));
    }, () => [[spine3, 0.65], [neck, 0.35]], PART.hood);
    // Kordeln
    for (const side of [-1, 1]) {
      const x0 = side * 0.038;
      const path: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const y = nk.y - 0.03 - i * 0.015;
        path.push(new THREE.Vector3(x0 + side * i * 0.0015, y, c.frontZ(x0, y) + thick + 0.012));
      }
      emitTube(out, 10, 6, (u, phi) => {
        const k = Math.min(9.999, u * 10), i = Math.floor(k), f = k - i;
        const pt = path[i].clone().lerp(path[i + 1], f);
        const r = u > 0.88 ? 0.0042 : 0.0032;
        return pt.add(new THREE.Vector3(Math.cos(phi) * r, 0, Math.sin(phi) * r));
      }, () => [[spine3, 0.75], [spine2, 0.25]], PART.string);
    }
  }
  if (kind === 'jacket' || kind === 'uniform') {
    // Kragen: steht im Nacken auf und läuft vorne aus
    const jacket = kind === 'jacket';
    const th0 = jacket ? 0.7 : 0.55, th1 = Math.PI * 2 - th0;
    emitTube(out, 30, 10, (u, phi) => {
      const th = th0 + (th1 - th0) * u;
      const back = (1 - Math.cos(th)) / 2;
      const taper = ss(Math.min(u, 1 - u), 0, 0.1);
      const hgt = (jacket ? 0.03 : 0.019) * (0.5 + 0.5 * back) * (0.4 + 0.6 * taper);
      const thk = jacket ? 0.007 : 0.0045;
      const rr = nk.rx + (jacket ? 0.03 : 0.018);
      const rz = nk.rz + (jacket ? 0.03 : 0.018);
      const sx = Math.sin(th), cz = Math.cos(th);
      const rad = new THREE.Vector3(sx, 0, cz).normalize();
      const up = new THREE.Vector3(0, 1, 0).addScaledVector(rad, jacket ? 0.45 : 0.8).normalize();
      const cy = nk.y + (jacket ? 0.012 : 0.0) - (1 - back) * 0.02;
      return new THREE.Vector3(sx * rr, cy, nk.cz + cz * rz).addScaledVector(rad, thk * Math.cos(phi)).addScaledVector(up, hgt * Math.sin(phi));
    }, () => [[neck, 0.35], [spine3, 0.65]], PART.collar);
  }
  if (kind === 'uniform') {
    const chestY = L.neck - 0.13;
    for (const side of [-1, 1]) {
      let p = clip(surface, (x) => side * x - 0.045);
      p = clip(p, (x) => 0.135 - side * x);
      p = clip(p, (_x, y) => y - (chestY - 0.08));
      p = clip(p, (_x, y) => chestY - y);
      p = clip(p, (_x, _y, z) => z - c.cz);
      const ps = shell(p, { t: () => 0.0035, slack: 0.001, iters: 2 });
      emitShell(out, p, ps, (x, y) => [BIG, chestY - y, Math.min(side * x - 0.045, 0.135 - side * x, y - chestY + 0.08)], PART.pocket);
    }
    // Abzeichen über der linken Brusttasche
    const shape = new THREE.Shape();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, r = i % 2 ? 0.012 : 0.02;
      if (i === 0) shape.moveTo(Math.sin(a) * r, Math.cos(a) * r); else shape.lineTo(Math.sin(a) * r, Math.cos(a) * r);
    }
    const badge = new THREE.ExtrudeGeometry(shape, { depth: 0.003, bevelEnabled: false });
    const by = chestY + 0.03;
    emitGeometry(out, badge, new THREE.Matrix4().makeTranslation(0.09, by, c.frontZ(0.09, by) + thick + 0.003), [[spine3, 1]], PART.badge);
  }
  void pelvis;
  return hemY;
}

/** coverY: Saum eines darüberhängenden Oberteils – darüber endet die Hose (sie wäre ohnehin verdeckt
 *  und würde beim Gehen sonst durch den Stoff stechen). */
function buildBottom(out: Out, c: Ctx, kind: BottomKind, belt: boolean, coverY: number | null): void {
  const L = c.L;
  const topY = coverY === null ? L.waist + 0.022 : Math.min(L.waist + 0.022, coverY + 0.012);
  const end = kind === 'shorts' ? L.knee + 0.055 : L.ankle - 0.006;
  let s = clip(c.base, (_x, y) => topY - y);
  s = clip(s, (_x, y) => y - end);
  // Beinmitte je Höhe und Seite → Seitennähte laufen außen und innen am Bein entlang
  const bins = new Map<number, [number, number, number, number]>();
  const bkey = (x: number, y: number) => Math.round(y * 100) * 2 + (x > 0 ? 1 : 0);
  for (let i = 0; i < s.n; i++) {
    const k = bkey(s.P[i * 3], s.P[i * 3 + 1]);
    const x = s.P[i * 3], z = s.P[i * 3 + 2];
    const b = bins.get(k);
    if (b) { b[0] = Math.min(b[0], z); b[1] = Math.max(b[1], z); b[2] = Math.min(b[2], x); b[3] = Math.max(b[3], x); } else bins.set(k, [z, z, x, x]);
  }
  const mid1 = (k: number) => { const b = bins.get(k); return b ? (b[0] + b[1]) / 2 : NaN; };
  const legMid = (x: number, y: number) => {
    // über ±4 cm mitteln und zwischen den Stufen interpolieren → gerade Naht
    const fy = y * 100, y0 = Math.floor(fy), f = fy - y0, side = x > 0 ? 1 : 0;
    const avg = (yy: number) => { let s2 = 0, c2 = 0; for (let d = -4; d <= 4; d++) { const v = mid1((yy + d) * 2 + side); if (!isNaN(v)) { s2 += v; c2++; } } return c2 ? s2 / c2 : c.cz; };
    return avg(y0) * (1 - f) + avg(y0 + 1) * f;
  };
  const midX1 = (k: number) => { const b = bins.get(k); return b ? (b[2] + b[3]) / 2 : NaN; };
  const legMidX = (x: number, y: number) => {
    const y0 = Math.round(y * 100), side = x > 0 ? 1 : 0;
    let s2 = 0, c2 = 0;
    for (let d = -3; d <= 3; d++) { const v = midX1((y0 + d) * 2 + side); if (!isNaN(v)) { s2 += v; c2++; } }
    return c2 ? s2 / c2 : x;
  };
  pinSkin(s, (_x, y) => y - end, (x) => c.side(x, kind === 'shorts' ? 'thigh' : 'calf'), kind === 'shorts' ? 0.06 : 0.09);
  const thick = kind === 'shorts' ? 0.011 : 0.0105;
  const sh = shell(s, {
    t: (_x, y) => coverY === null ? thick + 0.0045 * ss(y, L.waist - 0.04, L.waist - 0.01) : thick * (1 - 0.8 * ss(y, coverY - 0.015, coverY + 0.01)),
    slack: 0.03,
    iters: 22,
    disp: (x, y, z, _nx, _ny, _nz, d) => {
      const dh = y - end;
      // Richtung von der Beinachse aus → gleichmäßiger Saum statt Zacken
      const nx = x - legMidX(x, y), nz = z - legMid(x, y);
      if (kind === 'shorts') radialXZ(nx, nz, 0.022 * (1 - ss(dh, 0, 0.22)), d);
      else radialXZ(nx, nz, 0.011 * (1 - ss(dh, 0, 0.22)) + 0.0028 * Math.sin(dh * Math.PI * 2 / 0.032) * ss(dh, 0.004, 0.02) * (1 - ss(dh, 0.06, 0.14)), d);
    },
  });
  flatHem(s, sh, 1, (_x, y) => y - end);
  emitShell(out, s, sh, (x, y, z) => [y - end, coverY === null ? topY - y : BIG, z - legMid(x, y)], PART.pants);

  if (belt) {
    const y0 = L.waist - 0.024, y1 = L.waist + 0.012;
    let b = clip(c.base, (_x, y) => y1 - y);
    b = clip(b, (_x, y) => y - y0);
    const bt = thick + 0.0045 + 0.0045;
    const bs = shell(b, { t: () => bt, slack: 0.003, iters: 4 });
    emitShell(out, b, bs, () => [BIG, BIG, BIG], PART.belt);
    const by = (y0 + y1) / 2;
    const fz = c.frontZ(0, by) + bt + 0.004;
    emitGeometry(out, new THREE.BoxGeometry(0.05, 0.04, 0.007), new THREE.Matrix4().makeTranslation(0, by, fz), [[c.bone('pelvis'), 1]], PART.metal);
  }
}

/** Sneaker als geformter Körper über dem Fuß: runde Ferse, breiter Ballen, flache Kappe, überstehende Sohle */
function buildShoes(out: Out, c: Ctx): void {
  const U = 26, V = 22;
  for (const f of c.feet) {
    if (f.box.isEmpty()) continue;
    const size = f.box.getSize(new THREE.Vector3());
    const cx = (f.box.min.x + f.box.max.x) / 2;
    const len = size.z * 0.98, wid = size.x * 1.16;
    const z0 = f.box.min.z - size.z * 0.035;
    const footBone = c.bone(f.bone), ball = c.bone(f.bone.replace('foot', 'ball'));
    const pos: number[] = [];
    const T: number[] = [];
    const H: number[] = [];
    const ballU = 0.7;
    for (let i = 0; i <= U; i++) {
      const u = i / U;
      // Grundriss: Superellipse, am Ballen breiter
      const e = Math.abs(2 * u - 1);
      const pe = u > 0.5 ? 3.6 : 2.4;
      const round = Math.pow(Math.max(0, 1 - Math.pow(e, pe)), 1 / pe);
      const w = wid * 0.5 * round * (0.84 + 0.16 * Math.exp(-((u - ballU) ** 2) / 0.06));
      // Höhe: Ferse/Rist hoch, Kappe flach
      const h = (0.042 + 0.045 * (1 - ss(u, 0.45, 0.95)) + 0.012 * bump(u, 0.25, 0.7)) * (0.55 + 0.45 * Math.sqrt(round));
      for (let j = 0; j < V; j++) {
        const phi = (j / V) * Math.PI * 2;
        const cs = Math.cos(phi), sn = Math.sin(phi);
        const q = sn < 0 ? 8 : 2.6;
        const sx = Math.sign(cs) * Math.pow(Math.abs(cs), 2 / 3.2);
        const sy = Math.sign(sn) * Math.pow(Math.abs(sn), 2 / q);
        // Enden (Ferse, Spitze) zu einem runden Punkt zusammenziehen statt zu einer senkrechten Kante
        const endS = Math.pow(round, 0.6);
        let y = h * 0.42 + (h * 0.5 * sy + h * 0.08) * endS;
        // Sohle steht etwas über
        const soleFlare = 1 + 0.06 * (1 - ss(y, 0.012, 0.026));
        const x = cx + sx * w * soleFlare;
        y = Math.max(-0.004, y - 0.004);
        // Spitze etwas angehoben (Toe-Spring)
        y += 0.008 * ss(u, 0.8, 1.0) * (1 - (y + 0.004) / Math.max(h, 0.001));
        pos.push(x, y, z0 + u * len);
        H.push(y + 0.004);
      }
    }
    for (let i = 0; i < U; i++) {
      for (let j = 0; j < V; j++) {
        const a = i * V + j, b = i * V + ((j + 1) % V), cc = a + V, d = b + V;
        // Außenseite nach außen: Umlauf passend zur Winkelrichtung
        T.push(a, b, cc, b, d, cc);
      }
    }
    const nrm = vertexNormals(pos, T, pos.length / 3);
    const base = out.n;
    for (let i = 0; i <= U; i++) {
      const u = i / U;
      const wb = ss(u, ballU - 0.08, ballU + 0.08);
      const s4 = [footBone, ball, 0, 0], w4 = [1 - wb * 0.7, wb * 0.7, 0, 0];
      for (let j = 0; j < V; j++) {
        const v = i * V + j;
        out.add(pos, v * 3, nrm, v * 3, s4, 0, w4, 0, [H[v], u, BIG, PART.shoe]);
      }
    }
    for (const t of T) out.T.push(base + t);
  }
}

// ---------------------------------------------------------------- Zusammenbau + Cache

export interface GarmentArrays {
  pos: Float32Array;
  nor: Float32Array;
  si: Uint16Array;
  sw: Float32Array;
  rest: Float32Array;
  band: Float32Array;
  index: Uint32Array;
}

/** Baut die Kleidung als Arrays (läuft im Worker, notfalls im Hauptthread). */
export function buildGarmentArrays(inp: GarmentInput, top: TopKind, short: boolean, bottom: BottomKind): GarmentArrays {
  const c = makeCtx(inp);
  const out = new Out();
  const hemY = buildTop(out, c, top, short);
  // Gürtel nur beim eingesteckten Hemd – sonst liegt er ohnehin unter dem Oberteil
  buildBottom(out, c, bottom, top === 'uniform', top === 'uniform' ? null : hemY);
  buildShoes(out, c);

  // Figurenraum → Mesh-Raum des Körpers (je Vertex mit seinen Skin-Gewichten)
  const n = out.n;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const M = new THREE.Matrix4(), Mi = new THREE.Matrix4(), v = new THREE.Vector3(), nn = new THREE.Vector3();
  const e = new Array<number>(16);
  const n3 = new THREE.Matrix3();
  for (let i = 0; i < n; i++) {
    e.fill(0);
    for (let k = 0; k < 4; k++) {
      const w = out.W[i * 4 + k];
      if (!w) continue;
      const ce = c.C[out.S[i * 4 + k]].elements;
      for (let j = 0; j < 16; j++) e[j] += ce[j] * w;
    }
    M.fromArray(e);
    Mi.copy(M).invert();
    v.fromArray(out.R, i * 3).applyMatrix4(Mi).toArray(pos, i * 3);
    // Normale: transponierte lineare Abbildung (inverse-transponierte der Rückrichtung)
    n3.setFromMatrix4(M).transpose();
    nn.fromArray(out.N, i * 3).applyMatrix3(n3).normalize().toArray(nor, i * 3);
  }
  return {
    pos, nor, si: new Uint16Array(out.S), sw: new Float32Array(out.W), rest: new Float32Array(out.R),
    band: new Float32Array(out.G), index: new Uint32Array(out.T),
  };
}

function toGeometry(a: GarmentArrays, asset: BodyAsset): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(a.pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(a.nor, 3));
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(a.si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(a.sw, 4));
  geo.setAttribute('rest', new THREE.BufferAttribute(a.rest, 3));
  geo.setAttribute('gband', new THREE.BufferAttribute(a.band, 4));
  const n = a.pos.length / 3;
  geo.setIndex(new THREE.BufferAttribute(n > 65535 ? a.index : new Uint16Array(a.index), 1));
  // Hüllkugel wie beim Körper (großzügig, auch für Animationen)
  let body: THREE.SkinnedMesh | undefined;
  asset.gltf.scene.traverse((o) => { if (!body && (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.Mesh).geometry.attributes.cloth) body = o as THREE.SkinnedMesh; });
  const bs = body?.geometry.boundingSphere;
  if (bs) geo.boundingSphere = bs.clone(); else geo.computeBoundingSphere();
  return geo;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
const keyOf = (bodyType: string, top: TopKind, short: boolean, bottom: BottomKind) => `${bodyType}|${top}|${short ? 's' : 'l'}|${bottom}`;

/** Sofort (im Hauptthread) – für Tests und als Rückfall */
export function garmentGeometry(asset: BodyAsset, bodyType: string, top: TopKind, short: boolean, bottom: BottomKind): THREE.BufferGeometry {
  const key = keyOf(bodyType, top, short, bottom);
  let g = geoCache.get(key);
  if (!g) {
    g = toGeometry(buildGarmentArrays(garmentInput(asset), top, short, bottom), asset);
    geoCache.set(key, g);
  }
  return g;
}

// Worker: näht die Kleidung im Hintergrund, damit das Spiel beim ersten Auftauchen eines Outfits nicht ruckelt
type Job = { asset: BodyAsset; bodyType: string; top: TopKind; short: boolean; bottom: BottomKind; done: (g: THREE.BufferGeometry) => void };
let worker: Worker | null | undefined;
const jobs = new Map<string, Job>();
const sentBodies = new Set<string>();
const asyncCache = new Map<string, Promise<THREE.BufferGeometry>>();

function runSync(key: string, j: Job): void {
  jobs.delete(key);
  j.done(garmentGeometry(j.asset, j.bodyType, j.top, j.short, j.bottom));
}

function getWorker(): Worker | null {
  if (worker !== undefined) return worker;
  try {
    const w = new Worker(new URL('./garmentWorker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<{ key: string; a: GarmentArrays }>) => {
      const j = jobs.get(e.data.key);
      if (!j) return;
      jobs.delete(e.data.key);
      const g = toGeometry(e.data.a, j.asset);
      geoCache.set(e.data.key, g);
      j.done(g);
    };
    w.onerror = () => {
      // Worker geht nicht (z. B. vom Hoster blockiert) → im Hauptthread weiter
      worker = null;
      for (const [k, j] of [...jobs]) runSync(k, j);
    };
    worker = w;
  } catch {
    worker = null;
  }
  return worker;
}

/** Kleidung asynchron (Worker). Mehrfache Anfragen derselben Kombination teilen sich ein Ergebnis. */
export function garmentGeometryAsync(asset: BodyAsset, bodyType: string, top: TopKind, short: boolean, bottom: BottomKind): Promise<THREE.BufferGeometry> {
  const key = keyOf(bodyType, top, short, bottom);
  const ready = geoCache.get(key);
  if (ready) return Promise.resolve(ready);
  let p = asyncCache.get(key);
  if (p) return p;
  p = new Promise<THREE.BufferGeometry>((done) => {
    const job: Job = { asset, bodyType, top, short, bottom, done };
    const w = getWorker();
    jobs.set(key, job);
    if (!w) { setTimeout(() => runSync(key, job), 0); return; }
    if (!sentBodies.has(bodyType)) {
      w.postMessage({ type: 'input', body: bodyType, input: garmentInput(asset) });
      sentBodies.add(bodyType);
    }
    w.postMessage({ type: 'build', key, body: bodyType, top, short, bottom });
  });
  asyncCache.set(key, p);
  return p;
}

/** Häufige Kombinationen schon im Voraus nähen lassen (im Hintergrund) */
export function prewarmGarments(bodies: Partial<Record<string, BodyAsset>>): void {
  const tops: [TopKind, boolean][] = [['tee', true], ['hoodie', false], ['jacket', false], ['longsleeve', false], ['uniform', true], ['uniform', false]];
  for (const [bodyType, asset] of Object.entries(bodies)) {
    if (!asset) continue;
    for (const [top, short] of tops) {
      for (const bottom of (top === 'uniform' ? ['pants'] : ['jeans', 'pants', 'shorts']) as BottomKind[]) {
        void garmentGeometryAsync(asset, bodyType, top, short, bottom);
      }
    }
  }
}

// ---------------------------------------------------------------- Material

const GLSL_NOISE = /* glsl */ `
  float gHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float gNoise(vec3 x) {
    vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(gHash(i), gHash(i + vec3(1, 0, 0)), f.x), mix(gHash(i + vec3(0, 1, 0)), gHash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(gHash(i + vec3(0, 0, 1)), gHash(i + vec3(1, 0, 1)), f.x), mix(gHash(i + vec3(0, 1, 1)), gHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  // feine Muster ausblenden, wenn sie kleiner als ein Pixel werden (kein Flimmern)
  float gFade(float ph) { return clamp(1.5 - fwidth(ph) * 0.35, 0.0, 1.0); }
`;

const FRAG_HEAD = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uPants;
  uniform vec3 uBelt;
  uniform vec3 uString;
  uniform vec4 uRibs;   // Bündchen Saum/Ärmel, Bündchen Hals, -, Extra (1 = Knopfleiste, 2 = Reißverschluss)
  uniform vec4 uFab;    // Oberteil Leder?, Hose Denim?, Rumpfmitte z, Taille y
  uniform vec4 uLines;  // Schulter-x, Halsansatz, Fußmitte |x|, Fußmitte z
  uniform vec3 uShoe;
  uniform vec3 uSole;
  uniform sampler2D uPrint;
  uniform vec4 uPrintP; // Motiv (1..4, 0 = aus), Mitte y, Breite, -
  uniform vec3 uInk;
  varying vec3 vRest;
  varying vec4 vBand;
  float gH = 0.0;
  float gRough = 0.9;
  float gMetal = 0.0;
  ${GLSL_NOISE}
`;

const FRAG_MAP = /* glsl */ `
  #include <map_fragment>
  {
    vec3 r = vRest;
    int part = int(vBand.w + 0.5);
    vec3 col = uTop;
    bool arm = abs(r.x) > uLines.x;
    if (part == 0 || part == 1 || part == 2 || part == 8) {
      if (uFab.x > 0.5) {
        // Leder: Narbung + große Knautschfalten, Glanz wechselt
        float n1 = gNoise(r * 55.0), n2 = gNoise(r * 320.0);
        gH = 0.0008 * n1 + 0.00018 * n2;
        gRough = 0.38 + 0.2 * gNoise(r * 22.0);
        col *= 0.9 + 0.18 * gNoise(r * 18.0);
      } else {
        // Baumwolle: Strick + Rippbündchen
        float ph = (arm ? (r.y + r.z) : (r.x + r.z)) * 1600.0;
        gH = 0.00011 * gNoise(r * vec3(650.0, 260.0, 650.0)) * gFade(r.x * 650.0);
        float rib = max(1.0 - step(uRibs.x, vBand.x), 1.0 - step(uRibs.y, vBand.y));
        gH += rib * 0.0003 * sin(ph) * gFade(ph);
        col *= 1.0 - rib * 0.07;
        // Doppelnaht über dem Saum, wo es kein Bündchen gibt
        float st = (1.0 - smoothstep(0.0007, 0.0014, abs(vBand.x - 0.016))) * (1.0 - step(0.001, uRibs.x));
        col *= 1.0 - st * 0.22;
        gRough = 0.93;
      }
      if (part == 1) {
        col *= 0.95;
        float edge = 1.0 - smoothstep(0.0028, 0.0038, vBand.z);
        col *= 1.0 - edge * 0.25;
        float flap = 1.0 - smoothstep(0.022, 0.024, vBand.y);
        col *= 1.0 - flap * 0.08;
      }
      // Aufdruck vorne auf der Brust (Siebdruck: leicht glänzend, mit feinen Rissen)
      if (uPrintP.x > 0.5 && part == 0 && !arm && r.z > uFab.z + 0.02) {
        vec2 pu = vec2(r.x / uPrintP.z + 0.5, (r.y - uPrintP.y) / uPrintP.z + 0.5);
        if (pu.x > 0.02 && pu.x < 0.98 && pu.y > 0.02 && pu.y < 0.98) {
          vec4 t = texture2D(uPrint, vec2((uPrintP.x - 1.0 + pu.x) * 0.25, pu.y));
          float isText = step(0.97, min(min(t.r, t.g), t.b));
          vec3 ink = mix(t.rgb, uInk, isText);
          float crack = smoothstep(0.78, 0.86, gNoise(r * 900.0)) * 0.6;
          float a = t.a * (1.0 - crack);
          col = mix(col, ink, a);
          gRough = mix(gRough, 0.62, a);
          gH = mix(gH, 0.00004, a);
        }
      }
      // Lederjacke: Passe, schräge Brusttaschen und untere Taschen mit Reißverschluss, Seitennaht,
      // Knautschfalten am Ellbogen, Abrieb an Kanten und Steppnähte parallel zu Saum und Verschluss
      if (uFab.x > 0.5 && part == 0) {
        vec3 thr = col * 0.62;
        float dsh = step(0.42, fract((r.x + r.y * 1.3 + r.z) * 280.0));
        if (!arm) {
          bool front = r.z > uFab.z;
          float yk = uLines.y - 0.075 - 0.9 * r.x * r.x;
          float dk = abs(r.y - yk);
          float yoke = 1.0 - smoothstep(0.0004, 0.0011, dk);
          col *= 1.0 - yoke * 0.35;
          gH -= yoke * 0.0004;
          col = mix(col, thr, (1.0 - smoothstep(0.0003, 0.0007, abs(dk - 0.0035))) * dsh * 0.7);
          col *= 1.0 + step(yk, r.y) * 0.03;
          if (front) {
            // Brusttaschen: schräger Reißverschluss mit Paspel
            vec2 q = vec2(abs(r.x), r.y);
            vec2 pa = vec2(0.085, yk - 0.035), pb = vec2(0.145, yk - 0.125);
            vec2 ab = pb - pa;
            float tq = clamp(dot(q - pa, ab) / dot(ab, ab), 0.0, 1.0);
            float dz = length(q - (pa + ab * tq));
            float zt = 1.0 - smoothstep(0.0025, 0.0035, dz);
            float teeth = step(0.5, fract(tq * 38.0));
            col = mix(col, mix(vec3(0.03), vec3(0.62, 0.63, 0.66), teeth * (1.0 - smoothstep(0.0012, 0.0018, dz))), zt);
            gMetal = max(gMetal, zt * 0.8);
            gRough = mix(gRough, 0.3, zt);
            col *= 1.0 - (1.0 - smoothstep(0.0003, 0.0008, abs(dz - 0.0055))) * 0.35;
            gH += (1.0 - smoothstep(0.0035, 0.007, dz)) * 0.0005;
            // Zipper-Zieher am oberen Ende
            float pull = 1.0 - smoothstep(0.0024, 0.0032, length((q - pa - vec2(0.0, -0.009)) * vec2(1.0, 0.45)));
            col = mix(col, vec3(0.55, 0.56, 0.58), pull);
            gMetal = max(gMetal, pull);
            // untere Taschen: waagrechter Reißverschluss über der Hüfte
            float yw = uFab.w + 0.075;
            float inx = step(0.06, abs(r.x)) * step(abs(r.x), 0.14);
            float dw = abs(r.y - yw);
            float zw = (1.0 - smoothstep(0.0025, 0.0035, dw)) * inx;
            col = mix(col, mix(vec3(0.03), vec3(0.62, 0.63, 0.66), step(0.5, fract(r.x * 260.0)) * (1.0 - smoothstep(0.0012, 0.0018, dw))), zw);
            gMetal = max(gMetal, zw * 0.8);
            col *= 1.0 - (1.0 - smoothstep(0.0003, 0.0008, abs(dw - 0.0055))) * inx * 0.35;
          }
          // Seitennaht
          float sdz = abs(r.z - uFab.z + 0.01);
          col *= 1.0 - (1.0 - smoothstep(0.0004, 0.001, sdz)) * 0.3;
        } else {
          // Ellbogen: Knautschfalten quer zum Arm
          float da = vBand.x;
          float win = smoothstep(0.17, 0.22, da) * (1.0 - smoothstep(0.28, 0.34, da));
          float cr = sin(da * 260.0 + gNoise(r * 40.0) * 3.0);
          gH += win * 0.0009 * cr;
          col *= 1.0 - win * 0.08 * max(cr, 0.0);
          // Unterarmnaht
          float an = abs(r.z - uFab.z + 0.005);
          col *= 1.0 - (1.0 - smoothstep(0.0004, 0.001, an)) * 0.25;
        }
        // Steppnaht über Saum und Ärmelende, entlang des Reißverschlusses
        col = mix(col, thr, (1.0 - smoothstep(0.0003, 0.0007, abs(vBand.x - 0.012))) * dsh * 0.7);
        col = mix(col, thr, (1.0 - smoothstep(0.0003, 0.0007, abs(vBand.z - 0.014))) * dsh * 0.7 * step(1.5, uRibs.w));
        // Abrieb: Kanten heller und matter
        float edge = max(1.0 - smoothstep(0.0, 0.01, vBand.x), (1.0 - smoothstep(0.0065, 0.016, vBand.z)) * step(1.5, uRibs.w));
        float wearN = gNoise(r * 140.0);
        col = mix(col, col * 1.4 + 0.035, edge * 0.55 * wearN);
        gRough = mix(gRough, 0.7, edge * wearN);
      }
      if (part == 8) col *= 0.93;
      if (part == 2) col *= 0.97;
      // Reißverschluss an der offenen Jacke
      if (uRibs.w > 1.5 && part == 0) {
        float zp = 1.0 - smoothstep(0.005, 0.0065, vBand.z);
        float teeth = step(0.5, fract(r.y * 420.0));
        col = mix(col, vec3(0.035) + teeth * 0.05, zp);
        gMetal = zp * 0.85;
        gRough = mix(gRough, 0.32, zp);
      }
      // Knopfleiste am Hemd
      if (uRibs.w > 0.5 && uRibs.w < 1.5 && part == 0 && r.z > uFab.z && !arm) {
        float pk = 1.0 - smoothstep(0.011, 0.0125, abs(r.x));
        col *= 1.0 - pk * 0.09;
        float pe = 1.0 - smoothstep(0.0005, 0.001, abs(abs(r.x) - 0.0118));
        col *= 1.0 - pe * 0.25;
        float by = mod(uLines.y - 0.06 - r.y, 0.075);
        float bd = length(vec2(r.x, min(by, 0.075 - by)));
        float btn = 1.0 - smoothstep(0.0045, 0.0055, bd);
        col = mix(col, col * 0.55 + 0.03, btn);
        gRough = mix(gRough, 0.3, btn);
      }
    } else if (part == 4) {
      col = uPants;
      vec3 thread = col * 0.6;
      if (uFab.y > 0.5) {
        // Denim: Köperbindung (schräg), Längsstreifen, hellere Abnutzung vorne an den Oberschenkeln
        float ph = (r.y + (r.x + r.z) * 0.7) * 2600.0;
        gH = 0.00016 * sin(ph) * gFade(ph) + 0.0001 * gNoise(r * 420.0);
        col *= 0.88 + 0.24 * gNoise(r * vec3(36.0, 5.0, 36.0));
        float wear = smoothstep(0.0, 0.07, r.z - uFab.z) * (1.0 - smoothstep(0.0, 0.18, abs(r.y - (uFab.w - 0.22))));
        col = mix(col, col * 1.55 + 0.025, wear * 0.4 * gNoise(r * vec3(40.0, 9.0, 40.0)));
        thread = vec3(0.62, 0.38, 0.13);
        gRough = 0.86;
        // Gesäßtaschen
        if (r.z < uFab.z - 0.02) {
          float px = abs(r.x), py = uFab.w - r.y;
          float inb = step(0.035, px) * step(px, 0.135) * step(0.045, py) * step(py, 0.175);
          float d = min(min(px - 0.035, 0.135 - px), min(py - 0.045, 0.175 - py));
          float pl = inb * (1.0 - smoothstep(0.0006, 0.0012, abs(d - 0.003)));
          col = mix(col, thread, pl * 0.8 * step(0.45, fract((r.y + r.x) * 220.0)));
        }
      } else {
        gH = 0.00009 * gNoise(r * 520.0);
        gRough = 0.84;
      }
      // Bund, Seitennähte, Saumnaht
      float wl = 1.0 - smoothstep(0.0007, 0.0014, abs(vBand.y - 0.036));
      col = mix(col, thread, wl * 0.75);
      col *= 1.0 - (1.0 - step(0.036, vBand.y)) * 0.04;
      float dash = step(0.4, fract(r.y * 190.0));
      float seam = 1.0 - smoothstep(0.0005, 0.0012, abs(vBand.z));
      col = mix(col, thread, seam * 0.7 * dash);
      float hs = 1.0 - smoothstep(0.0007, 0.0014, abs(vBand.x - 0.019));
      col = mix(col, thread, hs * 0.7);
    } else if (part == 5) {
      col = uBelt; gRough = 0.42; gH = 0.00015 * gNoise(r * 300.0);
      float st = 1.0 - smoothstep(0.0005, 0.001, abs(fract((r.y - uFab.w + 0.024) / 0.036) - 0.1) * 0.036);
      col *= 1.0 - st * 0.3;
    } else if (part == 6) {
      col = vec3(0.72, 0.72, 0.74); gMetal = 1.0; gRough = 0.28;
    } else if (part == 7) {
      col = vec3(0.86, 0.66, 0.24); gMetal = 1.0; gRough = 0.32;
    } else if (part == 3) {
      col = uString; gRough = 0.8;
    } else if (part == 9) {
      // Sneaker: Obermaterial, Sohle mit Kante, Schnürung, Einstieg, Seitenstreifen
      col = uShoe; gRough = 0.6;
      gH = 0.00008 * gNoise(r * 600.0);
      float hgt = vBand.x, u = vBand.y;
      float sole = 1.0 - smoothstep(0.021, 0.023, hgt);
      float soleLine = 1.0 - smoothstep(0.0007, 0.0014, abs(hgt - 0.011));
      col = mix(col, uSole * (1.0 - soleLine * 0.3), sole);
      gRough = mix(gRough, 0.78, sole);
      float fx = abs(abs(r.x) - uLines.z);
      float sxs = abs(r.x) - uLines.z;            // seitlich zur Fußmitte (m)
      float um = u * 0.26;                         // Länge ab Ferse (m, ungefähr)
      float dash = step(0.4, fract((um + fx) * 330.0));
      // Zehenkappe als aufgesetztes Teil mit Doppelnaht, davor Perforation
      float capLine = 0.85 - 0.09 * (fx / 0.04) * (fx / 0.04);
      float capE = abs(u - capLine) * 0.26;
      float onCap = step(capLine, u) * step(0.03, hgt);
      col *= 1.0 - onCap * 0.05;
      float capSt = (1.0 - smoothstep(0.0003, 0.0007, abs(capE - 0.0022))) * dash * step(0.03, hgt);
      col = mix(col, col * 0.62, (1.0 - smoothstep(0.0, 0.0008, capE)) * step(0.03, hgt));
      col = mix(col, col * 0.72, capSt);
      gH += onCap * 0.00025 - (1.0 - smoothstep(0.0, 0.0009, capE)) * 0.00025 * step(0.03, hgt);
      vec2 hp = abs(fract(vec2(r.x, um) / 0.0042) - 0.5) * 0.0042;
      float perf = step(0.74, u) * step(u, capLine - 0.02) * step(fx, 0.026) * step(0.04, hgt);
      float hole = perf * (1.0 - smoothstep(0.0006, 0.0009, length(hp)));
      col *= 1.0 - hole * 0.6;
      gH -= hole * 0.0002;
      // Fersenkappe mit Naht und Fersenlasche
      float heelLine = 0.2 + 0.1 * smoothstep(0.03, 0.07, hgt);
      float heelE = abs(u - heelLine) * 0.26;
      col = mix(col, col * 0.7, (1.0 - smoothstep(0.0003, 0.0007, abs(heelE - 0.0022))) * dash * step(0.026, hgt));
      col *= 1.0 - step(u, heelLine) * step(0.026, hgt) * 0.06;
      float tab = step(u, 0.06) * step(0.058, hgt) * step(fx, 0.012);
      col = mix(col, uSole, tab * 0.9);
      // Lasche (gepolstert) und gekreuzte Schnürsenkel mit Metallösen
      float zone = step(0.3, u) * step(u, 0.68) * step(0.052, hgt);
      float lu = (u - 0.3) / 0.38 * 6.0;
      float sxn = sxs / 0.0135;
      float tongue = zone * (1.0 - smoothstep(0.011, 0.013, abs(sxs)));
      col = mix(col, col * 1.08 + 0.02, tongue);
      gH += tongue * 0.0002 * gNoise(r * 900.0);
      float d1 = abs(fract(lu + sxn * 0.5) - 0.5), d2 = abs(fract(lu - sxn * 0.5) - 0.5);
      float dl = min(d1, d2);
      float lace = zone * (1.0 - smoothstep(0.07, 0.12, dl)) * step(abs(sxn), 1.05);
      vec3 laceCol = vec3(0.92, 0.91, 0.88);
      col = mix(col, laceCol * (0.82 + 0.18 * (1.0 - dl / 0.12)), lace);
      gH += lace * 0.0011 * (1.0 - dl / 0.12) + lace * 0.00006 * sin((um + sxs) * 4000.0);
      vec2 ep = vec2(abs(sxs) - 0.0158, (fract(lu) - 0.5) * 0.0165);
      float er = length(ep) * zone;
      float eye = zone * (1.0 - smoothstep(0.0016, 0.0024, er)) - zone * (1.0 - smoothstep(0.0007, 0.001, er));
      col = mix(col, vec3(0.62, 0.63, 0.66), eye);
      gMetal = max(gMetal, eye * 0.9);
      gRough = mix(gRough, 0.3, eye);
      gH += eye * 0.0004;
      // Einstieg hinten oben dunkel und gepolstert, Naht darunter
      float collar = step(0.074, hgt) * step(u, 0.32);
      col = mix(col, vec3(0.03), collar);
      col = mix(col, col * 0.7, (1.0 - smoothstep(0.0003, 0.0007, abs(hgt - 0.0705))) * step(u, 0.3) * dash);
      // Seitenstreifen mit Steppnaht am Rand
      // gerader Streifen auf Höhe der Mittelsohle bis zur Ferse, vorne rund abgeschlossen
      float sd = length(vec2(max(u - 0.56, 0.0) * 0.26, hgt - 0.034));
      float sz = step(0.025, fx) * step(0.12, u);
      float stripe = (1.0 - smoothstep(0.0035, 0.0045, sd)) * sz;
      col = mix(col, uSole, stripe * 0.85);
      col = mix(col, col * 0.65, (1.0 - smoothstep(0.0003, 0.0006, abs(sd - 0.0058))) * sz * dash);
      // Naht Obermaterial/Sohle, zweite Rille in der Mittelsohle, dunkle Laufsohle mit Profil
      col = mix(col, col * 0.7, (1.0 - smoothstep(0.0003, 0.0007, abs(hgt - 0.0245))) * dash);
      float g2 = 1.0 - smoothstep(0.0005, 0.001, abs(hgt - 0.0165));
      col *= 1.0 - g2 * sole * 0.18;
      gH -= g2 * sole * 0.0002;
      float outs = 1.0 - smoothstep(0.004, 0.0055, hgt);
      col = mix(col, vec3(0.05, 0.05, 0.055), outs);
      float tread = step(0.5, fract((um + abs(fract(r.x * 90.0) - 0.5) * 0.01) * 160.0));
      gH += outs * tread * 0.0003;
      gRough = mix(gRough, 0.9, outs);
    }
    // Innenseite liegt im Schatten
    if (!gl_FrontFacing) col *= 0.42;
    diffuseColor.rgb = col;
  }
`;

const FRAG_ROUGH = /* glsl */ `
  #include <roughnessmap_fragment>
  roughnessFactor = gRough;
`;
const FRAG_METAL = /* glsl */ `
  #include <metalnessmap_fragment>
  metalnessFactor = gMetal;
`;
const FRAG_NORMAL = /* glsl */ `
  #include <normal_fragment_maps>
  {
    // prozedurale Stoffstruktur als Bump (Höhe gH in Metern)
    vec3 sp = -vViewPosition;
    vec3 dpx = dFdx(sp), dpy = dFdy(sp);
    vec2 dH = vec2(dFdx(gH) / max(length(dpx), 1e-6), dFdy(gH) / max(length(dpy), 1e-6));
    vec3 sx = normalize(dpx), sy = normalize(dpy);
    vec3 R1 = cross(sy, normal), R2 = cross(normal, sx);
    float det = dot(sx, R1) * faceDirection;
    vec3 grad = sign(det) * (dH.x * R1 + dH.y * R2);
    normal = normalize(abs(det) * normal - grad);
  }
`;

const VERT_HEAD = /* glsl */ `
  attribute vec3 rest;
  attribute vec4 gband;
  varying vec3 vRest;
  varying vec4 vBand;
`;

export function garmentMaterial(o: Outfit, top: TopKind, bottom: BottomKind, asset: BodyAsset): THREE.MeshStandardMaterial {
  const c = context(asset);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  const fc = asset.feet[0].box.getCenter(new THREE.Vector3());
  const footX = Math.abs(fc.x), footZ = asset.feet[0].box.min.z + (asset.feet[0].box.max.z - asset.feet[0].box.min.z) * 0.42;
  const dark = new THREE.Color(o.shoes).getHSL({ h: 0, s: 0, l: 0 }).l < 0.25;
  const leather = top === 'jacket';
  const ribs = {
    tee: [0, 0.011, 0, 0], longsleeve: [0, 0.011, 0, 0], hoodie: [0.05, 0, 0, 0],
    jacket: [0.04, 0, 0, 2], uniform: [0, 0, 0, 1],
  }[top];
  // Ärmelbündchen beim Langarmshirt
  if (top === 'longsleeve') ribs[0] = 0.035;
  const uniforms = {
    uTop: { value: new THREE.Color(o.jacket) },
    uPants: { value: new THREE.Color(o.pants) },
    uBelt: { value: new THREE.Color(top === 'uniform' ? '#0b0b0c' : '#2a1d14') },
    uString: { value: new THREE.Color(new THREE.Color(o.jacket).getHSL({ h: 0, s: 0, l: 0 }).l > 0.5 ? '#3a3a3a' : '#e8e4dc') },
    uRibs: { value: new THREE.Vector4(...ribs) },
    uFab: { value: new THREE.Vector4(leather ? 1 : 0, bottom === 'jeans' ? 1 : 0, c.cz, c.L.waist) },
    uLines: { value: new THREE.Vector4(c.L.shoulder - 0.005, c.L.neck, footX, footZ) },
    uShoe: { value: new THREE.Color(o.shoes) },
    uSole: { value: new THREE.Color(dark ? '#ece8e0' : '#262626') },
    uPrint: { value: null as THREE.Texture | null },
    uPrintP: { value: new THREE.Vector4(0, c.L.neck - 0.17, 0.2, 0) },
    uInk: { value: new THREE.Color(new THREE.Color(o.jacket).getHSL({ h: 0, s: 0, l: 0 }).l > 0.55 ? '#16181c' : '#f2efe8') },
  };
  // Aufdruck nur auf Baumwoll-Oberteilen ohne Knopfleiste (T-Shirt, Langarm, Hoodie)
  const pr = (top === 'tee' || top === 'longsleeve' || top === 'hoodie') ? printOf(o) : 0;
  if (pr > 0) { uniforms.uPrint.value = printAtlas(); uniforms.uPrintP.value.x = pr; }
  m.userData.wet = 'skin';
  m.onBeforeCompile = (shader) => {
    atmosUniforms(shader, m);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRest = rest; vBand = gband;');
    shader.fragmentShader = FRAG_HEAD + shader.fragmentShader
      .replace('#include <map_fragment>', FRAG_MAP)
      .replace('#include <roughnessmap_fragment>', FRAG_ROUGH)
      .replace('#include <metalnessmap_fragment>', FRAG_METAL)
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL);
  };
  m.customProgramCacheKey = () => 'garment-3';
  return m;
}
