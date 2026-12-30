import * as THREE from 'three';
import { HUB_COLOR, hash32, RARITY_BY_ID, type HubPiece } from '@strike/shared';
import type { Cell, Ink } from './hubInk';
import { FRAMED, PIC_ASPECT, WINDOW_FIGURES, WINDOW_GUNS, WINDOW_Z } from './hubShow';
import type { Col, PlaceKit, PlaceMat } from './placeKit';

/**
 * Bauten der Basis nach `map.hub.pieces`, in denselben Maßen wie die Kollision. Jede Funktion baut in Ortskoordinaten:
 * Ursprung unten mittig, Vorderseite +z, x nach rechts (vom Besucher aus gesehen).
 */

export const WHITE = 0xf1efe9,
  SHELL = 0xe4e2dc,
  GRAPH = 0x2b3138,
  DARK = 0x171b20,
  WARM = 0xffc383,
  SIGNAL = 0xff6a1a,
  CYAN = 0x19d3ff;
const PI = Math.PI;
export const rnd = (i: number, k = 0) => (hash32(i, k, 0x3b1d) % 100000) / 100000;
type P3 = [number, number, number];

/** Fläche mit einem Feld aus dem Schriftbogen (leuchtend), Mitte x/y */
export interface InkQuad {
  cell: Cell;
  m: THREE.Matrix4;
  w: number;
  h: number;
  color: Col;
  k: number;
}

export interface Ctx {
  k: PlaceKit;
  ink: Ink;
  quads: InkQuad[];
  detail: number;
  /** Lage des gerade gebauten Stücks */
  at: THREE.Matrix4;
}

const rgb = (c: Col): [number, number, number] => (typeof c === 'number' ? (new THREE.Color(c).toArray() as [number, number, number]) : [c[0], c[1], c[2]]);

/** Schriftzug, Höhe der Zeile `h` in m; gibt die Breite zurück */
export function label(c: Ctx, s: string, x: number, y: number, z: number, h: number, color: Col = 0xffffff, k = 1.6, o: { yaw?: number; align?: -1 | 0 | 1; px?: number; weight?: number; tilt?: number } = {}): number {
  const t = c.ink.text(s, o.px ?? 88, { weight: o.weight });
  const w = h * t.aspect;
  const yaw = o.yaw ?? 0,
    off = ((o.align ?? 0) * w) / 2;
  quad(c, t.cell, x - off * Math.cos(yaw), y, z + off * Math.sin(yaw), w, h, color, k, yaw, o.tilt ?? 0);
  return w;
}
export function quad(c: Ctx, cell: Cell, x: number, y: number, z: number, w: number, h: number, color: Col = 0xffffff, k = 1.4, yaw = 0, tilt = 0) {
  const m = c.at.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')));
  c.quads.push({ cell, m, w, h, color: rgb(color), k });
}

const glow = (c: Ctx, x: number, y: number, z: number, w: number, h: number, d: number, color: Col, k = 1.6) => c.k.box('glow', x, y, z, w, h, d, color, k);

/** Kastenprofil mit gebrochenen Kanten entlang einer Linie; `side` = waagerechte Querrichtung */
export function loft(path: THREE.Vector3[], w: number[], t: number[], side: THREE.Vector3, bevel = 0.18): THREE.BufferGeometry {
  const n = path.length,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const ring = (i: number): THREE.Vector3[] => {
    const T = path[Math.min(n - 1, i + 1)].clone().sub(path[Math.max(0, i - 1)]).normalize(),
      B = side.clone().addScaledVector(T, -side.dot(T)).normalize(),
      N = T.clone().cross(B),
      a = w[i] / 2,
      b = t[i] / 2,
      e = Math.min(a, b) * bevel * 2;
    return [[a, b - e], [a - e, b], [-a + e, b], [-a, b - e], [-a, -b + e], [-a + e, -b], [a - e, -b], [a, -b + e]].map(([u, v]) => path[i].clone().addScaledVector(B, u).addScaledVector(N, v));
  };
  const rings = path.map((_, i) => ring(i));
  let len = 0;
  const run = path.map((p, i) => (len += i ? p.distanceTo(path[i - 1]) : 0));
  for (let f = 0; f < 8; f++) {
    const g = (f + 1) % 8,
      base = pos.length / 3;
    for (let i = 0; i < n; i++) {
      const A = rings[i][f],
        B = rings[i][g];
      pos.push(A.x, A.y, A.z, B.x, B.y, B.z);
      const q = A.distanceTo(B);
      uv.push(0, run[i] / 2, q / 2, run[i] / 2);
      if (i < n - 1) {
        const o = base + i * 2;
        idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      }
    }
  }
  for (const i of [0, n - 1]) {
    const base = pos.length / 3;
    for (const p of rings[i]) pos.push(p.x, p.y, p.z), uv.push(p.x / 2, p.z / 2);
    for (let f = 1; f < 7; f++) idx.push(...(i ? [base, base + f + 1, base + f] : [base, base + f, base + f + 1]));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // Umlaufsinn nach außen drehen
  g.computeVertexNormals();
  const nr = g.getAttribute('normal'),
    p0 = rings[0].reduce((a, q) => a.add(q), new THREE.Vector3()).multiplyScalar(1 / 8);
  const probe = new THREE.Vector3(pos[0], pos[1], pos[2]).sub(p0);
  if (probe.x * nr.getX(0) + probe.y * nr.getY(0) + probe.z * nr.getZ(0) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}
const curve = (pts: P3[], n: number) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))).getPoints(n);
const X = new THREE.Vector3(1, 0, 0);

/** Verkleidete Wand: Platten mit offenen Fugen vor dunklem Grund. x0…x1, y0…y1, Vorderkante bei z */
export function cladding(c: Ctx, mat: PlaceMat, x0: number, x1: number, y0: number, y1: number, z: number, o: { w?: number; h?: number; color?: Col; gap?: number; depth?: number; shade?: number; seed?: number } = {}) {
  const W = x1 - x0,
    H = y1 - y0,
    nx = Math.max(1, Math.round(W / (o.w ?? 2.4))),
    ny = Math.max(1, Math.round(H / (o.h ?? 1.6))),
    gap = o.gap ?? 0.025,
    d = o.depth ?? 0.06;
  c.k.box('plain', (x0 + x1) / 2, y0, z - d - 0.02, W, H, 0.04, 0x14171a);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = 1 - (o.shade ?? 0.07) * rnd(i + j * 31, 3 + (o.seed ?? 0));
      c.k.box(mat, x0 + ((i + 0.5) * W) / nx, y0 + (j * H) / ny + gap / 2, z - d / 2, W / nx - gap, H / ny - gap, d, o.color ?? SHELL, k);
    }
}

/** Rahmen eines Tors mit gebrochenen oberen Ecken, innen eine Lichtlinie */
function portal(c: Ctx, w: number, h: number, t: number, d: number, color: Col, shell: Col = GRAPH) {
  const cut = Math.min(0.9, w * 0.13);
  const outline = (e: number, y0 = 0): THREE.Vector2[] => {
    const a = w / 2 + e,
      q = cut + e * 0.42;
    return [new THREE.Vector2(-a, y0), new THREE.Vector2(-a, h + e - q), new THREE.Vector2(-a + q, h + e), new THREE.Vector2(a - q, h + e), new THREE.Vector2(a, h + e - q), new THREE.Vector2(a, y0)];
  };
  const band = (e0: number, e1: number) => new THREE.Shape([...outline(e1), ...outline(e0).reverse()]);
  c.k.slab('blech', band(0.03, t), 0, 0, -d / 2, d, shell);
  c.k.slab('blech', band(t, t + 0.05), 0, 0, -d / 2 + 0.06, d - 0.12, shell, 0.55);
  c.k.slab('glow', band(0, 0.035), 0, 0, -d / 2 + 0.05, d - 0.1, color, 2.1);
  c.k.slab('glow', band(t * 0.45, t * 0.45 + 0.025), 0, 0, d / 2 - 0.004, 0.012, color, 1.5);
}

// ------------------------------------------------------------------ einzelne Bauteile

type Build = (c: Ctx, p: HubPiece) => void;

const rail: Build = (c, p) => {
  const L = p.size!.x,
    n = Math.max(1, Math.round(L / 1.9)),
    s = L / n;
  for (let i = 0; i <= n; i++) {
    const x = -L / 2 + i * s + (i === 0 ? 0.04 : i === n ? -0.04 : 0);
    c.k.box('chrome', x, 0, 0, 0.045, 1.03, 0.075, 0xb9bfc4);
    c.k.box('metal_dark', x, 0, 0, 0.12, 0.02, 0.14, 0x9a9da0);
  }
  for (let i = 0; i < n; i++) c.k.box('glass', -L / 2 + (i + 0.5) * s, 0.09, 0, s - 0.1, 0.84, 0.02, 0xd8f0f0);
  c.k.cyl('oak', 0, 1.05, 0, 0.036, 0.036, L, 0xffffff, 1, 10, 'x');
  c.k.box('glow', 0, 1.004, 0, L - 0.02, 0.012, 0.03, WARM, 1.25);
};

const mast: Build = (c, p) => {
  const h = p.size!.y;
  c.k.lathe('blech', 0, 0, 0, [[0.24, 0], [0.24, 0.06], [0.17, 0.2], [0.155, h * 0.55], [0.17, h - 0.4], [0.3, h - 0.06], [0.3, h]], WHITE, 1, 20);
  c.k.cyl('glow', 0, h - 0.5, 0, 0.18, 0.18, 0.05, WARM, 1.6, 20);
};

