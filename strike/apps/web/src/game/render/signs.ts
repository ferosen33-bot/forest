import * as THREE from 'three';
import { hash32 } from '@strike/shared';
import { SIGN_GROUPS, SIGN_TEXTS, type SignGroup, type SignQuad } from './facades';

/**
 * Ladenschilder: Schrift-Atlas (Canvas, zur Laufzeit gezeichnet – keine Bilddateien) und die Schriftfelder als
 * zusammengefasste Meshes (höchstens zwei Draw Calls: beleuchtet / unbeleuchtet).
 *
 * Atlas: 2 Spalten à 512×128 px, 4 Zeilen je Gruppe, Feld = signCell(Gruppe, i) aus facades.ts.
 */
const CELL_W = 512,
  CELL_H = 128,
  COLS = 2;
/** erst beim Zeichnen ausgewertet: facades.ts und diese Datei laden einander */
const rows = () => SIGN_GROUPS.length * 4;

const NEON_COLORS = ['#ff3fb4', '#2fe6ff', '#ffb02e', '#7dff5a', '#b46bff', '#ff5a4a'];

let atlas: THREE.CanvasTexture | null = null;

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: string, maxW: number, maxH: number, family: string) {
  let size = maxH;
  ctx.font = `${weight} ${size}px ${family}`;
  const w = ctx.measureText(text).width;
  if (w > maxW) size = Math.floor((size * maxW) / w);
  ctx.font = `${weight} ${size}px ${family}`;
  return size;
}

/** Abnutzung: kleine Fehlstellen in Schrift und Rand (deterministisch). */
function weather(ctx: CanvasRenderingContext2D, x: number, y: number, seed: number, amount: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < amount; i++) {
    const h = hash32(seed, i, 7);
    const px = x + (h % CELL_W),
      py = y + ((h >>> 10) % CELL_H);
    const r = 0.6 + ((h >>> 20) % 30) / 10;
    ctx.globalAlpha = 0.35 + ((h >>> 26) % 50) / 100;
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCell(ctx: CanvasRenderingContext2D, g: SignGroup, i: number, text: string) {
  const cell = SIGN_GROUPS.indexOf(g) * 8 + i;
  const x = (cell % COLS) * CELL_W,
    y = Math.floor(cell / COLS) * CELL_H;
  const cx = x + CELL_W / 2,
    cy = y + CELL_H / 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, CELL_W, CELL_H);
  ctx.clip();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const sans = "'Arial Black', 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif";
  const cond = "'Arial Narrow', 'Roboto Condensed', 'DejaVu Sans Condensed', Arial, sans-serif";
  switch (g) {
    case 'neon': {
      // Leuchtschrift: farbiger Glimmsaum, fast weißer Kern; Hintergrund transparent (Tafel liefert das Dunkel)
      const col = NEON_COLORS[i % NEON_COLORS.length];
      fitFont(ctx, text, '700', CELL_W - 70, 74, sans);
      ctx.lineJoin = 'round';
      ctx.strokeStyle = col;
      ctx.shadowColor = col;
      for (const [blur, lw] of [
        [26, 10],
        [12, 7],
      ] as const) {
        ctx.shadowBlur = blur;
        ctx.lineWidth = lw;
        ctx.strokeText(text, cx, cy + 3);
      }
      ctx.shadowBlur = 6;
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.globalAlpha = 0.85;
      ctx.strokeText(text, cx, cy + 3);
      // Rahmenröhre
      ctx.globalAlpha = 0.9;
      ctx.shadowBlur = 14;
      ctx.lineWidth = 4;
      ctx.strokeStyle = NEON_COLORS[(i + 2) % NEON_COLORS.length];
      ctx.shadowColor = ctx.strokeStyle;
      ctx.strokeRect(x + 14, y + 12, CELL_W - 28, CELL_H - 24);
      break;
    }
    case 'outbreak': {
      // gemalte Ladenbeschriftung, hell auf farbiger Tafel, abgenutzt
      ctx.strokeStyle = 'rgba(240,232,210,0.85)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 12, y + 12, CELL_W - 24, CELL_H - 24);
      fitFont(ctx, text, '700', CELL_W - 80, 70, cond);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillText(text, cx + 3, cy + 6);
      ctx.fillStyle = '#f2ead6';
      ctx.fillText(text, cx, cy + 3);
      weather(ctx, x, y, cell * 977 + 3, 520);
      break;
    }
    case 'arctic': {
      // Behördenschild: dunkelblaue Schrift, roter Streifen links, Nummernfeld
      ctx.fillStyle = '#b3262a';
      ctx.fillRect(x + 10, y + 10, 26, CELL_H - 20);
      ctx.fillStyle = '#18324f';
      ctx.fillRect(x + 10, y + CELL_H - 22, CELL_W - 20, 8);
      fitFont(ctx, text, '700', CELL_W - 110, 64, sans);
      ctx.fillStyle = '#1c3556';
      ctx.fillText(text, cx + 18, cy - 4);
      weather(ctx, x, y, cell * 613 + 1, 90);
      break;
    }
    case 'med': {
      // handgemalt: Schrift mit Schatten, Zierlinien
      ctx.strokeStyle = 'rgba(236,206,140,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 16, y + 14, CELL_W - 32, CELL_H - 28);
      ctx.beginPath();
      ctx.moveTo(x + 40, y + CELL_H - 30);
      ctx.lineTo(x + CELL_W - 40, y + CELL_H - 30);
      ctx.stroke();
      fitFont(ctx, text, 'italic 700', CELL_W - 90, 66, "Georgia, 'Times New Roman', 'DejaVu Serif', serif");
      ctx.fillStyle = 'rgba(0,0,0,0.4)';
      ctx.fillText(text, cx + 3, cy + 2);
      ctx.fillStyle = '#f4dca0';
      ctx.fillText(text, cx, cy - 1);
      weather(ctx, x, y, cell * 331 + 5, 700);
      break;
    }
    case 'garden': {
      // Forschungsgarten: ruhige weiße Schrift, links ein Blatt, darunter eine feine Linie
      ctx.fillStyle = '#eef7f0';
      ctx.beginPath();
      ctx.moveTo(x + 34, cy + 30);
      ctx.bezierCurveTo(x + 20, cy - 14, x + 44, cy - 36, x + 84, cy - 36);
      ctx.bezierCurveTo(x + 88, cy + 6, x + 68, cy + 32, x + 34, cy + 30);
      ctx.fill();
      ctx.strokeStyle = '#2f6a50';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(x + 36, cy + 30);
      ctx.quadraticCurveTo(x + 48, cy + 2, x + 72, cy - 20);
      ctx.stroke();
      fitFont(ctx, text, '600', CELL_W - 140, 58, "'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif");
      ctx.fillText(text, cx + 36, cy + 3);
      ctx.fillRect(x + 104, cy + 40, CELL_W - 136, 3);
      break;
    }
    case 'ind': {
      // Industrie: schwarze Schablonenschrift auf Gelb, Warnstreifen an den Enden
      ctx.fillStyle = '#141414';
      for (const sx of [x + 8, x + CELL_W - 58]) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(sx, y + 8, 50, CELL_H - 16);
        ctx.clip();
        for (let k = -4; k < 8; k++) {
          ctx.beginPath();
          ctx.moveTo(sx + k * 22, y + CELL_H);
          ctx.lineTo(sx + k * 22 + 11, y + CELL_H);
          ctx.lineTo(sx + k * 22 + 11 + CELL_H, y);
          ctx.lineTo(sx + k * 22 + CELL_H, y);
          ctx.fill();
        }
        ctx.restore();
      }
      fitFont(ctx, text, '900', CELL_W - 150, 72, sans);
      ctx.fillText(text, cx, cy + 4);
      weather(ctx, x, y, cell * 211 + 9, 260);
      break;
    }
  }
  ctx.restore();
}

