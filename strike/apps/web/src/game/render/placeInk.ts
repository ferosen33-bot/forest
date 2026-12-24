import { hash32 } from '@strike/shared';

/** Zeichenhilfen für die Schilder-Atlanten der unverwechselbaren Orte (placeTextures.ts, placeSigns.ts) */
export type Ctx = CanvasRenderingContext2D;
export type Paint = (c: Ctx, w: number, h: number) => void;
export interface Cell {
  w: number;
  h: number;
  paint: Paint;
}

export const SANS = "'Arial Black', 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif";
export const COND = "'Arial Narrow', 'Roboto Condensed', 'DejaVu Sans Condensed', Arial, sans-serif";
export const SERIF = "Georgia, 'Times New Roman', 'DejaVu Serif', serif";
export const rnd = (...k: number[]) => (hash32(...(k as [number, number, number])) % 10000) / 10000;

export function text(c: Ctx, s: string, x: number, y: number, maxW: number, size: number, font = SANS, align: CanvasTextAlign = 'center', weight = '700') {
  c.font = `${weight} ${size}px ${font}`;
  const w = c.measureText(s).width;
  if (w > maxW) c.font = `${weight} ${Math.floor((size * maxW) / w)}px ${font}`;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(s, x, y);
}
export const fill = (c: Ctx, col: string, x: number, y: number, w: number, h: number) => {
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
};
export function disc(c: Ctx, col: string, x: number, y: number, r: number) {
  c.fillStyle = col;
  c.beginPath();
  c.arc(x, y, r, 0, 7);
  c.fill();
}
/** Neonröhre: farbiger Schein, heller Kern */
export function tube(c: Ctx, s: string, x: number, y: number, maxW: number, size: number, col: string) {
  c.save();
  c.font = `700 ${size}px ${SANS}`;
  const w = c.measureText(s).width;
  if (w > maxW) c.font = `700 ${Math.floor((size * maxW) / w)}px ${SANS}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.shadowColor = c.strokeStyle = col;
  for (const [b, l] of [
    [24, 8],
    [10, 6],
  ] as const) {
    c.shadowBlur = b;
    c.lineWidth = l;
    c.strokeText(s, x, y);
  }
  c.shadowBlur = 4;
  c.lineWidth = 2.5;
  c.strokeStyle = '#ffffff';
  c.strokeText(s, x, y);
  c.restore();
}