const halo: Build = (c, p) => {
  const { x: R, y: H, z: r } = p.size!;
  // Beckenrand: rund, innen abgesetzt, außen eine Lichtfuge
  c.k.lathe('terrazzo', 0, 0, 0, [[R - 0.06, 0.05], [R, 0.09], [R, 0.37], [R - 0.05, 0.45], [R - 0.65, 0.45], [R - 0.7, 0.41], [R - 0.7, 0]], 0xffffff, 1.06, 112);
  c.k.lathe('glow', 0, 0, 0, [[R - 0.05, 0.005], [R - 0.03, 0.045]], SIGNAL, 1.5, 112);
  c.k.lathe('glow', 0, 0, 0, [[R - 0.705, 0.335], [R - 0.705, 0.36]], CYAN, 1.6, 112);
  // Beckenboden: dunkle Fliesen, darin Scheinwerfer
  c.k.add('kachel', new THREE.CircleGeometry(R - 0.7, 72).rotateX(-PI / 2).translate(0, 0.02, 0), 0x1c5a66, 0.8);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * PI * 2 + PI / 12;
    c.k.cyl('glow', Math.cos(a) * 6.6, 0.03, Math.sin(a) * 6.6, 0.16, 0.16, 0.03, i % 2 ? 0x66e0ff : 0xffb27a, 1.8, 14);
  }
  // Wasserfläche mit Schaum am Fuß des Vorhangs
  {
    const g = new THREE.RingGeometry(0.01, R - 0.7, 120, 30).rotateX(-PI / 2).toNonIndexed(),
      q = g.getAttribute('position'),
      col = new Float32Array(q.count * 3);
    for (let i = 0; i < q.count; i++) {
      const x = q.getX(i),
        z = q.getZ(i),
        d = Math.abs(Math.hypot(x, z) - (r - 0.55)),
        open = Math.abs(Math.atan2(Math.abs(x), z) - PI / 2) < 0.92 ? 1 : 0.06; // Vorhang nur im Osten und Westen
      col.set([open * Math.exp(-((d / 0.42) ** 2)), Math.min(1, d / 8), 0], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    c.k.add('pool', g.translate(0, 0.3, 0));
  }
  // Wasservorhang in zwei Bögen: nach Norden und Süden bleibt der Blick durch den Ring frei
  for (const s of [0, PI])
    for (let l = 0; l < 2; l++) {
      const rr = r - 0.6 + l * 0.09,
        seg = 40,
        arc = 1.84,
        g = new THREE.CylinderGeometry(rr, rr + 0.02, H - 0.55, seg, 14, true, PI / 2 + s - arc / 2, arc).toNonIndexed(),
        q = g.getAttribute('position'),
        uv = g.getAttribute('uv') as THREE.BufferAttribute,
        col = new Float32Array(q.count * 3);
      for (let i = 0; i < q.count; i++) {
        const u = uv.getX(i),
          down = 1 - uv.getY(i);
        col.set([u, l, down], i * 3);
        uv.setXY(i, u * arc * rr + s * 3, down * (H - 0.55));
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      c.k.add('fall', g.translate(0, 0.3 + (H - 0.55) / 2, 0));
    }
  // Ring: flacher Reif, innen und unten Licht
  const prof: [number, number][] = [];
  for (let i = 0; i <= 28; i++) {
    const a = (i / 28) * PI * 2,
      s = Math.sin(a),
      q = Math.cos(a);
    prof.push([r + Math.sign(q) * Math.pow(Math.abs(q), 0.7) * 0.82, H + Math.sign(s) * Math.pow(Math.abs(s), 0.8) * 0.4]);
  }
  c.k.lathe('blech', 0, 0, 0, prof, WHITE, 1.08, 120);
  c.k.lathe('glow', 0, 0, 0, [[r - 0.825, H - 0.1], [r - 0.845, H], [r - 0.825, H + 0.1]].map((q) => q as [number, number]).reverse(), 0xffa45c, 2.6, 120);
  c.k.lathe('glow', 0, 0, 0, [[r - 0.3, H - 0.405], [r + 0.3, H - 0.405]], WARM, 2.2, 120);
  c.k.lathe('glow', 0, 0, 0, [[r + 0.826, H - 0.03], [r + 0.826, H + 0.03]], CYAN, 1.8, 120);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * PI * 2;
    c.k.add('plain', new THREE.TorusGeometry(0.62, 0.02, 4, 24).scale(1.33, 0.66, 1).rotateY(-a).translate(Math.cos(a) * r, H, Math.sin(a) * r), 0x3a4046);
  }
  // vier geschwungene Arme
  for (let i = 0; i < 4; i++) {
    const a = PI / 4 + (i * PI) / 2,
      cx = Math.cos(a),
      cz = Math.sin(a);
    const pts = curve([[10, 0, 0], [10.25, 2.4, 0], [10.05, 5.4, 0], [8.95, 8.1, 0], [7.2, 9.35, 0], [r + 0.55, H + 0.05, 0]], 28);
    const w = pts.map((_, j) => 1.12 - 0.72 * Math.pow(j / 28, 0.8)),
      t = pts.map((_, j) => 1.12 - 0.84 * Math.pow(j / 28, 0.6));
    const turn = new THREE.Matrix4().makeRotationY(-a);
    c.k.add('blech', loft(pts, w, t, new THREE.Vector3(0, 0, 1), 0.2).applyMatrix4(turn), WHITE, 1.05);
    // Lichtader auf der Außenseite
    const vein = pts.slice(1, 26).map((q, j) => {
      const T = pts[Math.min(28, j + 2)].clone().sub(pts[j]).normalize();
      return q.clone().add(new THREE.Vector3(T.y, -T.x, 0).multiplyScalar(t[j + 1] / 2 + 0.004));
    });
    c.k.add('glow', loft(vein, vein.map(() => 0.07), vein.map(() => 0.02), new THREE.Vector3(0, 0, 1)).applyMatrix4(turn), SIGNAL, 2);
    c.k.cyl('metal_dark', cx * 10, 0, cz * 10, 0.86, 0.8, 0.14, 0x8d9296, 1, 28);
    c.k.cyl('glow', cx * 10, 0.142, cz * 10, 0.79, 0.79, 0.012, SIGNAL, 1.2, 28);
  }
  // Einlagen im Pflaster: Ringe und Strahlen
  for (const [a, b, col, k] of [[8.75, 9.0, 0x4a4e52, 1], [11.6, 12.4, 0x5b5f63, 1], [12.5, 12.58, 0xc9b38a, 1]] as const) c.k.add('gloss', new THREE.RingGeometry(a, b, 112).rotateX(-PI / 2).translate(0, 0.006, 0), col, k);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * PI * 2 + PI / 16;
    c.k.add('gloss', new THREE.PlaneGeometry(1.9, 0.06).rotateX(-PI / 2).translate(13.7, 0.006, 0).rotateY(-a), 0x5b5f63);
  }
};

const arena: Build = (c, p) => {
  const { x: W, y: H } = p.size!;
  const col = p.color!;
  // Sockel und Verkleidung links und rechts des Tors
  for (const s of [-1, 1]) {
    const x0 = s > 0 ? 5.2 : -W / 2,
      x1 = s > 0 ? W / 2 : -5.2;
    cladding(c, 'blech', x0, x1, 0.5, H, 0.06, { w: 2.08, h: 2.25, color: GRAPH, shade: 0.16, seed: s });
    c.k.box('concrete_dark', (x0 + x1) / 2, 0, 0.06, x1 - x0, 0.5, 0.22, 0xb8b8b8);
    glow(c, (x0 + x1) / 2, 0.5, 0.1, x1 - x0, 0.03, 0.06, col, 1.6);
    // Seitenwände
    c.k.place(p.pos.x + s * (W / 2 + 0.02), p.pos.y, p.pos.z - 5, (s * PI) / 2);
    cladding(c, 'blech', -5, 5, 0, H, 0.04, { w: 2, h: 2.25, color: GRAPH, shade: 0.16 });
    c.k.place(p.pos.x, p.pos.y, p.pos.z, p.yaw);
  }
  // Pfeiler: weiße Klingen, die sich über das Dach hinaus nach vorn neigen
  for (const s of [-1, 1])
    for (const [i, x] of [7.4, 11.4, 15.4, 19.4, 23.4].entries()) {
      const pts = curve([[0, 0, 3.4], [0, 5, 3.42], [0, 10, 3.5], [0, 14.2, 4.1], [0, 17.6 - i * 0.5, 6.1]], 22);
      const g = loft(pts, pts.map((_, j) => 0.7 - 0.36 * (j / 22)), pts.map((_, j) => 1.6 - 1.1 * Math.pow(j / 22, 1.6)), X, 0.14);
      c.k.add('blech', g.translate(s * x, 0, 0), WHITE, 1.06);
      const line = pts.slice(1, 22).map((q, j) => {
        const T = pts[Math.min(22, j + 2)].clone().sub(pts[j]).normalize();
        return q.clone().add(new THREE.Vector3(0, -T.z, T.y).multiplyScalar(0.8 - 0.55 * Math.pow((j + 1) / 22, 1.6) + 0.006));
      });
      c.k.add('glow', loft(line, line.map(() => 0.08), line.map(() => 0.02), X).translate(s * x, 0, 0), col, 2.1);
      c.k.box('metal_dark', s * x, 0, 3.4, 0.9, 0.12, 1.8, 0x9a9da0);
      // Strahler an der Wand dahinter
      glow(c, s * (x + 2), 0.55, 0.3, 0.5, 0.05, 0.16, WARM, 2.4);
    }
  // Gang zum Tor: Laibung mit Lichtbändern
  for (const s of [-1, 1]) {
    c.k.box('blech', s * 5.14, 0, -1.25, 0.12, 8.4, 2.6, GRAPH, 0.8);
    for (const y of [0.05, 8.2]) glow(c, s * 5.05, y, -1.2, 0.05, 0.06, 2.4, col, 1.8);
  }
  c.k.box('blech', 0, 8.3, -1.25, 10.4, 0.1, 2.6, GRAPH, 0.8);
  for (let i = 0; i < 5; i++) glow(c, 0, 8.27, -0.3 - i * 0.48, 9.6, 0.03, 0.1, i % 2 ? WARM : col, 1.8);
  // Rahmen der großen Anzeige
  c.k.box('blech', 0, 8.5, 0.16, 11.4, 0.2, 0.6, DARK);
  c.k.box('blech', 0, 13.55, 0.16, 11.4, 0.2, 0.6, DARK);
  for (const s of [-1, 1]) c.k.box('blech', s * 5.65, 8.5, 0.16, 0.16, 5.2, 0.6, DARK);
  // Dach: geschwungene Schale über die ganze Breite, vorn eine Lichtkante
  {
    const n = 44,
      pts: THREE.Vector3[] = [],
      w: number[] = [],
      t: number[] = [];
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1;
      pts.push(new THREE.Vector3(u * 29.5, H + 2.5 - u * u * 2.6, 0.2 - 0.6 * u * u));
      w.push(17 - 7 * u * u);
      t.push(0.55 - 0.3 * Math.abs(u));
    }
    c.k.add('blech', loft(pts, w, t, new THREE.Vector3(0, 0, 1), 0.3), WHITE, 1.04);
    const edge = pts.map((q, i) => q.clone().add(new THREE.Vector3(0, -0.02, w[i] / 2 + 0.01)));
    c.k.add('glow', loft(edge, edge.map(() => 0.03), edge.map(() => 0.1), new THREE.Vector3(0, 0, 1)), 0xffa45c, 2.4);
    // Unterseite: warme Lamellen
    for (let i = 1; i < 28; i++) {
      const u = (i / 28) * 2 - 1;
      c.k.box('larch', u * 28.6, H + 2.5 - u * u * 2.6 - 0.62, 4.1, 0.09, 0.32, 7.6 - 3 * u * u, 0xd9a878);
    }
    // Verglasung zwischen Wand und Dach
    c.k.box('glass', 0, H, -0.4, W - 1, 1.9, 0.05, 0xffd9b0);
    for (let i = 0; i <= 26; i++) c.k.box('blech', -W / 2 + 0.6 + (i * (W - 1.2)) / 26, H, -0.4, 0.07, 2.2 - 0.0028 * (W / 2 - (i * W) / 26) ** 2, 0.1, WHITE);
    glow(c, 0, H + 0.02, -1.1, W - 1.4, 0.06, 0.2, WARM, 2.2);
  }
  // Schüssel dahinter: steht auf eigenem Fundament im Wasser
  {
    const cz = -31,
      sx = 1.62,
      seg = 72;
    const tier = (mat: PlaceMat, pts: [number, number][], color: Col, k = 1) => {
      const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
      c.k.add(mat, g.scale(sx, 1, 1).translate(0, 0, cz), color, k);
    };
    tier('concrete_dark', [[20.4, -9], [20.4, 0.4]], 0xa8a8a6);
    tier('blech', [[19.6, 0.4], [20.6, 7], [22.6, 14.5], [23.4, 19.4], [23.1, 20], [16.4, 21.6], [15.2, 21.2], [15.4, 20.4]], SHELL);
    tier('glow', [[23.42, 18.6], [23.5, 18.9]], 0xffa45c, 2.4);
    tier('glow', [[20.66, 7.0], [20.72, 7.2]], col, 1.8);
    tier('glow', [[15.2, 20.6], [15.18, 21]], 0xffe0b8, 2.6);
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * PI * 2;
      if (Math.sin(a) > 0.86) continue;
      const pts = [[19.7, 0], [20.75, 7], [22.75, 14.5], [23.6, 19.6]].map(([r, y]) => new THREE.Vector3(Math.cos(a) * r * sx, y, Math.sin(a) * r + cz));
      const side = new THREE.Vector3(-Math.sin(a) * sx, 0, Math.cos(a)).normalize();
      c.k.add('blech', loft(new THREE.CatmullRomCurve3(pts).getPoints(8), Array(9).fill(0.34), Array(9).fill(0.7), side), i % 4 ? WHITE : GRAPH);
    }
    // Flutlichtmasten
    for (const a of [0.35, 2.79, 3.9, 5.5]) {
      const x = Math.cos(a) * 24.5 * sx,
        z = Math.sin(a) * 24.5 + cz;
      c.k.cyl('blech', x, -6, z, 0.6, 0.34, 37, WHITE, 1, 12);
      const yaw = Math.atan2(-x, cz - z);
      const rack = new THREE.BoxGeometry(5.4, 2.6, 0.4).rotateX(0.34).rotateY(yaw).translate(x, 31.6, z);
      c.k.add('blech', rack, DARK);
      for (let q = 0; q < 12; q++) c.k.add('glow', new THREE.BoxGeometry(0.9, 0.8, 0.06).translate(((q % 6) - 2.5) * 0.88, q < 6 ? 0.6 : -0.6, 0.22).rotateX(0.34).rotateY(yaw).translate(x, 31.6, z), 0xfff0d8, 3);
    }
  }
  // Treppe: Wangen mit Lichtband, Stufenkanten leuchten
  for (const s of [-1, 1]) {
    c.k.box('terrazzo', s * 12.6, 0.3, 17, 1.26, 0.06, 6.1, 0xffffff);
    glow(c, s * 11.96, -0.2, 17, 0.02, 0.05, 5.9, WARM, 1.6);
    glow(c, s * 13.24, -2.9, 17, 0.02, 0.05, 5.9, col, 1.6);
  }
  for (let i = 0; i < 10; i++) c.k.box('metal_dark', 0, -2.7 + i * 0.3 + 0.001, 19.96 - i * 0.6, 23.9, 0.006, 0.05, 0xc0c4c8);
};

