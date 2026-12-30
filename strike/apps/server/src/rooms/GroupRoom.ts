import { Room, type AuthContext, type Client, CloseCode, matchMaker } from '@colyseus/core';
import { randomInt } from 'node:crypto';
import { GROUP_MAX, rankFor, type GroupState } from '@strike/shared';
import { roomError } from '../errors';
import { getContext } from '../ctx';
import { rankedBlock, type GroupTicket } from '../matchmaking';
import { findMatch, openMode, reserve, type PlayWish } from '../play';
import type { AuthUser, ServerMeta } from './MatchRoom';

interface Member {
  /** Kennung innerhalb der Gruppe (Konto-IDs verlassen den Server nicht) */
  id: number;
  userId: string;
  name: string;
  guest: boolean;
  rank: string | null;
  client: Client | null;
  /** spielt gerade etwas ohne Server (Training, gegen Bots) */
  busy: boolean;
}

/** ohne I, L, O, 0, 1: beim Vorlesen verwechselt man die */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/**
 * Gruppe: bis zu fünf Freunde, die zusammen suchen und spielen. Beitritt über den Code (= Raum-ID) oder den Link damit.
 * Der Leiter startet; der Raum prüft alle, reserviert Plätze im selben Match und schickt jedem seine Reservierung bzw.
 * für Ranked einen Schein (GroupTicket), mit dem sich die Mitglieder gemeinsam in die Warteschlange stellen.
 */
export class GroupRoom extends Room {
  private members: Member[] = [];
  private leader = 0;
  private seq = 0;
  private ticket: GroupTicket | null = null;
  private starting = false;
  private lastState = '';
  private follow = false;

  override onUncaughtException(e: Error, method: string) {
    roomError(getContext().errors, 'gruppe', e, method);
  }

  override async onCreate() {
    do this.roomId = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    while ((await matchMaker.query({ roomId: this.roomId })).length);
    // etwas Luft, damit ein Mitglied nach dem Neuladen der Seite wieder hereinkommt; die Grenze prüft onAuth
    this.maxClients = GROUP_MAX + 3;
    this.setPatchRate(null);
    await this.setPrivate(true);
    this.clock.setInterval(() => void this.lookAhead(), 1000);
    const lead = (type: string, fn: (msg: any, me: Member) => unknown) =>
      this.onMessage(type, async (client, msg) => {
        const me = this.of(client);
        if (!me || !getContext().chatLimiter.take(`grp:${client.sessionId}`, 0.5)) return;
        if (me.id !== this.leader) return this.note(client, 'Das kann nur der Gruppenleiter');
        await fn(msg ?? {}, me);
      });
    lead('ranked', () => this.startRanked());
    lead('open', (m) => this.startOpen(m));
    lead('bring', (_m, me) => this.bring(me));
    lead('kick', (m, me) => {
      const t = this.members.find((x) => x.id === m.id);
      if (!t || t === me) return;
      this.remove(t, 'wurde aus der Gruppe entfernt');
      t.client?.send('kicked');
      t.client?.leave(CloseCode.CONSENTED);
    });
    lead('promote', (m) => {
      const t = this.members.find((x) => x.id === m.id && x.client);
      if (t) this.leader = t.id;
      this.push();
    });
    this.onMessage('busy', (client, m: { b?: unknown }) => {
      const me = this.of(client);
      if (me) me.busy = m?.b === true;
      this.push();
    });
    this.onMessage('stop', (client) => this.of(client) && this.stop());
    this.onMessage('follow', async (client) => {
      const me = this.of(client);
      if (me && getContext().chatLimiter.take(`grp:${client.sessionId}`, 0.5)) await this.followLead(me);
    });
  }

  override async onAuth(_client: Client, options: { token?: string }, context: AuthContext): Promise<Omit<Member, 'id' | 'client' | 'busy'>> {
    const c = getContext();
    const u = await c.auth.userFromToken(context.token ?? options?.token);
    if (!u) throw new Error('Nicht angemeldet');
    if (this.members.length >= GROUP_MAX && !this.members.some((m) => m.userId === u.id)) throw new Error(`Die Gruppe ist voll (${GROUP_MAX} Spieler)`);
    return { userId: u.id, name: u.name, guest: u.guest, rank: u.guest ? null : rankFor(u.mmr, u.rankedMatches) };
  }

