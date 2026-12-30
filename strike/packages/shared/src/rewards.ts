import { CAST } from './cast';
import { GUN_STAGES, LEVEL_PAINTS, MASTER_PAINT, rungOf, type Dossier } from './dossier';
import { itemOf, sanitizeWear, type Wear } from './items';
import { RANKS, RANK_TIERS } from './rating';

/**
 * Freischaltbares: zusätzliche Waffen-Skins und Emblem-Rahmen. Rein kosmetisch und nicht käuflich.
 * Der Besitz folgt aus der Laufbahn (`Career`): online berechnet sie der Server aus den gespeicherten Matches, offline
 * zählt das Gerät mit (dort gibt es keine Ränge und Saisons). Gegenstände aus Kisten stehen darin als Liste.
 */
export interface Career {
  matches: number;
  wins: number;
  kills: number;
  hs: number;
  mvps: number;
  /** gewonnene Zombie-Escape-Matches */
  zeWins: number;
  /** höchster je erreichter Rang nach der Platzierung (Index in RANKS), −1 = noch keiner */
  peak: number;
  /** abgeschlossene Saisons mit beendeter Platzierung */
  seasons: number;
  /** bester Endrang einer abgeschlossenen Saison (Index in RANKS), −1 = noch keiner */
  bestSeason: number;
  /** Gegenstände aus Kisten (items.ts) */
  items?: string[];
  /** aus der Akte (dossier.ts): Stufe, zu Ende erzählte Personen, Abschüsse je Waffe */
  level?: number;
  bonds?: string[];
  guns?: Record<string, number>;
}
/** Laufbahn um das ergänzen, was in der Akte steht */
export const withDossier = (c: Career, d: Dossier): Career => ({ ...c, level: rungOf(d.xp).level, bonds: CAST.filter((p) => (d.bonds[p.id] ?? 0) >= p.chapters.length).map((p) => p.id), guns: d.guns });
/** Zahlen aus den gespeicherten Matches */
export type CareerCount = Exclude<keyof Career, 'items' | 'level' | 'bonds' | 'guns'>;
export const emptyCareer = (): Career => ({ matches: 0, wins: 0, kills: 0, hs: 0, mvps: 0, zeWins: 0, peak: -1, seasons: 0, bestSeason: -1 });

export interface Reward {
  /** Skin-ID (SKINS) bzw. Rahmen-ID (EMBLEM_FRAMES) */
  id: string;
  kind: 'skin' | 'frame';
  stat: CareerCount | 'level' | 'bond' | 'gun';
  need: number;
  /** Person, deren Geschichte zu Ende erzählt sein muss */
  who?: string;
  goal: string;
}
const tierStart = (id: string) => RANK_TIERS.findIndex((t) => t.id === id) * 3;

export const EMBLEM_FRAMES = [
  { id: 'f_steel', name: 'Stahlring' },
  { id: 'f_blades', name: 'Klingen' },
  { id: 'f_hazard', name: 'Quarantäne' },
  { id: 'f_laurel', name: 'Lorbeer' },
  { id: 'f_season', name: 'Saisonring' },
  { id: 'f_crown', name: 'Krone' },
] as const;
export type EmblemFrameId = (typeof EMBLEM_FRAMES)[number]['id'];

