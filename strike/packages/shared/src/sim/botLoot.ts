import type { HeldWeapon } from '../gunplay';
import type { Vec3 } from '../math';
import { WEAPON_BY_ID } from '../weapons';
import type { DroppedWeapon } from './drops';
import type { SimPlayer } from './types';

/** Wann ein Bot eine Waffe vom Boden holt (Wege in m, Zeiten in s) */
export const LOOT = {
  /** So viel mehr muss sie wert sein als die eigene; sonst tauschten Bots AK und M4 ständig hin und her */
  gain: 600,
  /** Umweg ohne eigenes Gewehr, für eine bessere Waffe, zwischen den Runden, als Bombenträger, bei gelegter Bombe */
  none: 16,
  better: 9,
  over: 18,
  carrier: 5,
  planted: 4,
  /** So lange nach dem letzten Gegnerkontakt tauscht niemand */
  quiet: 4,
  /** Ab hier hinsehen und tauschen; klappt es so lange nicht, bleibt die Waffe liegen */
  grab: 1.5,
  tries: 2.5,
} as const;

/** Was ein Gewehr einem Bot wert ist: sein Preis, weniger mit knapper Munition, nichts ohne */
export function gunValue(w: HeldWeapon | null | undefined): number {
  if (!w) return 0;
  const def = WEAPON_BY_ID[w.id];
  const mags = (w.mag + w.reserve) / def.magSize;
  if (mags <= 0) return 0;
  // Das große Scharfschützengewehr kostet mehr als ein Sturmgewehr, hilft einem Bot im Nahkampf aber nicht mehr
  return Math.min(def.price, def.category === 'sniper' ? 2700 : 3300) * Math.min(1, 0.3 + mags * 0.5);
}

/** Beste erreichbare Waffe für `p` im Umkreis `reach`, oder null. `sees`: freie Sicht auf den Punkt */
export function pickLoot(p: SimPlayer, drops: Iterable<DroppedWeapon>, players: Iterable<SimPlayer>, reach: number, ownDelay: number, skip: ReadonlySet<number>, sees: (at: Vec3) => boolean): DroppedWeapon | null {
  const own = gunValue(p.gun.slots[1]);
  const mates = [...players].filter((m) => m !== p && m.alive && m.team === p.team);
  let best: DroppedWeapon | null = null,
    score = 0;
  for (const o of drops) {
    if (WEAPON_BY_ID[o.weapon.id].slot !== 1 || skip.has(o.id) || (o.by === p.id && o.fuse > -ownDelay)) continue;
    const worth = gunValue(o.weapon),
      gain = worth - own;
    if (gain <= (own ? LOOT.gain : 0)) continue;
    const d = Math.hypot(o.pos.x - p.move.pos.x, o.pos.z - p.move.pos.z);
    if (d >= reach || Math.abs(o.pos.y - p.move.pos.y) > 2) continue;
    // näher heran geht vor; doppelt so viel wert darf doppelt so weit weg sein
    const s = gain / (d + 4);
    if (s <= score) continue;
    // Wer näher dran ist und mehr davon hat, bekommt sie; Menschen auch dann, wenn sie nur ein bisschen besser ist
    const other = mates.some((m) => {
      const g = worth - gunValue(m.gun.slots[1]);
      return Math.hypot(m.move.pos.x - o.pos.x, m.move.pos.z - o.pos.z) < d - 0.1 && (m.bot ? g > gain - 1 : g > 0);
    });
    if (other || !sees({ x: o.pos.x, y: o.pos.y + 0.3, z: o.pos.z })) continue;
    best = o;
    score = s;
  }
  return best;
}
