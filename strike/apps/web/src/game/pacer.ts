/** Ab so vielen Millisekunden je Bild (unter 14 Bildern/s) kommt der Browser zwischen zwei Bildern kaum noch zu etwas anderem */
const SLOW_MS = 70;

/**
 * Pause vor dem nächsten Bild (ms). Zeichnet ein Rechner sehr langsam, stellt der Browser das Bild vor alles andere: Vom Aufbau des
 * Sprachchats schafft er dann nur einen Schritt je Bild (gemessen bei 1,5 Bildern/s: 5–15 s statt 0,03 s). Ein Achtel der Bildzeit
 * reicht ihm zum Aufholen. Ein einzelnes langsames Bild (Ruckler) löst keine Pause aus, normale Bildraten bleiben unberührt.
 * Die Pause kostet Bilder (gemessen 4,2 statt 5,2 je Sekunde), deshalb nur, solange `frameLoop` darum gebeten wird.
 */
export function breather(prevMs: number, ms: number): number {
  return Math.min(prevMs, ms) < SLOW_MS ? 0 : Math.min(60, Math.round(ms / 8));
}

/** Ruft `frame` für jedes Bild auf, mit Pausen, solange `needsAir` das verlangt; gibt das Anhalten zurück */
export function frameLoop(frame: (now: number) => void, needsAir: () => boolean): () => void {
  let raf = 0,
    timer: ReturnType<typeof setTimeout> | undefined,
    last = 0,
    prevMs = 0,
    on = true;
  const next = () => {
    if (on) raf = requestAnimationFrame(loop);
  };
  const loop = (now: number) => {
    if (!on) return;
    const ms = last ? now - last : 0,
      pause = needsAir() ? breather(prevMs, ms) : 0;
    last = now;
    prevMs = ms;
    // Der erste Wecker läuft ab, wenn das Bild wirklich fertig ist, erst dann beginnt die Pause
    if (pause) timer = setTimeout(() => (timer = setTimeout(next, pause)));
    else next();
    frame(now);
  };
  next();
  return () => {
    on = false;
    cancelAnimationFrame(raf);
    clearTimeout(timer);
  };
}