const gate: Build = (c, p) => {
  const { x: w, y: h, z: d } = p.size!;
  const big = w > 8;
  portal(c, w, h, big ? 0.4 : 0.3, d, p.color!, GRAPH);
  if (p.color === HUB_COLOR.unranked) {
    // Namensschild über dem Tor
    c.k.box('blech', 0, h + 0.32, d / 2 + 0.04, w + 0.2, 0.62, 0.12, DARK);
    glow(c, 0, h + 0.31, d / 2 + 0.06, w + 0.1, 0.03, 0.1, p.color!, 2);
  }
  // Schwelle mit Riffelblech und Licht
  c.k.box('metal_dark', 0, 0, 0.1, w + 0.3, 0.025, d + 0.5, 0xa8abae);
  glow(c, 0, 0.026, d / 2 + 0.24, w, 0.008, 0.05, p.color!, 1.6);
  // Lichtringe in der Laibung führen den Blick zum Feld
  for (let i = 1; i < 3; i++) for (const s of [-1, 1]) glow(c, s * (w / 2 - 0.02), 0.03, d / 2 - (i * d) / 3, 0.02, h - 0.9, 0.04, p.color!, 1.3);
};
/** Umriss der Torfläche für das Kraftfeld */
export function gateField(w: number, h: number): THREE.BufferGeometry {
  const q = Math.min(0.9, w * 0.13),
    a = w / 2;
  const g = new THREE.ShapeGeometry(new THREE.Shape([[-a, 0.03], [a, 0.03], [a, h - q], [a - q, h], [-a + q, h], [-a, h - q]].map(([x, y]) => new THREE.Vector2(x, y))));
  const uv = g.getAttribute('uv') as THREE.BufferAttribute,
    s = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, s.getX(i) / w + 0.5, s.getY(i) / h);
  return g;
}

const terminal: Build = (c, p) => {
  const { x: W, z: D } = p.size!;
  const back = -9.0; // Rückwand 8 m hinter der Mitte (Welt x 58,4)
  // Rückwand: helle Platten, darüber die Anzeigetafel
  cladding(c, 'blech', -W / 2 + 0.5, W / 2 - 0.9, 5.05, 7.5, back + 1.12, { w: 2.4, h: 1.22, color: SHELL });
  for (let i = 0; i <= 5; i++) {
    const x = -18.55 + i * 7.3;
    if (i < 6) cladding(c, 'blech', x + 0.02, x + 2.0, 0, 5.05, back + 1.12, { w: 2, h: 1.7, color: SHELL });
  }
  // Dach: weiße Bögen, dazwischen Glas, außen eine Traufe mit Licht
  const ribs = 14;
  for (let i = 0; i <= ribs; i++) {
    const x = -W / 2 + 0.3 + (i * (W - 0.6)) / ribs;
    const pts = curve([[x, 7.2, back + 0.6], [x, 8.35, -5.4], [x, 8.72, 0], [x, 8.62, 6], [x, 8.3, 9.9]], 16);
    c.k.add('blech', loft(pts, pts.map(() => 0.16), pts.map((_, j) => 0.52 - 0.3 * (j / 16)), X), WHITE, 1.05);
    if (i < ribs) glow(c, x + (W - 0.6) / ribs / 2, 8.5, 0, 0.05, 0.03, 13, 0xe8f2ff, 1.2);
  }
  for (const z of [-6, -2, 2, 6]) c.k.box('blech', 0, 8.62, z, W - 0.4, 0.1, 0.1, WHITE);
  c.k.box('glass', 0, 8.86, 0.2, W, 0.03, D, 0xcfe8f4);
  c.k.box('blech', 0, 8.06, 9.8, W, 0.62, 0.34, WHITE, 1.05);
  glow(c, 0, 8.04, 9.8, W - 0.2, 0.03, 0.2, HUB_COLOR.unranked, 2);
  glow(c, 0, 8.69, 9.8, W, 0.02, 0.1, WARM, 1.6);
  for (const s of [-1, 1]) c.k.box('blech', s * (W / 2 - 0.1), 8.06, 0.2, 0.2, 0.6, D - 0.6, WHITE);
  label(c, 'TERMINAL', 0, 9.62, 9.86, 1.5, 0xf2f8ff, 2, { px: 150 });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) c.k.box('metal_dark', s * 0.7 + s * i * 0.9, 8.68, 9.7, 0.05, 0.42, 0.05, 0x8d9296);
  // Stützen: gabeln sich unter dem Dach
  for (const wz of [-20, -8.6, 2.8, 14]) {
    const x = wz + 3.5,
      z = 6.65;
    c.k.add('blech', loft(curve([[x, 0, z], [x, 3, z], [x, 6, z]], 8), Array(9).fill(0.52), Array(9).fill(0.52), X, 0.24), WHITE, 1.05);
    c.k.box('metal_dark', x, 0, z, 0.86, 0.1, 0.86, 0x9a9da0);
    glow(c, x, 5.7, z, 0.56, 0.05, 0.56, HUB_COLOR.unranked, 1.8);
    for (const [dx, dz] of [[-2.6, -3], [2.6, -3], [-2.6, 2.4], [2.6, 2.4]]) {
      const b = curve([[x, 5.6, z], [x + dx * 0.25, 7, z + dz * 0.25], [x + dx, 8.55, z + dz]], 10);
      c.k.add('blech', loft(b, b.map((_, j) => 0.42 - 0.026 * j), b.map((_, j) => 0.42 - 0.026 * j), X, 0.24), WHITE, 1.05);
    }
  }
  // Auskunftstresen (Welt x 48,4…50,6, z −3,6…0)
  {
    const x = 1.7,
      z = 1;
    c.k.box('oak', x, 0.12, z, 3.6, 0.86, 2.2, 0xe8d2b0);
    c.k.box('blech', x, 0, z, 3.4, 0.12, 2, DARK);
    c.k.box('gloss', x, 0.98, z, 3.7, 0.12, 2.3, 0xf6f6f4);
    glow(c, x, 0.09, z + 1.0, 3.5, 0.025, 0.05, HUB_COLOR.unranked, 2);
    for (let i = 0; i < 17; i++) c.k.box('oak', x - 1.7 + i * 0.2125, 0.14, z + 1.12, 0.05, 0.82, 0.05, 0xc79a66);
    // drei Bildschirme auf dem Tresen
    for (const i of [-1, 0, 1]) {
      c.k.box('blech', x + i * 1.12, 1.1, z + 0.5, 0.94, 0.56, 0.04, DARK, 1, [-0.18, 0, 0]);
      c.k.cyl('chrome', x + i * 1.12, 1.08, z + 0.4, 0.04, 0.04, 0.2, 0xb9bfc4);
    }
    label(c, 'AUSWAHL', x - 1.12, 1.44, z + 0.6, 0.15, 0x8fdcff, 1.7, { tilt: -0.18, px: 60 });
    label(c, 'KARTEN', x, 1.44, z + 0.6, 0.15, 0xffffff, 1.7, { tilt: -0.18, px: 60 });
    label(c, 'MODI', x + 1.12, 1.44, z + 0.6, 0.15, 0xffb27c, 1.7, { tilt: -0.18, px: 60 });
  }
  // Leitstreifen von der Halle zu den Toren
  for (let i = 0; i < 5; i++) {
    const x = -18.4 + i * 7.3 + 3.5;
    for (const s of [-1, 1]) c.k.box('gloss', x + s * 1.9, 0.001, -1.4, 0.08, 0.006, 8.4, 0x3f454b);
    for (let q = 0; q < 4; q++)
      for (const s of [-1, 1]) c.k.box('gloss', x + s * 0.34, 0.002, 1.6 - q * 1.9, 0.98, 0.006, 0.16, 0x3f454b, 1, [0, s * 0.72, 0]);
  }
};

