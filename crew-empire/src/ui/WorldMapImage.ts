// Landkarte als Bild (einmal gezeichnet): Gelände, Strand, Meer, Straßen, Blöcke aller Städte.
// Minikarte und Handy-Karte legen nur noch ihre Symbole darüber.
import { CITY, type City } from '../world/City';
import { lineX, lineZ, TOWNS, WORLD } from '../world/WorldMap';

/** Ausschnitt des Bildes in Weltkoordinaten */
export const MAP_BOUNDS = { x0: WORLD.minX - 150, x1: CITY.shore + 160, z0: WORLD.minZ - 150, z1: WORLD.maxZ + 150 };
/** Pixel pro Meter */
export const MAP_SCALE = 0.8;

let cached: HTMLCanvasElement | null = null;

export function worldMapImage(city: City): HTMLCanvasElement {
  if (cached) return cached;
  const B = MAP_BOUNDS, k = MAP_SCALE;
  const W = Math.round((B.x1 - B.x0) * k), H = Math.round((B.z1 - B.z0) * k);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d')!;
  ctx.scale(k, k);
  ctx.translate(-B.x0, -B.z0);
  // Land: Norden grün, Süden Wüste
  const grad = ctx.createLinearGradient(0, B.z0, 0, B.z1);
  grad.addColorStop(0, '#4f6b3c');
  grad.addColorStop(0.45, '#6c7a46');
  grad.addColorStop(0.62, '#a8915e');
  grad.addColorStop(1, '#b8915e');
  ctx.fillStyle = grad;
  ctx.fillRect(B.x0, B.z0, B.x1 - B.x0, B.z1 - B.z0);
  // Hügel am Rand (dunkler)
  ctx.fillStyle = 'rgba(40,32,24,0.28)';
  ctx.fillRect(B.x0, B.z0, B.x1 - B.x0, WORLD.minZ - B.z0);
  ctx.fillRect(B.x0, WORLD.maxZ, B.x1 - B.x0, B.z1 - WORLD.maxZ);
  ctx.fillRect(B.x0, WORLD.minZ, WORLD.minX - B.x0, WORLD.maxZ - WORLD.minZ);
  // Strand und Meer
  ctx.fillStyle = '#e8d3a2';
  ctx.fillRect(CITY.half, B.z0, CITY.shore - CITY.half, B.z1 - B.z0);
  ctx.fillStyle = '#0f4c6e';
  ctx.fillRect(CITY.shore, B.z0, B.x1 - CITY.shore, B.z1 - B.z0);
  // Landstraßen
  ctx.strokeStyle = '#4a4e5a';
  ctx.lineWidth = 14;
  ctx.lineCap = 'square';
  ctx.beginPath();
  for (const [i, k2, d] of city.roadMask.segments()) {
    ctx.moveTo(lineX(i), lineZ(k2));
    ctx.lineTo(lineX(i + (d === 0 ? 1 : 0)), lineZ(k2 + (d === 1 ? 1 : 0)));
  }
  ctx.stroke();
  // Städte: Asphaltfläche + Blöcke
  for (const t of TOWNS) {
    const x0 = lineX(t.i0) - 7, x1 = lineX(t.i1) + 7, z0 = lineZ(t.k0) - 7, z1 = lineZ(t.k1) + 7;
    ctx.fillStyle = '#4a4e5a';
    ctx.fillRect(x0, z0, x1 - x0, z1 - z0);
    if (t.style === 'city') continue;
    for (let i = t.i0; i < t.i1; i++) for (let k2 = t.k0; k2 < t.k1; k2++) {
      ctx.fillStyle = t.style === 'desert' ? '#8a6a48' : '#3f5a33';
      ctx.fillRect(lineX(i) + 7, lineZ(k2) + 7, 44, 44);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(lineX(i) + 10.5, lineZ(k2) + 10.5, 37, 37);
    }
  }
  ctx.fillStyle = '#1b1d24';
  for (const b of city.blocks) ctx.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
  ctx.fillStyle = '#c9b48a';
  ctx.fillRect(CITY.half, -CITY.half, 6, CITY.half * 2); // Promenade
  cached = cv;
  return cv;
}

/** Stadt-Beschriftungen (für die Handy-Karte, nicht drehend) */
export function townLabels(): { name: string; x: number; z: number; info: string }[] {
  return TOWNS.map((t) => ({ name: t.name, info: t.info, x: (lineX(t.i0) + lineX(t.i1)) / 2, z: lineZ(t.k0) - 30 }));
}
