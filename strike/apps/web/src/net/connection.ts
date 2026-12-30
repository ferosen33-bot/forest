import { Island } from './island';
import { roomPossible } from './roomLink';
import { Client, CloseCode, type Room } from '@colyseus/sdk';
import {
  CURFEW,
  CurfewMode,
  SHIFT,
  ShiftMode,
  GAME,
  MSG,
  sanitizeLooks,
  sanitizeSkins,
  type LookWish,
  HubMode,
  type HubWish,
  Simulation,
  TICK_DT,
  type MatchInfo,
  type MatchResult,
  type ModeId,
  NadePractice,
  type NadeWish,
  isFragMode,
  MODE_NAMES,
  type ReportReasonId,
  type RosterEntry,
  type SimEvent,
  type Snapshot,
  type Team,
  type UserCmd,
  ownedFrame,
  ownedSkins,
  ownedWear,
  type Supply,
  type Wear,
  RosterReader,
  SnapReader,
  unpackEvents,
  type WireEvent,
  type WireRoster,
  type WireSnap,
  placeName,
  type VoteKind,
  type VoteState,
  levelOf,
  toolsAt,
  type AgainState,
  type AgainWish,
  type NightReport,
  type ShiftReport,
  type ShiftWish,
  type NightTally,
  resultRow,
  type DossierReport,
} from '@strike/shared';
import { deviceCareer } from '../career';
import { deviceBadge } from '../dossier';
import { nightBook } from '../night';
import { shiftBook } from '../shift';
import { api, serverBase, session, type Books } from './api';
import { LocalRecording, type ReplayConnection } from './replay';
import type { VoiceSignal } from './voice';

export type InfoMsg = MatchInfo & { serverName?: string; roomId?: string };
export interface ResultMsg {
  result: MatchResult;
  you: number;
  saved?: boolean;
  rankBefore?: string;
  rankAfter?: string;
  progressBefore?: number;
  progressAfter?: number;
  placement?: string;
  mmrChange?: 'up' | 'down' | 'same';
  offline?: boolean;
  /** Freunde-Spiel im Artefakt (Host im Browser, nichts wird gespeichert) */
  friends?: boolean;
  /** durch dieses Match neu freigeschaltet (IDs aus rewards.ts) */
  unlocks?: string[];
  /** Nachschub durch dieses Match und der Stand danach */
  gain?: number;
  supply?: Supply;
  /** SPERRSTUNDE: Abrechnung der Nacht (Ruf, Aufträge, Vitrine) auf diesem Gerät */
  night?: NightReport;
  /** LETZTE SCHICHT: Abrechnung des Laufs auf diesem Gerät */
  shift?: ShiftReport;
  /** Online: der Fortschritt des Kontos danach; `late` = zu spät eingestiegen, diese Runde zählt nicht dafür */
  /** Abrechnung der Akte (Stufe, Waffen, Aufträge): vom Server oder von diesem Gerät */
  file?: DossierReport;
  books?: Books;
  late?: boolean;
}
export type ConnStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface ConnHandlers {
  onInfo(i: InfoMsg): void;
  onSnapshot(s: Snapshot): void;
  onEvents(e: SimEvent[]): void;
  onRoster(r: RosterEntry[]): void;
  onResult(r: ResultMsg): void;
  onPong(clientT: number, serverTick: number): void;
  onStatus(s: ConnStatus, msg?: string): void;
  /** Nur online: Sprachchat-Konfiguration, erlaubte Partner und Signalisierung */
  onVoiceCfg?(c: { ice: RTCIceServer[] }): void;
  onVoicePeers?(pids: number[]): void;
  onVoiceSignal?(from: number, d: VoiceSignal): void;
  /** Nur online: Stand der Abstimmung im Team; Sekunden bis zum Rauswurf wegen Untätigkeit (0 = keine Warnung) */
  onVote?(v: VoteState): void;
  onIdle?(left: number): void;
  /** SPERRSTUNDE, LETZTE SCHICHT mit anderen: wer noch eine Runde will */
  onAgain?(s: AgainState): void;
  /** Nur Aufzeichnung: Sprung an eine andere Stelle; alles Bisherige gilt nicht mehr */
  onJump?(): void;
}

