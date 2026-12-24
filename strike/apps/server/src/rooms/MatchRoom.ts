import { Room, type AuthContext, type Client, CloseCode } from '@colyseus/core';
import {
  BOMB_MAPS,
  BombMode,
  GAME,
  MSG,
  sanitizeSkins,
  RATING,
  Simulation,
  TICK_DT,
  ZOMBIE_MAPS,
  computeRatingChanges,

  isMapId,
  rankFor,
  REPORT_REASONS,
  type ReportReasonId,
  SOUND_RANGE,
  type VisibilityFilter,
  rankInfo,
  sanitizeCmd,
  type MatchResult,
  type ModeId,
  isFragMode,
  MODE_NAMES,
  type RosterEntry,
  type SimEvent,
  type SimPlayer,
  emptyCareer,
  newUnlocks,
  ownedFrame,
  ownedSkins,
  type Career,
  packEvents,
  RosterWriter,
  SnapWriter,
  type Team,
  placeName,
} from '@strike/shared';
import { AimMonitor } from '../anticheat';
import { iceServers, sanitizeSignal, voiceAllowed, voiceLimiter, voicePeersOf } from '../voice';
import { getContext } from '../ctx';
import { abandonPenaltySeconds } from '../matchmaking';
import type { SavedPlayer } from '../store';

export interface RosterSeat {
  userId: string;
  name: string;
  team: 1 | 2;
  mmr: number;
  matches: number;
}

export interface MatchRoomOptions {
  mapId?: string;
  serverName?: string;
  maxClients?: number;
  private?: boolean;
  botFill?: boolean;
  botSkill?: number;
  /** nur Ranked (vom Queue-Raum gesetzt) */
  secret?: string;
  roster?: RosterSeat[];
  token?: string;
  name?: string;
}

interface ClientData {
  pid: number;
  userId: string;
  /** Stand von socket.bytesWritten bei der letzten Nachricht des Clients */
  heardAt: number;
  /** Sendepause seit (ms): Der Client liest nicht mit. Endet mit seiner nächsten Nachricht (voller Stand in resync). */
  paused?: number;
  /** Zeitpunkt des Verbindungsabbruchs (ms); gelöscht, sobald der Client wieder da ist */
  droppedAt?: number;
  /** Info/Roster beim nächsten Snapshot (erneut) senden – z. B. nach Reconnect. */
  resyncAt?: number;
  /** zuletzt gesendete Sprachpartner (Änderungserkennung) */
  voiceKey?: string;
  /** Leitungsformat der Snapshots (merkt sich den zuletzt gesendeten Stand) */
  wire: SnapWriter;
  rosterWire: RosterWriter;
  /** Laufbahn aus der Datenbank; bis sie geladen ist, gelten nur freie Skins */
  career: Career;
  careerLoaded?: boolean;
  /** gewünschte Skins und gewünschter Emblem-Rahmen, unabhängig davon, ob sie freigeschaltet sind */
  wantSkins?: Record<string, string>;
  wantFrame?: unknown;
}

const OTHER_SESSION = 'Neue Verbindung desselben Kontos';

/** Bisher über den Socket gesendete Bytes (einschließlich noch wartender). Ohne Socket-Zugriff 0 → keine Sendepause. */
function bytesWritten(client: Client): number {
  return (client.ref as { _socket?: { bytesWritten?: number } } | undefined)?._socket?.bytesWritten ?? 0;
}

interface AuthUser {
  userId: string;
  name: string;
  guest: boolean;
}

export interface ServerMeta {
  name: string;
  mode: ModeId;
  mapId: string;
  humans: number;
  bots: number;
  max: number;
  phase: string;
  score: [number, number];
  ranked: boolean;
  version: string;
}

/** Ereignisse, die nur der betroffene Spieler (bzw. dessen Team) sehen darf. */
export function eventVisibleTo(e: SimEvent, me: SimPlayer | undefined, players: Map<number, SimPlayer>, vis?: VisibilityFilter | null): boolean {
  switch (e.e) {
    case 'buy':
      return !!me && (e.p === me.id || players.get(e.p)?.team === me.team);
    case 'flash':
    case 'report':
      return !!me && e.p === me.id;
    case 'radio':
      return !!me && me.team !== 0 && players.get(e.p)?.team === me.team;
    case 'msg':
      if (e.kind === 'chat' && e.team) return !!me && (e as { teamId?: number }).teamId === me.team;
      return true;
    case 'snd': {
      // Geräusche gegnerischer Spieler (Schritte, Nachladen …) nur in Hörweite oder wenn der Gegner ohnehin übertragen wird
      if (!vis || !e.p || !me) return true;
      const src = players.get(e.p);
      if (!src || src.team === me.team || src.team === 0) return true;
      const range = SOUND_RANGE[e.s];
      if (!range) return true;
      if (vis.allows(me, src)) return true;
      const d = Math.hypot(me.move.pos.x - e.x, me.move.pos.y - e.y, me.move.pos.z - e.z);
      return d <= range * 1.4;
    }
    default:
      return true;
  }
}

