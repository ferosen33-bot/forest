import type { LinkState } from '@strike/shared';

/** Regeln der Freundesliste, gleich für den Speicher im RAM und für PostgreSQL (store.ts) */
export const LINKS = {
  /** Freunde und Anfragen zusammen */
  max: 100,
  /** offene eigene Anfragen */
  out: 20,
  /** offene Anfragen von anderen */
  in: 50,
  blocked: 200,
} as const;

/** Verbindung eines Kontos zu einem anderen */
export interface Link {
  /** Kennung dieser Zeile; Konto-IDs verlassen den Server nicht */
  id: string;
  userId: string;
  name: string;
  mmr: number;
  rankedMatches: number;
  state: LinkState;
  at: number;
}
export type LinkAct = 'ask' | 'accept' | 'drop' | 'block' | 'unblock';
/** Zeilen je Zustand */
export type Counts = Partial<Record<LinkState, number>>;
/** Neuer Zustand beider Seiten (undefined = keine Zeile) oder der Grund, warum es nicht geht */
export type Relate = { mine?: LinkState; theirs?: LinkState } | { error: string };

const used = (n: Counts) => (n.friend ?? 0) + (n.out ?? 0) + (n.in ?? 0);

/** `mine`, `theirs`: bisherige Zeilen; `my`, `their`: Zahl der Zeilen je Zustand auf beiden Seiten */
export function relate(mine: LinkState | undefined, theirs: LinkState | undefined, act: LinkAct, my: Counts, their: Counts): Relate {
  switch (act) {
    case 'ask':
      if (mine === 'friend') return { error: 'Ihr seid schon befreundet' };
      if (mine === 'out') return { error: 'Deine Anfrage ist schon unterwegs' };
      if (mine === 'in') return { mine: 'friend', theirs: 'friend' }; // beide wollen
      if (mine === 'blocked') return { error: 'Du hast dieses Konto blockiert – hebe das zuerst auf' };
      if (theirs === 'blocked') return { error: 'Dieses Konto nimmt gerade keine Anfragen an' };
      if (used(my) >= LINKS.max) return { error: `Deine Freundesliste ist voll (${LINKS.max})` };
      if ((my.out ?? 0) >= LINKS.out) return { error: 'Du hast schon sehr viele offene Anfragen – warte, bis einige beantwortet sind' };
      // Derselbe Satz wie beim Blockieren: Er verrät nicht, woran es liegt
      if (used(their) >= LINKS.max || (their.in ?? 0) >= LINKS.in) return { error: 'Dieses Konto nimmt gerade keine Anfragen an' };
      return { mine: 'out', theirs: 'in' };
    case 'accept':
      return mine === 'in' ? { mine: 'friend', theirs: 'friend' } : { error: 'Diese Anfrage gibt es nicht mehr' };
    case 'drop':
      return mine && mine !== 'blocked' ? {} : { error: 'Dieser Eintrag ist schon weg' };
    case 'block':
      if (mine !== 'blocked' && (my.blocked ?? 0) >= LINKS.blocked) return { error: 'Deine Sperrliste ist voll' };
      return { mine: 'blocked', theirs: theirs === 'blocked' ? theirs : undefined };
    case 'unblock':
      return mine === 'blocked' ? { theirs } : { error: 'Dieser Eintrag ist schon weg' };
  }
}