/** Gemeinsame Schnittstelle für Online-Server und lokale (Offline-)Simulation. */
export interface GameConnection {
  readonly kind: 'local' | 'online' | 'replay';
  readonly label: string;
  /** Ticks zwischen zwei Snapshots, falls abweichend von GAME.snapshotEvery (Freunde-Spiel). */
  readonly snapEvery?: number;
  setHandlers(h: ConnHandlers): void;
  sendCmds(cmds: UserCmd[]): void;
  buy(item: string): void;
  chat(text: string, team: boolean): void;
  /** Ansage aus dem Funkmenü */
  order(id: string): void;
  /** Nur online: Spieler melden (Server speichert die Meldung zur manuellen Prüfung) */
  report?(target: number, reason: ReportReasonId): void;
  /** Nur online: WebRTC-Signal an einen Teamkameraden (der Server leitet nur innerhalb des Teams weiter) */
  voiceSignal?(to: number, d: VoiceSignal): void;
  /** Nur online: Abstimmung beantragen bzw. abstimmen */
  callVote?(kind: VoteKind, target?: number): void;
  castVote?(yes: boolean): void;
  team(t: Team): void;
  ping(rtt: number): void;
  /** Nur lokal: Simulation weiterlaufen lassen (wird vom Game-Loop aufgerufen). */
  pump?(dtSec: number): void;
  /** Nur lokal: Zugriff für Debug-Anzeigen (Server-Abweichung = 0, aber Hitboxen der Gegner) */
  readonly localSim?: Simulation;
  /**
   * Granatenübung: Rechenwerk für Wurfstellen und Vorschau in diesem Browser und die Wünsche an die Simulation
   * (hinspringen, zurück, aufräumen, teilen). false = sicher abgelehnt
   */
  readonly nades?: NadePractice;
  nade?(wish: NadeWish): boolean;
  /** Basis: Schnellreise oder Geste */
  hub?(wish: HubWish): void;
  /** Nur lokal, SPERRSTUNDE: was die Nacht bisher gebracht hat; dieselbe Verbindung noch einmal, für die nächste Nacht */
  nightTally?(): NightTally | null;
  /** LETZTE SCHICHT: Karte wählen, über die nächste Welle abstimmen, bereit melden */
  shift?(w: ShiftWish): boolean;
  again?(): GameConnection | Promise<GameConnection>;
  /** Mit anderen: Zusage für die nächste Runde im selben Raum; false = den Raum gibt es nicht mehr (dann `again`) */
  more?(w: AgainWish): boolean;
  /** Karte ist geladen: Darauf wartet die Vorbereitung */
  ready?(): void;
  /** Neue Runde im selben Raum: Ab hier sammeln, bis das nächste Spiel zuhört */
  hold?(i: InfoMsg): void;
  /** Nur lokal: Leistungstest (feste Kamerafahrt, Spieler schaut nur zu) */
  readonly benchmark?: boolean;
  /** Nur lokal: Grundkurs anzeigen */
  readonly tutorial?: boolean;
  /** Nur Aufzeichnung: Abspielstelle und Steuerung */
  readonly replay?: ReplayConnection;
  /** Dieses Match wird aufgezeichnet (auf dem Server oder auf diesem Gerät) */
  readonly recorded?: boolean;
  /** Eigene Waffen-Skins mitteilen (online an den Server, lokal direkt in die Simulation) */
  setSkins?(skins: Record<string, string>): void;
  setFrame?(id: string): void;
  /** Handschuhe und Kleidung mitteilen */
  setWear?(w: Wear): void;
  /** Gewünschtes Aussehen je Team */
  setLooks?(wish: LookWish): void;
  leave(): Promise<void>;
}

// ------------------------------------------------------------------ Lokal

export interface LocalOptions {
  mode: ModeId;
  mapId: string;
  playerName: string;
  bots: number;
  botSkill: number;
  team?: Team;
  /** Leistungstest: Spieler als Zuschauer, 5 gegen 5 Bots */
  benchmark?: boolean;
  /** Grundkurs in der Trainingsarena (geführte Schritte) */
  tutorial?: boolean;
  /** Granatenübung auf einer Bombenmap (mode 'practice') */
  nades?: boolean;
  /** Letzte Schicht: Schwierigkeit (TIERS) */
  tier?: number;
}

/** So viele Ticks (halbe Sekunde) läuft ein lokales Match schon vor dem Ende des Ladens */
export const HOLD_AFTER = 32;

