import { CURFEW, NIGHTS } from './curfew';
import { CurfewMode } from './modes/CurfewMode';
import { ShiftMode } from './modes/ShiftMode';
import { SHIFT } from './shift';
import type { ModeId } from '../protocol';
import type { Simulation } from './Simulation';
import type { SimPlayer } from './types';

/**
 * Feste Plätze: In SPERRSTUNDE spielen immer zwölf, in LETZTE SCHICHT immer vier. Alle Plätze gehören zuerst Bots; ein
 * Mensch übernimmt einen davon mit allem, was der Bot gerade hat, und gibt ihn beim Gehen wieder ab. So startet jede Runde
 * sofort, auch allein, und niemand hinterlässt eine Lücke.
 */
export type SeatMode = 'curfew' | 'shift';
export const isSeatMode = (m: ModeId): m is SeatMode => m === 'curfew' || m === 'shift';
export const SEATS: Readonly<Record<SeatMode, number>> = { curfew: CURFEW.squads * CURFEW.squadSize, shift: SHIFT.crew };
/** So viele Freunde passen in einen Trupp bzw. eine Mannschaft */
export const CREW: Readonly<Record<SeatMode, number>> = { curfew: CURFEW.squadSize, shift: SHIFT.crew };

/** Alle freien Plätze mit Bots besetzen (sie heißen immer „BOT …“) */
export function fillSeats(sim: Simulation) {
  if (!isSeatMode(sim.opts.mode)) return;
  while (sim.players.size < SEATS[sim.opts.mode]) sim.addBot(1);
}

/** Zählt die Runde noch ganz, wenn jetzt jemand einsteigt? SPERRSTUNDE bis zum Stromausfall, LETZTE SCHICHT bis Welle 4 */
export function stillEarly({ mode }: Simulation) {
  return mode instanceof CurfewMode ? mode.stage <= 1 : mode instanceof ShiftMode && mode.st !== 'evac' && mode.st !== 'end' && mode.wave <= 4;
}
/** Nachtlage der nächsten Runde: nie zweimal dieselbe hintereinander */
export const nextNight = ({ mode }: Simulation) => (mode instanceof CurfewMode ? (mode.night + 1 + Math.floor(Math.random() * (NIGHTS.length - 1))) % NIGHTS.length : undefined);

const taken = (p: SimPlayer) => !p.bot || !!p.away;

/**
 * Bester freier Platz. `mates`: Spieler-IDs der eigenen Gruppe, die schon sitzen; `size`: wie viele die Gruppe insgesamt
 * hat; `together`: private Runde, in der alle zusammengehören. Fremde verteilen sich auf die Trupps, damit jeder Mensch
 * gegen Menschen spielt.
 */
export function freeSeat(sim: Simulation, o: { mates?: readonly number[]; size?: number; together?: boolean } = {}): SimPlayer | null {
  const all = [...sim.players.values()],
    free = all.filter((p) => !taken(p));
  if (!free.length) return null;
  const people = (squad: number) => all.filter((p) => (p.squad ?? 0) === squad && taken(p)).length,
    room = (squad: number) => free.filter((p) => (p.squad ?? 0) === squad).length,
    mates = new Set((o.mates ?? []).map((id) => sim.players.get(id)?.squad ?? 0)),
    size = o.size ?? 1;
  const score = (p: SimPlayer) => {
    const s = p.squad ?? 0;
    let v = p.safe ? 0 : !p.alive ? 1 : p.team === 2 ? 2 : 3;
    if (mates.has(s)) v += 1000;
    if (o.together) v += people(s) * 100;
    else if (!mates.size) {
      // Die Gruppe passt hier hinein; sonst dorthin, wo am meisten Platz ist
      v += (size > 1 ? Math.min(size, room(s)) * 100 : 0) - people(s) * 10;
    }
    return v;
  };
  return free.reduce((a, b) => (score(b) > score(a) ? b : a));
}
