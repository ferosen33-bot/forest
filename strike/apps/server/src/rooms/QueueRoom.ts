import { Room, type AuthContext, type Client, matchMaker } from '@colyseus/core';
import { BOMB_MAPS, isMapId, rankFor } from '@strike/shared';
import { roomError } from '../errors';
import { getContext } from '../ctx';
import { DEFAULT_MM, findMatches, rankedBlock, windowFor, type GroupTicket, type MatchmakingOptions, type Proposal, type QueueEntry } from '../matchmaking';
import type { RosterSeat } from './MatchRoom';

interface QAuth {
  userId: string;
  name: string;
  mmr: number;
  matches: number;
  ticket?: GroupTicket;
}

interface ReadyCheck {
  id: string;
  proposal: Proposal;
  accepted: Set<string>; // entry ids
  deadline: number;
  mapId: string;
}

/**
 * Ranked-Warteschlange. Ein einziger Raum hält alle Wartenden; alle 500 ms wird gematcht.
 * Ablauf: Queue → Match gefunden → Ready-Check (alle müssen annehmen) → Ranked-Raum + Sitzplatzreservierung.
 * Die angezeigten Zahlen (Wartende, Wartezeit, Suchfenster) sind echte Serverwerte.
 */
export class QueueRoom extends Room {
  private entries = new Map<string, QueueEntry>(); // sessionId → Eintrag
  private tickets = new Map<string, GroupTicket>(); // Gruppen in der Warteschlange
  private checks = new Map<string, ReadyCheck>();
  private inCheck = new Map<string, string>(); // sessionId → check id
  private mm: MatchmakingOptions = DEFAULT_MM;
  private seq = 0;

  override onUncaughtException(e: Error, method: string) {
    roomError(getContext().errors, 'warteschlange', e, method);
  }

  override onCreate() {
    const c = getContext();
    this.mm = { ...DEFAULT_MM, teamSize: c.rankedTeamSize };
    this.maxClients = 500;
    this.autoDispose = false;
    this.setPatchRate(null);
    this.clock.setInterval(() => void this.tick(), 500);
    this.onMessage('accept', (client) => this.respond(client, true));
    this.onMessage('decline', (client) => this.respond(client, false));
  }

  override async onAuth(_client: Client, options: { token?: string; ticket?: unknown }, context: AuthContext): Promise<QAuth> {
    const c = getContext();
    const u = await c.auth.userFromToken(context.token ?? options?.token);
    if (!u) throw new Error('Nicht angemeldet');
    const why = await rankedBlock(c, u.id, u.guest);
    if (why) throw new Error(why);
    for (const e of this.entries.values()) if (e.userId === u.id) throw new Error('Bereits in der Warteschlange');
    let ticket: GroupTicket | undefined;
    if (options?.ticket !== undefined) {
      ticket = c.tickets.get(String(options.ticket));
      if (!ticket || ticket.cancelled || !ticket.users.has(u.id)) throw new Error('Die Gruppensuche ist nicht mehr aktiv');
    }
    return { userId: u.id, name: u.name, mmr: u.mmr, matches: u.rankedMatches, ticket };
  }

  override onJoin(client: Client, _o: unknown, auth: QAuth) {
    const e: QueueEntry = { id: client.sessionId, userId: auth.userId, name: auth.name, mmr: auth.mmr, matches: auth.matches, joinedAt: Date.now() };
    if (auth.ticket) {
      e.group = auth.ticket.id;
      e.groupSize = auth.ticket.users.size;
      this.tickets.set(auth.ticket.id, auth.ticket);
    }
    this.entries.set(client.sessionId, e);
    client.send('queued', { rank: rankFor(auth.mmr, auth.matches), teamSize: this.mm.teamSize });
  }

  override onLeave(client: Client) {
    const e = this.entries.get(client.sessionId);
    if (!e) return;
    const cid = this.inCheck.get(client.sessionId);
    if (cid) this.failCheck(cid, new Set([client.sessionId]));
    else {
      this.entries.delete(client.sessionId);
      if (e.group) this.endGroup(e.group, `${e.name} hat die Suche abgebrochen`);
    }
  }

  /** Beendet die Suche einer ganzen Gruppe: Ohne ein Mitglied sucht auch der Rest nicht weiter. */
  private endGroup(id: string, text: string) {
    const t = this.tickets.get(id);
    this.tickets.delete(id);
    for (const e of [...this.entries.values()]) {
      if (e.group !== id) continue;
      this.entries.delete(e.id);
      const client = this.clients.get(e.id);
      client?.send('ready_failed', { you: false, out: true, error: text });
      client?.leave();
    }
    t?.onEnd(text);
  }

