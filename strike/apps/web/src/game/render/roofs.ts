import { CollisionWorld, MOVEMENT, NavGrid, type Brush, type MapDef } from '@strike/shared';

/**
 * Welche Dächer kann kein Spieler betreten? Nur dort dürfen rein optische Dachaufbauten (ohne Kollision) und
 * Brüstungen stehen – sonst liefe man durch sie hindurch.
 *
 * Grundlage ist das Navigationsraster der Bots (begehbare 1-m-Zellen, Stufen und Absprünge), erreichbar von allen
 * Spawns. Weil Spieler zusätzlich springen können, gilt ein Dach auch dann als erreichbar, wenn eine erreichbare
 * Zelle bis zu 2,5 m daneben höchstens ROOF_JUMP_MARGIN tiefer liegt (Sprung + Ducksprung mit Reserve).
 */
export const ROOF_JUMP_MARGIN = (MOVEMENT.jumpVelocity * MOVEMENT.jumpVelocity) / (2 * MOVEMENT.gravity) + 0.7;

/** Augenhöhe im Stand plus Sprunghöhe: höchster Punkt, von dem aus ein Spieler sehen bzw. gesehen werden kann. */
export const ROOF_EYE_MARGIN = 1.75 + (MOVEMENT.jumpVelocity * MOVEMENT.jumpVelocity) / (2 * MOVEMENT.gravity) + 0.1;

/**
 * Liefert eine Prüfung „darf dieses Dach optisch bestückt werden?“: Das Dach ist von keinem Spieler erreichbar
 * UND liegt höher als jedes Spielerauge auf der ganzen Map (höchste erreichbare Bodenfläche + Augenhöhe + Sprung).
 * Damit verläuft jede Sichtlinie zwischen zwei Spielern unterhalb der Dachkante – Dachaufbauten ohne Kollision
 * können niemanden verdecken („falsche Deckung“ ausgeschlossen).
 */
export function roofReach(map: MapDef): ((b: Brush) => boolean) & { maxEye: number } {
  const world = new CollisionWorld(map);
  // Türen/Tore offen annehmen: Was hinter einem Tor liegt, wird im Spielverlauf erreichbar
  for (const d of map.dynamics) if (d.id) world.setEnabled(d.id, false);
  const nav = new NavGrid(map, world);
  const seen = new Uint8Array(nav.size);
  const starts = [...map.spawns[1], ...map.spawns[2], ...(map.ze?.stages.flatMap((s) => s.zombieSpawns ?? []) ?? [])];
  for (const s of starts) {
    const n = nav.nearest(s.pos);
    if (n < 0 || seen[n]) continue;
    const r = nav.reachable(n);
    for (let i = 0; i < r.length; i++) if (r[i]) seen[i] = 1;
  }
  const pts: number[] = [];
  for (let i = 0; i < nav.size; i++) if (seen[i]) pts.push(i);
  let maxY = -Infinity;
  for (const i of pts) maxY = Math.max(maxY, nav.ys[i]);
  const maxEye = maxY + ROOF_EYE_MARGIN;
  const fn = (b: Brush) => {
    const top = b.max.y;
    if (top < maxEye) return false;
    for (const i of pts) {
      const x = nav.xs[i],
        y = nav.ys[i],
        z = nav.zs[i];
      const dx = Math.max(b.min.x - x, 0, x - b.max.x),
        dz = Math.max(b.min.z - z, 0, z - b.max.z);
      if (dx === 0 && dz === 0 && Math.abs(y - top) < 0.35) return false; // auf dem Dach
      if (Math.hypot(dx, dz) <= 2.5 && y >= top - ROOF_JUMP_MARGIN) return false; // per Sprung erreichbar
    }
    return true;
  };
  return Object.assign(fn, { maxEye });
}
