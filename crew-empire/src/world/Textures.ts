// Prozedurale Texturen, zur Laufzeit auf <canvas> gemalt.
// Vorteil: keine Downloads, trotzdem PBR-Karten (Farbe, Rauheit, Normalen, Leuchten).
// Später kannst du hier einfach echte Foto-Texturen laden (TextureLoader) und die Funktionen ersetzen.
import * as THREE from 'three';
import { Random } from '../core/Random';

let anisotropy = 4;
export function setTextureAnisotropy(a: number): void {
  anisotropy = a;
}

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas 2D nicht verfügbar');
  return [c, ctx];
}

function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Wandelt eine Graustufen-Höhenkarte (0..1) in eine Normal Map um (Sobel-Filter, kachelbar). */
function heightToNormal(height: Float32Array, size: number, strength: number): THREE.CanvasTexture {
  const [c, ctx] = canvas(size);
  const img = ctx.createImageData(size, size);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, false);
}

/** Kachelbares Wertrauschen mit mehreren Oktaven. */
function fractalNoise(size: number, rng: Random, octaves = 5, baseCells = 4): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const cells = baseCells << o;
    const grid = new Float32Array(cells * cells);
    for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
    const g = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)];
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * cells;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * cells;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * sx;
        const b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * sx;
        out[y * size + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

export interface PbrSet {
  map: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
}

/** Sonnengebleichter Asphalt mit wenigen glatten Stellen (spiegeln nachts das Neon), Rissen und Körnung. */
export function asphalt(size: number, seed = 7): PbrSet {
  const rng = new Random(seed);
  const n = fractalNoise(size, rng, 6, 4);
  const puddles = fractalNoise(size, rng, 3, 3);
  const height = new Float32Array(size * size);

  const [cc, cx] = canvas(size);
  const [rc, rx] = canvas(size);
  const col = cx.createImageData(size, size);
  const rough = rx.createImageData(size, size);

  for (let i = 0; i < size * size; i++) {
    const grain = rng.next();
    const v = n[i];
    const puddle = THREE.MathUtils.smoothstep(puddles[i], 0.7, 0.74);
    // Farbe: dunkles Grau mit Körnung, Pfützen etwas dunkler
    let g = 42 + v * 38 + grain * 18;
    g *= 1 - puddle * 0.25;
    col.data[i * 4] = g;
    col.data[i * 4 + 1] = g;
    col.data[i * 4 + 2] = g * 0.97; // leicht warm
    col.data[i * 4 + 3] = 255;
    // Rauheit: trockener Asphalt rau, Pfützen fast spiegelglatt
    const r = THREE.MathUtils.lerp(0.66 + grain * 0.24, 0.12, puddle);
    rough.data[i * 4] = rough.data[i * 4 + 1] = rough.data[i * 4 + 2] = r * 255;
    rough.data[i * 4 + 3] = 255;
    height[i] = (v * 0.6 + grain * 0.4) * (1 - puddle);
  }
  cx.putImageData(col, 0, 0);
  rx.putImageData(rough, 0, 0);

  // Risse und Flickstellen
  cx.strokeStyle = 'rgba(8,8,10,0.75)';
  for (let k = 0; k < 14; k++) {
    cx.lineWidth = rng.range(0.6, 1.8) * (size / 512);
    cx.beginPath();
    let x = rng.next() * size;
    let y = rng.next() * size;
    cx.moveTo(x, y);
    for (let s = 0; s < 12; s++) {
      x += rng.range(-1, 1) * size * 0.04;
      y += rng.range(-1, 1) * size * 0.04;
      cx.lineTo(x, y);
    }
    cx.stroke();
  }
  for (let k = 0; k < 4; k++) {
    cx.fillStyle = `rgba(${10 + rng.int(0, 10)},${10 + rng.int(0, 10)},${12 + rng.int(0, 10)},0.5)`;
    cx.fillRect(rng.next() * size, rng.next() * size, rng.range(0.05, 0.2) * size, rng.range(0.05, 0.2) * size);
  }

  return { map: toTexture(cc, true), roughnessMap: toTexture(rc, false), normalMap: heightToNormal(height, size, 1.2) };
}

/** Gehwegplatten mit Fugen. */
export function pavement(size: number, seed = 11): PbrSet {
  const rng = new Random(seed);
  const n = fractalNoise(size, rng, 5, 4);
  const tiles = 8;
  const t = size / tiles;
  const height = new Float32Array(size * size);
  const [cc, cx] = canvas(size);
  const [rc, rx] = canvas(size);
  const col = cx.createImageData(size, size);
  const rough = rx.createImageData(size, size);
  const tileShade: number[] = [];
  for (let i = 0; i < tiles * tiles; i++) tileShade.push(rng.range(-12, 12));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const lx = x % t;
      const ly = y % t;
      const edge = Math.min(lx, ly, t - lx, t - ly);
      const joint = edge < size / 512 * 2.2 ? 1 : 0;
      const shade = tileShade[Math.floor(y / t) * tiles + Math.floor(x / t)];
      const g = joint ? 30 : 78 + shade + n[i] * 36 + rng.next() * 10;
      col.data[i * 4] = g;
      col.data[i * 4 + 1] = g * 0.98;
      col.data[i * 4 + 2] = g * 0.95;
      col.data[i * 4 + 3] = 255;
      const r = joint ? 0.95 : 0.55 + n[i] * 0.35;
      rough.data[i * 4] = rough.data[i * 4 + 1] = rough.data[i * 4 + 2] = r * 255;
      rough.data[i * 4 + 3] = 255;
      height[i] = joint ? 0 : 0.7 + n[i] * 0.3;
    }
  }
  cx.putImageData(col, 0, 0);
  rx.putImageData(rough, 0, 0);
  return { map: toTexture(cc, true), roughnessMap: toTexture(rc, false), normalMap: heightToNormal(height, size, 3) };
}

