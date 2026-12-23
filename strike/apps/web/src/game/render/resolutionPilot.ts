/**
 * Dynamische Auflösung.
 *
 * Mit Messung der Grafikkarte: Die Auflösung richtet sich nach der Bildwiederholrate des Bildschirms (z. B. 144 Hz).
 * Zusätzliche Schärfe über der Bildschirmauflösung („ultra“ rechnet mit 125 %) gibt es nur, solange dafür Zeit ist.
 * Unter die Bildschirmauflösung geht es nur, wenn sonst 60 Bilder je Sekunde nicht zu halten sind. Bremst der
 * Prozessor, bleibt die Auflösung, wie sie ist: Weniger Bildpunkte würden dann nichts bringen.
 *
 * Ohne Messung zählt wie bisher die Bildzeit mit dem Ziel 60 FPS.
 */
const WINDOW = 45;
const STEP = 0.05;
export const MIN_SCALE = 0.5;
/** Anteil der Bildzeit, den die Grafikkarte nutzen darf (Rest: Browser, Anzeige, Schwankungen) */
const SHARE = 0.82;

const q75 = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.75)];
const snap = (v: number) => Math.round(v / STEP) * STEP;

export class ResolutionPilot {
  scale = 1;
  private frames: number[] = [];
  private gpu: number[] = [];
  private count = 0;
  private loweredAt = -1e9;

  /** `hz` = angestrebte Bildrate, `native` = Faktor, bei dem genau die Bildschirmauflösung erreicht ist (höchstens 1). True bei Änderung. */
  frame(frameMs: number, gpuMs: number | null, hz: number, native: number): boolean {
    this.count++;
    this.frames.push(frameMs);
    if (gpuMs !== null) this.gpu.push(gpuMs);
    if (this.frames.length < WINDOW) return false;
    const next = this.gpu.length >= WINDOW / 3 ? this.byGpu(q75(this.gpu), hz, native) : this.byFrame(q75(this.frames));
    this.frames = [];
    this.gpu = [];
    const s = Math.min(1, Math.max(MIN_SCALE, snap(next)));
    if (Math.abs(s - this.scale) < STEP / 2) return false;
    if (s < this.scale) this.loweredAt = this.count;
    // nach dem Senken erst nach einer Weile wieder erhöhen, sonst pendelt das Bild
    else if (this.count - this.loweredAt < WINDOW * 14) return false;
    this.scale = s;
    return true;
  }

  private byGpu(ms: number, hz: number, native: number) {
    const cur = this.scale;
    // Bildpunkte wachsen mit dem Quadrat des Faktors
    const fit = (hzGoal: number) => cur * Math.sqrt(((1000 / hzGoal) * SHARE) / Math.max(ms, 0.1));
    const goal = Math.max(60, hz);
    const high = fit(goal);
    if (high < cur) return high >= native ? high : Math.min(cur, Math.max(Math.min(native, fit(60)), MIN_SCALE));
    // nur erhöhen, wenn deutlich Luft ist
    return high > cur * 1.12 ? Math.min(1, high * 0.96) : cur;
  }

  private byFrame(ms: number) {
    const target = 1000 / 62;
    if (ms > target * 1.12) return this.scale * 0.9;
    if (ms < target * 0.75) return this.scale + STEP;
    return this.scale;
  }

  reset() {
    this.scale = 1;
    this.frames = [];
    this.gpu = [];
    this.loweredAt = -1e9;
  }
}