const quarantine: Build = (c, p) => {
  const { x: W, y: H } = p.size!;
  const G = p.color!;
  // Welt z = −Ortskoordinate x − 6
  const doors = [11, 0, -11];
  const blocks: [number, number][] = [[13.7, 18], [2.7, 8.3], [-8.3, -2.7], [-18, -13.7]];
  for (const [a, b] of blocks) {
    cladding(c, 'concrete', a, b, 0, H, 0.05, { w: 2.2, h: 2.66, color: 0xa9aca6, gap: 0.05, depth: 0.08, shade: 0.2, seed: a });
    // Warnstreifen am Fuß
    const n = Math.round((b - a) / 0.42);
    for (let i = 0; i < n; i++) c.k.box('blech', a + ((i + 0.5) * (b - a)) / n, 0.32, 0.075, 0.2, 0.42, 0.012, i % 2 ? 0xe8b21c : 0x1c1e1f, 1, [0, 0, -0.5]);
  }
  for (const x of doors) {
    cladding(c, 'blech', x - 2.7, x + 2.7, 5, H, 0.02, { w: 1.8, h: 1.5, color: 0x596058, shade: 0.24, seed: x });
    // Laibung
    for (const s of [-1, 1]) {
      c.k.box('concrete_dark', x + s * 2.68, 0, -1.6, 0.06, 5, 3.2, 0x9a9d98);
      for (let i = 0; i < 3; i++) glow(c, x + s * 2.63, 0.5, -0.4 - i * 0.55, 0.03, 4, 0.05, G, 1.4 - i * 0.2);
      // Pfosten mit Drehleuchte
      c.k.box('blech', x + s * 3.05, 0, 0.3, 0.42, 5.4, 0.5, 0x2e332e);
      c.k.cyl('blech', x + s * 3.05, 5.4, 0.3, 0.2, 0.2, 0.1, DARK);
      c.k.cyl('glow', x + s * 3.05, 5.5, 0.3, 0.14, 0.14, 0.24, 0xffa01e, 2.4, 14);
      for (let i = 0; i < 5; i++) glow(c, x + s * 3.05, 0.6 + i * 0.9, 0.56, 0.22, 0.5, 0.02, G, 0.9);
    }
    c.k.box('blech', x, 5.15, 0.36, 6.5, 0.5, 0.62, 0x2e332e);
    for (let i = 0; i < 6; i++) glow(c, x - 2.1 + i * 0.84, 5.12, 0.36, 0.5, 0.03, 0.4, 0xd8ffcf, 1.8);
    c.k.box('metal_dark', x, 0.005, 0.7, 5.2, 0.02, 1.6, 0x787c78);
  }
  // Mauerkrone mit Bandstacheldraht
  c.k.box('concrete', 0, H, -1.4, W, 0.3, 3.4, 0xb8bab4);
  {
    const pts: THREE.Vector3[] = [],
      turns = Math.round(W * 1.7);
    for (let i = 0; i <= turns * 9; i++) {
      const a = (i / 9) * PI * 2;
      pts.push(new THREE.Vector3(-W / 2 + (i / (turns * 9)) * W, H + 0.72 + Math.sin(a) * 0.36, 0 + Math.cos(a) * 0.36));
    }
    c.k.tube('chrome', pts, 0.014, 0x9aa0a4, turns * 9, 3);
    for (let i = 0; i <= 12; i++) c.k.box('metal_dark', -W / 2 + 0.2 + (i * (W - 0.4)) / 12, H + 0.3, 0, 0.05, 0.9, 0.05, 0x6b7074);
  }
  // Schriftzug und Zeichen: Warnung vor Ansteckung als eigenes Dreiklang-Zeichen
  for (const [x, i] of [[5.5, 0], [-5.5, 1]] as const) {
    label(c, 'QUARANTÄNE', x, 6.7, 0.08, 0.86, 0xeaffe0, 1.5, { px: 120 });
    label(c, i ? 'ZUTRITT NUR IM TEAM' : 'ZOMBIE ESCAPE', x, 5.86, 0.08, 0.42, G, 1.5, { px: 72 });
    for (let k = 0; k < 3; k++) {
      const a = PI / 2 + (k * PI * 2) / 3;
      c.k.add('glow', new THREE.TorusGeometry(0.4, 0.075, 6, 26, 4.9).rotateZ(a - 2.45).translate(x + Math.cos(a) * 0.46, 3.7 + Math.sin(a) * 0.46, 0.1), G, 1.5);
    }
    c.k.add('glow', new THREE.TorusGeometry(0.3, 0.05, 6, 30).translate(x, 3.7, 0.1), G, 1.5);
    c.k.add('blech', new THREE.CircleGeometry(1.35, 6).rotateZ(PI / 6).translate(x, 3.7, 0.062), DARK);
  }
  // Rohre und Kabeltrassen
  for (const x of [15.8, -15.8]) {
    c.k.cyl('blech', x, 0, 0.3, 0.2, 0.2, H, 0x7d8a5a, 1, 14);
    for (const y of [1.6, 4.4, 7]) c.k.cyl('metal_dark', x, y, 0.3, 0.26, 0.26, 0.12, 0x8d9296, 1, 14);
    c.k.box('blech', x + 0.9, 1.1, 0.16, 0.8, 1.2, 0.24, 0x59625a);
    glow(c, x + 0.9, 2.0, 0.29, 0.4, 0.05, 0.01, G, 1.8);
  }
  // Wachturm auf der Mauer
  {
    const x = -15.8,
      z = -1.6;
    c.k.box('blech', x, H + 0.3, z, 2.8, 1.05, 2.8, 0x59625a);
    for (const [a, b] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) c.k.box('blech', x + a, H + 1.3, z + b, 0.12, 1.5, 0.12, 0x2e332e);
    c.k.box('glass', x, H + 1.35, z, 2.6, 1.35, 2.6, 0xd8ffcf);
    c.k.box('blech', x, H + 2.8, z, 3.4, 0.16, 3.4, 0x2e332e);
    glow(c, x, H + 2.76, z, 2.4, 0.04, 2.4, 0xd8ffcf, 1.4);
    c.k.cyl('blech', x + 0.9, H + 2.96, z + 1.1, 0.22, 0.28, 0.4, 0x2e332e, 1, 14, 'z');
    c.k.cyl('glow', x + 0.9, H + 2.96, z + 1.32, 0.25, 0.25, 0.03, 0xf4fff0, 3.2, 14, 'z');
  }
};

const range: Build = (c, p) => {
  const { x: W, y: H } = p.size!;
  const Y = p.color!;
  for (const [a, b] of [[-14, -10.4], [-5.6, -2.4], [2.4, 5.6], [10.4, 14]]) {
    cladding(c, 'concrete', a, b, 0, H, 0.06, { w: 1.7, h: 2.13, color: 0xc4c1b8, gap: 0.04, depth: 0.08, shade: 0.12, seed: a });
    c.k.box('blech', (a + b) / 2, 0, 0.09, b - a, 0.5, 0.02, 0x23272b);
    glow(c, (a + b) / 2, 0.5, 0.1, b - a, 0.03, 0.02, Y, 1.7);
  }
  for (const x of [-8, 0, 8]) {
    cladding(c, 'blech', x - 2.4, x + 2.4, 4.2, H, 0.03, { w: 1.6, h: 2.2, color: 0x33383d, seed: x });
    for (const s of [-1, 1]) c.k.box('concrete_dark', x + s * 2.38, 0, -1.4, 0.06, 4.2, 2.8, 0xa0a09c);
  }
  // Vordach aus Stahl mit gelber Kante
  c.k.box('blech', 0, H, 0.6, W + 0.6, 0.24, 2.6, 0x23272b);
  c.k.box('blech', 0, H - 0.02, 1.92, W + 0.6, 0.34, 0.06, 0xf0b91e);
  for (let i = 0; i < 9; i++) glow(c, -12 + i * 3, H - 0.03, 1, 1.4, 0.03, 0.12, 0xfff0c8, 2);
  label(c, 'PROVING GROUNDS', 0, H + 0.86, 1.7, 1.15, 0xfff3cf, 1.9, { px: 130 });
  for (let i = -6; i <= 6; i++) c.k.box('metal_dark', i * 1.05, H + 0.2, 1.6, 0.05, 0.4, 0.05, 0x8d9296);
  // Zielscheiben an den Pfeilern
  for (const x of [-4, 4]) {
    for (const [r, col] of [[0.62, 0xf4f0e4], [0.44, 0x24282c], [0.26, 0xf0b91e], [0.1, 0xd8321e]] as const) c.k.cyl('blech', x, 2.7, 0.1 + (0.62 - r) * 0.05, r, r, 0.03, col, 1, 32, 'z');
  }
  // Munitionskisten und Schutzwand neben den Eingängen
  for (const [x, z, a] of [[-12.6, 1.1, 0.12], [12.7, 1, -0.2]] as const) {
    c.k.box('blech', x, 0, z, 1.1, 0.5, 0.6, 0x5a6142, 1, [0, a, 0]);
    c.k.box('blech', x + 0.05, 0.5, z, 0.9, 0.42, 0.55, 0x6a7150, 1, [0, a + 0.3, 0]);
    c.k.box('chrome', x, 0.36, z + 0.32, 0.2, 0.05, 0.03, 0x9aa0a4);
  }
};