  override onJoin(client: Client, _o: unknown, auth: Omit<Member, 'id' | 'client' | 'busy'>) {
    let m = this.members.find((x) => x.userId === auth.userId);
    if (m) {
      const old = m.client;
      Object.assign(m, auth, { client, busy: false });
      old?.leave(CloseCode.CONSENTED, 'In einem anderen Fenster geöffnet');
    } else {
      m = { ...auth, id: ++this.seq, client, busy: false };
      this.members.push(m);
      if (!this.leader) this.leader = m.id;
      this.stop(`${m.name} ist beigetreten`); // die Suche lief ohne das neue Mitglied
      this.tell(`${m.name} ist der Gruppe beigetreten`, m);
    }
    getContext().groups.set(m.userId, this.roomId);
    this.lastState = '';
    void this.lookAhead();
  }

  override onDrop(client: Client) {
    const m = this.of(client);
    if (!m) return;
    m.client = null;
    this.allowReconnection(client, getContext().groupReconnect).catch(() => {});
    this.push();
  }

  override onReconnect(client: Client) {
    // In der Zwischenzeit kann dasselbe Konto über ein neues Fenster beigetreten sein
    const m = this.members.find((x) => x.userId === (client.auth as Member).userId);
    if (!m || m.client) return void client.leave(CloseCode.CONSENTED, 'In einem anderen Fenster geöffnet');
    m.client = client;
    this.lastState = '';
    this.push();
  }

  override onLeave(client: Client) {
    const m = this.members.find((x) => x.userId === (client.auth as Member).userId);
    if (m && (!m.client || m.client === client)) this.remove(m, 'hat die Gruppe verlassen');
  }

  override onDispose() {
    this.stop();
    for (const m of this.members) this.away(m);
  }

  private away(m: Member) {
    const { groups } = getContext();
    if (groups.get(m.userId) === this.roomId) groups.delete(m.userId);
  }
  /** Grund, warum jemand nicht eingeladen werden kann (null = Platz ist da) */
  roomFor(userId: string): string | null {
    if (this.members.some((m) => m.userId === userId)) return 'Ihr seid schon in derselben Gruppe';
    return this.members.length >= GROUP_MAX ? `Die Gruppe ist voll (${GROUP_MAX} Spieler)` : null;
  }

  private of(client: Client) {
    return this.members.find((m) => m.client === client);
  }

  private remove(m: Member, why: string) {
    const i = this.members.indexOf(m);
    if (i < 0) return;
    this.members.splice(i, 1);
    this.away(m);
    this.stop(`${m.name} ${why}`);
    if (this.leader === m.id) this.leader = (this.members.find((x) => x.client) ?? this.members[0])?.id ?? 0;
    this.tell(`${m.name} ${why}`);
    this.push();
  }

  private note(client: Client | null, text: string) {
    client?.send('note', { text });
  }
  private tell(text: string, except?: Member) {
    for (const m of this.members) if (m !== except) this.note(m.client, text);
  }

  /** Stand an alle, nur wenn er sich geändert hat */
  private push() {
    const c = getContext();
    const base = {
      code: this.roomId,
      leader: this.leader,
      searching: !!this.ticket,
      ...(this.follow && { follow: true }),
      members: this.members.map((m) => ({ id: m.id, name: m.name, guest: m.guest, rank: m.rank, online: !!m.client, playing: m.busy || c.activeMatches.has(m.userId) })),
    };
    const key = JSON.stringify(base);
    if (key === this.lastState) return;
    this.lastState = key;
    for (const m of this.members) m.client?.send('group', { ...base, you: m.id } satisfies GroupState);
  }

  /** Grund, warum die Gruppe gerade nicht starten kann */
  private notReady(): string | null {
    const c = getContext();
    for (const m of this.members) {
      if (!m.client) return `${m.name} ist gerade nicht verbunden`;
      if (m.busy || c.activeMatches.has(m.userId)) return `${m.name} ist noch in einem Match`;
    }
    return null;
  }

  private stop(reason = 'Suche abgebrochen') {
    const t = this.ticket;
    if (!t) return;
    this.ticket = null;
    t.cancelled = reason;
    this.push();
  }

