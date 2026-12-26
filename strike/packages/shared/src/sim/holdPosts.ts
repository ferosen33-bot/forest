import type { Vec3 } from '../math';
import type { NavGrid } from '../nav';
import type { CollisionWorld } from '../world/collision';
import type { MapDef } from '../world/types';
import { siteRoutes } from './routes';

/**
 * Halteposten der Verteidiger: Entfernung (m), auf die ein anrückender Angreifer zuerst in Sicht kommen soll. Wer am
 * Ende einer 50-m-Gasse steht, verliert das erste Duell gegen Gewehre; wer zu nah steht, wird überrannt. 24 m gemessen besser als 18.
 */
export const HOLD_CONTACT = { min: 10, best: 24, max: 36 };
/** So weit tritt ein Verteidiger zur Seite, um hinter seine Ecke zu kommen (m) */
const STEP_ASIDE = 1.3;
/** So nah an der Linie Platz → Zugang liegen die Posten (m) */
const REACH = 15;
/** Haltepunkt zwischen Platzmitte (0) und Zugang (1), wenn die Map nichts vorgibt */
export const HOLD_T = 0.5;
const EYE = 1.6;

export interface HoldPost {
  pos: Vec3;
  /** Punkt auf dem Anlaufweg, an dem der Angreifer zuerst sichtbar wird */
  look: Vec3;
  /** Einen Schritt zur Seite: von dort und auf den Posten ist die Sicht versperrt (Ecke zum Nachladen). null = offener Posten */
  cover: Vec3 | null;
}
/** je Map, Haltepunkt, Platz und Weg einmal berechnet (Geometrie der Bomben-Maps ändert sich nicht) */
const POSTS = new Map<string, HoldPost[]>();

type PostSim = { map: MapDef; nav: NavGrid; world: CollisionWorld };

/** Anlaufweg auf ~1,8 m verdichtet */
function dense(wp: Vec3[]): Vec3[] {
  const way: Vec3[] = [];
  for (let i = 0; i < wp.length; i++) {
    const a = wp[Math.max(0, i - 1)],
      b = wp[i];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 1.8));
    for (let k = 1; k <= n; k++) way.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
  }
  return way;
}

/**
 * Halteposten an Bombenplatz `si` (Mitte `c`) gegen Angriffsweg `ri`, beste zuerst, ≥ 3,5 m auseinander. Bevorzugt werden Ecken:
 * ein Schritt zur Seite nimmt die Sicht, der Angreifer erscheint auf mittlere Entfernung, und von den übrigen Wegen aus ist der
 * Posten nicht zu sehen.
 */
export function holdPosts(sim: PostSim, si: number, c: Vec3, ri: number): HoldPost[] {
  const t = sim.map.botHold ?? HOLD_T;
  const key = `${sim.map.id}/${t}/${si}/${ri}`;
  const had = POSTS.get(key);
  if (had) return had;
  const { nav, world } = sim;
  const res: HoldPost[] = [];
  const routes = siteRoutes(sim.map, nav, si),
    route = routes[ri];
  if (route && route.way.length > 1) {
    const way = dense(route.way);
    // Die übrigen Wege: nur ihr Ende am Platz kann dem Posten in den Rücken fallen
    const others = routes.filter((r) => r !== route).flatMap((r) => dense(r.way).slice(-22));
    const sees = (q: Vec3, eye: Vec3) => world.lineOfSight({ x: q.x, y: q.y + EYE, z: q.z }, eye);
    const at = { x: c.x + (route.entry.x - c.x) * t, y: c.y + (route.entry.y - c.y) * Math.min(1, Math.max(0, t)), z: c.z + (route.entry.z - c.z) * t };
    const found: (HoldPost & { cost: number })[] = [];
    const seen = new Set<number>();
    for (let dx = -REACH; dx <= REACH; dx += 2)
      for (let dz = -REACH; dz <= REACH; dz += 2) {
        const off = Math.hypot(dx, dz);
        if (off > REACH) continue;
        const n = nav.nearest({ x: at.x + dx, y: at.y, z: at.z + dz }, 1.5, true);
        if (n < 0 || seen.has(n)) continue;
        seen.add(n);
        const pos = nav.pos(n);
        if (Math.hypot(pos.x - c.x, pos.z - c.z) > 26) continue;
        const eye = { x: pos.x, y: pos.y + EYE, z: pos.z };
        const look = way.find((q) => Math.hypot(q.x - pos.x, q.z - pos.z) < 80 && sees(q, eye));
        if (!look) continue;
        const d = Math.hypot(look.x - pos.x, look.z - pos.z);
        if (d < HOLD_CONTACT.min || d > HOLD_CONTACT.max) continue;
        // Ecke: ein Schritt nach links oder rechts nimmt die Sicht auf den Zugang
        let cover: Vec3 | null = null;
        for (const s of [1, -1]) {
          const m = nav.nearest({ x: pos.x + ((look.z - pos.z) / d) * STEP_ASIDE * s, y: pos.y, z: pos.z - ((look.x - pos.x) / d) * STEP_ASIDE * s }, 0.8, true);
          if (m < 0 || m === n) continue;
          const q = nav.pos(m);
          if (Math.abs(q.y - pos.y) < 0.4 && !sees(look, { x: q.x, y: q.y + EYE, z: q.z })) {
            cover = q;
            break;
          }
        }
        const back = others.filter((q) => Math.hypot(q.x - pos.x, q.z - pos.z) < 45 && sees(q, eye)).length;
        found.push({ pos, look, cover, cost: Math.abs(d - HOLD_CONTACT.best) * 0.8 + off * 0.5 + (cover ? 0 : 9) + Math.min(12, back * 0.6) });
      }
    found.sort((a, b) => a.cost - b.cost);
    for (const { pos, look, cover } of found) if (res.length < 6 && res.every((o) => Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) >= 3.5)) res.push({ pos, look, cover });
  }
  POSTS.set(key, res);
  return res;
}
