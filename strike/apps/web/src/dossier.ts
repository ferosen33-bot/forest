import { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import { badgeOf, dropJob, readDossier, settleDossier, takeJob, wearCard, wearTitle, type Badge, type Dossier, type DossierReport, type FileTally } from '@strike/shared';
import { deviceCareer } from './career';
import { account, useAccount } from './ui/account';

/**
 * Die Akte (packages/shared/src/dossier.ts) auf diesem Gerät: Stufe, Waffenstufen und Aufträge aus Runden gegen Bots und
 * „Mit Freunden“. Online führt der Server je Konto eine eigene; beide werden nie vermischt.
 */
const KEY = 'strike.dossier.v1';
const listeners = new Set<() => void>();

function load(): Dossier {
  try {
    return readDossier(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return readDossier(null); // kein Speicher (privater Modus) oder kaputt: es wird nur für diese Sitzung gezählt
  }
}
let file = load();

function set(d: Dossier) {
  if (d === file) return;
  file = d;
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* siehe load() */
  }
  // Lackierungen für Stufen und Geschichten gehören zur Laufbahn dieses Geräts
  deviceCareer.file(d);
  for (const l of listeners) l();
}
deviceCareer.file(file);

export const deviceFile = {
  get: () => file,
  subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
  take: (who: string) => set(takeJob(file, who)),
  drop: (who: string) => set(dropJob(file, who)),
  title: (id: string) => set(wearTitle(file, id)),
  card: (id: string) => set(wearCard(file, id)),
  /** Match abrechnen: Akte fortschreiben, Kistenmarken und Splitter ins Depot dieses Geräts legen */
  settle(t: FileTally): DossierReport {
    const r = settleDossier(file, t);
    set(r.dossier);
    const { tokens, shards } = r.report;
    if (tokens || shards) {
      const bag = deviceCareer.bag();
      deviceCareer.setBag({ ...bag, supply: { ...bag.supply, tokens: bag.supply.tokens + tokens, shards: bag.supply.shards + shards } });
    }
    return r.report;
  },
};
export const deviceBadge = (): Badge => badgeOf(file);

/** Welche Akte gemeint ist: 'account' auf dem Server und angemeldet, 'device' gegen Bots, „Mit Freunden“ und ohne Server */
export const FileSource = createContext<'account' | 'device' | 'auto'>('auto');
export interface FileSet {
  file: Dossier;
  server: boolean;
  take(who: string): void;
  drop(who: string): void;
  title(id: string): void;
  card(id: string): void;
}
export function useFile(): FileSet {
  const want = useContext(FileSource),
    own = useAccount().me?.books?.file,
    device = useSyncExternalStore(deviceFile.subscribe, deviceFile.get),
    server = want !== 'device' && !!own;
  return useMemo(
    () =>
      server
        ? {
            file: own!,
            server,
            take: (who) => void account.editBooks({ take: who }),
            drop: (who) => void account.editBooks({ drop: who }),
            title: (id) => void account.editBooks({ title: id }),
            card: (id) => void account.editBooks({ card: id }),
          }
        : { file: device, server, take: deviceFile.take, drop: deviceFile.drop, title: deviceFile.title, card: deviceFile.card },
    [server, own, device],
  );
}
