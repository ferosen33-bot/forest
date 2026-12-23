import * as THREE from 'three';
import { hash32, type Brush, type MaterialId, type ThemeId } from '@strike/shared';
import type { GeoBuf } from './mapRenderer';

/**
 * Detailmodelle für frei stehende Deckungen. Alle füllen die Kollisionsbox und ragen in Reichweite der Spieler
 * nirgends hinaus: Was man sieht, hält auch Kugeln ab.
 *
 * - `hesco`   Schüttkörbe (Drahtgitter mit Gewebe, oben Sand, Erde oder Schnee) – Wüste, Polarstation, Seuchengebiet
 * - `ledBlock` Betonsperre mit Lichtleiste – Neon
 * - `powerUnit` Schaltschrank mit Lamellen, Türen und Statusleuchten – Neon
 * - `kiosk`   Verkaufsstand mit beleuchteter Auslage und Leuchtschrift – Neon (Brush-Stil `kiosk`)
 */
export type CoverKit = 'hesco' | 'ledBlock' | 'powerUnit';

export function coverKit(kind: 'stone' | 'metal', theme: ThemeId): CoverKit | null {
  if (theme === 'neon') return kind === 'stone' ? 'ledBlock' : 'powerUnit';
  if (kind === 'stone' && (theme === 'desert' || theme === 'arctic' || theme === 'outbreak' || theme === 'ruins')) return 'hesco';
  return null;
}

type Buf = (m: MaterialId) => GeoBuf;
/** Quader zwischen zwei Ecken; `paint` = lackiertes Blech in der Vertexfarbe */
export type BoxFn = (m: MaterialId | 'paint', x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: THREE.Color, skipBottom?: boolean) => void;

const col = (hex: number, k = 1) => new THREE.Color(hex).multiplyScalar(k);
const rnd = (...k: number[]) => (hash32(...(k as [number, number, number])) % 10000) / 10000;

// ------------------------------------------------------------------ Schüttkörbe

const BULGE = 0.075;