/**
 * Autoritativer Match-Raum: kapselt eine Simulation (gleicher Code wie Offline-Modus und Tests).
 * Clients senden nur Eingaben (UserCmds) und Kaufwünsche; Bewegung, Treffer, Schaden, Munition,
 * Wirtschaft und Regeln entscheidet ausschließlich der Server.
 */
export class MatchRoom extends Room {
  protected modeId: ModeId = 'casual';
  /** Offenes 5 gegen 5 mit Bot-Auffüllung und freier Teamwahl (Unranked, Deathmatch, Wettrüsten) */
  private teams5 = false;
  protected ranked = false;
  sim!: Simulation;
  matchId = '';
  serverName = '';
  private acc = 0;
  private lastNow = 0;
  private roster: RosterSeat[] = [];
  private byUser = new Map<string, number>(); // userId → pid
  private clientsBy = new Map<string, ClientData>(); // sessionId → Daten
  private ended = false;
  private endedAt = 0;
  private createdAt = 0;
  private botFill = false;
  private targetPerTeam = 5;
  private rotationMaps: string[] = [];
  private privateRoom = false;
  private metaAt = 0;
  /** Aim-Analyse (nur Bombenmodi) und bereits abgegebene Meldungen „Melder:Ziel“ in diesem Match */
  private aim: AimMonitor | null = null;
  private reported = new Set<string>();
  private rosterAt = 0;
  private noShowChecked = false;
  private savedResult: MatchResult | null = null;
  /**
   * Plätze, die der Raum nach einem Abbruch selbst frei hält (userId → Ablauf). Nötig, wenn Colyseus die
   * Wiederverbindung ablehnt, siehe holdSeat.
   */
  private held = new Map<string, NodeJS.Timeout>();
  private closing = false;

