/**
 * Ranked-Matchmaking (rein funktional, ohne Netzwerk – vollständig unit-testbar).
 *
 * - Gerechnet wird mit Einheiten: ein einzelner Spieler oder eine Gruppe. Gruppen bleiben immer im selben Team.
 * - MMR-Fenster wächst mit der Wartezeit (Basis ± widenPerSec · Sekunden, gedeckelt).
 * - Ein Match entsteht nur, wenn sich alle Einheiten GEGENSEITIG im Fenster liegen.
 * - Teams: von allen möglichen Aufteilungen die mit dem kleinsten Stärkeunterschied; eine Gruppe zählt etwas stärker
 *   als lauter Einzelspieler (Absprache), damit gleich große Gruppen möglichst gegeneinander spielen.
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
  /** Gruppe, mit der dieser Spieler sucht; alle `groupSize` Mitglieder müssen in der Warteschlange sein */
  group?: string;
  groupSize?: number;
}

export interface MatchmakingOptions {
  teamSize: number;
  baseWindow: number;
  widenPerSec: number;
  maxWindow: number;
}

export const DEFAULT_MM: MatchmakingOptions = { teamSize: 5, baseWindow: 100, widenPerSec: 8, maxWindow: 800 };

/** Vorteil durch Absprache: Wertungspunkte je zusätzlichem Gruppenmitglied, auf jedes Mitglied gerechnet */
export const GROUP_EDGE = 12;

export interface Proposal {
  entries: QueueEntry[];
  teams: Record<string, 1 | 2>; // entry.id → Team
  avg: [number, number];
}

export interface Unit {
  entries: QueueEntry[];
  /** Vergleichswert der Einheit */
  mmr: number;
  joinedAt: number;
}

export function windowFor(e: { joinedAt: number }, now: number, o: MatchmakingOptions) {
  const waited = Math.max(0, (now - e.joinedAt) / 1000);
  return Math.min(o.maxWindow, o.baseWindow + waited * o.widenPerSec);
}

/**
 * Vergleichswert einer Gruppe: zwischen Durchschnitt und stärkstem Mitglied. Nur der Durchschnitt würde eine Gruppe aus
 * einem sehr starken und schwachen Spielern gegen zu schwache Gegner stellen.
 */
export function groupMmr(entries: QueueEntry[]): number {
  const avg = entries.reduce((s, e) => s + e.mmr, 0) / entries.length;
  return (avg + Math.max(...entries.map((e) => e.mmr))) / 2 + GROUP_EDGE * (entries.length - 1);
}

/** Fasst Einträge zu Einheiten zusammen; unvollständige oder zu große Gruppen warten. */
export function unitsOf(queue: QueueEntry[], teamSize: number): Unit[] {
  const groups = new Map<string, QueueEntry[]>();
  const out: Unit[] = [];
  for (const e of queue) {
    if (!e.group) out.push({ entries: [e], mmr: e.mmr, joinedAt: e.joinedAt });
    else groups.set(e.group, [...(groups.get(e.group) ?? []), e]);
  }
  for (const entries of groups.values()) {
    if (entries.length !== entries[0].groupSize || entries.length > teamSize) continue;
    out.push({ entries, mmr: groupMmr(entries), joinedAt: Math.max(...entries.map((e) => e.joinedAt)) });
  }
  return out;
}

/** Alle Zerlegungen von n in Gruppengrößen, z. B. 3 → [3], [2,1], [1,1,1] */
function partitions(n: number, max = n): number[][] {
  if (n === 0) return [[]];
  const out: number[][] = [];
  for (let k = Math.min(n, max); k >= 1; k--) for (const rest of partitions(n - k, k)) out.push([k, ...rest]);
  return out;
}