export type FacadeStyle = 'brick' | 'concrete' | 'glass' | 'stucco' | 'deco';

export interface FacadeSet {
  map: THREE.Texture;
  emissiveMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  normalMap: THREE.Texture;
  /** Wie viele Meter eine Textur-Kachel breit/hoch ist. */
  tileWidth: number;
  tileHeight: number;
}

/**
 * Fassade: eine Kachel = 4 Stockwerke × 4 Fensterachsen.
 * Leuchtende Fenster kommen in eine eigene Emissive Map → glühen nachts (Bloom).
 */
export function facade(style: FacadeStyle, size: number, seed: number): FacadeSet {
  const rng = new Random(seed);
  const cols = 4;
  const rows = 4;
  const cw = size / cols;
  const rh = size / rows;
  const [cc, cx] = canvas(size);
  const [ec, ex] = canvas(size);
  const [rc, rx] = canvas(size);
  const height = new Float32Array(size * size).fill(0.6);

  // stucco/deco sind fast weiß: die Pastellfarbe kommt pro Gebäude aus den Vertex-Farben
  const wall: Record<FacadeStyle, string> = {
    brick: '#7a4234',
    concrete: '#8f8d88',
    glass: '#2a3a4d',
    stucco: '#e6e0d6',
    deco: '#f0ece4',
  };
  cx.fillStyle = wall[style];
  cx.fillRect(0, 0, size, size);
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, size, size);
  rx.fillStyle = style === 'glass' ? '#333' : '#e0e0e0';
  rx.fillRect(0, 0, size, size);

  // Wandstruktur
  const n = fractalNoise(size, rng, 5, 8);
  const img = cx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const k = 0.75 + n[i] * 0.5;
    img.data[i * 4] *= k;
    img.data[i * 4 + 1] *= k;
    img.data[i * 4 + 2] *= k;
    height[i] = 0.5 + n[i] * 0.3;
  }
  cx.putImageData(img, 0, 0);

  if (style === 'brick') {
    const bh = size / 64;
    const bw = bh * 2.6;
    for (let y = 0; y < size; y += bh) {
      const off = (Math.floor(y / bh) % 2) * bw * 0.5;
      for (let x = -bw; x < size; x += bw) {
        const v = rng.range(-18, 18);
        cx.fillStyle = `rgba(${110 + v},${52 + v * 0.5},${38 + v * 0.4},0.55)`;
        cx.fillRect(x + off + 1, y + 1, bw - 2, bh - 2);
      }
      for (let x = 0; x < size; x++) {
        for (let yy = Math.floor(y); yy < Math.floor(y) + 1 && yy < size; yy++) height[yy * size + x] = 0.2;
      }
    }
  } else if (style === 'deco') {
    // Art-déco: waagerechte Gesimsbänder ("Augenbrauen") über den Fenstern, senkrechte Lisenen
    for (let r = 0; r < rows; r++) {
      const y = r * rh + rh * 0.12;
      cx.fillStyle = 'rgba(255,255,255,0.55)';
      cx.fillRect(0, y - rh * 0.05, size, rh * 0.05);
      cx.fillStyle = 'rgba(0,0,0,0.22)';
      cx.fillRect(0, y, size, rh * 0.035);
      for (let yy = Math.floor(y - rh * 0.05); yy < y; yy++) for (let x = 0; x < size; x++) height[yy * size + x] = 0.9;
    }
    for (let c = 0; c <= cols; c += 2) {
      cx.fillStyle = 'rgba(255,255,255,0.3)';
      cx.fillRect(c * cw - 4, 0, 8, size);
    }
  } else if (style === 'concrete' || style === 'stucco') {
    // Geschossbänder
    for (let r = 0; r < rows; r++) {
      cx.fillStyle = 'rgba(0,0,0,0.25)';
      cx.fillRect(0, r * rh + rh - rh * 0.06, size, rh * 0.06);
      cx.fillStyle = 'rgba(255,255,255,0.06)';
      cx.fillRect(0, r * rh + rh - rh * 0.09, size, rh * 0.03);
    }
    // Regenschlieren
    for (let k = 0; k < 40; k++) {
      cx.fillStyle = `rgba(0,0,0,${rng.range(0.03, 0.1)})`;
      cx.fillRect(rng.next() * size, rng.next() * size, rng.range(2, 6), rng.range(size * 0.05, size * 0.3));
    }
  }

  const warm = ['#ffd38a', '#ffc46b', '#ffe0a8', '#ffb35c'];
  const cool = ['#9fd4ff', '#c8e6ff', '#8ab8ff'];
  const neonish = ['#ff5fd2', '#7cfff0'];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const glass = style === 'glass';
      const deco = style === 'deco';
      const mx = glass ? cw * 0.06 : deco ? cw * 0.14 : cw * 0.22;
      const myTop = glass ? rh * 0.08 : rh * 0.2;
      const myBot = glass ? rh * 0.08 : rh * 0.28;
      const x = c * cw + mx;
      const y = r * rh + myTop;
      const w = cw - mx * 2;
      const h = rh - myTop - myBot;

      // Fensterrahmen/Laibung
      cx.fillStyle = 'rgba(0,0,0,0.55)';
      cx.fillRect(x - 3, y - 3, w + 6, h + 6);
      // Glas: dunkel mit leichtem Verlauf (Spiegelung)
      const grad = cx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, deco ? '#4fa8b0' : '#3a4a60');
      grad.addColorStop(1, deco ? '#123a44' : '#0c1018');
      cx.fillStyle = grad;
      cx.fillRect(x, y, w, h);
      rx.fillStyle = '#0d0d0d'; // Glas = glatt
      rx.fillRect(x, y, w, h);
      for (let yy = Math.floor(y - 3); yy < y + h + 3; yy++) {
        for (let xx = Math.floor(x - 3); xx < x + w + 3; xx++) {
          if (yy >= 0 && yy < size && xx >= 0 && xx < size) height[yy * size + xx] = 0.05;
        }
      }

      const lit = rng.chance(glass ? 0.35 : 0.42);
      if (lit) {
        const palette = rng.chance(0.08) ? neonish : rng.chance(0.3) ? cool : warm;
        const colr = rng.pick(palette);
        const g2 = ex.createLinearGradient(x, y, x, y + h);
        g2.addColorStop(0, colr);
        g2.addColorStop(1, shade(colr, 0.55));
        ex.fillStyle = g2;
        ex.fillRect(x, y, w, h);
        cx.fillStyle = shade(colr, 0.35);
        cx.fillRect(x, y, w, h);
        // Jalousien / Vorhang / Silhouette für Abwechslung
        const deco = rng.next();
        ex.fillStyle = 'rgba(0,0,0,0.55)';
        if (deco < 0.3) {
          for (let b = y; b < y + h; b += h / 9) ex.fillRect(x, b, w, h / 30);
        } else if (deco < 0.55) {
          ex.fillRect(x, y, w * rng.range(0.2, 0.45), h);
        } else if (deco < 0.65) {
          ex.beginPath();
          ex.ellipse(x + w * 0.5, y + h * 0.55, w * 0.12, h * 0.16, 0, 0, Math.PI * 2);
          ex.fillRect(x + w * 0.36, y + h * 0.66, w * 0.28, h * 0.34);
          ex.fill();
        }
      }
      // Fensterkreuz
      if (!glass) {
        cx.fillStyle = '#1a1a1a';
        cx.fillRect(x + w / 2 - 2, y, 4, h);
        ex.fillStyle = '#000';
        ex.fillRect(x + w / 2 - 2, y, 4, h);
        // Fensterbank
        cx.fillStyle = 'rgba(200,200,200,0.35)';
        cx.fillRect(x - 6, y + h + 3, w + 12, 5);
      }
    }
  }

  return {
    map: toTexture(cc, true),
    emissiveMap: toTexture(ec, true),
    roughnessMap: toTexture(rc, false),
    normalMap: heightToNormal(height, size, style === 'brick' ? 6 : 3),
    tileWidth: 12,
    tileHeight: 13,
  };
}

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return `#${c.getHexString()}`;
}

