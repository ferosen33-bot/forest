import type { CollisionWorld } from '@strike/shared';
import { floorAt, GI_CELL, GI_CELL_Y, type GiData } from './format';

/**
 * Wo Spiegelungen aufgenommen werden (rein, ohne three.js; siehe `probes.ts`).
 *
 * Ausgewählt wird nach Abdeckung: Jeder neue Aufnahmepunkt ist der, der die meiste noch nicht gesehene Fläche sieht. Räume
 * und Gassen bekommen so eigene Punkte, große Plätze wenige. Jeder Punkt des Lichtrasters merkt sich die zwei besten
 * Aufnahmen, die er auch sieht: Durch Wände hindurch spiegelt sich nichts.
 */
export interface Probe {
  p: [number, number, number];
  /** Raumgröße um den Punkt (Achsenquader), damit Spiegelungen an der richtigen Stelle der Wand sitzen */
  min: [number, number, number];
  max: [number, number, number];
}
export interface ProbePlan {
  probes: Probe[];
  /** je Rasterpunkt des Lichtvolumens: Nummer der besten und zweitbesten Aufnahme + 1, 0 = keine */
  a: Uint8Array;
  b: Uint8Array;
}

type V = { x: number; y: number; z: number };
/** So weit reicht eine Aufnahme (m) */
const REACH = 18;
/** Augenhöhe über dem Boden */
const EYE = 1.55;
/** Offener Himmel: Der Quader ist dort weit weg */
const FAR = 90;

export function planProbes(world: CollisionWorld, g: Pick<GiData, 'nx' | 'ny' | 'nz' | 'min' | 'valid' | 'floor'>, count: number): ProbePlan {
  const n = g.nx * g.ny * g.nz;
  const plan: ProbePlan = { probes: [], a: new Uint8Array(n), b: new Uint8Array(n) };
  if (count < 1) return plan;
  // Standorte: alle 2 m, auf jeder Ebene in Augenhöhe
  const spots: V[] = [];
  for (let z = 1; z < g.nz; z += 2)
    for (let x = 1; x < g.nx; x += 2) {
      const px = g.min[0] + (x + 0.5) * GI_CELL,
        pz = g.min[2] + (z + 0.5) * GI_CELL;
      let last = -99;
      for (let y = 0; y < g.ny; y++) {
        if (!g.valid[(y * g.nz + z) * g.nx + x]) continue;
        const py = g.min[1] + floorAt(g, x, z) + (y + 0.5) * GI_CELL_Y;
        const floor = world.supportHeight(px, pz, 0.3, py - GI_CELL_Y * 1.2, py);
        if (!Number.isFinite(floor) || floor - last < 1) continue;
        last = floor;
        if (!world.hullOverlaps(px, floor + 0.05, pz, 0.45, 1.75)) spots.push({ x: px, y: floor + EYE, z: pz });
      }
    }
  if (!spots.length) return plan;
  // wer sieht wen: jeder dritte Standort bewirbt sich
  const sees = (a: V, b: V) => world.lineOfSight(a, b);
  const cand = spots.filter((_, i) => i % 3 === 0);
  const seen = cand.map((c) => {
    const out: [number, number][] = [];
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i],
        d = Math.hypot(s.x - c.x, (s.y - c.y) * 2, s.z - c.z);
      if (d < REACH && (d < 0.1 || sees(c, s))) out.push([i, 1 - (d / REACH) * 0.85]);
    }
    return out;
  });
  const best = new Float32Array(spots.length);
  const picked: V[] = [];
  for (let k = 0; k < count; k++) {
    let top = -1,
      gain = 1.5;
    for (let i = 0; i < cand.length; i++) {
      let s = 0;
      for (const [j, w] of seen[i]) if (w > best[j]) s += w - best[j];
      if (s > gain) (gain = s), (top = i);
    }
    if (top < 0) break;
    for (const [j, w] of seen[top]) best[j] = Math.max(best[j], w);
    picked.push(cand[top]);
  }
  plan.probes = picked.map((p) => ({ p: [p.x, p.y, p.z], ...roomBox(world, p) }));
  // Zuordnung je Rasterpunkt
  for (let y = 0; y < g.ny; y++)
    for (let z = 0; z < g.nz; z++)
      for (let x = 0; x < g.nx; x++) {
        const i = (y * g.nz + z) * g.nx + x;
        if (!g.valid[i]) continue;
        const q = { x: g.min[0] + (x + 0.5) * GI_CELL, y: g.min[1] + floorAt(g, x, z) + (y + 0.5) * GI_CELL_Y, z: g.min[2] + (z + 0.5) * GI_CELL };
        const near = picked
          .map((p, k) => [Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z), k])
          .filter(([d]) => d < REACH * 1.6)
          .sort((u, v) => u[0] - v[0]);
        for (const [, k] of near.slice(0, 5)) {
          if (plan.b[i]) break;
          if (!sees(q, picked[k])) continue;
          if (plan.a[i]) plan.b[i] = k + 1;
          else plan.a[i] = k + 1;
        }
      }
  return plan;
}

/** Abstand zu Wänden und Decke: je Richtung ein kleiner Fächer, der mittlere Wert zählt (Möbel und Lücken stören dann nicht) */
function roomBox(world: CollisionWorld, p: V): Pick<Probe, 'min' | 'max'> {
  const reach = (axis: 0 | 1 | 2, s: 1 | -1) => {
    const hits: number[] = [];
    for (const u of [-0.45, 0, 0.45])
      for (const v of [-0.3, 0, 0.3]) {
        const d = [0, 0, 0];
        d[axis] = s;
        d[(axis + 1) % 3] = u;
        d[(axis + 2) % 3] = v;
        const l = Math.hypot(d[0], d[1], d[2]);
        const h = world.raycast(p, { x: d[0] / l, y: d[1] / l, z: d[2] / l }, FAR);
        hits.push(h ? h.t / l : FAR);
      }
    return hits.sort((a, b) => a - b)[4];
  };
  const c = [p.x, p.y, p.z] as const;
  const side = (s: 1 | -1) => ([0, 1, 2] as const).map((a) => c[a] + s * Math.max(0.6, reach(a, s))) as [number, number, number];
  return { min: side(-1), max: side(1) };
}
