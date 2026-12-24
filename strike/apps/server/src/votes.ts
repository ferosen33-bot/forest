import type { VoteKind, VoteState } from '@strike/shared';

/**
 * Abstimmungen im Match (rein rechnend, ohne Netzwerk). Je Team läuft höchstens eine.
 *
 * Rauswurf: Der Betroffene stimmt nicht mit. Ranked verlangt alle übrigen, sonst reicht die Mehrheit, nie aber weniger
 * als zwei Stimmen. Eine Gruppe allein kann keinen Fremden rauswerfen – vier Freunde könnten sonst jeden Fünften loswerden.
 * Aufgeben: alle aus dem Team. Auszeit: die Mehrheit.
 */
export interface Voter {
  pid: number;
  /** Gruppe, mit der dieser Spieler gekommen ist */
  group?: string;
}

export interface Vote {
  kind: VoteKind;
  by: { pid: number; name: string };
  target?: Voter & { name: string };
  ranked: boolean;
  voters: Voter[];
  yes: Set<number>;
  no: Set<number>;
  /** Ende (ms) */
  until: number;
}

export const VOTE_MS = 20_000;
const MIN_KICK = 2;

export function needed(v: Pick<Vote, 'kind' | 'ranked' | 'voters'>): number {
  const n = v.voters.length;
  const most = Math.floor(n / 2) + 1;
  if (v.kind === 'surrender') return n;
  if (v.kind === 'timeout') return most;
  return Math.max(MIN_KICK, v.ranked ? n : most);
}

/** Alle aus derselben Gruppe, der Betroffene aber nicht: eine Gruppe gegen einen Fremden */
export function gangUp(who: Voter[], target: Voter): boolean {
  const g = who[0]?.group;
  return !!g && g !== target.group && who.every((x) => x.group === g);
}

/** Grund, warum diese Abstimmung gar nicht erst beginnen kann */
export function voteBlocked(kind: VoteKind, ranked: boolean, voters: Voter[], target?: Voter): string | null {
  if (kind !== 'kick') return null;
  if (!target) return 'Diesen Spieler gibt es in deinem Team nicht';
  if (voters.length < needed({ kind, ranked, voters })) return 'Dafür seid ihr zu wenige: Ein Rauswurf braucht mindestens zwei Stimmen';
  if (gangUp(voters, target)) return 'Eine Gruppe allein kann niemanden rauswerfen';
  return null;
}

export function openVote(kind: VoteKind, by: Vote['by'], ranked: boolean, voters: Voter[], now: number, target?: Vote['target']): Vote {
  return { kind, by, target, ranked, voters, yes: new Set([by.pid]), no: new Set(), until: now + VOTE_MS };
}

/** true, wenn die Stimme zählt (stimmberechtigt und noch nicht abgegeben) */
export function castVote(v: Vote, pid: number, yes: boolean): boolean {
  if (!v.voters.some((x) => x.pid === pid) || v.yes.has(pid) || v.no.has(pid)) return false;
  (yes ? v.yes : v.no).add(pid);
  return true;
}

export function voteResult(v: Vote, now: number): 'passed' | 'failed' | null {
  const yes = v.voters.filter((x) => v.yes.has(x.pid));
  const open = v.voters.filter((x) => !v.yes.has(x.pid) && !v.no.has(x.pid));
  const need = needed(v);
  if (!v.voters.length) return 'failed';
  if (yes.length >= need && !(v.target && gangUp(yes, v.target))) return 'passed';
  if (yes.length + open.length < need || !open.length || now >= v.until) return 'failed';
  return null;
}

/** Was ein bestimmter Spieler von der Abstimmung sieht */
export function voteView(v: Vote, pid: number, now: number, result?: 'passed' | 'failed'): VoteState {
  return {
    kind: v.kind,
    by: v.by.name,
    ...(v.target && { target: v.target.name }),
    yes: v.yes.size,
    no: v.no.size,
    need: needed(v),
    left: Math.max(0, Math.ceil((v.until - now) / 1000)),
    can: !result && v.voters.some((x) => x.pid === pid) && !v.yes.has(pid) && !v.no.has(pid),
    ...(result && { result }),
  };
}