/** Seitenflächen aus Gewebe hinter Drahtgitter, je Korb gewölbt; UV in Metern */
export function hescoGeometry(b: Brush, tint: THREE.Color): THREE.BufferGeometry {
  const pos: number[] = [],
    uv: number[] = [],
    colr: number[] = [],
    idx: number[] = [];
  const { min, max } = b;
  const h = max.y - min.y;
  const face = (ax: 'x' | 'z', s: 1 | -1) => {
    const a0 = ax === 'x' ? min.z : min.x,
      a1 = ax === 'x' ? max.z : max.x;
    const at = ax === 'x' ? (s > 0 ? max.x : min.x) : s > 0 ? max.z : min.z;
    const cells = Math.max(1, Math.round((a1 - a0) / 1.05)),
      cw = (a1 - a0) / cells;
    const layers = h > 1.5 ? 2 : 1,
      lh = h / layers;
    for (let L = 0; L < layers; L++)
      for (let c = 0; c < cells; c++) {
        const base = pos.length / 3;
        const NU = 7,
          NV = 6;
        const seed = hash32(Math.round(at * 10), c, L * 7 + (ax === 'x' ? 1 : 0) + s);
        const sag = 0.4 + (seed % 100) / 400;
        for (let j = 0; j <= NV; j++)
          for (let i = 0; i <= NU; i++) {
            const u = i / NU,
              v = j / NV;
            // Wölbung: Inhalt drückt unten stärker nach außen; an den Drahtspiralen (Rand) eingezogen
            const bow = Math.pow(Math.sin(Math.PI * u), 0.6) * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(v, sag + 0.35))), 0.55);
            const wob = (rnd(seed, i, j) - 0.5) * 0.02 * bow;
            const off = Math.min(0, -BULGE * (1 - bow) + wob);
            const a = a0 + cw * (c + u),
              y = min.y + lh * (L + v) - (L === layers - 1 && j === NV ? 0.02 : 0);
            if (ax === 'x') pos.push(at + s * off, y, a);
            else pos.push(a, y, at + s * off);
            uv.push(a + (seed % 7) * 0.31, y);
            const dirt = 0.62 + 0.38 * Math.min(1, (y - min.y) / 0.5),
              k = dirt * (0.9 + ((seed >>> 5) % 20) / 100) * (0.72 + 0.28 * bow);
            colr.push(tint.r * k, tint.g * k, tint.b * k);
          }
        for (let j = 0; j < NV; j++)
          for (let i = 0; i < NU; i++) {
            const p = base + j * (NU + 1) + i,
              q = p + 1,
              r = p + NU + 1,
              t = r + 1;
            // Umlaufsinn je Seite, damit die Flächen nach außen zeigen
            if ((ax === 'z') === s > 0) idx.push(p, q, t, p, t, r);
            else idx.push(p, t, q, p, r, t);
          }
      }
  };
  face('x', 1), face('x', -1), face('z', 1), face('z', -1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Drahtspiralen an den Korbkanten und die Füllung oben */
export function hescoDetails(b: Brush, buf: Buf, box: BoxFn, fill: 'sand' | 'dirt' | 'snow') {
  const { min, max } = b;
  const wire = col(0x8d8a84);
  const t = 0.022;
  const post = (x: number, z: number) => box('metal_dark', x - t, min.y, z - t, x + t, max.y, z + t, wire, true);
  for (const [a0, a1, put] of [
    [min.x, max.x, (a: number) => (post(a, min.z + t), post(a, max.z - t))],
    [min.z, max.z, (a: number) => (post(min.x + t, a), post(max.x - t, a))],
  ] as const) {
    const n = Math.max(1, Math.round((a1 - a0) / 1.05));
    for (let i = 0; i <= n; i++) put(Math.min(a1 - t, Math.max(a0 + t, a0 + ((a1 - a0) * i) / n)));
  }
  // Füllung: unebene Oberfläche, am Rand etwas tiefer
  const nx = Math.max(2, Math.round((max.x - min.x) / 0.4)),
    nz = Math.max(2, Math.round((max.z - min.z) / 0.4));
  const ins = 0.05;
  const P = (i: number, j: number) => {
    const edge = i === 0 || j === 0 || i === nx || j === nz;
    const x = min.x + ins + ((max.x - min.x - 2 * ins) * i) / nx,
      z = min.z + ins + ((max.z - min.z - 2 * ins) * j) / nz;
    return new THREE.Vector3(x, max.y - (edge ? 0.07 : 0.05 * rnd(Math.round(x * 20), Math.round(z * 20), 3)), z);
  };
  const c = col(0xffffff, fill === 'snow' ? 1 : 0.92);
  const g = buf(fill);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const q = [P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), P(i, j)];
      const n = new THREE.Vector3().crossVectors(q[1].clone().sub(q[0]), q[3].clone().sub(q[0])).normalize();
      g.poly(q, n, c, [0, 2]);
    }
}

let hescoTex: { map: THREE.CanvasTexture; bump: THREE.CanvasTexture } | null = null;
/** Gewebe mit Drahtgitter (1 m Kachel) */
function hescoTextures() {
  if (hescoTex) return hescoTex;
  const N = 512;
  const make = (paint: (c: CanvasRenderingContext2D) => void, srgb: boolean) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = N;
    paint(cv.getContext('2d')!);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const G = 12,
    st = N / G;
  const grain = (c: CanvasRenderingContext2D, k: number) => {
    const im = c.getImageData(0, 0, N, N);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const i = (y * N + x) * 4;
        // Filz: feine Fasern plus breite, kachelbare Flecken
        const f = ((hash32(x, y, 5) % 100) / 100 - 0.5) * 20 * k;
        const s = (Math.sin((x / N) * Math.PI * 4 + Math.sin((y / N) * Math.PI * 2) * 1.7) + Math.sin((y / N) * Math.PI * 6 + 1.3)) * 5 * k;
        for (let q = 0; q < 3; q++) im.data[i + q] = Math.max(0, Math.min(255, im.data[i + q] + f + s));
      }
    c.putImageData(im, 0, 0);
  };
  const lines = (c: CanvasRenderingContext2D, style: string, w: number, off: number) => {
    c.strokeStyle = style;
    c.lineWidth = w;
    for (let i = 0; i < G; i++) {
      const p = (i + 0.5) * st + off;
      c.beginPath(), c.moveTo(p, 0), c.lineTo(p, N), c.stroke();
      c.beginPath(), c.moveTo(0, p), c.lineTo(N, p), c.stroke();
    }
  };
  hescoTex = {
    map: make((c) => {
      c.fillStyle = '#b7a684';
      c.fillRect(0, 0, N, N);
      grain(c, 1);
      lines(c, 'rgba(40,32,20,0.38)', 4, 3);
      lines(c, '#8f8b82', 3.4, 0);
      lines(c, 'rgba(220,216,204,0.5)', 1, -1);
    }, true),
    bump: make((c) => {
      c.fillStyle = '#606060';
      c.fillRect(0, 0, N, N);
      grain(c, 1.4);
      lines(c, '#404040', 7, 0);
      lines(c, '#ffffff', 3.4, 0);
    }, false),
  };
  return hescoTex;
}
let hescoMat: THREE.MeshStandardMaterial | null = null;
export function hescoMaterial() {
  if (hescoMat) return hescoMat;
  const t = hescoTextures();
  return (hescoMat = new THREE.MeshStandardMaterial({ map: t.map, bumpMap: t.bump, bumpScale: 2.2, vertexColors: true, roughness: 0.96, metalness: 0 }));
}
export const HESCO_TINT: Partial<Record<ThemeId, number>> = { desert: 0xf6e6c8, arctic: 0xb9c0c2, outbreak: 0xa39c84, ruins: 0xc9bda0 };

