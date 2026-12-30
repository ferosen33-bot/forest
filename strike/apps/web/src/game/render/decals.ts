import { heightAt, rainHeightField } from './rain';
import * as THREE from 'three';
import { hash32, type Brush, type MapDef, type MaterialId, type ThemeId } from '@strike/shared';
import { Solids, type FacadeSpot } from './facades';
import { roomAt } from './gardenRooms';

/**
 * Boden- und Wand-Decals: Ölflecken, Nässe, Risse, Kanaldeckel, Abläufe, Sandverwehungen, Schmutz, Reifenspuren,
 * Schneereste, Plakate, Graffiti und Hausnummern.
 *
 * - Reine Optik, flach auf der Oberfläche (wenige Millimeter), ohne Kollision.
 * - Alle Motive stammen aus einer zur Laufzeit gezeichneten Textur (`decalAtlas`, 4 × 4 Felder) – keine Dateien.
 * - `planDecals` ist rein und deterministisch (getestet in test/decals.test.ts); `buildDecals` erzeugt daraus
 *   ein einziges Mesh (1 Draw Call).
 */

export const DECAL_CELLS = ['oil', 'wet', 'crack1', 'crack2', 'manhole', 'drain', 'sand', 'debris', 'skid', 'line', 'poster1', 'poster2', 'poster3', 'graffiti', 'plate', 'snow'] as const;
export type DecalCell = (typeof DECAL_CELLS)[number];

export interface Decal {
  cell: DecalCell;
  /** Mittelpunkt */
  c: [number, number, number];
  /** halbe Kantenvektoren (Breite/Höhe) in Weltkoordinaten */
  u: [number, number, number];
  v: [number, number, number];
  n: [number, number, number];
  /** Farbe/Deckkraft (multipliziert mit dem Motiv) */
  color: [number, number, number, number];
  /** Teilbereich des Feldes (für Hausnummern: 2 × 2 Schilder je Feld) */
  sub?: [number, number, number, number];
  /** nur Bodendecals: Oberfläche, auf der das Decal liegt */
  floorY?: number;
}

type Style = 'med' | 'ind' | 'urban';
const STYLE: Record<ThemeId, Style> = { desert: 'med', ruins: 'med', industrial: 'ind', training: 'ind', neon: 'urban', outbreak: 'urban', arctic: 'urban', garden: 'urban', harbor: 'urban', ocean: 'ind' };
const HARD = new Set<MaterialId>(['asphalt', 'concrete', 'concrete_dark', 'tile', 'sandstone', 'sandstone_dark', 'plaster', 'plaster_white', 'brick', 'metal', 'metal_dark', 'wood', 'larch']);
const ROAD = new Set<MaterialId>(['asphalt', 'concrete', 'concrete_dark']);

/** Maximale Höhe einer begehbaren Fläche für Bodendecals (Dächer der Gebäudeblöcke liegen höher). */
const MAX_FLOOR = 4.2;

/** Begehbare Oberfläche bei (x,z): höchste Brush-Oberkante ≤ MAX_FLOOR mit 1,8 m freiem Raum darüber. */
function floorAt(W: Solids, buckets: Map<number, Brush[]>, x: number, z: number): { y: number; mat: MaterialId } | null {
  const list = buckets.get(Math.floor(x / BUCKET) * 4096 + Math.floor(z / BUCKET)) ?? [];
  const tops: { y: number; mat: MaterialId; overlay: boolean }[] = [];
  for (const b of list)
    if (x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z && b.max.y <= MAX_FLOOR && b.style !== 'trim' && b.mat !== 'clip' && b.mat !== 'glass')
      tops.push({ y: b.max.y, mat: b.mat, overlay: !!b.noCollide });
  tops.sort((a, b) => b.y - a.y);
  for (const t of tops) {
    if (t.overlay && t.y > 0.05) continue; // nur dünne Bodenbeläge zählen als Oberfläche
    const y = t.y;
    if (W.solid(x, y + 0.08, z) || W.solid(x, y + 0.45, z) || W.solid(x, y + 0.9, z) || W.solid(x, y + 1.0, z) || W.solid(x, y + 1.75, z)) continue;
    // Bodenbelag knapp darüber (0,012) hat Vorrang vor der Grundplatte darunter
    return { y, mat: t.mat };
  }
  return null;
}

const BUCKET = 8;