export const REWARDS: Reward[] = [
  { id: 'r_operator', kind: 'skin', stat: 'peak', need: tierStart('operator'), goal: `Rang ${RANKS[tierStart('operator')].name} erreichen` },
  { id: 'r_vanguard', kind: 'skin', stat: 'peak', need: tierStart('vanguard'), goal: `Rang ${RANKS[tierStart('vanguard')].name} erreichen` },
  { id: 'r_spectre', kind: 'skin', stat: 'peak', need: tierStart('spectre'), goal: `Rang ${RANKS[tierStart('spectre')].name} erreichen` },
  { id: 'r_apex', kind: 'skin', stat: 'peak', need: tierStart('apex'), goal: `Rang ${RANKS[tierStart('apex')].name} erreichen` },
  { id: 'gold', kind: 'skin', stat: 'hs', need: 150, goal: '150 Kopfschüsse' },
  { id: 'hazard', kind: 'skin', stat: 'zeWins', need: 5, goal: '5 Siege in Zombie Escape' },
  { id: 'nightwave', kind: 'skin', stat: 'mvps', need: 25, goal: '25-mal MVP einer Runde' },
  { id: 'vintage', kind: 'skin', stat: 'seasons', need: 1, goal: 'Eine Ranked-Saison abschließen' },
  { id: 'f_steel', kind: 'frame', stat: 'matches', need: 10, goal: '10 Matches beenden' },
  { id: 'f_blades', kind: 'frame', stat: 'kills', need: 500, goal: '500 Abschüsse' },
  { id: 'f_hazard', kind: 'frame', stat: 'zeWins', need: 10, goal: '10 Siege in Zombie Escape' },
  { id: 'f_laurel', kind: 'frame', stat: 'wins', need: 40, goal: '40 Siege' },
  { id: 'f_season', kind: 'frame', stat: 'seasons', need: 1, goal: 'Eine Ranked-Saison abschließen' },
  { id: 'f_crown', kind: 'frame', stat: 'bestSeason', need: tierStart('spectre'), goal: 'Eine Saison als Spectre oder höher beenden' },
  ...LEVEL_PAINTS.map(([need, id]): Reward => ({ id, kind: 'skin', stat: 'level', need, goal: `Stufe ${need} erreichen` })),
  ...CAST.map((p): Reward => ({ id: p.paint, kind: 'skin', stat: 'bond', need: 1, who: p.id, goal: `Alle Aufträge von ${p.name} erledigen` })),
  { id: MASTER_PAINT, kind: 'skin', stat: 'gun', need: GUN_STAGES.at(-1)!.need, goal: `Mit dieser Waffe Stufe „${GUN_STAGES.at(-1)!.name}“ erreichen (${GUN_STAGES.at(-1)!.need} Abschüsse)` },
];
/** Stand eines Ziels; beim Meisterschliff zählt die beste Waffe, wenn keine genannt ist */
export const rewardAt = (r: Reward, c: Career, weapon?: string): number =>
  r.stat === 'bond' ? +!!c.bonds?.includes(r.who!) : r.stat === 'gun' ? (weapon ? (c.guns?.[weapon] ?? 0) : Math.max(0, ...Object.values(c.guns ?? {}))) : (c[r.stat] ?? 0);
export const REWARD_BY_ID: Record<string, Reward> = Object.fromEntries(REWARDS.map((r) => [r.id, r]));

/** Ziele, die es nur mit Konto im Online-Ranked gibt */
export const onlineOnly = (r: Reward) => r.stat === 'peak' || r.stat === 'seasons' || r.stat === 'bestSeason';

/** Gegenstände aus Kisten muss man besitzen; alles andere ohne Eintrag in REWARDS ist frei. Mit `weapon` gilt es für diese Waffe */
export const unlocked = (id: string, c: Career, weapon?: string) => {
  if (itemOf(id)) return !!c.items?.includes(id);
  const r = Object.hasOwn(REWARD_BY_ID, id) ? REWARD_BY_ID[id] : undefined;
  return !r || rewardAt(r, c, weapon) >= r.need;
};
export const unlockedIds = (c: Career) => REWARDS.filter((r) => rewardAt(r, c) >= r.need).map((r) => r.id);
/** Neu hinzugekommen zwischen zwei Ständen */
export const newUnlocks = (before: Career, after: Career) => {
  const had = new Set(unlockedIds(before));
  return unlockedIds(after).filter((id) => !had.has(id));
};

/** Entfernt Skins, die (noch) nicht freigeschaltet sind */
export const ownedSkins = (skins: Record<string, string>, c: Career) => Object.fromEntries(Object.entries(skins).filter(([w, s]) => unlocked(s, c, w)));
/** Handschuhe und Kleidung, soweit man sie besitzt */
export const ownedWear = (v: unknown, c: Career): Wear => Object.fromEntries(Object.entries(sanitizeWear(v)).filter(([, id]) => unlocked(id, c)));
/** Gültiger und freigeschalteter Rahmen, sonst undefined */
export const ownedFrame = (id: unknown, c: Career): EmblemFrameId | undefined => {
  const f = EMBLEM_FRAMES.find((x) => x.id === id);
  return f && unlocked(f.id, c) ? f.id : undefined;
};

/** Verrechnet ein beendetes Match (Zählung auf dem Gerät für Offline- und Freunde-Spiele) */
export function addToCareer(c: Career, m: { mode: string; won: boolean; kills: number; hs: number; mvps: number }): Career {
  return { ...c, matches: c.matches + 1, wins: c.wins + (m.won ? 1 : 0), zeWins: c.zeWins + (m.won && m.mode === 'zombie' ? 1 : 0), kills: c.kills + m.kills, hs: c.hs + m.hs, mvps: c.mvps + m.mvps };
}
