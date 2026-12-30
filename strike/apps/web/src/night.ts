import { useSyncExternalStore } from 'react';
import { readBook, settleNight, swapJob, toolsAt, levelOf, type CurfewResult, type NightBook, type NightReport, type NightStats } from '@strike/shared';
import { deviceCareer, random } from './career';

/**
 * SPERRSTUNDE auf diesem Gerät: das Buch der Nächte (packages/shared/src/night.ts) im localStorage, für Runden gegen Bots und
 * „Mit Freunden“ im Browser. Online führt der Server ein eigenes Buch je Konto; beide werden nie vermischt. Belohnungen sind
 * Kistenmarken für das Depot dieses Geräts.
 */
const KEY = 'strike.night.v1';
const listeners = new Set<() => void>();

function load(): NightBook {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    /* kein Speicher (privater Modus) oder kaputt: neues Buch für diese Sitzung */
  }
  return readBook(raw, random);
}
let book = load();

function set(b: NightBook) {
  book = b;
  try {
    localStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    /* siehe load() */
  }
  for (const l of listeners) l();
}
// Gleich ablegen: Sonst stünden beim nächsten Besuch andere Aufträge da
set(book);

export const nightBook = {
  get: () => book,
  use: () => useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), nightBook.get),
  /** Ruf aus einem anderen Modus (LETZTE SCHICHT) */
  earn: (fame: number) => set({ ...book, fame: book.fame + Math.max(0, Math.round(fame)) }),
  swap: (k: number) => set(swapJob(book, k, random)),
  /** Werkzeug merken; Gesperrtes bleibt gesperrt */
  setTool(i: number) {
    if (i !== book.tool && toolsAt(levelOf(book.fame).level).includes(i)) set({ ...book, tool: i });
  },
  /** Nacht abrechnen: Buch fortschreiben, Kistenmarken ins Depot dieses Geräts legen */
  settle(res: CurfewResult, you: number, stats: NightStats): NightReport {
    const r = settleNight(book, res, you, stats, random);
    set(r.book);
    if (r.report.tokens) {
      const bag = deviceCareer.bag();
      deviceCareer.setBag({ ...bag, supply: { ...bag.supply, tokens: bag.supply.tokens + r.report.tokens } });
    }
    return r.report;
  },
};
