// Feinheiten an den Auto-Modellen, direkt auf die (unterteilte) Karosserie gelegt:
// Türfugen, Motorhauben- und Kofferraumfugen, Türgriffe, Tankdeckel und Nummernschilder.
// Dazu die zusammengefassten Teile für weit entfernte Autos (eine Karosserie, ein Radsatz).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

interface Hit { p: THREE.Vector3; n: THREE.Vector3 }

/**
 * Schnelle Strahlen entlang einer Koordinatenachse gegen ein Dreiecksnetz
 * (Raster über die beiden anderen Achsen, damit nur wenige Dreiecke geprüft werden).
 */
export class AxisCaster {
  private pos: Float32Array;
  private grids: (Map<number, number[]> | null)[] = [null, null, null];
  private readonly cell = 0.08;

  constructor(geo: THREE.BufferGeometry) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    this.pos = new Float32Array((g.getAttribute('position') as THREE.BufferAttribute).array);
  }

  private dims(axis: 0 | 1 | 2): [number, number] {
    return axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
  }

  private key(a: number, b: number): number {
    return (Math.floor(a / this.cell) + 5000) * 10000 + (Math.floor(b / this.cell) + 5000);
  }

  private grid(axis: 0 | 1 | 2): Map<number, number[]> {
    let g = this.grids[axis];
    if (g) return g;
    g = new Map();
    const [u, v] = this.dims(axis);
    const p = this.pos;
    for (let t = 0; t < p.length; t += 9) {
      const a0 = Math.min(p[t + u], p[t + 3 + u], p[t + 6 + u]), a1 = Math.max(p[t + u], p[t + 3 + u], p[t + 6 + u]);
      const b0 = Math.min(p[t + v], p[t + 3 + v], p[t + 6 + v]), b1 = Math.max(p[t + v], p[t + 3 + v], p[t + 6 + v]);
      for (let a = Math.floor(a0 / this.cell); a <= Math.floor(a1 / this.cell); a++) {
        for (let b = Math.floor(b0 / this.cell); b <= Math.floor(b1 / this.cell); b++) {
          const k = (a + 5000) * 10000 + (b + 5000);
          let list = g.get(k);
          if (!list) g.set(k, (list = []));
          list.push(t);
        }
      }
    }
    this.grids[axis] = g;
    return g;
  }

  /** Strahl parallel zu `axis` durch (a, b) in den beiden anderen Achsen; von der +Seite oder −Seite kommend */
  cast(axis: 0 | 1 | 2, a: number, b: number, fromPositive: boolean): Hit | null {
    const list = this.grid(axis).get(this.key(a, b));
    if (!list) return null;
    const [u, v] = this.dims(axis);
    const p = this.pos;
    let best = fromPositive ? -Infinity : Infinity, bt = -1;
    for (const t of list) {
      const ax = p[t + u], ay = p[t + v], bx = p[t + 3 + u], by = p[t + 3 + v], cx = p[t + 6 + u], cy = p[t + 6 + v];
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      if (Math.abs(d) < 1e-12) continue;
      const l1 = ((by - cy) * (a - cx) + (cx - bx) * (b - cy)) / d;
      const l2 = ((cy - ay) * (a - cx) + (ax - cx) * (b - cy)) / d;
      const l3 = 1 - l1 - l2;
      if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
      const w = l1 * p[t + axis] + l2 * p[t + 3 + axis] + l3 * p[t + 6 + axis];
      if (fromPositive ? w > best : w < best) { best = w; bt = t; }
    }
    if (bt < 0) return null;
    const hp = new THREE.Vector3();
    hp.setComponent(axis, best);
    hp.setComponent(u, a);
    hp.setComponent(v, b);
    const A = new THREE.Vector3(p[bt], p[bt + 1], p[bt + 2]);
    const B = new THREE.Vector3(p[bt + 3], p[bt + 4], p[bt + 5]);
    const C = new THREE.Vector3(p[bt + 6], p[bt + 7], p[bt + 8]);
    const n = B.sub(A).cross(C.sub(A)).normalize();
    if ((n.getComponent(axis) > 0) !== fromPositive) n.negate();
    return { p: hp, n };
  }
}

/**
 * Verdeckte, nach oben zeigende Flächen unter der Karosserie entfernen (Wagenboden im Modell).
 * Nach dem Glätten wandert die gerundete Außenhaut leicht nach innen; die Kante des flachen Bodens
 * schaut dann stellenweise durch den Schweller und leuchtet im Himmelslicht als weiße Punktlinie.
 */
