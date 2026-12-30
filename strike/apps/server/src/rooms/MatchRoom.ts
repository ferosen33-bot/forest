import { promisify } from 'node:util';
import { deflateRaw } from 'node:zlib';
import { Room, type AuthContext, type Client, CloseCode } from '@colyseus/core';
import {
  allied,
  BOMB_MAPS,
  BombMode,
  GAME,
  HubMode,
  type HubWish,
  MSG,
  sanitizeLooks,
  sanitizeSkins,
  RATING,
  Simulation,
  TICK_DT,
  ZOMBIE_MAPS,
  computeRatingChanges,
  Crowd,
  crewmates,
  CurfewMode,
  CURFEW_MAPS,
  fillSeats,
  freeSeat,
  isMapId,
  isSeatMode,
  levelOf,
  matchWon,
  nextNight,
  stillEarly,
  SEATS,
  SHIFT,
  SHIFT_MAPS,
  ShiftMode,
  type ShiftWish,
  tierOpen,
  type AgainState,
  type AgainWish,
  toolsAt,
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
  badgeOf,
  type Badge,
  fileTally,
  resultRow,
  newUnlocks,
  ownedFrame,
  ownedSkins,
  ownedWear,
  sanitizeWear,
  supplyGain,
  unlocked,
  type Wear,
  type Career,
  type Supply,
  packEvents,
  ReplayRecorder,
  RosterWriter,
  SnapWriter,
  type Team,
  placeName,
  type VoteKind,
} from '@strike/shared';
import { AimMonitor } from '../anticheat';
import { iceServers, sanitizeSignal, voiceAllowed, voiceLimiter, voicePeersOf } from '../voice';
import { badName, cleanChat } from '../wordfilter';
import { castVote, openVote, voteBlocked, voteResult, voteView, type Vote, type Voter } from '../votes';
import type { Settle, Settled } from '../books';
import { getContext } from '../ctx';
import { roomError } from '../errors';
import { abandonPenaltySeconds } from '../matchmaking';
import type { SavedPlayer } from '../store';

const zip = promisify(deflateRaw);
/** Packt im Hintergrund-Thread, der Takt des Spiels läuft weiter */
const deflate = async (b: Uint8Array): Promise<Uint8Array> => zip(b);

export interface RosterSeat {
  userId: string;
  name: string;
  team: 1 | 2;
  mmr: number;
  matches: number;
  /** gemeinsame Suche mit anderen (siehe GroupRoom) */
  group?: string;
}

export interface MatchRoomOptions {
  mapId?: string;
  serverName?: string;
  maxClients?: number;
  private?: boolean;
  botFill?: boolean;
  botSkill?: number;
  /** LETZTE SCHICHT: Schichtstufe; zählt nur mit `secret`, weil der Server prüft, ob sie offen ist (play.ts) */
  tier?: number;
  /** nur vom Server selbst gesetzt (Ranked, Schichtstufe) */
  secret?: string;
  roster?: RosterSeat[];
  token?: string;
  name?: string;
}

interface ClientData {
  pid: number;
  userId: string;
  name: string;
  /** Stand von socket.bytesWritten bei der letzten Nachricht des Clients */
  heardAt: number;
  /** Sendepause seit (ms): Der Client liest nicht mit. Endet mit seiner nächsten Nachricht (voller Stand in resync). */
  paused?: number;
  /** Zeitpunkt des Verbindungsabbruchs (ms); gelöscht, sobald der Client wieder da ist */
  droppedAt?: number;
  /** Gruppe, mit der der Spieler gekommen ist */
  group?: string;
  /** Der Server hat den Spieler entfernt; Text steht bei der Sperre bzw. in der Meldung */
  expelled?: string;
  /** zuletzt gemeldete Restzeit bis zum Rauswurf wegen Untätigkeit */
  idleLeft?: number;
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
  /** Stufe, Titel und Karte aus der Akte des Kontos */
  badge?: Badge;
  /** gewünschte Skins und gewünschter Emblem-Rahmen, unabhängig davon, ob sie freigeschaltet sind */
  wantSkins?: Record<string, string>;
  wantFrame?: unknown;
  wantWear?: Wear;
  /** SPERRSTUNDE: zuletzt gemeldete eigene Zählung (Änderungserkennung) */
  tally?: string;
  /** Die neue Runde begann, während die Verbindung weg war: sitzt wieder, sobald sie steht */
  missed?: boolean;
}

/** Plätze auf einer Basis; sind alle belegt, öffnet die nächste */
export const HUB_SEATS = 32;
/** So viele Runden müssen gespielt sein, bevor ein vollständiges Team aufgeben kann */
const SURRENDER_ROUNDS = 5;
/** So viele Nachrichten mit gesperrten Wörtern sind je Match erlaubt, danach ist der Textchat des Spielers aus */
const CHAT_STRIKES = 3;
const remaining = (ms: number) => (ms > 48 * 3600_000 ? `${Math.ceil(ms / 86_400_000)} Tage` : ms > 5400_000 ? `${Math.ceil(ms / 3600_000)} Stunden` : `${Math.max(1, Math.ceil(ms / 60_000))} Minuten`);
const OTHER_SESSION = 'Neue Verbindung desselben Kontos';

/** Bisher über den Socket gesendete Bytes (einschließlich noch wartender). Ohne Socket-Zugriff 0 → keine Sendepause. */
function bytesWritten(client: Client): number {
  return (client.ref as { _socket?: { bytesWritten?: number } } | undefined)?._socket?.bytesWritten ?? 0;
}

export interface AuthUser {
  userId: string;
  name: string;
  guest: boolean;
  /** nur über eine Reservierung des Gruppen-Raums gesetzt: Gruppe, deren Mitglieder ins selbe Team kommen */
  group?: { id: string; size: number; lead?: boolean };
}

/** Versucht etwas mehrmals, mit Pausen (ms) dazwischen: Ein Neustart der Datenbank dauert ein paar Sekunden */
async function persist(fn: () => Promise<unknown>, pauses: number[]): Promise<boolean> {
  for (const ms of [0, ...pauses]) {
    if (ms) await new Promise((r) => setTimeout(r, ms));
    try {
      await fn();
      return true;
    } catch (e) {
      console.error('[match] Ergebnis konnte nicht gespeichert werden:', (e as Error).message);
    }
  }
  return false;
}