/** Plant alle Decals einer Map (rein, deterministisch). */
export function planDecals(map: MapDef, spots: FacadeSpot[]): Decal[] {
  // Polarstation: technische Flächen ohne Plakate und Graffiti
  const station = map.look === 'station';
  const style = station ? 'ind' : STYLE[map.theme];
  const out: Decal[] = [];
  const solids = map.brushes.filter((b) => !b.noCollide && b.max.x - b.min.x > 1e-3 && b.max.y - b.min.y > 1e-3 && b.max.z - b.min.z > 1e-3);
  const W = new Solids(map, [...solids, ...map.dynamics]);
  // Buckets aller Brushes (inkl. dünner Bodenbeläge) für die Oberflächensuche
  const buckets = new Map<number, Brush[]>();
  for (const b of map.brushes) {
    for (let i = Math.floor(b.min.x / BUCKET); i <= Math.floor(b.max.x / BUCKET); i++)
      for (let j = Math.floor(b.min.z / BUCKET); j <= Math.floor(b.max.z / BUCKET); j++) {
        const k = i * 4096 + j;
        let l = buckets.get(k);
        if (!l) buckets.set(k, (l = []));
        l.push(b);
      }
  }
  // Schnee liegt nur unter freiem Himmel, nicht in Innenräumen und unter Brücken
  const sky = map.theme === 'arctic' ? rainHeightField(map) : null;
  const rnd = (h: number, k: number) => (hash32(h, k, 31) % 10000) / 10000;
  const onRamp = (x: number, z: number, r: number) => map.ramps.some((q) => x > q.min.x - r && x < q.max.x + r && z > q.min.z - r && z < q.max.z + r);

  /** Bodendecal, falls alle Ecken und die Mitte auf derselben freien Fläche liegen. */
  const floor = (cellName: DecalCell, x: number, z: number, w: number, h: number, rot: number, color: Decal['color']) => {
    const f = floorAt(W, buckets, x, z);
    if (!f || onRamp(x, z, Math.max(w, h))) return false;
    if (cellName === 'snow' && sky && heightAt(sky, x, z) > f.y + 1.5) return false;
    const cu = Math.cos(rot),
      su = Math.sin(rot);
    const u: [number, number, number] = [(cu * w) / 2, 0, (su * w) / 2];
    const v: [number, number, number] = [(-su * h) / 2, 0, (cu * h) / 2];
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const g = floorAt(W, buckets, x + a * u[0] + b * v[0], z + a * u[2] + b * v[2]);
      if (!g || Math.abs(g.y - f.y) > 0.005) return false;
    }
    const lift = 0.004 + (out.length % 5) * 0.0012;
    out.push({ cell: cellName, c: [x, f.y + lift, z], u, v, n: [0, 1, 0], color, floorY: f.y });
    return true;
  };

  /** Fahrbahn und nicht die Oberseite einer Deckung: in 1,5 m Abstand geht es zu mindestens drei Seiten eben weiter */
  const street = (x: number, y: number, z: number) =>
    [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]].filter(([a, b]) => Math.abs((floorAt(W, buckets, x + a, z + b)?.y ?? 1e9) - y) < 0.3).length >= 3;

  // ------------------------------------------------------------ Boden: Raster mit Zufallsversatz
  const B = map.bounds;
  const step = 2.4;
  for (let x = B.min.x + 1; x < B.max.x - 1; x += step)
    for (let z = B.min.z + 1; z < B.max.z - 1; z += step) {
      const h = hash32(Math.round(x * 10), Math.round(z * 10), 404);
      const px = x + (rnd(h, 1) - 0.5) * 1.8,
        pz = z + (rnd(h, 2) - 0.5) * 1.8;
      const f = floorAt(W, buckets, px, pz);
      if (!f || roomAt(map, px, f.y + 0.5, pz)) continue;
      const r = rnd(h, 3);
      const rot = rnd(h, 4) * Math.PI * 2;
      const hard = HARD.has(f.mat);
      const dark = 0.75 + rnd(h, 5) * 0.25;
      // Wandnähe: Verwehungen/Schmutz am Wandfuß, ausgerichtet an der Wand
      const near = wallNear(W, px, f.y, pz);
      if (near && r < (style === 'med' ? 0.55 : 0.3)) {
        const along = near.axis === 'x' ? Math.PI / 2 : 0; // Längsrichtung parallel zur Wand
        const len = 1.6 + rnd(h, 6) * 1.6,
          dep = style === 'med' ? 0.9 + rnd(h, 7) * 0.5 : 0.7 + rnd(h, 7) * 0.4;
        // Mitte so, dass die Kante an der Wand liegt
        const cx = near.axis === 'x' ? near.plane - near.sign * (dep / 2 - 0.02) : px;
        const cz = near.axis === 'z' ? near.plane - near.sign * (dep / 2 - 0.02) : pz;
        if (map.theme === 'arctic') floor('snow', cx, cz, len, dep, along, [1, 1, 1, 0.9]);
        else if (style === 'med') floor('sand', cx, cz, len, dep, along, [1, 0.97, 0.92, 0.7]);
        else floor(r < 0.15 ? 'debris' : 'wet', cx, cz, len, dep, along, r < 0.15 ? [1, 1, 1, 0.95] : [1, 1, 1, 0.6]);
        continue;
      }
      // Stahldeck der Bohrinsel: Öl und stehendes Wasser statt Rissen und Kanaldeckeln
      if (map.rig && f.mat === 'deck') {
        if (r < 0.13) floor('oil', px, pz, 0.8 + rnd(h, 8) * 1.5, 0.8 + rnd(h, 9) * 1.2, rot, [dark, dark, dark, 0.7]);
        else if (r < 0.3) floor('wet', px, pz, 1.2 + rnd(h, 12) * 1.8, 0.9 + rnd(h, 13) * 1.2, rot, [1, 1, 1, 0.55]);
        else if (r < 0.35) floor('debris', px, pz, 0.9 + rnd(h, 14) * 0.8, 0.9 + rnd(h, 14) * 0.8, rot, [1, 1, 1, 0.8]);
        continue;
      }
      if (!hard) continue;
      const car = r < 0.07 || (r >= 0.26 && r < 0.305); // Öl, Reifenspuren, Kanaldeckel
      if (car && !street(px, f.y, pz)) continue;
      if (r < 0.07) floor('oil', px, pz, 0.9 + rnd(h, 8) * 1.3, 0.9 + rnd(h, 9) * 1.1, rot, [dark, dark, dark, 0.75]);
      else if (r < 0.17) floor(rnd(h, 10) < 0.5 ? 'crack1' : 'crack2', px, pz, 1.4 + rnd(h, 11) * 1.4, 1.4 + rnd(h, 11) * 1.4, rot, [1, 1, 1, 0.85]);
      else if (r < 0.21 && map.theme !== 'arctic') floor('wet', px, pz, 1.2 + rnd(h, 12) * 1.6, 0.9 + rnd(h, 13) * 1.0, rot, [1, 1, 1, 0.5]);
      else if (r < 0.26) floor('debris', px, pz, 1.0 + rnd(h, 14), 1.0 + rnd(h, 14), rot, [1, 1, 1, 0.9]);
      else if (r < 0.29 && f.mat === 'asphalt') floor('skid', px, pz, 3.2 + rnd(h, 15) * 2, 1.1, rot, [1, 1, 1, 0.55]);
      else if (r < 0.305 && style !== 'med' && ROAD.has(f.mat)) floor('manhole', px, pz, 0.8, 0.8, rot, [1, 1, 1, 1]);
      else if (r < 0.37 && map.theme === 'arctic') floor('snow', px, pz, 1.4 + rnd(h, 16) * 1.8, 1.2 + rnd(h, 17) * 1.4, rot, [1, 1, 1, 0.9]);
      else if (r < 0.34 && style === 'med' && f.mat !== 'sandstone_dark') floor('sand', px, pz, 1.6 + rnd(h, 18) * 1.6, 1.2 + rnd(h, 19), rot, [1, 0.97, 0.92, 0.6]);
    }

  // ------------------------------------------------------------ Wände: Plakate, Graffiti, Hausnummern
  const sw = [...(map.gates ?? []), ...(map.mists ?? []), ...(map.darks ?? [])].flatMap((g) => g.switches);
  for (const s of spots) {
    // „rechts“ aus Sicht eines Betrachters vor der Wand (sonst wären Schrift und Zahlen gespiegelt)
    const t: [number, number, number] = [s.n[2], 0, -s.n[0]];
    const da = s.a[0] * t[0] + s.a[2] * t[2],
      db = s.b[0] * t[0] + s.b[2] * t[2];
    const start = da <= db ? s.a : s.b;
    const L = Math.abs(db - da);
    const at = (k: number, y: number): [number, number, number] => [start[0] + t[0] * k + s.n[0] * 0.004, y, start[2] + t[2] * k + s.n[2] * 0.004];
    const wall = (cellName: DecalCell, k: number, y: number, w: number, h: number, color: Decal['color'], sub?: Decal['sub']) => {
      const c = at(k, y);
      if (sw.some((q) => Math.hypot(q.pos.x - c[0], q.pos.z - c[2]) < 0.5 + w / 2)) return false; // Schaltkästen brauchen Platz
      // nur, wenn die ganze Fläche an einer Wand anliegt und davor frei ist
      for (const a of [-1, 0, 1])
        for (const b of [-1, 1]) {
          const x = c[0] + (a * t[0] * w) / 2,
            yy = c[1] + (b * h) / 2,
            z = c[2] + (a * t[2] * w) / 2;
          if (!W.solid(x - s.n[0] * 0.02, yy, z - s.n[2] * 0.02) || W.solid(x + s.n[0] * 0.02, yy, z + s.n[2] * 0.02)) return false;
        }
      out.push({ cell: cellName, c, u: [(t[0] * w) / 2, 0, (t[2] * w) / 2], v: [0, h / 2, 0], n: s.n, color, sub });
      return true;
    };
    const r = rnd(s.seed, 40);
    if (s.kind === 'door') {
      // Hausnummer rechts neben der Tür
      const q = s.seed % 4;
      const sub: Decal['sub'] = [(q % 2) * 0.5, Math.floor(q / 2) * 0.5, (q % 2) * 0.5 + 0.5, Math.floor(q / 2) * 0.5 + 0.5];
      if (r < 0.7) wall('plate', L + 0.32, s.ground + 1.75, 0.24, 0.24, [1, 1, 1, 1], sub) || wall('plate', -0.32, s.ground + 1.75, 0.24, 0.24, [1, 1, 1, 1], sub);
      continue;
    }
    if (L < 0.9) continue;
    if (station) {
      // Modulnummer in Augenhöhe
      const q = (s.seed >>> 3) % 4;
      wall('plate', 0.42, s.ground + 1.95, 0.4, 0.4, [1, 1, 1, 1], [(q % 2) * 0.5, Math.floor(q / 2) * 0.5, (q % 2) * 0.5 + 0.5, Math.floor(q / 2) * 0.5 + 0.5]);
      continue;
    }
    const posterP = map.theme === 'neon' ? 0.55 : map.theme === 'garden' ? 0.12 : style === 'urban' ? 0.35 : style === 'med' ? 0.25 : 0.2;
    const graffP = map.theme === 'garden' ? 0 : style === 'med' ? 0.08 : map.theme === 'arctic' ? 0.12 : 0.3;
    if (r < graffP && L >= 2.0) {
      const w = Math.min(L - 0.1, 2.2 + rnd(s.seed, 41) * 0.8),
        h = w * 0.5;
      const hue = rnd(s.seed, 42);
      wall('graffiti', L / 2, s.ground + 0.6 + h / 2, w, h, [0.75 + hue * 0.25, 0.8 + (1 - hue) * 0.2, 0.85, 0.95]);
    } else if (r < graffP + posterP) {
      const n = Math.min(3, Math.floor((L - 0.1) / 0.7));
      const start = L / 2 - (n * 0.7) / 2 + 0.35;
      for (let k = 0; k < n; k++) {
        const kind = (['poster1', 'poster2', 'poster3'] as const)[(s.seed + k) % 3];
        const fade = style === 'med' ? 0.75 : 0.95;
        wall(kind, start + k * 0.7 + (rnd(s.seed, 50 + k) - 0.5) * 0.06, s.ground + 1.45 + (rnd(s.seed, 60 + k) - 0.5) * 0.12, 0.6, 0.85, [fade, fade, fade, 1]);
      }
    }
  }
  return out;
}

