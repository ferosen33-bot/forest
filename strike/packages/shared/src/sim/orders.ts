import type { ModeId, RadioId } from '../protocol';

/**
 * Funkmenü: Ansagen, die ein Spieler selbst auslöst. Der Server prüft Auswahl, Team und Häufigkeit
 * (`Simulation.order`); hören kann sie nur das eigene Team. Im Bombenmodus richten sich Bots nach den mit
 * `bots` markierten Ansagen, in den übrigen Modi sind es reine Meldungen an Mitspieler.
 */
export interface OrderDef {
  label: string;
  /** Bots im Bombenmodus folgen dieser Ansage so lange (s); 0 = nur Meldung */
  bots: number;
}

export const ORDERS: Partial<Record<RadioId, OrderDef>> = {
  goA: { label: 'Alle zu A', bots: 30 },
  goB: { label: 'Alle zu B', bots: 30 },
  follow: { label: 'Folgt mir', bots: 25 },
  hold: { label: 'Position halten', bots: 10 },
  back: { label: 'Rückzug', bots: 8 },
  help: { label: 'Brauche Hilfe', bots: 12 },
  clear: { label: 'Bereich sicher', bots: 0 },
  cover: { label: 'Gebt mir Deckung', bots: 0 },
  zRun: { label: 'Weiterlaufen', bots: 0 },
  zHold: { label: 'Stellung halten', bots: 0 },
  zMany: { label: 'Es werden mehr', bots: 0 },
  yes: { label: 'Verstanden', bots: 0 },
  no: { label: 'Negativ', bots: 0 },
  nice: { label: 'Guter Schuss', bots: 0 },
};

/** Häufigkeit je Spieler: Mindestabstand (s) und Höchstzahl im Zeitfenster (s) */
export const ORDER_LIMIT = { gap: 1.2, burst: 5, window: 20 } as const;

const BOMB: RadioId[] = ['goA', 'goB', 'follow', 'hold', 'back', 'help', 'clear', 'yes', 'no', 'nice'];
const ZOMBIE: RadioId[] = ['zRun', 'zHold', 'follow', 'cover', 'help', 'zMany', 'clear', 'yes', 'no', 'nice'];
const FRAG: RadioId[] = ['follow', 'cover', 'help', 'back', 'clear', 'yes', 'no', 'nice'];

/** Auswahl des Funkmenüs (Tasten 1–9, 0). Leer, wo es kein Team gibt. */
export function orderMenu(mode: ModeId): readonly RadioId[] {
  if (mode === 'competitive' || mode === 'casual') return BOMB;
  if (mode === 'zombie' || mode === 'curfew' || mode === 'shift') return ZOMBIE;
  if (mode === 'practice') return [];
  return FRAG;
}
