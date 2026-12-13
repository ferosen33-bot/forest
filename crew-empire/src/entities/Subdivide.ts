import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Loop-Unterteilung mit scharfen Kanten: macht kantige Low-Poly-Flächen rund, ohne dass Kanten
 * über `creaseDeg` (und offene Ränder, z. B. Fensterausschnitte) ihre Form verlieren.
 * Gibt eine neue Geometrie mit weichen Normalen zurück.
 */
export function loopSubdivide(src: THREE.BufferGeometry, levels: number, creaseDeg = 42, fairIters = 0, normalIters = 0): THREE.BufferGeometry {
  const pos = src.attributes.position;
  if (!pos || pos.count < 3 || levels <= 0) return src;
  // 1) Punkte verschweißen
  const map = new Map<string, number>();
  let P: number[] = [];
  const remap = new Int32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    let id = map.get(key);
    if (id === undefined) { id = P.length / 3; map.set(key, id); P.push(x, y, z); }
    remap[i] = id;
  }
  let F: number[] = [];
  const idx = src.index;
  const n = idx ? idx.count : pos.count;
  for (let i = 0; i < n; i += 3) {
    const a = remap[idx ? idx.getX(i) : i], b = remap[idx ? idx.getX(i + 1) : i + 1], c = remap[idx ? idx.getX(i + 2) : i + 2];
    if (a !== b && b !== c && a !== c) F.push(a, b, c);
  }

  // 2) scharfe Kanten nach Winkel bestimmen
  const cosT = Math.cos(THREE.MathUtils.degToRad(creaseDeg));
  const ek = (a: number, b: number) => (a < b ? a * 0x200000 + b : b * 0x200000 + a);
  let crease = new Set<number>();
  {
    const fn: number[] = [];
    const ab = new THREE.Vector3(), ac = new THREE.Vector3();
    for (let f = 0; f < F.length; f += 3) {
      const a = F[f] * 3, b = F[f + 1] * 3, c = F[f + 2] * 3;
      ab.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]);
      ac.set(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]);
      ab.cross(ac).normalize();
      fn.push(ab.x, ab.y, ab.z);
    }
    const faces = new Map<number, number[]>();
    for (let f = 0; f < F.length; f += 3) {
      for (let k = 0; k < 3; k++) {
        const key = ek(F[f + k], F[f + (k + 1) % 3]);
        const l = faces.get(key);
        if (l) l.push(f / 3); else faces.set(key, [f / 3]);
      }
    }
    for (const [key, l] of faces) {
      if (l.length !== 2) { crease.add(key); continue; }
      const a = l[0] * 3, b = l[1] * 3;
      if (fn[a] * fn[b] + fn[a + 1] * fn[b + 1] + fn[a + 2] * fn[b + 2] < cosT) crease.add(key);
    }
  }

  // 3) Unterteilen
  for (let lv = 0; lv < levels; lv++) {
    const nv = P.length / 3;
    // Kanten: gegenüberliegende Punkte sammeln
    const edgeOpp = new Map<number, number[]>();
    const edgeId = new Map<number, number>();
    const nbr: Set<number>[] = Array.from({ length: nv }, () => new Set<number>());
    const creaseN = new Int32Array(nv);
    const creaseNb: number[][] = Array.from({ length: nv }, () => []);
    for (let f = 0; f < F.length; f += 3) {
      for (let k = 0; k < 3; k++) {
        const a = F[f + k], b = F[f + (k + 1) % 3], c = F[f + (k + 2) % 3];
        const key = ek(a, b);
        const l = edgeOpp.get(key);
        if (l) l.push(c); else { edgeOpp.set(key, [c]); edgeId.set(key, -1); }
        nbr[a].add(b); nbr[b].add(a);
      }
    }
    for (const key of edgeOpp.keys()) {
      if (!crease.has(key)) continue;
      const a = Math.floor(key / 0x200000), b = key % 0x200000;
      creaseN[a]++; creaseN[b]++;
      creaseNb[a].push(b); creaseNb[b].push(a);
    }
    const NP: number[] = new Array(nv * 3);
    // alte Punkte verschieben
    for (let v = 0; v < nv; v++) {
      const i = v * 3;
      const cn = creaseN[v];
      if (cn === 2) {
        const [p, q] = creaseNb[v];
        for (let k = 0; k < 3; k++) NP[i + k] = 0.75 * P[i + k] + 0.125 * (P[p * 3 + k] + P[q * 3 + k]);
      } else if (cn > 2) {
        for (let k = 0; k < 3; k++) NP[i + k] = P[i + k];
      } else {
        const ns = nbr[v];
        const m = ns.size;
        const beta = m === 3 ? 3 / 16 : 3 / (8 * m);
        let sx = 0, sy = 0, sz = 0;
        for (const u of ns) { sx += P[u * 3]; sy += P[u * 3 + 1]; sz += P[u * 3 + 2]; }
        NP[i] = (1 - m * beta) * P[i] + beta * sx;
        NP[i + 1] = (1 - m * beta) * P[i + 1] + beta * sy;
        NP[i + 2] = (1 - m * beta) * P[i + 2] + beta * sz;
      }
    }
    // neue Kantenpunkte
    const newCrease = new Set<number>();
    for (const [key, opp] of edgeOpp) {
      const a = Math.floor(key / 0x200000), b = key % 0x200000;
      const id = NP.length / 3;
      edgeId.set(key, id);
      if (crease.has(key) || opp.length !== 2) {
        for (let k = 0; k < 3; k++) NP.push(0.5 * (P[a * 3 + k] + P[b * 3 + k]));
        newCrease.add(ek(a, id)); newCrease.add(ek(b, id));
      } else {
        const [c, d] = opp;
        for (let k = 0; k < 3; k++) NP.push(0.375 * (P[a * 3 + k] + P[b * 3 + k]) + 0.125 * (P[c * 3 + k] + P[d * 3 + k]));
      }
    }
    const NF: number[] = [];
    for (let f = 0; f < F.length; f += 3) {
      const a = F[f], b = F[f + 1], c = F[f + 2];
      const ab = edgeId.get(ek(a, b))!, bc = edgeId.get(ek(b, c))!, ca = edgeId.get(ek(c, a))!;
      NF.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    P = NP; F = NF; crease = newCrease;
  }

  // 4) Glätten (Taubin λ/μ): Dellen und Wellen aus dem Low-Poly-Netz verschwinden, ohne dass die
  //    Form schrumpft. Punkte auf scharfen Kanten und Rändern bleiben, wo sie sind.
  let NP: number[] | null = null;
  if (fairIters > 0 || normalIters > 0) {
    const nv = P.length / 3;
    const fixed = new Uint8Array(nv);
    for (const key of crease) { fixed[Math.floor(key / 0x200000)] = 1; fixed[key % 0x200000] = 1; }
    const nbr: Set<number>[] = Array.from({ length: nv }, () => new Set<number>());
    for (let f = 0; f < F.length; f += 3) {
      const a = F[f], b = F[f + 1], c = F[f + 2];
      nbr[a].add(b); nbr[a].add(c); nbr[b].add(a); nbr[b].add(c); nbr[c].add(a); nbr[c].add(b);
    }
    if (fairIters > 0) P = taubin(P, nbr, fixed, fairIters);
    // 5) Spiegel-Normalen: Die Form bleibt, aber die Normalen kommen von einer noch stärker geglätteten
    //    Kopie. Reste der Low-Poly-Buckel sind dann im Lack nicht mehr als Dellen in der Spiegelung zu sehen.
    if (normalIters > 0) NP = taubin(P, nbr, fixed, normalIters);
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(NP ?? P, 3));
  out.setIndex(F);
  const res = toCreasedNormals(out, THREE.MathUtils.degToRad(creaseDeg - 6));
  out.dispose();
  if (NP) {
    // Dreiecke liegen in derselben Reihenfolge wie F → echte (nur leicht geglättete) Lage zurückschreiben
    const rp = res.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < F.length; i++) rp.setXYZ(i, P[F[i] * 3], P[F[i] * 3 + 1], P[F[i] * 3 + 2]);
  }
  return cleanNormals(res);
}

