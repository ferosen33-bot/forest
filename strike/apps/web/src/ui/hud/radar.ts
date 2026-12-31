import { GROUND, Terrain, worldBounds, type Brush, type MapDef, type MapFloor } from '@strike/shared';

/**
 * Kartenbild der Minimap aus den Laufflächen der Map: Böden hell, Wände und Deckung dunkel, getrennt nach unterer
 * und oberer Ebene. So sind auch überdachte Wege, Brücken und Obergeschosse zu sehen (nicht nur Dächer).
 */

/** ab dieser Bodenhöhe gehört eine Fläche zur oberen Ebene */
export const UPPER_Y = 2.2;
/** größerer Höhenunterschied = andere Ebene (Markierung mit Pfeil) */
export const LEVEL_DY = 2.2;
/** Bildpunkte je Meter des vorgezeichneten Kartenbilds */
export const RADAR_PPM = 8;

export interface RadarShape {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** floor = Boden, wall = blickdicht im Stehen, low = halbhohe Deckung, stairs = Treppe/Rampe */
  kind: 'floor' | 'wall' | 'low' | 'stairs';
  y: number;
  roof?: boolean;
  /** Stufen quer zu dieser Achse */
  axis?: 'x' | 'z';
}

const clip = (b: Pick<Brush, 'min' | 'max'>, f: MapFloor) => ({ x0: Math.max(b.min.x, f.x0), z0: Math.max(b.min.z, f.z0), x1: Math.min(b.max.x, f.x1), z1: Math.min(b.max.z, f.z1) });

/** Formen einer Ebene in Zeichenreihenfolge (0 = unten, 1 = oben) */
export function radarShapes(map: MapDef, level: 0 | 1): RadarShape[] {
  const out: RadarShape[] = [];
  const solid = map.brushes.filter((b) => !b.noCollide && b.mat !== 'clip');
  for (const f of map.floors) {
    if ((f.y >= UPPER_Y ? 1 : 0) !== level) continue;
    out.push({ x0: f.x0, z0: f.z0, x1: f.x1, z1: f.z1, kind: 'floor', y: f.y, roof: !!f.roof });
    for (const b of solid) {
      const c = clip(b, f);
      if (c.x1 - c.x0 < 0.02 || c.z1 - c.z0 < 0.02) continue;
      if (b.style === 'stairs') {
        if (b.min.y < f.y + 1 && b.max.y > f.y) out.push({ ...c, kind: 'stairs', y: b.max.y });
        continue;
      }
      if (b.min.y > f.y + 1 || b.max.y < f.y + 0.5) continue;
      out.push({ ...c, kind: b.max.y > f.y + 1.45 ? 'wall' : 'low', y: b.max.y });
    }
    for (const r of map.ramps) {
      const c = clip(r, f);
      if (c.x1 - c.x0 > 0.02 && c.z1 - c.z0 > 0.02 && r.min.y < f.y + 1 && r.max.y > f.y) out.push({ ...c, kind: 'stairs', y: r.max.y, axis: r.axis });
    }
  }
  return out;
}

/** Farbe je Untergrund: Sand, Wiese, Fels, Weg, Kies */
const LAND: Record<number, [number, number, number]> = { [GROUND.sand]: [176, 158, 118], [GROUND.grass]: [84, 112, 74], [GROUND.rock]: [112, 106, 100], [GROUND.path]: [146, 122, 88], [GROUND.gravel]: [130, 126, 118] };
const LAND_PPM = 3;