  override async onCreate(options: MatchRoomOptions) {
    const c = getContext();
    this.createdAt = Date.now();
    if (this.ranked) {
      if (options.secret !== c.internalSecret || !options.roster?.length) throw new Error('Ranked-Räume werden nur vom Matchmaking erstellt');
      this.roster = options.roster;
    }
    let mapId = options.mapId && isMapId(options.mapId) ? options.mapId : '';
    this.teams5 = this.modeId === 'casual' || isFragMode(this.modeId);
    const allowed = this.modeId === 'zombie' ? ZOMBIE_MAPS : BOMB_MAPS;
    if (!allowed.includes(mapId as never)) mapId = allowed[Math.floor(Math.random() * allowed.length)];
    this.rotationMaps = [...allowed];
    this.matchId = `${this.modeId}-${this.roomId}-${Date.now().toString(36)}`;
    this.serverName = (typeof options.serverName === 'string' ? options.serverName : '').replace(/[^\p{L}\p{N} _\-.#!?'()]/gu, '').slice(0, 32).trim();
    if (!this.serverName) this.serverName = this.ranked ? 'Ranked Match' : this.modeId === 'casual' ? 'Unranked 5v5' : MODE_NAMES[this.modeId];
    this.privateRoom = !!options.private;
    this.botFill = (this.teams5 || this.modeId === 'zombie') && options.botFill !== false;
    this.targetPerTeam = this.ranked ? c.rankedTeamSize : 5;
    const defMax = this.ranked ? this.roster.length : this.modeId === 'zombie' ? 20 : 10;
    this.maxClients = Math.max(2, Math.min(this.modeId === 'zombie' ? 32 : 10, Math.floor(Number(options.maxClients) || defMax)));
    this.autoDispose = true;
    this.createSim(mapId, options.botSkill);
    if (this.privateRoom) await this.setPrivate(true);
    this.setPatchRate(null); // kein Schema-State: eigene Snapshots
    this.lastNow = performance.now();
    this.setSimulationInterval(() => this.loop(), 1000 / GAME.tickRate);
    this.registerMessages();
    await this.updateMeta(true);
  }

  private createSim(mapId: string, botSkill?: number) {
    this.sim = new Simulation({
      mode: this.modeId,
      mapId,
      ranked: this.ranked,
      seed: (Math.random() * 2 ** 31) | 0,
      expectedPlayers: this.ranked ? this.roster.length : undefined,
      botSkill: typeof botSkill === 'number' ? Math.max(0.1, Math.min(1, botSkill)) : 0.55,
      // Anti-Wallhack: Gegner nur übertragen, wenn sie sichtbar/hörbar sein können (Bombenmodi)
      visibilityFilter: process.env.VISIBILITY_FILTER !== '0',
    });
    this.sim.onMatchEnd = (w) => void this.handleMatchEnd(w);
    this.aim = this.sim.vis ? new AimMonitor(this.sim) : null;
    this.reported.clear();
    if (this.aim) {
      const aim = this.aim;
      this.sim.onPlayerHit = (a, v, r, k, w) => aim.onHit(a, v, r, k, w);
    }
    this.ended = false;
    this.savedResult = null;
    if (this.botFill) this.balanceBots();
  }

  // ------------------------------------------------------------------ Auth / Join

  override async onAuth(client: Client, options: MatchRoomOptions, context: AuthContext) {
    const c = getContext();
    let user: AuthUser | null = (client.auth as AuthUser) ?? null;
    if (!user) {
      const u = await c.auth.userFromToken(context.token ?? options?.token);
      if (!u) throw new Error('Nicht angemeldet');
      user = { userId: u.id, name: u.name, guest: u.guest };
    }
    if (this.ranked && !this.roster.some((r) => r.userId === user.userId)) throw new Error('Kein Platz in diesem Ranked-Match');
    if (!this.ranked && !this.byUser.has(user.userId)) {
      const humans = [...this.sim.players.values()].filter((p) => !p.bot && p.connected).length;
      if (humans >= this.maxClients) throw new Error('Server voll');
    }
    return user;
  }

  override onJoin(client: Client, _options: MatchRoomOptions, auth: AuthUser) {
    const c = getContext();
    // Doppelte Sitzung desselben Benutzers: alte Verbindung schließen
    for (const [sid, d] of this.clientsBy)
      if (d.userId === auth.userId) {
        this.clientsBy.delete(sid);
        this.clients.get(sid)?.leave(CloseCode.CONSENTED, OTHER_SESSION);
      }
    this.releaseSeat(auth.userId);
    let pid = this.byUser.get(auth.userId);
    let p = pid ? this.sim.players.get(pid) : undefined;
    if (p) {
      this.sim.setConnected(p.id, true);
    } else {
      const seat = this.roster.find((r) => r.userId === auth.userId);
      let team: Team | undefined = seat?.team;
      if (this.ranked && seat) {
        // Nach dem Seitenwechsel tauscht das Team – Startteam aus Roster nur vor Halbzeit
        const mode = this.sim.mode as BombMode;
        if (mode.sidesSwapped) team = seat.team === 1 ? 2 : 1;
      }
      if (!team && this.teams5) team = this.pickCasualTeam();
      if (team && this.botFill) this.removeBotFrom(team);
      p = this.sim.addPlayer({ name: auth.name, userId: auth.userId, team, rankLabel: seat ? rankFor(seat.mmr, seat.matches) : undefined });
      pid = p.id;
      this.byUser.set(auth.userId, pid);
      if (this.botFill) this.balanceBots();
    }
    const data: ClientData = { pid: p.id, userId: auth.userId, heardAt: bytesWritten(client), wire: new SnapWriter(), rosterWire: new RosterWriter(), career: emptyCareer() };
    this.clientsBy.set(client.sessionId, data);
    void this.loadCareer(data);
    c.activeMatches.set(auth.userId, { roomId: this.roomId, mode: this.modeId, ranked: this.ranked });
    this.sendInfo(client, p.id);
    client.send(MSG.ROSTER, data.rosterWire.write(this.sim.roster(p.team)));
    client.send(MSG.VOICE_CFG, { ice: iceServers() });
    this.syncVoice();
    void this.updateMeta(true);
  }

  /** Skins und Rahmen des Spielers setzen – nur, was laut Laufbahn freigeschaltet ist */
  private applyLook(d: ClientData) {
    const p = this.sim.players.get(d.pid);
    if (!p) return;
    p.skins = ownedSkins(d.wantSkins ?? {}, d.career);
    p.frame = ownedFrame(d.wantFrame, d.career);
  }
  /** Lädt die Laufbahn neu und liefert, was seit dem letzten Stand dazugekommen ist */
  private async loadCareer(d: ClientData): Promise<string[]> {
    try {
      const next = await getContext().store.career(d.userId);
      const fresh = d.careerLoaded ? newUnlocks(d.career, next) : [];
      d.career = next;
      d.careerLoaded = true;
      this.applyLook(d);
      return fresh;
    } catch (e) {
      console.error('[match] Laufbahn konnte nicht geladen werden', e);
      return [];
    }
  }

  /** Sendet jedem Client die erlaubten Sprachpartner, sobald sich die Menge ändert (Teamwechsel, Infektion, Verbindung). */
  private syncVoice() {
    const all = [...this.sim.players.values()];
    for (const client of this.clients) {
      const d = this.clientsBy.get(client.sessionId);
      if (!d) continue;
      const peers = voicePeersOf(this.sim.players.get(d.pid), all);
      const key = peers.join(',');
      if (key === d.voiceKey) continue;
      d.voiceKey = key;
      client.send(MSG.VOICE_PEERS, peers);
    }
  }

  private clientForPid(pid: number): Client | undefined {
    for (const client of this.clients) if (this.clientsBy.get(client.sessionId)?.pid === pid) return client;
    return undefined;
  }

  private sendInfo(client: Client, pid: number) {
    client.send(MSG.INFO, { ...this.sim.matchInfo(pid, this.matchId), serverName: this.serverName, roomId: this.roomId });
  }

  override async onDrop(client: Client) {
    const d = this.clientsBy.get(client.sessionId);
    if (!d) return;
    this.sim.setConnected(d.pid, false);
    if (this.ended) return;
    d.droppedAt = Date.now();
    // Abgelehnt wird, wer den Beitritt noch nicht bestätigt hatte; ebenso endet das Fenster mit einer Ablehnung.
    // Beides landet in onLeave, das anhand von droppedAt unterscheidet.
    this.allowReconnection(client, this.reconnectWindow()).catch(() => {});
  }

  /** Dauer des Wiederverbindungsfensters in Sekunden */
  private reconnectWindow() {
    const c = getContext();
    return this.ranked ? c.reconnectRanked : c.reconnectCasual;
  }

  override onReconnect(client: Client) {
    const d = this.clientsBy.get(client.sessionId);
    if (!d) {
      // Dasselbe Konto spielt inzwischen über eine neuere Verbindung weiter (z. B. zweiter Tab)
      client.leave(CloseCode.CONSENTED, OTHER_SESSION);
      return;
    }
    d.droppedAt = undefined;
    d.heardAt = bytesWritten(client);
    d.paused = undefined;
    this.sim.setConnected(d.pid, true);
    d.wire.reset();
    d.rosterWire.reset();
    // INFO/Roster schickt der Server auf Anfrage (MSG.RESYNC), sobald der Client den Reconnect abgeschlossen hat –
    // während des Handshakes gesendete Nachrichten können verloren gehen.
  }

  override async onLeave(client: Client, code?: number) {
    const d = this.clientsBy.get(client.sessionId);
    if (!d) return;
    this.clientsBy.delete(client.sessionId);
    // Benutzer hat schon eine neuere Sitzung → nichts tun
    if ([...this.clientsBy.values()].some((x) => x.userId === d.userId)) return;
    this.sim.setConnected(d.pid, false);
    const left = (d.droppedAt ?? Date.now()) + this.reconnectWindow() * 1000 - Date.now();
    if (code === CloseCode.CONSENTED || this.ended || this.closing || left < 250) await this.playerGone(d);
    else this.holdSeat(d, left);
  }

  /**
   * Colyseus lässt nur wiederverbinden, wer seinen Beitritt bestätigt hat. Reißt die Leitung genau beim (Wieder-)Verbinden
   * ab – typisch für einen Rechner, der beim Laden stockt –, ist die Sitzung sofort zu Ende, obwohl das Fenster noch läuft.
   * Dann hält der Raum den Platz selbst: Der Client tritt per Raum-ID neu bei, und onJoin gibt ihm seinen Spieler zurück.
   */
  private holdSeat(d: ClientData, ms: number) {
    this.releaseSeat(d.userId);
    this.held.set(
      d.userId,
      setTimeout(() => {
        this.held.delete(d.userId);
        void this.playerGone(d).finally(() => (this.autoDispose = !this.held.size));
      }, ms),
    );
    this.autoDispose = false; // sonst schließt der Raum sofort, wenn sonst niemand da ist
    void this.updateMeta(true);
  }

  /** Laufendes Match vergessen – außer der Spieler ist inzwischen in einem anderen Raum */
  private forgetMatch(userId: string) {
    const all = getContext().activeMatches;
    if (all.get(userId)?.roomId === this.roomId) all.delete(userId);
  }

  private releaseSeat(userId: string) {
    clearTimeout(this.held.get(userId));
    if (this.held.delete(userId) && !this.held.size) this.autoDispose = true;
  }

  override disconnect(closeCode?: number) {
    this.closing = true;
    return super.disconnect(closeCode);
  }

  /** Endgültig weg: bewusst verlassen oder Fenster abgelaufen */
  private async playerGone(d: ClientData) {
    const p = this.sim.players.get(d.pid);
    if (this.ranked) {
      if (!this.ended && p && !p.abandoned) {
        // Endgültig verlassen (bewusst oder Reconnect-Fenster abgelaufen) ⇒ Abbruch
        p.abandoned = true;
        await this.penalize(d.userId, 'Ranked-Match verlassen');
        this.checkForfeit();
      }
      // Der Spieler bleibt im Match (Statistik/Ergebnis); Rückkehr ist bis Matchende möglich.
    } else {
      if (p) this.sim.removePlayer(p.id);
      this.byUser.delete(d.userId);
      this.forgetMatch(d.userId);
      if (this.botFill && !this.ended) this.balanceBots();
    }
    void this.updateMeta(true);
  }

  private async penalize(userId: string, reason: string) {
    const c = getContext();
    try {
      await c.store.recordAbandon(userId);
      const prev = await c.store.getPenalty(userId);
      const secs = abandonPenaltySeconds((prev?.count ?? 0) + 1);
      await c.store.setPenalty(userId, Date.now() + secs * 1000, reason);
    } catch (e) {
      console.error('[match] Strafe konnte nicht gespeichert werden', e);
    }
  }

  /** Ranked: Hat ein Team keine verbundenen Menschen mehr (alle abgebrochen), verliert es. */
  private checkForfeit() {
    if (this.ended || !(this.sim.mode instanceof BombMode)) return;
    const active = (t: Team) => [...this.sim.players.values()].some((p) => p.team === t && !p.bot && !p.abandoned);
    const a1 = active(1),
      a2 = active(2);
    if (!a1 && !a2) {
      this.sim.mode.forfeit(1, 'Alle Spieler haben das Match verlassen');
    } else if (!a1) this.sim.mode.forfeit(1);
    else if (!a2) this.sim.mode.forfeit(2);
  }

  // ------------------------------------------------------------------ Bots (nur Unranked/ZE, klar als BOT gekennzeichnet)

  private pickCasualTeam(): 1 | 2 {
    const humans = (t: Team) => [...this.sim.players.values()].filter((p) => p.team === t && !p.bot).length;
    return humans(1) <= humans(2) ? 1 : 2;
  }

  private removeBotFrom(team: Team) {
    const bots = [...this.sim.players.values()].filter((p) => p.bot && p.team === team);
    if (!bots.length) return;
    const dead = bots.find((b) => !b.alive) ?? bots[bots.length - 1];
    this.sim.removePlayer(dead.id);
  }

  private balanceBots() {
    if (this.teams5) {
      for (const t of [1, 2] as const) {
        const list = [...this.sim.players.values()].filter((p) => p.team === t);
        const humans = list.filter((p) => !p.bot).length;
        const bots = list.filter((p) => p.bot);
        const want = Math.max(0, this.targetPerTeam - humans);
        for (let i = bots.length; i < want; i++) this.sim.addBot(t);
        for (let i = want; i < bots.length; i++) this.sim.removePlayer(bots[i].id);
      }
    } else if (this.modeId === 'zombie') {
      // ZE: mindestens 8 Teilnehmer, damit die Horde-Dynamik funktioniert; Bots sind als BOT markiert.
      const humans = [...this.sim.players.values()].filter((p) => !p.bot).length;
      const bots = [...this.sim.players.values()].filter((p) => p.bot);
      const want = Math.max(0, Math.min(8, this.maxClients) - humans);
      for (let i = bots.length; i < want; i++) this.sim.addBot(this.sim.autoTeam());
      for (let i = want; i < bots.length; i++) this.sim.removePlayer(bots[i].id);
    }
  }

  // ------------------------------------------------------------------ Nachrichten

  private registerMessages() {
    const c = getContext();
    this.onMessage(MSG.ALIVE, (client) => void this.heard(client));
    this.onMessage(MSG.CMD, (client, msg: unknown) => {
      const d = this.heard(client);
      if (!d || !Array.isArray(msg) || msg.length > 8) return;
      for (const raw of msg) {
        const cmd = sanitizeCmd(raw);
        if (cmd) this.sim.queueCmd(d.pid, cmd);
      }
    });
    this.onMessage(MSG.BUY, (client, msg: { item?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || typeof msg?.item !== 'string' || msg.item.length > 16) return;
      if (!c.chatLimiter.take(`buy:${client.sessionId}`, 0.25)) return;
      this.sim.buy(d.pid, msg.item);
    });
    this.onMessage(MSG.SKINS, (client, msg: unknown) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !c.chatLimiter.take(`skins:${client.sessionId}`, 0.25)) return;
      d.wantSkins = sanitizeSkins(msg);
      this.applyLook(d);
    });
    this.onMessage(MSG.FRAME, (client, msg: { id?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !c.chatLimiter.take(`frame:${client.sessionId}`, 0.25)) return;
      d.wantFrame = msg?.id;
      this.applyLook(d);
    });
    this.onMessage(MSG.TEAM, (client, msg: { team?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !this.teams5) return;
      const team = msg?.team === 1 || msg?.team === 2 ? msg.team : null;
      const p = this.sim.players.get(d.pid);
      if (!team || !p || p.team === team) return;
      const humans = (t: Team) => [...this.sim.players.values()].filter((x) => x.team === t && !x.bot).length;
      if (humans(team) >= this.targetPerTeam) {
        client.send(MSG.EVENTS, packEvents([{ e: 'msg', text: 'Team ist voll', kind: 'warn' }]));
        return;
      }
      if (p.alive) this.sim.killPlayer(p, null, 'teamwechsel', false, false, true);
      p.team = team;
      p.hasBomb = false;
      this.balanceBots();
      this.sim.msg(`${p.name} wechselt das Team`);
    });
    this.onMessage(MSG.ORDER, (client, msg: { id?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || typeof msg?.id !== 'string' || msg.id.length > 8) return;
      if (!c.chatLimiter.take(`order:${client.sessionId}`, 0.25)) return;
      const err = this.sim.order(d.pid, msg.id);
      if (err) client.send(MSG.EVENTS, packEvents([{ e: 'msg', text: err, kind: 'warn' }]));
    });
    this.onMessage(MSG.CHAT, (client, msg: { text?: unknown; team?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      const p = d && this.sim.players.get(d.pid);
      if (!p || typeof msg?.text !== 'string') return;
      if (!c.chatLimiter.take(`chat:${d.userId}`)) {
        client.send(MSG.EVENTS, packEvents([{ e: 'msg', text: 'Chat: zu viele Nachrichten', kind: 'warn' }]));
        return;
      }
      // Steuerzeichen entfernen, Länge begrenzen. Darstellung im Client ausschließlich als Text (kein HTML).
      const text = msg.text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
      if (!text) return;
      const ev = { e: 'msg', text, kind: 'chat', from: p.name, team: !!msg.team, teamId: p.team, ...(!!msg.team && p.alive && { at: placeName(this.sim.map, p.move.pos) }) } as SimEvent;
      this.sim.events.push(ev);
    });
    this.onMessage(MSG.REPORT, (client, msg: { target?: unknown; reason?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      const reply = (text: string, kind: 'info' | 'warn' = 'info') => client.send(MSG.EVENTS, packEvents([{ e: 'msg', text, kind }]));
      if (!d) return;
      const reason = typeof msg?.reason === 'string' && msg.reason in REPORT_REASONS ? (msg.reason as ReportReasonId) : null;
      const target = typeof msg?.target === 'number' ? this.sim.players.get(msg.target) : undefined;
      if (!reason || !target) return reply('Meldung ungültig', 'warn');
      if (target.id === d.pid) return reply('Du kannst dich nicht selbst melden', 'warn');
      if (target.bot) return reply('Bots können nicht gemeldet werden – sie sind computergesteuert', 'warn');
      if (!c.chatLimiter.take(`report:${d.userId}`, 1)) return reply('Zu viele Meldungen – bitte kurz warten', 'warn');
      const key = `${d.userId}:${target.userId ?? target.id}`;
      if (this.reported.has(key)) return reply(`${target.name} wurde von dir in diesem Match bereits gemeldet`);
      this.reported.add(key);
      const metrics = reason === 'aim' || reason === 'wall' ? (this.aim?.report(target.id) ?? null) : null;
      void c.store
        .saveReport({ matchId: this.matchId, reporterId: d.userId, targetId: target.userId ?? null, targetName: target.name, reason, auto: false, metrics, at: Date.now() })
        .then(() => reply(`Danke – ${target.name} wurde gemeldet (${REPORT_REASONS[reason]}). Meldungen werden manuell geprüft.`))
        .catch((e) => {
          this.reported.delete(key);
          console.error('[report] konnte nicht gespeichert werden', e);
          reply('Meldung konnte nicht gespeichert werden', 'warn');
        });
    });
    this.onMessage(MSG.RESYNC, (client) => {
      const d = this.heard(client);
      if (d) this.resync(client, d);
    });
    this.onMessage(MSG.VOICE_SIGNAL, (client, msg: { to?: unknown; d?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !voiceLimiter.take(`${this.roomId}:${client.sessionId}`)) return;
      const sig = sanitizeSignal(msg?.d);
      const to = typeof msg?.to === 'number' ? msg.to : -1;
      if (!sig) return;
      const me = this.sim.players.get(d.pid);
      const other = this.sim.players.get(to);
      // Abbau („bye“) darf immer zugestellt werden, Aufbau nur zwischen Teammitgliedern
      if (sig.t !== 'bye' ? !voiceAllowed(me, other) : !other) return;
      this.clientForPid(to)?.send(MSG.VOICE_SIGNAL, { from: d.pid, d: sig });
    });
    this.onMessage(MSG.PING, (client, msg: { t?: unknown; rtt?: unknown }) => {
      const d = this.heard(client);
      if (!d) return;
      const p = this.sim.players.get(d.pid);
      if (p && typeof msg?.rtt === 'number' && Number.isFinite(msg.rtt)) p.ping = Math.max(0, Math.min(999, Math.round(msg.rtt)));
      client.send(MSG.PONG, { t: typeof msg?.t === 'number' ? msg.t : 0, st: this.sim.tick + this.acc / TICK_DT });
    });
  }

  /** Jede Nachricht des Clients beweist, dass er mitliest; nach einer Sendepause bekommt er zuerst den vollen Stand. */
  private heard(client: Client): ClientData | undefined {
    const d = this.clientsBy.get(client.sessionId);
    if (!d) return undefined;
    d.heardAt = bytesWritten(client);
    if (d.paused) {
      d.paused = undefined;
      this.resync(client, d);
    }
    return d;
  }

  /** Pausiert die laufenden Daten, solange zu viel ungelesen beim Client liegt. */
  private listening(client: Client, d: ClientData): boolean {
    const c = getContext();
    if (!d.paused) {
      if (bytesWritten(client) - d.heardAt <= c.unreadMax) return true;
      d.paused = Date.now();
    } else if (Date.now() - d.paused > c.stallMax * 1000) {
      // Der Browser beantwortet Pings auch für eine Seite, die nie mehr zurückkommt. Irgendwann ist der Platz frei.
      client.leave(CloseCode.MAY_TRY_RECONNECT, 'Seite reagiert nicht');
    }
    return false;
  }

  private resync(client: Client, d: ClientData) {
    const now = Date.now();
    if (now - (d.resyncAt ?? 0) < 1000) return; // höchstens 1×/s
    d.resyncAt = now;
    d.wire.reset();
    d.rosterWire.reset();
    this.sendInfo(client, d.pid);
    client.send(MSG.ROSTER, d.rosterWire.write(this.sim.roster(this.sim.players.get(d.pid)?.team ?? 0)));
    client.send(MSG.VOICE_CFG, { ice: iceServers() });
    d.voiceKey = undefined;
    this.syncVoice();
  }

  // ------------------------------------------------------------------ Hauptschleife

  private loop() {
    const now = performance.now();
    this.acc += Math.min(0.25, (now - this.lastNow) / 1000);
    this.lastNow = now;
    let steps = 0;
    const metrics = getContext().metrics;
    while (this.acc >= TICK_DT && steps < 8) {
      const t0 = performance.now();
      this.sim.step();
      this.aim?.sample();
      this.acc -= TICK_DT;
      steps++;
      if (this.sim.tick % GAME.snapshotEvery === 0) this.sendSnapshots();
      if (this.sim.tick % 8 === 0) this.syncVoice();
      metrics.record(this.roomId, this.modeId, this.sim.map.id, performance.now() - t0);
    }
    if (steps >= 8) this.acc = 0; // Server überlastet: nicht unendlich aufholen
    const wall = Date.now();
    if (wall - this.rosterAt > 1000) {
      this.rosterAt = wall;
      const byTeam = new Map<Team, RosterEntry[]>();
      for (const client of this.clients) {
        const d = this.clientsBy.get(client.sessionId);
        if (!d || !this.listening(client, d)) continue;
        const team: Team = this.sim.players.get(d.pid)?.team ?? 0;
        let r = byTeam.get(team);
        if (!r) byTeam.set(team, (r = this.sim.roster(team)));
        const w = d.rosterWire.write(r);
        if (w) client.send(MSG.ROSTER, w);
      }
    }
    if (wall - this.metaAt > 2000) void this.updateMeta();
    if (this.ranked && !this.noShowChecked && wall - this.createdAt > getContext().noShowSec * 1000) void this.checkNoShows();
    if (this.ended && wall - this.endedAt > (this.modeId === 'zombie' ? 15000 : 25000)) {
      if (this.modeId === 'zombie' && this.clients.length > 0) this.rotateMap();
      else void this.disconnect();
    }
  }

  private sendSnapshots() {
    const events = this.sim.takeEvents();
    const shared = this.sim.sharedSnapshot();
    for (const client of this.clients) {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !this.listening(client, d)) continue;
      const me = this.sim.players.get(d.pid);
      if (events.length) {
        const mine = events.filter((e) => eventVisibleTo(e, me, this.sim.players, this.sim.vis));
        if (mine.length) client.send(MSG.EVENTS, packEvents(mine));
      }
      client.send(MSG.SNAP, d.wire.write(this.sim.snapshotFor(d.pid, shared)));
    }
  }

  private async checkNoShows() {
    this.noShowChecked = true;
    for (const seat of this.roster) {
      if (this.byUser.has(seat.userId)) continue;
      // Platzhalter für nicht erschienene Spieler, damit Ergebnis & Strafe sauber erfasst werden
      const p = this.sim.addPlayer({ name: seat.name, userId: seat.userId, team: seat.team });
      this.sim.setConnected(p.id, false);
      p.abandoned = true;
      this.byUser.set(seat.userId, p.id);
      await this.penalize(seat.userId, 'Ranked-Match nicht angetreten');
    }
    this.checkForfeit();
  }

  private async updateMeta(force = false) {
    if (!force && Date.now() - this.metaAt < 2000) return;
    this.metaAt = Date.now();
    const ps = [...this.sim.players.values()];
    const r = this.sim.mode.roundInfo(null);
    const meta: ServerMeta = {
      name: this.serverName,
      mode: this.modeId,
      mapId: this.sim.map.id,
      humans: ps.filter((p) => !p.bot && p.connected).length,
      bots: ps.filter((p) => p.bot).length,
      max: this.maxClients,
      phase: r.phase,
      score: r.score,
      ranked: this.ranked,
      version: GAME.version,
    };
    getContext().metrics.setPlayers(this.roomId, meta.humans, meta.bots);
    await this.setMetadata(meta);
  }

  // ------------------------------------------------------------------ Matchende

  private buildResult(winner: Team): MatchResult {
    const r = this.sim.mode.roundInfo(null);
    return {
      matchId: this.matchId,
      mode: this.modeId,
      ranked: this.ranked,
      mapId: this.sim.map.id,
      winner,
      score: r.score,
      rounds: r.round,
      durationSec: Math.round((Date.now() - this.createdAt) / 1000),
      players: [...this.sim.players.values()]
        .filter((p) => p.team !== 0)
        .map((p) => ({
          id: p.id,
          userId: p.userId,
          name: p.name,
          team: p.team,
          bot: p.bot,
          kills: p.stats.kills,
          deaths: p.stats.deaths,
          assists: p.stats.assists,
          hs: p.stats.hs,
          shots: p.stats.shots,
          hits: p.stats.hits,
          damage: p.stats.damage,
          mvps: p.stats.mvps,
          abandoned: p.abandoned,
        })),
    };
  }

  private async handleMatchEnd(winner: Team) {
    if (this.ended) return;
    this.ended = true;
    this.endedAt = Date.now();
    const c = getContext();
    const result = this.buildResult(winner);
    this.savedResult = result;
    const extra = new Map<number, SavedPlayer>();
    const personal = new Map<number, { rankBefore?: string; rankAfter?: string; progressBefore?: number; progressAfter?: number; placement?: string; mmrChange?: 'up' | 'down' | 'same' }>();
    if (this.ranked) {
      const ps = result.players.filter((p) => !p.bot && p.userId && (p.team === 1 || p.team === 2));
      const teamDmg = (t: Team) => ps.filter((p) => p.team === t).reduce((s, p) => s + p.damage, 0) || 1;
      const seatOf = (uid: string) => this.roster.find((r) => r.userId === uid)!;
      const deltas = computeRatingChanges(
        ps.map((p) => {
          const seat = seatOf(p.userId!);
          return { mmr: seat.mmr, matches: seat.matches, team: p.team as 1 | 2, impact: p.damage / teamDmg(p.team), abandoned: p.abandoned };
        }),
        winner as 0 | 1 | 2,
      );
      ps.forEach((p, i) => {
        const seat = seatOf(p.userId!);
        extra.set(p.id, { userId: p.userId, mmrBefore: seat.mmr, mmrDelta: deltas[i] });
        personal.set(p.id, {
          rankBefore: rankFor(seat.mmr, seat.matches),
          rankAfter: rankFor(seat.mmr + deltas[i], seat.matches + 1),
          progressBefore: seat.matches >= RATING.placementMatches ? rankInfo(seat.mmr, seat.matches).progress : undefined,
          progressAfter: seat.matches + 1 >= RATING.placementMatches ? rankInfo(seat.mmr + deltas[i], seat.matches + 1).progress : undefined,
          placement: seat.matches + 1 < RATING.placementMatches ? `Platzierungsspiel ${seat.matches + 1}/${RATING.placementMatches}` : undefined,
          mmrChange: deltas[i] > 0 ? 'up' : deltas[i] < 0 ? 'down' : 'same',
        });
      });
    } else {
      for (const p of result.players) if (p.userId && !p.bot) extra.set(p.id, { userId: p.userId });
    }
    let saved = true;
    try {
      await c.store.saveMatch(result, extra, { serverName: this.serverName, rounds: result.rounds });
    } catch (e) {
      saved = false;
      console.error('[match] Ergebnis konnte nicht gespeichert werden', e);
    }
    const fresh = new Map<ClientData, string[]>();
    if (saved) await Promise.all([...this.clientsBy.values()].map(async (d) => fresh.set(d, await this.loadCareer(d))));
    for (const client of this.clients) {
      const d = this.clientsBy.get(client.sessionId);
      if (!d) continue;
      // Verstecktes MMR: nur Rang und Richtung werden übertragen, nicht der Zahlenwert.
      client.send(MSG.RESULT, { result: { ...result, players: result.players.map(({ userId: _u, ...rest }) => rest) }, you: d.pid, saved, ...personal.get(d.pid), unlocks: fresh.get(d) ?? [] });
    }
    for (const p of result.players) if (p.userId) c.activeMatches.delete(p.userId);
    // Aim-Analyse: auffällige Werte als automatische Meldung zur manuellen Prüfung speichern (keine Sperre)
    for (const r of this.aim?.flagged() ?? []) {
      try {
        await c.store.saveReport({ matchId: this.matchId, reporterId: null, targetId: r.userId ?? null, targetName: r.name, reason: 'auto_aim', auto: true, metrics: r, at: Date.now() });
      } catch (e) {
        console.error('[report] automatische Meldung fehlgeschlagen', e);
      }
    }
    if (!this.ranked && this.modeId !== 'zombie') await this.lock();
  }

  private rotateMap() {
    const cur = this.rotationMaps.indexOf(this.sim.map.id);
    const next = this.rotationMaps[(cur + 1) % this.rotationMaps.length];
    const humans = [...this.clientsBy.entries()];
    const names = new Map<string, string>();
    for (const [, d] of humans) {
      const p = this.sim.players.get(d.pid);
      if (p) names.set(d.userId, p.name);
    }
    this.createSim(next);
    this.byUser.clear();
    // Frei gehaltene Plätze gehören zur alten Runde; wer jetzt zurückkommt, steigt neu ein
    for (const uid of [...this.held.keys()]) {
      this.releaseSeat(uid);
      this.forgetMatch(uid);
    }
    for (const [sid, d] of humans) {
      const p = this.sim.addPlayer({ name: names.get(d.userId) ?? 'Spieler', userId: d.userId });
      d.pid = p.id;
      this.byUser.set(d.userId, p.id);
      getContext().activeMatches.set(d.userId, { roomId: this.roomId, mode: this.modeId, ranked: false });
      const client = this.clients.get(sid);
      if (client) this.sendInfo(client, p.id);
    }
    if (this.botFill) this.balanceBots();
    this.matchId = `${this.modeId}-${this.roomId}-${Date.now().toString(36)}`;
    this.createdAt = Date.now();
    void this.updateMeta(true);
  }

  override onDispose() {
    const c = getContext();
    for (const t of this.held.values()) clearTimeout(t);
    this.held.clear();
    c.metrics.drop(this.roomId);
    for (const [uid, m] of c.activeMatches) if (m.roomId === this.roomId) c.activeMatches.delete(uid);
  }

  get result() {
    return this.savedResult;
  }
}

export class CasualRoom extends MatchRoom {
  protected override modeId: ModeId = 'casual';
}
export class DeathmatchRoom extends MatchRoom {
  protected override modeId: ModeId = 'deathmatch';
}
export class ArmsRaceRoom extends MatchRoom {
  protected override modeId: ModeId = 'armsrace';
}
export class ZombieRoom extends MatchRoom {
  protected override modeId: ModeId = 'zombie';
}
export class RankedRoom extends MatchRoom {
  protected override modeId: ModeId = 'competitive';
  protected override ranked = true;
}


