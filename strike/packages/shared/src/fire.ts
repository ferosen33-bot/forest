import type { Vec3 } from './math';
import type { CollisionWorld } from './world/collision';

/**
 * Brandfläche der Brandgranate. Server und Client rechnen die brennenden Felder mit derselben Funktion aus der
 * Zündstelle aus; übertragen wird nur die Stelle und eine Bitmaske der Felder, die noch brennen (Rauch löscht einzelne).
 */
export const FIRE = {
  /** Brenndauer (s) */
  duration: 7,
  /** Reichweite der Ausbreitung um die Zündstelle (m) */
  radius: 3.05,
  /** Rasterweite der Felder (m) */
  cell: 1,
  /** So lange braucht das Feuer je Meter nach außen (s) */
  spreadPerMeter: 0.28,
  /** Abstand der Schadensschritte (s) */
  tick: 0.25,
  /** Schaden des ersten Schritts, Zuwachs je weiterem Schritt ohne Pause, Höchstwert */
  damageStart: 4,
  damageStep: 1.5,
  damageMax: 10,
  /** Untote brennen stärker */
  zombieFactor: 2.5,
  /** Zündet die Granate in der Luft, fällt das Feuer höchstens so tief (m) */
  dropHeight: 3.5,
} as const;

export interface FireCell extends Vec3 {
  /** Entfernung zur Zündstelle (bestimmt, wann das Feld Feuer fängt) */
  r: number;
}

/**
 * Felder, die von `pos` aus Feuer fangen: Ausbreitung über den Boden, nicht durch Wände und höchstens über Stufen.
 * Leer, wenn unter der Zündstelle kein Boden erreichbar ist. Höchstens 30 Felder (passen in eine Ganzzahl).
 */
export function fireCells(world: CollisionWorld, pos: Vec3): FireCell[] {
  const down = { x: 0, y: -1, z: 0 };
  const floor = world.raycast({ x: pos.x, y: pos.y + 0.1, z: pos.z }, down, FIRE.dropHeight + 0.1);
  if (!floor || floor.ny < 0.6) return [];
  const C = FIRE.cell;
  const N = Math.floor(FIRE.radius / C);
  const cells: FireCell[] = [{ x: pos.x, y: pos.y + 0.1 - floor.t, z: pos.z, r: 0 }];
  const seen = new Set<number>([0]);
  const key = (i: number, k: number) => (i + 16) * 64 + (k + 16) - (16 * 64 + 16);
  const at: [number, number][] = [[0, 0]];
  for (let q = 0; q < cells.length; q++) {
    const from = cells[q];
    const [i, k] = at[q];
    for (const [di, dk] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const ni = i + di,
        nk = k + dk;
      if (Math.abs(ni) > N || Math.abs(nk) > N || seen.has(key(ni, nk))) continue;
      const r = Math.hypot(ni, nk) * C;
      if (r > FIRE.radius) continue;
      const x = pos.x + ni * C,
        z = pos.z + nk * C;
      // auf Schienbeinhöhe hinüber, dann den Boden suchen (Stufen und niedrige Kanten werden überwunden)
      const y0 = from.y + 0.45;
      if (!world.lineOfSight({ x: from.x, y: y0, z: from.z }, { x, y: y0, z })) continue;
      const g = world.raycast({ x, y: y0, z }, down, 1.5);
      // t ≈ 0: das Feld steckt in einem durchschießbaren Hindernis (Zaun, Geländer)
      if (!g || g.t < 0.01 || g.ny < 0.6) continue;
      seen.add(key(ni, nk));
      cells.push({ x, y: y0 - g.t, z, r });
      at.push([ni, nk]);
      if (cells.length === 30) return cells;
    }
  }
  return cells;
}

/** Brennt Feld `i` bei Alter `age` (s) schon bzw. noch? */
export const cellBurns = (mask: number, cells: readonly FireCell[], i: number, age: number) => (mask & (1 << i)) !== 0 && age >= cells[i].r * FIRE.spreadPerMeter;

/** Steht `p` (Füße) in den Flammen? `margin`: zusätzlicher Abstand in m */
export function inFire(cells: readonly FireCell[], mask: number, age: number, p: Vec3, margin = 0): boolean {
  const R = 0.72 + margin;
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const dx = p.x - c.x,
      dz = p.z - c.z;
    if (dx * dx + dz * dz > R * R || p.y < c.y - 0.5 || p.y > c.y + 1.1) continue;
    if (cellBurns(mask, cells, i, margin > 0 ? 1e9 : age)) return true;
  }
  return false;
}