export function removeCoveredFloors(g: THREE.BufferGeometry, maxY: number): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const cast = new AxisCaster(src);
  const pos = src.getAttribute('position');
  const keep: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let removed = 0;
  for (let t = 0; t < pos.count; t += 3) {
    a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); c.fromBufferAttribute(pos, t + 2);
    const cy = (a.y + b.y + c.y) / 3;
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (n.y > 0.8 && cy < maxY) {
      const cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3;
      // von oben verdeckt, oder seitlich hinter der Außenhaut
      const top = cast.cast(1, cx, cz, true);
      const side = cast.cast(0, cy + 0.01, cz, cx > 0);
      const outer = Math.max(Math.abs(a.x), Math.abs(b.x), Math.abs(c.x));
      if ((top && top.p.y > cy + 0.05) || (side && Math.abs(side.p.x) > outer + 0.005)) { removed++; continue; }
    }
    keep.push(t);
  }
  if (!removed) return src;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const attr = src.getAttribute(name) as THREE.BufferAttribute;
    const s = attr.itemSize;
    const arr = new Float32Array(keep.length * 3 * s);
    let o = 0;
    for (const t of keep) for (let k = 0; k < 3; k++) for (let j = 0; j < s; j++) arr[o++] = attr.getComponent(t + k, j);
    out.setAttribute(name, new THREE.BufferAttribute(arr, s));
  }
  return out;
}

// ------------------------------------------------------------------ Geometrie-Helfer

function tinted(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  return geo;
}

/** An der x-Ebene spiegeln und die Dreiecks-Reihenfolge reparieren */
export function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = (g.index ? g.toNonIndexed() : g.clone()).scale(-1, 1, 1);
  for (const name of Object.keys(geo.attributes)) {
    const a = geo.getAttribute(name) as THREE.BufferAttribute;
    for (let t = 0; t < a.count; t += 3) {
      for (let c = 0; c < a.itemSize; c++) {
        const tmp = a.array[(t + 1) * a.itemSize + c];
        a.array[(t + 1) * a.itemSize + c] = a.array[(t + 2) * a.itemSize + c];
        a.array[(t + 2) * a.itemSize + c] = tmp;
      }
    }
  }
  return geo;
}

