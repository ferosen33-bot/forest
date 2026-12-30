import { createContext, useContext, useMemo } from 'react';
import type { Books } from './net/api';
import { nightBook } from './night';
import { shiftBook } from './shift';
import { account, useAccount } from './ui/account';

/**
 * Fortschritt in SPERRSTUNDE und LETZTE SCHICHT: Auf dem Server gehört er zum Konto und wird dort abgerechnet, gegen Bots
 * und „Mit Freunden“ gilt das Buch dieses Geräts. Anzeigen lesen über `useBooks`, welches von beiden gemeint ist.
 */
type CrewBooks = Omit<Books, 'file'>;
export interface BookSet extends CrewBooks {
  swap(k: number): void;
  setTool(i: number): void;
  setTier(t: number): void;
}
/** true = Buch des Kontos */
export const AccountBooks = createContext(false);

export const booksOf = (server: boolean): CrewBooks => (server && account.get().me?.books) || { night: nightBook.get(), shift: shiftBook.get() };

export function useBooks(): BookSet {
  const own = useAccount().me?.books,
    server = useContext(AccountBooks) && !!own,
    night = nightBook.use(),
    shift = shiftBook.use();
  return useMemo(
    () =>
      server
        ? { ...own!, swap: (k) => void account.editBooks({ swap: k }), setTool: (i) => void account.editBooks({ tool: i }), setTier: (t) => void account.editBooks({ tier: t }) }
        : { night, shift, swap: nightBook.swap, setTool: nightBook.setTool, setTier: shiftBook.setTier },
    [server, own, night, shift],
  );
}
