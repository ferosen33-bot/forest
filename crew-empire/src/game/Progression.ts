// Level-System: reine Logik ohne Grafik → leicht testbar und erweiterbar.

export const MAX_LEVEL = 50;

/** Benötigte Erfahrung, um von `level` auf `level + 1` zu kommen. */
export function xpToNext(level: number): number {
  return Math.round(100 * Math.pow(level, 1.45));
}

/** Wie viele Crew-Mitglieder du auf diesem Level haben darfst. */
export function maxCrewSize(level: number): number {
  return Math.min(12, 2 + Math.floor(level / 2));
}

/** Preis für das nächste Mitglied (wird mit jedem Mitglied teurer). */
export function recruitCost(currentMembers: number): number {
  return 150 + currentMembers * 125 + currentMembers * currentMembers * 15;
}

/** Bonus-Schaden des Bosses pro Level (in Prozent auf den Grundwert). */
export function damageMultiplier(level: number): number {
  return 1 + (level - 1) * 0.06;
}

export function maxHpBonus(level: number): number {
  return (level - 1) * 8;
}

/** Titel, der im HUD neben dem Level steht. */
export function rankTitle(level: number): string {
  if (level >= 40) return 'Pate';
  if (level >= 30) return 'Stadtkönig';
  if (level >= 20) return 'Boss';
  if (level >= 12) return 'Unterboss';
  if (level >= 6) return 'Anführer';
  if (level >= 3) return 'Straßenname';
  return 'Neuling';
}

export interface LevelState {
  level: number;
  xp: number;
}

/** Fügt Erfahrung hinzu und gibt zurück, wie viele Level aufgestiegen wurden. */
export function addXp(state: LevelState, amount: number): number {
  let ups = 0;
  state.xp += Math.max(0, Math.round(amount));
  while (state.level < MAX_LEVEL && state.xp >= xpToNext(state.level)) {
    state.xp -= xpToNext(state.level);
    state.level++;
    ups++;
  }
  if (state.level >= MAX_LEVEL) state.xp = 0;
  return ups;
}