/** Leuchtschrift für Neonschilder: Text mit Glühen auf transparentem Grund. */
export function neonSign(text: string, color: string, width = 512, height = 128): THREE.CanvasTexture {
  const [c, ctx] = canvas(width, height);
  ctx.clearRect(0, 0, width, height);
  const fontSize = Math.min(height * 0.72, (width * 1.5) / Math.max(3, text.length));
  ctx.font = `900 ${fontSize}px "Arial Black", Impact, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [blur, alpha] of [[28, 0.6], [14, 0.8], [5, 1]] as const) {
    ctx.shadowColor = color;
    ctx.shadowBlur = blur;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = fontSize * 0.09;
    ctx.strokeText(text, width / 2, height / 2);
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = fontSize * 0.03;
  ctx.strokeStyle = '#fff';
  ctx.strokeText(text, width / 2, height / 2);
  return toTexture(c, true, false);
}

/** Weicher, runder Lichtfleck (für Laternenkegel am Boden, Halos, Partikel). */
export function radialGlow(size = 128, inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)'): THREE.CanvasTexture {
  const [c, ctx] = canvas(size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.45)'));
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return toTexture(c, true, false);
}

/** Ring-Textur für Revier-Markierungen am Boden. */
export function ringTexture(size = 256): THREE.CanvasTexture {
  const [c, ctx] = canvas(size);
  const cxp = size / 2;
  const g = ctx.createRadialGradient(cxp, cxp, size * 0.3, cxp, cxp, size * 0.5);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.25)');
  g.addColorStop(0.9, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  // Markierungsstriche
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = size * 0.012;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cxp + Math.cos(a) * size * 0.36, cxp + Math.sin(a) * size * 0.36);
    ctx.lineTo(cxp + Math.cos(a) * size * 0.41, cxp + Math.sin(a) * size * 0.41);
    ctx.stroke();
  }
  return toTexture(c, true, false);
}

/** Dachpappe / Dachkies. */
export function roof(size: number, seed = 23): PbrSet {
  const rng = new Random(seed);
  const n = fractalNoise(size, rng, 5, 6);
  const [cc, cx] = canvas(size);
  const [rc, rx] = canvas(size);
  const col = cx.createImageData(size, size);
  const rough = rx.createImageData(size, size);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const g = 30 + n[i] * 30 + rng.next() * 20;
    col.data[i * 4] = g;
    col.data[i * 4 + 1] = g;
    col.data[i * 4 + 2] = g * 1.04;
    col.data[i * 4 + 3] = 255;
    const r = 0.7 + rng.next() * 0.3 - (n[i] > 0.65 ? 0.5 : 0);
    rough.data[i * 4] = rough.data[i * 4 + 1] = rough.data[i * 4 + 2] = r * 255;
    rough.data[i * 4 + 3] = 255;
    height[i] = rng.next() * 0.5 + n[i] * 0.5;
  }
  cx.putImageData(col, 0, 0);
  rx.putImageData(rough, 0, 0);
  return { map: toTexture(cc, true), roughnessMap: toTexture(rc, false), normalMap: heightToNormal(height, size, 2) };
}

/** Erdgeschoss mit Schaufenstern (eine Kachel = 8 m breit, 4,4 m hoch, zwei Läden). */
export function storefront(width: number, seed = 31): FacadeSet {
  const rng = new Random(seed);
  const height = width / 2;
  const [cc, cx] = canvas(width, height);
  const [ec, ex] = canvas(width, height);
  const [rc, rx] = canvas(width, height);
  cx.fillStyle = '#1b1a1d';
  cx.fillRect(0, 0, width, height);
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, width, height);
  rx.fillStyle = '#b0b0b0';
  rx.fillRect(0, 0, width, height);

  const shopW = width / 2;
  const interiors = ['#ffb35c', '#7fc8ff', '#ffd08a', '#ff6ec7', '#5dffc0', '#ffe07a', '#c08bff'];
  for (let s = 0; s < 2; s++) {
    const x0 = s * shopW;
    // Pfeiler
    cx.fillStyle = '#2b2a2e';
    cx.fillRect(x0, 0, shopW * 0.06, height);
    const lit = rng.chance(0.75);
    const interior = rng.pick(interiors);
    // Schaufenster
    const wx = x0 + shopW * 0.1;
    const wy = height * 0.18;
    const ww = shopW * 0.55;
    const wh = height * 0.62;
    cx.fillStyle = '#0d1016';
    cx.fillRect(wx, wy, ww, wh);
    rx.fillStyle = '#080808';
    rx.fillRect(wx, wy, ww, wh);
    // Tür
    const dx = x0 + shopW * 0.72;
    const dw = shopW * 0.18;
    cx.fillStyle = '#101318';
    cx.fillRect(dx, height * 0.18, dw, height * 0.82);
    rx.fillRect(dx, height * 0.18, dw, height * 0.82);
    if (lit) {
      const g = ex.createLinearGradient(0, wy, 0, wy + wh);
      g.addColorStop(0, interior);
      g.addColorStop(1, shade(interior, 0.35));
      ex.fillStyle = g;
      ex.fillRect(wx, wy, ww, wh);
      ex.fillRect(dx + dw * 0.1, height * 0.24, dw * 0.8, height * 0.7);
      // Regale / Auslagen als Silhouetten
      ex.fillStyle = 'rgba(0,0,0,0.6)';
      for (let k = 0; k < 3; k++) ex.fillRect(wx, wy + wh * (0.35 + k * 0.22), ww, wh * 0.04);
      for (let k = 0; k < 6; k++) {
        ex.fillRect(wx + rng.next() * ww * 0.9, wy + wh * rng.range(0.4, 0.8), ww * 0.05, -wh * rng.range(0.08, 0.18));
      }
      cx.fillStyle = shade(interior, 0.25);
      cx.fillRect(wx, wy, ww, wh);
    } else {
      // Rollladen geschlossen
      cx.fillStyle = '#3a3a3e';
      cx.fillRect(wx, wy, ww, wh);
      cx.fillStyle = 'rgba(0,0,0,0.4)';
      for (let y = wy; y < wy + wh; y += 6) cx.fillRect(wx, y, ww, 2);
      rx.fillStyle = '#707070';
      rx.fillRect(wx, wy, ww, wh);
      // Graffiti-Tag
      cx.strokeStyle = rng.pick(['#e8417a', '#41e8c4', '#f2d03b', '#9b59ff']);
      cx.lineWidth = 4;
      cx.beginPath();
      cx.moveTo(wx + ww * 0.15, wy + wh * 0.6);
      for (let k = 0; k < 8; k++) cx.lineTo(wx + ww * (0.2 + k * 0.08), wy + wh * rng.range(0.3, 0.7));
      cx.stroke();
    }
    // Rahmen
    cx.strokeStyle = '#4a4a50';
    cx.lineWidth = 3;
    cx.strokeRect(wx, wy, ww, wh);
    // Schildband oben
    cx.fillStyle = '#121214';
    cx.fillRect(x0, 0, shopW, height * 0.14);
  }
  return {
    map: toTexture(cc, true),
    emissiveMap: toTexture(ec, true),
    roughnessMap: toTexture(rc, false),
    normalMap: heightToNormal(new Float32Array(16).fill(0.5), 4, 1),
    tileWidth: 8,
    tileHeight: 4.4,
  };
}

/** Sand mit Riffeln. */
export function sand(size: number, seed = 51): PbrSet {
  const rng = new Random(seed);
  const n = fractalNoise(size, rng, 6, 4);
  const [cc, cx] = canvas(size);
  const [rc, rx] = canvas(size);
  const col = cx.createImageData(size, size);
  const rough = rx.createImageData(size, size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const ripple = Math.sin((x / size) * Math.PI * 2 * 9 + n[i] * 9) * 0.5 + 0.5;
      const grain = rng.next();
      const v = 0.82 + n[i] * 0.22 + grain * 0.08 - ripple * 0.05;
      col.data[i * 4] = 236 * v;
      col.data[i * 4 + 1] = 214 * v;
      col.data[i * 4 + 2] = 172 * v;
      col.data[i * 4 + 3] = 255;
      rough.data[i * 4] = rough.data[i * 4 + 1] = rough.data[i * 4 + 2] = 235;
      rough.data[i * 4 + 3] = 255;
      height[i] = ripple * 0.6 + grain * 0.4;
    }
  }
  cx.putImageData(col, 0, 0);
  rx.putImageData(rough, 0, 0);
  return { map: toTexture(cc, true), roughnessMap: toTexture(rc, false), normalMap: heightToNormal(height, size, 1.5) };
}

/** Palmwedel: Mittelrippe mit Fiederblättchen, transparent (Alpha-Test). */
export function palmLeaf(size = 256): THREE.CanvasTexture {
  const [c, ctx] = canvas(size, size);
  ctx.clearRect(0, 0, size, size);
  const rng = new Random(77);
  const mid = size / 2;
  for (let i = 0; i < 46; i++) {
    const t = i / 46;
    const y = size * (0.02 + t * 0.96);
    const len = size * 0.48 * Math.sin(Math.min(1, t * 1.15) * Math.PI) * (0.85 + rng.next() * 0.2);
    for (const side of [-1, 1]) {
      const g = 90 + rng.next() * 60;
      ctx.strokeStyle = `rgb(${40 + rng.next() * 30},${g},${30 + rng.next() * 20})`;
      ctx.lineWidth = size * 0.022;
      ctx.beginPath();
      ctx.moveTo(mid, y);
      ctx.quadraticCurveTo(mid + side * len * 0.5, y + size * 0.01, mid + side * len, y + size * 0.06);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = '#6b6a2a';
  ctx.lineWidth = size * 0.02;
  ctx.beginPath();
  ctx.moveTo(mid, 0);
  ctx.lineTo(mid, size);
  ctx.stroke();
  return toTexture(c, true, false);
}

/** Palmstamm mit Ringen. */
export function palmTrunk(size = 128): THREE.CanvasTexture {
  const [c, ctx] = canvas(size, size);
  ctx.fillStyle = '#8a7356';
  ctx.fillRect(0, 0, size, size);
  const rng = new Random(9);
  for (let y = 0; y < size; y += size / 8) {
    ctx.fillStyle = 'rgba(40,28,18,0.55)';
    ctx.fillRect(0, y, size, size / 40);
    ctx.fillStyle = 'rgba(255,240,210,0.15)';
    ctx.fillRect(0, y + size / 40, size, size / 60);
  }
  for (let k = 0; k < 300; k++) {
    ctx.fillStyle = `rgba(${rng.int(40, 120)},${rng.int(30, 90)},${rng.int(20, 60)},0.25)`;
    ctx.fillRect(rng.next() * size, rng.next() * size, 2, rng.range(2, 8));
  }
  return toTexture(c, true);
}