/** Lässt Plakate, Graffiti und Schilder weg, über denen ein Bauteil sitzt (Schaltkasten, Rohr, Leuchte) */
export function uncovered(decals: Decal[], boxes: { min: [number, number, number]; max: [number, number, number]; depth: number }[]): Decal[] {
  const parts = boxes.filter((b) => b.depth > 0.012);
  return decals.filter((d) => {
    if (d.n[1] !== 0) return true;
    const lo = [0, 1, 2].map((k) => d.c[k] - Math.abs(d.u[k]) - Math.abs(d.v[k]) - Math.abs(d.n[k]) * 0.03),
      hi = [0, 1, 2].map((k) => d.c[k] + Math.abs(d.u[k]) + Math.abs(d.v[k]) + Math.abs(d.n[k]) * 0.03);
    return !parts.some((b) => [0, 1, 2].every((k) => b.min[k] < hi[k] - 0.002 && b.max[k] > lo[k] + 0.002));
  });
}

/** Nächste Wand (senkrechte Brush-Fläche) innerhalb von 0,7 m bei Fußhöhe. */
function wallNear(W: Solids, x: number, y: number, z: number): { axis: 'x' | 'z'; sign: 1 | -1; plane: number } | null {
  const yy = y + 0.5;
  for (const [ax, sg] of [['x', 1], ['x', -1], ['z', 1], ['z', -1]] as const) {
    // vom Punkt in Richtung Wand suchen
    for (let d = 0.1; d <= 0.7; d += 0.1) {
      const px = ax === 'x' ? x + sg * d : x,
        pz = ax === 'z' ? z + sg * d : z;
      if (W.solid(px, yy, pz)) {
        // Wandebene grob auf 2 cm genau bestimmen
        let lo = d - 0.1,
          hi = d;
        for (let i = 0; i < 6; i++) {
          const m = (lo + hi) / 2;
          if (W.solid(ax === 'x' ? x + sg * m : x, yy, ax === 'z' ? z + sg * m : z)) hi = m;
          else lo = m;
        }
        const plane = (ax === 'x' ? x : z) + sg * hi;
        // nur echte Wände (mindestens 1,5 m hoch)
        if (!W.solid(ax === 'x' ? plane + sg * 0.05 : x, y + 1.6, ax === 'z' ? plane + sg * 0.05 : z)) return null;
        return { axis: ax, sign: sg, plane };
      }
    }
  }
  return null;
}

