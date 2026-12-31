/**
 * Zeichen der beiden Seiten als Linienzug, x 0–1, y −1–1.
 * KRAWALL: ein Ausschlag, der aus dem Bild springt. DEAD AIR: eine Linie, auf der nichts mehr kommt.
 * tools/assets/prepare_figures.py (patch) zeichnet dieselben Punkte auf die Kleidung.
 */
export const KRAWALL_WAVE = [0, 0, 0.13, 0, 0.2, -0.3, 0.27, 0.42, 0.36, -0.98, 0.46, 0.94, 0.55, -0.72, 0.63, 0.86, 0.71, -0.36, 0.78, 0.2, 0.85, 0, 1, 0];
export const DEAD_AIR_WAVE = [0, 0, 0.12, 0, 0.16, -0.34, 0.205, 0.26, 0.24, 0, 1, 0];

/** Linienzug ab (x, y = Mittellinie), w breit, h halbe Höhe; Farbe und Strichstärke stellt der Aufrufer ein */
export function wave(g: CanvasRenderingContext2D, pts: readonly number[], x: number, y: number, w: number, h: number) {
  g.beginPath();
  for (let i = 0; i < pts.length; i += 2) g.lineTo(x + pts[i] * w, y + pts[i + 1] * h);
  g.stroke();
}