/** Band entlang einer Punktfolie auf der Oberfläche (für Fugen) */
function strip(hits: Hit[], width: number, lift: number): THREE.BufferGeometry | null {
  if (hits.length < 2) return null;
  const pos: number[] = [], nor: number[] = [];
  const side = new THREE.Vector3(), tan = new THREE.Vector3();
  const L: THREE.Vector3[] = [], R: THREE.Vector3[] = [];
  for (let i = 0; i < hits.length; i++) {
    const a = hits[Math.max(0, i - 1)].p, b = hits[Math.min(hits.length - 1, i + 1)].p;
    tan.subVectors(b, a).normalize();
    side.crossVectors(tan, hits[i].n).normalize().multiplyScalar(width / 2);
    const base = hits[i].p.clone().addScaledVector(hits[i].n, lift);
    L.push(base.clone().add(side));
    R.push(base.clone().sub(side));
  }
  for (let i = 0; i < hits.length - 1; i++) {
    const quad = [L[i], R[i], R[i + 1], L[i], R[i + 1], L[i + 1]];
    const n = hits[i].n;
    // Reihenfolge so, dass die Vorderseite nach außen zeigt
    const e1 = new THREE.Vector3().subVectors(quad[1], quad[0]), e2 = new THREE.Vector3().subVectors(quad[2], quad[0]);
    if (e1.cross(e2).dot(n) < 0) { [quad[1], quad[2]] = [quad[2], quad[1]]; [quad[4], quad[5]] = [quad[5], quad[4]]; }
    for (let k = 0; k < 6; k++) {
      pos.push(quad[k].x, quad[k].y, quad[k].z);
      const nn = k === 2 || k === 4 || k === 5 ? hits[i + 1].n : n;
      nor.push(nn.x, nn.y, nn.z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** Teil an einer Oberflächenstelle ausrichten: lokale x = Fahrzeug-Längsrichtung, z = Normale */
function onSurface(g: THREE.BufferGeometry, h: Hit, lift: number): THREE.BufferGeometry {
  const n = h.n.clone();
  const t = new THREE.Vector3(0, 0, 1).addScaledVector(n, -n.z).normalize();
  const u = new THREE.Vector3().crossVectors(n, t);
  const m = new THREE.Matrix4().makeBasis(t, u, n).setPosition(h.p.clone().addScaledVector(n, lift));
  return g.applyMatrix4(m);
}

// ------------------------------------------------------------------ Fugen, Griffe, Tankdeckel

export interface WheelInfo { center: THREE.Vector3; front: boolean; R: number }

const SEAM = new THREE.Color('#040404');
const HANDLE = new THREE.Color('#6d7177');

/**
 * Fugen und Anbauteile für eine Karosserie. `body` = sichtbares (unterteiltes) Blech,
 * `glass` = Scheiben (für Gürtellinie, Windschutzscheibe, Heckscheibe).
 */
/** Lage der Türen an einem Modell (Modellkoordinaten, vorne = sg-Richtung in z) */
export interface DoorLayout {
  sg: number;
  /** Radradius und Radmitte-Höhe */
  R: number;
  wcY: number;
  hw: number;
  belt: number;
  yBot: number;
  yTop: number;
  /** Vorderkante der vorderen Tür (Scharnier) */
  z1: number;
  /** Hinterkanten aller Türen (erste = Fahrertür) */
  doorRears: number[];
  zf: number;
  zr: number;
  zGlassFront: number;
  zGlassRear: number;
  bb: THREE.Box3;
}

export function doorLayout(body: THREE.BufferGeometry, glass: THREE.BufferGeometry | undefined, wheels: WheelInfo[], twoDoor: boolean): DoorLayout | null {
  const front = wheels.filter((w) => w.front), rear = wheels.filter((w) => !w.front);
  if (!front.length || !rear.length) return null;
  const zf = front.reduce((a, w) => a + w.center.z, 0) / front.length;
  const zr = rear.reduce((a, w) => a + w.center.z, 0) / rear.length;
  const sg = Math.sign(zf - zr) || 1; // +1: vorne ist +z
  const R = Math.max(...wheels.map((w) => w.R));
  const wcY = wheels[0].center.y;
  body.computeBoundingBox();
  const bb = body.boundingBox!.clone();
  const hw = (bb.max.x - bb.min.x) / 2;
  // Gürtellinie = Unterkante der Seitenscheiben
  let belt = wcY + R * 1.6;
  let zGlassFront = zf - sg * R, zGlassRear = zr + sg * R;
  if (glass) {
    const p = glass.getAttribute('position');
    let minY = Infinity, fz = -Infinity, rz = Infinity;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i) * sg;
      if (Math.abs(p.getX(i)) > hw * 0.55) minY = Math.min(minY, y);
      fz = Math.max(fz, z);
      rz = Math.min(rz, z);
    }
    if (minY < Infinity) belt = minY;
    zGlassFront = fz * sg;
    zGlassRear = rz * sg;
  }
  const yBot = wcY - R * 0.42, yTop = belt - 0.03;
  const z1 = zf - sg * (R + 0.2);
  let doorRears: number[];
  const z3 = zr + sg * (R + 0.14);
  if (twoDoor) doorRears = [Math.abs(z1 - z3) > 1.5 ? z1 - sg * 1.3 : z3];
  else {
    const B = z1 - sg * 1.05;
    doorRears = Math.abs(B - z3) < 0.6 ? [z3] : [B, z3];
  }
  return { sg, R, wcY, hw, belt, yBot, yTop, z1, doorRears, zf, zr, zGlassFront, zGlassRear, bb };
}

/**
 * Fugen und Anbauteile für eine Karosserie. `body` = sichtbares (unterteiltes) Blech,
 * `glass` = Scheiben (für Gürtellinie, Windschutzscheibe, Heckscheibe).
 */
export function bodyDetails(body: THREE.BufferGeometry, glass: THREE.BufferGeometry | undefined, wheels: WheelInfo[], twoDoor: boolean, hatch: boolean): THREE.BufferGeometry | null {
  const L = doorLayout(body, glass, wheels, twoDoor);
  if (!L) return null;
  const { sg, wcY, hw, belt, yBot, yTop, z1, doorRears, zr, zGlassFront, zGlassRear, bb } = L;
  const cast = new AxisCaster(body);
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry | null, c: THREE.Color) => { if (g) parts.push(tinted(g, c)); };
  const seamW = 0.011, lift = 0.0025;
  const line = (axis: 0 | 1 | 2, fromPos: boolean, pts: [number, number][]) => {
    let run: Hit[] = [];
    for (const [a, b] of pts) {
      const h = cast.cast(axis, a, b, fromPos);
      if (h) run.push(h);
      else { add(strip(run, seamW, lift), SEAM); run = []; }
    }
    add(strip(run, seamW, lift), SEAM);
  };
  const steps = (a: number, b: number, n: number) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * (i / n));

  for (const side of [1, -1]) {
    const fromPos = side > 0;
    // senkrechte Türfugen (vordere Kante, Mittelfuge, hintere Kante)
    for (const z of [z1, ...doorRears]) line(0, fromPos, steps(yBot, yTop, 12).map((y) => [y, z]));
    // untere Türkante entlang des Schwellers
    const zEnd = doorRears[doorRears.length - 1];
    line(0, fromPos, steps(z1, zEnd, 18).map((z) => [yBot, z]));
    // Türgriffe kurz vor der hinteren Kante jeder Tür
    for (const zr2 of doorRears) {
      const h = cast.cast(0, yTop - 0.1, zr2 + sg * 0.24, fromPos);
      if (h) {
        add(onSurface(new THREE.BoxGeometry(0.19, 0.032, 0.026), h, 0.012), HANDLE);
        add(onSurface(new THREE.BoxGeometry(0.22, 0.055, 0.004), h, 0.001), SEAM); // Griffmulde
      }
    }
    // Tankdeckel hinten rechts
    if (side < 0) {
      const h = cast.cast(0, yTop - 0.15, zr - sg * 0.32, fromPos);
      if (h) add(onSurface(new THREE.RingGeometry(0.074, 0.084, 24), h, lift), SEAM);
    }
  }
  // Motorhaube: Querfuge vor der Windschutzscheibe und zwei Längsfugen
  const zCowl = zGlassFront + sg * 0.07;
  const zNose = (sg > 0 ? bb.max.z : bb.min.z) - sg * 0.32;
  line(1, true, steps(-hw * 0.82, hw * 0.82, 16).map((x) => [x, zCowl]));
  for (const x of [-hw * 0.8, hw * 0.8]) line(1, true, steps(zCowl, zNose, 14).map((z) => [x, z]));
  // Kofferraumdeckel (Stufenheck) bzw. Heckklappe (Schrägheck/SUV)
  if (!hatch) {
    const zDeck = zGlassRear - sg * 0.06;
    const zTail = (sg > 0 ? bb.min.z : bb.max.z) + sg * 0.25;
    line(1, true, steps(-hw * 0.78, hw * 0.78, 14).map((x) => [x, zDeck]));
    for (const x of [-hw * 0.76, hw * 0.76]) line(1, true, steps(zDeck, zTail, 8).map((z) => [x, z]));
  } else {
    // Heckklappe: Fugen an beiden Seiten der Klappe (Strahl von hinten)
    const fromPos = sg < 0;
    for (const x of [-hw * 0.78, hw * 0.78]) line(2, fromPos, steps(wcY + 0.05, belt + 0.05, 10).map((y) => [x, y]));
    line(2, fromPos, steps(-hw * 0.78, hw * 0.78, 14).map((x) => [x, wcY + 0.05]));
  }
  if (!parts.length) return null;
  return mergeGeometries(parts);
}

