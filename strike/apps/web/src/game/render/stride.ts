import { clamp } from '@strike/shared';

/** Strecke zwischen zwei Schrittgeräuschen (m), siehe Simulation.ts */
export const STRIDE = 1.9;
/** Drehung (x, y, z) und Verschiebung (x, y, z) um den Griff: Bogenmaß und Meter im Raum der Kamera */
export type Motion = [number, number, number, number, number, number];

/** Tragehaltung: Grundlage, Schwung mit jedem zweiten Schritt (−1…1), Auf und Ab mit jedem Schritt (−1…1) */
export interface Carry {
  pose: Motion;
  swing: Motion;
  beat: Motion;
}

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
  /** Tragehaltung beim Rennen: Drehung und Lage um den Griff, dazu das Pendeln der Arme */
  readonly pose: Motion = [0, 0, 0, 0, 0, 0];
  /** so lange rennt der Spieler schon geradeaus (s) */
  private ran = 0;
  private sink = 0;
  /** freie linke Hand bei Messer und Granate: schwingt gegen die rechte */
  readonly left: Motion = [0, 0, 0, 0, 0, 0];

  /**
   * @param s.step Weg seit dem letzten Schrittgeräusch als Anteil 0…1; ohne Angabe läuft der Takt nach dem Tempo
   * @param s.side Tempo nach rechts (m/s)
   * @param s.ready Waffe wird gebraucht (Schuss, Nachladen, Ziehen): nicht senken
   * @param s.fwd Tempo nach vorn (m/s)
   * @param s.carry Haltung der Waffe beim Rennen (siehe acting.ts `carryOf`); fehlt sie, bleibt die Waffe oben
   * @param s.now gerade geschossen: ohne Übergang hoch
   */
  update(dt: number, s: { speed: number; onGround: boolean; side?: number; fwd?: number; step?: number; ready: boolean; now?: boolean; bob: boolean; light: boolean; carry?: Carry | null }): Motion {
    const soft = (rate: number) => 1 - Math.exp(-dt * rate);
    this.go += (clamp(s.speed / 6.2, 0, 1.1) * (s.onGround ? 1 : 0.12) - this.go) * soft(s.onGround ? 14 : 9);
    this.side += (clamp((s.side ?? 0) / 6.2, -1, 1) - this.side) * soft(9);
    // geradeaus im vollen Lauf: nach kurzer Zeit geht die Waffe in die Tragehaltung, seitwärts und beim Zielen bleibt sie oben
    const straight = !s.ready && s.onGround && s.speed > 3.9 && (s.fwd ?? s.speed) > s.speed * 0.82;
    this.ran = straight ? this.ran + dt : s.ready || s.onGround ? 0 : this.ran;
    const want = s.carry && this.ran > (s.light ? 0.12 : 0.32) ? 1 : 0;
    // Feder ohne Überschwingen: beschleunigt weich, ist nach einem Schuss aber sofort oben
    const w = s.now ? 75 : s.ready ? 36 : want ? 11 : 13,
      d = this.low - want,
      m = (this.sink + w * d) * dt,
      e = Math.exp(-w * dt);
    this.sink = (this.sink - w * m) * e;
    this.low = clamp(want + (d + m) * e, 0, 1);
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
    o[0] = 0.0105 * late * go;
    o[1] = -0.0125 * overLate * go;
    o[2] = -0.017 * overLate * go - 0.03 * this.side;
    o[3] = 0.0092 * over * go - 0.004 * this.side;
    o[4] = 0.0068 * y * go;
    o[5] = 0.003 * late * go + 0.006 * this.go;
    // Tragehaltung, dazu Schulter und Arme im Takt: vor und zurück mit jedem zweiten, auf und ab mit jedem Schritt
    const k = this.low * this.low * (3 - 2 * this.low),
      c = s.carry,
      q = this.pose,
      b = s.bob ? k * Math.min(1, this.go) : 0;
    for (let i = 0; i < 6; i++) q[i] = c ? c.pose[i] * k + (c.swing[i] * over + c.beat[i] * y) * b : q[i] * 0.8;
    // Messer und Granate: die freie linke Hand schwingt gegen die rechte
    const l = this.left,
      f = s.light ? b : 0;
    l[0] = -0.34 * over * f + 0.1 * f;
    l[1] = -0.1 * over * f;
    l[2] = -0.12 * f;
    l[3] = 0.018 * over * f + 0.03 * f;
    l[4] = 0.0068 * y * go + (0.028 - 0.045 * over) * f;
    l[5] = 0.075 * over * f - 0.03 * f;
    return o;
  }
}