// ------------------------------------------------------------------ Textur (zur Laufzeit gezeichnet)

let atlasTex: THREE.CanvasTexture | null = null;

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function valueNoise(seed: number) {
  const N = 64;
  const r = rng(seed);
  const g = new Float32Array(N * N).map(() => r());
  return (x: number, y: number) => {
    const xi = Math.floor(x),
      yi = Math.floor(y),
      fx = x - xi,
      fy = y - yi;
    const at = (i: number, j: number) => g[(((j % N) + N) % N) * N + (((i % N) + N) % N)];
    const ux = fx * fx * (3 - 2 * fx),
      uy = fy * fy * (3 - 2 * fy);
    return at(xi, yi) * (1 - ux) * (1 - uy) + at(xi + 1, yi) * ux * (1 - uy) + at(xi, yi + 1) * (1 - ux) * uy + at(xi + 1, yi + 1) * ux * uy;
  };
}

/** Deckkraft eines Feldes mit Rauschen ausfransen (weiche, unregelmäßige Ränder). */
function erode(ctx: CanvasRenderingContext2D, x0: number, y0: number, S: number, seed: number, amount: number, edge = true) {
  const P = S * Q;
  const img = ctx.getImageData(x0 * Q, y0 * Q, P, P);
  const n = valueNoise(seed);
  for (let py = 0; py < P; py++)
    for (let px = 0; px < P; px++) {
      const i = (py * P + px) * 4,
        x = px / Q,
        y = py / Q;
      const v = n(x / 18, y / 18) * 0.6 + n(x / 5 + 40, y / 5 + 40) * 0.4;
      let a = img.data[i + 3] / 255;
      a *= Math.min(1, Math.max(0, (v - amount) * 3 + 0.5));
      if (edge) {
        const dx = Math.min(x, S - 1 - x) / (S * 0.08),
          dy = Math.min(y, S - 1 - y) / (S * 0.08);
        a *= Math.min(1, dx, dy);
      }
      img.data[i + 3] = a * 255;
    }
  ctx.putImageData(img, x0 * Q, y0 * Q);
}