// ------------------------------------------------------------------ Nummernschilder

const PLATE_W = 0.38, PLATE_H = 0.19;
const PLATE_COLS = 4, PLATE_ROWS = 8;
let plateAtlas: THREE.CanvasTexture | null = null;

function plateTexture(): THREE.CanvasTexture {
  if (plateAtlas) return plateAtlas;
  const cw = 256, ch = 128;
  const c = document.createElement('canvas');
  c.width = cw * PLATE_COLS;
  c.height = ch * PLATE_ROWS;
  const x = c.getContext('2d')!;
  const L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < PLATE_COLS * PLATE_ROWS; i++) {
    const ox = (i % PLATE_COLS) * cw, oy = Math.floor(i / PLATE_COLS) * ch;
    const g = x.createLinearGradient(0, oy, 0, oy + ch);
    g.addColorStop(0, '#fff6e6'); g.addColorStop(0.55, '#ffffff'); g.addColorStop(1, '#ffe4c8');
    x.fillStyle = g;
    x.fillRect(ox, oy, cw, ch);
    // Sonne mit Palme als Wahrzeichen im Hintergrund
    x.fillStyle = 'rgba(255,150,60,0.28)';
    x.beginPath(); x.arc(ox + cw / 2, oy + ch * 0.62, 36, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#1c2b5a'; x.lineWidth = 6;
    x.strokeRect(ox + 4, oy + 4, cw - 8, ch - 8);
    x.fillStyle = '#d2432e';
    x.font = 'bold 22px system-ui, sans-serif';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('SOLARA BAY', ox + cw / 2, oy + 22);
    const text = `${L[Math.floor(rnd() * L.length)]}${L[Math.floor(rnd() * L.length)]}${L[Math.floor(rnd() * L.length)]} ${Math.floor(rnd() * 9000 + 1000)}`;
    x.fillStyle = '#1c2b5a';
    x.font = 'bold 58px "Arial Narrow", system-ui, sans-serif';
    x.fillText(text, ox + cw / 2, oy + ch * 0.6);
    x.font = '15px system-ui, sans-serif';
    x.fillStyle = '#3c4a73';
    x.fillText('Sunshine Coast', ox + cw / 2, oy + ch - 16);
  }
  plateAtlas = new THREE.CanvasTexture(c);
  plateAtlas.colorSpace = THREE.SRGBColorSpace;
  plateAtlas.anisotropy = 4;
  return plateAtlas;
}

const plateMats = new Map<number, THREE.MeshStandardMaterial>();
/** Material mit einem der 32 Kennzeichen (gleiche Nummer = gleiches Material, Textur geteilt) */
export function plateMaterial(index: number): THREE.MeshStandardMaterial {
  const i = ((index % (PLATE_COLS * PLATE_ROWS)) + PLATE_COLS * PLATE_ROWS) % (PLATE_COLS * PLATE_ROWS);
  let m = plateMats.get(i);
  if (!m) {
    const t = plateTexture().clone();
    t.repeat.set(1 / PLATE_COLS, 1 / PLATE_ROWS);
    t.offset.set((i % PLATE_COLS) / PLATE_COLS, 1 - (Math.floor(i / PLATE_COLS) + 1) / PLATE_ROWS);
    m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.35, metalness: 0.25 });
    plateMats.set(i, m);
  }
  return m;
}

/**
 * Kennzeichen vorne und hinten: Höhe knapp über der Radmitte, per Strahl auf die Stoßfänger gesetzt.
 * Gibt das Schild (mit UV) und einen dunklen Halter zurück.
 */
