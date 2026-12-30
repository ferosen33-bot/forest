import type { MapDef } from '@strike/shared';
import { planDecals, uncovered } from '../../src/game/render/decals';
import { facadePlan, Solids } from '../../src/game/render/facades';

/** Wandfelder, Bauteile und Decals einer Karte, wie sie mapRenderer.ts an planArt übergibt */
export function buildSpots(map: MapDef) {
  const plan = facadePlan(map);
  const W = new Solids(map, map.brushes.filter((b) => !b.noCollide));
  const roof = (x: number, y: number, z: number) => {
    for (let v = y + 0.4; v < y + 14; v += 0.25) if (W.solid(x, v, z)) return true;
    return false;
  };
  return { world: { solid: (x: number, y: number, z: number) => W.solid(x, y, z), roof }, spots: plan.spots, boxes: plan.boxes, decals: uncovered(planDecals(map, plan.spots), plan.boxes) };
}