/** Sucht möglichst viele disjunkte Matches; Älteste zuerst (Fairness bei Wartezeit). */
export function findMatches(queue: QueueEntry[], now: number, o: MatchmakingOptions = DEFAULT_MM): Proposal[] {
  const pool = unitsOf(queue, o.teamSize).sort((a, b) => a.joinedAt - b.joinedAt);
  // Wie viele Einheiten welcher Größe ergeben zwei volle Teams? (doppelte Kombinationen zusammengefasst)
  const parts = partitions(o.teamSize);
  const mixes = new Map<string, number[]>();
  for (const a of parts)
    for (const b of parts) {
      const need = new Array<number>(o.teamSize + 1).fill(0);
      for (const k of [...a, ...b]) need[k]++;
      mixes.set(need.join(), need);
    }
  const used = new Set<Unit>();
  const out: Proposal[] = [];
  for (const anchor of pool) {
    if (used.has(anchor)) continue;
    const near = pool.filter((u) => u !== anchor && !used.has(u)).sort((a, b) => Math.abs(a.mmr - anchor.mmr) - Math.abs(b.mmr - anchor.mmr) || a.joinedAt - b.joinedAt);
    let best: Unit[] | null = null,
      bestCost = Infinity;
    for (const mix of mixes.values()) {
      if (!mix[anchor.entries.length]) continue;
      const need = [...mix];
      need[anchor.entries.length]--;
      let left = need.reduce((s, n) => s + n, 0);
      const pick = [anchor];
      const users = new Set(anchor.entries.map((e) => e.userId));
      let cost = 0;
      for (const u of near) {
        if (!left) break;
        const size = u.entries.length;
        if (!need[size] || u.entries.some((e) => users.has(e.userId))) continue;
        // gegenseitig im Fenster mit allen bisher Gewählten
        if (!pick.every((g) => Math.abs(g.mmr - u.mmr) <= Math.min(windowFor(g, now, o), windowFor(u, now, o)))) continue;
        pick.push(u);
        for (const e of u.entries) users.add(e.userId);
        need[size]--;
        left--;
        cost += Math.abs(u.mmr - anchor.mmr) * size;
      }
      if (left || cost >= bestCost) continue;
      best = pick;
      bestCost = cost;
    }
    if (!best) continue;
    for (const u of best) used.add(u);
    out.push(teamsOf(best, o.teamSize));
  }
  return out;
}

/** Teilt Einzelspieler auf zwei Teams auf */
export function makeTeams(group: QueueEntry[]): Proposal {
  return teamsOf(unitsOf(group, group.length), group.length / 2);
}

/** Beste Aufteilung ganzer Einheiten auf zwei Teams zu je `size` Spielern (höchstens 2⁹ Möglichkeiten) */
export function teamsOf(units: Unit[], size: number): Proposal {
  const sum = (u: Unit) => u.entries.reduce((s, e) => s + e.mmr, 0) + GROUP_EDGE * (u.entries.length - 1) * u.entries.length;
  const total = units.reduce((s, u) => s + sum(u), 0);
  let best = 0,
    bestDiff = Infinity;
  // Einheit 0 steht immer in Team 1 (die gespiegelte Aufteilung ist dieselbe)
  for (let mask = 1; mask < 1 << units.length; mask += 2) {
    let n = 0,
      s = 0;
    for (let i = 0; i < units.length; i++)
      if (mask & (1 << i)) {
        n += units[i].entries.length;
        s += sum(units[i]);
      }
    if (n !== size) continue;
    const diff = Math.abs(2 * s - total);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = mask;
    }
  }
  const t1 = units.filter((_, i) => best & (1 << i)).flatMap((u) => u.entries);
  const t2 = units.filter((_, i) => !(best & (1 << i))).flatMap((u) => u.entries);
  const teams: Record<string, 1 | 2> = {};
  for (const e of t1) teams[e.id] = 1;
  for (const e of t2) teams[e.id] = 2;
  const avg = (t: QueueEntry[]) => t.reduce((s, e) => s + e.mmr, 0) / Math.max(1, t.length);
  return { entries: [...t1, ...t2], teams, avg: [avg(t1), avg(t2)] };
}

/**
 * Schein für die gemeinsame Ranked-Suche: Der Gruppen-Raum stellt ihn aus, die Mitglieder treten damit einzeln der
 * Warteschlange bei. Er nennt die Konten, für die er gilt, damit sich niemand in eine fremde Gruppe setzen kann.
 */
export interface GroupTicket {
  id: string;
  users: Set<string>;
  createdAt: number;
  /** gesetzt vom Gruppen-Raum: Suche beenden (Text für die Wartenden) */
  cancelled?: string;
  /** Suche zu Ende (Match gefunden oder abgebrochen); mit Text, wenn die Gruppe den Grund erfahren soll */
  onEnd(text?: string): void;
}

/** Warum ein Konto gerade nicht Ranked suchen darf (null = darf) */
export async function rankedBlock(
  c: { store: { getPenalty(id: string): Promise<{ until: number; reason: string } | null> }; activeMatches: Map<string, { ranked: boolean }>; dodges: DodgeTracker },
  userId: string,
  guest: boolean,
): Promise<string | null> {
  // Missbrauchsschutz: Ranked nur mit registriertem Konto (keine Wegwerf-Gäste)
  if (guest) return 'Ranked erfordert ein registriertes Konto';
  const pen = await c.store.getPenalty(userId);
  if (pen && pen.until > Date.now()) return `Ranked-Sperre bis ${new Date(pen.until).toLocaleTimeString('de-DE')} (${pen.reason})`;
  if (c.activeMatches.get(userId)?.ranked) return 'Du hast noch ein laufendes Ranked-Match – bitte erneut verbinden';
  const dodge = c.dodges.until(userId);
  if (dodge > Date.now()) return `Matchmaking-Sperre (Match abgelehnt) noch ${Math.ceil((dodge - Date.now()) / 1000)} s`;
  return null;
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
