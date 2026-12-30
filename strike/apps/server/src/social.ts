import { matchMaker, type Client } from '@colyseus/core';
import { rankFor, type FriendEntry, type SocialInvite, type SocialState } from '@strike/shared';
import { HttpError, RateLimiter } from './auth';
import type { ServerContext } from './ctx';
import type { LinkAct, Link } from './friends';
import type { GroupRoom } from './rooms/GroupRoom';
import type { ServerMeta } from './rooms/MatchRoom';
import type { User } from './store';

/** Was ein Freund gerade tut */
type Doing = Pick<FriendEntry, 'at' | 'ranked' | 'join'>;

/**
 * Freundesliste: wer online ist, was er spielt, Einladungen. Lebt im Hauptprozess; jede angemeldete Seite hält dafür eine
 * Verbindung zum Raum „social“. Den Status sehen nur bestätigte Freunde.
 */
export class Social {
  private readonly here = new Map<string, Set<Client>>();
  private readonly links = new Map<string, Link[]>();
  private readonly doing = new Map<string, string>();
  /** spielen etwas ohne Server (Training, gegen Bots) */
  private readonly busy = new Set<Client>();
  private readonly sent = new WeakMap<Client, string>();
  private readonly asks = new RateLimiter(10, 1 / 30);
  private readonly invites = new RateLimiter(3, 1 / 20);
  constructor(private readonly ctx: () => ServerContext) {}

  // ---- Verbindungen

  async enter(userId: string, client: Client) {
    const all = this.here.get(userId) ?? new Set();
    this.here.set(userId, all.add(client));
    await this.reload(userId);
    this.tick();
  }
  leave(userId: string, client: Client) {
    this.busy.delete(client);
    const all = this.here.get(userId);
    if (!all?.delete(client) || all.size) return;
    this.here.delete(userId);
    this.links.delete(userId);
    this.tick();
  }
  setBusy(client: Client, busy: boolean) {
    if (busy) this.busy.add(client);
    else this.busy.delete(client);
    this.tick();
  }
  /** Abgemeldet, Passwort geändert, Konto weg: Alle Fenster müssen sich neu ausweisen */
  kick(userId: string) {
    for (const c of [...(this.here.get(userId) ?? [])]) c.leave(4000, 'Bitte neu anmelden');
  }

  /** Liste eines Kontos neu aus der Datenbank holen, sofern es online ist */
  private async reload(userId: string) {
    if (!this.here.has(userId)) return;
    const rows = await this.ctx().store.links(userId);
    if (!this.here.has(userId)) return;
    this.links.set(userId, rows);
    this.push(userId);
  }
  /** Konto umbenannt oder gelöscht: Alle, die es in der Liste haben, bekommen den neuen Stand. Vor dem Löschen aufrufen und danach `done` */
  async around(userId: string) {
    const others = (await this.ctx().store.links(userId)).map((l) => l.userId);
    return { done: () => Promise.all([userId, ...others].map((u) => this.reload(u))) };
  }

  // ---- Status

  private look(userId: string, rooms: Map<string, { private?: boolean; locked?: boolean; clients: number; maxClients: number; metadata?: unknown }>): Doing | null {
    const all = this.here.get(userId);
    if (!all) return null;
    const at = this.ctx().activeMatches.get(userId);
    if (!at) return [...all].some((c) => this.busy.has(c)) ? { at: 'solo' } : {};
    if (at.ranked) return { at: at.mode, ranked: true };
    const r = rooms.get(at.roomId),
      m = r?.metadata as ServerMeta | undefined;
    const join = !!r && !!m && !r.private && !r.locked && r.clients < r.maxClients && m.humans < m.max;
    return { at: at.mode, ...(join && { join }) };
  }

  /** 1×/s und nach jeder Änderung: Wessen Status sich geändert hat, dessen Freunde bekommen den neuen Stand */
  tick() {
    const c = this.ctx(),
      wanted = new Set<string>();
    for (const u of this.here.keys()) {
      const at = c.activeMatches.get(u);
      if (at && !at.ranked) wanted.add(at.roomId);
    }
    void (async () => {
      const rooms = new Map<string, any>();
      if (wanted.size) for (const r of await matchMaker.query({})) if (wanted.has(r.roomId)) rooms.set(r.roomId, r);
      const dirty = new Set<string>(),
        played = new Set<string>();
      for (const u of new Set([...this.here.keys(), ...this.doing.keys()])) {
        const now = this.look(u, rooms),
          key = now && JSON.stringify(now);
        const was = this.doing.get(u);
        if ((key ?? undefined) === was) continue;
        // Ein Ranked-Match ist vorbei: Der Rang kann sich geändert haben
        if (was?.includes('"ranked"') && !now?.ranked) played.add(u);
        if (key) this.doing.set(u, key);
        else this.doing.delete(u);
        dirty.add(u);
      }
      for (const [u, ls] of dirty.size ? this.links : []) {
        const changed = ls.filter((l) => l.state === 'friend' && dirty.has(l.userId));
        if (changed.some((l) => played.has(l.userId))) await this.reload(u);
        else if (changed.length) this.push(u);
      }
    })().catch((e) => console.error('[freunde] Status konnte nicht ermittelt werden', e));
  }

