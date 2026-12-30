import { matchMaker } from '@colyseus/core';
import { BOMB_MAPS, CREW, isSeatMode, SEATS, tierOpen, ZOMBIE_MAPS, type ModeId } from '@strike/shared';
import { getContext } from './ctx';
import type { AuthUser, ServerMeta } from './rooms/MatchRoom';

/** Offene Modi, für die der Server ein passendes Match sucht oder öffnet (allein oder als Gruppe) */
export type OpenModeId = Extract<ModeId, 'casual' | 'deathmatch' | 'armsrace' | 'zombie' | 'curfew' | 'shift'>;
const OPEN_MODES: OpenModeId[] = ['casual', 'deathmatch', 'armsrace', 'zombie', 'curfew', 'shift'];
export const openMode = (m: unknown) => OPEN_MODES.find((x) => x === m);

export interface PlayWish {
  mapId?: unknown;
  /** LETZTE SCHICHT: Schichtstufe */
  tier?: unknown;
  /** nur für die, die hier zusammen starten: nicht in der Serverliste, freie Plätze bleiben bei Bots */
  closed?: unknown;
}

type Listing = Awaited<ReturnType<typeof matchMaker.query>>[number];

/**
 * Match für `who` (die Ersten bestimmen: Leiter der Gruppe oder der Spieler selbst): eines mit genug Platz, sonst ein neues.
 * Gibt bei einem Hindernis den Grund als Text zurück.
 */
export async function findMatch(mode: OpenModeId, who: readonly string[], o: PlayWish): Promise<Listing | string> {
  const c = getContext(),
    n = who.length;
  const maps: readonly string[] = mode === 'zombie' ? ZOMBIE_MAPS : isSeatMode(mode) ? [] : BOMB_MAPS;
  const mapId = typeof o.mapId === 'string' && maps.includes(o.mapId) ? o.mapId : undefined;
  let tier: number | undefined;
  if (isSeatMode(mode) && n > SEATS[mode]) return `Hier passen höchstens ${SEATS[mode]} Spieler zusammen`;
  if (mode === 'shift') {
    // Mitkommen darf jeder; offen sein muss die Stufe nur für den, der sie wählt
    tier = Number.isInteger(o.tier) ? (o.tier as number) : 0;
    if (!tierOpen((await c.store.books(who[0])).shift, tier)) return 'Diese Schicht ist noch verschlossen – gewinne zuerst die davor';
  }
  const options = { ...(mapId && { mapId }), ...(tier !== undefined && { tier, secret: c.internalSecret }) };
  if (isSeatMode(mode) && o.closed === true) return matchMaker.createRoom(mode, { ...options, private: true });
  const rooms = (await matchMaker.query({ name: mode, private: false, locked: false }))
    .filter((r) => {
      const m = r.metadata as ServerMeta | undefined;
      if (!m || r.maxClients - r.clients < n || (mapId && m.mapId !== mapId)) return false;
      if (isSeatMode(mode)) return !!m.open && m.humans + n <= m.max && (m.fit ?? 0) >= Math.min(n, CREW[mode]) && (m.tier ?? 0) === (tier ?? 0);
      return mode === 'zombie' || Math.min(...m.teamHumans) + n <= 5; // zusammen in ein Team
    })
    .sort((a, b) => (b.metadata as ServerMeta).humans - (a.metadata as ServerMeta).humans);
  return rooms[0] ?? matchMaker.createRoom(mode, options);
}

export const reserve = (room: Listing, auth: AuthUser) => matchMaker.reserveSeatFor(room, {}, auth);
