import { allied, type HitRegion, type SimPlayer, type Simulation } from '@strike/shared';

/**
 * Aim-Analyse (serverseitig, nur Statistik).
 *
 * Sammelt je menschlichem Spieler Kennzahlen, die bei Aimbots/Triggerbots auffällig sind, und berechnet daraus
 * einen Verdachtswert 0–100. **Es wird niemand automatisch gesperrt**: Ab der Schwelle entsteht eine
 * automatische Meldung zur manuellen Prüfung. Die Schwellen sind Schätzwerte, nicht an echten Spielerdaten
 * kalibriert – menschliche Ausnahmespieler können sie erreichen, gute Cheats können darunter bleiben.
 *
 * Kennzahlen:
 *  - Kopfschussquote der Kills (ab 15 Kills);
 *  - Reaktionszeit: Zeit vom ersten Übertragen eines Gegners an den Schützen (Sichtbarkeitsfilter, großzügig –
 *    die gemessene Zeit ist dadurch eher zu lang) bis zum ersten Treffer, Median (ab 8 Messungen);
 *  - „Snap“-Kopftreffer: unmittelbar vor dem Treffer > 12° Drehung in ≤ 3 Ticks aus nahezu ruhiger Maus
 *    (< 1,5° in den 3 Ticks davor), Anteil an allen Kopftreffer-Kills (ab 8);
 *  - Blindtreffer: Treffer auf Gegner, die dem Schützen in der letzten Sekunde gar nicht übertragen wurden
 *    (sein Client kann sie nicht gezeichnet haben), Anteil an allen Treffern (ab 20). Schwaches Signal
 *    (Durchschüsse auf Verdacht, Ansagen von Mitspielern), daher geringe Gewichtung.
 */
export const AIM = {
  flagScore: 60,
  minKillsHs: 15,
  minReactions: 8,
  minSnapKills: 8,
  minHitsBlind: 20,
  snapDeg: 12,
  stillDeg: 1.5,
} as const;

const HIST = 8;
const DEG = 180 / Math.PI;

interface Track {
  pid: number;
  name: string;
  userId?: string;
  kills: number;
  hsKills: number;
  hits: number;
  blindHits: number;
  snapHsKills: number;
  reactions: number[];
  /** Blickwinkel der letzten Ticks (Ringpuffer) */
  yaw: number[];
  pitch: number[];
  /** Gegner-ID → Zeitpunkt, seit dem er diesem Spieler übertragen wird (−1 = gerade nicht) */
  exposed: Map<number, number>;
  /** Gegner-ID → zuletzt übertragen */
  lastShown: Map<number, number>;
  /** Gegner, für die in der aktuellen Sichtphase schon eine Reaktion gemessen wurde */
  reacted: Set<number>;
}

export interface AimReport {
  pid: number;
  name: string;
  userId?: string;
  score: number;
  kills: number;
  hsRate: number | null;
  reactionMedianMs: number | null;
  snapRate: number | null;
  blindRate: number | null;
  samples: { kills: number; reactions: number; hsKills: number; hits: number };
}

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

export class AimMonitor {
  private tracks = new Map<number, Track>();

  constructor(private sim: Simulation) {}

  private track(p: SimPlayer): Track | null {
    if (p.bot) return null;
    let t = this.tracks.get(p.id);
    if (!t) {
      t = { pid: p.id, name: p.name, userId: p.userId, kills: 0, hsKills: 0, hits: 0, blindHits: 0, snapHsKills: 0, reactions: [], yaw: [], pitch: [], exposed: new Map(), lastShown: new Map(), reacted: new Set() };
      this.tracks.set(p.id, t);
    }
    return t;
  }