/** Tor zur Bohrinsel: zwei Bohrturm-Stiele mit Fachwerk, Laufsteg, Warnleuchten und Rettungsring */
const rigGate: Build = (c, p) => {
  const { x: W, y: H, z: D } = p.size!,
    C = p.color!,
    Y = 0xe9a91c,
    st = 0x4a5257;
  const beam = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: number, col: Col = Y) => {
    const d = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0),
      n = d.length();
    const g = new THREE.BoxGeometry(t, n, t).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    c.k.add('blech', g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), col);
  };
  for (const s of [-1, 1]) {
    const x0 = s * (W / 2 - 1),
      x1 = s * (W / 2),
      z0 = -D / 2 + 0.06,
      z1 = D / 2 - 0.06;
    for (const x of [x0 + s * 0.07, x1 - s * 0.07]) for (const z of [z0, z1]) c.k.box('blech', x, 0, z, 0.14, H, 0.14, Y);
    for (let y = 0.1; y < H - 0.5; y += 1.02) {
      const u = y + 1.02;
      for (const z of [z0, z1]) {
        beam(x0, y, z, x1, u, z, 0.07);
        beam(x1, y, z, x0, u, z, 0.07);
        beam(x0, u, z, x1, u, z, 0.08);
      }
      beam(x1 - s * 0.07, y, z0, x1 - s * 0.07, u, z1, 0.07);
    }
    c.k.box('metal_dark', s * (W / 2 - 0.5), 0, 0, 1.24, 0.1, D + 0.24, 0x8f9498);
    for (const x of [x0, x1]) for (const z of [z0, z1]) c.k.cyl('chrome', x, 0.1, z, 0.035, 0.035, 0.05, 0xb4babe, 1, 8);
    // Warnleuchte oben, Sturmlampe in Kopfhöhe
    c.k.cyl('metal_dark', s * (W / 2 - 0.5), H, 0, 0.17, 0.17, 0.1, 0x6d7478, 1, 20);
    c.k.cyl('glow', s * (W / 2 - 0.5), H + 0.1, 0, 0.13, 0.11, 0.24, C, 2.6, 20);
    c.k.box('blech', x0 + s * 0.16, 2.5, z1 + 0.12, 0.2, 0.05, 0.2, st);
    c.k.cyl('glow', x0 + s * 0.16, 2.22, z1 + 0.12, 0.07, 0.07, 0.26, WARM, 2, 14);
    c.k.cyl('metal_dark', x0 + s * 0.16, 2.12, z1 + 0.12, 0.09, 0.09, 0.09, 0x3c4246, 1, 14);
  }
  // Querträger als Gitterbalken, davor das Schild mit Warnstreifen
  for (const z of [-D / 2 + 0.08, D / 2 - 0.08]) {
    for (const y of [H - 1.62, H - 0.1]) c.k.box('blech', 0, y, z, W - 1.9, 0.12, 0.12, Y);
    for (let i = 0; i < 6; i++) beam(-2.3 + i * 0.77, H - 1.55, z, -1.53 + i * 0.77, H - 0.05, z, 0.07);
  }
  c.k.box('blech', 0, H - 1.42, D / 2 + 0.05, 4.7, 1.2, 0.08, 0x15191c);
  for (const y of [H - 1.42, H - 0.3]) for (let i = 0; i < 16; i++) c.k.box('blech', -2.2 + i * 0.2933, y, D / 2 + 0.095, 0.147, 0.08, 0.012, i % 2 ? 0x15191c : Y);
  label(c, 'LETZTE SCHICHT', 0, H - 0.72, D / 2 + 0.103, 0.42, 0xffe3d8, 1.9, { px: 88 });
  label(c, 'BOHRINSEL BLACKTIDE', 0, H - 1.13, D / 2 + 0.103, 0.18, C, 1.7, { px: 48 });
  // Laufsteg mit Geländer oben auf dem Träger
  c.k.box('metal_dark', 0, H, 0, W, 0.05, D - 0.1, 0x7d8488);
  for (const z of [-D / 2 + 0.1, D / 2 - 0.1]) {
    for (const y of [0.55, 1.05]) c.k.box('blech', 0, H + y, z, W - 0.1, 0.045, 0.045, Y);
    for (let i = 0; i <= 5; i++) c.k.box('blech', -W / 2 + 0.05 + (i * (W - 0.1)) / 5, H, z, 0.045, 1.08, 0.045, Y);
  }
  // Rettungsring
  const ring = new THREE.TorusGeometry(0.31, 0.085, 14, 40);
  c.k.add('blech', ring.translate(-(W / 2 - 0.5), 1.55, D / 2 + 0.05), 0xf2efe6);
  for (let i = 0; i < 4; i++) {
    const a = (i * PI) / 2 + 0.4;
    c.k.add('blech', new THREE.TorusGeometry(0.31, 0.089, 14, 8, 0.5).rotateZ(a).translate(-(W / 2 - 0.5), 1.55, D / 2 + 0.05), 0xd8321e);
  }
};

const fame: Build = (c, p) => {
  const { x: W, y: H } = p.size!;
  // Rückwand aus dunklem Holz mit Messingfugen
  const z = -2.55;
  c.k.box('plain', 0, 0, z - 0.06, W, H, 0.06, 0x120f0c);
  const n = 14;
  for (let i = 0; i < n; i++) c.k.box('oak', -W / 2 + ((i + 0.5) * W) / n, 0, z - 0.01, W / n - 0.04, H, 0.06, 0x8a5a34, 1 - 0.1 * rnd(i));
  for (let i = 1; i < n; i++) c.k.box('chrome', -W / 2 + (i * W) / n, 0, z - 0.02, 0.03, H, 0.03, 0xe0b45e);
  // Säulen: kanneliert, mit Messingringen
  for (const wx of [-52.6, -46, -39.6, -33.2, -27.2]) {
    const x = wx + 40,
      sh = new THREE.Shape(),
      N = 20 * 4;
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * PI * 2,
        r = 0.36 - 0.026 * Math.abs(Math.sin(a * 10));
      if (i) sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else sh.moveTo(r, 0);
    }
    const g = new THREE.ExtrudeGeometry(sh, { depth: 5.5, bevelEnabled: false }).rotateX(-PI / 2).translate(x, 0.4, 3);
    c.k.add('terrazzo', g, 0xffffff, 1.05);
    c.k.box('terrazzo', x, 0, 3, 0.96, 0.28, 0.96, 0xffffff);
    c.k.cyl('chrome', x, 0.28, 3, 0.44, 0.4, 0.14, 0xe0b45e, 1, 32);
    c.k.cyl('chrome', x, 5.86, 3, 0.4, 0.48, 0.16, 0xe0b45e, 1, 32);
    c.k.box('terrazzo', x, 6.02, 3, 1.04, 0.38, 1.04, 0xffffff);
    c.k.cyl('glow', x, 0.42, 3, 0.405, 0.405, 0.03, WARM, 1.5, 32);
  }
  // Gebälk und Dach
  c.k.box('terrazzo', 0, 6.4, 0.55, W + 1, 0.75, 6.4, 0xffffff, 1.04);
  c.k.box('terrazzo', 0, 7.15, 0.55, W + 1.5, 0.16, 6.9, 0xffffff, 1.04);
  c.k.box('chrome', 0, 6.44, 3.77, W + 1, 0.05, 0.02, 0xe0b45e);
  glow(c, 0, 6.38, 2.2, W, 0.03, 0.12, WARM, 2);
  glow(c, 0, 6.38, -2.2, W, 0.03, 0.12, WARM, 2);
  label(c, 'RUHMESHALLE', 0, 6.79, 3.79, 0.52, 0xffe2a8, 1.7, { px: 88 });
  // Kassettendecke
  for (let i = 0; i <= 18; i++) c.k.box('larch', -W / 2 + (i * W) / 18, 6.24, 0.4, 0.12, 0.16, 5.8, 0xc99a68);
  // Pokale auf Sockeln zwischen den Tafeln
  for (const x of [6.8, 0.4, -6]) {
    c.k.box('terrazzo', x, 0, z + 0.62, 0.62, 1.1, 0.62, 0xffffff);
    glow(c, x, 1.1, z + 0.62, 0.56, 0.012, 0.56, WARM, 1.6);
    c.k.lathe('chrome', x, 1.12, z + 0.62, [[0.16, 0], [0.16, 0.05], [0.04, 0.1], [0.035, 0.24], [0.12, 0.32], [0.2, 0.46], [0.22, 0.66], [0.2, 0.67], [0.17, 0.5], [0.02, 0.36]], 0xf0c260, 1.1, 28);
    for (const s of [-1, 1]) c.k.add('chrome', new THREE.TorusGeometry(0.1, 0.016, 6, 16, PI).rotateZ((-s * PI) / 2).translate(x + s * 0.2, 1.62, z + 0.62), 0xf0c260, 1.1);
  }
};

const board: Build = (c, p) => {
  const { x: w, y: h, z: d } = p.size!;
  if (p.text === 'info') {
    c.k.box('blech', 0, 0, 0, w, h, d * 0.6, GRAPH);
    c.k.box('metal_dark', 0, 0, 0, w + 0.2, 0.08, d + 0.2, 0x9a9da0);
    glow(c, 0, 0.08, 0, w + 0.02, 0.03, d * 0.62, CYAN, 1.8);
    glow(c, 0, h, 0, w, 0.03, d * 0.6, CYAN, 1.8);
    return;
  }
  c.k.box('terrazzo', 0, -0.35, 0.55, 4.4, 0.35, 1.4, 0xffffff, 1.04);
  glow(c, 0, -0.33, 1.255, 4.3, 0.03, 0.02, WARM, 1.6);
  c.k.box('chrome', 0, 0.28, 0.02, w - 0.3, h - 0.55, 0.12, 0xd9ab58);
  c.k.box('blech', 0, 0.33, 0.06, w - 0.4, h - 0.65, 0.12, DARK);
};