/**
 * Offline-Modus: Die identische autoritative Simulation läuft im Browser. Ohne Netzwerk, ohne andere Menschen –
 * im UI ausdrücklich als „Offline“ gekennzeichnet. Bots tragen das Präfix „BOT“.
 */
export class LocalConnection implements GameConnection {
  readonly kind = 'local' as const;
  readonly label: string;
  readonly localSim: Simulation;
  readonly benchmark: boolean;
  readonly tutorial: boolean;
  readonly recorded: boolean;
  private h: ConnHandlers | null = null;
  private acc = 0;
  private you: number;
  private rosterAt = 0;
  private ended = false;
  private startedAt = Date.now();
  private rec: LocalRecording | null = null;
  /** Basis im Artefakt: die Figuren der anderen, die die Seite gerade offen haben */
  private island: Island | null = null;
  /** Hinter dem Ladebildschirm steht das Match still: Niemand verpasst die Vorbereitung, weil sein Rechner länger lädt */
  private held: boolean;

  constructor(private readonly o: LocalOptions) {
    this.localSim = new Simulation({ night: o.mode === 'curfew' ? nightBook.get().next : undefined, tier: o.tier, mode: o.mode, mapId: o.mapId, seed: (Math.random() * 2 ** 31) | 0, botSkill: o.botSkill, nades: o.nades, skipWarmup: o.mode === 'practice' || o.mode === 'casual' });
    this.benchmark = !!o.benchmark;
    this.tutorial = !!o.tutorial && o.mode === 'practice';
    this.label = o.mode === 'hub' ? 'Basis' : o.benchmark ? 'Leistungstest (offline)' : this.tutorial ? 'Grundkurs (offline)' : o.nades ? 'Granatenübung (offline)' : o.mode === 'practice' ? 'Offline-Training' : isFragMode(o.mode) || o.mode === 'curfew' || o.mode === 'shift' ? `${MODE_NAMES[o.mode]} gegen Bots` : 'Offline gegen Bots';
    const me = this.localSim.addPlayer({ name: o.playerName || 'Spieler', team: o.benchmark ? 0 : o.team });
    this.you = me.id;
    if (o.benchmark) {
      for (let i = 0; i < 5; i++) {
        this.localSim.addBot(1);
        this.localSim.addBot(2);
      }
    } else if (o.mode === 'zombie') {
      for (let i = 0; i < o.bots; i++) this.localSim.addBot(1);
    } else if (o.mode === 'curfew') {
      // vier Trupps zu dritt; der Modus verteilt sie
      for (let i = 1; i < CURFEW.squads * CURFEW.squadSize; i++) this.localSim.addBot(1);
      const b = nightBook.get();
      (this.localSim.mode as CurfewMode).setTools(me, toolsAt(levelOf(b.fame).level), b.tool);
    } else if (o.mode === 'shift') {
      // Die Mannschaft ist zu viert; wer fehlt, wird durch Bots ersetzt
      for (let i = 1; i < SHIFT.crew; i++) this.localSim.addBot(1);
    } else if (o.mode !== 'practice') {
      const per = Math.max(0, o.bots);
      // Teams auffüllen: eigenes Team per-1, Gegner per
      for (let i = 0; i < per; i++) this.localSim.addBot(me.team === 1 ? 2 : 1);
      for (let i = 0; i < per - 1; i++) this.localSim.addBot(me.team);
    } else if (o.bots > 0) {
      for (let i = 0; i < o.bots; i++) this.localSim.addBot(2);
    }
    this.localSim.onMatchEnd = (w) => this.finish(w);
    if (o.mode === 'hub' && roomPossible()) this.island = new Island(this.localSim, me.id);
    if (!o.benchmark && LocalRecording.wanted(this.localSim)) this.rec = new LocalRecording(this.localSim, this.label);
    this.recorded = !!this.rec;
    // Auf der Insel sind andere unterwegs; der Leistungstest bleibt mit seinen alten Werten vergleichbar
    this.held = o.mode !== 'hub' && !o.benchmark;
  }

  /** Die Karte steht, es kann losgehen */
  ready() {
    if (!this.held) return;
    this.held = false;
    this.acc = 0;
    this.startedAt = Date.now();
  }

  setHandlers(h: ConnHandlers) {
    this.h = h;
    h.onStatus('connected');
    h.onInfo({ ...this.localSim.matchInfo(this.you, 'offline'), serverName: this.label });
    h.onRoster(this.localSim.roster(this.localSim.players.get(this.you)?.team ?? 0));
  }

