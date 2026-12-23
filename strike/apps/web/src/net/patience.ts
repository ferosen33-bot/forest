/**
 * Zeitüberschreitung, die nur Zeit zählt, in der die Seite auch arbeiten konnte.
 *
 * Steht der Haupt-Thread still (Shader übersetzen, Modelle aufbauen), kommt die Antwort des Servers zwar an, wird aber
 * erst danach verarbeitet. Ein gewöhnliches setTimeout läuft dabei weiter und bricht die fertige Anfrage ab – das Menü
 * meldete dann „Server nicht erreichbar“, obwohl der Server sofort geantwortet hatte.
 */
const STEP = 200;

export function patientTimeout(ms: number, onTimeout: () => void): () => void {
  let waited = 0,
    last = performance.now();
  const t = setInterval(() => {
    const now = performance.now();
    waited += Math.min(now - last, STEP * 2);
    last = now;
    if (waited < ms) return;
    clearInterval(t);
    onTimeout();
  }, STEP);
  return () => clearInterval(t);
}
