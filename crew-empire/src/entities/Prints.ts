// Aufdrucke auf T-Shirts und Hoodies: vier eigene Motive in einem Textur-Atlas. Reines Weiß in der Textur
// ist Schrift und wird im Shader in die Druckfarbe (hell oder dunkel, je nach Stoff) umgefärbt.
import * as THREE from 'three';
import type { Outfit } from './CharacterModel';

export const PRINTS = ['Ohne', 'Sunset', 'Crew', 'Retro', 'Surf'] as const;

/** Motiv 0..4 (0 = ohne): gewählt, sonst für Passanten fest aus dem Aussehen (etwa die Hälfte mit Druck) */
export function printOf(o: Outfit): number {
  if (o.print !== undefined) return Math.max(0, Math.min(4, Math.round(o.print)));
  let h = 11;
  for (const ch of `${o.jacket}|${o.hair}|${o.shoes}`) h = (h * 33 + ch.charCodeAt(0)) | 0;
  h = Math.abs(h);
  return h % 2 === 0 ? 0 : 1 + ((h >> 3) % 4);
}

let atlas: THREE.CanvasTexture | null = null;
export function printAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S * 4; cv.height = S;
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, cv.width, cv.height);
  const text = (t: string, x: number, y: number, size: number, weight = '900', spacing = 0) => {
    g.font = `${weight} ${size}px sans-serif`;
    // nie über das eigene Feld hinaus (sonst blutet das Motiv in das Nachbarfeld)
    const full = [...t].reduce((a, ch) => a + g.measureText(ch).width + spacing, -spacing);
    if (full > S * 0.86) { const k = (S * 0.86) / full; size *= k; spacing *= k; g.font = `${weight} ${size}px sans-serif`; }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ffffff';
    if (!spacing) { g.fillText(t, x, y); return; }
    const w = [...t].reduce((a, ch) => a + g.measureText(ch).width + spacing, -spacing);
    let cx = x - w / 2;
    g.textAlign = 'left';
    for (const ch of t) { g.fillText(ch, cx, y); cx += g.measureText(ch).width + spacing; }
  };
  // 1) Sunset: Sonne mit Streifen, Palme, Schriftzug
  {
    const ox = 0, cx = ox + S / 2;
    const sun = g.createLinearGradient(0, 40, 0, 170);
    sun.addColorStop(0, '#ffd23f'); sun.addColorStop(0.55, '#ff7a3d'); sun.addColorStop(1, '#ff2e7e');
    g.save();
    g.beginPath(); g.arc(cx, 112, 70, 0, Math.PI * 2); g.clip();
    g.fillStyle = sun; g.fillRect(cx - 72, 40, 144, 144);
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 5; i++) g.fillRect(cx - 80, 128 + i * 11, 160, 3 + i);
    g.restore();
    g.fillStyle = '#152238';
    g.beginPath(); g.moveTo(cx + 22, 182); g.quadraticCurveTo(cx + 30, 120, cx + 18, 70); g.lineTo(cx + 24, 70); g.quadraticCurveTo(cx + 38, 120, cx + 30, 182); g.fill();
    for (const [a, l] of [[-2.6, 46], [-2.0, 52], [-1.2, 50], [-0.5, 44], [0.2, 36]] as [number, number][]) {
      g.beginPath(); g.moveTo(cx + 21, 70);
      g.quadraticCurveTo(cx + 21 + Math.cos(a) * l * 0.6, 70 + Math.sin(a) * l * 0.6 - 10, cx + 21 + Math.cos(a) * l, 70 + Math.sin(a) * l + 12);
      g.lineWidth = 7; g.strokeStyle = '#152238'; g.stroke();
    }
    text('SOLARA BAY', cx, 214, 34, '900', 2);
  }
  // 2) Crew: große Blockschrift
  {
    const cx = S + S / 2;
    text('CREW', cx, 108, 92, '900', 4);
    g.fillStyle = '#ff3d8b'; g.fillRect(cx - 96, 160, 192, 8);
    text('EST. 2026  ·  SOLARA', cx, 196, 20, '700', 3);
  }
  // 3) Retro: Streifen-Bogen in Küstenfarben
  {
    const cx = 2 * S + S / 2;
    const cols = ['#ff2e63', '#ff8a00', '#ffd23f', '#08d9d6'];
    cols.forEach((c, i) => {
      g.beginPath(); g.arc(cx, 170, 100 - i * 18, Math.PI, 0); g.lineWidth = 14; g.strokeStyle = c; g.stroke();
    });
    text('SB', cx, 150, 48, '900', 2);
    text('SINCE 1986', cx, 206, 22, '700', 4);
  }
  // 4) Surf-Club: Wellen und Kreis-Schriftzug
  {
    const cx = 3 * S + S / 2;
    g.beginPath(); g.arc(cx, 118, 84, 0, Math.PI * 2); g.lineWidth = 6; g.strokeStyle = '#ffffff'; g.stroke();
    g.save(); g.beginPath(); g.arc(cx, 118, 78, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#0aa5c0';
    for (let k = 0; k < 3; k++) {
      g.beginPath(); g.moveTo(cx - 90, 140 + k * 18);
      for (let x = -90; x <= 90; x += 6) g.lineTo(cx + x, 140 + k * 18 + Math.sin(x / 14 + k) * 7);
      g.lineTo(cx + 90, 210); g.lineTo(cx - 90, 210); g.closePath();
      g.globalAlpha = 0.55 + k * 0.2; g.fill();
    }
    g.restore(); g.globalAlpha = 1;
    text('SURF', cx, 100, 46, '900', 3);
    text('CLUB', cx, 222, 26, '800', 8);
  }
  atlas = new THREE.CanvasTexture(cv);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.anisotropy = 4;
  return atlas;
}
