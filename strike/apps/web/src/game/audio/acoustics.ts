import { MATERIALS, type MaterialId } from '@strike/shared';

/**
 * Raumakustik aus der Map-Geometrie (rein, deterministisch, getestet in test/acoustics.test.ts).
 *
 * - `roomAcoustics`: Strahlen vom Ohr in alle Richtungen messen, wie groß der Raum ist und woraus er besteht.
 *   Nachhallzeit nach Sabine über die mittlere freie Weglänge: T60 ≈ 0,161·V/(S·α) = 0,04·l/α mit l = 4V/S.
 *   Offene Richtungen (kein Treffer) zählen als voll absorbierend (Schall entweicht), l mittelt nur Treffer. Frühe Reflexionen kommen
 *   aus den gemessenen Wandabständen (Laufzeit hin und zurück).
 * - `occlusion`: Dämpfung einer Schallquelle hinter Hindernissen. Durchgang durch Wände nach Dicke und Material
 *   (Beton schluckt viel, Blech/Gitter/Glas wenig); läuft der Schall um eine Kante oder über ein Hindernis
 *   (Beugung: Umweg über einen Punkt seitlich oder oberhalb ist frei), wird er nur leicht gedämpft.
 */

export interface AcousticWorld {
  raycast(o: Vec, d: Vec, maxT: number, opts?: { ignoreShootThrough?: boolean }): { t: number; tExit: number; mat: MaterialId; shootThrough: boolean } | null;
  raycastAll(o: Vec, d: Vec, maxT: number): { t: number; tExit: number; mat: MaterialId; shootThrough: boolean }[];
}
type Vec = { x: number; y: number; z: number };

/** Absorptionsgrad α (mittlere Frequenzen) und Brillanz (Höhenanteil der Reflexion) je Oberfläche */
const SURFACE: Record<string, { a: number; bright: number }> = {
  stone: { a: 0.04, bright: 0.6 },
  tile: { a: 0.03, bright: 0.75 },
  metal: { a: 0.06, bright: 0.85 },
  glass: { a: 0.05, bright: 0.8 },
  wood: { a: 0.12, bright: 0.4 },
  dirt: { a: 0.3, bright: 0.3 },
  snow: { a: 0.55, bright: 0.15 },
};
const surf = (m: MaterialId) => SURFACE[MATERIALS[m]?.surface ?? 'stone'] ?? SURFACE.stone;

const RANGE = 40;
/** Grundabsorption: Einrichtung, Luft, Menschen – auch ein leerer Betonraum hallt im Spiel nicht ewig */
const BASE_ABSORPTION = 0.14;

const DIRS: [number, number, number][] = (() => {
  const r: [number, number, number][] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    r.push([Math.cos(a), 0, Math.sin(a)]);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    r.push([Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6]);
  }
  r.push([0, 1, 0], [0, -1, 0]);
  return r;
})();

export interface RoomAcoustics {
  /** Nachhallzeit in Sekunden */
  t60: number;
  /** Höhenanteil 0..1 */
  bright: number;
  /** frühe Reflexionen: Verzögerung (ms), Pegel */
  early: [number, number][];
  /** mittlere freie Weglänge (m) */
  path: number;
  /** Anteil offener Richtungen 0..1 */
  open: number;
}

export function roomAcoustics(world: AcousticWorld, pos: Vec): RoomAcoustics {
  let sum = 0,
    absorb = 0,
    bright = 0,
    hits = 0,
    open = 0;
  const walls: number[] = [];
  for (const [x, y, z] of DIRS) {
    const h = world.raycast(pos, { x, y, z }, RANGE, { ignoreShootThrough: true });
    if (!h) {
      // offene Richtung: Schall entweicht (voll absorbierend), trägt aber nicht zur Weglänge im Raum bei
      open++;
      absorb += 1;
      continue;
    }
    const s = surf(h.mat);
    sum += h.t;
    absorb += s.a;
    bright += s.bright;
    hits++;
    if (y === 0) walls.push(h.t);
  }
  const n = DIRS.length;
  const path = hits ? sum / hits : RANGE;
  const alpha = absorb / n + BASE_ABSORPTION;
  const t60 = Math.max(0.25, Math.min(1.8, (0.04 * path) / alpha));
  walls.sort((a, b) => a - b);
  const early: [number, number][] = walls.slice(0, 8).map((d, i) => [Math.round(((2 * d) / 343) * 1000 * 10) / 10 + i * 0.7, Math.round((0.75 / (1 + d / 4)) * 100) / 100]);
  return { t60: Math.round(t60 * 100) / 100, bright: hits ? Math.round((bright / hits) * 100) / 100 : 0.5, early, path: Math.round(path * 10) / 10, open: open / n };
}

