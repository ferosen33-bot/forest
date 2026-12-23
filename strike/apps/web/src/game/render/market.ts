import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hash32 } from '@strike/shared';

/**
 * Marktstand und Teppich (prozedural). Der Stand füllt die Kollision aus COVER_PARTS.stall: Tisch 2,4 × 0,9 m,
 * Stoffdach auf 2,2–2,45 m (kollidiert ebenfalls, damit es niemanden nur optisch verdeckt). Vorderseite nach −Z.
 */

type RGB = [number, number, number];
const WOOD: RGB[] = [
  [0.36, 0.22, 0.12],
  [0.42, 0.27, 0.15],
  [0.31, 0.19, 0.11],
];
/** Waren: Früchte als Kugeln, Gewürze als Kegel */
const FRUIT: RGB[] = [
  [0.86, 0.36, 0.05],
  [0.88, 0.7, 0.08],
  [0.5, 0.05, 0.06],
  [0.24, 0.4, 0.08],
  [0.3, 0.14, 0.05],
];
const SPICE: RGB[] = [
  [0.75, 0.42, 0.04],
  [0.55, 0.1, 0.03],
  [0.3, 0.3, 0.08],
  [0.62, 0.55, 0.3],
];

function tint(g: THREE.BufferGeometry, c: RGB, v = 1) {
  const f = g.index ? g.toNonIndexed() : g;
  const n = f.getAttribute('position').count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c[0] * v, c[1] * v, c[2] * v], i * 3);
  f.setAttribute('color', new THREE.BufferAttribute(a, 3));
  f.deleteAttribute('uv');
  return f;
}
const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: RGB, v = 1) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, v);

/** Ware und Holzteile eines Stands als ein Netz mit Eckfarben */
export function stallGeometry(seed: number): THREE.BufferGeometry {
  const r = (k: number) => (hash32(seed, k, 5) % 1000) / 1000;
  const out: THREE.BufferGeometry[] = [];
  const wood = (k: number) => WOOD[Math.floor(r(k) * WOOD.length)];
  // Tischbeine, Zargen, Platte aus Brettern
  for (const x of [-1.12, 1.12]) for (const z of [-0.37, 0.37]) out.push(box(x, 0.36, z, 0.08, 0.72, 0.08, WOOD[2]));
  for (let i = 0; i < 5; i++) out.push(box(0, 0.74, -0.36 + i * 0.18, 2.4, 0.035, 0.172, wood(i), 0.85 + r(i + 9) * 0.3));
  // Vorderblende aus senkrechten Brettern (blickdicht wie die Kollision)
  for (let i = 0; i < 12; i++) out.push(box(-1.1 + i * 0.2, 0.37, -0.42, 0.19, 0.7, 0.03, wood(20 + i), 0.75 + r(40 + i) * 0.35));
  for (const x of [-1.17, 1.17]) out.push(box(x, 0.37, 0, 0.03, 0.7, 0.8, WOOD[0]));
  // Pfosten und Dachlatten
  for (const x of [-1.22, 1.22]) {
    out.push(box(x, 1.1, -0.42, 0.05, 2.2, 0.05, WOOD[2]));
    out.push(box(x, 1.2, 0.42, 0.05, 2.4, 0.05, WOOD[2]));
  }
  // Auslage: fünf flache Kisten, nach vorn geneigt
  for (let i = 0; i < 5; i++) {
    const x = -0.94 + i * 0.47;
    const parts: THREE.BufferGeometry[] = [box(0, 0.01, 0, 0.43, 0.02, 0.62, WOOD[1])];
    for (const s of [-1, 1]) {
      parts.push(box(s * 0.21, 0.06, 0, 0.02, 0.1, 0.62, WOOD[1]));
      parts.push(box(0, 0.06, s * 0.3, 0.43, 0.1, 0.02, WOOD[1]));
    }
    if (r(60 + i) < 0.4) {
      // Gewürze: zwei Haufen in Säckchen
      for (const [k, z] of [-0.15, 0.15].entries()) {
        const c = SPICE[Math.floor(r(70 + i * 2 + k) * SPICE.length)];
        parts.push(tint(new THREE.ConeGeometry(0.16, 0.17, 14).translate(0, 0.13, z), c));
      }
    } else {
      const c = FRUIT[Math.floor(r(80 + i) * FRUIT.length)];
      const rad = 0.045 + r(90 + i) * 0.015;
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 6; b++) {
          const j = hash32(seed, i, a, b);
          parts.push(tint(new THREE.IcosahedronGeometry(rad, 1).translate(-0.15 + a * 0.1 + ((j % 9) - 4) * 0.003, 0.07 + rad * 0.6, -0.24 + b * 0.096 + (((j >> 5) % 9) - 4) * 0.003), c, 0.8 + ((j >> 9) % 40) / 100));
        }
    }
    const g = mergeGeometries(parts)!;
    parts.forEach((p) => p.dispose());
    out.push(g.rotateX(-0.2).translate(x, 0.8, 0.02));
  }
  const g = mergeGeometries(out)!;
  out.forEach((p) => p.dispose());
  return g;
}