/** Der Schrift-Atlas (einmal pro Sitzung gezeichnet). */
export function signAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = CELL_W * COLS;
  canvas.height = CELL_H * rows();
  const ctx = canvas.getContext('2d')!;
  for (const g of SIGN_GROUPS) SIGN_TEXTS[g].forEach((t, i) => drawCell(ctx, g, i, t));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.name = 'signAtlas';
  return (atlas = tex);
}

/** UV-Rechteck eines Atlasfelds [u0, v0, u1, v1] (v nach oben, flipY). */
export function signUv(cell: number): [number, number, number, number] {
  const col = cell % COLS,
    row = Math.floor(cell / COLS);
  const pad = 2;
  return [(col * CELL_W + pad) / (CELL_W * COLS), 1 - ((row + 1) * CELL_H - pad) / (CELL_H * rows()), ((col + 1) * CELL_W - pad) / (CELL_W * COLS), 1 - (row * CELL_H + pad) / (CELL_H * rows())];
}

/** Geometrie aller Schriftfelder (je Quad 4 Ecken: unten links, unten rechts, oben rechts, oben links). */
export function signGeometry(quads: readonly SignQuad[]): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (const q of quads) {
    const base = pos.length / 3;
    const [u0, v0, u1, v1] = signUv(q.cell);
    const corners: [number, number, number, number][] = [
      [-1, -1, u0, v0],
      [1, -1, u1, v0],
      [1, 1, u1, v1],
      [-1, 1, u0, v1],
    ];
    for (const [a, b, tu, tv] of corners) {
      pos.push(q.c[0] + q.u[0] * a + q.v[0] * b, q.c[1] + q.u[1] * a + q.v[1] * b, q.c[2] + q.u[2] * a + q.v[2] * b);
      nor.push(q.n[0], q.n[1], q.n[2]);
      uv.push(tu, tv);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

let litMat: THREE.MeshBasicMaterial | null = null;
let paintMat: THREE.MeshStandardMaterial | null = null;

/** Material der Schriftfelder: Leuchtschrift (über 1 → Bloom) oder gemalte Schrift (beleuchtet, matt). */
export function signMaterial(lit: boolean): THREE.Material {
  if (lit)
    return (litMat ??= new THREE.MeshBasicMaterial({
      name: 'signLit',
      map: signAtlas(),
      color: new THREE.Color(2.4, 2.4, 2.4),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      fog: true,
    }));
  return (paintMat ??= new THREE.MeshStandardMaterial({
    name: 'signPaint',
    map: signAtlas(),
    transparent: true,
    alphaTest: 0.04,
    depthWrite: false,
    roughness: 0.82,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  }));
}