  private async startRanked() {
    if (this.ticket || this.starting) return;
    const c = getContext();
    this.starting = true;
    try {
      let why = this.notReady();
      if (!why && this.members.length > c.rankedTeamSize) why = `Für Ranked sind höchstens ${c.rankedTeamSize} Spieler je Team möglich`;
      for (const m of this.members) {
        if (why) break;
        const b = await rankedBlock(c, m.userId, m.guest);
        if (b) why = `${m.name}: ${b}`;
      }
      if (why) return this.tell(why);
      const users = new Set(this.members.map((m) => m.userId));
      const ticket: GroupTicket = {
        id: `g${randomInt(2 ** 40).toString(36)}`,
        users,
        createdAt: Date.now(),
        onEnd: (text) => {
          c.tickets.delete(ticket.id);
          if (this.ticket === ticket) this.ticket = null;
          if (text) this.tell(text);
          this.push();
        },
      };
      c.tickets.set(ticket.id, ticket);
      this.ticket = ticket;
      for (const m of this.members) m.client?.send('queue', { ticket: ticket.id });
      this.push();
    } finally {
      this.starting = false;
    }
  }

  /** Alles außer Ranked: ein Match mit genug Platz suchen, sonst ein neues öffnen */
  private async startOpen(o: PlayWish & { mode?: unknown }) {
    const mode = openMode(o.mode);
    if (!mode || this.starting || this.ticket) return;
    const why = this.notReady();
    if (why) return this.tell(why);
    this.starting = true;
    try {
      const all = [...this.members].sort((a, b) => +(b.id === this.leader) - +(a.id === this.leader));
      const room = await findMatch(mode, all.map((m) => m.userId), o);
      if (typeof room === 'string') return this.tell(room);
      await this.seat(room, all);
    } catch (e) {
      console.error('[gruppe] Start fehlgeschlagen', e);
      this.tell('Das Match konnte nicht gestartet werden');
    } finally {
      this.starting = false;
    }
  }

  /** Der Leiter ist selbst einem Server beigetreten: die übrigen folgen ihm */
  private async bring(me: Member) {
    const c = getContext();
    const at = c.activeMatches.get(me.userId);
    if (!at || at.ranked || this.starting) return;
    const rest = this.members.filter((m) => m !== me && m.client && !m.busy && !c.activeMatches.has(m.userId));
    if (!rest.length) return;
    this.starting = true;
    try {
      const [room] = await matchMaker.query({ roomId: at.roomId });
      if (!room) return;
      const free = room.maxClients - room.clients;
      if (free < rest.length) this.tell(`Auf dem Server ${free === 1 ? 'ist nur noch 1 Platz' : `sind nur noch ${free} Plätze`} frei`);
      await this.seat(room, rest.slice(0, Math.max(0, free)));
    } catch (e) {
      console.error('[gruppe] Nachholen fehlgeschlagen', e);
      this.tell('Die Gruppe konnte nicht nachkommen');
    } finally {
      this.starting = false;
    }
  }

  /** Match des Leiters, sofern ein weiteres Mitglied hineinpasst; geschlossene Runden stehen der Gruppe offen */
  private async leadMatch() {
    const at = getContext().activeMatches.get(this.members.find((m) => m.id === this.leader)?.userId ?? '');
    if (!at || at.ranked) return null;
    const [room] = await matchMaker.query({ roomId: at.roomId });
    const m = room?.metadata as ServerMeta | undefined;
    return room && m && room.clients < room.maxClients && m.humans < m.max ? room : null;
  }
  private async lookAhead() {
    const c = getContext();
    try {
      const alone = this.members.some((m) => m.id !== this.leader && m.client && !c.activeMatches.has(m.userId));
      this.follow = alone && !!(await this.leadMatch());
    } catch (e) {
      this.follow = false;
      console.error('[gruppe] Match des Leiters nicht lesbar', e);
    }
    this.push();
  }
  /** Ein Mitglied (etwa gerade erst eingeladen) stößt zum laufenden Match des Leiters */
  private async followLead(me: Member) {
    if (me.id === this.leader || getContext().activeMatches.has(me.userId)) return;
    const room = await this.leadMatch();
    if (!room) return this.note(me.client, 'Im Match des Leiters ist gerade kein Platz frei');
    await this.seat(room, [me]).catch((e: Error) => {
      console.error('[gruppe] Nachkommen fehlgeschlagen', e);
      this.note(me.client, 'Das Match ist gerade nicht erreichbar');
    });
  }

  private async seat(room: Parameters<typeof matchMaker.reserveSeatFor>[0], who: Member[]) {
    for (const m of who) {
      const auth: AuthUser = { userId: m.userId, name: m.name, guest: m.guest, group: { id: this.roomId, size: this.members.length, lead: m.id === this.leader } };
      const reservation = await reserve(room, auth);
      m.client?.send('match', { reservation });
    }
  }
}