/** Leicht durchhängendes Stoffdach mit Volant, Streifen quer */
export function canopyGeometry(): THREE.BufferGeometry {
  const NX = 16,
    NZ = 10;
  const g = new THREE.PlaneGeometry(2.6, 1.7, NX, NZ);
  const p = g.getAttribute('position') as THREE.BufferAttribute,
    uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      t = p.getY(i) / 1.7 + 0.5; // 0 = vorn, 1 = hinten
    const s = Math.sin(((x + 1.3) / 2.6) * Math.PI);
    if (t < 0.12) p.setXYZ(i, x, 2.2 + (t / 0.12 - 1) * 0.16 + 0.02 * Math.cos(x * 9), -0.8);
    else {
      const q = (t - 0.12) / 0.88;
      p.setXYZ(i, x, 2.2 + q * 0.24 - s * Math.sin(q * Math.PI) * 0.07, -0.8 + q * 1.5);
    }
    uv.setXY(i, (x + 1.3) / 2.6, t);
  }
  g.computeVertexNormals();
  return g;
}

const texCache = new Map<string, THREE.CanvasTexture>();
function canvasTex(key: string, w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
  const hit = texCache.get(key);
  if (hit) return hit;
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  paint(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}
const css = (c: number) => '#' + c.toString(16).padStart(6, '0');
function weave(c: CanvasRenderingContext2D, w: number, h: number, k = 0.1) {
  for (let y = 0; y < h; y += 2) {
    c.fillStyle = `rgba(0,0,0,${(k * ((y * 7919) % 17)) / 17})`;
    c.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 2) {
    c.fillStyle = `rgba(255,240,210,${(k * 0.7 * ((x * 104729) % 13)) / 13})`;
    c.fillRect(x, 0, 1, h);
  }
}

export function canopyTexture(color: number) {
  return canvasTex(`canopy:${color}`, 256, 128, (c) => {
    c.fillStyle = '#e6d9bd';
    c.fillRect(0, 0, 256, 128);
    c.fillStyle = css(color);
    for (let i = 0; i < 4; i++) c.fillRect(i * 64, 0, 32, 128);
    weave(c, 256, 128, 0.16);
  });
}

/** Teppich mit Bordüre, Medaillon und Fransen; Muster aus der Grundfarbe */
export function rugTexture(color: number, seed: number) {
  return canvasTex(`rug:${color}:${seed % 3}`, 512, 768, (c) => {
    const base = new THREE.Color(color),
      dark = '#' + base.clone().multiplyScalar(0.35).getHexString(),
      cream = '#dcc79a',
      acc = ['#1e3a52', '#2f4a34', '#5a2b16'][seed % 3];
    // Fransen
    c.fillStyle = cream;
    for (let x = 6; x < 506; x += 7) c.fillRect(x, 0, 3, 768);
    c.fillStyle = '#' + base.getHexString();
    c.fillRect(0, 18, 512, 732);
    const frame = (m: number, w: number, col: string) => {
      c.strokeStyle = col;
      c.lineWidth = w;
      c.strokeRect(m, 18 + m, 512 - 2 * m, 732 - 2 * m);
    };
    frame(14, 10, dark);
    frame(38, 26, acc);
    frame(62, 5, cream);
    frame(80, 4, dark);
    // Rautenkette in der Bordüre
    c.fillStyle = cream;
    const dia = (x: number, y: number, r: number) => {
      c.beginPath();
      c.moveTo(x, y - r);
      c.lineTo(x + r, y);
      c.lineTo(x, y + r);
      c.lineTo(x - r, y);
      c.fill();
    };
    for (let x = 54; x < 480; x += 27) dia(x, 56, 7), dia(x, 712, 7);
    for (let y = 56; y < 712; y += 27) dia(38, y, 7), dia(474, y, 7);
    // Feld: versetzte Rauten, Medaillon in der Mitte
    for (let j = 0; j < 9; j++)
      for (let i = 0; i < 5; i++) {
        c.fillStyle = (i + j) % 2 ? dark : acc;
        dia(120 + i * 68 + (j % 2) * 34 - 17, 130 + j * 63, 15);
        c.fillStyle = cream;
        dia(120 + i * 68 + (j % 2) * 34 - 17, 130 + j * 63, 5);
      }
    for (const [r, col] of [[150, dark], [132, acc], [104, cream], [92, '#' + base.getHexString()], [54, dark], [30, cream]] as const) {
      c.fillStyle = col;
      c.beginPath();
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2,
          q = r * (k % 2 ? 0.8 : 1);
        c.lineTo(256 + Math.cos(a) * q * 0.85, 384 + Math.sin(a) * q * 1.2);
      }
      c.fill();
    }
    weave(c, 512, 768, 0.2);
    // ausgeblichen und staubig, zur Mitte hin stärker
    c.fillStyle = 'rgba(150,132,108,0.3)';
    c.fillRect(0, 0, 512, 768);
    const worn = c.createRadialGradient(256, 384, 60, 256, 384, 380);
    worn.addColorStop(0, 'rgba(168,148,120,0.26)');
    worn.addColorStop(1, 'rgba(60,48,36,0.22)');
    c.fillStyle = worn;
    c.fillRect(0, 0, 512, 768);
    // Abnutzung
    for (let k = 0; k < 60; k++) {
      const h = hash32(seed, k);
      c.fillStyle = `rgba(214,196,160,${0.02 + (h % 40) / 900})`;
      c.beginPath();
      c.ellipse(h % 512, (h >>> 9) % 768, 20 + (h % 50), 14 + ((h >>> 4) % 40), 0, 0, 7);
      c.fill();
    }
  });
}