  /** Einmal je Simulationstick (nach sim.step). */
  sample() {
    const vis = this.sim.vis;
    const now = this.sim.time;
    for (const p of this.sim.players.values()) {
      if (!p.alive || (p.team !== 1 && p.team !== 2)) continue;
      const t = this.track(p);
      if (!t) continue;
      t.yaw.push(p.yaw);
      t.pitch.push(p.pitch);
      if (t.yaw.length > HIST) {
        t.yaw.shift();
        t.pitch.shift();
      }
      if (!vis) continue;
      for (const e of this.sim.players.values()) {
        if (allied(e, p) || !e.alive || e.safe || (e.team !== 1 && e.team !== 2)) continue;
        // Reaktionszeit startet erst, wenn der Gegner wirklich zu sehen ist: im Blickfeld (±50°) und mit
        // direkter Sichtlinie auf Kopf oder Brust – nicht schon beim großzügigen Übertragen
        const shown = vis.seesDirectly(p.id, e.id) && this.inView(p, e);
        if (shown) {
          t.lastShown.set(e.id, now);
          if ((t.exposed.get(e.id) ?? -1) < 0) {
            t.exposed.set(e.id, now);
            t.reacted.delete(e.id);
          }
        } else if (now - (t.lastShown.get(e.id) ?? -1e9) > 0.6) {
          t.exposed.set(e.id, -1);
        }
      }
    }
  }

  private inView(p: SimPlayer, e: SimPlayer): boolean {
    const eye = this.sim.eyePos(p);
    const head = this.sim.eyePos(e);
    const chest = { x: head.x, y: head.y - 0.45, z: head.z };
    const dx = head.x - eye.x,
      dy = head.y - eye.y,
      dz = head.z - eye.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    // Blickrichtung wie dirFromAngles: yaw um die Hochachse, pitch nach oben positiv
    const cp = Math.cos(p.pitch);
    const fx = -Math.sin(p.yaw) * cp,
      fy = Math.sin(p.pitch),
      fz = -Math.cos(p.yaw) * cp;
    if ((fx * dx + fy * dy + fz * dz) / len < Math.cos((50 * Math.PI) / 180)) return false;
    return this.sim.world.lineOfSight(eye, head) || this.sim.world.lineOfSight(eye, chest);
  }

  /** Treffer eines Spielers auf einen anderen (aus Simulation.onPlayerHit). */
  onHit(attacker: SimPlayer, victim: SimPlayer, region: HitRegion, killed: boolean, weapon = '') {
    // nur Schusswaffen: Granaten, Messer, Fall-/Bombenschaden sagen nichts über das Zielen
    if (allied(attacker, victim) || weapon === 'frag' || weapon === 'fire' || weapon === 'knife' || weapon === 'claws') return;
    const t = this.track(attacker);
    if (!t) return;
    const now = this.sim.time;
    t.hits++;
    if (this.sim.vis) {
      const shownAt = t.lastShown.get(victim.id) ?? -1e9;
      // Teamweit übertragene (hörbare/von Mitspielern gesehene) Gegner zählen nicht als blind
      if (now - shownAt > 1 && !this.sim.vis.allows(attacker, victim)) t.blindHits++;
      const ex = t.exposed.get(victim.id) ?? -1;
      if (ex >= 0 && !t.reacted.has(victim.id)) {
        t.reacted.add(victim.id);
        const rt = now - ex;
        if (rt >= 0 && rt < 2) t.reactions.push(rt);
      }
    }
    if (killed) {
      t.kills++;
      if (region === 'head') {
        t.hsKills++;
        if (this.isSnap(t)) t.snapHsKills++;
      }
    }
  }

  /** Drehung kurz vor dem Treffer groß, davor fast keine Mausbewegung. */
  private isSnap(t: Track): boolean {
    const n = t.yaw.length;
    if (n < 7) return false;
    const ang = (i: number, j: number) => {
      let dy = Math.abs(t.yaw[j] - t.yaw[i]) % (Math.PI * 2);
      if (dy > Math.PI) dy = Math.PI * 2 - dy;
      return Math.hypot(dy, t.pitch[j] - t.pitch[i]) * DEG;
    };
    const recent = ang(n - 4, n - 1);
    const before = ang(n - 7, n - 4);
    return recent > AIM.snapDeg && before < AIM.stillDeg;
  }

