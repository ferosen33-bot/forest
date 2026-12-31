/** Farbe und Rang einer Stufe: alle paar Stufen ein neuer Ton, damit man sie auch aus dem Augenwinkel erkennt */
const TINTS: readonly [number, string][] = [
  [1, '#9fb2c4'],
  [10, '#5fd6a4'],
  [25, '#4fb7ff'],
  [50, '#b98cff'],
  [75, '#ffc04a'],
  [100, '#ff5a48'],
];
/** 0 (ab Stufe 1) … 5 (ab Stufe 100): bestimmt die Form des Abzeichens */
export const levelTier = (lv: number) => Math.max(0, TINTS.filter((t) => lv >= t[0]).length - 1);
export const levelTint = (lv: number) => TINTS[levelTier(lv)][1];
