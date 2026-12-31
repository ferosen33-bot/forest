import { itemOf } from './items';
import type { Career, CareerCount } from './rewards';
import { RANK_TIERS } from './rating';

/**
 * Erfolge der Steam-Fassung. Sie folgen allein aus der Laufbahn, der Server braucht dafür nichts Eigenes.
 * `id` steht so auch auf der Partnerseite von Steam (desktop/steam/erfolge/, aus tools/store/erfolge.mts) und darf sich nicht mehr ändern.
 */
export interface Achievement {
  id: string;
  name: string;
  text: string;
  /** Fortschritt aus der Laufbahn */
  have: (c: Career) => number;
  need: number;
}
const stat = (k: CareerCount) => (c: Career) => c[k];
const tier = (id: string) => RANK_TIERS.findIndex((t) => t.id === id) * 3;
const items = (f: (rarity: string, kind: string) => boolean = () => true) => (c: Career) =>
  (c.items ?? []).filter((id) => {
    const i = itemOf(id);
    return !!i && f(i.rarity, i.kind);
  }).length;

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'MATCH_1', name: 'Checked In', text: 'Beende dein erstes Match', have: stat('matches'), need: 1 },
  { id: 'MATCH_50', name: 'Regular', text: 'Beende 50 Matches', have: stat('matches'), need: 50 },
  { id: 'WIN_1', name: 'First Win', text: 'Gewinne ein Match', have: stat('wins'), need: 1 },
  { id: 'WIN_40', name: 'Laurel', text: 'Gewinne 40 Matches', have: stat('wins'), need: 40 },
  { id: 'KILL_100', name: 'Warmed Up', text: 'Schalte 100 Gegner aus', have: stat('kills'), need: 100 },
  { id: 'KILL_1000', name: 'Feared', text: 'Schalte 1000 Gegner aus', have: stat('kills'), need: 1000 },
  { id: 'HEADSHOT_25', name: 'Steady Hand', text: '25 Kopfschüsse', have: stat('hs'), need: 25 },
  { id: 'HEADSHOT_150', name: 'Between the Eyes', text: '150 Kopfschüsse', have: stat('hs'), need: 150 },
  { id: 'MVP_10', name: 'Round Hero', text: 'Werde 10-mal wertvollster Spieler einer Runde', have: stat('mvps'), need: 10 },
  { id: 'ESCAPE_1', name: 'Escaped', text: 'Gewinne ein Match in Zombie Escape', have: stat('zeWins'), need: 1 },
  { id: 'ESCAPE_10', name: 'Plague-Proof', text: 'Gewinne 10 Matches in Zombie Escape', have: stat('zeWins'), need: 10 },
  { id: 'RANK_PLACED', name: 'Placed', text: 'Beende die Platzierungsspiele in Ranked', have: (c) => c.peak + 1, need: 1 },
  { id: 'RANK_VANGUARD', name: 'Vanguard', text: 'Erreiche den Rang Vanguard', have: (c) => c.peak, need: tier('vanguard') },
  { id: 'RANK_APEX', name: 'Signal to All', text: 'Erreiche den Rang Apex', have: (c) => c.peak, need: tier('apex') },
  { id: 'CASE_1', name: 'Unboxed', text: 'Bekomme den ersten Gegenstand aus einer Kiste', have: items(), need: 1 },
  { id: 'CASE_12', name: 'Collector', text: 'Besitze 12 Gegenstände aus Kisten', have: items(), need: 12 },
  { id: 'CASE_RARE', name: 'Jackpot', text: 'Besitze einen Gegenstand der Stufe Icon', have: items((r) => r === 'ikone'), need: 1 },
  { id: 'DRESSED', name: 'Tailored', text: 'Besitze Handschuhe und Kleidung aus Kisten', have: (c) => Math.min(1, items((_, k) => k === 'glove')(c)) + Math.min(1, items((_, k) => k === 'outfit')(c)), need: 2 },
];

export const achieved = (c: Career) => ACHIEVEMENTS.filter((a) => a.have(c) >= a.need).map((a) => a.id);