/** Gelände von oben: Untergrund, Licht von Nordwesten, helle Uferlinie; unter Wasser läuft es aus */
function drawLand(map: MapDef): HTMLCanvasElement | null {
  const d = map.terrain;
  if (!d) return null;
  const land = new Terrain(d),
    c = document.createElement('canvas'),
    w = (c.width = Math.floor((land.x1 - d.x0) * LAND_PPM)),
    h = (c.height = Math.floor((land.z1 - d.z0) * LAND_PPM)),
    g = c.getContext('2d')!,
    img = g.createImageData(w, h),
    sea = map.hub?.sea ?? -Infinity,
    n = { x: 0, y: 1, z: 0 };
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = d.x0 + (i + 0.5) / LAND_PPM,
        z = d.z0 + (j + 0.5) / LAND_PPM,
        y = land.height(x, z) - sea;
      if (y < -1.2) continue;
      const q = LAND[d.ground[Math.round((z - d.z0) / d.cell) * d.nx + Math.round((x - d.x0) / d.cell)]] ?? LAND[0];
      land.normal(x, z, n);
      const lit = 0.72 + 0.5 * Math.max(0, -0.5 * n.x + 0.7 * n.y - 0.5 * n.z) + Math.min(0.16, Math.max(0, y) * 0.01),
        o = (j * w + i) * 4;
      if (y < 0) img.data.set([120, 178, 186, 150 * (1 + y / 1.2)], o);
      else if (y < 0.22) img.data.set([226, 238, 240, 235], o);
      else img.data.set([q[0] * lit * 0.82, q[1] * lit * 0.82, q[2] * lit * 0.82, 255], o);
    }
  g.putImageData(img, 0, 0);
  return c;
}

export function drawLevel(map: MapDef, level: 0 | 1): HTMLCanvasElement {
  const k = RADAR_PPM;
  const { min, max } = worldBounds(map);
  const c = document.createElement('canvas');
  c.width = Math.ceil((max.x - min.x) * k);
  c.height = Math.ceil((max.z - min.z) * k);
  const g = c.getContext('2d')!;
  g.setTransform(k, 0, 0, k, -min.x * k, -min.z * k);
  const land = level ? null : drawLand(map);
  if (land) g.drawImage(land, map.terrain!.x0, map.terrain!.z0, land.width / LAND_PPM, land.height / LAND_PPM);
  const shapes = radarShapes(map, level);
  // Umriss: alle Böden etwas vergrößert in Linienfarbe, darüber die Flächen
  g.fillStyle = level ? 'rgba(255,214,140,0.95)' : 'rgba(190,232,255,0.85)';
  for (const s of shapes) if (s.kind === 'floor') g.fillRect(s.x0 - 0.45, s.z0 - 0.45, s.x1 - s.x0 + 0.9, s.z1 - s.z0 + 0.9);
  for (const s of shapes) {
    const w = s.x1 - s.x0,
      d = s.z1 - s.z0;
    if (s.kind === 'floor') {
      const t = Math.min(1, Math.max(0, s.y) / 3);
      g.fillStyle = level ? '#8a7550' : `rgb(${72 + t * 40},${86 + t * 40},${100 + t * 36})`;
      g.fillRect(s.x0, s.z0, w, d);
      if (s.roof && !level) {
        g.fillStyle = 'rgba(8,14,22,0.22)';
        g.fillRect(s.x0, s.z0, w, d);
      }
    } else if (s.kind === 'stairs') {
      // jede Stufe liegt über der vorigen: helle Kante je Stufe ergibt die Schraffur
      g.fillStyle = 'rgba(255,255,255,0.045)';
      g.fillRect(s.x0, s.z0, w, d);
      g.strokeStyle = 'rgba(255,255,255,0.3)';
      g.lineWidth = 0.12;
      if (!s.axis) g.strokeRect(s.x0 + 0.06, s.z0 + 0.06, w - 0.12, d - 0.12);
      else for (let a = 0.5; a < (s.axis === 'x' ? w : d); a += 1) {
        g.beginPath();
        if (s.axis === 'x') g.moveTo(s.x0 + a, s.z0), g.lineTo(s.x0 + a, s.z1);
        else g.moveTo(s.x0, s.z0 + a), g.lineTo(s.x1, s.z0 + a);
        g.stroke();
      }
    } else {
      g.fillStyle = s.kind === 'wall' ? 'rgba(10,15,22,0.94)' : 'rgba(18,26,36,0.6)';
      g.fillRect(s.x0, s.z0, w, d);
    }
  }
  return c;
}
