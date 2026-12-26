import { itemOf } from './items';
import type { Career } from './rewards';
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
const stat = (k: Exclude<keyof Career, 'items'>) => (c: Career) => c[k];
const tier = (id: string) => RANK_TIERS.findIndex((t) => t.id === id) * 3;
const items = (f: (rarity: string, kind: string) => boolean = () => true) => (c: Career) =>
  (c.items ?? []).filter((id) => {
    const i = itemOf(id);
    return !!i && f(i.rarity, i.kind);
  }).length;

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'MATCH_1', name: 'Angekommen', text: 'Beende dein erstes Match', have: stat('matches'), need: 1 },
  { id: 'MATCH_50', name: 'Stammgast', text: 'Beende 50 Matches', have: stat('matches'), need: 50 },
  { id: 'WIN_1', name: 'Erster Sieg', text: 'Gewinne ein Match', have: stat('wins'), need: 1 },
  { id: 'WIN_40', name: 'Lorbeer', text: 'Gewinne 40 Matches', have: stat('wins'), need: 40 },
  { id: 'KILL_100', name: 'Eingespielt', text: 'Schalte 100 Gegner aus', have: stat('kills'), need: 100 },
  { id: 'KILL_1000', name: 'Gefürchtet', text: 'Schalte 1000 Gegner aus', have: stat('kills'), need: 1000 },
  { id: 'HEADSHOT_25', name: 'Ruhige Hand', text: '25 Kopfschüsse', have: stat('hs'), need: 25 },
  { id: 'HEADSHOT_150', name: 'Zwischen die Augen', text: '150 Kopfschüsse', have: stat('hs'), need: 150 },
  { id: 'MVP_10', name: 'Rundenheld', text: 'Werde 10-mal wertvollster Spieler einer Runde', have: stat('mvps'), need: 10 },
  { id: 'ESCAPE_1', name: 'Entkommen', text: 'Gewinne ein Match in Zombie Escape', have: stat('zeWins'), need: 1 },
  { id: 'ESCAPE_10', name: 'Seuchenfest', text: 'Gewinne 10 Matches in Zombie Escape', have: stat('zeWins'), need: 10 },
  { id: 'RANK_PLACED', name: 'Eingestuft', text: 'Beende die Platzierungsspiele in Ranked', have: (c) => c.peak + 1, need: 1 },
  { id: 'RANK_VANGUARD', name: 'Vorhut', text: 'Erreiche den Rang Vanguard', have: (c) => c.peak, need: tier('vanguard') },
  { id: 'RANK_APEX', name: 'Signal an alle', text: 'Erreiche den Rang Apex', have: (c) => c.peak, need: tier('apex') },
  { id: 'CASE_1', name: 'Ausgepackt', text: 'Bekomme den ersten Gegenstand aus einer Kiste', have: items(), need: 1 },
  { id: 'CASE_12', name: 'Sammlung', text: 'Besitze 12 Gegenstände aus Kisten', have: items(), need: 12 },
  { id: 'CASE_RARE', name: 'Glücksgriff', text: 'Besitze einen Gegenstand der Stufe Ikone', have: items((r) => r === 'ikone'), need: 1 },
  { id: 'DRESSED', name: 'Maßarbeit', text: 'Besitze Handschuhe und Kleidung aus Kisten', have: (c) => Math.min(1, items((_, k) => k === 'glove')(c)) + Math.min(1, items((_, k) => k === 'outfit')(c)), need: 2 },
];

export const achieved = (c: Career) => ACHIEVEMENTS.filter((a) => a.have(c) >= a.need).map((a) => a.id);
