// Aufgehende Fahrertür: die Tür wird exakt an den Türfugen aus Lack, Scheiben, Zierteilen und Fugen
// geschnitten (Dreiecke werden an den Schnittebenen geteilt, keine Zacken), bekommt eine Innenverkleidung
// und dreht sich um ihr Scharnier an der Vorderkante. Für den Blick in den offenen Wagen gibt es eine
// dunkle Innenauskleidung der Kabine, die nur bei offener Tür sichtbar ist.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { DoorLayout } from './CarDetails';

interface Plane { axis: 0 | 1 | 2; value: number; above: boolean }

type Poly = Float32Array[];

/** Nicht indizierte Geometrie als Liste von Attributen mit gleicher Reihenfolge */
interface Flat { names: string[]; sizes: number[]; stride: number; data: Float32Array; count: number }

function flatten(g: THREE.BufferGeometry): Flat {
  const src = g.index ? g.toNonIndexed() : g;
  const names = Object.keys(src.attributes).filter((n) => (src.attributes[n] as THREE.BufferAttribute).itemSize <= 4);
  const sizes = names.map((n) => src.attributes[n].itemSize);
  const stride = sizes.reduce((a, b) => a + b, 0);
  const count = src.attributes.position.count;
  const data = new Float32Array(count * stride);
  let o = 0;
  for (let i = 0; i < count; i++) {
    for (let a = 0; a < names.length; a++) {
      const attr = src.attributes[names[a]];
      for (let c = 0; c < sizes[a]; c++) data[o++] = attr.getComponent(i, c);
    }
  }
  return { names, sizes, stride, data, count };
}

function build(f: Flat, verts: Float32Array[]): THREE.BufferGeometry | null {
  if (!verts.length) return null;
  const g = new THREE.BufferGeometry();
  let off = 0;
  for (let a = 0; a < f.names.length; a++) {
    const s = f.sizes[a];
    const arr = new Float32Array(verts.length * s);
    for (let i = 0; i < verts.length; i++) for (let c = 0; c < s; c++) arr[i * s + c] = verts[i][off + c];
    g.setAttribute(f.names[a], new THREE.BufferAttribute(arr, s));
    off += s;
  }
  if (g.attributes.normal) {
    // interpolierte Normalen wieder auf Länge 1 bringen
    const n = g.attributes.normal as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < n.count; i++) { v.fromBufferAttribute(n, i).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  }
  return g;
}

/** Polygon an einer Ebene teilen (Sutherland-Hodgman, alle Attribute linear interpoliert) */
function split(poly: Poly, p: Plane, posOff: number): [Poly, Poly] {
  const ins: Poly = [], out: Poly = [];
  const side = (v: Float32Array) => (v[posOff + p.axis] - p.value) * (p.above ? 1 : -1);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = side(a), db = side(b);
    if (da >= 0) ins.push(a); else out.push(a);
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db);
      const m = new Float32Array(a.length);
      for (let k = 0; k < a.length; k++) m[k] = a[k] + (b[k] - a[k]) * t;
      ins.push(m);
      out.push(m);
    }
  }
  return [ins.length >= 3 ? ins : [], out.length >= 3 ? out : []];
}

function fan(poly: Poly, dst: Float32Array[]): void {
  for (let i = 1; i < poly.length - 1; i++) dst.push(poly[0], poly[i], poly[i + 1]);
}

/**
 * Geometrie in einen Teil innerhalb aller Ebenen (nur Dreiecke, die `pick` auswählt) und den Rest teilen.
 */
export function cutRegion(g: THREE.BufferGeometry, planes: Plane[], pick: (cx: number, cy: number, cz: number, nx: number, ny: number, nz: number) => boolean): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const f = flatten(g);
  const posOff = f.names.slice(0, f.names.indexOf('position')).reduce((a, n) => a + f.sizes[f.names.indexOf(n)], 0);
  const inside: Float32Array[] = [], rest: Float32Array[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < f.count; t += 3) {
    const v = [0, 1, 2].map((k) => f.data.subarray((t + k) * f.stride, (t + k + 1) * f.stride));
    a.set(v[0][posOff], v[0][posOff + 1], v[0][posOff + 2]);
    b.set(v[1][posOff], v[1][posOff + 1], v[1][posOff + 2]);
    c.set(v[2][posOff], v[2][posOff + 1], v[2][posOff + 2]);
    const cx = (a.x + b.x + c.x) / 3, cy = (a.y + b.y + c.y) / 3, cz = (a.z + b.z + c.z) / 3;
    b.sub(a); c.sub(a);
    const n = b.cross(c);
    const len = n.length() || 1;
    if (!pick(cx, cy, cz, n.x / len, n.y / len, n.z / len)) { rest.push(...v); continue; }
    let cur: Poly = v;
    for (const p of planes) {
      if (!cur.length) break;
      const [i, o] = split(cur, p, posOff);
      fan(o, rest);
      cur = i;
    }
    fan(cur, inside);
  }
  return [build(f, inside), build(f, rest)];
}