  setSkins(skins: Record<string, string>) {
    const p = this.localSim.players.get(this.you);
    if (p) p.skins = ownedSkins(sanitizeSkins(skins), deviceCareer.get());
  }
  setFrame(id: string) {
    const p = this.localSim.players.get(this.you);
    if (p) Object.assign(p, { frame: ownedFrame(id, deviceCareer.get()), badge: deviceBadge() });
  }
  setWear(w: Wear) {
    const p = this.localSim.players.get(this.you);
    if (p) p.wear = ownedWear(w, deviceCareer.get());
  }
  setLooks(wish: LookWish) {
    const p = this.localSim.players.get(this.you);
    if (p) this.localSim.setLooks(p, sanitizeLooks(wish));
  }

  nightTally() {
    const m = this.localSim.mode,
      p = this.localSim.players.get(this.you);
    return m instanceof CurfewMode && p ? m.tally(p) : null;
  }
  shift(w: ShiftWish) {
    const m = this.localSim.mode;
    return m instanceof ShiftMode && m.wish(this.you, w);
  }
  again() {
    return new LocalConnection(this.o.mode === 'shift' ? { ...this.o, tier: shiftBook.get().tier } : this.o);
  }

  get nades() {
    return this.localSim.mode instanceof NadePractice ? this.localSim.mode : undefined;
  }
  nade(wish: NadeWish) {
    const p = this.localSim.players.get(this.you);
    return !!p && !!this.nades?.request(p, wish);
  }

  hub(wish: HubWish) {
    const p = this.localSim.players.get(this.you),
      m = this.localSim.mode;
    if (p && m instanceof HubMode && m.request(p, wish) && wish.emote) this.island?.onEmote(wish.emote);
  }

  sendCmds(cmds: UserCmd[]) {
    for (const c of cmds) this.localSim.queueCmd(this.you, c);
  }
  buy(item: string) {
    this.localSim.buy(this.you, item);
  }
  order(id: string) {
    const err = this.localSim.order(this.you, id);
    if (err) this.h?.onEvents([{ e: 'msg', text: err, kind: 'warn' }]);
  }
  chat(text: string, team: boolean) {
    const p = this.localSim.players.get(this.you);
    const t = text.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
    if (p && t) this.localSim.events.push({ e: 'msg', text: t, kind: 'chat', from: p.name, p: p.id, team, ...(team && p.alive && { at: placeName(this.localSim.map, p.move.pos) }) });
    if (p && t) this.island?.onChat(t);
  }
  team(t: Team) {
    const p = this.localSim.players.get(this.you);
    const lobby = this.localSim.modeId === 'hub'; // dort wechselt nur die Figur
    if (!p || p.team === t || !(this.localSim.modeId === 'casual' || lobby || isFragMode(this.localSim.modeId))) return;
    if (p.alive && !lobby) this.localSim.killPlayer(p, null, 'teamwechsel', false, false, true);
    this.localSim.joinTeam(p, t);
  }
  ping() {
    this.h?.onPong(performance.now(), this.localSim.tick);
  }

  pump(dt: number) {
    if (!this.h) return;
    this.acc += Math.min(dt, 0.25);
    let n = 0;
    while (this.acc >= TICK_DT && n < 8) {
      // Ein kurzer Anlauf muss sein: Erst mit den Figuren im Bild lassen sich ihre Shader vorbereiten
      if (this.held && this.localSim.tick >= HOLD_AFTER) break;
      this.localSim.step();
      this.island?.step();
      this.acc -= TICK_DT;
      n++;
      if (this.localSim.tick % GAME.snapshotEvery === 0) {
        const ev = this.localSim.takeEvents();
        const shared = this.localSim.sharedSnapshot();
        this.rec?.capture(ev, shared);
        if (ev.length) this.h.onEvents(ev);
        this.h.onSnapshot(this.localSim.snapshotFor(this.you, shared));
      }
    }
    const now = performance.now();
    if (now - this.rosterAt > 1000) {
      this.rosterAt = now;
      this.h.onRoster(this.localSim.roster(this.localSim.players.get(this.you)?.team ?? 0));
    }
  }

