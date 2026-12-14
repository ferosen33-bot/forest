// Vorfahrt an Stoppschildern (außerhalb von Solara Bay).
// - Allweg-Stopp (alle Zufahrten haben ein Stoppschild): wer zuerst an der Linie steht, fährt zuerst.
// - Stopp an der Einmündung (die durchgehende Straße hat Vorfahrt): warten, bis auf der
//   Vorfahrtsstraße niemand mehr kurz vor der Kreuzung ist.
// In beiden Fällen nur fahren, wenn die Kreuzung selbst frei ist. Reine Logik ohne Three.js (getestet).

/** Mindest-Standzeit an der Linie (s) */
export const STOP_MIN = 1.1;
/** Wer auf der Vorfahrtsstraße weniger als so viele Sekunden entfernt ist, hat Vorrang */
export const PRIORITY_GAP = 3.5;
/** Notbremse gegen Verklemmen: nach so langer Wartezeit fährt man trotzdem (vorsichtig) */
export const MAX_WAIT = 12;

export interface StopSituation {
  /** alle Zufahrten haben ein Stoppschild */
  allWay: boolean;
  /** seit wann dieses Auto an der Linie steht (Spielzeit s) */
  arrived: number;
  /** eigene Kennung (bei gleicher Ankunftszeit entscheidet die kleinere) */
  id: number;
  /** andere Autos, die an derselben Kreuzung an einer Haltelinie stehen */
  queue: { arrived: number; id: number }[];
  /** steht oder fährt gerade jemand mitten auf der Kreuzung? */
  occupied: boolean;
  /** Ankunftszeiten (s) von Autos, die auf der Vorfahrtsstraße auf die Kreuzung zufahren */
  priorityEtas: number[];
  /** aktuelle Spielzeit (s) */
  now: number;
}

/** Darf das Auto jetzt über die Haltelinie fahren? */
export function mayGo(s: StopSituation): boolean {
  const waited = s.now - s.arrived;
  if (waited < STOP_MIN) return false;
  if (waited > MAX_WAIT) return !s.occupied;
  if (s.occupied) return false;
  if (s.allWay) {
    // wer früher da war (oder bei Gleichstand die kleinere Kennung), ist zuerst dran
    return !s.queue.some((q) => q.arrived < s.arrived - 0.05 || (Math.abs(q.arrived - s.arrived) <= 0.05 && q.id < s.id));
  }
  return !s.priorityEtas.some((t) => t < PRIORITY_GAP);
}
