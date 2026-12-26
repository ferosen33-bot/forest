import type { LookSide } from '@strike/shared';

/** Seite, deren Figur man im Menü und auf der Basis trägt (je Gerät gemerkt) */
const KEY = 'strike.menu.team';
export const mySide = (): LookSide => {
  try {
    const t = Number(localStorage.getItem(KEY));
    return t === 2 || t === 3 ? t : 1;
  } catch {
    return 1;
  }
};
export const setMySide = (t: LookSide) => {
  try {
    localStorage.setItem(KEY, String(t));
  } catch {
    /* kein Speicher: gilt bis zum Neuladen */
  }
};
