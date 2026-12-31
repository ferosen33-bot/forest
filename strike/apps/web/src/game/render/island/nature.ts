import { GROUND, hash32, Terrain, trailGap, type MapDef } from '@strike/shared';
import type { TreeSpot } from '../trees';
import { lampSpot } from './lowtideBuild';

/**
 * Was außer Bäumen und Gras auf LOWTIDE wächst und liegt: Felsen (Kollision in maps/lowtide.ts), Farn im Schatten der Bäume,
 * Sträucher am Hang, Blumen am Wegrand, Treibholz am Spülsaum. Alles gescannte Modelle (tools/assets/convert_land.py).
 */
const rnd = (a: number, b: number, c: number) => (hash32(a, b, c) % 100000) / 100000;

export function planNature(map: Pick<MapDef, 'terrain' | 'hub' | 'decor' | 'brushes'>, sea: number, detail: number): TreeSpot[] {
  const t = map.terrain;
  if (!t) return [];
  const land = new Terrain(t),
    out: TreeSpot[] = [];
  const kind = (x: number, z: number) => t.ground[Math.round((z - t.z0) / t.cell) * t.nx + Math.round((x - t.x0) / t.cell)];
  const area = (x: number, z: number) => `${Math.floor(x / 32)}_${Math.floor(z / 32)}`;
  for (const p of map.hub?.pieces ?? []) {
    const { x, y, z } = p.pos,
      set = (id: string, px = x, py = y, pz = z, yaw = p.yaw, scale = 1, more: Partial<TreeSpot> = {}) => out.push({ id, x: px, y: py, z: pz, yaw, scale, area: area(px, pz), ...more });
    // der Fels ist wärmer fotografiert als der Boden hier; angeglichen, sonst liegen orange Klötze im Hang
    if (p.kind === 'rock' && p.text) set(p.text, x, y, z, p.yaw, p.size?.x ?? 1, { tint: [0.74, 0.85, 0.96] });
    else if (p.kind === 'firepit') set('firepit');
    else if (p.kind === 'uke') set('uke', x, y + 0.02, z, p.yaw, 1, { tilt: 0.38 });
    else if (p.kind === 'lantern') {
      const l = lampSpot(p);
      set('handlamp', l.x, l.y, l.z, p.yaw + 0.6);
    } else if (p.kind === 'hut') set('fieldradio', x - 1.42, y + 0.765, z - 1.24, 0.35);
  }

  const thick = detail >= 0.5 ? 1 : 0.5;
  const near = (x: number, z: number, r: number, y: number) => map.brushes.some((b) => x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r && b.max.y > y - 0.3 && b.min.y < y + 1.6);
  const trees = map.decor.filter((d) => d.kind === 'jacaranda' || d.kind === 'islandtree' || d.kind === 'jungletree');
  const W = (t.nx - 1) * t.cell,
    D = (t.nz - 1) * t.cell;
  const put = (id: string, x: number, z: number, scale: number, s: number, sink = 0.02) => {
    const y = land.height(x, z);
    if (y < sea + 0.5 || near(x, z, 0.35, y)) return;
    out.push({ id, x, y: y - sink, z, yaw: s * Math.PI * 2, scale, area: area(x, z) });
  };
  const slope = (x: number, z: number) => Math.hypot(land.height(x + 1, z) - land.height(x - 1, z), land.height(x, z + 1) - land.height(x, z - 1)) / 2;

  // Farn: rund um die Stämme, wo es schattig ist
  for (const [n, d] of trees.entries()) {
    const R = d.kind === 'jacaranda' ? 5.4 : 2.9;
    for (let i = 0; i < (d.kind === 'jacaranda' ? 34 : 13) * thick; i++) {
      const a = rnd(n, i, 1) * 6.283,
        r = 0.7 + R * Math.sqrt(rnd(n, i, 2)),
        x = d.pos.x + Math.cos(a) * r,
        z = d.pos.z + Math.sin(a) * r;
      if (trailGap(x, z) < 0.35 || kind(x, z) === GROUND.sand || slope(x, z) > 0.8) continue;
      put(`fern_wild/${'abcd'[hash32(n, i, 3) % 4]}`, x, z, 0.8 + 0.55 * rnd(n, i, 4), rnd(n, i, 5));
    }
  }
  // Sträucher in Gruppen: am Hang und am Rand der Wiese
  for (let i = 0; i < 260 * thick; i++) {
    const g = Math.floor(i / 4),
      cx = t.x0 + 8 + rnd(g, 11, 1) * (W - 16),
      cz = t.z0 + 8 + rnd(g, 11, 2) * (D - 16),
      x = cx + (rnd(i, 12, 1) - 0.5) * 5,
      z = cz + (rnd(i, 12, 2) - 0.5) * 5,
      y = land.height(x, z),
      s = slope(x, z);
    if (y < sea + 1.6 || trailGap(x, z) < 1.3 || s > 1.1) continue;
    const edge = kind(cx, cz) === GROUND.sand ? y > -0.6 : s > 0.22;
    if (!edge) continue;
    put(`shrub_wild/${'abcd'[hash32(i, 12, 3) % 4]}`, x, z, 0.62 + 0.55 * rnd(i, 12, 4), rnd(i, 12, 5), 0.06);
  }
  // Blumen: kleine Teppiche neben den Wegen
  for (let g = 0; g < 190; g++) {
    const cx = t.x0 + rnd(g, 21, 1) * W,
      cz = t.z0 + rnd(g, 21, 2) * D,
      gap = trailGap(cx, cz);
    if (gap < 0.25 || gap > 4.5 || kind(cx, cz) !== GROUND.grass || slope(cx, cz) > 0.6) continue;
    const n = (7 + (hash32(g, 21, 3) % 14)) * thick;
    for (let i = 0; i < n; i++) {
      const a = rnd(g, i, 22) * 6.283,
        r = 1.3 * Math.sqrt(rnd(g, i, 23)),
        x = cx + Math.cos(a) * r,
        z = cz + Math.sin(a) * r;
      if (trailGap(x, z) < 0.12) continue;
      put(`gazania/${'defgh'[hash32(g, i, 24) % 5]}`, x, z, 0.95 + 0.6 * rnd(g, i, 25), rnd(g, i, 26), 0.005);
    }
  }
  // Treibholz: dort, wo die letzte Flut aufgehört hat
  for (let i = 0; i < 420; i++) {
    const x = t.x0 + rnd(i, 31, 1) * W,
      z = t.z0 + rnd(i, 31, 2) * D,
      y = land.height(x, z);
    if (y < sea + 0.62 || y > sea + 1.05 || trailGap(x, z) < 1 || slope(x, z) > 0.4) continue;
    put(`driftwood/${'abc'[hash32(i, 31, 3) % 3]}`, x, z, 0.8 + 0.9 * rnd(i, 31, 4), rnd(i, 31, 5), 0.03);
  }
  return out;
}
