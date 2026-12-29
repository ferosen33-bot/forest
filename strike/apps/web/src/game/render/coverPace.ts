/**
 * Zeichentakt, solange das deckende Ladebild über der Szene liegt. Ganz aufhören darf das Zeichnen nicht: Die Grafikkarte
 * übersetzt dabei schon Shader, während noch Dateien kommen. Bei jedem Bild zu zeichnen kostet aber genau die Zeit, die
 * das Laden braucht – fertige Dateien warten dann auf das Bild, und erst danach beginnt der nächste Download.
 * Darum folgt auf jedes gezeichnete Bild eine Pause von der dreifachen Länge, die dieses Bild gedauert hat.
 */
export class CoverPace {
  private due = 0;
  private drew = false;

  /** `now`: Zeit dieses Bildes, `last`: Dauer seit dem vorigen (ms). Liefert, ob jetzt gezeichnet werden soll */
  next(now: number, last: number): boolean {
    if (this.drew) this.due = now + Math.min(4000, last * 3);
    this.drew = now >= this.due;
    return this.drew;
  }
  reset() {
    this.due = 0;
    this.drew = false;
  }
}
