import { useSyncExternalStore } from 'react';
import { craftItem, emptyCareer, itemOf, newSupply, openCase, unlocked, type Career, type CaseDrop, type CaseId, type Dossier, type Supply, withDossier } from '@strike/shared';
import { api } from './net/api';
import { account, useAccount } from './ui/account';

/**
 * Laufbahn auf diesem Gerät: zählt beendete Offline- und Freunde-Spiele (localStorage). Ränge und Saisons gibt es
 * hier nicht. Auch Kisten ohne Konto liegen hier: eigener Nachschub, eigene Gegenstände. Online gilt ausschließlich die Laufbahn vom Server; was nur auf dem Gerät freigeschaltet ist, zeigt
 * ein Online-Match nicht an.
 */
const KEY = 'strike.career.v1';
const BAG = 'strike.items.v1';
const listeners = new Set<() => void>();

function load(): Career {
  const c = emptyCareer();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Record<string, unknown> | null;
    for (const k of ['matches', 'wins', 'kills', 'hs', 'mvps', 'zeWins'] as const) {
      const v = raw?.[k];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) c[k] = Math.floor(v);
    }
  } catch {
    /* kein Speicher (privater Modus) – es wird nur für diese Sitzung gezählt */
  }
  return c;
}
function loadBag(): { supply: Supply; items: string[] } {
  const supply = newSupply();
  let items: string[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(BAG) ?? 'null') as { supply?: Record<string, unknown>; items?: unknown } | null;
    for (const k of Object.keys(supply) as (keyof Supply)[]) {
      const v = raw?.supply?.[k];
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0) supply[k] = v;
    }
    if (Array.isArray(raw?.items)) items = [...new Set(raw.items.filter((x): x is string => !!itemOf(x)))];
  } catch {
    /* siehe load() */
  }
  return { supply, items };
}
let bag = loadBag();
let device: Career = { ...load(), items: bag.items };

export const deviceCareer = {
  get: () => device,
  /** Neuer Stand der Akte (dossier.ts): Stufe, Personen und Waffenstufen schalten Lackierungen frei */
  file(d: Dossier) {
    device = withDossier(device, d);
    for (const l of listeners) l();
  },
  set(c: Career) {
    device = { ...device, ...c, items: bag.items };
    try {
      const { items: _items, level: _level, bonds: _bonds, guns: _guns, ...count } = c;
      localStorage.setItem(KEY, JSON.stringify(count));
    } catch {
      /* siehe load() */
    }
    for (const l of listeners) l();
  },
  bag: () => bag,
  setBag(b: { supply: Supply; items: string[] }) {
    bag = b;
    device = { ...device, items: b.items };
    try {
      localStorage.setItem(BAG, JSON.stringify(b));
    } catch {
      /* siehe load() */
    }
    for (const l of listeners) l();
  },
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const serverCareer = (): Career => account.get().me?.career ?? emptyCareer();

/** Beide Laufbahnen für die Auswahl: was hier oder im Konto freigeschaltet ist */
export function useCareers() {
  const local = useSyncExternalStore(subscribe, deviceCareer.get);
  const me = useAccount().me;
  const server = me?.career ?? null;
  return {
    local,
    server,
    /** '' = überall frei, sonst wo es gilt; null = gesperrt */
    where(id: string, weapon?: string): '' | 'nur offline' | 'nur online' | null {
      const l = unlocked(id, local, weapon),
        s = !!server && unlocked(id, server, weapon);
      if (l && (s || !server)) return '';
      return l ? 'nur offline' : s ? 'nur online' : null;
    },
  };
}

/** Woher Kisten und Gegenstände kommen: aus dem Konto (der Server zieht) oder von diesem Gerät */
export type BagSource = 'account' | 'device';
export function useBag(source: BagSource) {
  const local = useSyncExternalStore(subscribe, deviceCareer.bag);
  const me = useAccount().me;
  return source === 'account' ? { supply: me?.supply ?? { ...newSupply(), tokens: 0 }, items: me?.career?.items ?? [] } : local;
}

export const random = (n: number) => {
  // Ohne Schieflage: Werte über dem letzten vollen Vielfachen verwerfen
  const max = Math.floor(2 ** 32 / n) * n;
  const a = new Uint32Array(1);
  do crypto.getRandomValues(a);
  while (a[0] >= max);
  return a[0] % n;
};

export async function openBag(source: BagSource, id: CaseId): Promise<CaseDrop> {
  if (source === 'account') {
    const r = await api.openCase(id);
    account.setBag(r);
    return r.drop;
  }
  const r = openCase(bag.supply, new Set(bag.items), id, random);
  if (!r) throw new Error('Keine Kistenmarke mehr – jedes Match füllt den Nachschub');
  deviceCareer.setBag({ supply: r.supply, items: r.drop.dup ? bag.items : [...bag.items, r.drop.item] });
  return r.drop;
}

export async function craftBag(source: BagSource, id: string): Promise<void> {
  if (source === 'account') return account.setBag(await api.craft(id));
  const s = craftItem(bag.supply, new Set(bag.items), id);
  if (!s) throw new Error('Dafür fehlen Splitter');
  deviceCareer.setBag({ supply: s, items: [...bag.items, id] });
}