// ------------------------------------------------------------------ Neon: Betonsperre mit Lichtleiste

export function ledBlock(b: Brush, box: BoxFn, theme: ThemeId) {
  const { min, max } = b;
  const h = max.y - min.y;
  const alongX = max.x - min.x >= max.z - min.z;
  const k = hash32(Math.round(min.x * 10), Math.round(min.z * 10), 11);
  const body = col(0x9296a4),
    dark = col(0x4a4d58);
  const led: MaterialId = theme === 'neon' && k % 3 === 0 ? 'neon_pink' : 'neon_cyan';
  const base = 0.14,
    line = 0.035,
    ledge = 0.09;
  box('concrete_dark', min.x + 0.07, min.y, min.z + 0.07, max.x - 0.07, min.y + base, max.z - 0.07, dark, true);
  box(led, min.x + 0.045, min.y + base, min.z + 0.045, max.x - 0.045, min.y + base + line, max.z - 0.045, col(0xffffff));
  const a0 = alongX ? min.x : min.z,
    a1 = alongX ? max.x : max.z;
  const n = Math.max(1, Math.round((a1 - a0) / 1.5));
  for (let i = 0; i < n; i++) {
    const p = a0 + ((a1 - a0) * i) / n + (i ? 0.012 : 0),
      q = a0 + ((a1 - a0) * (i + 1)) / n - (i + 1 < n ? 0.012 : 0);
    const c = body.clone().multiplyScalar(0.92 + 0.14 * rnd(k, i, 2));
    const y0 = min.y + base + line,
      y1 = max.y - ledge;
    if (alongX) box('concrete', p, y0, min.z, q, y1, max.z, c);
    else box('concrete', min.x, y0, p, max.x, y1, q, c);
  }
  // Abdeckplatte aus Metall, leicht zurückgesetzt
  box('metal_dark', min.x + 0.02, max.y - ledge, min.z + 0.02, max.x - 0.02, max.y, max.z - 0.02, col(0x8c909c));
  // Warnfelder an den Stirnseiten
  if (h > 0.9) {
    const y0 = min.y + 0.45,
      y1 = Math.min(max.y - 0.2, y0 + 0.32),
      e = 0.004;
    if (alongX) for (const x of [min.x - e, max.x]) box('hazard', x, y0, min.z + 0.12, x + e, y1, max.z - 0.12, col(0xffffff));
    else for (const z of [min.z - e, max.z]) box('hazard', min.x + 0.12, y0, z, max.x - 0.12, y1, z + e, col(0xffffff));
  }
}

// ------------------------------------------------------------------ Neon: Schaltschrank

