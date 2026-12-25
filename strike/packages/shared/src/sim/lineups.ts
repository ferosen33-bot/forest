import type { Vec3 } from '../math';
import type { NavGrid } from '../nav';
import type { CollisionWorld } from '../world/collision';
import type { MapDef } from '../world/types';
import { planThrow } from './botNades';
import { siteRoutes } from './routes';

/**
 * Wurfstellen: Vom Sammelpunkt eines Angriffswegs aus steht oft eine Wand im Weg. Wie Spieler, die sich ihre Würfe
 * merken, kennen die Bots deshalb je Weg feste Stellen, von denen Rauch und Blendgranate sicher ankommen.
 */
export interface Lineup {
  kind: 'smoke' | 'flash';
  from: Vec3;
  target: Vec3;
  key: string;
}

/** Größter Fehler (m) beim Suchen; geworfen wird mit etwas mehr Spielraum, weil der Bot nie genau gleich steht */
const ERR = { smoke: 2.6, flash: 3.5 } as const;
/** Umkreis (m) um den Sammelpunkt, in dem gesucht wird, und Raster */
const REACH = 6,
  GRID = 1.5;
const EYE = 1.62;

interface Found {
  /** je Weg `si/ri`: ab welchem Suchschritt das Ergebnis feststeht */
  routes: Map<string, { at: number; list: Lineup[] }>;
  steps: number;
  gen: Generator<void> | null;
}
const CACHE = new Map<string, Found>();

function* search(map: MapDef, nav: NavGrid, world: CollisionWorld, posts: Posts, out: Found): Generator<void> {
  const ct = map.spawns[2] ?? [];
  for (let si = 0; si < map.bombsites.length; si++) {
    const z = map.bombsites[si].zone;
    const c = { x: (z.min.x + z.max.x) / 2, y: z.min.y + 0.2, z: (z.min.z + z.max.z) / 2 };
    const routes = siteRoutes(map, nav, si);
    for (let ri = 0; ri < routes.length; ri++) {
      const { way, stage, entry } = routes[ri];
      const st = way[Math.min(stage, way.length - 1)];
      const into = (f: number, up: number) => ({ x: entry.x + (c.x - entry.x) * f, y: entry.y + (c.y - entry.y) * f + up, z: entry.z + (c.z - entry.z) * f });
      // Rauch: erst die Seite der Verteidiger und ihre besten Halteposten, sonst der Zugang selbst
      const smoke: Vec3[] = [];
      if (ct.length) {
        const sx = ct.reduce((a, s) => a + s.pos.x, 0) / ct.length - c.x,
          sz = ct.reduce((a, s) => a + s.pos.z, 0) / ct.length - c.z;
        const l = Math.hypot(sx, sz) || 1;
        smoke.push({ x: c.x + (sx / l) * 6, y: c.y, z: c.z + (sz / l) * 6 });
      }
      for (const h of posts(si, c, ri).slice(0, 3)) smoke.push({ x: h.pos.x, y: h.pos.y + 0.2, z: h.pos.z });
      smoke.push(into(0.7, 0.2), into(0.4, 0.2));
      // Blendgranate: hoch über den Zugang bzw. den vorderen Teil des Platzes
      const flash = [into(0.55, 2.4), into(0.8, 2.4), into(0.3, 2.4)];
      // Stellen rund um den Sammelpunkt, nächste zuerst
      const spots: Vec3[] = [];
      const seen = new Set<number>();
      for (let dx = -REACH; dx <= REACH; dx += GRID)
        for (let dz = -REACH; dz <= REACH; dz += GRID) {
          const n = nav.nearest({ x: st.x + dx, y: st.y, z: st.z + dz }, 1.5, true);
          if (n < 0 || seen.has(n)) continue;
          seen.add(n);
          const p = nav.pos(n);
          if (Math.abs(p.y - st.y) < 1.2 && Math.hypot(p.x - st.x, p.z - st.z) <= REACH && Math.hypot(p.x - c.x, p.z - c.z) > 11) spots.push(p);
        }
      spots.sort((a, b) => Math.hypot(a.x - st.x, a.z - st.z) - Math.hypot(b.x - st.x, b.z - st.z));
      const list: Lineup[] = [];
      for (const [kind, targets, max] of [
        ['smoke', smoke, 2],
        ['flash', flash, 1],
      ] as const) {
        let n = 0;
        for (const t of targets) {
          if (n >= max) break;
          if (list.some((o) => o.kind === kind && Math.hypot(o.target.x - t.x, o.target.z - t.z) < 5)) continue;
          for (const from of spots) {
            const d = Math.hypot(t.x - from.x, t.z - from.z);
            if (d > 34 || d < 7) continue;
            // zwei Werfer stehen nicht auf derselben Stelle
            if (list.some((o) => Math.hypot(o.from.x - from.x, o.from.z - from.z) < 1.2)) continue;
            const plan = planThrow(world, { x: from.x, y: from.y + EYE, z: from.z }, t, kind, ERR[kind]);
            yield;
            if (!plan) continue;
            list.push({ kind, from, target: t, key: `stelle${si}/${ri}/${list.length}` });
            n++;
            break;
          }
        }
      }
      out.routes.set(`${si}/${ri}`, { at: out.steps, list });
    }
  }
}

/** Suchschritte je Match: Das Ergebnis gilt erst, wenn das Match selbst so weit wäre – sonst hinge ein Verlauf davon ab, ob vorher schon eines lief */
const PROGRESS = new WeakMap<object, { tick: number; n: number }>();

type Posts = (si: number, c: Vec3, ri: number) => { pos: Vec3 }[];
type LineupSim = { map: MapDef; nav: NavGrid; world: CollisionWorld };

function start(sim: LineupSim, posts: Posts): Found {
  let f = CACHE.get(sim.map.id);
  if (!f) {
    CACHE.set(sim.map.id, (f = { routes: new Map(), steps: 0, gen: null }));
    f.gen = search(sim.map, sim.nav, sim.world, posts, f);
  }
  return f;
}
function next(f: Found) {
  f.steps++;
  if (f.gen!.next().done) f.gen = null;
}

/** Einmal je Tick aufrufen: rechnet höchstens einen Wurf weiter, damit die Suche nirgends ruckelt */
export function stepLineups(sim: LineupSim & { tick: number }, posts: Posts) {
  let p = PROGRESS.get(sim);
  if (!p) PROGRESS.set(sim, (p = { tick: -1, n: 0 }));
  if (p.tick === sim.tick) return;
  p.tick = sim.tick;
  const f = start(sim, posts);
  p.n++;
  if (f.gen && p.n > f.steps) next(f);
}

/** Granatenübung: `ms` Millisekunden an der Suche weiterrechnen. Fertig: alle Wurfstellen der Map mit Platz und Weg, sonst null */
export function searchLineups(sim: LineupSim, posts: Posts, ms: number): { si: number; ri: number; spot: Lineup }[] | null {
  const f = start(sim, posts);
  for (const t = performance.now(); f.gen && performance.now() - t < ms; ) next(f);
  return f.gen ? null : [...f.routes].flatMap(([key, r]) => r.list.map((spot) => ({ si: +key.split('/')[0], ri: +key.split('/')[1], spot })));
}

/** Bekannte Wurfstellen eines Angriffswegs; null = noch nicht berechnet */
export function lineups(sim: { map: MapDef }, si: number, ri: number): Lineup[] | null {
  const r = CACHE.get(sim.map.id)?.routes.get(`${si}/${ri}`);
  return r && (PROGRESS.get(sim)?.n ?? 0) >= r.at ? r.list : null;
}
