import { randomInt } from 'node:crypto';
import { levelOf, readBook, readShiftBook, settleNight, settleShift, swapJob, tierOpen, toolsAt, type CurfewResult, type NightBook, type NightReport, type NightStats, type ShiftBook, type ShiftReport, type ShiftResult } from '@strike/shared';

/** Fortschritt eines Kontos in SPERRSTUNDE und LETZTE SCHICHT. Gerechnet wird mit denselben Regeln wie offline im Browser. */
export interface Books {
  night: NightBook;
  shift: ShiftBook;
}
/** Was eine Runde einem Spieler gebracht hat */
export type Settle =
  | { mode: 'curfew'; res: CurfewResult; id: number; stats: NightStats; /** in dieser Nacht getragenes Werkzeug */ tool: number }
  | { mode: 'shift'; res: ShiftResult; id: number; up: [number, number][] };
export interface Settled {
  books: Books;
  night?: NightReport;
  shift?: ShiftReport;
  /** Kistenmarken */
  tokens: number;
}
/** Änderung von Hand: Auftrag tauschen, Werkzeug oder Schichtstufe wählen */
export interface BookEdit {
  swap?: number;
  tool?: number;
  tier?: number;
}

const dice = (n: number) => randomInt(n);
/** Gespeichertes prüfen und fehlendes anlegen */
export const readBooks = (night: unknown, shift: unknown): Books => ({ night: readBook(night, dice), shift: readShiftBook(shift) });

export function settleBooks(b: Books, s: Settle): Settled {
  if (s.mode === 'curfew') {
    const { book, report } = settleNight(withTool(b.night, s.tool), s.res, s.id, s.stats, dice);
    return { books: { ...b, night: book }, night: report, tokens: report.tokens };
  }
  const { book, report } = settleShift(b.shift, b.night.fame, s.res, s.id, s.up);
  const fame = b.night.fame + report.fame.reduce((n, f) => n + f[1], 0);
  return { books: { night: { ...b.night, fame }, shift: book }, shift: report, tokens: report.tokens };
}

const withTool = (b: NightBook, i: number): NightBook => (toolsAt(levelOf(b.fame).level).includes(i) ? { ...b, tool: i } : b);

/** Unzulässiges (gesperrtes Werkzeug, geschlossene Stufe) ändert nichts */
export function editBooks(b: Books, e: BookEdit): Books {
  let { night, shift } = b;
  if (e.swap !== undefined) night = swapJob(night, e.swap, dice);
  if (e.tool !== undefined) night = withTool(night, e.tool);
  if (e.tier !== undefined && tierOpen(shift, e.tier)) shift = { ...shift, tier: e.tier };
  return { night, shift };
}

/** Anfrage aus dem Web prüfen; null = ungültig */
export function bookEdit(raw: unknown): BookEdit | null {
  const o = (raw ?? {}) as Record<string, unknown>,
    out: BookEdit = {};
  for (const k of ['swap', 'tool', 'tier'] as const) {
    if (o[k] === undefined) continue;
    if (!Number.isInteger(o[k]) || (o[k] as number) < 0 || (o[k] as number) > 9) return null;
    out[k] = o[k] as number;
  }
  return Object.keys(out).length ? out : null;
}