  private finish(winner: Team) {
    if (this.ended) return;
    this.ended = true;
    const r = this.localSim.mode.roundInfo(null);
    const result: MatchResult = {
      matchId: 'offline',
      mode: this.localSim.modeId,
      ranked: false,
      mapId: this.localSim.map.id,
      winner,
      ...(this.localSim.mode instanceof CurfewMode && this.localSim.mode.result ? { curfew: this.localSim.mode.result } : null),
      ...(this.localSim.mode instanceof ShiftMode && this.localSim.mode.result ? { shift: this.localSim.mode.result } : null),
      score: r.score,
      rounds: r.round,
      durationSec: Math.round((Date.now() - this.startedAt) / 1000),
      players: [...this.localSim.players.values()].map(resultRow),
    };
    this.saveRecording(result);
    setTimeout(() => this.h?.onResult({ result, you: this.you, offline: true, saved: false }), 0);
  }
  private saveRecording(result?: MatchResult) {
    this.rec?.save(result);
    this.rec = null;
  }

  async leave() {
    this.island?.leave();
    this.saveRecording();
    this.h?.onStatus('disconnected', 'Verlassen');
    this.h = null;
  }
}

// ------------------------------------------------------------------ Online

let sdk: Client | null = null;
export function colyseus(): Client {
  if (!sdk) {
    // Im Vite-Dev-Server wird Colyseus über den Proxy-Pfad /colyseus erreicht (WebSocket-Weiterleitung).
    const viaProxy = import.meta.env.DEV && !import.meta.env.VITE_SERVER_URL;
    sdk = new Client(serverBase() + (viaProxy ? '/colyseus' : ''));
  }
  sdk.auth.token = session.token() ?? '';
  return sdk;
}

/** Wartezeiten vor den Versuchen, einem Match neu beizutreten (ms) */
const REJOIN_WAITS = [200, 1000, 2000, 4000, 6000, 8000];
/** Schließcodes, nach denen der Platz im Match noch frei gehalten wird: Leitung weg bzw. Sitzung nicht wiederherstellbar */
const LOST = new Set<number>([CloseCode.ABNORMAL_CLOSURE, CloseCode.FAILED_TO_RECONNECT]);
/** Mindestabstand der Lesebestätigungen (ms) */
const ALIVE_EVERY = 1000;

export class OnlineConnection implements GameConnection {
  readonly kind = 'online' as const;
  readonly recorded = true;
  label = 'Online';
  room!: Room;
  private h: ConnHandlers | null = null;
  private buffered: { type: string; msg: unknown }[] = [];
  private left = false;
  private status: [ConnStatus, string?] = ['connected'];
  /** Raum verloren, neuer Beitritt läuft: Eingaben verfallen */
  private away = false;
  private aliveAt = 0;
  private aliveTimer: ReturnType<typeof setTimeout> | undefined;
  private voiceCfg: { ice: RTCIceServer[] } | null = null;
  private tally: NightTally | null = null;
  /** zuletzt gespielt: für eine neue Runde, wenn es den Raum nicht mehr gibt */
  private last: { mode: ModeId; tier?: number } | null = null;

  constructor(
    room: Room,
    private join: (roomId: string) => Promise<Room> = (id) => colyseus().joinById(id, {}),
  ) {
    this.bind(room);
  }

