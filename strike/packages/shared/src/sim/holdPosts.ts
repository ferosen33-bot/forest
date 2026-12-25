import type { Vec3 } from '../math';
import type { NavGrid } from '../nav';
import type { CollisionWorld } from '../world/collision';
import type { MapDef } from '../world/types';
import { siteRoutes } from './routes';

/**
 * Halteposten der Verteidiger: Entfernung (m), auf die ein anrückender Angreifer zuerst in Sicht kommen soll. Wer am
 * Ende einer 50-m-Gasse steht, verliert das erste Duell gegen Gewehre; wer zu nah steht, wird überrannt.
 */
export const HOLD_CONTACT = { min: 13, best: 20, max: 28 };
export interface HoldPost {
  pos: Vec3;
  /** Punkt auf dem Anlaufweg, an dem der Angreifer zuerst sichtbar wird */
  look: Vec3;
}
/** je Map und Platz einmal berechnet (Geometrie der Bomben-Maps ändert sich nicht) */
const POSTS = new Map<string, HoldPost[]>();

type PostSim = { map: MapDef; nav: NavGrid; world: CollisionWorld };

/** Halteposten an Bombenplatz si gegen Angriffsweg ri: Punkte mit Deckung vor weiten Sichtlinien des Anlaufwegs, beste zuerst, ≥ 3,5 m auseinander */
export function holdPosts(sim: PostSim, si: number, c: Vec3, ri: number): HoldPost[] {
  const key = `${sim.map.id}/${si}/${ri}`;
  const had = POSTS.get(key);
  if (had) return had;
  const nav = sim.nav;
  const res: HoldPost[] = [];
  const wp = siteRoutes(sim.map, nav, si)[ri]?.way ?? [];
  if (wp.length > 1) {
    // Anlaufweg auf ~1,8 m verdichten
    const way: Vec3[] = [];
    for (let i = 0; i < wp.length; i++) {
      const a = wp[Math.max(0, i - 1)],
        b = wp[i];
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / 1.8));
      for (let k = 1; k <= n; k++) way.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n });
    }
    const found: (HoldPost & { cost: number })[] = [];
    const seen = new Set<number>();
    for (let dx = -15; dx <= 15; dx += 2.5)
      for (let dz = -15; dz <= 15; dz += 2.5) {
        const n = nav.nearest({ x: c.x + dx, y: c.y, z: c.z + dz }, 2, true);
        if (n < 0 || seen.has(n)) continue;
        seen.add(n);
        const pos = nav.pos(n);
        const eye = { x: pos.x, y: pos.y + 1.5, z: pos.z };
        const look = way.find((q) => Math.hypot(q.x - pos.x, q.z - pos.z) < 80 && sim.world.lineOfSight({ x: q.x, y: q.y + 1.6, z: q.z }, eye));
        if (!look) continue;
        const d = Math.hypot(look.x - pos.x, look.z - pos.z);
        if (d < HOLD_CONTACT.min || d > HOLD_CONTACT.max) continue;
        found.push({ pos, look, cost: Math.abs(d - HOLD_CONTACT.best) + Math.hypot(dx, dz) * 0.5 });
      }
    found.sort((a, b) => a.cost - b.cost);
    for (const f of found) if (res.length < 6 && res.every((o) => Math.hypot(o.pos.x - f.pos.x, o.pos.z - f.pos.z) >= 3.5)) res.push({ pos: f.pos, look: f.look });
  }
  POSTS.set(key, res);
  return res;
}