export function powerUnit(b: Brush, box: BoxFn) {
  const { min, max } = b;
  const h = max.y - min.y;
  const k = hash32(Math.round(min.x * 10), Math.round(min.z * 10), 23);
  const paint = col([0x7f8b99, 0x6f7f86, 0x8b8577][k % 3]);
  const dark = col(0x3f444e);
  const ins = 0.05;
  box('concrete_dark', min.x, min.y, min.z, max.x, min.y + 0.12, max.z, col(0x8a8c94), true);
  box('paint', min.x + ins, min.y + 0.12, min.z + ins, max.x - ins, max.y - 0.1, max.z - ins, paint);
  // Dachhaube
  box('paint', min.x, max.y - 0.1, min.z, max.x, max.y, max.z, paint.clone().multiplyScalar(0.8));
  // vier Seiten: Türen im Raster, je Tür oben Lamellen, Griff und Statuslicht
  const side = (ax: 'x' | 'z', s: 1 | -1) => {
    const a0 = (ax === 'x' ? min.z : min.x) + ins + 0.04,
      a1 = (ax === 'x' ? max.z : max.x) - ins - 0.04;
    const n = Math.max(1, Math.round((a1 - a0) / 0.85)),
      w = (a1 - a0) / n;
    const put = (m: MaterialId | 'paint', p: number, q: number, y0: number, y1: number, d0: number, d1: number, c: THREE.Color) => {
      // d0…d1: Tiefe ab Außenfläche der Box nach innen
      if (ax === 'x') {
        const x = s > 0 ? max.x : min.x;
        box(m, Math.min(x - s * d0, x - s * d1), y0, p, Math.max(x - s * d0, x - s * d1), y1, q, c);
      } else {
        const z = s > 0 ? max.z : min.z;
        box(m, p, y0, Math.min(z - s * d0, z - s * d1), q, y1, Math.max(z - s * d0, z - s * d1), c);
      }
    };
    const y0 = min.y + 0.2,
      y1 = max.y - 0.18;
    for (let i = 0; i < n; i++) {
      const p = a0 + w * i + 0.025,
        q = a0 + w * (i + 1) - 0.025;
      put('paint', p, q, y0, y1, 0.02, ins, paint.clone().multiplyScalar(0.9 + 0.16 * rnd(k, i, s + (ax === 'x' ? 5 : 9))));
      const lv = Math.min(0.5, h * 0.3);
      put('paint', p + 0.07, q - 0.07, y1 - 0.08 - lv, y1 - 0.08, 0.014, 0.022, dark);
      for (let j = 0; j < Math.floor(lv / 0.07); j++) put('paint', p + 0.08, q - 0.08, y1 - 0.05 - lv + j * 0.07, y1 - 0.02 - lv + j * 0.07, 0.004, 0.02, paint.clone().multiplyScalar(0.72));
      put('paint', q - 0.12, q - 0.09, y0 + (y1 - y0) * 0.28, y0 + (y1 - y0) * 0.45, 0, 0.022, dark);
      const on = hash32(k, i, s + (ax === 'x' ? 2 : 4)) % 4;
      put(on === 0 ? 'neon_amber' : 'neon_cyan', p + 0.08, p + 0.2, y1 - 0.045, y1 - 0.02, 0.008, 0.022, col(0xffffff));
    }
    if (h > 1.3) put('hazard', a0 + 0.02, a1 - 0.02, min.y + 0.125, min.y + 0.185, 0.03, ins, col(0xffffff));
  };
  side('x', 1), side('x', -1), side('z', 1), side('z', -1);
}

// ------------------------------------------------------------------ Neon: Kiosk

const KIOSK_NAMES = [
  ['NUDELN 24H', '#ff5a2e', '#ffd34a'],
  ['TECHNIK & TEE', '#27e0ff', '#ff4fb4'],
];
/** Bereiche im Kiosk-Atlas (1024²): Schrift, Auslage, Automat */
const AREA = {
  sign: (v: number) => [0, v * 160, 1024, 160] as const,
  shop: (v: number) => [v * 384, 320, 384, 480] as const,
  vend: () => [768, 320, 256, 480] as const,
};

