import { dirFromAngles, hash32 } from '../math';
import type { SpawnPoint } from '../world/types';
import type { Simulation } from './Simulation';

/** Über die ganze Map verteilte Punkte auf freier Fläche, Blick in die längste freie Richtung */
export function openPoints(sim: Simulation): SpawnPoint[] {
  const { nav, map, world } = sim;
  const reach = nav.reachable(nav.nearest(map.spawns[1][0].pos));
  const back = nav.reachable(nav.nearest(map.spawns[2][0].pos));
  const open: number[] = [];
  // auf dem Boden: kein Einstieg auf Kisten oder Dächern
  for (let n = 0; n < nav.xs.length; n++) if (reach[n] && back[n] && nav.adj[n].length >= 8 && nav.adj[n].every((m) => Math.abs(nav.ys[m] - nav.ys[n]) < 0.2)) open.push(n);
  const out: SpawnPoint[] = [];
  let min = 16;
  while (out.length < 28 && min >= 7) {
    for (let k = 0; k < open.length && out.length < 48; k++) {
      const pos = nav.pos(open[hash32(k, 77) % open.length]);
      if (out.some((o) => Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) < min)) continue;
      let yaw = 0,
        far = -1;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2 - Math.PI;
        const d = dirFromAngles(a, 0);
        const t = world.raycast({ x: pos.x, y: pos.y + 1.5, z: pos.z }, d, 45)?.t ?? 45;
        if (t > far) (far = t), (yaw = a);
      }
      if (far > 7) out.push({ pos, yaw });
    }
    min -= 3;
  }
  return out.length ? out : [...map.spawns[1], ...map.spawns[2]];
}
