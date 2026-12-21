import type { PlayerSnap } from '@strike/shared';

/**
 * Killcam: Der Client hebt die zuletzt empfangenen Snapshots auf und spielt nach dem eigenen Tod die letzten
 * Sekunden aus Sicht des Gegners ab. Es werden nur Daten verwendet, die dieser Client ohnehin bekommen hat –
 * der Sichtbarkeitsfilter des Servers bleibt wirksam (wer für das eigene Team verdeckt war, fehlt auch hier).
 * Rein und deterministisch (Zeit in Server-Ticks) – getestet in test/killcam.test.ts.
 */

export interface KillcamShot {
  t: number;
  p: number;
  w: number;
  o: [number, number, number];
  h: [number, number, number][];
}

export interface KillcamPlan {
  killer: number;
  victim: number;
  /** Abspielbereich in Server-Ticks */
  from: number;
  to: number;
}

export interface KillcamSample {
  A: PlayerSnap;
  B: PlayerSnap;
  f: number;
  span: number;
}

export const KILLCAM = {
  /** aufbewahrte Geschichte (s) */
  keepSec: 6,
  /** Abspieldauer vor dem Tod (s) */
  beforeSec: 3.5,
  /** nach dem Tod (s) */
  afterSec: 0.6,
  /** Mindestens so lange muss der Gegner im Bild gewesen sein, sonst keine Killcam (s) */
  minSec: 0.75,
};

export class KillcamRecorder {
  private frames: { t: number; pl: PlayerSnap[] }[] = [];
  private shots: KillcamShot[] = [];

  constructor(private tickRate: number) {}

  clear() {
    this.frames = [];
    this.shots = [];
  }

  get size() {
    return this.frames.length;
  }

  push(t: number, pl: PlayerSnap[]) {
    const last = this.frames[this.frames.length - 1];
    if (last && t <= last.t) {
      // Zeitsprung rückwärts (neues Match/Map): Geschichte verwerfen
      if (t < last.t - this.tickRate) this.clear();
      else return;
    }
    this.frames.push({ t, pl });
    const min = t - KILLCAM.keepSec * this.tickRate;
    while (this.frames.length && this.frames[0].t < min) this.frames.shift();
    while (this.shots.length && this.shots[0].t < min) this.shots.shift();
  }

  pushShot(s: KillcamShot) {
    this.shots.push(s);
  }

  private find(frame: { pl: PlayerSnap[] }, id: number) {
    return frame.pl.find((p) => p[0] === id);
  }

  /**
   * Plant die Wiederholung zum Todeszeitpunkt `at` (Server-Tick). Ergebnis null, wenn der Gegner
   * in der aufbewahrten Zeit nicht lange genug sichtbar war (z. B. Treffer durch Rauch oder Wand).
   */
  plan(killer: number, victim: number, at: number): KillcamPlan | null {
    if (killer === victim || killer <= 0) return null;
    const start = at - KILLCAM.beforeSec * this.tickRate;
    // erster Zeitpunkt ab `start`, ab dem der Gegner bis zum Tod durchgehend vorhanden ist
    let from = -1;
    for (const fr of this.frames) {
      if (fr.t < start || fr.t > at) continue;
      if (this.find(fr, killer)) {
        if (from < 0) from = fr.t;
      } else from = -1;
    }
    if (from < 0 || at - from < KILLCAM.minSec * this.tickRate) return null;
    return { killer, victim, from, to: at + KILLCAM.afterSec * this.tickRate };
  }

  /** Interpolierter Zustand eines Spielers zum Tick `t` (null, wenn er dort nicht in den Daten ist). */
  sample(id: number, t: number): KillcamSample | null {
    let a: PlayerSnap | null = null,
      at = 0,
      b: PlayerSnap | null = null,
      bt = 0;
    for (const fr of this.frames) {
      const p = this.find(fr, id);
      if (fr.t <= t) {
        if (p) {
          a = p;
          at = fr.t;
        } else a = null;
      } else {
        if (p) {
          b = p;
          bt = fr.t;
        }
        break;
      }
    }
    if (!a && !b) return null;
    if (!a) return null; // vor dem ersten Auftauchen nicht zeigen
    if (!b) return { A: a, B: a, f: 1, span: 0 };
    const span = bt - at;
    return { A: a, B: b, f: span > 0 ? Math.min(1, Math.max(0, (t - at) / span)) : 1, span };
  }

  /** Alle Spieler-IDs, die im Bereich vorkommen */
  idsBetween(t0: number, t1: number): number[] {
    const ids = new Set<number>();
    for (const fr of this.frames) if (fr.t >= t0 && fr.t <= t1) for (const p of fr.pl) ids.add(p[0]);
    return [...ids];
  }

  /** Schüsse im halboffenen Intervall (t0, t1] */
  shotsBetween(t0: number, t1: number): KillcamShot[] {
    return this.shots.filter((s) => s.t > t0 && s.t <= t1);
  }
}