const arsenal: Build = (c, p) => {
  const { x: W, y: AR, z: D } = p.size!;
  const F = D / 2,
    A = p.color!;
  const CE = AR - 0.4;
  // Stirn: dunkles Band mit Schriftzug, darüber Holzkante der Terrasse
  c.k.box('blech', 0, 3.4, F - 0.18, W, 1.2, 0.48, GRAPH);
  c.k.box('larch', 0, AR - 0.06, F - 0.05, W, 0.1, 0.5, 0xd9a878);
  glow(c, 0, 3.38, F - 0.12, W - 0.8, 0.03, 0.2, A, 2);
  label(c, 'ARSENAL', 0, 4.02, F + 0.075, 0.82, 0xffffff, 1.9, { px: 140 });
  for (const [x, t] of [[-8, 'WAFFENKAMMER'], [8, 'ATELIER']] as const) label(c, t, x, 4.02, F + 0.075, 0.4, A, 1.7, { px: 72 });
  label(c, 'DEPOT', 0, 3.02, F - 0.42, 0.01, A, 0); // hält das Feld im Bogen bereit
  // Schaufenster und Eingangsrahmen
  for (const [a, b] of [[-11.6, -10], [-6, -4.4], [-3.6, -2], [2, 3.6], [4.4, 6], [10, 11.6]]) {
    c.k.box('glass', (a + b) / 2, 0.08, F - 0.2, b - a, 3.3, 0.03, 0x0c1216); // dunkel: Sonne auf hellem Glas wirkt wie Milchglas
    c.k.box('chrome', (a + b) / 2, 0, F - 0.2, b - a, 0.08, 0.09, 0xb9bfc4);
    for (const x of [a, b]) c.k.box('blech', x, 0, F - 0.2, 0.07, 3.4, 0.11, GRAPH);
  }
  for (const x of [-4, 4]) {
    c.k.box('blech', x, 0, F - 0.4, 0.82, 3.4, 0.82, WHITE);
    for (const s of [-1, 1]) glow(c, x + s * 0.415, 0.2, F - 0.4, 0.012, 3, 0.06, A, 1.6);
  }
  // Innen: Wände, Trennwände, Decke mit Lichtrahmen
  cladding(c, 'blech', -W / 2 + 0.4, W / 2 - 0.4, 0, CE, -F + 1.08, { w: 1.55, h: 1.4, color: 0x3a4048, shade: 0.12 });
  // Seitenwände: schmale Nussbaumleisten vor dunklem Filz, davor die Bilder der seltensten Stücke
  const slats = (x: number, s: number, z0: number, z1: number) => {
    c.k.box('slats', x + s * 0.034, 0.1, (z0 + z1) / 2, 0.067, CE - 0.1, z1 - z0, 0x7a4f33);
    c.k.box('blech', x + s * 0.05, 0, (z0 + z1) / 2, 0.06, 0.1, z1 - z0, DARK);
    glow(c, x + s * 0.09, 0.1, (z0 + z1) / 2, 0.015, 0.012, z1 - z0, A, 1.5);
  };
  for (const s of [-1, 1]) slats(s * (W / 2 - 0.4), -s, -F + 1.1, F - 0.5);
  // Außen: Seiten und Rückwand aus dunklen Metallplatten
  for (const s of [-1, 1]) {
    c.k.box('plain', s * (W / 2 - 0.21), 0, -0.21, 0.34, CE, D - 0.42, 0x14171a);
    for (let i = 0; i < 10; i++) for (let j = 0; j < 3; j++) c.k.box('blech', s * (W / 2 - 0.02), (j * CE) / 3 + 0.012, -F + ((i + 0.5) * (D - 0.42)) / 10, 0.04, CE / 3 - 0.024, (D - 0.42) / 10 - 0.024, 0x3a4048, 1 - 0.14 * rnd(i + j * 31, s + 70));
  }
  c.k.box('plain', 0, 0, -F + 0.22, W - 0.8, CE, 0.34, 0x14171a);
  for (let i = 0; i < 12; i++) for (let j = 0; j < 3; j++) c.k.box('blech', -W / 2 + ((i + 0.5) * W) / 12, (j * CE) / 3 + 0.012, -F + 0.02, W / 12 - 0.024, CE / 3 - 0.024, 0.04, 0x3a4048, 1 - 0.14 * rnd(i + j * 31, 73));
  for (const x of [-4, 4]) for (const s of [-1, 1]) slats(x + s * 0.15, s, -F + 1.1, 1);
  for (const x of [-4, 4]) c.k.box('blech', x, 0, 1.02, 0.42, CE, 0.05, DARK), glow(c, x, 0.1, 1.05, 0.05, CE - 0.3, 0.012, A, 1.8);
  for (const f of FRAMED) {
    const h = f.w / PIC_ASPECT,
      r = RARITY_BY_ID[f.item.rarity].color,
      col = new THREE.Color(r).getHex();
    c.k.box('gloss', f.x - f.side * 0.005, f.y - h / 2 - 0.05, f.z, 0.11, h + 0.1, f.w + 0.1, 0x0d1014);
    for (const y of [f.y - h / 2 - 0.065, f.y + h / 2 + 0.05]) glow(c, f.x + f.side * 0.03, y, f.z, 0.05, 0.015, f.w + 0.1, col, 1.9);
    label(c, f.item.name.toUpperCase(), f.x + f.side * 0.072, f.y - h / 2 + 0.07, f.z + f.side * (f.w / 2 - 0.08), 0.13, 0xffffff, 1.2, { px: 40, align: -1, yaw: (f.side * PI) / 2 });
  }
  // Schaufenster: Sockel für Waffen und Puppen
  for (const [x] of WINDOW_GUNS) {
    c.k.box('blech', x, 0, WINDOW_Z, 0.62, 1.0, 0.62, GRAPH);
    c.k.box('gloss', x, 1.0, WINDOW_Z, 0.68, 0.04, 0.68, 0x20252b);
    glow(c, x, 0.97, WINDOW_Z, 0.66, 0.025, 0.66, A, 2);
    c.k.cyl('chrome', x, 1.04, WINDOW_Z, 0.018, 0.018, 0.62, 0xb9bfc4, 1, 10);
  }
  for (const [x] of WINDOW_FIGURES) {
    c.k.cyl('blech', x, 0, WINDOW_Z, 0.62, 0.62, 0.2, GRAPH, 1, 40);
    c.k.cyl('gloss', x, 0.2, WINDOW_Z, 0.6, 0.6, 0.04, 0x20252b, 1, 40);
    c.k.cyl('glow', x, 0.18, WINDOW_Z, 0.635, 0.635, 0.025, A, 2, 40);
  }
  c.k.box('akustik', 0, CE - 0.06, -0.4, W - 0.8, 0.04, D - 1, 0x4a5058);
  for (const x of [-8, 0, 8])
    for (const [w, d2] of [[6.2, 0.1], [0.1, 12]] as const)
      for (const s of [-1, 1]) glow(c, x + (d2 > 1 ? s * 3.05 : 0), CE - 0.1, -1.4 + (d2 > 1 ? 0 : s * 6), w, 0.04, d2, 0xf4f0ff, 1.7);
  // Boden: dunkler Streifen unter jeder Halle
  for (const x of [-8, 0, 8]) c.k.box('rubber', x, 0.001, -1.4, 6.6, 0.008, 12.6, 0xb0b4b8);

  // Waffenkammer (Ortskoordinate x −8): Werktisch und Halteplatten; die Waffen hängt hubScene auf
  {
    const x = -8,
      z = -F + 2.4;
    c.k.box('blech', x, 0, z, 5.2, 0.12, 2.3, DARK);
    c.k.box('blech', x, 0.12, z, 5.1, 0.78, 2.2, 0x4a525a);
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 2; j++) {
        c.k.box('blech', x - 1.9 + i * 1.27, 0.18 + j * 0.36, z + 1.12, 1.2, 0.32, 0.03, 0x5b646d);
        c.k.box('chrome', x - 1.9 + i * 1.27, 0.38 + j * 0.36, z + 1.15, 0.5, 0.025, 0.03, 0xb9bfc4);
      }
    c.k.box('oak', x, 0.9, z, 5.3, 0.1, 2.4, 0xd8b48a);
    c.k.box('rubber', x, 1.0, z + 0.3, 3.6, 0.012, 1.3, 0x9aa0a6);
    glow(c, x, 0.88, z + 1.16, 5.1, 0.02, 0.03, A, 1.7);
    c.k.box('akustik', x, 1.25, -F + 1.13, 6.6, 2.7, 0.06, 0xa9afb5);
    for (let i = 0; i < 6; i++) c.k.box('blech', x - 2.75 + i * 1.1, 1.25, -F + 1.165, 0.02, 2.7, 0.012, 0x6a7178);
    glow(c, x, 3.97, -F + 1.2, 6.6, 0.04, 0.06, 0xf4f0ff, 2.2);
    glow(c, x, 1.23, -F + 1.2, 6.6, 0.03, 0.06, A, 1.8);
    for (let i = 0; i < 4; i++) c.k.box('metal_dark', x, 1.55 + i * 0.64, -F + 1.18, 6.4, 0.03, 0.04, 0x8d9296);
  }
  // Depot (x 0): Regale mit Kisten, vorn der Sockel
  {
    const z = -F + 1.5;
    for (const s of [-1, 1]) {
      const x = s * 2.5;
      for (const q of [-1.1, 1.1]) for (const dz of [-0.3, 0.3]) c.k.box('blech', x + q, 0, z + dz, 0.06, 3.5, 0.06, DARK);
      for (let j = 0; j < 4; j++) {
        c.k.box('blech', x, 0.12 + j * 0.92, z, 2.3, 0.05, 0.75, 0x4a525a);
        glow(c, x, 0.105 + j * 0.92, z + 0.37, 2.2, 0.015, 0.02, A, 1.4);
        for (let i = 0; i < 2; i++) miniCase(c, x - 0.55 + i * 1.1, 0.17 + j * 0.92, z, 0.86, [HUB_COLOR.unranked, HUB_COLOR.arsenal, SIGNAL, HUB_COLOR.training][(i + j * 2 + (s > 0 ? 1 : 0)) % 4]);
      }
    }
    // Wandfeld in der Mitte
    c.k.box('blech', 0, 0.4, -F + 1.13, 2.2, 3.3, 0.06, 0x23282e);
    label(c, 'DEPOT', 0, 3.2, -F + 1.18, 0.5, 0xffffff, 1.8, { px: 96 });
    // Sockel (Welt 52,6…55,4 × 32,4…35,6)
    c.k.cyl('blech', 0, 0, -4, 1.6, 1.55, 0.42, GRAPH, 1, 8);
    c.k.cyl('gloss', 0, 0.42, -4, 1.5, 1.5, 0.08, 0x23282e, 1, 48);
    c.k.cyl('glow', 0, 0.4, -4, 1.56, 1.56, 0.03, A, 2.2, 48);
  }
  // Atelier (x 8): Spiegelwand, Podest, Kleiderstange, Handschuhregal
  {
    const x = 8;
    c.k.box('terrazzo', x, 0, -6, 3.6, 0.25, 2.8, 0xffffff, 1.05);
    glow(c, x, 0.2, -4.59, 3.5, 0.03, 0.02, 0xf4f0ff, 2);
    c.k.box('chrome', x, 0.5, -F + 1.14, 3.9, 3.1, 0.04, 0xe8ecef);
    for (const [w, h, dx, y] of [[4.1, 0.08, 0, 0.42], [4.1, 0.08, 0, 3.6], [0.08, 3.2, -2, 0.42], [0.08, 3.2, 2, 0.42]]) glow(c, x + dx, y, -F + 1.18, w, h, 0.05, 0xfff4e4, 2.2);
    // Kleiderstangen links und rechts
    for (const s of [-1, 1]) {
      c.k.cyl('chrome', x + s * 3.1, 1.75, -4.4, 0.02, 0.02, 3.4, 0xb9bfc4, 1, 10, 'z');
      for (const dz of [-1.6, 1.6]) c.k.box('chrome', x + s * 3.1, 0, -4.4 + dz, 0.04, 1.76, 0.04, 0xb9bfc4);
      for (let i = 0; i < 9; i++) {
        const col = [0x3d4a3a, 0x20262c, 0x8a3a1c, 0xd8d2c4, 0x2f5a78, 0x5b4a34, 0x23282e, 0x6b7280, 0xb5531e][(i * 4 + (s > 0 ? 3 : 0)) % 9];
        const zz = -5.9 + i * 0.38;
        const sh = new THREE.Shape([[-0.24, 0], [0.24, 0], [0.25, 0.62], [0.32, 0.5], [0.4, 0.54], [0.27, 0.84], [0.08, 0.9], [-0.08, 0.9], [-0.27, 0.84], [-0.4, 0.54], [-0.32, 0.5], [-0.25, 0.62]].map(([a, b]) => new THREE.Vector2(a, b)));
        c.k.add('stoff', new THREE.ExtrudeGeometry(sh, { depth: 0.09, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 2 }).translate(0, 0.8, 0).rotateY(0.12 * (rnd(i, 5) - 0.5)).translate(x + s * 3.1, 0, zz), col);
      }
    }
  }
};

