import { randomInt } from 'node:crypto';
import {
  dropJob,
  levelOf,
  readBook,
  readDossier,
  readShiftBook,
  settleDossier,
  settleNight,
  settleShift,
  swapJob,
  takeJob,
  tierOpen,
  toolsAt,
  wearCard,
  wearTitle,
  type CurfewResult,
  type Dossier,
  type DossierReport,
  type FileTally,
  type NightBook,
  type NightReport,
  type NightStats,
  type ShiftBook,
  type ShiftReport,
  type ShiftResult,
} from '@strike/shared';

/** Fortschritt eines Kontos: die Akte (alle Modi), SPERRSTUNDE und LETZTE SCHICHT. Gerechnet wird mit denselben Regeln wie offline im Browser. */
export interface Books {
  night: NightBook;
  shift: ShiftBook;
  file: Dossier;
}
/** Was eine Runde einem Spieler gebracht hat */
export type Settle =
  | { mode: 'curfew'; res: CurfewResult; id: number; stats: NightStats; /** in dieser Nacht getragenes Werkzeug */ tool: number }
  | { mode: 'shift'; res: ShiftResult; id: number; up: [number, number][] };
export interface Settled {
  books: Books;
  night?: NightReport;
  shift?: ShiftReport;
  file?: DossierReport;
  /** Kistenmarken und Splitter */
  tokens: number;
  shards: number;
}
/** Änderung von Hand: Auftrag tauschen, Werkzeug oder Schichtstufe wählen; Auftrag einer Person annehmen oder zurückgeben, Titel und Karte tragen */
export interface BookEdit {
  swap?: number;
  tool?: number;
  tier?: number;
  take?: string;
  drop?: string;
  title?: string;
  card?: string;
}

const dice = (n: number) => randomInt(n);
/** Gespeichertes prüfen und fehlendes anlegen */
export const readBooks = (night?: unknown, shift?: unknown, file?: unknown): Books => ({ night: readBook(night ?? null, dice), shift: readShiftBook(shift ?? null), file: readDossier(file) });

/** Runde verbuchen: `s` nur für die Trupp-Modi, `t` für jeden Modus (null = zählt nicht für die Akte) */
export function settleBooks(b: Books, s: Settle | null, t: FileTally | null): Settled {
  let books = b,
    out: Omit<Settled, 'books'> = { tokens: 0, shards: 0 };
  if (s?.mode === 'curfew') {
    const { book, report } = settleNight(withTool(b.night, s.tool), s.res, s.id, s.stats, dice);
    books = { ...books, night: book };
    out = { ...out, night: report, tokens: report.tokens };
  } else if (s) {
    const { book, report } = settleShift(b.shift, b.night.fame, s.res, s.id, s.up);
    const fame = b.night.fame + report.fame.reduce((n, f) => n + f[1], 0);
    books = { ...books, night: { ...b.night, fame }, shift: book };
    out = { ...out, shift: report, tokens: report.tokens };
  }
  if (t) {
    const { dossier, report } = settleDossier(b.file, t);
    books = { ...books, file: dossier };
    out = { ...out, file: report, tokens: out.tokens + report.tokens, shards: report.shards };
  }
  return { books, ...out };
}

const withTool = (b: NightBook, i: number): NightBook => (toolsAt(levelOf(b.fame).level).includes(i) ? { ...b, tool: i } : b);

/** Unzulässiges (gesperrtes Werkzeug, geschlossene Stufe) ändert nichts */
export function editBooks(b: Books, e: BookEdit): Books {
  let { night, shift, file } = b;
  if (e.swap !== undefined) night = swapJob(night, e.swap, dice);
  if (e.tool !== undefined) night = withTool(night, e.tool);
  if (e.tier !== undefined && tierOpen(shift, e.tier)) shift = { ...shift, tier: e.tier };
  if (e.take !== undefined) file = takeJob(file, e.take);
  if (e.drop !== undefined) file = dropJob(file, e.drop);
  if (e.title !== undefined) file = wearTitle(file, e.title);
  if (e.card !== undefined) file = wearCard(file, e.card);
  return { night, shift, file };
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
  for (const k of ['take', 'drop', 'title', 'card'] as const) {
    if (o[k] === undefined) continue;
    if (typeof o[k] !== 'string' || !/^[a-z0-9_]{0,24}$/.test(o[k])) return null;
    out[k] = o[k];
  }
  return Object.keys(out).length ? out : null;
}
