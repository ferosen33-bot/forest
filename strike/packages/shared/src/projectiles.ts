import { TICK_DT } from './config';
import { GRENADE_RULES } from './weapons';
import { dirFromAngles, type Vec3 } from './math';
import type { CollisionWorld } from './world/collision';
import type { GrenadeKind } from './weapons';
import { GLASS } from './sim/glass';

export interface Grenade {
  id: number;
  kind: GrenadeKind;
  owner: number;
  team: number;
  pos: Vec3;
  vel: Vec3;
  fuse: number;
  resting: boolean;
  bounces: number;
}

/**
 * Bewegt eine Granate einen Tick weiter (Strahl-Sweep gegen die Welt, Reflexion an Flächen). Gibt true bei Aufprall zurück.
 * Mit `onPane` durchschlägt sie Glasscheiben (und meldet sie), sonst prallt sie daran ab (abgelegte Waffen).
 */
export function stepGrenade(g: Pick<Grenade, 'pos' | 'vel' | 'fuse' | 'resting' | 'bounces'> & { kind?: GrenadeKind }, world: CollisionWorld, dt: number, onPane?: (pane: number, at: Vec3, dir: Vec3) => void): boolean {
  g.fuse -= dt;
  if (g.resting) return false;
  g.vel.y -= GRENADE_RULES.gravity * dt;
  let remaining = dt;
  let bounced = false;
  for (let iter = 0, panes = 0; iter < 3 && remaining > 1e-6; iter++) {
    const sp = Math.hypot(g.vel.x, g.vel.y, g.vel.z);
    if (sp < 1e-6) break;
    const d = { x: g.vel.x / sp, y: g.vel.y / sp, z: g.vel.z / sp };
    const dist = sp * remaining;
    const hit = world.raycast(g.pos, d, dist + GRENADE_RULES.radius, { ignoreShootThrough: false });
    if (!hit || hit.t > dist + GRENADE_RULES.radius - 1e-4) {
      g.pos.x += d.x * dist;
      g.pos.y += d.y * dist;
      g.pos.z += d.z * dist;
      break;
    }
    if (hit.pane >= 0 && onPane && panes < 4) {
      // Durch die Scheibe: gleich dahinter weiter, mit weniger Schwung
      panes++;
      iter--;
      onPane(hit.pane, { x: g.pos.x + d.x * hit.t, y: g.pos.y + d.y * hit.t, z: g.pos.z + d.z * hit.t }, d);
      const through = hit.tExit + 0.01;
      g.pos.x += d.x * through;
      g.pos.y += d.y * through;
      g.pos.z += d.z * through;
      remaining = Math.max(0, remaining * (1 - through / Math.max(dist, 1e-6)));
      g.vel.x *= GLASS.nadeSpeed;
      g.vel.y *= GLASS.nadeSpeed;
      g.vel.z *= GLASS.nadeSpeed;
      continue;
    }
    const travel = Math.max(0, hit.t - GRENADE_RULES.radius);
    g.pos.x += d.x * travel;
    g.pos.y += d.y * travel;
    g.pos.z += d.z * travel;
    remaining *= 1 - travel / Math.max(dist, 1e-6);
    // Reflexion
    const vn = g.vel.x * hit.nx + g.vel.y * hit.ny + g.vel.z * hit.nz;
    const e = GRENADE_RULES.restitution;
    g.vel.x -= (1 + e) * vn * hit.nx;
    g.vel.y -= (1 + e) * vn * hit.ny;
    g.vel.z -= (1 + e) * vn * hit.nz;
    // Tangentiale Reibung
    const f = GRENADE_RULES.friction;
    if (hit.ny > 0.6) {
      g.vel.x *= f;
      g.vel.z *= f;
    }
    g.bounces++;
    // Brandgranate: zerspringt am Boden
    if (g.kind === 'fire' && hit.ny > 0.6) {
      g.fuse = 0;
      g.resting = true;
      g.vel.x = g.vel.y = g.vel.z = 0;
      return false;
    }
    bounced = Math.abs(vn) > 1.2;
    if (hit.ny > 0.6 && Math.hypot(g.vel.x, g.vel.y, g.vel.z) < 0.6) {
      g.resting = true;
      g.vel.x = g.vel.y = g.vel.z = 0;
      break;
    }
  }
  return bounced;
}

export function makeGrenade(id: number, kind: GrenadeKind, owner: number, team: number, eye: Vec3, dir: Vec3, inheritVel: Vec3, lob: boolean): Grenade {
  const speed = lob ? GRENADE_RULES.lobSpeed : GRENADE_RULES.throwSpeed;
  return {
    id,
    kind,
    owner,
    team,
    pos: { x: eye.x + dir.x * 0.3, y: eye.y + dir.y * 0.3 - 0.05, z: eye.z + dir.z * 0.3 },
    vel: {
      x: dir.x * speed + inheritVel.x * 0.9,
      y: dir.y * speed + inheritVel.y * 0.9 + (lob ? 2 : 1.5),
      z: dir.z * speed + inheritVel.z * 0.9,
    },
    fuse: GRENADE_RULES.fuse[kind],
    resting: false,
    bounces: 0,
  };
}

/** Abwurf aus der Hand: wie makeGrenade, startet aber nie in einer Wand, vor der man direkt steht */
export function launchGrenade(world: CollisionWorld, id: number, kind: GrenadeKind, owner: number, team: number, eye: Vec3, yaw: number, pitch: number, inheritVel: Vec3, lob: boolean): Grenade {
  const dir = dirFromAngles(yaw, pitch);
  const g = makeGrenade(id, kind, owner, team, eye, dir, inheritVel, lob);
  const hit = world.raycast(eye, dir, 0.45);
  if (hit) {
    const t = Math.max(0, hit.t - 0.12);
    g.pos = { x: eye.x + dir.x * t, y: eye.y + dir.y * t, z: eye.z + dir.z * t };
  }
  return g;
}

/** Scheiben hält kein Wurf auf: wer vorausrechnet, rechnet wie das Spiel mit dem Durchschlag */
const throughGlass = () => undefined;

export interface FlightPath {
  /** Punkte der Bahn, einer je Tick, bis die Granate liegt oder zündet */
  pts: Vec3[];
  /** Stellen, an denen sie abprallt */
  hits: Vec3[];
  /** Zündpunkt und Zeit bis dahin (s) */
  end: Vec3;
  time: number;
}

/** Rechnet einen Wurf mit derselben Physik wie das Spiel bis zur Zündung voraus; `g` bleibt unverändert */
export function flightPath(world: CollisionWorld, start: Grenade): FlightPath {
  const g: Grenade = { ...start, pos: { ...start.pos }, vel: { ...start.vel } };
  const pts = [{ ...g.pos }],
    hits: Vec3[] = [];
  let ticks = 0,
    rest = 0;
  while (g.fuse > 0) {
    const n = g.bounces;
    stepGrenade(g, world, TICK_DT, throughGlass);
    ticks++;
    if (g.bounces > n) hits.push({ ...g.pos });
    if (!rest) pts.push({ ...g.pos });
    if (g.resting) rest = 1;
  }
  return { pts, hits, end: { ...g.pos }, time: ticks * TICK_DT };
}
