// Glättung fremder Bewegungen: Zustände kommen 10–30× pro Sekunde und unregelmäßig an.
// Wir zeigen jeden Spieler ein kleines Stück in der Vergangenheit (DELAY) und blenden zwischen
// den zwei passenden Zuständen über – so ruckelt nichts, auch wenn Pakete schwanken oder fehlen.

export interface Snap {
  /** lokale Zeit (ms), zu der dieser Zustand galt */
  t: number;
  x: number;
  y: number;
  z: number;
  h: number;
  s: number;
}

export const DELAY = 140;
const EXTRAPOLATE = 250;
const KEEP = 1500;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export class SnapBuffer {
  private snaps: Snap[] = [];
  /** lokale Zeit − Senderzeit (kleinster Wert = schnellste Zustellung) */
  private offset = Infinity;
  private lastSender = -1;
  private lastRecv = 0;

  /** Neuen Zustand einreihen. `senderT` = Uhr des Senders, `recvT` = lokale Uhr beim Empfang. */
  push(senderT: number, recvT: number, x: number, y: number, z: number, h: number, s: number): void {
    if (senderT <= this.lastSender) return;
    // Uhrenabgleich: kleinste Laufzeit merken, langsam nachgeben (Uhren driften, Netz ändert sich)
    if (this.lastRecv) this.offset += (recvT - this.lastRecv) * 0.002;
    this.lastRecv = recvT;
    const off = recvT - senderT;
    if (off < this.offset || !Number.isFinite(this.offset)) this.offset = off;
    // großer Sprung (Teleport, neue Verbindung): Puffer neu beginnen
    const last = this.snaps[this.snaps.length - 1];
    if (last && (Math.abs(last.x - x) > 60 || Math.abs(last.z - z) > 60 || senderT - this.lastSender > 5000)) this.snaps = [];
    this.lastSender = senderT;
    this.snaps.push({ t: senderT + this.offset, x, y, z, h, s });
    while (this.snaps.length > 2 && this.snaps[1].t < recvT - KEEP) this.snaps.shift();
  }

  get empty(): boolean {
    return this.snaps.length === 0;
  }

  /** Geglätteter Zustand zur lokalen Zeit `now`. */
  sample(now: number, out: Snap): Snap {
    const sn = this.snaps;
    if (!sn.length) return out;
    const rt = now - DELAY;
    if (sn.length === 1 || rt <= sn[0].t) return Object.assign(out, sn[0], { t: rt });
    for (let i = sn.length - 1; i > 0; i--) {
      const a = sn[i - 1], b = sn[i];
      if (rt >= a.t && rt <= b.t) {
        const u = b.t > a.t ? (rt - a.t) / (b.t - a.t) : 1;
        out.t = rt;
        out.x = a.x + (b.x - a.x) * u;
        out.y = a.y + (b.y - a.y) * u;
        out.z = a.z + (b.z - a.z) * u;
        out.h = a.h + wrap(b.h - a.h) * u;
        out.s = a.s + (b.s - a.s) * u;
        return out;
      }
    }
    // neuer als der letzte Zustand: kurz weiterrechnen, dann stehen lassen
    const a = sn[sn.length - 2], b = sn[sn.length - 1];
    const dt = Math.min(EXTRAPOLATE, rt - b.t) / Math.max(1, b.t - a.t);
    out.t = rt;
    out.x = b.x + (b.x - a.x) * dt;
    out.y = b.y;
    out.z = b.z + (b.z - a.z) * dt;
    out.h = b.h + wrap(b.h - a.h) * Math.min(dt, 1);
    out.s = rt - b.t > EXTRAPOLATE ? 0 : b.s;
    return out;
  }
}