export function plateGeometry(body: THREE.BufferGeometry, wheels: WheelInfo[]): { plate: THREE.BufferGeometry; holder: THREE.BufferGeometry } | null {
  if (!wheels.length) return null;
  const cast = new AxisCaster(body);
  const f = wheels.filter((w) => w.front), r = wheels.filter((w) => !w.front);
  const sg = f.length && r.length ? Math.sign(f[0].center.z - r[0].center.z) || 1 : 1;
  const wcY = wheels[0].center.y;
  const plates: THREE.BufferGeometry[] = [], holders: THREE.BufferGeometry[] = [];
  for (const end of [1, -1]) {
    const fromPos = end * sg > 0;
    // Stelle suchen, an der der Stoßfänger möglichst senkrecht ist
    let best: Hit | null = null;
    for (let y = wcY - 0.05; y < wcY + 0.45; y += 0.04) {
      const h = cast.cast(2, 0, y, fromPos);
      if (h && Math.abs(h.n.z) > 0.8 && (!best || Math.abs(h.n.z) > Math.abs(best.n.z) + 0.03)) best = h;
    }
    if (!best) continue;
    const n = best.n.clone();
    n.x = 0;
    n.normalize();
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
    const right = new THREE.Vector3().crossVectors(up, n);
    const m = new THREE.Matrix4().makeBasis(right, up, n).setPosition(best.p.clone().addScaledVector(n, 0.016));
    plates.push(new THREE.PlaneGeometry(PLATE_W, PLATE_H).applyMatrix4(m));
    const hm = new THREE.Matrix4().makeBasis(right, up, n).setPosition(best.p.clone().addScaledVector(n, 0.006));
    const hb = new THREE.BoxGeometry(PLATE_W + 0.03, PLATE_H + 0.03, 0.014).applyMatrix4(hm);
    holders.push(hb.index ? hb.toNonIndexed() : hb);
  }
  if (!plates.length) return null;
  const holder = mergeGeometries(holders.map((g) => { g.deleteAttribute('uv'); return g; }))!;
  return { plate: mergeGeometries(plates)!, holder };
}

// ------------------------------------------------------------------ Ferne Autos: zusammengefasst

/** Karosserie-Teile mit Vertex-Farben zu einem Netz (Material-Farbe = Lack, Weiß = lackiert) */
export function farBody(parts: [THREE.BufferGeometry, string | null][]): THREE.BufferGeometry | null {
  const list = parts.filter(([g]) => g && g.getAttribute('position')?.count).map(([g, c]) => tinted(g.clone(), c ? new THREE.Color(c) : new THREE.Color(1, 1, 1)));
  return list.length ? mergeGeometries(list) : null;
}

/** Alle vier Räder (einfach) als ein Netz, Felge hell, Reifen dunkel */
export function farWheels(list: { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry; center: THREE.Vector3; left: boolean }[]): THREE.BufferGeometry | null {
  const out: THREE.BufferGeometry[] = [];
  for (const w of list) {
    for (const [g, c] of [[w.tire, '#161616'], [w.rim, '#b9bcc2']] as const) {
      let geo = tinted(g.clone(), new THREE.Color(c));
      if (w.left) geo = mirrorX(geo);
      out.push(geo.translate(w.center.x, w.center.y, w.center.z));
    }
  }
  return out.length ? mergeGeometries(out) : null;
}

// ------------------------------------------------------------------ Anbauteile: Wischer, Antenne, Auspuff

const PIPE_IN = new THREE.Color('#050505');
const TRIM_ALU = new THREE.Color('#b9bbbf');

export interface AddOns {
  /** Wischer und Rohr-Innenseiten (Vertex-Farben, fürs Fugen-Material) */
  dark: THREE.BufferGeometry | null;
  /** Haifischflossen-Antenne (in Wagenfarbe) */
  fin: THREE.BufferGeometry | null;
  /** Auspuff-Endrohre (Chrom) */
  chrome: THREE.BufferGeometry | null;
  /** Scheibenwischer als eigenes Teil: je Ecke Drehpunkt (wPivot) und Drehachse (wAxis, Richtung nach oben wischend) */
  wipers: THREE.BufferGeometry | null;
}

/** Wischer-Teil vorbereiten: nur Lage und Normale, dazu Drehpunkt und -achse je Ecke */
function wiperPart(g: THREE.BufferGeometry, pivot: THREE.Vector3, axis: THREE.Vector3): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', src.getAttribute('position'));
  out.setAttribute('normal', src.getAttribute('normal'));
  const n = out.getAttribute('position').count;
  const pv = new Float32Array(n * 3), ax = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { pv.set([pivot.x, pivot.y, pivot.z], i * 3); ax.set([axis.x, axis.y, axis.z], i * 3); }
  out.setAttribute('wPivot', new THREE.BufferAttribute(pv, 3));
  out.setAttribute('wAxis', new THREE.BufferAttribute(ax, 3));
  return out;
}

function tubeAlong(pts: THREE.Vector3[], r: number, radial = 6): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts);
  return new THREE.TubeGeometry(curve, Math.max(4, pts.length * 3), r, radial, false);
}