/** Unterscheiden sich zwei Raumklänge hörbar? (sonst kein Neuaufbau des Halls) */
export function acousticsDiffer(a: RoomAcoustics | null, b: RoomAcoustics) {
  if (!a) return true;
  return Math.abs(a.t60 - b.t60) / Math.max(a.t60, b.t60) > 0.15 || Math.abs(a.bright - b.bright) > 0.15 || Math.abs(a.path - b.path) / Math.max(a.path, b.path) > 0.25;
}

/** Schalldämmung je Meter Material (Anteil der Höhen, die übrig bleiben, ist exp(−k·Dicke)) */
const TRANSMISSION: Record<string, number> = { stone: 3.2, tile: 3, metal: 1.4, glass: 0.8, wood: 1.6, dirt: 3.5, snow: 2.2 };

export interface Occlusion {
  /** Tiefpass-Grenzfrequenz (Hz) */
  lp: number;
  /** Pegelfaktor */
  gain: number;
  kind: 'clear' | 'diffracted' | 'through';
}

function clear(world: AcousticWorld, a: Vec, b: Vec) {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return true;
  return world.raycast(a, { x: dx / len, y: dy / len, z: dz / len }, len, { ignoreShootThrough: true }) === null;
}

export function occlusion(world: AcousticWorld, a: Vec, b: Vec): Occlusion {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1.5) return { lp: 20000, gain: 1, kind: 'clear' };
  const d = { x: dx / len, y: dy / len, z: dz / len };
  const hits = world.raycastAll(a, d, len);
  // Gitter/Zäune: kaum Dämpfung
  const solid = hits.filter((h) => !h.shootThrough);
  if (!solid.length) return { lp: hits.length ? 9000 : 20000, gain: hits.length ? 0.92 : 1, kind: 'clear' };
  // Beugung: Umweg über einen Punkt seitlich (±2,5 m) oder 3 m über der Mitte frei?
  const px = -d.z,
    pz = d.x;
  const pl = Math.hypot(px, pz) || 1;
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 };
  const vias = [
    { x: mid.x + (px / pl) * 2.5, y: mid.y, z: mid.z + (pz / pl) * 2.5 },
    { x: mid.x - (px / pl) * 2.5, y: mid.y, z: mid.z - (pz / pl) * 2.5 },
    { x: mid.x, y: mid.y + 3, z: mid.z },
  ];
  for (const v of vias)
    if (clear(world, a, v) && clear(world, v, b)) {
      // Umweg macht den Klang dumpfer, je länger er ist
      const extra = Math.hypot(v.x - a.x, v.y - a.y, v.z - a.z) + Math.hypot(b.x - v.x, b.y - v.y, b.z - v.z) - len;
      return { lp: Math.round(Math.max(1800, 5200 - extra * 900)), gain: 0.82, kind: 'diffracted' };
    }
  // Durch die Wand: Dicke × Dämmung je Material
  let loss = 0;
  for (const h of solid) loss += Math.min(3, Math.max(0.1, h.tExit - h.t)) * (TRANSMISSION[MATERIALS[h.mat]?.surface ?? 'stone'] ?? 3);
  return { lp: Math.round(Math.max(260, 1400 * Math.exp(-loss * 0.35))), gain: Math.round(Math.max(0.15, 0.62 * Math.exp(-loss * 0.18)) * 100) / 100, kind: 'through' };
}
