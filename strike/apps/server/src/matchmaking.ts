/**
 * Ranked-Matchmaking (rein funktional, ohne Netzwerk – vollständig unit-testbar).
 *
 * - MMR-Fenster wächst mit der Wartezeit (Basis ± widenPerSec · Sekunden, gedeckelt).
 * - Ein Match entsteht nur, wenn sich alle Teilnehmer GEGENSEITIG im Fenster liegen.
 * - Teams werden per Snake-Draft nach MMR verteilt (1-2-2-1-1-2…), danach per Tauschsuche ausbalanciert.
 * - Ready-Check: Alle müssen annehmen; wer ablehnt oder nicht reagiert, bekommt eine eskalierende Sperre,
 *   die anderen kehren mit ihrer ursprünglichen Wartezeit in die Queue zurück.
 */

export interface QueueEntry {
  id: string; // Session-/Client-ID
  userId: string;
  name: string;
  mmr: number;
  matches: number;
  joinedAt: number; // ms
}

export interface MatchmakingOptions {
  teamSize: number;
  baseWindow: number;
  widenPerSec: number;
  maxWindow: number;
}

export const DEFAULT_MM: MatchmakingOptions = { teamSize: 5, baseWindow: 100, widenPerSec: 8, maxWindow: 800 };

export interface Proposal {
  entries: QueueEntry[];
  teams: Record<string, 1 | 2>; // entry.id → Team
  avg: [number, number];
}

export function windowFor(e: QueueEntry, now: number, o: MatchmakingOptions) {
  const waited = Math.max(0, (now - e.joinedAt) / 1000);
  return Math.min(o.maxWindow, o.baseWindow + waited * o.widenPerSec);
}

/** Sucht möglichst viele disjunkte Matches; Älteste zuerst (Fairness bei Wartezeit). */
export function findMatches(queue: QueueEntry[], now: number, o: MatchmakingOptions = DEFAULT_MM): Proposal[] {
  const need = o.teamSize * 2;
  const pool = [...queue].sort((a, b) => a.joinedAt - b.joinedAt);
  const used = new Set<string>();
  const out: Proposal[] = [];
  for (const anchor of pool) {
    if (used.has(anchor.id)) continue;
    const cands = pool.filter((c) => !used.has(c.id) && c.id !== anchor.id && c.userId !== anchor.userId);
    // nach MMR-Nähe zum Anker sortieren
    cands.sort((a, b) => Math.abs(a.mmr - anchor.mmr) - Math.abs(b.mmr - anchor.mmr) || a.joinedAt - b.joinedAt);
    const group: QueueEntry[] = [anchor];
    const users = new Set([anchor.userId]);
    for (const c of cands) {
      if (group.length >= need) break;
      if (users.has(c.userId)) continue;
      // gegenseitig im Fenster mit allen bisherigen Gruppenmitgliedern
      if (group.every((g) => Math.abs(g.mmr - c.mmr) <= Math.min(windowFor(g, now, o), windowFor(c, now, o)))) {
        group.push(c);
        users.add(c.userId);
      }
    }
    if (group.length < need) continue;
    for (const g of group) used.add(g.id);
    out.push(makeTeams(group));
  }
  return out;
}

export function makeTeams(group: QueueEntry[]): Proposal {
  const sorted = [...group].sort((a, b) => b.mmr - a.mmr);
  const t1: QueueEntry[] = [],
    t2: QueueEntry[] = [];
  sorted.forEach((e, i) => {
    const r = i % 4;
    (r === 0 || r === 3 ? t1 : t2).push(e);
  });
  // Verbesserung durch paarweises Tauschen, solange es die Differenz der Summen verringert
  const sum = (t: QueueEntry[]) => t.reduce((s, e) => s + e.mmr, 0);
  for (let iter = 0; iter < 20; iter++) {
    const diff = sum(t1) - sum(t2);
    let best = Math.abs(diff),
      bi = -1,
      bj = -1;
    for (let i = 0; i < t1.length; i++)
      for (let j = 0; j < t2.length; j++) {
        const d = Math.abs(diff - 2 * (t1[i].mmr - t2[j].mmr));
        if (d < best - 1e-9) {
          best = d;
          bi = i;
          bj = j;
        }
      }
    if (bi < 0) break;
    [t1[bi], t2[bj]] = [t2[bj], t1[bi]];
  }
  const teams: Record<string, 1 | 2> = {};
  for (const e of t1) teams[e.id] = 1;
  for (const e of t2) teams[e.id] = 2;
  return { entries: [...t1, ...t2], teams, avg: [sum(t1) / Math.max(1, t1.length), sum(t2) / Math.max(1, t2.length)] };
}

/** Eskalierende Sperren für abgelehnte Ready-Checks (Dodges) – im Speicher, pro Benutzer. */
export class DodgeTracker {
  private counts = new Map<string, { n: number; at: number; until: number }>();
  static readonly STEPS = [60, 5 * 60, 15 * 60, 60 * 60];
  /** Zeitpunkt (ms), bis zu dem der Benutzer gesperrt ist (0 = frei). */
  until(userId: string): number {
    return this.counts.get(userId)?.until ?? 0;
  }
  /** Registriert einen Dodge und liefert die Sperre in Sekunden. */
  dodge(userId: string, now = Date.now()): number {
    const prev = this.counts.get(userId);
    // nach 24 h ohne Dodge wieder bei Stufe 0
    const n = prev && now - prev.at < 86_400_000 ? prev.n + 1 : 1;
    const secs = DodgeTracker.STEPS[Math.min(n, DodgeTracker.STEPS.length) - 1];
    this.counts.set(userId, { n, at: now, until: now + secs * 1000 });
    return secs;
  }
}

/** Sperrdauer für Spielabbruch im Ranked (eskalierend nach Anzahl Vorfällen). */
export function abandonPenaltySeconds(count: number): number {
  const steps = [10 * 60, 30 * 60, 2 * 3600, 24 * 3600, 7 * 86400];
  return steps[Math.min(Math.max(count, 1), steps.length) - 1];
}
