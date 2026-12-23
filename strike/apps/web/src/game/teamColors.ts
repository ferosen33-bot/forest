import type { RosterEntry } from '@strike/shared';

/** Feste Farbe je Mitspieler (Teamleiste, Karte, Markierung über dem Kopf), in der Reihenfolge der Spielernummern */
export const MATE_COLORS = ['#5fd0ff', '#ffd34d', '#7fe08a', '#ff9d5c', '#c9a2ff'] as const;

export function mateColor(roster: readonly Pick<RosterEntry, 'id' | 'team'>[], id: number): string | null {
  const me = roster.find((r) => r.id === id);
  if (!me || !me.team) return null;
  const n = roster.reduce((k, r) => k + (r.team === me.team && r.id < id ? 1 : 0), 0);
  return MATE_COLORS[n] ?? null;
}

/** Kürzel für die Teamleiste: „BOT Ion“ → IO, „Max Muster“ → MM, „lena“ → LE */
export function initials(name: string, bot: boolean) {
  const words = (bot ? name.replace(/^BOT\s+/i, '') : name).trim().split(/[\s_.-]+/).filter(Boolean);
  const two = words.length > 1 ? [...words[0]][0] + [...words[1]][0] : [...(words[0] ?? '?')].slice(0, 2).join('');
  return two.toUpperCase();
}
