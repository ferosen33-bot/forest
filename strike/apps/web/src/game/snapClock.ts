import { GAME } from '@strike/shared';

/**
 * Uhr des Servers aus Sicht des Clients: schätzt den aktuellen Server-Tick aus den eintreffenden Snapshots und legt
 * fest, wie weit Mitspieler verzögert gezeichnet werden. Der Server spult bei Schüssen auf genau diesen Zeitpunkt zurück.
 */
export class SnapClock {
  offset = Number.NaN;
  /** mittlere Abweichung des Snapshot-Abstands (ms) */
  jitter = 0;
  private last = 0;
  private newest = 0;

  get ready() {
    return !Number.isNaN(this.offset);
  }

  /** Snapshot für Server-Tick `t` ist zur lokalen Zeit `now` (ms) angekommen */
  arrive(t: number, now: number, every: number = GAME.snapshotEvery) {
    // Offset folgt schnell nach oben (neueste Daten), langsam nach unten
    const off = t - now * 0.001 * GAME.tickRate;
    if (Number.isNaN(this.offset) || Math.abs(off - this.offset) > 32) this.offset = off;
    else this.offset += (off - this.offset) * (off > this.offset ? 0.2 : 0.02);
    if (this.last) this.jitter = this.jitter * 0.95 + Math.abs(now - this.last - (1000 / GAME.tickRate) * every) * 0.05;
    this.last = now;
    this.newest = t;
  }

  serverTick(now: number) {
    return now * 0.001 * GAME.tickRate + this.offset;
  }

  /**
   * Zeitpunkt, den der Client gerade zeichnet. Bleiben Snapshots aus, stehen Mitspieler auf dem letzten bekannten
   * Stand still – dann gilt für Schüsse auch dieser Zeitpunkt und nicht der, der eigentlich dran wäre.
   */
  view(now: number, every?: number) {
    return Math.min(this.serverTick(now) - this.delay(every), this.newest);
  }

  /** 2 Snapshot-Abstände + Puffer für Schwankungen; Freunde-Spiel (Plattform-Kanal statt eigenem Server): mehr Puffer */
  delay(every: number = GAME.snapshotEvery) {
    return every * 2 + Math.min(every > GAME.snapshotEvery ? 16 : 8, (this.jitter / (1000 / GAME.tickRate)) * 2);
  }
}
