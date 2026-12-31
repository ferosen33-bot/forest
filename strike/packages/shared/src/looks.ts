/** Aussehen je Seite; die Figuren dazu stehen in apps/web/src/game/render/rig.ts */
export const TEAM_LOOKS = 4;
/** Seite, für die man eine Figur wählt: 1 KRAWALL, 2 DEAD AIR, 3 Überlebende in Zombie Escape */
export type LookSide = 1 | 2 | 3;
export const SURVIVORS = 3 satisfies LookSide;
/** Wunsch des Spielers je Seite (0 … TEAM_LOOKS − 1); fehlt eine Seite, verteilt die Simulation */
export type LookWish = Partial<Record<LookSide, number>>;

export function sanitizeLooks(v: unknown): LookWish {
  const out: LookWish = {};
  if (!v || typeof v !== 'object') return out;
  for (const t of [1, 2, SURVIVORS] as const) {
    const n = (v as Record<number, unknown>)[t];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < TEAM_LOOKS) out[t] = n;
  }
  return out;
}

/** Aussehen aus der Spielerliste; ältere Aufzeichnungen kennen das Feld nicht: dann nach der Nummer des Spielers */
export const lookOf = (r: { id: number; lk?: number } | undefined, id: number) => r?.lk ?? id % TEAM_LOOKS;
