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

/**
 * Saisonwechsel (Soft-Reset): Das MMR wird zur Startwertung gezogen, die Hälfte des Abstands bleibt erhalten –
 * starke Spieler starten oben, aber nicht an der Spitze. Die Platzierungsspiele beginnen neu (Rang bis dahin
 * „Unplatziert“); der Endrang der alten Saison bleibt im Profil sichtbar.
 */
export const SEASON_RESET = { keep: 0.5 } as const;
export function softResetMmr(mmr: number): number {
  return Math.round(RATING.start + (mmr - RATING.start) * SEASON_RESET.keep);
}

/**
 * Signal-Ränge: 5 Stufen × 3 Unterstufen. Die Schwellen sind MMR-Werte; Start (1000) liegt in „Operator I“.
 * Farben/Embleme sind reine Darstellung im Client (`RankBadge`).
 */
export const RANK_TIERS = [
  { id: 'rekrut', name: 'Rekrut', color: '#9aa7b4' },
  { id: 'operator', name: 'Operator', color: '#3fd8a2' },
  { id: 'vanguard', name: 'Vanguard', color: '#19d3ff' },
  { id: 'spectre', name: 'Spectre', color: '#b07cff' },
  { id: 'apex', name: 'Apex', color: '#ff6a1a' },
] as const;
export type RankTierId = (typeof RANK_TIERS)[number]['id'];

const DIV = ['I', 'II', 'III'] as const;
const THRESHOLDS = [0, 750, 850, 950, 1050, 1150, 1250, 1350, 1450, 1575, 1700, 1825, 1975, 2150, 2350];

export const RANKS = THRESHOLDS.map((min, i) => ({
  min,
  tier: Math.floor(i / 3),
  division: (i % 3) + 1,
  name: `${RANK_TIERS[Math.floor(i / 3)].name} ${DIV[i % 3]}`,
}));

export interface RankInfo {
  /** Index in RANKS (0..14), −1 während der Platzierung */
  index: number;
  name: string;
  tier: number;
  division: number;
  /** Fortschritt zur nächsten Unterstufe (0..1); in der höchsten Stufe 1 */
  progress: number;
  next: string | null;
  placement: { played: number; of: number } | null;
}

export function rankIndex(mmr: number): number {
  let r = 0;
  for (let i = 0; i < RANKS.length; i++) if (mmr >= RANKS[i].min) r = i;
  return r;
}

export function rankInfo(mmr: number, matches: number): RankInfo {
  if (matches < RATING.placementMatches) {
    return { index: -1, name: 'Unplatziert', tier: -1, division: 0, progress: matches / RATING.placementMatches, next: null, placement: { played: matches, of: RATING.placementMatches } };
  }
  const i = rankIndex(mmr);
  const r = RANKS[i];
  const nx = RANKS[i + 1];
  const progress = nx ? Math.max(0, Math.min(1, (mmr - r.min) / (nx.min - r.min))) : 1;
  return { index: i, name: r.name, tier: r.tier, division: r.division, progress: Math.round(progress * 100) / 100, next: nx?.name ?? null, placement: null };
}

export function rankFor(mmr: number, matches: number): string {
  if (matches < RATING.placementMatches) return `Platzierung ${matches}/${RATING.placementMatches}`;
  return RANKS[rankIndex(mmr)].name;
}

/** Rangname (z. B. „Vanguard II“) → Index in RANKS; −1, wenn kein Signal-Rang (z. B. „Platzierung 2/5“). */
export function parseRank(label: string | null | undefined): number {
  if (!label) return -1;
  return RANKS.findIndex((r) => r.name === label.trim());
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