/** Papier an der Wand: scharf abgerissene Ränder und Löcher, Falten und Knicke, an Rissen das helle Papierinnere. */
function tear(ctx: CanvasRenderingContext2D, x0: number, y0: number, S: number, seed: number, amount: number) {
  const P = S * Q;
  const img = ctx.getImageData(x0 * Q, y0 * Q, P, P);
  const n = valueNoise(seed),
    d = img.data;
  for (let py = 0; py < P; py++)
    for (let px = 0; px < P; px++) {
      const i = (py * P + px) * 4,
        x = px / Q,
        y = py / Q;
      const fine = n(x / 2.6 + 9, y / 2.6 + 9);
      const v = n(x / 24, y / 24) * 0.62 + n(x / 7 + 40, y / 7 + 40) * 0.28 + fine * 0.1;
      // Abstand zum Papierrand, an Ecken stärker eingerissen
      const ex = Math.min(x, S - x) - 8,
        ey = Math.min(y, S - y) - 8,
        corner = Math.max(0, 1 - Math.hypot(ex, ey) / 46);
      const keep = Math.min((v - amount - corner * 0.3) * 40, (Math.min(ex, ey) - 5 * Math.max(0, n(x / 11 + 70, y / 11 + 70) - 0.55) * 4) * 1.4);
      // Wellen vom Kleister (senkrecht länger) und ein paar scharfe Knicke
      const wave = n(x / 9 + 20, y / 34 + 20) - 0.5,
        crease = Math.max(0, 1 - Math.abs(n(x / 46 + 5, y / 46 + 5) - 0.5) * 26);
      const k = 1 + wave * 0.16 - crease * 0.1 + (fine - 0.5) * 0.05,
        torn = Math.max(0, 1 - Math.max(0, keep) / 1.6) * 0.75;
      for (let c = 0; c < 3; c++) d[i + c] = Math.min(255, d[i + c] * k * (1 - torn) + 226 * torn);
      d[i + 3] *= Math.min(1, Math.max(0, keep));
    }
  ctx.putImageData(img, x0 * Q, y0 * Q);
}