export class KioskLights {
  private pos: number[] = [];
  private uv: number[] = [];
  private nor: number[] = [];
  private idx: number[] = [];
  /** Leuchtfläche: linke untere Ecke p, Kanten u (nach rechts, von außen gesehen) und v (nach oben) */
  add(p: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, area: readonly [number, number, number, number]) {
    const b = this.pos.length / 3;
    const n = new THREE.Vector3().crossVectors(u, v).normalize();
    const [x, y, w, h] = area;
    for (const [s, t] of [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]) {
      const q = p.clone().addScaledVector(u, s).addScaledVector(v, t);
      this.pos.push(q.x, q.y, q.z);
      this.nor.push(n.x, n.y, n.z);
      this.uv.push((x + w * s) / 1024, 1 - (y + h * (1 - t)) / 1024);
    }
    this.idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  build(): THREE.BufferGeometry | null {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

export function kiosk(b: Brush, box: BoxFn, lights: KioskLights, variant: number) {
  const { min, max } = b;
  const H = max.y - min.y;
  const alongX = max.x - min.x >= max.z - min.z;
  const v = variant % 2;
  const paint = col([0x7a4334, 0x35606c][v]),
    trim = col(0x5a5f6a),
    dark = col(0x30343c);
  const L = alongX ? max.x - min.x : max.z - min.z,
    D = alongX ? max.z - min.z : max.x - min.x;
  // Bauteil in Kiosk-Koordinaten: a entlang der langen Seite, d Tiefe von der Vorderseite (0) nach hinten (D)
  const P = (a: number, y: number, d: number) => (alongX ? new THREE.Vector3(min.x + a, min.y + y, max.z - d) : new THREE.Vector3(max.x - d, min.y + y, max.z - a));
  const put = (m: MaterialId | 'paint', a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, c: THREE.Color, skip = false) => {
    const p = P(a0, y0, d0),
      q = P(a1, y1, d1);
    box(m, Math.min(p.x, q.x), p.y, Math.min(p.z, q.z), Math.max(p.x, q.x), q.y, Math.max(p.z, q.z), c, skip);
  };
  const Y = new THREE.Vector3(0, 1, 0);
  const A = P(1, 0, 0).sub(P(0, 0, 0)),
    B = P(0, 0, 1).sub(P(0, 0, 0));
  const sg = H - 0.5,
    in1 = 0.1;
  put('concrete_dark', 0, L, 0, 0.16, 0, D, col(0x9a9ca6), true);
  put('paint', in1, L - in1, 0.16, sg, in1, D - in1, paint);
  // Eckpfosten, Schriftband, Dach
  for (const a of [0, L - 0.12]) for (const d of [0, D - 0.12]) put('paint', a, a + 0.12, 0.16, sg, d, d + 0.12, trim);
  put('paint', 0, L, sg, H - 0.1, 0, D, dark);
  put('paint', 0, L, H - 0.1, H, 0, D, trim);
  // Vorderseite: Auslage hinter Rahmen, Theke, daneben Tür
  const w0 = 0.3,
    w1 = L * 0.68,
    y0 = 1.02,
    y1 = sg - 0.1;
  put('paint', w0 - 0.07, w1 + 0.07, y0 - 0.07, y1 + 0.07, 0.05, in1, trim);
  lights.add(P(w0, y0, 0.046), A.clone().multiplyScalar(w1 - w0), Y.clone().multiplyScalar(y1 - y0), AREA.shop(v));
  put('paint', w0 - 0.12, w1 + 0.12, y0 - 0.14, y0 - 0.07, 0, in1, col(0xb8bcc6));
  put('paint', (w0 + w1) / 2 - 0.02, (w0 + w1) / 2 + 0.02, y0, y1, 0.02, 0.05, trim);
  put('paint', w1 + 0.3, L - 0.24, 0.18, 2.1, 0.06, in1, col(0x747a86));
  put('paint', L - 0.36, L - 0.32, 0.95, 1.2, 0.02, 0.06, col(0xd0d4dc));
  // Rückseite: heruntergelassenes Rolltor
  const slats = Math.floor((sg - 0.36) / 0.11);
  for (let i = 0; i < slats; i++) put('paint', 0.3, L - 0.3, 0.2 + i * 0.11, 0.29 + i * 0.11, D - in1, D - 0.055, col(0x8e94a0, 0.86 + 0.2 * rnd(variant, i, 7)));
  // Stirnseiten: Automat und Lüftung
  const mid = D / 2,
    vw = 0.5;
  put('paint', L - in1, L - 0.05, 0.2, 2.0, mid - vw - 0.06, mid + vw + 0.06, trim);
  lights.add(P(L - 0.046, 0.34, mid - vw), B.clone().multiplyScalar(2 * vw), Y.clone().multiplyScalar(1.6), AREA.vend());
  for (let i = 0; i < 9; i++) put('paint', 0.05, in1, 0.6 + i * 0.12, 0.67 + i * 0.12, mid - 0.7, mid + 0.7, trim);
  // Leuchtschrift vorn und hinten, Lichtkanten seitlich
  const sh = 0.36,
    sy = sg + 0.02;
  const sw = Math.min(L - 0.3, (sh * 1024) / 160);
  lights.add(P((L - sw) / 2, sy, -0.006), A.clone().multiplyScalar(sw), Y.clone().multiplyScalar(sh), AREA.sign(v));
  lights.add(P((L + sw) / 2, sy, D + 0.006), A.clone().multiplyScalar(-sw), Y.clone().multiplyScalar(sh), AREA.sign(v));
  const led: MaterialId = v ? 'neon_cyan' : 'neon_amber';
  for (const a of [-0.006, L - 0.03]) put(led, a, a + 0.036, sg + 0.03, sg + 0.07, 0.1, D - 0.1, col(0xffffff));
}

let kioskMat: THREE.MeshStandardMaterial | null = null;
export function kioskMaterial() {
  if (kioskMat) return kioskMat;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1024;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#05060a';
  c.fillRect(0, 0, 1024, 1024);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  KIOSK_NAMES.forEach(([text, a, b], v) => {
    const [x, y, w, h] = AREA.sign(v);
    c.fillStyle = '#0b0d14';
    c.fillRect(x, y, w, h);
    c.font = '900 112px system-ui, sans-serif';
    c.shadowColor = a;
    c.shadowBlur = 34;
    c.fillStyle = a;
    c.fillText(text, x + w / 2, y + h / 2 + 6, w - 60);
    c.shadowBlur = 0;
    c.fillStyle = '#fff6ea';
    c.globalAlpha = 0.55;
    c.fillText(text, x + w / 2, y + h / 2 + 6, w - 60);
    c.globalAlpha = 1;
    c.fillStyle = b;
    c.fillRect(x + 12, y + 8, w - 24, 5);
    c.fillRect(x + 12, y + h - 13, w - 24, 5);
  });
  // Auslagen: warm bzw. kühl beleuchtete Regale mit Ware
  for (const v of [0, 1]) {
    const [x, y, w, h] = AREA.shop(v);
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, v ? '#cfeff5' : '#ffe2ae');
    g.addColorStop(1, v ? '#4d7c8a' : '#a4622c');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    const rows = 4;
    for (let r = 0; r < rows; r++) {
      const by = y + 92 + r * 104;
      c.fillStyle = 'rgba(20,16,14,0.75)';
      c.fillRect(x, by, w, 9);
      let px = x + 10;
      for (let i = 0; px < x + w - 26; i++) {
        const k = hash32(v, r, i);
        const bw = 16 + (k % 26),
          bh = 34 + ((k >>> 6) % 36);
        c.fillStyle = `hsl(${(k >>> 3) % 360} ${45 + ((k >>> 9) % 35)}% ${30 + ((k >>> 12) % 30)}%)`;
        if ((k >>> 15) % 3 === 0) {
          c.beginPath();
          c.arc(px + bw / 2, by - bh * 0.35, bh * 0.35, 0, 7);
          c.fill();
        } else c.fillRect(px, by - bh, bw, bh);
        c.fillStyle = 'rgba(255,255,255,0.55)';
        c.fillRect(px + 3, by - bh * 0.6, bw - 6, 6);
        px += bw + 7;
      }
    }
    // Preistafel oben
    c.fillStyle = 'rgba(8,10,16,0.88)';
    c.fillRect(x + 8, y + 6, w - 16, 30);
    c.fillStyle = v ? '#8ff3ff' : '#ffcf6a';
    c.font = '700 20px system-ui, sans-serif';
    c.fillText(v ? 'KABEL 4 · AKKU 12 · TEE 3' : 'RAMEN 6 · UDON 7 · TEE 2', x + w / 2, y + 22, w - 30);
  }
  {
    const [x, y, w, h] = AREA.vend();
    c.fillStyle = '#e8f6ff';
    c.fillRect(x, y, w, h);
    c.fillStyle = '#d0245a';
    c.fillRect(x, y, w, 74);
    c.fillStyle = '#fff';
    c.font = '900 50px system-ui, sans-serif';
    c.fillText('KALT', x + w / 2, y + 40);
    for (let r = 0; r < 5; r++)
      for (let i = 0; i < 6; i++) {
        const k = hash32(9, r, i);
        c.fillStyle = `hsl(${(k % 14) * 26} 75% 45%)`;
        c.fillRect(x + 16 + i * 38, y + 92 + r * 72, 26, 50);
        c.fillStyle = 'rgba(255,255,255,0.7)';
        c.fillRect(x + 19 + i * 38, y + 108 + r * 72, 20, 10);
      }
    for (let r = 0; r < 5; r++) {
      c.fillStyle = 'rgba(30,40,56,0.8)';
      c.fillRect(x, y + 146 + r * 72, w, 7);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return (kioskMat = new THREE.MeshStandardMaterial({ color: 0x101010, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.25, roughness: 0.25 }));
}
