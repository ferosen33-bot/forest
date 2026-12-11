import { MOVEMENT } from './config';
import type { Vec3 } from './math';
import { hullHeight } from './movement';
import type { HitRegion } from './weapons';

/** Kapsel (Segment a–b mit Radius r) bzw. Kugel (a=b). Koordinaten in Weltkoordinaten. */
export interface Hitbox {
  region: HitRegion;
  a: Vec3;
  b: Vec3;
  r: number;
}

/** Lokale Hitbox-Definition für stehende Pose; y wird beim Ducken proportional gestaucht. */
const LOCAL: { region: HitRegion; a: [number, number, number]; b: [number, number, number]; r: number }[] = [
  { region: 'head', a: [0, 1.66, -0.02], b: [0, 1.66, -0.02], r: 0.135 },
  { region: 'chest', a: [0, 1.2, 0], b: [0, 1.44, 0], r: 0.21 },
  { region: 'chest', a: [-0.27, 1.12, -0.08], b: [-0.3, 1.42, 0], r: 0.075 },
  { region: 'chest', a: [0.27, 1.12, -0.08], b: [0.3, 1.42, 0], r: 0.075 },
  { region: 'stomach', a: [0, 0.9, 0], b: [0, 1.12, 0], r: 0.185 },
  { region: 'legs', a: [-0.11, 0.08, 0], b: [-0.11, 0.86, 0], r: 0.1 },
  { region: 'legs', a: [0.11, 0.08, 0], b: [0.11, 0.86, 0], r: 0.1 },
];

/** Hitboxen eines Spielers an Fußposition pos, Blickrichtung yaw, Ducken duck. */
export function playerHitboxes(pos: Vec3, yaw: number, duck: number, scale = 1): Hitbox[] {
  const sy = (hullHeight(duck) / MOVEMENT.standHeight) * scale;
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const tr = (p: [number, number, number]): Vec3 => ({
    // lokale x = rechts, lokale z = -vorne (yaw-Rotation um Y)
    x: pos.x + p[0] * c * scale + p[2] * s * scale,
    y: pos.y + p[1] * sy,
    z: pos.z - p[0] * s * scale + p[2] * c * scale,
  });
  return LOCAL.map((l) => ({ region: l.region, a: tr(l.a), b: tr(l.b), r: l.r * scale }));
}

/** Strahl (o + t·d, d normiert) gegen Kapsel. Gibt t oder -1 zurück. */
export function rayCapsule(o: Vec3, d: Vec3, a: Vec3, b: Vec3, r: number): number {
  const bax = b.x - a.x,
    bay = b.y - a.y,
    baz = b.z - a.z;
  const oax = o.x - a.x,
    oay = o.y - a.y,
    oaz = o.z - a.z;
  const baba = bax * bax + bay * bay + baz * baz;
  if (baba < 1e-10) return raySphere(o, d, a, r);
  const bard = bax * d.x + bay * d.y + baz * d.z;
  const baoa = bax * oax + bay * oay + baz * oaz;
  const rdoa = d.x * oax + d.y * oay + d.z * oaz;
  const oaoa = oax * oax + oay * oay + oaz * oaz;
  const A = baba - bard * bard;
  const B = baba * rdoa - baoa * bard;
  const C = baba * oaoa - baoa * baoa - r * r * baba;
  const h = B * B - A * C;
  if (h >= 0 && A > 1e-12) {
    const t = (-B - Math.sqrt(h)) / A;
    const y = baoa + t * bard;
    if (y > 0 && y < baba && t >= 0) return t;
  }
  // Kappen
  const t1 = raySphere(o, d, a, r);
  const t2 = raySphere(o, d, b, r);
  if (t1 < 0) return t2;
  if (t2 < 0) return t1;
  return Math.min(t1, t2);
}

export function raySphere(o: Vec3, d: Vec3, c: Vec3, r: number): number {
  const ox = o.x - c.x,
    oy = o.y - c.y,
    oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const h = b * b - cc;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  if (t >= 0) return t;
  const t2 = -b + Math.sqrt(h);
  return t2 >= 0 ? 0 : -1;
}

/** Nächste getroffene Hitbox (Kopf gewinnt bei Gleichstand nicht – echte Distanz zählt). */
export function rayHitboxes(o: Vec3, d: Vec3, boxes: Hitbox[], maxT: number): { t: number; region: HitRegion } | null {
  let best: { t: number; region: HitRegion } | null = null;
  for (const hb of boxes) {
    const t = rayCapsule(o, d, hb.a, hb.b, hb.r);
    if (t >= 0 && t <= maxT && (!best || t < best.t)) best = { t, region: hb.region };
  }
  return best;
}