  /** Alle erfassten Spieler zusammengefasst (Messung/Kalibrierung, z. B. Bot-Matches). */
  pooledReport(): AimReport | null {
    const all = [...this.tracks.values()];
    if (!all.length) return null;
    const t: Track = { ...all[0], pid: 0, name: 'alle', userId: undefined, kills: 0, hsKills: 0, hits: 0, blindHits: 0, snapHsKills: 0, reactions: [] };
    for (const x of all) {
      t.kills += x.kills;
      t.hsKills += x.hsKills;
      t.hits += x.hits;
      t.blindHits += x.blindHits;
      t.snapHsKills += x.snapHsKills;
      t.reactions.push(...x.reactions);
    }
    return this.score(t);
  }

  report(pid: number): AimReport | null {
    const t = this.tracks.get(pid);
    return t ? this.score(t) : null;
  }

  private score(t: Track): AimReport {
    const hsRate = t.kills >= AIM.minKillsHs ? t.hsKills / t.kills : null;
    const rtMed = t.reactions.length >= AIM.minReactions ? median(t.reactions) : null;
    const snapRate = t.hsKills >= AIM.minSnapKills ? t.snapHsKills / t.hsKills : null;
    const blindRate = t.hits >= AIM.minHitsBlind ? t.blindHits / t.hits : null;
    let score = 0;
    if (hsRate !== null) score += clamp01((hsRate - 0.6) / 0.3) * 30;
    if (rtMed !== null) score += clamp01((0.18 - rtMed) / 0.1) * 35;
    if (snapRate !== null) score += clamp01((snapRate - 0.3) / 0.4) * 25;
    if (blindRate !== null) score += clamp01((blindRate - 0.15) / 0.3) * 10;
    return {
      pid: t.pid,
      name: t.name,
      userId: t.userId,
      score: Math.round(score),
      kills: t.kills,
      hsRate,
      reactionMedianMs: rtMed === null ? null : Math.round(rtMed * 1000),
      snapRate,
      blindRate,
      samples: { kills: t.kills, reactions: t.reactions.length, hsKills: t.hsKills, hits: t.hits },
    };
  }

  reports(): AimReport[] {
    return [...this.tracks.keys()].map((id) => this.report(id)!).filter(Boolean);
  }

  /** Spieler mit Verdachtswert ab der Schwelle. */
  flagged(): AimReport[] {
    return this.reports().filter((r) => r.score >= AIM.flagScore);
  }
}

export interface CalibrationRow {
  threshold: number;
  /** bestätigte Fälle mit Verdachtswert ≥ Schwelle (richtig erkannt) */
  hits: number;
  /** verworfene Fälle ≥ Schwelle (Fehlalarme) */
  falseAlarms: number;
  /** bestätigte Fälle unter der Schwelle (übersehen) */
  missed: number;
  /** Anteil richtiger unter den Alarmen (null ohne Alarme) */
  precision: number | null;
  /** Anteil erkannter unter den bestätigten Fällen (null ohne bestätigte Fälle) */
  recall: number | null;
}

/**
 * Kalibrierung der Meldeschwelle an **geprüften** Fällen: Für jede Schwelle wird gezählt, wie viele bestätigte
 * Cheater erkannt und wie viele verworfene Fälle (Fehlalarme) gemeldet worden wären. Aussagekräftig erst mit
 * genügend echten, von Menschen geprüften Fällen beider Art – vorher bleibt `AIM.flagScore` ein Schätzwert.
 */
export function calibrationTable(cases: { score: number; verdict: 'confirmed' | 'dismissed' }[], thresholds = [20, 30, 40, 50, 60, 70, 80, 90]): CalibrationRow[] {
  return thresholds.map((th) => {
    let hits = 0,
      falseAlarms = 0,
      missed = 0;
    for (const c of cases) {
      const flagged = c.score >= th;
      if (c.verdict === 'confirmed') flagged ? hits++ : missed++;
      else if (flagged) falseAlarms++;
    }
    return {
      threshold: th,
      hits,
      falseAlarms,
      missed,
      precision: hits + falseAlarms ? hits / (hits + falseAlarms) : null,
      recall: hits + missed ? hits / (hits + missed) : null,
    };
  });
}

/** Verdachtswert aus den gespeicherten Kennzahlen einer Meldung (null, wenn keine Aim-Analyse anhängt). */
export function scoreOf(metrics: unknown): number | null {
  const s = (metrics as { score?: unknown } | null)?.score;
  return typeof s === 'number' && Number.isFinite(s) ? s : null;
}
