import * as THREE from 'three';
import { COND, SANS, disc, fill, text, type Ctx } from './placeInk';

/** Schilder über den Schaltkästen (controlsFx.ts), auf jeder Map gleich, damit man sie wiedererkennt */
export type ControlSign = 'gate' | 'lock' | 'roll' | 'veil' | 'light' | 'mist';

const W = 512,
  H = 162;
type Draw = (c: Ctx, x: number, y: number, r: number) => void;
const SIGNS: Record<ControlSign, { title: string; sub: string; bg: string; ink: string; mark: string; draw: Draw }> = {
  gate: { title: 'BULKHEAD', sub: 'Taste schließt und öffnet', bg: '#3a2a10', ink: '#fff0d0', mark: '#f0a83a', draw: arrows(1, 0) },
  lock: { title: 'AIRLOCK', sub: 'Immer nur eine Tür offen', bg: '#10324a', ink: '#e4f4ff', mark: '#5cc4ff', draw: arrows(1, 0) },
  roll: { title: 'SHUTTER', sub: 'Drücken · Halt · Umkehren', bg: '#3a2a10', ink: '#fff0d0', mark: '#f0a83a', draw: arrows(0, 1) },
  veil: { title: 'CURTAIN', sub: 'Nimmt nur die Sicht', bg: '#4a1a1e', ink: '#ffe9d0', mark: '#f0b060', draw: folds },
  light: { title: 'LIGHTS', sub: 'Ganzes Parkhaus', bg: '#1a2236', ink: '#e8eeff', mark: '#ffd84a', draw: bulb },
  mist: { title: 'IRRIGATION', sub: 'Kuppel · Düsen 1–4', bg: '#12382c', ink: '#eaf6ee', mark: '#5fe0a0', draw: drop },
};

function arrows(dx: number, dy: number): Draw {
  return (c, x, y, r) => {
    for (const s of [-1, 1]) {
      const a = Math.atan2(dy * s, dx * s);
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.fillRect(r * 0.12, -r * 0.12, r * 0.5, r * 0.24);
      c.beginPath();
      c.moveTo(r * 0.95, 0);
      c.lineTo(r * 0.52, -r * 0.36);
      c.lineTo(r * 0.52, r * 0.36);
      c.fill();
      c.restore();
    }
  };
}
function folds(c: Ctx, x: number, y: number, r: number) {
  c.fillRect(x - r, y - r * 0.85, r * 2, r * 0.16);
  for (let i = 0; i < 5; i++) {
    c.beginPath();
    c.ellipse(x - r * 0.76 + i * r * 0.38, y + r * 0.1, r * 0.13, r * 0.72, 0, 0, 7);
    c.fill();
  }
}
function bulb(c: Ctx, x: number, y: number, r: number) {
  disc(c, c.fillStyle as string, x, y - r * 0.14, r * 0.52);
  c.fillRect(x - r * 0.24, y + r * 0.42, r * 0.48, r * 0.32);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 6.283;
    if (Math.sin(a) > 0.8) continue;
    c.save();
    c.translate(x, y - r * 0.14);
    c.rotate(a);
    c.fillRect(r * 0.68, -r * 0.05, r * 0.26, r * 0.1);
    c.restore();
  }
}
function drop(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.moveTo(x, y - r * 0.95);
  c.bezierCurveTo(x + r * 0.3, y - r * 0.35, x + r * 0.62, y, x + r * 0.62, y + r * 0.3);
  c.arc(x, y + r * 0.3, r * 0.62, 0, Math.PI);
  c.bezierCurveTo(x - r * 0.62, y, x - r * 0.3, y - r * 0.35, x, y - r * 0.95);
  c.fill();
}

const mats = new Map<ControlSign, THREE.MeshStandardMaterial>();
export function controlSign(kind: ControlSign): THREE.MeshStandardMaterial {
  let m = mats.get(kind);
  if (m) return m;
  const s = SIGNS[kind],
    cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  fill(c, s.bg, 0, 0, W, H);
  fill(c, s.mark, 0, 0, W, 5);
  fill(c, s.mark, 0, H - 5, W, 5);
  c.fillStyle = s.mark;
  s.draw(c, H * 0.52, H * 0.5, H * 0.32);
  c.fillStyle = s.ink;
  text(c, s.title, H * 1.02, H * 0.41, W - H * 1.15, H * 0.42, SANS, 'left');
  c.globalAlpha = 0.8;
  text(c, s.sub, H * 1.04, H * 0.76, W - H * 1.2, H * 0.19, COND, 'left');
  const map = new THREE.CanvasTexture(cv);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  m = new THREE.MeshStandardMaterial({ map, roughness: 0.55 });
  m.name = `controlSign:${kind}`;
  mats.set(kind, m);
  return m;
}