/** Kleine Kiste im Regal, gleiche Form wie die große auf dem Sockel */
function miniCase(c: Ctx, x: number, y: number, z: number, w: number, color: Col) {
  const h = w * 0.52,
    d = w * 0.6;
  c.k.box('blech', x, y, z, w, h, d, 0x343b43);
  c.k.box('blech', x, y + h * 0.62, z, w * 1.02, h * 0.06, d * 1.03, 0x1b2026);
  glow(c, x, y + h * 0.44, z + d / 2, w * 0.66, h * 0.07, 0.012, color, 1.9);
  for (const s of [-1, 1]) c.k.box('metal_dark', x + s * w * 0.42, y, z, w * 0.09, h * 1.03, d * 1.05, 0x9aa0a4);
}

const bar: Build = (c, p) => {
  const W = p.size!.x;
  const P = p.color!;
  // Dach: Lattenrost auf Balken, Leuchtkante, Pflanzenrand
  for (const s of [-1, 1]) c.k.box('larch', 0, 3.12, s * 3.9, W + 0.8, 0.2, 0.16, 0xb98a5c);
  for (let i = 0; i <= 34; i++) c.k.box('larch', -7.6 + (i * 15.2) / 34, 3.32, 0.1, 0.09, 0.17, 9, 0xd9a878);
  c.k.box('blech', 0, 3.3, 4.62, 15.3, 0.24, 0.08, WHITE);
  glow(c, 0, 3.28, 4.6, 15.2, 0.03, 0.06, P, 2.2);
  // Rückwand: Regale mit Flaschen vor hinterleuchtetem Grund
  c.k.box('larch', 0, 0, -3.8, 14, 3.1, 0.4, 0xb98a5c);
  glow(c, 0, 1.15, -3.585, 10.6, 1.72, 0.01, 0xffb070, 0.85);
  for (let j = 0; j < 3; j++) {
    c.k.box('oak', 0, 1.1 + j * 0.62, -3.42, 10.8, 0.05, 0.36, 0x9a6a40);
    for (let i = 0; i < 38; i++) {
      if (rnd(i, j + 10) < 0.16) continue;
      const x = -5.2 + (i * 10.4) / 37,
        h = 0.24 + rnd(i, j + 20) * 0.12,
        col = [0x1f6b4a, 0x8a4a16, 0xd8b070, 0x9fd8e8, 0x6b1f2a, 0x2f5a9a, 0xe8e2d0][Math.floor(rnd(i, j + 30) * 7)];
      c.k.lathe('gloss', x, 1.15 + j * 0.62, -3.42, [[0.042, 0], [0.046, 0.02], [0.046, h * 0.6], [0.018, h * 0.8], [0.016, h], [0.02, h + 0.02]], col, 1, 8);
    }
  }
  label(c, 'HAFENBAR', 0, 3.86, 4.66, 0.78, 0xffe8f2, 2, { px: 140 });
  for (let i = -4; i <= 4; i++) c.k.box('metal_dark', i * 0.62, 3.5, 4.6, 0.04, 0.22, 0.04, 0x8d9296);
  // Tresen
  c.k.box('oak', 0, 0.1, -1.05, 11.8, 0.92, 0.56, 0x9a6a40);
  c.k.box('terrazzo', 0, 1.02, -1.05, 12.2, 0.08, 0.86, 0xffffff, 1.05);
  for (let i = 0; i < 48; i++) c.k.box('plain', -5.8 + (i * 11.6) / 47, 0.12, -0.75, 0.13, 0.86, 0.05, 0x8a5a3a, 1 - 0.2 * rnd(i, 8));
  glow(c, 0, 0.98, -0.72, 11.6, 0.025, 0.03, P, 2);
  glow(c, 0, 0.08, -0.78, 11.6, 0.025, 0.03, WARM, 1.6);
  // auf dem Tresen: Gläser, Obst, Zapfanlage
  for (let i = 0; i < 9; i++) c.k.lathe('glass', -5 + i * 1.1 + rnd(i, 9) * 0.4, 1.1, -1.1 + rnd(i, 7) * 0.3, [[0.03, 0], [0.036, 0.13], [0.034, 0.13]], 0xffffff, 1, 12);
  for (const x of [2.1, 2.45, 2.8]) c.k.cyl('chrome', x, 1.1, -1.15, 0.025, 0.02, 0.36, 0xe0b45e, 1, 12), c.k.box('gloss', x, 1.44, -1.1, 0.05, 0.16, 0.05, x > 2.5 ? P : SIGNAL);
  // Hocker
  for (const x of [-4.5, -2, 2, 4.5]) {
    c.k.cyl('chrome', x, 0, -0.15, 0.2, 0.2, 0.03, 0xb9bfc4, 1, 20);
    c.k.cyl('chrome', x, 0.03, -0.15, 0.028, 0.028, 0.66, 0xb9bfc4, 1, 10);
    c.k.cyl('stoff', x, 0.69, -0.15, 0.17, 0.185, 0.09, 0xb5531e, 1, 20);
  }
  // Stützen und Lichterkette
  for (const x of [-6.8, -3, 3, 6.8]) c.k.box('oak', x, 0, 3.82, 0.24, 3.2, 0.24, 0x9a6a40);
  for (let s = 0; s < 3; s++) {
    const a = [-6.8, -3, 3][s],
      w = [3.8, 6, 3.8][s],
      pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 14; i++) pts.push(new THREE.Vector3(a + (i / 14) * w, 3.02 - Math.sin((i / 14) * PI) * 0.42, 3.95));
    c.k.tube('plain', pts, 0.008, 0x1c1e20, 28, 3);
    for (let i = 1; i < 14; i++) c.k.sphere('glow', pts[i].x, pts[i].y - 0.06, pts[i].z, 0.045, 0xffc060, 2.6, 1);
  }
  // Stehtische davor
  for (const x of [-4, 4]) {
    c.k.cyl('blech', x, 0, 7.2, 0.26, 0.24, 0.04, DARK, 1, 20);
    c.k.cyl('blech', x, 0.04, 7.2, 0.035, 0.035, 0.66, DARK, 1, 12);
    c.k.cyl('oak', x, 0.7, 7.2, 0.4, 0.4, 0.045, 0xc79a66, 1, 32);
    c.k.cyl('glass', x, 0.745, 7.2, 0.05, 0.06, 0.12, 0xffffff, 1, 14);
    c.k.cyl('glow', x, 0.75, 7.2, 0.028, 0.028, 0.06, 0xffb060, 2.4, 10);
  }
};

const ferry: Build = (c, p) => {
  // Wassertaxi: Bug nach Süden (+z), Deck 0,9 m unter dem Kai
  const L = p.size!.z,
    W = p.size!.x;
  const hull = (e: number): [number, number][] => [[-W / 2 + e, -L / 2 + e], [W / 2 - e, -L / 2 + e], [W / 2 - e, L * 0.18], [W * 0.36 - e, L * 0.42], [W * 0.12, L * 0.62 - e], [-W * 0.12, L * 0.62 - e], [-W * 0.36 + e, L * 0.42], [-W / 2 + e, L * 0.18]];
  const sh = (e: number) => new THREE.Shape(hull(e).map(([x, z]) => new THREE.Vector2(x, -z)));
  const slab = (mat: PlaceMat, e: number, y: number, h: number, col: Col, k = 1) => c.k.add(mat, new THREE.ExtrudeGeometry(sh(e), { depth: h, bevelEnabled: false }).rotateX(-PI / 2).translate(0, y, 0), col, k);
  slab('blech', 0.5, -2.2, 0.9, 0x1f2a36);
  slab('blech', 0.16, -1.3, 0.9, WHITE);
  slab('blech', 0, -0.42, 0.34, WHITE);
  slab('glow', -0.012, -0.46, 0.05, CYAN, 1.8);
  slab('larch', 0.12, -0.08, 0.085, 0xd9a878);
  // Kabine
  c.k.box('blech', 0, 0, -1, 5.6, 0.9, 4.6, WHITE);
  c.k.box('gloss', 0, 0.9, -1, 5.5, 1.1, 4.5, 0x16222c);
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) c.k.box('blech', s * 2.78, 0.9, -3.1 + i * 1.05, 0.06, 1.1, 0.1, WHITE);
  for (const x of [-1.8, 0, 1.8]) c.k.box('blech', x, 0.9, 1.27, 0.08, 1.1, 0.06, WHITE);
  c.k.box('blech', 0, 2, -0.8, 6.3, 0.18, 5.6, WHITE);
  c.k.box('blech', 0, 2.18, -1.2, 3.4, 0.22, 3, 0xd8dcde);
  glow(c, 0, 1.97, -0.8, 6, 0.03, 5.3, WARM, 1.5);
  c.k.cyl('chrome', 0.9, 2.4, -1.6, 0.04, 0.03, 1.5, 0xb9bfc4);
  c.k.box('blech', 0.9, 3.3, -1.6, 1.2, 0.1, 0.16, WHITE, 1, [0, 0.4, 0]);
  c.k.box('glow', 0.9, 3.92, -1.6, 0.09, 0.09, 0.09, 0xffffff, 3);
  c.k.box('glow', -2.9, 2.2, 1.6, 0.14, 0.12, 0.1, 0xff2a1a, 2.6);
  c.k.box('glow', 2.9, 2.2, 1.6, 0.14, 0.12, 0.1, 0x2aff6a, 2.6);
  label(c, 'SIGNAL 01', -2.84, 0.46, -1, 0.42, 0x1f2a36, 0.5, { yaw: -PI / 2, px: 80 });
  label(c, 'SIGNAL 01', 2.84, 0.46, -1, 0.42, 0x1f2a36, 0.5, { yaw: PI / 2, px: 80 });
  // Fender und Reling
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) c.k.sphere('rubber', s * (W / 2 + 0.1), -0.62, -3.6 + i * 1.5, 0.2, 0x707070, 1, 1, 1.7);
  const pts = hull(0.2).slice(2).map(([x, z]) => new THREE.Vector3(x, 0.92, z));
  c.k.tube('chrome', pts, 0.024, 0xb9bfc4, 40, 6);
  for (const q of pts) c.k.cyl('chrome', q.x, 0, q.z, 0.018, 0.018, 0.92, 0xb9bfc4, 1, 8);
};