  private bind(room: Room) {
    this.room = room;
    this.away = false;
    room.reconnection.minUptime = 500;
    room.reconnection.maxRetries = 20;
    const on = (type: string, fn: (m: any) => void) =>
      room.onMessage(type, (m: unknown) => {
        if (this.h) fn(m);
        else this.buffered.push({ type, msg: m });
      });
    on(MSG.INFO, (m: InfoMsg) => {
      this.tally = null;
      this.h!.onInfo(this.seen(m));
    });
    // Sofort entschlüsseln (jede Nachricht baut auf der vorigen auf), auch solange noch niemand zuhört
    const reader = new SnapReader();
    let asked = 0;
    room.onMessage(MSG.SNAP, (m: WireSnap) => {
      const s = reader.read(m);
      this.alive();
      if (!s) {
        const now = performance.now();
        if (now - asked > 1200) {
          asked = now;
          this.send(MSG.RESYNC);
        }
      } else if (this.h) this.h.onSnapshot(s);
      else this.buffered.push({ type: MSG.SNAP, msg: s });
    });
    on(MSG.EVENTS, (m: WireEvent[]) => this.h!.onEvents(unpackEvents(m)));
    const roster = new RosterReader();
    room.onMessage(MSG.ROSTER, (m: WireRoster) => {
      const r = roster.read(m);
      if (!r) return;
      if (this.h) this.h.onRoster(r);
      else this.buffered.push({ type: MSG.ROSTER, msg: r });
    });
    on(MSG.RESULT, (m) => this.h!.onResult(m));
    on(MSG.PONG, (m: { t: number; st: number }) => this.h!.onPong(m.t, m.st));
    on(MSG.VOICE_CFG, (m: { ice: RTCIceServer[] }) => {
      this.voiceCfg = m;
      this.h!.onVoiceCfg?.(m);
    });
    on(MSG.AGAIN, (m: AgainState) => this.h!.onAgain?.(m));
    room.onMessage(MSG.TALLY, (m: NightTally) => (this.tally = m));
    on(MSG.VOICE_PEERS, (m: number[]) => this.h!.onVoicePeers?.(m));
    on(MSG.VOICE_SIGNAL, (m: { from: number; d: VoiceSignal }) => this.h!.onVoiceSignal?.(m.from, m.d));
    // Flüchtig: Was niemand sieht, muss nicht nachgereicht werden
    room.onMessage(MSG.VOTE, (m: VoteState) => this.h?.onVote?.(m));
    room.onMessage(MSG.IDLE, (m: { left: number }) => this.h?.onIdle?.(m.left));
    let error = '';
    room.onDrop(() => this.setStatus('reconnecting', 'Verbindung unterbrochen – verbinde neu …'));
    room.onReconnect(() => {
      this.setStatus('connected');
      this.send(MSG.RESYNC);
    });
    room.onLeave((code: number, reason?: string) => {
      this.away = true;
      if (this.left) return;
      if (LOST.has(code)) void this.rejoin(error);
      else this.setStatus('disconnected', code === CloseCode.CONSENTED ? reason || 'Vom Server beendet' : code === CloseCode.WITH_ERROR ? 'Dieses Match musste wegen eines Serverfehlers beendet werden. Es zählt nicht.' : error || `Verbindung getrennt (Code ${code})`);
    });
    // Ein Fehler beendet die Verbindung nicht von selbst; tut er es doch, folgt onLeave
    room.onError((code: number, message?: string) => {
      error = `Fehler ${code}: ${message ?? ''}`;
      console.warn('[verbindung]', error);
    });
  }

  private setStatus(s: ConnStatus, msg?: string) {
    this.status = [s, msg];
    this.h?.onStatus(s, msg);
  }

  /**
   * Die Sitzung ist verloren, der Platz im Match aber nicht: Der Server hält ihn eine Weile frei und gibt dem Konto beim
   * erneuten Beitritt denselben Spieler zurück (siehe MatchRoom.holdSeat).
   */
  private async rejoin(why: string) {
    this.setStatus('reconnecting', 'Verbindung verloren – trete dem Match neu bei …');
    for (const ms of REJOIN_WAITS) {
      await new Promise((r) => setTimeout(r, ms));
      if (this.left) return;
      try {
        const room = await this.join(this.room.roomId);
        if (this.left) return void room.leave(true);
        this.bind(room);
        this.setStatus('connected');
        return;
      } catch (e) {
        why = (e as Error).message;
        if (/not found/.test(why)) {
          why = 'Das Match ist beendet';
          break;
        }
      }
    }
    if (!this.left) this.setStatus('disconnected', why);
  }

  /**
   * Bestätigt dem Server, dass die Seite empfangene Daten auch verarbeitet. Bleibt das aus, pausiert er, statt den Browser
   * mit ungelesenen Daten zu füllen, bis dieser keine Pings mehr beantwortet. Immer mit Nachzügler: Nach dem letzten
   * gelesenen Snapshot folgt garantiert eine Bestätigung, sonst käme eine Sendepause nie zum Ende.
   */
  private alive() {
    if (this.aliveTimer !== undefined) return;
    this.aliveTimer = setTimeout(
      () => {
        this.aliveTimer = undefined;
        this.aliveAt = performance.now();
        this.send(MSG.ALIVE);
      },
      Math.max(0, this.aliveAt + ALIVE_EVERY - performance.now()),
    );
  }

  private send(type: string, msg?: unknown) {
    if (!this.away) this.room.send(type, msg);
  }