/** Kopie mit umgedrehten Dreiecken und Normalen, entlang der alten Normalen nach innen versetzt */
export function innerShell(g: THREE.BufferGeometry, inset: number): THREE.BufferGeometry {
  const src = (g.index ? g.toNonIndexed() : g.clone());
  const p = src.attributes.position as THREE.BufferAttribute;
  if (!src.attributes.normal) src.computeVertexNormals();
  const n = src.attributes.normal as THREE.BufferAttribute;
  const pos = new Float32Array(p.count * 3), nor = new Float32Array(p.count * 3);
  for (let t = 0; t < p.count; t += 3) {
    for (let k = 0; k < 3; k++) {
      const s = t + (k === 0 ? 0 : 3 - k); // Reihenfolge 0,2,1
      const d = (t + k) * 3;
      pos[d] = p.getX(s) - n.getX(s) * inset; pos[d + 1] = p.getY(s) - n.getY(s) * inset; pos[d + 2] = p.getZ(s) - n.getZ(s) * inset;
      nor[d] = -n.getX(s); nor[d + 1] = -n.getY(s); nor[d + 2] = -n.getZ(s);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

export interface DoorParts {
  /** Teile der Tür je Rolle, relativ zum Scharnier */
  door: Record<string, THREE.BufferGeometry>;
  /** Zierteile, Fugen, Griff und Innenverkleidung als ein Netz mit Vertex-Farben (relativ zum Scharnier) */
  misc: THREE.BufferGeometry | null;
  /** Kabinenauskleidung (Modellkoordinaten) */
  lining: THREE.BufferGeometry | null;
  hinge: THREE.Vector3;
  /** Drehrichtung für "Tür auf" (Vorzeichen des Winkels um y) */
  openSign: number;
}

/**
 * Fahrertür (Seite +x) aus den Teilen schneiden. `parts` wird verändert: dort bleibt der Rest.
 * `shell` = Rollen, die zur Türhaut gehören (für die Innenverkleidung).
 */
export function cutDriverDoor(parts: Record<string, THREE.BufferGeometry | undefined>, L: DoorLayout, shell: string[]): DoorParts | null {
  const zA = Math.min(L.z1, L.doorRears[0]), zB = Math.max(L.z1, L.doorRears[0]);
  const planes: Plane[] = [
    { axis: 2, value: zA, above: true },
    { axis: 2, value: zB, above: false },
    { axis: 1, value: L.yBot, above: true },
    { axis: 0, value: L.hw * 0.25, above: true },
  ];
  // Seitenflächen (inkl. Fensterrahmen) – das Dach bleibt am Auto
  const pick = (cx: number, _cy: number, cz: number, nx: number, ny: number) =>
    cx > 0 && nx > 0.3 && ny < 0.8 && cz > zA - 0.1 && cz < zB + 0.1;
  const door: Record<string, THREE.BufferGeometry> = {};
  for (const role of Object.keys(parts)) {
    const g = parts[role];
    if (!g) continue;
    const [ins, rest] = cutRegion(g, planes, pick);
    if (!ins) continue;
    door[role] = ins;
    parts[role] = rest ?? new THREE.BufferGeometry();
    g.dispose();
  }
  const skin = shell.map((r) => door[r]).filter((g): g is THREE.BufferGeometry => !!g);
  if (!skin.length) return null;
  // Scharnier: äußerste Stelle an der Vorderkante
  const zH = L.z1;
  let hx = 0;
  for (const g of skin) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getZ(i) - zH) < 0.12) hx = Math.max(hx, p.getX(i));
  }
  const hinge = new THREE.Vector3(hx - 0.02, 0, zH);
  const toHinge = (g: THREE.BufferGeometry) => g.translate(-hinge.x, 0, -hinge.z);
  for (const g of Object.values(door)) toHinge(g);
  // die Türteile liegen schon relativ zum Scharnier
  const card = (innerShell(mergeGeometries(skin.map((g) => { const c = new THREE.BufferGeometry(); c.setAttribute('position', g.attributes.position); c.setAttribute('normal', g.attributes.normal); return c; }))!, 0.05));
  // Kabinenauskleidung: Blech zwischen Front- und Heckscheibe, umgedreht
  const zc0 = Math.min(L.zGlassFront, L.zGlassRear), zc1 = Math.max(L.zGlassFront, L.zGlassRear);
  const body = parts[shell[0]];
  let lining: THREE.BufferGeometry | null = null;
  if (body) {
    const [cab] = cutRegion(body, [{ axis: 2, value: zc0, above: true }, { axis: 2, value: zc1, above: false }, { axis: 1, value: L.yBot, above: true }], () => true);
    if (cab) {
      const c = new THREE.BufferGeometry();
      c.setAttribute('position', cab.attributes.position);
      c.setAttribute('normal', cab.attributes.normal);
      lining = innerShell(c, 0.04);
      cab.dispose();
    }
  }
  // Kleinteile (Zierleisten, Spiegel, Fugen, Griffe, Innenverkleidung) als ein Netz mit Vertex-Farben
  const tint = (g: THREE.BufferGeometry, hex: string | null) => {
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', g.attributes.position);
    if (!g.attributes.normal) g.computeVertexNormals();
    o.setAttribute('normal', g.attributes.normal);
    if (hex === null && g.attributes.color) o.setAttribute('color', g.attributes.color);
    else {
      const c = new THREE.Color(hex ?? '#ffffff');
      const n = g.attributes.position.count;
      const arr = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
      o.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    }
    return o;
  };
  const small: THREE.BufferGeometry[] = [];
  if (door.trim) small.push(tint(door.trim, '#141416'));
  if (door.grey) small.push(tint(door.grey, '#3a3c40'));
  if (door.details) small.push(tint(door.details, null));
  if (card) small.push(tint(card, '#2c2d31'));
  const misc = small.length ? mergeGeometries(small) : null;
  for (const r of ['trim', 'grey', 'details']) delete door[r];
  // Tür hinter dem Scharnier (in -sg-Richtung) soll nach außen (+x) schwenken
  return { door, misc, lining, hinge, openSign: -L.sg };
}