const bench: Build = (c) => {
  for (const s of [-1, 1]) c.k.box('terrazzo', s * 0.8, 0, 0, 0.24, 0.38, 0.5, 0xffffff);
  for (let i = 0; i < 6; i++) c.k.box('larch', 0, 0.38, -0.235 + i * 0.094, 2.2, 0.07, 0.076, 0xd9a878, 1 - 0.12 * rnd(i));
  glow(c, 0, 0.36, 0, 1.34, 0.02, 0.05, WARM, 1.6);
};

const bed: Build = (c, p) => {
  const { x: w, y: h, z: d } = p.size!;
  // Kern endet unter der Erde: auf gleicher Höhe wechselten sich beide Flächen ab (Flackern)
  c.k.box('terrazzo', 0, 0.06, 0, w, h - 0.115, d, 0xffffff, 1.02);
  for (const s of [-1, 1]) {
    c.k.box('terrazzo', 0, h - 0.06, s * (d / 2 - 0.13), w + 0.06, 0.07, 0.32, 0xffffff, 1.08);
    c.k.box('terrazzo', s * (w / 2 - 0.13), h - 0.06, 0, 0.32, 0.07, d - 0.5, 0xffffff, 1.08);
    glow(c, 0, 0.02, s * (d / 2 - 0.03), w - 0.1, 0.035, 0.03, WARM, 1.5);
    glow(c, s * (w / 2 - 0.03), 0.02, 0, 0.03, 0.035, d - 0.1, WARM, 1.5);
  }
  c.k.box('dirt', 0, h - 0.07, 0, w - 0.5, 0.045, d - 0.5, 0x7a6a58);
};

const pontoon: Build = (c, p) => {
  const { x: w, y: h, z: d } = p.size!;
  const col = p.color!;
  const thick = Math.min(h, 0.3);
  c.k.box('blech', 0, -thick, 0, w, thick - 0.03, d, WHITE);
  c.k.box('rubber', 0, -0.03, 0, w - 0.16, 0.03, d - 0.16, 0xa8b0b6);
  for (const s of [-1, 1]) {
    glow(c, 0, -0.04, s * (d / 2 - 0.03), w, 0.03, 0.05, col, 2);
    glow(c, s * (w / 2 - 0.03), -0.04, 0, 0.05, 0.03, d - 0.1, col, 2);
  }
  if (p.text === 'ausguck') {
    // Aussichtsplatte: Fernrohr und Kreis in der Mitte
    c.k.add('glow', new THREE.RingGeometry(0.9, 1, 48).rotateX(-PI / 2).translate(0, 0.006, 0), col, 1.8);
    c.k.cyl('chrome', 1.7, 0, 1.7, 0.1, 0.05, 1.15, 0xb9bfc4, 1, 14);
    c.k.cyl('blech', 1.7, 1.3, 1.7, 0.09, 0.13, 0.62, GRAPH, 1, 16, 'z');
    for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) c.k.box('blech', x, -2.96, z, 0.3, 2.7, 0.3, WHITE);
    label(c, 'AUSGUCK', 0, -0.16, d / 2 + 0.012, 0.2, 0xffffff, 1.6, { px: 72 });
  } else if (h > 0.6) c.k.box('blech', 0, -h, 0, w * 0.86, h - 0.28, d * 0.86, GRAPH);
};

const sunbed: Build = (c) => {
  for (const x of [-0.3, 0.3]) for (const z of [-0.8, 0.8]) c.k.box('larch', x, 0, z, 0.06, 0.28, 0.06, 0xb98a5c);
  c.k.box('larch', 0, 0.26, 0, 0.7, 0.05, 2, 0xd9a878);
  c.k.box('stoff', 0, 0.31, 0.32, 0.64, 0.08, 1.3, 0xf2ede2);
  c.k.box('stoff', 0, 0.5, -0.64, 0.64, 0.08, 0.74, 0xf2ede2, 1, [0.72, 0, 0]);
  c.k.box('stoff', 0, 0.392, 0.62, 0.66, 0.012, 0.5, SIGNAL);
};

const parasol: Build = (c, p) => {
  c.k.cyl('larch', 0, 0, 0, 0.032, 0.028, 2.5, 0xd9a878, 1, 10);
  c.k.cyl('concrete', 0, 0, 0, 0.28, 0.24, 0.12, 0xffffff, 1, 20);
  const n = 10,
    pos: number[] = [],
    col: number[] = [];
  const A = new THREE.Color(p.color!),
    B = new THREE.Color(0xf6f1e6);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * PI * 2,
      a1 = ((i + 1) / n) * PI * 2,
      R = 1.55,
      q = i % 2 ? B : A;
    const e = (a: number, r: number, y: number): P3 => [Math.cos(a) * r, y, Math.sin(a) * r];
    const top: P3 = [0, 2.62, 0];
    for (const t of [[top, e(a1, R, 2.12), e(a0, R, 2.12)], [e(a0, R, 2.12), e(a1, R, 2.12), e(a1, R * 1.005, 1.94)], [e(a0, R, 2.12), e(a1, R * 1.005, 1.94), e(a0, R * 1.005, 1.94)]] as P3[][]) for (const v of t) pos.push(...v), col.push(q.r, q.g, q.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  c.k.add('cloth', g);
};

const post: Build = (c, p) => {
  c.k.cyl('blech', 0, 0, 0, 0.1, 0.075, 3.05, GRAPH, 1, 16);
  c.k.cyl('metal_dark', 0, 0, 0, 0.2, 0.2, 0.05, 0x9a9da0, 1, 20);
  c.k.sphere('glow', 0, 3.12, 0, 0.09, WARM, 2.2, 2);
  // Ziele in Weltrichtung; jede Tafel zeigt mit der Spitze dorthin
  const T: [string, number, number, number][] =
    p.pos.z > 0
      ? [['ARENA', 0, -50, HUB_COLOR.ranked], ['TERMINAL', 50, -2, HUB_COLOR.unranked], ['ARSENAL', 44, 34, HUB_COLOR.arsenal], ['QUARANTÄNE', -50, -6, HUB_COLOR.zombie], ['HAFENBAR', -25, 26, HUB_COLOR.bar], ['BOHRINSEL', 20.5, 44.5, HUB_COLOR.shift]]
      : [['PROVING GROUNDS', 40, -42, HUB_COLOR.training], ['TERMINAL', 50, -2, HUB_COLOR.unranked], ['ARENA', 0, -44, HUB_COLOR.ranked], ['RUHMESHALLE', -40, -42, HUB_COLOR.fame]];
  T.forEach(([name, tx, tz, col], i) => {
    const y = 2.72 - i * 0.36,
      yaw = Math.atan2(-(tz - p.pos.z), tx - p.pos.x); // Ortsachse x zeigt zum Ziel
    const w = 1.75,
      h = 0.27;
    const s = new THREE.Shape([[0.12, -h / 2], [w - 0.16, -h / 2], [w, 0], [w - 0.16, h / 2], [0.12, h / 2]].map(([a, b]) => new THREE.Vector2(a, b)));
    c.k.add('blech', new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }).translate(0, 0, -0.02).rotateY(yaw).translate(0, y, 0), GRAPH);
    c.k.add('glow', new THREE.BoxGeometry(w - 0.3, 0.018, 0.046).translate(w / 2, -h / 2 + 0.02, 0).rotateY(yaw).translate(0, y, 0), col, 1.8);
    const t = c.ink.text(name, 72),
      tw = Math.min(w - 0.36, 0.2 * t.aspect);
    const dir = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)),
      nrm = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    for (const q of [1, -1]) {
      const o = dir.clone().multiplyScalar(w / 2 - 0.02).addScaledVector(nrm, q * 0.023);
      quad(c, t.cell, o.x, y + 0.012, o.z, tw, tw / t.aspect, 0xffffff, 1.35, yaw + (q > 0 ? 0 : PI));
    }
  });
};

const planks: Build = (c, p) => {
  const { x: w, z: d } = p.size!;
  // Randbalken, Pfähle bis ins Wasser, Poller
  for (const s of [-1, 1]) {
    c.k.box('wood', 0, -0.24, s * (d / 2 - 0.06), w, 0.26, 0.13, 0xb8a288);
    c.k.box('wood', s * (w / 2 - 0.06), -0.24, 0, 0.13, 0.26, d, 0xb8a288);
  }
  const nx = Math.max(1, Math.round(w / 5)),
    nz = Math.max(1, Math.round(d / 5));
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= nz; j++) {
      if (i > 0 && i < nx && j > 0 && j < nz) continue;
      const x = -w / 2 + 0.25 + (i * (w - 0.5)) / nx,
        z = -d / 2 + 0.25 + (j * (d - 0.5)) / nz;
      c.k.cyl('wood', x, -4, z, 0.17, 0.17, 3.8, 0x9a8a74, 1, 12);
    }
  if (w > 20)
    for (const x of [-22, -9, 9, 22]) {
      c.k.lathe('blech', x, 0, d / 2 - 0.5, [[0.16, 0], [0.13, 0.05], [0.11, 0.3], [0.2, 0.36], [0.2, 0.44], [0.05, 0.47]], 0x2a3036, 1, 20);
      c.k.cyl('glow', x, 0.27, d / 2 - 0.5, 0.115, 0.115, 0.025, CYAN, 1.6, 20);
    }
  // Lichtpunkte in den Randbohlen
  const n = Math.round(w / 3);
  for (let i = 0; i < n; i++) c.k.cyl('glow', -w / 2 + ((i + 0.5) * w) / n, 0.001, d / 2 - 0.2, 0.045, 0.045, 0.008, WARM, 1.8, 12);
};

export const BUILD: Partial<Record<HubPiece['kind'], Build>> = { rail, mast, halo, arena, gate, terminal, quarantine, range, rigGate, fame, board, arsenal, bar, ferry, bench, bed, pontoon, sunbed, parasol, post, planks };
