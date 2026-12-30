/**
 * LETZTE SCHICHT: das Schichtbuch. Was von Lauf zu Lauf bleibt: freigeschaltete Schichtstufen, die eigenen Bestmarken und
 * die Sammlung der Verbesserungen, die man schon einmal hatte. Der Ruf ist derselbe wie in der SPERRSTUNDE (night.ts).
 * Nur Rechenregeln, kein Speicher.
 */
import { levelGift, levelOf, type Level } from './night';
import { isBoss, SHIFT, TIERS, UPGRADES, UPGRADE_BY_ID, type ShiftResult } from './sim/shift';

export interface ShiftBook {
  v: 1;
  /** gewählte Schichtstufe */
  tier: number;
  /** je Stufe: weiteste Welle, gewonnene Schichten, schnellste Rettung (s, 0 = noch keine) */
  best: number[];
  wins: number[];
  fast: number[];
  runs: number;
  kills: number;
  /** Verbesserungen, die man schon einmal hatte */
  seen: string[];
}
export const newShiftBook = (): ShiftBook => ({ v: 1, tier: 0, best: TIERS.map(() => 0), wins: TIERS.map(() => 0), fast: TIERS.map(() => 0), runs: 0, kills: 0, seen: [] });

/** Offene Stufen: die erste und jede, deren Vorgängerin man gewonnen hat */
export const tierOpen = (b: ShiftBook, tier: number) => tier === 0 || (tier < TIERS.length && b.wins[tier - 1] > 0);

/** Gespeichertes prüfen: Unbekanntes oder Kaputtes wird ersetzt */
export function readShiftBook(raw: unknown): ShiftBook {
  const b = newShiftBook();
  if (!raw || typeof raw !== 'object' || (raw as ShiftBook).v !== 1) return b;
  const r = raw as Record<string, unknown>,
    num = (v: unknown, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.floor(v)) : 0),
    row = (v: unknown, max?: number) => TIERS.map((_, i) => num(Array.isArray(v) ? v[i] : 0, max));
  b.best = row(r.best, SHIFT.waves);
  b.wins = row(r.wins);
  b.fast = row(r.fast);
  b.runs = num(r.runs);
  b.kills = num(r.kills);
  if (Array.isArray(r.seen)) b.seen = UPGRADES.map((u) => u.id).filter((id) => (r.seen as unknown[]).includes(id));
  const t = num(r.tier, TIERS.length - 1);
  b.tier = tierOpen(b, t) ? t : 0;
  return b;
}

/** Ruf: antreten, je überstandener Welle, je Boss, je Einsatz, je Sturm, gerettet; mal Faktor der Stufe */
export const SHIFT_FAME = { play: 8, wave: 7, boss: 18, task: 4, storm: 6, win: 45, fresh: 3, best: 12 } as const;
/** Kistenmarken für die erste gewonnene Schicht einer Stufe */
export const FIRST_WIN = [2, 3, 4, 6, 10] as const;

export interface ShiftReport {
  before: Level;
  after: Level;
  fame: [string, number][];
  tokens: number;
  gifts: string[];
  /** Wellen, die man überstanden hat; bisherige Bestmarke dieser Stufe */
  waves: number;
  best: number;
  record: boolean;
  /** neu entdeckte Verbesserungen */
  fresh: string[];
  /** eigene Verbesserungen am Ende [Nummer in UPGRADES, Stufe] */
  up: [number, number][];
  /** durch diesen Lauf frei geworden */
  unlocked?: number;
  /** schnellste Rettung bisher (s), falls diese schneller war */
  faster?: number;
}

/** Einen Lauf abrechnen; `fame` = Ruf vor dem Lauf */
export function settleShift(book: ShiftBook, fame: number, res: ShiftResult, id: number, up: readonly (readonly [number, number])[]): { book: ShiftBook; report: ShiftReport } {
  const me = res.crew.find((c) => c[0] === id),
    { tier } = res,
    k = TIERS[tier].fame;
  // Die letzte Welle zählt nur, wenn sie geschafft wurde
  const waves = res.win || res.wave >= SHIFT.waves ? res.wave - (res.win ? 0 : 1) : Math.max(0, res.wave - 1);
  const fresh = up.map(([i]) => UPGRADES[i]?.id).filter((u): u is string => !!u && u in UPGRADE_BY_ID && !book.seen.includes(u));
  const best = book.best[tier],
    record = waves > best;
  const rows: [string, number][] = [['Schicht angetreten', SHIFT_FAME.play]];
  const add = (why: string, n: number) => void (n > 0 && rows.push([why, Math.round(n * k)]));
  add(waves === 1 ? 'Eine Welle überstanden' : `${waves} Wellen überstanden`, waves * SHIFT_FAME.wave);
  const bosses = Array.from({ length: waves }, (_, i) => i + 1).filter(isBoss).length;
  add(bosses === 1 ? 'Ein Boss besiegt' : `${bosses} Bosse besiegt`, bosses * SHIFT_FAME.boss);
  add(res.storms === 1 ? 'Ein Sturm gewählt' : `${res.storms} Stürme gewählt`, res.storms * SHIFT_FAME.storm);
  add(res.tasks === 1 ? 'Ein Einsatz erledigt' : `${res.tasks} Einsätze erledigt`, res.tasks * SHIFT_FAME.task);
  if (me?.[7]) add('Gerettet', SHIFT_FAME.win);
  if (record && best > 0) add('Neue Bestmarke', SHIFT_FAME.best);
  if (fresh.length) rows.push([fresh.length === 1 ? 'Eine neue Verbesserung' : `${fresh.length} neue Verbesserungen`, fresh.length * SHIFT_FAME.fresh]);

  const wins = [...book.wins],
    fast = [...book.fast],
    bests = [...book.best];
  bests[tier] = Math.max(best, waves);
  let tokens = 0,
    unlocked: number | undefined,
    faster: number | undefined;
  if (res.win) {
    if (!wins[tier]) {
      tokens += FIRST_WIN[tier];
      if (tier + 1 < TIERS.length) unlocked = tier + 1;
    } else if (res.time < fast[tier]) faster = fast[tier];
    wins[tier]++;
    fast[tier] = fast[tier] ? Math.min(fast[tier], res.time) : res.time;
  }
  const before = levelOf(fame),
    after = levelOf(fame + rows.reduce((s, r) => s + r[1], 0)),
    gifts: string[] = [];
  for (let l = before.level + 1; l <= after.level; l++) {
    tokens++;
    const g = levelGift(l);
    if (g) gifts.push(g);
  }
  return {
    book: { ...book, tier: unlocked ?? book.tier, best: bests, wins, fast, runs: book.runs + 1, kills: book.kills + (me?.[3] ?? 0), seen: UPGRADES.map((u) => u.id).filter((u) => book.seen.includes(u) || fresh.includes(u)) },
    report: { before, after, fame: rows, tokens, gifts, waves, best, record, fresh, up: up.map(([a, b]) => [a, b]), unlocked, faster },
  };
}
