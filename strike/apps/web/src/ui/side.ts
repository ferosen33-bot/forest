import { TEAM_LOOKS, type LookSide } from '@strike/shared';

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

/** Bei „Auto“ verteilt das Spiel die Figuren im Match; Menü und Spielerkarte zeigen dann immer dieselbe */
const FACE = 'strike.face';
export const myFace: number = (() => {
  try {
    const old = Number(localStorage.getItem(FACE) ?? NaN);
    if (Number.isInteger(old) && old >= 0 && old < TEAM_LOOKS) return old;
    const n = Math.floor(Math.random() * TEAM_LOOKS);
    localStorage.setItem(FACE, String(n));
    return n;
  } catch {
    return 0;
  }
})();
