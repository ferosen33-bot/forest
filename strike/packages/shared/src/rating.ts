/**
 * Ranked-Bewertung: verstecktes MMR (Elo-basiert, Teamdurchschnitt) + sichtbarer Rang.
 * Nachvollziehbar: ΔMMR = K · (Ergebnis − Erwartung) + kleiner Leistungsbonus (max ±20 %).
 * Platzierung: die ersten PLACEMENT_MATCHES Spiele mit doppeltem K-Faktor, Rang erst danach sichtbar.
 */
export const RATING = {
  start: 1000,
  k: 32,
  placementK: 64,
  placementMatches: 5,
  /** Strafe für Spielabbruch (zusätzlich zur Niederlage) */
  abandonPenalty: 25,
} as const;

export const RANKS = [
  { min: 0, name: 'Eisen I' },
  { min: 700, name: 'Eisen II' },
  { min: 800, name: 'Bronze I' },
  { min: 900, name: 'Bronze II' },
  { min: 1000, name: 'Silber I' },
  { min: 1100, name: 'Silber II' },
  { min: 1200, name: 'Gold I' },
  { min: 1300, name: 'Gold II' },
  { min: 1400, name: 'Platin' },
  { min: 1550, name: 'Diamant' },
  { min: 1700, name: 'Meister' },
  { min: 1900, name: 'Großmeister' },
  { min: 2100, name: 'Legende' },
] as const;

export function rankFor(mmr: number, matches: number): string {
  if (matches < RATING.placementMatches) return `Platzierung ${matches}/${RATING.placementMatches}`;
  let r: string = RANKS[0].name;
  for (const x of RANKS) if (mmr >= x.min) r = x.name;
  return r;
}

export const expected = (a: number, b: number) => 1 / (1 + Math.pow(10, (b - a) / 400));

export interface RatingInput {
  mmr: number;
  matches: number;
  team: 1 | 2;
  /** Anteil am Teamschaden (0..1) – nur kleiner Bonus, Sieg zählt am meisten */
  impact: number;
  abandoned: boolean;
}

/** Berechnet MMR-Änderungen für alle Spieler eines Matches (serverseitig). winner 0 = Unentschieden. */
export function computeRatingChanges(players: RatingInput[], winner: 0 | 1 | 2): number[] {
  const avg = (t: 1 | 2) => {
    const xs = players.filter((p) => p.team === t);
    return xs.length ? xs.reduce((s, p) => s + p.mmr, 0) / xs.length : RATING.start;
  };
  const a1 = avg(1),
    a2 = avg(2);
  return players.map((p) => {
    const mine = p.team === 1 ? a1 : a2;
    const theirs = p.team === 1 ? a2 : a1;
    const exp = expected(mine, theirs);
    const score = winner === 0 ? 0.5 : winner === p.team ? 1 : 0;
    const k = p.matches < RATING.placementMatches ? RATING.placementK : RATING.k;
    let delta = k * (score - exp);
    // Leistungsbonus: ±20 % abhängig vom Schadensanteil (5 Spieler ⇒ 0.2 = Durchschnitt)
    const perf = Math.max(-1, Math.min(1, (p.impact - 0.2) / 0.2));
    delta *= 1 + (delta >= 0 ? perf : -perf) * 0.2;
    if (p.abandoned) delta = Math.min(delta, 0) - RATING.abandonPenalty;
    return Math.round(delta);
  });
}