  setHandlers(h: ConnHandlers) {
    this.h = h;
    h.onStatus(...this.status);
    const b = this.buffered;
    this.buffered = [];
    for (const x of b) {
      // erneut durch die Handler leiten
      if (x.type === MSG.INFO) h.onInfo(this.seen(x.msg as InfoMsg));
      else if (x.type === MSG.SNAP) h.onSnapshot(x.msg as Snapshot);
      else if (x.type === MSG.EVENTS) h.onEvents(unpackEvents(x.msg as WireEvent[]));
      else if (x.type === MSG.ROSTER) h.onRoster(x.msg as RosterEntry[]);
      else if (x.type === MSG.RESULT) h.onResult(x.msg as ResultMsg);
      else if (x.type === MSG.AGAIN) h.onAgain?.(x.msg as AgainState);
      else if (x.type === MSG.VOICE_CFG) h.onVoiceCfg?.((this.voiceCfg = x.msg as { ice: RTCIceServer[] }));
      else if (x.type === MSG.VOICE_PEERS) h.onVoicePeers?.(x.msg as number[]);
      else if (x.type === MSG.VOICE_SIGNAL) h.onVoiceSignal?.((x.msg as { from: number }).from, (x.msg as { d: VoiceSignal }).d);
    }
  }
  private seen(m: InfoMsg) {
    this.label = m.serverName ?? 'Online';
    this.last = { mode: m.mode };
    return m;
  }
  hold(i: InfoMsg) {
    this.h = null;
    this.tally = null;
    this.buffered = [{ type: MSG.INFO, msg: i }, ...(this.voiceCfg ? [{ type: MSG.VOICE_CFG, msg: this.voiceCfg }] : [])];
  }
  ready() {
    this.send(MSG.READY);
  }
  nightTally() {
    return this.tally;
  }
  shift(w: ShiftWish) {
    this.send(MSG.SHIFT, w);
    return true;
  }
  more(w: AgainWish) {
    if (this.away || this.left) return false;
    if (w.tier !== undefined && this.last) this.last.tier = w.tier;
    this.send(MSG.AGAIN, w);
    return true;
  }
  again() {
    return online.play((this.last?.mode ?? 'casual') as AnyMode, { tier: this.last?.tier });
  }
  setSkins(skins: Record<string, string>) {
    this.send(MSG.SKINS, skins);
  }
  setFrame(id: string) {
    this.send(MSG.FRAME, { id });
  }
  setWear(w: Wear) {
    this.send(MSG.WEAR, w);
  }
  setLooks(wish: LookWish) {
    this.send(MSG.LOOKS, wish);
  }

  sendCmds(cmds: UserCmd[]) {
    this.send(MSG.CMD, cmds);
  }
  buy(item: string) {
    this.send(MSG.BUY, { item });
  }
  order(id: string) {
    this.send(MSG.ORDER, { id });
  }
  chat(text: string, team: boolean) {
    this.send(MSG.CHAT, { text, team });
  }
  report(target: number, reason: ReportReasonId) {
    this.send(MSG.REPORT, { target, reason });
  }
  voiceSignal(to: number, d: VoiceSignal) {
    this.send(MSG.VOICE_SIGNAL, { to, d });
  }
  callVote(call: VoteKind, target?: number) {
    this.send(MSG.VOTE, { call, target });
  }
  castVote(yes: boolean) {
    this.send(MSG.VOTE, { yes });
  }
  hub(wish: HubWish) {
    this.send(MSG.HUB, wish);
  }
  team(t: Team) {
    this.send(MSG.TEAM, { team: t });
  }
  ping(rtt: number) {
    this.send(MSG.PING, { t: performance.now(), rtt });
  }
  async leave() {
    this.left = true;
    this.h = null;
    clearTimeout(this.aliveTimer);
    try {
      // Nicht ewig auf die Bestätigung des Servers warten
      await Promise.race([this.room.leave(true), new Promise((r) => setTimeout(r, 1500))]);
    } catch {
      /* bereits getrennt */
    }
  }
}

/** Offene Online-Modi mit Bot-Auffüllung */
export type OpenMode = 'casual' | 'deathmatch' | 'armsrace';
/** Alle offenen Modi des Servers */
export type AnyMode = OpenMode | 'zombie' | 'curfew' | 'shift';
export interface PlayWish {
  /** LETZTE SCHICHT: Schichtstufe */
  tier?: number;
  /** nur mit den eigenen Leuten; freie Plätze behalten Bots */
  closed?: boolean;
}

