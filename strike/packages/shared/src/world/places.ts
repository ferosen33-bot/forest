import type { MapDef } from './types';

/** so weit neben einem benannten Ort gilt dessen Name noch (m) */
const NEAR = 8;

/**
 * Name des Orts an einer Position: erster passender Eintrag (obere Orte stehen in den Maps vorn),
 * in den Lücken dazwischen der nächste Ort auf derselben Höhe.
 */
export function placeName(map: MapDef, p: { x: number; y: number; z: number }): string {
  let name = '',
    best = NEAR;
  for (const c of map.callouts) {
    const { min, max } = c.zone;
    if (p.y < min.y || p.y > max.y) continue;
    const d = Math.hypot(Math.max(min.x - p.x, 0, p.x - max.x), Math.max(min.z - p.z, 0, p.z - max.z));
    if (d === 0) return c.name;
    if (d < best) {
      best = d;
      name = c.name;
    }
  }
  return name;
}