  private entries(ls: readonly Link[]): FriendEntry[] {
    return ls.map((l) => {
      const now = l.state === 'friend' ? this.doing.get(l.userId) : undefined;
      return { id: l.id, name: l.name, state: l.state, ...(l.state === 'friend' && { rank: rankFor(l.mmr, l.rankedMatches) }), ...(now && { online: true, ...(JSON.parse(now) as Doing) }) };
    });
  }
  private push(userId: string) {
    const ls = this.links.get(userId);
    if (!ls) return;
    const state: SocialState = { friends: this.entries(ls) },
      key = JSON.stringify(state);
    for (const c of this.here.get(userId) ?? []) {
      if (this.sent.get(c) === key) continue;
      this.sent.set(c, key);
      c.send('friends', state);
    }
  }
  async state(userId: string): Promise<SocialState> {
    return { friends: this.entries(this.links.get(userId) ?? (await this.ctx().store.links(userId))) };
  }

  // ---- Handeln

  /** Gastkonten verschwinden nach einer Weile von selbst und haben deshalb keine Liste */
  private member(u: User) {
    if (u.guest) throw new HttpError(403, 'Für die Freundesliste brauchst du ein Konto mit Passwort');
  }
  async ask(u: User, name: unknown) {
    this.member(u);
    if (typeof name !== 'string' || !name.trim() || name.length > 40) throw new HttpError(400, 'Gib den Namen deines Freundes ein');
    if (!this.asks.take(u.id)) throw new HttpError(429, 'Zu viele Anfragen – bitte kurz warten');
    const other = await this.ctx().store.userByName(name.trim());
    if (!other) throw new HttpError(404, 'Kein Konto mit diesem Namen');
    if (other.id === u.id) throw new HttpError(400, 'Das bist du selbst');
    if (other.guest) throw new HttpError(409, 'Gäste haben keine Freundesliste – lade sie über den Gruppencode ein');
    await this.relate(u, other.id, 'ask');
  }
  /** Zeile der eigenen Liste */
  async find(u: User, id: unknown) {
    const l = typeof id === 'string' ? (await this.ctx().store.links(u.id)).find((x) => x.id === id) : undefined;
    if (!l) throw new HttpError(404, 'Dieser Eintrag ist schon weg');
    return l;
  }
  async act(u: User, id: unknown, act: Exclude<LinkAct, 'ask'>) {
    this.member(u);
    await this.relate(u, (await this.find(u, id)).userId, act);
  }
  private async relate(u: User, other: string, act: LinkAct) {
    const r = await this.ctx().store.relate(u.id, other, act);
    if (r) throw new HttpError(409, r);
    await Promise.all([this.reload(u.id), this.reload(other)]);
  }

  /** In die eigene Gruppe einladen */
  async invite(u: User, id: unknown) {
    const l = await this.find(u, id),
      c = this.ctx(),
      code = c.groups.get(u.id);
    if (l.state !== 'friend') throw new HttpError(409, 'Ihr seid nicht befreundet');
    const to = this.here.get(l.userId);
    if (!to) throw new HttpError(409, `${l.name} ist gerade nicht online`);
    const room = code ? (matchMaker.getLocalRoomById(code) as unknown as GroupRoom | undefined) : undefined;
    const why = room ? room.roomFor(l.userId) : 'Erstelle zuerst eine Gruppe';
    if (why) throw new HttpError(409, why);
    if (!this.invites.take(`${u.id}:${l.userId}`)) throw new HttpError(429, `${l.name} hat deine Einladung schon bekommen`);
    const mode = c.activeMatches.get(u.id)?.mode;
    for (const x of to) x.send('invite', { name: u.name, code: code!, ...(mode && { mode }) } satisfies SocialInvite);
  }

  /** Raum, in dem ein Freund gerade spielt, sofern man dazustoßen darf */
  async matchOf(u: User, id: unknown) {
    const l = await this.find(u, id);
    if (l.state !== 'friend') throw new HttpError(409, 'Ihr seid nicht befreundet');
    const at = this.ctx().activeMatches.get(l.userId);
    if (!at) throw new HttpError(409, `${l.name} spielt gerade nicht`);
    const [room] = await matchMaker.query({ roomId: at.roomId });
    const now = this.look(l.userId, new Map(room ? [[room.roomId, room]] : []));
    if (!room || !now?.join) throw new HttpError(409, at.ranked ? 'In ein Ranked-Match kann man nicht dazustoßen' : room?.private ? 'Diese Runde ist geschlossen – lass dich in die Gruppe einladen' : 'Dort ist gerade kein Platz frei');
    return room;
  }

  prune() {
    this.asks.prune();
    this.invites.prune();
  }
}