export const online = {
  /** Begehbare Basis: irgendeine Insel mit freiem Platz */
  async hub() {
    return new OnlineConnection(await colyseus().joinOrCreate('hub', {}));
  },
  async casual(mapId?: string, mode: OpenMode = 'casual') {
    return new OnlineConnection(await colyseus().joinOrCreate(mode, mapId ? { mapId } : {}));
  },
  async createZombie(o: { serverName: string; mapId: string; maxClients: number; private: boolean }) {
    return new OnlineConnection(await colyseus().create('zombie', o));
  },
  /** Mit Karte: der vollste Server dieser Karte mit freiem Platz, sonst ein neuer */
  async quickZombie(mapId?: string) {
    if (mapId) {
      const open = (await api.servers('zombie')).servers.filter((s) => s.mapId === mapId && !s.locked && s.humans < s.max).sort((a, b) => b.humans - a.humans);
      return new OnlineConnection(await (open[0] ? colyseus().joinById(open[0].roomId, {}).catch(() => colyseus().create('zombie', { mapId })) : colyseus().create('zombie', { mapId })));
    }
    return new OnlineConnection(await colyseus().joinOrCreate('zombie', {}));
  },
  /** Der Server sucht ein passendes Match oder öffnet eines und sagt den Platz zu */
  async play(mode: AnyMode, o: PlayWish = {}) {
    return online.reservation((await api.play(mode, o)).reservation);
  },
  /** Dem Match eines Freundes beitreten */
  async joinFriend(friend: string) {
    return online.reservation((await api.playFriend(friend)).reservation);
  },
  async joinById(roomId: string) {
    return new OnlineConnection(await colyseus().joinById(roomId, {}));
  },
  async reservation(res: unknown) {
    return new OnlineConnection(await colyseus().consumeSeatReservation(res as never));
  },
};

// ------------------------------------------------------------------ Ranked-Warteschlange

export interface QueueEvents {
  onStatus(s: { waiting: number; need: number; waited: number; window: number }): void;
  onQueued(s: { rank: string; teamSize: number }): void;
  onReadyCheck(c: { timeout: number; total: number; mapId: string }): void;
  onReadyStatus(s: { accepted: number; total: number }): void;
  /** `out`: die ganze Gruppe ist aus der Suche; ohne `you`/`out` läuft die Suche weiter */
  onReadyFailed(f: { you: boolean; out?: boolean; penaltySec?: number; error?: string }): void;
  onMatch(conn: OnlineConnection, mapId: string): void;
  onError(msg: string): void;
  /** Verbindung zur Warteschlange endgültig weg */
  onLost?(): void;
}

export class RankedQueue {
  private room: Room | null = null;
  private left = false;
  constructor(private ev: QueueEvents) {}
  /** `ticket`: gemeinsame Suche einer Gruppe */
  async join(ticket?: string) {
    const room = await colyseus().joinOrCreate('ranked_queue', ticket ? { ticket } : {});
    if (this.left) return void room.leave(true); // schon wieder abgebrochen
    this.room = room;
    room.onMessage('status', (m: any) => this.ev.onStatus(m));
    room.onMessage('queued', (m: any) => this.ev.onQueued(m));
    room.onMessage('ready_check', (m: any) => this.ev.onReadyCheck(m));
    room.onMessage('ready_status', (m: any) => this.ev.onReadyStatus(m));
    room.onMessage('ready_failed', (m: any) => this.ev.onReadyFailed(m));
    room.onMessage('match', async (m: { reservation: unknown; mapId: string }) => {
      try {
        const conn = await online.reservation(m.reservation);
        await this.leave();
        this.ev.onMatch(conn, m.mapId);
      } catch (e) {
        this.ev.onError(`Match-Beitritt fehlgeschlagen: ${(e as Error).message}`);
      }
    });
    room.onLeave(() => {
      if (this.room !== room) return;
      this.room = null;
      this.ev.onLost?.();
    });
  }
  accept() {
    this.room?.send('accept');
  }
  decline() {
    this.room?.send('decline');
  }
  async leave() {
    this.left = true;
    const r = this.room;
    this.room = null;
    try {
      await r?.leave(true);
    } catch {
      /* */
    }
  }
}