function taubin(P: number[], nbr: Set<number>[], fixed: Uint8Array, iters: number): number[] {
  const nv = P.length / 3;
  let cur = Float64Array.from(P);
  let nxt = new Float64Array(cur.length);
  for (let it = 0; it < iters * 2; it++) {
    const f = it % 2 === 0 ? 0.5 : -0.53;
    for (let v = 0; v < nv; v++) {
      const i = v * 3;
      const ns = nbr[v];
      if (fixed[v] || ns.size === 0) { nxt[i] = cur[i]; nxt[i + 1] = cur[i + 1]; nxt[i + 2] = cur[i + 2]; continue; }
      let sx = 0, sy = 0, sz = 0;
      for (const u of ns) { sx += cur[u * 3]; sy += cur[u * 3 + 1]; sz += cur[u * 3 + 2]; }
      const k = 1 / ns.size;
      nxt[i] = cur[i] + f * (sx * k - cur[i]);
      nxt[i + 1] = cur[i + 1] + f * (sy * k - cur[i + 1]);
      nxt[i + 2] = cur[i + 2] + f * (sz * k - cur[i + 2]);
    }
    [cur, nxt] = [nxt, cur];
  }
  return Array.from(cur);
}

/**
 * Entartete Dreiecke (Fläche ≈ 0) entfernen und Normalen der Länge 0 durch die Flächennormale ersetzen.
 * Eine Null-Normale wird im Shader zu NaN → ein Pixel „unendlich hell“ → der Bloom macht daraus
 * einen großen Lichtfleck auf dem Lack.
 */
export function cleanNormals(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  if (!nor) return geo;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), fn = new THREE.Vector3();
  const keep: number[] = [];
  for (let t = 0; t < pos.count; t += 3) {
    a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); c.fromBufferAttribute(pos, t + 2);
    fn.subVectors(b, a).cross(c.sub(a));
    const area2 = fn.length();
    if (area2 < 1e-9) continue;
    fn.divideScalar(area2);
    for (let k = 0; k < 3; k++) {
      const x = nor.getX(t + k), y = nor.getY(t + k), z = nor.getZ(t + k);
      const l = Math.hypot(x, y, z);
      if (!(l > 0.5)) nor.setXYZ(t + k, fn.x, fn.y, fn.z);
      else if (Math.abs(l - 1) > 1e-3) nor.setXYZ(t + k, x / l, y / l, z / l);
    }
    keep.push(t);
  }
  if (keep.length * 3 === pos.count) return geo;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(geo.attributes)) {
    const src = geo.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(keep.length * 3 * src.itemSize);
    keep.forEach((t, i) => arr.set((src.array as Float32Array).subarray(t * src.itemSize, (t + 3) * src.itemSize), i * 3 * src.itemSize));
    out.setAttribute(name, new THREE.BufferAttribute(arr, src.itemSize));
  }
  return out;
}
