import { useSyncExternalStore } from 'react';
import { emptyCareer, unlocked, type Career } from '@strike/shared';
import { account, useAccount } from './ui/account';

/**
 * Laufbahn auf diesem Gerät: zählt beendete Offline- und Freunde-Spiele (localStorage). Ränge und Saisons gibt es
 * hier nicht. Online gilt ausschließlich die Laufbahn vom Server; was nur auf dem Gerät freigeschaltet ist, zeigt
 * ein Online-Match nicht an.
 */
const KEY = 'strike.career.v1';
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
let device = load();

export const deviceCareer = {
  get: () => device,
  set(c: Career) {
    device = c;
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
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
    where(id: string): '' | 'nur offline' | 'nur online' | null {
      const l = unlocked(id, local),
        s = !!server && unlocked(id, server);
      if (l && (s || !server)) return '';
      return l ? 'nur offline' : s ? 'nur online' : null;
    },
  };
}
