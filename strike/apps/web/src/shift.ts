import { useSyncExternalStore } from 'react';
import { readShiftBook, settleShift, tierOpen, type ShiftBook, type ShiftReport, type ShiftResult } from '@strike/shared';
import { deviceCareer } from './career';
import { nightBook } from './night';

/** LETZTE SCHICHT auf diesem Gerät: das Schichtbuch (packages/shared/src/shiftBook.ts) im localStorage. Der Ruf steht im Buch der Nächte. */
const KEY = 'strike.shift.v1';
const listeners = new Set<() => void>();

function load(): ShiftBook {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    /* kein Speicher (privater Modus) oder kaputt: neues Buch für diese Sitzung */
  }
  return readShiftBook(raw);
}
let book = load();

function set(b: ShiftBook) {
  book = b;
  try {
    localStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    /* siehe load() */
  }
  for (const l of listeners) l();
}

export const shiftBook = {
  get: () => book,
  use: () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), shiftBook.get),
  setTier(t: number) {
    if (t !== book.tier && tierOpen(book, t)) set({ ...book, tier: t });
  },
  /** Lauf abrechnen: Buch fortschreiben, Ruf und Kistenmarken gutschreiben */
  settle(res: ShiftResult, you: number, up: readonly (readonly [number, number])[]): ShiftReport {
    const r = settleShift(book, nightBook.get().fame, res, you, up);
    set(r.book);
    nightBook.earn(r.report.fame.reduce((s, f) => s + f[1], 0));
    if (r.report.tokens) {
      const bag = deviceCareer.bag();
      deviceCareer.setBag({ ...bag, supply: { ...bag.supply, tokens: bag.supply.tokens + r.report.tokens } });
    }
    return r.report;
  },
};
