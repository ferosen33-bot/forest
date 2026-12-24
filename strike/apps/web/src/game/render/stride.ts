import { clamp } from '@strike/shared';

/** Strecke zwischen zwei Schrittgeräuschen (m), siehe Simulation.ts */
export const STRIDE = 1.9;
/** Drehung (x, y, z) und Verschiebung (x, y, z) um den Griff: Bogenmaß und Meter im Raum der Kamera */
export type Motion = [number, number, number, number, number, number];

/** Schritte je Sekunde: hörbare Schritte kommen je 1,9 m, leises Gehen macht kürzere */
export const paceOf = (speed: number) => Math.max(speed / STRIDE, 1.1 + 0.24 * speed);

/**
 * Laufen in der Ich-Ansicht. Eine ganze Zahl in `phase` ist das Aufsetzen eines Fußes, gerade = links, ungerade = rechts.
 * Die Waffe sackt nach jedem Aufsetzen schnell durch und kommt langsamer wieder hoch, das Gewicht geht über den Standfuß,
 * und die Mündung folgt der Hand etwas später.
 */
export class Stride {
  phase = 0;
  /** Lauftempo 0…1,1, weich */
  go = 0;
  private side = 0;
  /** Waffe beim Rennen gesenkt 0…1 */
  private low = 0;
  readonly out: Motion = [0, 0, 0, 0, 0, 0];
  /** freie linke Hand bei Messer und Granate: schwingt gegen die rechte */
  readonly left: Motion = [0, 0, 0, 0, 0, 0];

  /**
   * @param s.step Weg seit dem letzten Schrittgeräusch als Anteil 0…1; ohne Angabe läuft der Takt nach dem Tempo
   * @param s.side Tempo nach rechts (m/s)
   * @param s.ready Waffe wird gebraucht (Schuss, Nachladen, Ziehen): nicht senken
   */
  update(dt: number, s: { speed: number; onGround: boolean; side?: number; step?: number; ready: boolean; bob: boolean; light: boolean }): Motion {
    const soft = (rate: number) => 1 - Math.exp(-dt * rate);
    this.go += (clamp(s.speed / 6.2, 0, 1.1) * (s.onGround ? 1 : 0.12) - this.go) * soft(s.onGround ? 14 : 9);
    this.side += (clamp((s.side ?? 0) / 6.2, -1, 1) - this.side) * soft(9);
    this.low += ((s.ready ? 0 : clamp((this.go - 0.45) / 0.4, 0, 1)) - this.low) * soft(s.ready ? 26 : 6);
    if (s.speed > 0.3) this.phase += dt * paceOf(s.speed);
    if (s.step !== undefined && s.onGround) {
      // auf das Schrittgeräusch einrasten, ohne dass die Waffe springt
      let e = s.step - (this.phase % 1);
      e -= Math.round(e);
      this.phase += e * soft(7);
    }
    const go = s.bob ? this.go * (s.light ? 1.35 : 1) : 0, P = Math.PI;
    /** −1 = tiefster Punkt kurz nach dem Aufsetzen; fällt in gut einem Drittel der Zeit, steigt im Rest */
    const drop = (u: number) => {
      const a = 2 * P * u;
      return -Math.cos(a + 0.5 * Math.cos(a));
    };
    const p = this.phase, y = drop(p - 0.24), late = drop(p - 0.36);
    const over = -Math.cos(P * (p - 0.28)), overLate = -Math.cos(P * (p - 0.42));
    const o = this.out;
    o[0] = 0.0105 * late * go - 0.007 * this.low;
    o[1] = -0.0125 * overLate * go + 0.008 * this.low;
    o[2] = -0.017 * overLate * go - 0.03 * this.side + 0.02 * this.low;
    o[3] = 0.0092 * over * go - 0.004 * this.side;
    o[4] = 0.0068 * y * go - 0.006 * this.low;
    // Messer und Granate: die Arme pumpen gegenläufig mit den Schritten
    const pump = s.light ? over * go : 0;
    o[5] = 0.003 * late * go + 0.006 * this.go + 0.012 * pump;
    const l = this.left;
    l[0] = -0.05 * pump;
    l[1] = 0;
    l[2] = 0.03 * pump;
    l[3] = 0.006 * pump;
    l[4] = 0.0068 * y * go - 0.016 * pump;
    l[5] = -0.03 * pump;
    return o;
  }
}
