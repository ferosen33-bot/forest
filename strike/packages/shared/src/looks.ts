import type { Team } from './protocol';

/** Aussehen je Team in den Team-Modi; die Figuren dazu stehen in apps/web/src/game/render/rig.ts */
export const TEAM_LOOKS = 4;
/** Wunsch des Spielers je Team (0 … TEAM_LOOKS − 1); fehlt ein Team, verteilt die Simulation */
export type LookWish = Partial<Record<Team, number>>;

export function sanitizeLooks(v: unknown): LookWish {
  const out: LookWish = {};
  if (!v || typeof v !== 'object') return out;
  for (const t of [1, 2] as const) {
    const n = (v as Record<number, unknown>)[t];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < TEAM_LOOKS) out[t] = n;
  }
  return out;
}

/** Aussehen aus der Spielerliste; ältere Aufzeichnungen kennen das Feld nicht: dann nach der Nummer des Spielers */
export const lookOf = (r: { id: number; lk?: number } | undefined, id: number) => r?.lk ?? id % TEAM_LOOKS;
