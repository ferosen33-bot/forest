import { useSyncExternalStore } from 'react';

/**
 * Brücke zum eigenen Programm (desktop/): im Browser gibt es sie nicht (`desktop` ist dann undefined). Dieses Modul lädt
 * als Erstes, damit der Spielstand aus der Steam-Cloud schon im Speicher liegt, bevor ihn jemand liest.
 */
export type DesktopPref = 'fullscreen' | 'vsync' | 'overlay';
interface Desktop {
  version: string;
  /** Adresse des Spielservers; leer = nur Offline-Modi */
  server: string;
  steam: { name: string } | null;
  prefs: Record<DesktopPref, boolean>;
  saved: { at: number; data: Record<string, string> } | null;
  saveKeys: string[];
  setPref(key: DesktopPref, on: boolean): void;
  save(s: { at: number; data: Record<string, string> }): void;
  ticket(): Promise<string>;
  achieve(ids: string[]): void;
  presence(text: string, groupCode: string): void;
  invite(): Promise<boolean>;
  onJoin(f: (groupCode: string) => void): void;
  onFullscreen(f: (on: boolean) => void): void;
  quit(): void;
}
export const desktop = (globalThis as { strikeDesktop?: Desktop }).strikeDesktop;

const STAMP = 'strike.save.at';
export type SaveStore = Pick<Storage, 'getItem' | 'setItem'>;

/** Neueren Stand aus der Datei übernehmen (anderer Rechner); sonst gilt, was hier liegt */
export function importSave(saved: Desktop['saved'], store: SaveStore): boolean {
  if (!saved || saved.at <= Number(store.getItem(STAMP) ?? 0)) return false;
  for (const [k, v] of Object.entries(saved.data)) store.setItem(k, v);
  store.setItem(STAMP, String(saved.at));
  return true;
}
/** Gibt eine Funktion zurück, die schreibt, sobald sich etwas geändert hat */
export function exporter(keys: string[], store: SaveStore, save: Desktop['save'], first: string) {
  let last = first;
  return () => {
    const data: Record<string, string> = {};
    for (const k of keys) {
      const v = store.getItem(k);
      if (v !== null) data[k] = v;
    }
    const now = JSON.stringify(data);
    if (now === last) return;
    last = now;
    const at = Date.now();
    store.setItem(STAMP, String(at));
    save({ at, data });
  };
}

const listeners = new Set<() => void>();
let prefs = desktop?.prefs;
export const desktopPrefs = {
  use: () =>
    useSyncExternalStore(
      (l) => (listeners.add(l), () => void listeners.delete(l)),
      () => prefs,
    ),
  set(key: DesktopPref, on: boolean) {
    if (!prefs) return;
    prefs = { ...prefs, [key]: on };
    desktop?.setPref(key, on);
    for (const l of listeners) l();
  },
};

if (desktop) {
  try {
    importSave(desktop.saved, localStorage);
    const write = exporter(desktop.saveKeys, localStorage, desktop.save, JSON.stringify(desktop.saved?.data ?? {}));
    setInterval(write, 4000);
    addEventListener('pagehide', write);
  } catch {
    /* kein Speicher: ohne Spielstand weiter */
  }
  desktop.onFullscreen((on) => {
    if (prefs && prefs.fullscreen !== on) {
      prefs = { ...prefs, fullscreen: on };
      for (const l of listeners) l();
    }
  });
}