/**
 * Anbauteile, die ein echtes Auto ausmachen und dem Low-Poly-Modell fehlen: zwei Scheibenwischer
 * (Wischblatt, Arm, Drehpunkt) unten auf der Windschutzscheibe, eine Antenne am hinteren Dachende
 * und verchromte Endrohre unter dem Heck. Alles wird per Strahl auf Blech und Scheibe gesetzt.
 */
export function carAddOns(body: THREE.BufferGeometry, glass: THREE.BufferGeometry | undefined, L: DoorLayout, opts: { fin: boolean; dual: boolean; rear?: THREE.BufferGeometry[] }): AddOns {
  const { sg, hw, wcY, R, zGlassFront, bb } = L;
  const cast = new AxisCaster(body);
  const dark: THREE.BufferGeometry[] = [];
  let fin: THREE.BufferGeometry | null = null;
  const chrome: THREE.BufferGeometry[] = [];
  const wiperParts: THREE.BufferGeometry[] = [];

  if (glass) {
    const gc = new AxisCaster(glass);
    // Unterkante der Windschutzscheibe an der Stelle x (von vorne nach hinten abtasten)
    const edge = (x: number): number | null => {
      for (let k = 0; k < 60; k++) {
        const z = zGlassFront - sg * k * 0.01;
        if (gc.cast(1, x, z, true)) return z;
      }
      return null;
    };
    const wipers: [number, number, number][] = [[-0.86, -0.08, -0.66], [0.0, 0.74, 0.14]];
    for (const [a, b, px] of wipers) {
      const pts: THREE.Vector3[] = [];
      const hitsN: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10, x = hw * (a + (b - a) * t);
        const e = edge(x);
        if (e === null) continue;
        const h = gc.cast(1, x, e - sg * (0.05 + 0.03 * t), true);
        if (!h) continue;
        pts.push(h.p.clone().addScaledVector(h.n, 0.011));
        hitsN.push(h.n);
      }
      if (pts.length < 4) continue;
      const blade = tubeAlong(pts, 0.0075, 6);
      // Arm: vom Drehpunkt auf dem Windlauf zur Mitte des Wischblatts, leicht darüber
      const ex = edge(hw * px);
      const pv = ex !== null ? cast.cast(1, hw * px, ex + sg * 0.035, true) : null;
      if (pv) {
        const mid = pts[Math.floor(pts.length / 2)].clone().addScaledVector(hitsN[Math.floor(pts.length / 2)], 0.012);
        const p0 = pv.p.clone().addScaledVector(pv.n, 0.022);
        const pm = p0.clone().lerp(mid, 0.5).addScaledVector(pv.n, 0.012);
        // Drehachse: mittlere Scheibennormale (so bleibt das Blatt beim Wischen auf dem Glas)
        const axis = new THREE.Vector3();
        for (const n of hitsN) axis.add(n);
        axis.normalize();
        // Richtung so wählen, dass die Blattspitze nach oben wandert
        const tip = pts[pts.length - 1].clone().sub(pv.p);
        const up = tip.clone().applyAxisAngle(axis, 0.2).y - tip.y;
        if (up < 0) axis.negate();
        const pivot = pv.p.clone();
        wiperParts.push(
          wiperPart(blade, pivot, axis),
          wiperPart(tubeAlong([p0, pm, mid], 0.0055, 5), pivot, axis),
          wiperPart(onSurface(new THREE.CylinderGeometry(0.017, 0.02, 0.026, 14).rotateX(Math.PI / 2).translate(0, 0, 0.011), pv, 0), pivot, axis),
        );
      } else {
        // kein Windlauf getroffen: Drehpunkt auf dem Blatt an der Stelle des Drehpunkts, Achse = Scheibennormale
        let k = 0;
        for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i].x - hw * px) < Math.abs(pts[k].x - hw * px)) k = i;
        const axis = new THREE.Vector3();
        for (const n of hitsN) axis.add(n);
        axis.normalize();
        const pivot = pts[k].clone();
        const far = Math.abs(pts[0].x - pivot.x) > Math.abs(pts[pts.length - 1].x - pivot.x) ? pts[0] : pts[pts.length - 1];
        const tip = far.clone().sub(pivot);
        if (tip.clone().applyAxisAngle(axis, 0.2).y - tip.y < 0) axis.negate();
        wiperParts.push(wiperPart(blade, pivot, axis));
      }
    }

    // Zierleiste in Alu-Optik unter den Seitenscheiben (läuft über die Türen und geht mit der Fahrertür auf)
    {
      const p = glass.getAttribute('position');
      let z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getX(i)) < hw * 0.6) continue;
        const y = p.getY(i);
        if (y > L.belt + 0.08) continue;
        z0 = Math.min(z0, p.getZ(i)); z1 = Math.max(z1, p.getZ(i));
      }
      if (z1 - z0 > 0.5) {
        for (const side of [1, -1]) {
          const hits: Hit[] = [];
          for (let i = 0; i <= 24; i++) {
            const z = z0 + 0.04 + (z1 - z0 - 0.08) * (i / 24);
            const h = cast.cast(0, L.belt - 0.012, z, side > 0);
            if (h && Math.abs(h.n.x) > 0.4) hits.push(h);
          }
          const g = strip(hits, 0.012, 0.003);
          if (g) dark.push(tinted(g, TRIM_ALU));
        }
      }
    }

    // Antenne: hinter dem höchsten Punkt der Heckscheibe auf dem Dach
    if (opts.fin) {
      const p = glass.getAttribute('position');
      const midZ = (L.zf + L.zr) / 2;
      let topY = -Infinity, topZ = 0;
      for (let i = 0; i < p.count; i++) {
        const z = p.getZ(i);
        if ((z - midZ) * sg > 0 || Math.abs(p.getX(i)) > hw * 0.3) continue;
        if (p.getY(i) > topY) { topY = p.getY(i); topZ = z; }
      }
      const h = topY > -Infinity ? cast.cast(1, 0, topZ + sg * 0.13, true) : null;
      if (h && h.n.y > 0.85) {
        const Lf = 0.17, H = 0.062;
        const s = new THREE.Shape();
        // Profil: vorne flach ansteigend, hinten steil (vorne = +x lokal = Fahrtrichtung)
        const f = sg;
        s.moveTo(-f * Lf / 2, 0);
        s.lineTo(f * Lf / 2, 0);
        s.quadraticCurveTo(f * Lf * 0.05, H * 0.55, -f * Lf * 0.3, H);
        s.quadraticCurveTo(-f * Lf * 0.42, H * 0.96, -f * Lf * 0.46, H * 0.6);
        s.lineTo(-f * Lf / 2, 0);
        const g = new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.007, bevelSegments: 3, curveSegments: 10 });
        g.translate(0, 0, -0.009).rotateX(Math.PI / 2);
        // lokale Achsen: x = Fahrzeug-z, z = Normale (onSurface); Extrusion liegt jetzt in y
        g.deleteAttribute('uv');
        fin = onSurface(g, h, -0.004);
        // onSurface richtet lokal x an +z aus – das Profil ist bereits mit sg gespiegelt
        fin.computeVertexNormals();
      }
    }
  }

  // Spiegelglas in den Außenspiegeln: Gehäuse von hinten anpeilen (nur dort, wo seitlich neben der Tür
  // nichts anderes im Weg ist), Glas knapp hinter die Rückseite setzen
  for (const side of [1, -1]) {
    const hits: THREE.Vector3[] = [];
    for (let x = hw * 0.72; x <= hw; x += 0.01) {
      for (let y = L.belt - 0.08; y <= L.belt + 0.3; y += 0.01) {
        const h = cast.cast(2, side * x, y, sg < 0);
        if (!h) continue;
        const dz = (h.p.z - zGlassFront) * sg;
        if (dz < -0.7 || dz > 0.35 || h.n.z * -sg < 0.55) continue;
        hits.push(h.p);
      }
    }
    if (hits.length < 6) continue;
    // nur die Spalten des eigentlichen Gehäuses (der dünne Spiegelarm hat viel weniger Treffer)
    const cols = new Map<number, number>();
    for (const p of hits) { const k = Math.round(p.x * 100); cols.set(k, (cols.get(k) ?? 0) + 1); }
    const top = Math.max(...cols.values());
    const shell = hits.filter((p) => (cols.get(Math.round(p.x * 100)) ?? 0) >= top * 0.6);
    const box = new THREE.Box3().setFromPoints(shell);
    const w = box.max.x - box.min.x, hgt = box.max.y - box.min.y;
    if (w < 0.06 || hgt < 0.04 || w > 0.35 || hgt > 0.25) continue;
    const zBack = sg > 0 ? box.min.z : box.max.z;
    const gw = w * 0.82, gh = hgt * 0.78, rr = Math.min(gw, gh) * 0.3;
    const sh = new THREE.Shape();
    sh.moveTo(-gw / 2 + rr, -gh / 2); sh.lineTo(gw / 2 - rr, -gh / 2); sh.quadraticCurveTo(gw / 2, -gh / 2, gw / 2, -gh / 2 + rr);
    sh.lineTo(gw / 2, gh / 2 - rr); sh.quadraticCurveTo(gw / 2, gh / 2, gw / 2 - rr, gh / 2);
    sh.lineTo(-gw / 2 + rr, gh / 2); sh.quadraticCurveTo(-gw / 2, gh / 2, -gw / 2, gh / 2 - rr);
    sh.lineTo(-gw / 2, -gh / 2 + rr); sh.quadraticCurveTo(-gw / 2, -gh / 2, -gw / 2 + rr, -gh / 2);
    const g = new THREE.ShapeGeometry(sh, 6);
    if (sg > 0) g.rotateY(Math.PI);
    const ctr = box.getCenter(new THREE.Vector3());
    g.translate(ctr.x, ctr.y, zBack - sg * 0.004);
    g.deleteAttribute('uv');
    chrome.push(g);
  }

  // Embleme vorne und hinten (eigenes Zeichen: Oval mit Schwinge), auf die Blechfläche in der Mitte gesetzt
  {
    const bw = R * 0.3, bh = bw * 0.52;
    const badge = (front: boolean) => {
      const fromPos = front ? sg > 0 : sg < 0;
      const dir = front ? sg : -sg;
      let best: { y: number; z: number } | null = null;
      const y0 = front ? wcY + R * 0.35 : L.belt - 0.2, y1 = front ? L.belt + 0.05 : L.belt + 0.06;
      for (let y = y1; y >= y0; y -= 0.01) {
        const h = cast.cast(2, 0, y, fromPos);
        if (!h || h.n.z * dir < (front ? 0.55 : 0.75)) continue;
        // eine Stelle mit wenig Krümmung: Nachbarn links/rechts gleich weit vorne
        const l = cast.cast(2, -bw * 0.6, y, fromPos), r = cast.cast(2, bw * 0.6, y, fromPos);
        const tol = front ? 0.035 : 0.02;
        if (!l || !r || Math.abs(l.p.z - h.p.z) > tol || Math.abs(r.p.z - h.p.z) > tol) continue;
        best = { y, z: Math.max(h.p.z * dir, l.p.z * dir, r.p.z * dir) * dir };
        break;
      }
      if (!best) return;
      const parts: THREE.BufferGeometry[] = [];
      const ring = new THREE.TorusGeometry(1, 0.075, 6, 32).scale(bw / 2, bh / 2, bw * 0.05);
      const back = new THREE.CircleGeometry(1, 32).scale(bw / 2 * 0.95, bh / 2 * 0.95, 1).translate(0, 0, -0.002);
      const wing = new THREE.Shape();
      wing.moveTo(-0.42, -0.08); wing.quadraticCurveTo(0, 0.5, 0.42, -0.08); wing.quadraticCurveTo(0, 0.22, -0.42, -0.08);
      const wg = new THREE.ExtrudeGeometry(wing, { depth: 0.06, bevelEnabled: false, curveSegments: 10 }).scale(bw, bw, bw * 0.05);
      const bar = new THREE.BoxGeometry(0.06, 0.38, 0.06).scale(bw, bw, bw * 0.05).translate(0, -bw * 0.06, 0);
      for (const g of [ring, wg, bar]) { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); parts.push(n); }
      const place = (g: THREE.BufferGeometry) => { if (dir < 0) g.rotateY(Math.PI); g.translate(0, best!.y, best!.z + dir * 0.004); return g; };
      for (const g of parts) chrome.push(place(g));
      dark.push(tinted(place(back), PIPE_IN));
    };
    badge(true); badge(false);
  }

  // Endrohre: unter der Heckschürze, leicht überstehend
  const rearZ = sg > 0 ? bb.min.z : bb.max.z;
  const xs = opts.dual ? [-hw * 0.52, hw * 0.52] : [-hw * 0.55];
  const r = opts.dual ? 0.036 : 0.03;
  // Heck inklusive schwarzer Schürze und Einsätze
  const rearCast = opts.rear?.length ? new AxisCaster(mergeGeometries([body, ...opts.rear].map((g) => {
    const c = new THREE.BufferGeometry();
    c.setAttribute('position', (g.index ? g.toNonIndexed() : g).getAttribute('position'));
    return c;
  }))!) : cast;
  for (const x of xs) {
    // Unterkante der Heckschürze: von unten nach oben die erste Höhe, an der das Heck ganz hinten liegt
    let bottom: { y: number; z: number } | null = null;
    for (let y = 0.1; y < wcY + R * 0.8; y += 0.012) {
      const h = rearCast.cast(2, x, y, sg < 0);
      if (h && Math.abs(h.p.z - rearZ) < 0.22) { bottom = { y, z: h.p.z }; break; }
    }
    if (!bottom) continue;
    const y = Math.max(0.14, bottom.y - r * 0.2);
    const zEnd = bottom.z - sg * 0.035, len = 0.26;
    const tube = new THREE.CylinderGeometry(r, r, len, 22, 1, true).rotateX(Math.PI / 2).translate(x, y, zEnd + sg * len / 2);
    const lip = new THREE.TorusGeometry(r, 0.0035, 6, 22).translate(x, y, zEnd);
    for (const g of [tube, lip]) { g.deleteAttribute('uv'); chrome.push(g); }
    const inner = new THREE.CircleGeometry(r * 0.96, 18).translate(0, 0, 0);
    if (sg > 0) inner.rotateY(Math.PI);
    inner.translate(x, y, zEnd + sg * 0.05);
    dark.push(tinted(inner, PIPE_IN));
  }
  return {
    dark: dark.length ? mergeGeometries(dark) : null,
    fin,
    chrome: chrome.length ? mergeGeometries(chrome.map((g) => g.index ? g.toNonIndexed() : g)) : null,
    wipers: wiperParts.length ? mergeGeometries(wiperParts) : null,
  };
}