/** Bildpunkte je Zeicheneinheit: gezeichnet wird in 256er-Feldern, gespeichert doppelt so fein */
const Q = 2;

/** 2048² Textur mit 16 Motiven. */
export function decalAtlas(): THREE.CanvasTexture {
  if (atlasTex) return atlasTex;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S * 4 * Q;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(Q, Q);
  const cellXY = (name: DecalCell) => {
    const i = DECAL_CELLS.indexOf(name);
    return [(i % 4) * S, Math.floor(i / 4) * S] as const;
  };
  const blob = (x0: number, y0: number, seed: number, rgb: string, maxA: number, count: number, spread = 0.32) => {
    const r = rng(seed);
    for (let k = 0; k < count; k++) {
      const cx = x0 + S / 2 + (r() - 0.5) * S * spread,
        cy = y0 + S / 2 + (r() - 0.5) * S * spread;
      const rad = S * (0.12 + r() * 0.22);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      g.addColorStop(0, `rgba(${rgb},${maxA})`);
      g.addColorStop(0.6, `rgba(${rgb},${maxA * 0.6})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rad, rad * (0.6 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  // Ölfleck
  {
    const [x, y] = cellXY('oil');
    blob(x, y, 11, '18,14,10', 0.55, 9);
    blob(x, y, 12, '8,6,5', 0.5, 4, 0.18);
    erode(ctx, x, y, S, 13, 0.25);
  }
  // Nässe
  {
    const [x, y] = cellXY('wet');
    blob(x, y, 21, '20,26,30', 0.45, 10, 0.4);
    erode(ctx, x, y, S, 22, 0.3);
  }
  // Risse
  for (const [name, seed] of [['crack1', 31], ['crack2', 37]] as const) {
    const [x0, y0] = cellXY(name);
    const r = rng(seed);
    const crack = (x: number, y: number, ang: number, w: number, len: number) => {
      ctx.lineCap = 'round';
      for (let i = 0; i < len; i++) {
        const nx = x + Math.cos(ang) * (5 + r() * 6),
          ny = y + Math.sin(ang) * (5 + r() * 6);
        if (nx < x0 + 8 || nx > x0 + S - 8 || ny < y0 + 8 || ny > y0 + S - 8) return;
        ctx.strokeStyle = `rgba(14,11,9,${0.75 + r() * 0.2})`;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255,250,240,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x + 1.2, y + 1.2);
        ctx.lineTo(nx + 1.2, ny + 1.2);
        ctx.stroke();
        x = nx;
        y = ny;
        ang += (r() - 0.5) * 0.4;
        w = Math.max(0.8, w * 0.985);
        if (r() < 0.07) crack(x, y, ang + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), w * 0.6, len - i - 4);
      }
    };
    for (let k = 0; k < (name === 'crack1' ? 2 : 4); k++) crack(x0 + S / 2, y0 + S / 2, r() * Math.PI * 2, 2.6, 30);
  }
  // Kanaldeckel
  {
    const [x0, y0] = cellXY('manhole');
    const cx = x0 + S / 2,
      cy = y0 + S / 2,
      R = S * 0.46;
    // alles auf den Kreis beschränken (nur dieses Feld)
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R + 3, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#3c3b39';
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#222120';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = '#5a5855';
    ctx.lineWidth = 3;
    for (const f of [0.82, 0.55, 0.28]) {
      ctx.beginPath();
      ctx.arc(cx, cy, R * f, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R * 0.8, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = 'rgba(95,92,88,0.9)';
    ctx.lineWidth = 3;
    for (let k = -10; k <= 10; k++) {
      ctx.beginPath();
      ctx.moveTo(cx + k * 12 - R, cy - R);
      ctx.lineTo(cx + k * 12 + R, cy + R);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + k * 12 + R, cy - R);
      ctx.lineTo(cx + k * 12 - R, cy + R);
      ctx.stroke();
    }
    ctx.restore();
    blob(x0, y0, 41, '92,52,28', 0.35, 6, 0.5); // Rost
    ctx.restore();
  }
  // Ablaufgitter
  {
    const [x0, y0] = cellXY('drain');
    ctx.fillStyle = '#2e2d2b';
    ctx.fillRect(x0 + 20, y0 + 20, S - 40, S - 40);
    ctx.fillStyle = '#0c0b0a';
    for (let k = 0; k < 9; k++) ctx.fillRect(x0 + 38 + k * 21, y0 + 38, 11, S - 76);
    ctx.strokeStyle = '#4a4845';
    ctx.lineWidth = 6;
    ctx.strokeRect(x0 + 23, y0 + 23, S - 46, S - 46);
  }
  // Sandverwehung
  {
    const [x0, y0] = cellXY('sand');
    blob(x0, y0, 61, '214,190,146', 0.5, 18, 0.55);
    blob(x0, y0, 64, '226,204,160', 0.35, 8, 0.3);
    const r = rng(62);
    ctx.strokeStyle = 'rgba(160,132,92,0.25)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 14; k++) {
      const yy = y0 + 40 + r() * (S - 80);
      ctx.beginPath();
      ctx.moveTo(x0 + 30, yy);
      ctx.bezierCurveTo(x0 + 90, yy - 6, x0 + 160, yy + 6, x0 + S - 30, yy);
      ctx.stroke();
    }
    erode(ctx, x0, y0, S, 63, 0.12);
  }
  // Schmutz/Laub/Papier
  {
    const [x0, y0] = cellXY('debris');
    const r = rng(71);
    const cols = ['#4a3a28', '#5e4c34', '#3c3428', '#6e624c', '#4a4a46', '#3a3026', '#9a9284'];
    for (let k = 0; k < 220; k++) {
      const x = x0 + 20 + r() * (S - 40),
        y = y0 + 20 + r() * (S - 40);
      const s = 1 + r() * (r() < 0.06 ? 6 : 2.6);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.ellipse(x + 1.5, y + 1.5, s, s * 0.6, r() * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = cols[Math.floor(r() * cols.length)];
      ctx.beginPath();
      ctx.ellipse(x, y, s, s * (0.4 + r() * 0.6), r() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    blob(x0, y0, 72, '40,34,26', 0.25, 6, 0.4);
    erode(ctx, x0, y0, S, 73, 0.15);
  }
  // Reifenspuren
  {
    const [x0, y0] = cellXY('skid');
    const r = rng(81);
    for (const off of [-0.22, 0.22]) {
      for (let k = 0; k < 60; k++) {
        const x = x0 + 10 + (k / 60) * (S - 20);
        const yy = y0 + S / 2 + off * S + Math.sin(k / 9) * 6;
        ctx.fillStyle = `rgba(10,10,10,${0.35 + r() * 0.4})`;
        ctx.fillRect(x, yy - 16, (S - 20) / 60 + 1, 32);
      }
    }
    erode(ctx, x0, y0, S, 82, 0.2);
  }
  // abgenutzte Markierung
  {
    const [x0, y0] = cellXY('line');
    ctx.fillStyle = 'rgba(235,235,228,0.95)';
    ctx.fillRect(x0 + 6, y0 + 6, S - 12, S - 12);
    erode(ctx, x0, y0, S, 91, 0.35, false);
  }
  // Plakate (fiktive Veranstaltungen)
  const posters: [DecalCell, string, string, string, string][] = [
    ['poster1', '#e9e2d0', '#c8392e', 'NACHTMARKT', 'FREITAG 22 UHR'],
    ['poster2', '#20262e', '#2fc6d8', 'RAUSCHEN 88,8', 'SENDET SEIT ELF JAHREN'],
    ['poster3', '#f0c23a', '#1d1d1b', 'BOXABEND', 'HALLE 3 · EINTRITT FREI'],
  ];
  for (const [name, bg, fg, title, sub] of posters) {
    const [x0, y0] = cellXY(name);
    const r = rng(name.charCodeAt(6) * 17);
    ctx.fillStyle = bg;
    ctx.fillRect(x0 + 8, y0 + 8, S - 16, S - 16);
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(x0 + S * (0.3 + r() * 0.4), y0 + S * 0.38, S * (0.18 + r() * 0.08), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(x0 + 8, y0 + S * 0.62, S - 16, 6);
    ctx.globalAlpha = 1;
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = fg;
    ctx.fillText(title, x0 + S / 2, y0 + S * 0.76, S - 30);
    ctx.font = '15px sans-serif';
    ctx.fillText(sub, x0 + S / 2, y0 + S * 0.86, S - 30);
    // Alterung: Flecken, ausgefranste Ränder
    blob(x0, y0, name.charCodeAt(6), '120,110,90', 0.18, 5, 0.6);
    tear(ctx, x0, y0, S, name.charCodeAt(6) * 3, 0.24);
  }
  // Graffiti (frei erfundener Schriftzug)
  {
    const [x0, y0] = cellXY('graffiti');
    ctx.save();
    ctx.translate(x0 + S / 2, y0 + S / 2);
    ctx.rotate(-0.08);
    ctx.transform(1, 0, -0.2, 1, 0, 0);
    ctx.font = 'bold 86px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 16;
    ctx.strokeStyle = '#111';
    ctx.strokeText('KRX', 0, 0);
    const g = ctx.createLinearGradient(0, -40, 0, 40);
    g.addColorStop(0, '#ff5a9a');
    g.addColorStop(1, '#ffb03a');
    ctx.fillStyle = g;
    ctx.fillText('KRX', 0, 0);
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#fff';
    ctx.strokeText('KRX', -3, -3);
    ctx.restore();
    const r = rng(101);
    ctx.fillStyle = 'rgba(255,120,150,0.8)';
    for (let k = 0; k < 7; k++) ctx.fillRect(x0 + 50 + r() * (S - 100), y0 + S * 0.62, 3, 12 + r() * 30);
    erode(ctx, x0, y0, S, 102, 0.05, false);
  }
  // Hausnummern-Schilder (2 × 2)
  {
    const [x0, y0] = cellXY('plate');
    const nums = ['7', '12', '23', '4'];
    for (let q = 0; q < 4; q++) {
      const px = x0 + (q % 2) * 128,
        py = y0 + Math.floor(q / 2) * 128;
      ctx.fillStyle = '#1f4f9a';
      ctx.beginPath();
      ctx.roundRect(px + 10, py + 10, 108, 108, 14);
      ctx.fill();
      ctx.strokeStyle = '#f2f2ee';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.roundRect(px + 18, py + 18, 92, 92, 10);
      ctx.stroke();
      ctx.fillStyle = '#f2f2ee';
      ctx.font = 'bold 52px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(nums[q], px + 64, py + 67);
    }
  }
  // Schneerest
  {
    const [x0, y0] = cellXY('snow');
    blob(x0, y0, 111, '244,248,252', 0.95, 14, 0.5);
    erode(ctx, x0, y0, S, 112, 0.25);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  atlasTex = t;
  return t;
}

/** Baut alle Decals einer Map als ein Mesh. */
export function buildDecals(map: MapDef, spots: FacadeSpot[], boxes: Parameters<typeof uncovered>[1] = []): { mesh: THREE.Mesh | null; count: number; decals: Decal[] } {
  const decals = uncovered(planDecals(map, spots), boxes);
  if (!decals.length) return { mesh: null, count: 0, decals };
  const pos: number[] = [],
    nor: number[] = [],
    uv: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  for (const d of decals) {
    const i = DECAL_CELLS.indexOf(d.cell);
    const cu = (i % 4) / 4,
      cv = Math.floor(i / 4) / 4;
    const [s0, t0, s1, t1] = d.sub ?? [0, 0, 1, 1];
    // kleiner Rand gegen Nachbarfelder beim Mipmapping
    const pad = 0.004;
    const u0 = cu + (s0 / 4) + pad,
      u1 = cu + (s1 / 4) - pad;
    // Canvas-Zeile 0 ist oben; flipY der Textur → v = 1 - y
    const v0 = 1 - (cv + t1 / 4) + pad,
      v1 = 1 - (cv + t0 / 4) - pad;
    const base = pos.length / 3;
    const corners: [number, number, number, number][] = [
      [-1, -1, u0, v0],
      [1, -1, u1, v0],
      [1, 1, u1, v1],
      [-1, 1, u0, v1],
    ];
    for (const [a, b, uu, vv] of corners) {
      pos.push(d.c[0] + a * d.u[0] + b * d.v[0], d.c[1] + a * d.u[1] + b * d.v[1], d.c[2] + a * d.u[2] + b * d.v[2]);
      nor.push(d.n[0], d.n[1], d.n[2]);
      uv.push(uu, vv);
      col.push(d.color[0], d.color[1], d.color[2], d.color[3]);
    }
    // Wicklung passend zur Normale (Vorderseite sichtbar)
    const cx = d.u[1] * d.v[2] - d.u[2] * d.v[1],
      cy = d.u[2] * d.v[0] - d.u[0] * d.v[2],
      cz = d.u[0] * d.v[1] - d.u[1] * d.v[0];
    if (cx * d.n[0] + cy * d.n[1] + cz * d.n[2] >= 0) idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({
    name: 'decals',
    map: decalAtlas(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    roughness: 0.85,
    metalness: 0,
    vertexColors: true,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'brushes:decals';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.renderOrder = 1;
  mesh.matrixAutoUpdate = false;
  return { mesh, count: decals.length, decals };
}
