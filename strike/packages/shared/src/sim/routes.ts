import type { Vec3 } from '../math';
import type { NavGrid } from '../nav';
import type { MapDef } from '../world/types';

/**
 * Angriffswege: Von einem Spawn zu einem Ziel gibt es auf jeder Bomben-Map mehrere sinnvolle Wege. Die reine
 * Wegsuche liefert immer nur den kürzesten – dann kämen alle Bots jede Runde durch dieselbe Tür. Hier werden die
 * Alternativen aus dem Navigationsraster bestimmt: kürzesten Weg nehmen, seine Mitte verteuern, neu suchen.
 */
export interface Route {
  /** Wegpunkte im Abstand von etwa STEP Metern, letzter = Ziel */
  way: Vec3[];
  /** Weglänge in Metern (waagerecht) */
  length: number;
  /** Punkt 16 m vor dem Ziel: von hier kommen die Angreifer */
  entry: Vec3;
  /** Index des Wegpunkts, an dem sich die Angreifer sammeln (gut 24 m vor dem Ziel) */
  stage: number;
}

const STEP = 7;
/** Abstand, in dem ein Wegpunkt als „derselbe Weg“ gilt */
const NEAR = 5;
/** Umwege bis zu diesem Vielfachen des kürzesten Wegs gelten als sinnvoll */
export const ROUTE_MAX_DETOUR = 1.5;
/** So viel eines neuen Wegs darf höchstens auf schon bekannten Wegen liegen (Anfang und Ende zählen nicht mit) */
export const ROUTE_MAX_SHARED = 0.6;
/** Vorgegebene Wege entfallen nur, wenn die Suche denselben Weg schon gefunden hat */
const PLANNED_MAX_SHARED = 0.8;
const ENTRY = 16;
const STAGE = 24;

export function findRoutes(nav: NavGrid, from: Vec3, to: Vec3, max = 4, via: Vec3[][] = []): Route[] {
  const s = nav.nearest(from, 6),
    t = nav.nearest(to, 6, true);
  if (s < 0 || t < 0) return [];
  const extra = new Float32Array(nav.size);
  const found: { nodes: number[]; mid: number[]; length: number }[] = [];
  const dist = (n: number, p: Vec3) => Math.hypot(nav.xs[n] - p.x, nav.zs[n] - p.z);
  const lengthOf = (nodes: number[]) => {
    let length = 0;
    for (let i = 1; i < nodes.length; i++) length += Math.hypot(nav.xs[nodes[i]] - nav.xs[nodes[i - 1]], nav.zs[nodes[i]] - nav.zs[nodes[i - 1]]);
    return length;
  };
  // Nur die Mitte unterscheidet Wege: am Spawn und am Platz laufen alle zusammen
  const midOf = (nodes: number[]) => nodes.filter((n) => dist(n, from) > 14 && dist(n, to) > 12);
  // Wege über vorgegebene Zwischenpunkte (obere Ebenen)
  const planned: typeof found = [];
  for (const points of via) {
    const stops = [s, ...points.map((p) => nav.nearest(p, 3)), t];
    const nodes: number[] = [s];
    for (let i = 1; i < stops.length; i++) {
      const leg = stops[i] < 0 ? null : nav.path(stops[i - 1], stops[i]);
      if (!leg) {
        nodes.length = 0;
        break;
      }
      nodes.push(...leg.slice(1));
    }
    if (nodes.length > 1) planned.push({ nodes, mid: midOf(nodes), length: lengthOf(nodes) });
  }
  /** Anteil eines Wegs, der auf schon gefundenen Wegen liegt */
  const sharedWith = (mid: number[]) => {
    const known = (n: number) => found.some((f) => f.mid.some((m) => Math.abs(nav.xs[m] - nav.xs[n]) < NEAR && Math.abs(nav.zs[m] - nav.zs[n]) < NEAR && Math.abs(nav.ys[m] - nav.ys[n]) < 2));
    return mid.length ? mid.filter(known).length / mid.length : 1;
  };
  for (let tries = 0; tries < 8 && found.length < max; tries++) {
    const nodes = nav.path(s, t, undefined, extra);
    if (!nodes || nodes.length < 2) break;
    const length = lengthOf(nodes);
    const mid = midOf(nodes);
    const shared = sharedWith(mid);
    if (!found.length || (shared <= ROUTE_MAX_SHARED && length <= found[0].length * ROUTE_MAX_DETOUR)) found.push({ nodes, mid, length });
    // Umgebung dieses Wegs verteuern, damit die nächste Suche ausweicht
    const near = new Set<number>();
    for (const m of mid) for (const n of nav.around(m, 3)) near.add(n);
    for (const n of near) extra[n] += 1;
  }
  for (const p of planned) if (sharedWith(p.mid) <= PLANNED_MAX_SHARED) found.push(p);
  return found.map(({ nodes, length }) => {
    const way: Vec3[] = [];
    let acc = 0;
    for (let i = 1; i < nodes.length; i++) {
      acc += Math.hypot(nav.xs[nodes[i]] - nav.xs[nodes[i - 1]], nav.zs[nodes[i]] - nav.zs[nodes[i - 1]]);
      if (acc >= STEP || i === nodes.length - 1) {
        way.push(nav.pos(nodes[i]));
        acc = 0;
      }
    }
    let back = 0,
      entry = nav.pos(nodes[0]);
    for (let i = nodes.length - 1; i > 0; i--) {
      back += Math.hypot(nav.xs[nodes[i]] - nav.xs[nodes[i - 1]], nav.zs[nodes[i]] - nav.zs[nodes[i - 1]]);
      if (back >= ENTRY) {
        entry = nav.pos(nodes[i - 1]);
        break;
      }
    }
    let stage = way.length - 1;
    for (let rest = 0; stage > 0 && rest < STAGE; stage--) rest += Math.hypot(way[stage].x - way[stage - 1].x, way[stage].z - way[stage - 1].z);
    return { way, length, entry, stage };
  });
}

const CACHE = new Map<string, Route[]>();
/** Angriffswege zu Bombenplatz `si`, je Map einmal berechnet (Geometrie der Bomben-Maps ändert sich nicht) */
export function siteRoutes(map: MapDef, nav: NavGrid, si: number): Route[] {
  const key = `${map.id}/${si}`;
  let r = CACHE.get(key);
  if (!r) {
    const z = map.bombsites[si]?.zone,
      sp = map.spawns[1][0]?.pos;
    r = z && sp ? findRoutes(nav, sp, { x: (z.min.x + z.max.x) / 2, y: z.min.y + 1, z: (z.min.z + z.max.z) / 2 }, 4, (map.attackVia ?? []).filter((v) => v.site === si).map((v) => v.via)) : [];
    CACHE.set(key, r);
  }
  return r;
}