  private respond(client: Client, ok: boolean) {
    const cid = this.inCheck.get(client.sessionId);
    const chk = cid && this.checks.get(cid);
    if (!chk) return;
    if (!ok) {
      this.failCheck(chk.id, new Set([client.sessionId]));
      return;
    }
    chk.accepted.add(client.sessionId);
    for (const e of chk.proposal.entries) this.clients.get(e.id)?.send('ready_status', { accepted: chk.accepted.size, total: chk.proposal.entries.length });
    if (chk.accepted.size === chk.proposal.entries.length) void this.launch(chk);
  }

  private failCheck(cid: string, culprits: Set<string>) {
    const chk = this.checks.get(cid);
    if (!chk) return;
    this.checks.delete(cid);
    const c = getContext();
    for (const e of chk.proposal.entries) {
      this.inCheck.delete(e.id);
      const client = this.clients.get(e.id);
      if (culprits.has(e.id)) {
        const secs = c.dodges.dodge(e.userId);
        this.entries.delete(e.id);
        client?.send('ready_failed', { you: true, penaltySec: secs });
        client?.leave();
      } else {
        // zurück in die Queue, ursprüngliche Wartezeit bleibt erhalten
        client?.send('ready_failed', { you: false });
      }
    }
    for (const e of chk.proposal.entries) if (e.group && culprits.has(e.id)) this.endGroup(e.group, `${e.name} hat das Match nicht angenommen`);
  }

  private async launch(chk: ReadyCheck) {
    this.checks.delete(chk.id);
    const c = getContext();
    const roster: RosterSeat[] = chk.proposal.entries.map((e) => ({ userId: e.userId, name: e.name, team: chk.proposal.teams[e.id], mmr: e.mmr, matches: e.matches, group: e.group }));
    try {
      const room = await matchMaker.createRoom('ranked', { secret: c.internalSecret, roster, mapId: chk.mapId });
      for (const e of chk.proposal.entries) {
        const client = this.clients.get(e.id);
        this.inCheck.delete(e.id);
        this.entries.delete(e.id);
        if (!client) continue;
        const reservation = await matchMaker.reserveSeatFor(room, {}, { userId: e.userId, name: e.name, guest: false });
        client.send('match', { reservation, mapId: chk.mapId });
      }
      for (const id of new Set(chk.proposal.entries.map((e) => e.group))) {
        if (!id) continue;
        this.tickets.get(id)?.onEnd();
        this.tickets.delete(id);
      }
    } catch (err) {
      console.error('[queue] Ranked-Raum konnte nicht erstellt werden', err);
      for (const e of chk.proposal.entries) {
        this.inCheck.delete(e.id);
        this.clients.get(e.id)?.send('ready_failed', { you: false, error: 'Serverfehler beim Erstellen des Matches' });
      }
    }
  }

  private async tick() {
    const now = Date.now();
    const c = getContext();
    // abgelaufene Ready-Checks
    for (const chk of [...this.checks.values()]) {
      if (now < chk.deadline) continue;
      const culprits = new Set(chk.proposal.entries.filter((e) => !chk.accepted.has(e.id)).map((e) => e.id));
      this.failCheck(chk.id, culprits);
    }
    // Gruppen: vom Leiter beendet oder ein Mitglied kommt nicht nach
    for (const t of [...this.tickets.values()]) {
      const here = [...this.entries.values()].filter((e) => e.group === t.id);
      if (here.some((e) => this.inCheck.has(e.id))) continue;
      if (t.cancelled) this.endGroup(t.id, t.cancelled);
      else if (here.length < t.users.size && now - t.createdAt > 20_000) this.endGroup(t.id, 'Nicht alle aus der Gruppe sind in der Warteschlange angekommen');
    }
    const free = [...this.entries.values()].filter((e) => !this.inCheck.has(e.id));
    for (const proposal of findMatches(free, now, this.mm)) {
      const id = `rc${++this.seq}`;
      const mapId = BOMB_MAPS[Math.floor(Math.random() * BOMB_MAPS.length)];
      const chk: ReadyCheck = { id, proposal, accepted: new Set(), deadline: now + c.readyCheckSec * 1000, mapId: isMapId(mapId) ? mapId : BOMB_MAPS[0] };
      this.checks.set(id, chk);
      for (const e of proposal.entries) {
        this.inCheck.set(e.id, id);
        this.clients.get(e.id)?.send('ready_check', { timeout: c.readyCheckSec, total: proposal.entries.length, mapId: chk.mapId });
      }
    }
    // Status an alle Wartenden (echte Werte)
    const waiting = this.entries.size;
    for (const e of this.entries.values()) {
      if (this.inCheck.has(e.id)) continue;
      this.clients.get(e.id)?.send('status', { waiting, need: this.mm.teamSize * 2, waited: Math.round((now - e.joinedAt) / 1000), window: Math.round(windowFor(e, now, this.mm)) });
    }
  }
}