export interface ServerMeta {
  name: string;
  mode: ModeId;
  mapId: string;
  humans: number;
  /** Menschen je Team (Team 1, Team 2) */
  teamHumans: [number, number];
  bots: number;
  max: number;
  phase: string;
  score: [number, number];
  ranked: boolean;
  version: string;
  /** SPERRSTUNDE, LETZTE SCHICHT: Lohnt es sich, jetzt noch einzusteigen? Freie Plätze im leersten Trupp · Schichtstufe */
  open?: boolean;
  fit?: number;
  tier?: number;
}

/** Ereignisse, die nur der betroffene Spieler (bzw. dessen Team) sehen darf. */
export function eventVisibleTo(e: SimEvent, me: SimPlayer | undefined, players: Map<number, SimPlayer>, vis?: VisibilityFilter | null): boolean {
  switch (e.e) {
    case 'buy': {
      const by = players.get(e.p);
      return !!me && (e.p === me.id || (!!by && crewmates(by, me)));
    }
    case 'flash':
    case 'report':
      return !!me && e.p === me.id;
    case 'radio': {
      const by = players.get(e.p);
      return !!me && me.team !== 0 && !!by && crewmates(by, me);
    }
    case 'msg': {
      if (e.kind !== 'chat' || !e.team) return true;
      const by = me?.squad !== undefined && e.p ? players.get(e.p) : undefined;
      return !!me && (by ? crewmates(by, me) : (e as { teamId?: number }).teamId === me.team);
    }
    case 'snd': {
      // Geräusche gegnerischer Spieler (Schritte, Nachladen …) nur in Hörweite oder wenn der Gegner ohnehin übertragen wird
      if (!vis || !e.p || !me) return true;
      const src = players.get(e.p);
      if (!src || allied(src, me) || src.team === 0) return true;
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
  /** Basis: kein Match – nichts wird gewertet, aufgezeichnet oder als „laufendes Match“ gemerkt */
  private get lobby() {
    return this.modeId === 'hub';
  }
  /** SPERRSTUNDE, LETZTE SCHICHT: feste Plätze (shared/src/sim/seats.ts), nach dem Ergebnis geht es im selben Raum weiter */
  private get crew() {
    return isSeatMode(this.modeId);
  }
  private crowd = new Crowd();
  /** zuletzt gemeldeter Stand der Zusagen; Ergebnis dieser Runde ist verschickt */
  private againKey = '';
  private settled = false;
  private tier = 0;
  /** SPERRSTUNDE: Lage der nächsten Nacht, steht mit dem Ergebnis fest */
  private night?: number;
  /** Konten, die erst spät auf den Platz eines Bots kamen: Dessen Beute und Wellen zählen nicht für ihren Fortschritt */
  private late = new Set<string>();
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
  /** seit wann ein Konto in dieser Runde sitzt (ms); eine Unterbrechung ändert daran nichts */
  private since = new Map<string, number>();
  private createdAt = 0;
  private botFill = false;
  private targetPerTeam = 5;
  private rotationMaps: string[] = [];
  private privateRoom = false;
  private metaAt = 0;
  /** Aim-Analyse (nur Bombenmodi) und bereits abgegebene Meldungen „Melder:Ziel“ in diesem Match */
  private aim: AimMonitor | null = null;
  private rec: ReplayRecorder | null = null;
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
  /** Gruppen-ID → Team, in das ihre Mitglieder kommen (offene 5-gegen-5-Modi) */
  private groupTeam = new Map<string, 1 | 2>();
  /** laufende Abstimmungen, höchstens eine je Team */
  private votes: Vote[] = [];
  /** Antragsteller bzw. abgelehnter Antrag → frühester nächster Versuch (ms) */
  private voteWait = new Map<string, number>();
  /** Chat dieses Matches: letzte Nachrichten (Beleg für Meldungen, nur im Speicher), gefilterte je Konto, Sperren durch den Betreiber */
  private said: { userId: string; at: number; team: boolean; text: string }[] = [];
  private strikes = new Map<string, number>();
  private chatBans = new Map<string, number>();
  /** fehlgeschlagene Ticks in Folge und Zeitpunkt der letzten Meldung darüber */
  private failing = 0;
  private failedAt = 0;
  /** Aus diesem Match gewählte Konten */
  private banned = new Set<string>();

  override async onCreate(options: MatchRoomOptions) {
    const c = getContext();
    this.createdAt = Date.now();
    if (this.ranked) {
      if (options.secret !== c.internalSecret || !options.roster?.length) throw new Error('Ranked-Räume werden nur vom Matchmaking erstellt');
      this.roster = options.roster;
    }
    let mapId = options.mapId && isMapId(options.mapId) ? options.mapId : '';
    this.teams5 = this.modeId === 'casual' || isFragMode(this.modeId);
    const allowed: readonly string[] = this.lobby ? ['hub'] : this.modeId === 'zombie' ? ZOMBIE_MAPS : this.modeId === 'curfew' ? CURFEW_MAPS : this.modeId === 'shift' ? SHIFT_MAPS : BOMB_MAPS;
    if (!allowed.includes(mapId)) mapId = allowed[Math.floor(Math.random() * allowed.length)];
    this.rotationMaps = [...allowed];
    this.matchId = `${this.modeId}-${this.roomId}-${Date.now().toString(36)}`;
    this.serverName = (typeof options.serverName === 'string' ? options.serverName : '').replace(/[^\p{L}\p{N} _\-.#!?'()]/gu, '').slice(0, 32).trim();
    if (!this.serverName || badName(this.serverName)) this.serverName = this.ranked ? 'Ranked Match' : this.modeId === 'casual' ? 'Unranked 5v5' : MODE_NAMES[this.modeId];
    this.privateRoom = !!options.private && !this.lobby;
    this.botFill = (this.teams5 || this.modeId === 'zombie') && options.botFill !== false;
    this.targetPerTeam = this.ranked ? c.rankedTeamSize : 5;
    if (options.secret === c.internalSecret && Number.isInteger(options.tier)) this.tier = options.tier!;
    const defMax = this.ranked ? this.roster.length : this.modeId === 'zombie' ? 20 : 10;
    this.maxClients = isSeatMode(this.modeId) ? SEATS[this.modeId] : this.lobby ? HUB_SEATS : Math.max(2, Math.min(this.modeId === 'zombie' ? 32 : 10, Math.floor(Number(options.maxClients) || defMax)));
    this.autoDispose = true;
    this.createSim(mapId, options.botSkill);
    if (this.privateRoom) await this.setPrivate(true);
    this.setPatchRate(null); // kein Schema-State: eigene Snapshots
    this.lastNow = performance.now();
    this.setSimulationInterval(() => this.loop(), 1000 / GAME.tickRate);
    this.registerMessages();
    this.clock.setInterval(() => void this.loadChatBans(), 60_000);
    await this.updateMeta(true);
  }

  private createSim(mapId: string, botSkill?: number, night?: number) {
    this.sim = new Simulation({
      mode: this.modeId,
      mapId,
      ranked: this.ranked,
      seed: (Math.random() * 2 ** 31) | 0,
      expectedPlayers: this.ranked ? this.roster.length : undefined,
      botSkill: typeof botSkill === 'number' ? Math.max(0.1, Math.min(1, botSkill)) : 0.55,
      // Anti-Wallhack: Gegner nur übertragen, wenn sie sichtbar/hörbar sein können (Bombenmodi)
      visibilityFilter: process.env.VISIBILITY_FILTER !== '0',
      ...(night !== undefined && { night }),
      ...(this.modeId === 'shift' && { tier: this.tier }),
    });
    if (this.crew) {
      fillSeats(this.sim);
      this.sim.waiting = this.crowd.waiting(Date.now());
    }
    this.sim.onMatchEnd = (w) => void this.handleMatchEnd(w);
    this.rec = process.env.REPLAYS === '0' || this.lobby || this.crew ? null : new ReplayRecorder(this.sim, { matchId: '', title: this.serverName, ranked: this.ranked }, deflate);
    this.aim = this.sim.vis ? new AimMonitor(this.sim) : null;
    this.reported.clear();
    this.said = [];
    this.strikes.clear();
    if (this.aim) {
      const aim = this.aim;
      this.sim.onPlayerHit = (a, v, r, k, w) => aim.onHit(a, v, r, k, w);
    }
    this.ended = this.settled = false;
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
    if (this.banned.has(user.userId)) throw new Error('Dein Team hat dich aus diesem Match gewählt');
    if (!this.ranked && !this.byUser.has(user.userId)) {
      const humans = [...this.sim.players.values()].filter((p) => !p.bot && p.connected).length;
      if (humans >= this.maxClients || (this.crew && !freeSeat(this.sim))) throw new Error('Server voll');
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
      if (!team && this.teams5) team = this.pickCasualTeam(auth.group);
      if (team && this.botFill) this.removeBotFrom(team);
      if (this.crew) p = this.takeSeat(auth.userId, auth.name, auth.group)!;
      else p = this.sim.addPlayer({ name: auth.name, userId: auth.userId, team, rankLabel: seat ? rankFor(seat.mmr, seat.matches) : undefined });
      if (!p) throw new Error('Server voll'); // Der letzte Platz ging zwischen Anfrage und Beitritt weg
      pid = p.id;
      this.byUser.set(auth.userId, pid);
      this.since.set(auth.userId, Date.now());
      if (this.botFill) this.balanceBots();
    }
    const data: ClientData = { pid: p.id, userId: auth.userId, name: auth.name, heardAt: bytesWritten(client), wire: new SnapWriter(), rosterWire: new RosterWriter(), career: emptyCareer(), group: auth.group?.id ?? this.roster.find((r) => r.userId === auth.userId)?.group };
    this.clientsBy.set(client.sessionId, data);
    if (this.crew) {
      this.crowd.join(client.sessionId, Date.now(), auth.group);
      this.sim.waiting = this.crowd.waiting(Date.now());
    }
    void this.loadCareer(data);
    void this.loadChatBans();
    if (!this.lobby) c.activeMatches.set(auth.userId, { roomId: this.roomId, mode: this.modeId, ranked: this.ranked });
    this.sendInfo(client, p.id);
    client.send(MSG.ROSTER, data.rosterWire.write(this.sim.roster(p.team)));
    client.send(MSG.VOICE_CFG, { ice: iceServers() });
    this.syncVoice();
    void this.updateMeta(true);
  }

  // ---- Feste Plätze (SPERRSTUNDE, LETZTE SCHICHT)

  private takeSeat(userId: string, name: string, group?: { id: string; size: number }): SimPlayer | null {
    const mates = group ? [...this.clientsBy.values()].filter((d) => d.group === group.id).map((d) => d.pid) : [];
    const seat = freeSeat(this.sim, { mates, size: group?.size, together: this.privateRoom });
    const p = seat && this.sim.sit(seat.id, { name, userId });
    if (p && !stillEarly(this.sim)) this.late.add(userId);
    // Werkzeuge nach dem Ruf des Kontos; bis das Buch da ist, gilt die Grundausstattung
    const { mode } = this.sim;
    if (p && mode instanceof CurfewMode) {
      mode.setTools(p, toolsAt(1), 0);
      getContext()
        .store.books(userId)
        .then(({ night }) => this.sim.mode === mode && p.userId === userId && mode.setTools(p, toolsAt(levelOf(night.fame).level), night.tool))
        .catch((e) => console.error('[match] Buch der Nächte konnte nicht geladen werden', e));
    }
    return p;
  }

  /** Nach dem Ergebnis: Zusagen zählen und weiterspielen, sobald alle wollen (1×/s und bei jeder Zusage) */
  private nextRound() {
    const now = Date.now();
    const view = this.crowd.view(now),
      lead = this.crowd.lead,
      key = JSON.stringify([view, lead, this.tier]);
    if (key !== this.againKey) {
      this.againKey = key;
      const tier = this.modeId === 'shift' ? { tier: this.tier, lead: this.clientsBy.get(lead ?? '')?.name } : { night: this.night };
      if (view) for (const client of this.clients) if (this.clientsBy.has(client.sessionId)) client.send(MSG.AGAIN, { ...view, ...tier, ...(client.sessionId === lead && { me: true }) } satisfies AgainState);
    }
    if (!this.settled) return;
    const who = this.crowd.next(now);
    if (!who) return;
    if (!who.length) return void this.disconnect();
    this.crowd.start(who, now);
    this.restart(this.sim.map.id, new Set(who), this.night);
    for (const client of this.clients) if (this.crowd.isOut(client.sessionId)) client.send(MSG.AGAIN, { n: 0, of: 0, left: 0, live: true } satisfies AgainState);
  }
  /** LETZTE SCHICHT: Der Erste im Raum wählt die Stufe der nächsten Schicht, sofern er sie offen hat */
  private async pickTier(client: Client, d: ClientData, tier: number) {
    if (this.modeId !== 'shift' || !this.ended || this.crowd.lead !== client.sessionId || tier === this.tier) return;
    const { shift } = await getContext().store.books(d.userId);
    if (!this.ended || !tierOpen(shift, tier)) return;
    this.tier = tier;
    this.nextRound();
  }

  /** Noch eine Runde: Läuft schon eine ohne ihn, bekommt der Spieler wieder einen Platz darin */
  private wantsMore(client: Client, d: ClientData) {
    if (this.crowd.again(client.sessionId, Date.now())) return this.nextRound();
    if (!this.crowd.isOut(client.sessionId)) return;
    const p = this.takeSeat(d.userId, d.name, d.group ? { id: d.group, size: 1 } : undefined);
    if (!p) return void client.send(MSG.AGAIN, { n: 0, of: 0, left: 0, live: true, full: true } satisfies AgainState);
    this.crowd.back(client.sessionId, Date.now());
    this.seated(client, d, p);
  }
  /** Der Spieler sitzt in einer neuen Runde: alles Alte vergessen und den vollen Stand schicken */
  private seated(client: Client | undefined, d: ClientData, p: SimPlayer) {
    d.pid = p.id;
    this.since.set(d.userId, Date.now());
    d.tally = undefined;
    d.idleLeft = undefined;
    this.byUser.set(d.userId, p.id);
    getContext().activeMatches.set(d.userId, { roomId: this.roomId, mode: this.modeId, ranked: false });
    this.applyLook(d);
    d.wire.reset();
    d.rosterWire.reset();
    d.voiceKey = undefined;
    if (client) this.sendInfo(client, p.id);
  }

  /** Skins und Rahmen des Spielers setzen – nur, was laut Laufbahn freigeschaltet ist */
  private applyLook(d: ClientData) {
    const p = this.sim.players.get(d.pid);
    if (!p) return;
    p.skins = ownedSkins(d.wantSkins ?? {}, d.career);
    p.frame = ownedFrame(d.wantFrame, d.career);
    p.badge = d.badge;
    p.wear = ownedWear(d.wantWear, d.career);
  }
  /** Neuer Wunsch: Ist etwas dabei, das dieser Raum noch nicht als Besitz kennt (Kiste auf der Basis geöffnet), wird nachgesehen */
  private wish(d: ClientData) {
    this.applyLook(d);
    if (d.careerLoaded && [...Object.values(d.wantSkins ?? {}), ...Object.values(d.wantWear ?? {})].some((id) => !unlocked(id, d.career))) void this.loadCareer(d);
  }
  /** Lädt die Laufbahn neu und liefert, was seit dem letzten Stand dazugekommen ist */
  private async loadCareer(d: ClientData): Promise<string[]> {
    try {
      const { store } = getContext(),
        [next, books] = await Promise.all([store.career(d.userId), store.books(d.userId)]);
      d.badge = badgeOf(books.file);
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

  /** Chatsperren des Betreibers: beim Beitritt und danach jede Minute, damit eine neue auch im laufenden Match gilt */
  private async loadChatBans() {
    const ids = [...new Set([...this.clientsBy.values()].map((d) => d.userId))];
    if (!ids.length) return;
    try {
      this.chatBans = new Map((await getContext().store.chatBans(ids)).map((b) => [b.id, b.until]));
      this.syncVoice();
    } catch (e) {
      console.error('[match] Chatsperren konnten nicht geladen werden', e);
    }
  }
  private chatBan(userId: string | undefined): number {
    const until = (userId && this.chatBans.get(userId)) || 0;
    return until > Date.now() ? until : 0;
  }
  private voiceParty(p: SimPlayer | undefined) {
    return p && { id: p.id, team: p.team, squad: p.squad, bot: p.bot, connected: p.connected, silenced: !!this.chatBan(p.userId) };
  }

  /** Sendet jedem Client die erlaubten Sprachpartner, sobald sich die Menge ändert (Teamwechsel, Infektion, Verbindung). */
  private syncVoice() {
    if (this.lobby) return; // auf der Basis nur Text: Fremde bekommen keine direkte Verbindung zueinander
    const all = [...this.sim.players.values()].map((p) => this.voiceParty(p)!);
    for (const client of this.clients) {
      const d = this.clientsBy.get(client.sessionId);
      if (!d) continue;
      const peers = voicePeersOf(this.voiceParty(this.sim.players.get(d.pid)), all);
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
    if (d.missed) this.wantsMore(client, d);
    d.missed = false;
    d.wire.reset();
    d.rosterWire.reset();
    // INFO/Roster schickt der Server auf Anfrage (MSG.RESYNC), sobald der Client den Reconnect abgeschlossen hat –
    // während des Handshakes gesendete Nachrichten können verloren gehen.
  }

  override async onLeave(client: Client, code?: number) {
    const d = this.clientsBy.get(client.sessionId);
    if (!d) return;
    this.clientsBy.delete(client.sessionId);
    this.crowd.leave(client.sessionId);
    // Benutzer hat schon eine neuere Sitzung → nichts tun
    if ([...this.clientsBy.values()].some((x) => x.userId === d.userId)) return;
    this.sim.setConnected(d.pid, false);
    const left = (d.droppedAt ?? Date.now()) + this.reconnectWindow() * 1000 - Date.now();
    if (code === CloseCode.CONSENTED || d.expelled || this.ended || this.closing || left < 250) await this.playerGone(d);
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

  /**
   * Ein Fehler in diesem Match darf die anderen nicht treffen (ohne diese Methode beendet Colyseus den ganzen Server).
   * Klappt eine Sekunde lang kein einziger Tick, ist das Match nicht zu retten: Es endet ohne Wertung und ohne Strafen.
   */
  override onUncaughtException(e: Error, method: string) {
    const now = Date.now();
    if (method !== 'setTimestep' || now - this.failedAt > 10_000) {
      if (method === 'setTimestep') this.failedAt = now;
      roomError(getContext().errors, `${this.modeId} ${this.sim?.map.id ?? ''}`, e, method);
    }
    if (method === 'setTimestep' && ++this.failing === GAME.tickRate && !this.closing) void this.disconnect(CloseCode.WITH_ERROR);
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
        // Endgültig verlassen (bewusst, Reconnect-Fenster abgelaufen, untätig) ⇒ Abbruch. Wer herausgewählt wurde, hat das
        // nicht selbst entschieden: keine Sperre, das Ergebnis zählt wie für sein Team.
        if (this.banned.has(d.userId)) this.forgetMatch(d.userId);
        else {
          p.abandoned = true;
          await this.penalize(d.userId, d.expelled ?? 'Ranked-Match verlassen');
        }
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
    const active = (t: Team) => [...this.sim.players.values()].some((p) => p.team === t && !p.bot && !p.abandoned && !this.banned.has(p.userId ?? ''));
    const a1 = active(1),
      a2 = active(2);
    if (!a1 && !a2) {
      this.sim.mode.forfeit(1, 'Alle Spieler haben das Match verlassen');
    } else if (!a1) this.sim.mode.forfeit(1);
    else if (!a2) this.sim.mode.forfeit(2);
  }

  // ------------------------------------------------------------------ Untätige und Abstimmungen

  /** Entfernt einen Spieler; im Ranked zählt das wie ein Abbruch (außer nach einer Abstimmung, siehe playerGone) */
  private expel(d: ClientData, reason: string) {
    d.expelled = reason;
    this.clientForPid(d.pid)?.leave(CloseCode.CONSENTED, reason);
  }

  /** Auch wer kauft, schreibt, funkt oder abstimmt, ist da */
  private present(d: ClientData) {
    const p = this.sim.players.get(d.pid);
    if (!p) return;
    p.idle = 0;
    p.acted = true;
  }

  /** 1×/s: Wer lange nichts tut, wird gewarnt und macht dann Platz */
  private checkIdle(client: Client, d: ClientData) {
    const c = getContext();
    const p = this.sim.players.get(d.pid);
    if (!p || this.ended || d.expelled) return;
    // Auf der Basis darf man stehen bleiben (Ranked-Suche, offene Tafel); erst nach langer Zeit macht man Platz
    const left = Math.ceil((this.lobby ? c.idleMaxHub : p.acted ? c.idleMax : c.idleMaxLoading) - p.idle);
    if (left <= 0) {
      this.sim.msg(`${p.name} wurde wegen Untätigkeit entfernt`);
      return this.expel(d, 'Zu lange untätig');
    }
    const show = p.alive && left <= 30 ? left : 0;
    if (show === (d.idleLeft ?? 0)) return;
    d.idleLeft = show;
    client.send(MSG.IDLE, { left: show });
  }

  /** Verbundene Mitspieler des Teams bzw. Trupps; in Zombie Escape (Seiten wechseln ständig) alle */
  private mates(me: SimPlayer): (Voter & { name: string; userId: string })[] {
    const out = [];
    for (const d of this.clientsBy.values()) {
      const p = this.sim.players.get(d.pid);
      if (p && !p.bot && !p.abandoned && p.connected && !d.expelled && (this.modeId === 'zombie' || crewmates(p, me))) out.push({ pid: p.id, name: p.name, userId: d.userId, group: d.group });
    }
    return out;
  }
  private voteOf(pid: number) {
    return this.votes.find((v) => v.target?.pid === pid || v.voters.some((x) => x.pid === pid));
  }

  private callVote(client: Client, d: ClientData, kind: VoteKind, targetPid: unknown) {
    const no = (text: string) => client.send(MSG.EVENTS, packEvents([{ e: 'msg', text, kind: 'warn' }]));
    const me = this.sim.players.get(d.pid);
    if (!me || this.ended || (me.team !== 1 && me.team !== 2)) return;
    if (this.voteOf(me.id)) return no('Es läuft schon eine Abstimmung');
    const all = this.mates(me);
    const now = Date.now();
    const mode = this.sim.mode instanceof BombMode ? this.sim.mode : null;
    const target = kind === 'kick' ? all.find((x) => x.pid === targetPid && x.pid !== me.id) : undefined;
    const voters = all.filter((x) => x !== target);
    let why = voteBlocked(kind, this.ranked, voters, target);
    if (kind !== 'kick' && (!this.ranked || !mode)) why = 'Das gibt es nur im Ranked';
    else if (kind === 'timeout') why = mode!.timeoutBlocked(me.team);
    else if (kind === 'surrender') {
      const gone = [...this.sim.players.values()].some((p) => p.team === me.team && !p.bot && (p.abandoned || this.banned.has(p.userId ?? '')));
      if (mode!.phase === 'warmup') why = 'Das Match hat noch nicht begonnen';
      else if (mode!.score[1] + mode!.score[2] < SURRENDER_ROUNDS && !gone) why = `Aufgeben geht erst nach ${SURRENDER_ROUNDS} gespielten Runden`;
    }
    const wait = Math.max(this.voteWait.get(d.userId) ?? 0, this.voteWait.get(target ? `kick:${target.userId}` : '') ?? 0) - now;
    if (!why && wait > 0) why = `Neue Abstimmung erst in ${Math.ceil(wait / 1000)} s`;
    if (why) return no(why);
    this.voteWait.set(d.userId, now + 45_000);
    this.votes.push(openVote(kind, { pid: me.id, name: me.name }, this.ranked, voters, now, target));
    this.checkVotes();
  }

  /** Auszählen und den Stand an alle Beteiligten schicken; bei jeder Stimme und 1×/s */
  private checkVotes() {
    const now = Date.now();
    for (const v of [...this.votes]) {
      // Wer inzwischen gegangen ist, stimmt nicht mehr mit ab
      const here = (x: Voter) => {
        const d = this.dataOf(x.pid);
        return !!d && !d.expelled && !!this.sim.players.get(x.pid)?.connected;
      };
      v.voters = v.voters.filter(here);
      const result = this.ended || (v.target && !here(v.target)) ? 'failed' : voteResult(v, now);
      for (const x of v.target ? [...v.voters, v.target] : v.voters) this.clientForPid(x.pid)?.send(MSG.VOTE, voteView(v, x.pid, now, result ?? undefined));
      if (!result) continue;
      this.votes.splice(this.votes.indexOf(v), 1);
      const t = v.target && this.dataOf(v.target.pid);
      if (result === 'passed') this.carryOut(v, t);
      else if (t) this.voteWait.set(`kick:${t.userId}`, now + 120_000);
    }
  }
  private dataOf(pid: number): ClientData | undefined {
    for (const d of this.clientsBy.values()) if (d.pid === pid) return d;
    return undefined;
  }

  private carryOut(v: Vote, target?: ClientData) {
    const me = this.sim.players.get(v.by.pid);
    if (v.kind === 'kick') {
      if (!target) return;
      this.banned.add(target.userId);
      this.sim.msg(`${v.target!.name} wurde aus dem Match gewählt`);
      this.expel(target, 'Dein Team hat dich aus dem Match gewählt');
    } else if (this.sim.mode instanceof BombMode && me && (me.team === 1 || me.team === 2)) {
      if (v.kind === 'timeout') this.sim.mode.requestTimeout(me.team);
      else this.sim.mode.forfeit(me.team, `${me.team === 1 ? 'Angreifer' : 'Verteidiger'} haben aufgegeben`);
    }
  }

  // ------------------------------------------------------------------ Bots (nur Unranked/ZE, klar als BOT gekennzeichnet)

  private pickCasualTeam(group?: { id: string; size: number }): 1 | 2 {
    const humans = (t: Team) => [...this.sim.players.values()].filter((p) => p.team === t && !p.bot).length;
    const few = humans(1) <= humans(2) ? 1 : 2;
    if (!group) return few;
    const at = this.groupTeam.get(group.id);
    if (at && humans(at) < this.targetPerTeam) return at;
    // Der Erste einer Gruppe sucht das Team, in das alle passen
    const team = humans(few) + group.size <= this.targetPerTeam ? few : few === 1 && humans(2) + group.size <= this.targetPerTeam ? 2 : few;
    this.groupTeam.set(group.id, team);
    return team;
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
      this.present(d);
      this.sim.buy(d.pid, msg.item);
    });
    this.onMessage(MSG.SKINS, (client, msg: unknown) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !c.chatLimiter.take(`skins:${client.sessionId}`, 0.25)) return;
      d.wantSkins = sanitizeSkins(msg);
      this.wish(d);
    });
    this.onMessage(MSG.WEAR, (client, msg: unknown) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !c.chatLimiter.take(`wear:${client.sessionId}`, 0.25)) return;
      d.wantWear = sanitizeWear(msg);
      this.wish(d);
    });
    this.onMessage(MSG.FRAME, (client, msg: { id?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !c.chatLimiter.take(`frame:${client.sessionId}`, 0.25)) return;
      d.wantFrame = msg?.id;
      this.applyLook(d);
      // Auf der Basis ändert man Titel und Karte: die Plakette nachladen
      if (this.lobby && d.careerLoaded) void this.loadCareer(d);
    });
    this.onMessage(MSG.LOOKS, (client, msg: unknown) => {
      const d = this.clientsBy.get(client.sessionId);
      const p = d && this.sim.players.get(d.pid);
      if (p && c.chatLimiter.take(`looks:${client.sessionId}`, 0.25)) this.sim.setLooks(p, sanitizeLooks(msg));
    });
    if (this.lobby)
      this.onMessage(MSG.HUB, (client, msg: HubWish) => {
        const d = this.clientsBy.get(client.sessionId);
        const p = d && this.sim.players.get(d.pid);
        if (!p || !c.chatLimiter.take(`hub:${client.sessionId}`, 0.25)) return;
        this.present(d);
        (this.sim.mode as HubMode).request(p, msg);
      });
    this.onMessage(MSG.TEAM, (client, msg: { team?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || !(this.teams5 || this.lobby)) return;
      const team = msg?.team === 1 || msg?.team === 2 ? msg.team : null;
      const p = this.sim.players.get(d.pid);
      if (!team || !p || p.team === team) return;
      // Auf der Basis bestimmt die Seite nur, welche Figur man trägt
      if (this.lobby) return void (c.chatLimiter.take(`team:${client.sessionId}`, 0.25) && this.sim.joinTeam(p, team));
      const humans = (t: Team) => [...this.sim.players.values()].filter((x) => x.team === t && !x.bot).length;
      if (humans(team) >= this.targetPerTeam) {
        client.send(MSG.EVENTS, packEvents([{ e: 'msg', text: 'Team ist voll', kind: 'warn' }]));
        return;
      }
      if (p.alive) this.sim.killPlayer(p, null, 'teamwechsel', false, false, true);
      this.sim.joinTeam(p, team);
      p.hasBomb = false;
      this.balanceBots();
      this.sim.msg(`${p.name} wechselt das Team`);
    });
    this.onMessage(MSG.ORDER, (client, msg: { id?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || typeof msg?.id !== 'string' || msg.id.length > 8) return;
      if (!c.chatLimiter.take(`order:${client.sessionId}`, 0.25)) return;
      this.present(d);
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
      const raw = msg.text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
      if (!raw) return;
      this.present(d);
      const warn = (t: string) => client.send(MSG.EVENTS, packEvents([{ e: 'msg', text: t, kind: 'warn' }]));
      const ban = this.chatBan(d.userId);
      if (ban) return warn(`Dein Chat ist gesperrt, noch ${remaining(ban - Date.now())}`);
      const strikes = this.strikes.get(d.userId) ?? 0;
      if (strikes >= CHAT_STRIKES) return warn('Dein Chat ist für dieses Match aus (zu viele gesperrte Wörter)');
      const { text, hits } = cleanChat(raw);
      this.said.push({ userId: d.userId, at: Date.now(), team: !!msg.team, text: raw });
      if (this.said.length > 300) this.said.shift();
      if (hits) {
        this.strikes.set(d.userId, strikes + 1);
        const left = CHAT_STRIKES - strikes - 1;
        warn(left ? `Bitte bleib fair. Noch ${left === 1 ? 'eine solche Nachricht' : `${left} solche Nachrichten`}, dann ist dein Chat für dieses Match aus.` : 'Dein Chat ist jetzt für dieses Match aus.');
      }
      const ev = { e: 'msg', text, kind: 'chat', from: p.name, p: p.id, team: !!msg.team, teamId: p.team, ...(!!msg.team && p.alive && { at: placeName(this.sim.map, p.move.pos) }) } as SimEvent;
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
      // Beleg für den Prüfer: Messwerte zum Zielen bzw. die letzten Nachrichten der gemeldeten Person
      const lines = reason === 'abuse' ? this.said.filter((s) => s.userId === target.userId).slice(-12) : [];
      const metrics = reason === 'aim' || reason === 'wall' ? (this.aim?.report(target.id) ?? null) : lines.length ? { chat: lines.map(({ at, team, text }) => ({ at, team, text })) } : null;
      void c.store
        .saveReport({ matchId: this.matchId, reporterId: d.userId, targetId: target.userId ?? null, targetName: target.name, reason, auto: false, metrics, at: Date.now() })
        .then(() => reply(`Danke – ${target.name} wurde gemeldet (${REPORT_REASONS[reason]}). Meldungen werden manuell geprüft.`))
        .catch((e) => {
          this.reported.delete(key);
          console.error('[report] konnte nicht gespeichert werden', e);
          reply('Meldung konnte nicht gespeichert werden', 'warn');
        });
    });
    this.onMessage(MSG.VOTE, (client, msg: { call?: unknown; target?: unknown; yes?: unknown }) => {
      const d = this.clientsBy.get(client.sessionId);
      const p = d && this.sim.players.get(d.pid);
      if (!p || !c.chatLimiter.take(`vote:${client.sessionId}`, 0.5)) return;
      this.present(d);
      if (msg?.call === 'kick' || msg?.call === 'surrender' || msg?.call === 'timeout') return this.callVote(client, d, msg.call, msg.target);
      const v = this.voteOf(p.id);
      if (v && typeof msg?.yes === 'boolean' && castVote(v, p.id, msg.yes)) this.checkVotes();
    });
    // Fertig geladen: Das meldet der Client in jedem Modus. Ohne Empfänger würde Colyseus ihn trennen; gewartet wird nur in den Trupp-Modi
    this.onMessage(MSG.READY, (client) => {
      if (!this.crew) return;
      this.crowd.ready(client.sessionId);
      this.sim.waiting = this.crowd.waiting(Date.now());
    });
    if (this.crew) {
      this.onMessage(MSG.AGAIN, async (client, msg?: AgainWish) => {
        const d = this.heard(client);
        if (!d || !c.chatLimiter.take(`again:${client.sessionId}`, 0.25)) return;
        if (Number.isInteger(msg?.tier)) await this.pickTier(client, d, msg!.tier!).catch((e) => console.error('[match] Schichtstufe konnte nicht geprüft werden', e));
        if (msg?.go !== false && this.clientsBy.has(client.sessionId)) this.wantsMore(client, d);
      });
      this.onMessage(MSG.SHIFT, (client, msg: ShiftWish) => {
        const d = this.clientsBy.get(client.sessionId),
          { mode } = this.sim;
        if (!d || !(mode instanceof ShiftMode) || !c.chatLimiter.take(`shift:${client.sessionId}`, 0.25)) return;
        this.present(d);
        mode.wish(d.pid, msg);
      });
    }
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
      const me = this.voiceParty(this.sim.players.get(d.pid));
      const other = this.voiceParty(this.sim.players.get(to));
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
        if (this.crowd.stale(client.sessionId, wall)) client.leave(CloseCode.CONSENTED, 'Zu lange untätig');
        if (!d || this.crowd.isOut(client.sessionId) || !this.listening(client, d)) continue;
        const team: Team = this.sim.players.get(d.pid)?.team ?? 0;
        let r = byTeam.get(team);
        if (!r) byTeam.set(team, (r = this.sim.roster(team)));
        const w = d.rosterWire.write(r);
        if (w) client.send(MSG.ROSTER, w);
        this.checkIdle(client, d);
        const own = this.sim.players.get(d.pid);
        if (own && this.sim.mode instanceof CurfewMode && !this.ended && !this.late.has(d.userId)) {
          const t = this.sim.mode.tally(own),
            key = JSON.stringify(t);
          if (key !== d.tally) client.send(MSG.TALLY, t);
          d.tally = key;
        }
      }
      if (this.crew) {
        this.sim.waiting = this.crowd.waiting(wall);
        if (this.ended) this.nextRound();
      }
      if (this.votes.length) this.checkVotes();
    }
    this.failing = 0;
    if (wall - this.metaAt > 2000) void this.updateMeta();
    if (this.ranked && !this.noShowChecked && wall - this.createdAt > getContext().noShowSec * 1000) void this.checkNoShows();
    if (this.ended && !this.crew && wall - this.endedAt > (this.modeId === 'zombie' ? 15000 : 25000)) {
      if (this.modeId === 'zombie' && this.clients.length > 0) this.restart(this.rotationMaps[(this.rotationMaps.indexOf(this.sim.map.id) + 1) % this.rotationMaps.length]);
      else void this.disconnect();
    }
  }

  private sendSnapshots() {
    const events = this.sim.takeEvents();
    const shared = this.sim.sharedSnapshot();
    this.rec?.capture(events, shared);
    for (const client of this.clients) {
      const d = this.clientsBy.get(client.sessionId);
      if (!d || this.crowd.isOut(client.sessionId) || !this.listening(client, d)) continue;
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
      teamHumans: [1, 2].map((t) => ps.filter((p) => !p.bot && p.team === t).length) as [number, number],
      bots: ps.filter((p) => p.bot).length,
      max: this.maxClients,
      phase: r.phase,
      score: r.score,
      ranked: this.ranked,
      version: GAME.version,
      ...this.seatMeta(),
    };
    getContext().metrics.setPlayers(this.roomId, meta.humans, meta.bots);
    await this.setMetadata(meta);
  }

  private seatMeta(): Pick<ServerMeta, 'open' | 'fit' | 'tier'> {
    if (!this.crew) return {};
    const free = [0, 0, 0, 0];
    for (const p of this.sim.players.values()) if (p.bot && !p.away) free[p.squad ?? 0]++;
    return { open: this.ended || stillEarly(this.sim), fit: Math.max(...free), ...(this.modeId === 'shift' && { tier: this.tier }) };
  }

  // ------------------------------------------------------------------ Matchende

  private buildResult(winner: Team): MatchResult {
    const r = this.sim.mode.roundInfo(null);
    const { mode } = this.sim;
    return {
      ...(mode instanceof CurfewMode && mode.result && { curfew: mode.result }),
      ...(mode instanceof ShiftMode && mode.result && { shift: mode.result }),
      matchId: this.matchId,
      mode: this.modeId,
      ranked: this.ranked,
      mapId: this.sim.map.id,
      winner,
      score: mode instanceof ShiftMode ? [mode.wave, SHIFT.waves] : r.score,
      rounds: r.round,
      durationSec: Math.round((Date.now() - this.createdAt) / 1000),
      players: [...this.sim.players.values()]
        .filter((p) => p.team !== 0)
        .map((p) => ({ ...resultRow(p), userId: p.userId, abandoned: p.abandoned })),
    };
  }

  private async handleMatchEnd(winner: Team) {
    if (this.ended) return;
    this.ended = true;
    this.endedAt = Date.now();
    this.crowd.end(this.endedAt);
    this.night = nextNight(this.sim);
    this.againKey = '';
    const c = getContext();
    const { sim } = this;
    const result = this.buildResult(winner);
    this.savedResult = result;
    // Benutzer-IDs gehen niemanden etwas an, auch nicht in der Aufzeichnung
    const open: MatchResult = { ...result, players: result.players.map(({ userId: _u, ...rest }) => rest) };
    const replay = this.rec?.finish(open) ?? Promise.resolve(null);
    this.rec = null;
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
    for (const p of result.players) {
      const e = extra.get(p.id);
      if (e) e.supply = supplyGain({ durationSec: result.durationSec, won: matchWon(result, p), kills: p.kills, mvps: p.mvps, abandoned: p.abandoned });
    }
    const log = { serverName: this.serverName, rounds: result.rounds };
    const saved = await persist(() => c.store.saveMatch(result, extra, log), c.saveRetry.quick);
    // Die Spieler warten nicht länger; im Hintergrund versucht es der Server weiter, auch wenn der Raum längst zu ist
    const later = saved
      ? Promise.resolve(true)
      : persist(() => c.store.saveMatch(result, extra, log), c.saveRetry.slow).then((ok) => {
          if (!ok) void c.errors.server('raum', new Error('Match-Ergebnis nach allen Versuchen nicht gespeichert'), `${result.mode} ${result.mapId}`);
          return ok;
        });
    // Das Ergebnis wartet nicht auf die Aufzeichnung
    Promise.all([replay, later]).then(([f, ok]) => (f && ok ? c.store.saveReplay(result.matchId, f) : undefined)).catch((e: unknown) => console.error('[match] Aufzeichnung konnte nicht gespeichert werden', e));
    const books = await this.settle(result, sim);
    const fresh = new Map<ClientData, string[]>();
    const bags = new Map<ClientData, Supply>();
    if (saved)
      await Promise.all(
        [...this.clientsBy.values()].map(async (d) => {
          fresh.set(d, await this.loadCareer(d));
          await c.store.inventory(d.userId).then((i) => bags.set(d, i.supply), () => {});
        }),
      );
    for (const client of this.clients) {
      const d = this.clientsBy.get(client.sessionId);
      if (!d) continue;
      // Verstecktes MMR: nur Rang und Richtung werden übertragen, nicht der Zahlenwert.
      const supply = bags.get(d);
      client.send(MSG.RESULT, { result: open, you: d.pid, saved, ...personal.get(d.pid), unlocks: fresh.get(d) ?? [], ...(supply && { supply, gain: extra.get(d.pid)?.supply ?? 0 }), ...books.get(d), ...(this.late.has(d.userId) && { late: true }) });
    }
    for (const p of result.players) if (p.userId) this.forgetMatch(p.userId);
    // Aim-Analyse: auffällige Werte als automatische Meldung zur manuellen Prüfung speichern (keine Sperre)
    for (const r of this.aim?.flagged() ?? []) {
      try {
        await c.store.saveReport({ matchId: this.matchId, reporterId: null, targetId: r.userId ?? null, targetName: r.name, reason: 'auto_aim', auto: true, metrics: r, at: Date.now() });
      } catch (e) {
        console.error('[report] automatische Meldung fehlgeschlagen', e);
      }
    }
    this.settled = true;
    if (!this.ranked && !this.crew && this.modeId !== 'zombie') await this.lock();
  }

  /** Akte, Ruf, Aufträge und Kistenmarken auf die Konten derer buchen, die bis zum Schluss dabei waren */
  private async settle(result: MatchResult, sim: Simulation) {
    const { store } = getContext(),
      { mode } = sim,
      out = new Map<ClientData, Settled>();
    await Promise.all(
      [...this.clientsBy.values()].map(async (d) => {
        const p = sim.players.get(d.pid);
        if (!p || p.bot || this.late.has(d.userId) || this.byUser.get(d.userId) !== d.pid) return;
        let s: Settle | null = null;
        if (mode instanceof CurfewMode && result.curfew) s = { mode: 'curfew', res: result.curfew, id: d.pid, stats: { ...mode.stats(d.pid) }, tool: mode.loot(d.pid).tool };
        else if (mode instanceof ShiftMode && result.shift) s = { mode: 'shift', res: result.shift, id: d.pid, up: mode.roundInfo(p).sf!.up };
        // Wer später dazukam, bekommt nur seine eigene Zeit angerechnet
        const t = fileTally(result, d.pid);
        if (t) t.secs = Math.min(t.secs, Math.round((this.endedAt - (this.since.get(d.userId) ?? this.endedAt)) / 1000));
        if (!s && !t) return;
        try {
          const r = await store.settle(d.userId, result.matchId, s, t);
          if (r) out.set(d, r);
        } catch (e) {
          console.error('[match] Fortschritt konnte nicht gespeichert werden', e);
        }
      }),
    );
    return out;
  }

  /** Neue Runde im selben Raum: Zombie Escape auf der nächsten Map, SPERRSTUNDE und LETZTE SCHICHT mit allen, die weiterspielen */
  private restart(mapId: string, only?: Set<string>, night?: number) {
    const names = new Map<string, string>();
    for (const d of this.clientsBy.values()) names.set(d.userId, this.sim.players.get(d.pid)?.name ?? d.name);
    this.createSim(mapId, undefined, night);
    this.matchId = `${this.modeId}-${this.roomId}-${Date.now().toString(36)}`;
    this.createdAt = Date.now();
    this.votes = [];
    this.byUser.clear();
    this.late.clear();
    this.since.clear();
    // Frei gehaltene Plätze gehören zur alten Runde; wer jetzt zurückkommt, steigt neu ein
    for (const uid of [...this.held.keys()]) {
      this.releaseSeat(uid);
      this.forgetMatch(uid);
    }
    const all = [...this.clientsBy].filter(([sid]) => !only || only.has(sid)),
      size = (d: ClientData) => (d.group ? all.filter(([, x]) => x.group === d.group).length : 1);
    for (const [sid, d] of this.clientsBy)
      if (only && !only.has(sid)) {
        d.pid = 0;
        d.missed = d.droppedAt !== undefined;
      }
    // Gruppen zuerst, solange noch ganze Trupps frei sind
    for (const [sid, d] of all.sort((a, b) => size(b[1]) - size(a[1]))) {
      const name = names.get(d.userId)!;
      const p = this.crew ? this.takeSeat(d.userId, name, d.group ? { id: d.group, size: size(d) } : undefined) : this.sim.addPlayer({ name, userId: d.userId });
      if (p) this.seated(this.clients.get(sid), d, p);
      else d.pid = 0;
    }
    if (this.botFill) this.balanceBots();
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

export class HubRoom extends MatchRoom {
  protected override modeId: ModeId = 'hub';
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
export class CurfewRoom extends MatchRoom {
  protected override modeId: ModeId = 'curfew';
}
export class ShiftRoom extends MatchRoom {
  protected override modeId: ModeId = 'shift';
}
export class RankedRoom extends MatchRoom {
  protected override modeId: ModeId = 'competitive';
  protected override ranked = true;
}


