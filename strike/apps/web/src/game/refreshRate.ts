/**
 * Bildwiederholrate des Bildschirms. Der Browser verrät sie nicht, aber `requestAnimationFrame` läuft im Takt des
 * Bildschirms: Die kürzesten regelmäßigen Abstände sind genau ein Takt, längere sind Vielfache davon.
 */
const KNOWN = [60, 75, 90, 100, 120, 144, 165, 180, 200, 240, 280, 360];
const SPAN = 240;

export class RefreshMeter {
  hz = 60;
  private d: number[] = [];
  private n = 0;

  note(ms: number) {
    if (!(ms > 2 && ms < 60)) return;
    this.d.push(ms);
    if (this.d.length > SPAN) this.d.shift();
    if (++this.n % 60) return;
    const s = [...this.d].sort((a, b) => a - b);
    const hz = 1000 / s[Math.floor(s.length * 0.1)];
    const near = KNOWN.reduce((a, b) => (Math.abs(b - hz) < Math.abs(a - hz) ? b : a));
    // nur nach oben: ein langsamer Moment macht den Bildschirm nicht langsamer
    if (Math.abs(near - hz) / hz < 0.05 && near > this.hz) this.hz = near;
  }
}

export const refreshMeter = new RefreshMeter();

/** Im Menü einige Sekunden mitmessen */
export function watchRefresh(seconds = 6): () => void {
  let last = 0,
    raf = 0,
    end = 0;
  const step = (now: number) => {
    end ||= now + seconds * 1000;
    if (last) refreshMeter.note(now - last);
    last = now;
    if (now < end) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}
