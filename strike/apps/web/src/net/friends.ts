/**
 * Freunde-Spiel im Claude-Artefakt: Ein Browser („Host“) führt die autoritative Simulation aus – derselbe Code wie im
 * Offline-Modus und auf dem Gameserver. Mitspieler senden nur ihre Eingaben und erhalten Snapshots.
 *
 * Grenzen (ehrlich): Der Host hat volle Kontrolle über das Spiel und kann schummeln; alle Teilnehmer sehen alle Daten
 * des gemeinsamen Kanals. Läuft der Tab des Hosts im Hintergrund, pausiert das Spiel für alle. Nichts wird gespeichert.
 */
import {
  GAME,
  MAPS,
  Simulation,
  TICK_DT,
  sanitizeCmd,
  sanitizeLooks,
  type LookWish,
  type MatchInfo,
  type MatchResult,
  type ModeId,
  NadePractice,
  type NadeWish,
  type RosterEntry,
  type SimEvent,
  type Snapshot,
  type Team,
  type UserCmd,
  ownedFrame,
  ownedSkins,
  ownedWear,
  sanitizeSkins,
  type Wear,
  placeName,
} from '@strike/shared';
import { deviceCareer } from '../career';
import { LocalRecording } from './replay';
import type { ConnHandlers, GameConnection, ResultMsg } from './connection';
import { PRESENCE_LIMIT, decodePacked, encodePacked, getRoom, type NamedRoom, type PeersChange, type RoomLike, type RoomPeer } from './roomLink';

/** Kennung, an der sich Seiten dieses Spiels im gemeinsamen Raum erkennen. */
export const LOBBY_TAG = 'strike';
/** Ticks zwischen zwei Host-Snapshots (64/3 ≈ 21 pro Sekunde, passt in das Presence-Budget der Plattform). */
export const FRIENDS_SNAP_EVERY = 3;
const EVENT_HISTORY = 4;
const CMD_WINDOW = 12;
const ROSTER_EVERY_MS = 1000;
/** Ereignisse, deren Verlust nur Effekte kostet – sie werden nicht wiederholt gesendet. */
/** 'practice' ist hier immer die Granatenübung */
export const FRIENDS_MODES = ['casual', 'deathmatch', 'armsrace', 'zombie', 'practice'] as const;
const PRACTICE_SEATS = 5;
export type FriendsMode = (typeof FRIENDS_MODES)[number];
const COSMETIC = new Set<SimEvent['e']>(['shot', 'impact', 'snd', 'hit', 'tgt', 'nade', 'radio', 'glass']);

export interface LobbyGame {
  code: string;
  host: string;
  mode: ModeId;
  mapId: string;
  humans: number;
  max: number;
  peer: string;
}

export interface Bundle {
  /** Bündelnummer */
  k: number;
  sh: Omit<Snapshot, 'ack' | 'me' | 'r'>;
  r: Snapshot['r'];
  /** pro Teilnehmer (Peer-Label): [Spieler-ID, ack, eigener Zustand, abweichende Rundendaten, Echo der Client-Zeit] */
  p: Record<string, [number, number, Snapshot['me'], Partial<Snapshot['r']> | 0, number]>;
  /** wichtige Ereignisse der letzten Bündel: [laufende Nummer, Ereignisse] */
  ev: [number, SimEvent[]][];
  /** kosmetische Ereignisse dieses Bündels */
  cv: SimEvent[];
  ro?: { 1: RosterEntry[]; 2: RosterEntry[]; 0: RosterEntry[] };
  /** Version der Spielerliste; der Mitspieler bestätigt sie (Presence `rv`), bis dahin schickt der Host `ro` mit jedem Bündel */
  rv?: number;
  inf: Omit<MatchInfo, 'you'>;
  res?: MatchResult;
}

export const cleanName = (raw: unknown) => {
  const s = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim().slice(0, 16) : '';
  return s || 'Spieler';
};

/** Messwerte für Netz-Diagnose (Tests, Entwicklerkonsole): window.__strikeFriends */
export const friendsStats = { built: 0, sent: 0, dropped: 0, encodeMs: 0, recv: 0, applied: 0, decodeMs: 0 };
try {
  (globalThis as { __strikeFriends?: typeof friendsStats }).__strikeFriends = friendsStats;
} catch {
  /* */
}

const randomCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join('');

/** Offene Spiele aus dem gemeinsamen Raum. */
export function lobbyGames(peers: readonly RoomPeer[]): LobbyGame[] {
  const out: LobbyGame[] = [];
  for (const p of peers) {
    const pr = p.presence as { s?: unknown; g?: Record<string, unknown> };
    if (p.sameTab || pr.s !== LOBBY_TAG || !pr.g || typeof pr.g !== 'object') continue;
    const g = pr.g;
    const code = typeof g.c === 'string' && /^[a-z0-9]{3,12}$/.test(g.c) ? g.c : null;
    const mode = FRIENDS_MODES.find((m) => m === g.m) ?? null;
    const mapId = typeof g.map === 'string' && MAPS.some((m) => m.id === g.map) ? g.map : null;
    if (!code || !mode || !mapId) continue;
    out.push({ code, host: cleanName(g.n), mode, mapId, humans: Math.max(0, Math.min(64, Number(g.h) | 0)), max: Math.max(1, Math.min(64, Number(g.mx) | 0)), peer: p.peer });
  }
  return out;
}

/** Ereignis für einen Teilnehmer sichtbar? (gleiche Regeln wie auf dem Gameserver) */
export function visibleTo(e: SimEvent, me: number, teamOf: (id: number) => Team | undefined): boolean {
  switch (e.e) {
    case 'buy':
      return e.p === me || teamOf(e.p) === teamOf(me);
    case 'flash':
    case 'report':
      return e.p === me;
    case 'radio':
      return teamOf(e.p) !== undefined && teamOf(e.p) === teamOf(me);
    case 'msg':
      if (e.kind === 'chat' && e.team) return (e as { teamId?: number }).teamId === teamOf(me);
      return true;
    default:
      return true;
  }
}

function shallowDiff<T extends object>(a: T, base: T): Partial<T> | 0 {
  const d: Partial<T> = {};
  let any = false;
  for (const k of Object.keys(a) as (keyof T)[]) {
    if (JSON.stringify(a[k]) !== JSON.stringify(base[k])) {
      d[k] = a[k];
      any = true;
    }
  }
  for (const k of Object.keys(base) as (keyof T)[]) if (!(k in a)) ((d as Record<string, unknown>)[k as string] = undefined), (any = true);
  return any ? d : 0;
}

/** Kodiert ein Bündel und kürzt es, bis es in das Presence-Objekt passt. Gibt null zurück, wenn es nicht passt. */
export function packBundle(b: Bundle): string | null {
  const budget = PRESENCE_LIMIT - 96;
  const tries: (() => Bundle)[] = [
    () => b,
    () => ({ ...b, cv: b.cv.filter((e) => e.e === 'hit' || e.e === 'shot') }),
    () => ({ ...b, cv: [], ev: b.ev.slice(-2), ro: undefined }),
    () => ({ ...b, cv: [], ev: b.ev.slice(-1), ro: undefined, sh: { t: b.sh.t, pl: b.sh.pl, doors: b.sh.doors, dw: b.sh.dw, gl: b.sh.gl, ct: b.sh.ct, fx: b.sh.fx } }),
  ];
  for (const t of tries) {
    const s = encodePacked(t());
    if (s.length <= budget) return s;
  }
  return null;
}

// ------------------------------------------------------------------ Host

export interface HostOptions {
  mode: FriendsMode;
  mapId: string;
  playerName: string;
  /** Bomben-Modus: Spieler pro Team (mit Bots aufgefüllt). Zombie: Bot-Überlebende. */
  bots: number;
  botSkill: number;
}

/** So lange bleibt ein Mitspieler nach Verbindungsverlust im Spiel (gleiches Peer-Label kann zurückkehren). */
const REJOIN_GRACE_MS = 20000;

interface Remote {
  pid: number;
  peer: string;
  goneAt: number;
  buy: number;
  chat: number;
  order: number;
  team: number;
  nade: number;
  clientT: number;
  /** zuletzt bestätigte Version der Spielerliste */
  rosterAck: number;
}

export class FriendsHost implements GameConnection {
  readonly kind = 'local' as const;
  readonly label: string;
  readonly snapEvery = FRIENDS_SNAP_EVERY;
  readonly recorded: boolean;
  readonly localSim: Simulation;
  private h: ConnHandlers | null = null;
  private acc = 0;
  private you: number;
  private remotes = new Map<string, Remote>();
  private k = 0;
  private evSeq = 0;
  private evHist: [number, SimEvent[]][] = [];
  private cosmetic: SimEvent[] = [];
  private rosterAt = 0;
  private rosterSeq = 0;
  private rosterSig = '';
  private roster: Bundle['ro'] = undefined;
  private ownRosterAt = 0;
  private advertAt = 0;
  private result: MatchResult | null = null;
  private ended = false;
  private startedAt = Date.now();
  private rec: LocalRecording | null = null;
  private unsub: () => void;
  private stopClock: () => void;
  private closed = false;
  dropped = 0;

  constructor(
    private o: HostOptions,
    readonly code: string,
    private lobby: RoomLike,
    private chan: NamedRoom,
  ) {
    this.localSim = new Simulation({ mode: o.mode, mapId: o.mapId, seed: (Math.random() * 2 ** 31) | 0, botSkill: o.botSkill, nades: o.mode === 'practice', skipWarmup: o.mode === 'practice' });
    this.label = `Freunde-Spiel (du hostest · Code ${code})`;
    const me = this.localSim.addPlayer({ name: cleanName(o.playerName), ...(o.mode === 'practice' && { team: 1 }) });
    this.you = me.id;
    this.balanceBots();
    this.localSim.onMatchEnd = (w) => this.finish(w);
    if (LocalRecording.wanted(this.localSim)) this.rec = new LocalRecording(this.localSim, 'Freunde-Spiel');
    this.recorded = !!this.rec;
    this.unsub = chan.onPeers((c) => this.onPeers(c));
    void this.advertise();
    this.stopClock = startClock((dt) => this.advance(dt));
  }

  /** Bots an die Zahl der Menschen anpassen (Bots tragen immer das Präfix „BOT“). */
  private balanceBots() {
    const sim = this.localSim;
    if (this.o.mode === 'practice') return;
    if (this.o.mode !== 'zombie') {
      for (const t of [1, 2] as const) {
        const list = [...sim.players.values()].filter((p) => p.team === t);
        const humans = list.filter((p) => !p.bot).length;
        const bots = list.filter((p) => p.bot);
        const want = Math.max(0, this.o.bots - humans);
        for (let i = bots.length; i < want; i++) sim.addBot(t);
        for (let i = want; i < bots.length; i++) sim.removePlayer(bots[i].id);
      }
    } else {
      const humans = [...sim.players.values()].filter((p) => !p.bot).length;
      const bots = [...sim.players.values()].filter((p) => p.bot);
      const want = Math.max(0, this.o.bots - (humans - 1));
      for (let i = bots.length; i < want; i++) sim.addBot(sim.autoTeam());
      for (let i = want; i < bots.length; i++) sim.removePlayer(bots[i].id);
    }
  }

  private maxHumans() {
    if (this.o.mode === 'practice') return PRACTICE_SEATS;
    return this.o.mode !== 'zombie' ? Math.max(2, this.o.bots * 2) : 16;
  }

  private humans() {
    return [...this.localSim.players.values()].filter((p) => !p.bot).length;
  }

  private advertise() {
    this.advertAt = performance.now();
    return this.lobby
      .presence({ s: LOBBY_TAG, g: { c: this.code, m: this.o.mode, map: this.o.mapId, n: cleanName(this.o.playerName), h: this.humans(), mx: this.maxHumans() } })
      .catch(() => undefined);
  }

  private onPeers(c: PeersChange) {
    if (this.closed) return;
    for (const p of c.left) {
      const r = this.remotes.get(p.peer);
      if (!r || r.goneAt) continue;
      // Kurze Aussetzer des Kanals überbrücken: erst nach der Gnadenfrist entfernen
      r.goneAt = performance.now();
      this.localSim.setConnected(r.pid, false);
    }
    for (const p of [...c.joined, ...c.updated]) if (!p.sameTab) this.onRemote(p);
  }

  private dropRemote(r: Remote, why: string) {
    this.remotes.delete(r.peer);
    const pl = this.localSim.players.get(r.pid);
    if (pl) this.localSim.msg(`${pl.name} ${why}`, 'warn');
    this.localSim.removePlayer(r.pid);
    this.balanceBots();
    void this.advertise();
  }

  private onRemote(p: RoomPeer) {
    const pr = p.presence as Record<string, unknown>;
    if (pr.n === undefined) return;
    let r = this.remotes.get(p.peer);
    if (r && pr.q === 1) {
      this.dropRemote(r, 'hat das Spiel verlassen');
      return;
    }
    if (r?.goneAt) {
      r.goneAt = 0;
      this.localSim.setConnected(r.pid, true);
    }
    if (!r) {
      if (pr.q === 1) return;
      if (this.humans() >= this.maxHumans() || this.ended) return;
      const sim = this.localSim;
      let team: Team | undefined;
      // Wer zusammen übt, ist ein Team: Namen und Karte zeigen, wo die anderen stehen
      if (this.o.mode === 'practice') team = 1;
      else if (this.o.mode !== 'zombie') {
        const hum = (t: Team) => [...sim.players.values()].filter((x) => x.team === t && !x.bot).length;
        team = hum(1) <= hum(2) ? 1 : 2;
      }
      const pl = sim.addPlayer({ name: cleanName(pr.n), team });
      r = { pid: pl.id, peer: p.peer, goneAt: 0, buy: num(pr.b, 0), chat: num(pr.ch, 0), team: num(pr.tm, 0), order: 0, nade: 0, clientT: 0, rosterAck: 0 };
      this.remotes.set(p.peer, r);
      this.balanceBots();
      sim.msg(`${pl.name} ist beigetreten`);
      void this.advertise();
    }
    const pl = this.localSim.players.get(r.pid);
    if (!pl) return;
    if (Array.isArray(pr.c)) {
      for (const raw of (pr.c as unknown[]).slice(-CMD_WINDOW)) {
        if (!Array.isArray(raw)) continue;
        const [seq, buttons, yaw, pitch, viewTick, sw, ...click] = raw as number[];
        const cmd = sanitizeCmd({ seq, buttons, yaw, pitch, viewTick, sw, click });
        if (cmd) this.localSim.queueCmd(r.pid, cmd);
      }
    }
    const t = num(pr.t, 0);
    if (t) r.clientT = t;
    r.rosterAck = Math.max(r.rosterAck, num(pr.rv, 0));
    const rt = num(pr.rt, -1);
    if (rt >= 0) pl.ping = Math.min(999, Math.round(rt));
    const b = pr.ba;
    if (Array.isArray(b) && typeof b[0] === 'number' && b[0] > r.buy && typeof b[1] === 'string' && b[1].length <= 16) {
      r.buy = b[0];
      this.localSim.buy(r.pid, b[1]);
    }
    const ch = pr.cha;
    if (Array.isArray(ch) && typeof ch[0] === 'number' && ch[0] > r.chat && typeof ch[1] === 'string') {
      r.chat = ch[0];
      this.pushChat(pl.id, ch[1], !!ch[2]);
    }
    const od = pr.oa;
    if (Array.isArray(od) && typeof od[0] === 'number' && od[0] > r.order && typeof od[1] === 'string' && od[1].length <= 8) {
      r.order = od[0];
      this.localSim.order(r.pid, od[1]);
    }
    const na = pr.na;
    if (Array.isArray(na) && typeof na[0] === 'number' && na[0] > r.nade) {
      r.nade = na[0];
      this.nades?.request(pl, na[1]);
    }
    const tm = pr.tma;
    if (Array.isArray(tm) && typeof tm[0] === 'number' && tm[0] > r.team && (tm[1] === 1 || tm[1] === 2)) {
      r.team = tm[0];
      this.switchTeam(r.pid, tm[1]);
    }
  }

  private pushChat(pid: number, raw: string, team: boolean) {
    const p = this.localSim.players.get(pid);
    const text = raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
    if (p && text) this.localSim.events.push({ e: 'msg', text, kind: 'chat', from: p.name, p: p.id, team, teamId: p.team, ...(team && p.alive && { at: placeName(this.localSim.map, p.move.pos) }) } as SimEvent);
  }

  private switchTeam(pid: number, t: Team) {
    const p = this.localSim.players.get(pid);
    if (!p || p.team === t || this.o.mode === 'zombie' || this.o.mode === 'practice') return;
    const humans = [...this.localSim.players.values()].filter((x) => x.team === t && !x.bot).length;
    if (humans >= this.o.bots) return;
    if (p.alive) this.localSim.killPlayer(p, null, 'teamwechsel', false, false, true);
    this.localSim.joinTeam(p, t);
    p.hasBomb = false;
    this.balanceBots();
    this.localSim.msg(`${p.name} wechselt das Team`);
  }

  setHandlers(h: ConnHandlers) {
    this.h = h;
    h.onStatus('connected');
    h.onInfo({ ...this.localSim.matchInfo(this.you, `friends-${this.code}`), serverName: this.label });
    h.onRoster(this.localSim.roster(this.localSim.players.get(this.you)?.team ?? 0));
  }

  get nades() {
    return this.localSim.mode instanceof NadePractice ? this.localSim.mode : undefined;
  }
  nade(wish: NadeWish) {
    const p = this.localSim.players.get(this.you);
    return !!p && !!this.nades?.request(p, wish);
  }

  sendCmds(cmds: UserCmd[]) {
    for (const c of cmds) this.localSim.queueCmd(this.you, c);
  }
  buy(item: string) {
    this.localSim.buy(this.you, item);
  }
  setFrame(id: string) {
    const p = this.localSim.players.get(this.you);
    if (p) p.frame = ownedFrame(id, deviceCareer.get());
  }
  setSkins(skins: Record<string, string>) {
    const p = this.localSim.players.get(this.you);
    if (p) p.skins = ownedSkins(sanitizeSkins(skins), deviceCareer.get());
  }
  setWear(w: Wear) {
    const p = this.localSim.players.get(this.you);
    if (p) p.wear = ownedWear(w, deviceCareer.get());
  }
  setLooks(wish: LookWish) {
    const p = this.localSim.players.get(this.you);
    if (p) this.localSim.setLooks(p, sanitizeLooks(wish));
  }
  order(id: string) {
    const err = this.localSim.order(this.you, id);
    if (err) this.h?.onEvents([{ e: 'msg', text: err, kind: 'warn' }]);
  }
  chat(text: string, team: boolean) {
    this.pushChat(this.you, text, team);
  }
  team(t: Team) {
    this.switchTeam(this.you, t);
  }
  ping() {
    this.h?.onPong(performance.now(), this.localSim.tick);
  }

  /** Eigener Takt statt Render-Schleife: läuft schon während der Host lädt und auch im Hintergrund-Tab weiter. */
  private advance(dt: number) {
    if (this.closed) return;
    this.acc += Math.min(dt, 0.25);
    let n = 0;
    const sim = this.localSim;
    while (this.acc >= TICK_DT && n < 8) {
      sim.step();
      this.acc -= TICK_DT;
      n++;
      if (sim.tick % FRIENDS_SNAP_EVERY === 0) {
        const ev = sim.takeEvents();
        const teamOf = (id: number) => sim.players.get(id)?.team;
        const mine = ev.filter((e) => visibleTo(e, this.you, teamOf));
        if (mine.length) this.h?.onEvents(mine);
        const shared = sim.sharedSnapshot();
        this.rec?.capture(ev, shared);
        this.h?.onSnapshot(sim.snapshotFor(this.you, shared));
        this.broadcast(shared, ev);
      }
    }
    const now = performance.now();
    if (now - this.ownRosterAt > ROSTER_EVERY_MS) {
      this.ownRosterAt = now;
      this.h?.onRoster(sim.roster(sim.players.get(this.you)?.team ?? 0));
    }
    if (now - this.advertAt > 3000) void this.advertise();
    for (const r of this.remotes.values()) if (r.goneAt && now - r.goneAt > REJOIN_GRACE_MS) this.dropRemote(r, 'hat die Verbindung verloren und wurde entfernt');
  }

  private broadcast(shared: Omit<Snapshot, 'ack' | 'me' | 'r'>, ev: SimEvent[]) {
    const sim = this.localSim;
    const important = ev.filter((e) => !COSMETIC.has(e.e));
    if (important.length) {
      this.evHist.push([++this.evSeq, important]);
      while (this.evHist.length > EVENT_HISTORY) this.evHist.shift();
    }
    for (const e of ev) if (COSMETIC.has(e.e)) this.cosmetic.push(e);
    if (!this.remotes.size) {
      this.cosmetic = [];
      return;
    }
    const r = sim.mode.roundInfo(null);
    const p: Bundle['p'] = {};
    for (const rem of this.remotes.values()) {
      const pl = sim.players.get(rem.pid);
      if (!pl) continue;
      const s = sim.snapshotFor(rem.pid, shared);
      p[rem.peer] = [rem.pid, s.ack, s.me, shallowDiff(s.r, r), rem.clientT];
    }
    const now = performance.now();
    const b: Bundle = { k: ++this.k, sh: shared, r, p, ev: this.evHist.slice(), cv: this.cosmetic, inf: this.info() };
    this.cosmetic = [];
    // Spielerliste: höchstens 1×/s neu erstellen; mitsenden, solange ein Mitspieler die aktuelle Version nicht bestätigt hat.
    // (Presence liefert nur den neuesten Stand – ein einzelnes Bündel mit Liste kann bei Last überschrieben werden.)
    if (now - this.rosterAt > ROSTER_EVERY_MS) {
      this.rosterAt = now;
      const ro = { 1: sim.roster(1), 2: sim.roster(2), 0: sim.roster(0) };
      const sig = JSON.stringify(ro);
      if (sig !== this.rosterSig) {
        this.rosterSig = sig;
        this.roster = ro;
        this.rosterSeq++;
      }
    }
    b.rv = this.rosterSeq;
    if (this.roster && [...this.remotes.values()].some((rem) => rem.rosterAck < this.rosterSeq)) b.ro = this.roster;
    if (this.result) b.res = this.result;
    friendsStats.built++;
    const t0 = performance.now();
    const z = packBundle(b);
    friendsStats.encodeMs = performance.now() - t0;
    if (!z) {
      this.dropped++;
      friendsStats.dropped++;
      return;
    }
    friendsStats.sent++;
    void this.chan.presence({ h: 1, k: b.k, z }).catch(() => {
      this.dropped++;
      friendsStats.dropped++;
    });
  }

  private info(): Omit<MatchInfo, 'you'> {
    const { you: _you, ...rest } = this.localSim.matchInfo(0, `friends-${this.code}`);
    void _you;
    return rest;
  }

  private finish(winner: Team) {
    if (this.ended) return;
    this.ended = true;
    const sim = this.localSim;
    const r = sim.mode.roundInfo(null);
    this.result = {
      matchId: `friends-${this.code}`,
      mode: sim.modeId,
      ranked: false,
      mapId: sim.map.id,
      winner,
      score: r.score,
      rounds: r.round,
      durationSec: Math.round((Date.now() - this.startedAt) / 1000),
      players: [...sim.players.values()].map((p) => ({ id: p.id, name: p.name, team: p.team, bot: p.bot, kills: p.stats.kills, deaths: p.stats.deaths, assists: p.stats.assists, hs: p.stats.hs, shots: p.stats.shots, hits: p.stats.hits, damage: p.stats.damage, mvps: p.stats.mvps, abandoned: false })),
    };
    const result = this.result;
    this.rec?.save(result);
    this.rec = null;
    setTimeout(() => this.h?.onResult({ result, you: this.you, offline: true, friends: true, saved: false }), 0);
  }

  async leave() {
    this.closed = true;
    this.stopClock();
    this.unsub();
    this.rec?.save();
    this.rec = null;
    this.h?.onStatus('disconnected', 'Verlassen');
    this.h = null;
    await this.lobby.presence({ g: null }).catch(() => undefined);
    // Mitspielern ausdrücklich das Ende mitteilen (sonst warten sie auf eine Rückkehr)
    await this.chan.presence({ end: 1, z: null }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 150));
    await this.chan.leave().catch(() => undefined);
  }
}

/**
 * Takt für den Host. Ein Worker-Timer (blob:-URL) wird in Hintergrund-Tabs kaum gedrosselt – anders als
 * requestAnimationFrame (stoppt) und setInterval im Haupt-Thread (≤ 1×/s). Fällt auf setInterval zurück.
 */
function startClock(fn: (dt: number) => void): () => void {
  let last = performance.now();
  const tickFn = () => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    fn(dt);
  };
  try {
    const src = 'let i=setInterval(()=>postMessage(0),8);onmessage=()=>clearInterval(i)';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = tickFn;
    return () => {
      w.postMessage(0);
      w.terminate();
    };
  } catch {
    const i = setInterval(tickFn, 8);
    return () => clearInterval(i);
  }
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export async function hostFriendsGame(o: HostOptions): Promise<FriendsHost> {
  const lobby = await getRoom();
  if (!lobby) throw new Error('Kein Live-Kanal verfügbar');
  const code = randomCode();
  const chan = await lobby.join(`strike-${code}`);
  await chan.presence({ h: 1, k: 0 });
  return new FriendsHost(o, code, lobby, chan);
}

// ------------------------------------------------------------------ Mitspieler

export class FriendsClient implements GameConnection {
  readonly kind = 'online' as const;
  readonly label: string;
  readonly snapEvery = FRIENDS_SNAP_EVERY;
  private h: ConnHandlers | null = null;
  private cmds: UserCmd[] = [];
  private seqs = { b: 0, ch: 0, tm: 0, o: 0, na: 0 };
  private calc: NadePractice | null = null;
  private lastK = 0;
  private lastEv = 0;
  private you = -1;
  private infoKey = '';
  private teams = new Map<number, Team>();
  private lastEcho = 0;
  private pendingZ: string | null = null;
  private resultSent = false;
  private me = '';
  private unsub: () => void;
  private closed = false;
  private hostSeen = false;
  private hostGoneAt = 0;
  private lastBundleAt = 0;
  private stalled = false;
  private watchdog: ReturnType<typeof setInterval>;
  private ended = false;
  private firstBundle!: Promise<void>;
  private resolveFirst!: () => void;
  private rejectFirst!: (e: Error) => void;
  private buffer: Bundle | null = null;
  private rosterAck = 0;

  constructor(
    readonly game: LobbyGame,
    private lobby: RoomLike,
    private chan: NamedRoom,
    name: string,
  ) {
    this.label = `Freunde-Spiel bei ${game.host}`;
    this.firstBundle = new Promise((res, rej) => {
      this.resolveFirst = res;
      this.rejectFirst = rej;
    });
    this.firstBundle.catch(() => undefined);
    this.unsub = chan.onPeers((c) => this.onPeers(c));
    void chan.presence({ n: cleanName(name), t: 0 });
    this.watchdog = setInterval(() => this.watch(), 1000);
  }

  private watch() {
    if (this.closed || this.ended || !this.h) return;
    const now = performance.now();
    if (this.hostGoneAt && now - this.hostGoneAt > 15000) return this.endWith('Verbindung zum Host verloren');
    // Host da, aber keine neuen Daten (z. B. Host-Tab eingefroren)
    if (this.lastBundleAt && !this.hostGoneAt) {
      const stale = now - this.lastBundleAt > 4000;
      if (stale !== this.stalled) {
        this.stalled = stale;
        this.h.onStatus(stale ? 'reconnecting' : 'connected', stale ? 'Der Host sendet gerade keine Daten – warte …' : undefined);
      }
    }
  }

  private endWith(msg: string) {
    if (this.ended) return;
    this.ended = true;
    this.rejectFirst(new Error(msg));
    this.h?.onStatus('disconnected', msg);
  }

  /**
   * Wartet auf das erste Bündel des Hosts. Solange der Host selbst noch lädt, steht seine Seite still und antwortet nicht –
   * auf langsamen Rechnern über 20 s. Beendet er das Spiel, ist das Warten sofort vorbei.
   */
  async ready(signal?: AbortSignal, timeoutMs = 75_000) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = new Promise<never>((_, rej) => {
      timer = setTimeout(() => rej(new Error('Der Host antwortet nicht (Spiel voll oder beendet?)')), timeoutMs);
      const cancel = () => rej(new DOMException('Abgebrochen', 'AbortError'));
      if (signal?.aborted) cancel();
      signal?.addEventListener('abort', cancel, { once: true });
    });
    try {
      await Promise.race([this.firstBundle, stop]);
    } finally {
      clearTimeout(timer);
    }
  }

  private onPeers(c: PeersChange) {
    if (this.closed) return;
    if (!this.me) this.me = c.peers.find((p) => p.sameTab)?.peer ?? '';
    const host = c.peers.find((p) => p.peer === this.game.peer) ?? c.peers.find((p) => (p.presence as { h?: unknown }).h === 1 && !p.sameTab);
    if (!host) {
      if (this.hostSeen && !this.hostGoneAt) {
        this.hostGoneAt = performance.now();
        this.h?.onStatus('reconnecting', 'Verbindung zum Host unterbrochen – warte …');
      }
      return;
    }
    this.hostSeen = true;
    const pr = host.presence as { k?: unknown; z?: unknown; end?: unknown };
    if (pr.end === 1) {
      this.endWith('Der Host hat das Spiel beendet');
      return;
    }
    if (this.hostGoneAt) {
      this.hostGoneAt = 0;
      this.h?.onStatus('connected');
    }
    if (typeof pr.k !== 'number' || typeof pr.z !== 'string' || pr.k <= this.lastK) return;
    this.lastK = pr.k;
    this.pendingZ = pr.z;
    this.drain();
  }

  private drain() {
    const z = this.pendingZ;
    this.pendingZ = null;
    if (!z) return;
    let b: Bundle;
    friendsStats.recv++;
    try {
      const t0 = performance.now();
      b = decodePacked<Bundle>(z);
      friendsStats.decodeMs = performance.now() - t0;
    } catch {
      return;
    }
    if (!b || typeof b !== 'object' || !b.p || !b.sh) return;
    this.lastBundleAt = performance.now();
    if (!this.h) {
      this.buffer = b;
      this.resolveFirst();
      return;
    }
    this.apply(b);
  }

  private apply(b: Bundle) {
    const h = this.h!;
    friendsStats.applied++;
    const mine = b.p[this.me];
    if (!mine) {
      // Noch nicht aufgenommen (oder Spiel voll)
      return;
    }
    const [pid, ack, me, rDiff, echo] = mine;
    if (pid !== this.you || `${b.inf.matchId}|${b.inf.mapId}` !== this.infoKey) {
      this.you = pid;
      this.infoKey = `${b.inf.matchId}|${b.inf.mapId}`;
      h.onInfo({ ...b.inf, you: pid, serverName: this.label });
    }
    if (b.ro) {
      for (const e of [...b.ro[1], ...b.ro[2], ...b.ro[0]]) this.teams.set(e.id, e.team);
      const team = this.teams.get(pid) ?? 0;
      const list = (team === 1 ? b.ro[1] : team === 2 ? b.ro[2] : b.ro[0]).map((e) => ({ ...e, name: cleanRosterName(e) }));
      h.onRoster(list);
      const rv = typeof b.rv === 'number' ? b.rv : 0;
      if (rv > this.rosterAck) {
        this.rosterAck = rv;
        this.push({ rv });
      }
    }
    const teamOf = (id: number) => this.teams.get(id);
    const evs: SimEvent[] = [];
    for (const [seq, list] of b.ev) {
      if (seq <= this.lastEv || !Array.isArray(list)) continue;
      this.lastEv = seq;
      evs.push(...list);
    }
    evs.push(...(Array.isArray(b.cv) ? b.cv : []));
    const vis = evs.filter((e) => e && typeof e === 'object' && visibleTo(e, pid, teamOf));
    if (vis.length) h.onEvents(vis);
    const r = rDiff ? { ...b.r, ...rDiff } : b.r;
    h.onSnapshot({ ...b.sh, ack, me, r } as Snapshot);
    if (echo && echo !== this.lastEcho) {
      this.lastEcho = echo;
      h.onPong(echo, b.sh.t);
    }
    if (b.res && !this.resultSent) {
      this.resultSent = true;
      const res: ResultMsg = { result: b.res, you: pid, offline: true, friends: true, saved: false };
      h.onResult(res);
    }
  }

  setHandlers(h: ConnHandlers) {
    this.h = h;
    h.onStatus(this.buffer ? 'connected' : 'connecting');
    const b = this.buffer;
    this.buffer = null;
    if (b) this.apply(b);
  }

  private push(patch: Record<string, unknown>) {
    if (this.closed) return;
    void this.chan.presence(patch).catch(() => undefined);
  }

  sendCmds(cmds: UserCmd[]) {
    for (const c of cmds) if (!this.cmds.length || c.seq > this.cmds[this.cmds.length - 1].seq) this.cmds.push(c);
    while (this.cmds.length > CMD_WINDOW) this.cmds.shift();
    const q = (v: number, f: number) => Math.round(v * f) / f;
    this.push({ c: this.cmds.map((c) => [c.seq, c.buttons, q(c.yaw, 1e4), q(c.pitch, 1e4), q(c.viewTick, 100), c.sw, ...(c.click ?? []).map((v) => q(v, 1e4))]), t: Math.round(performance.now()) || 1 });
  }
  buy(item: string) {
    this.push({ ba: [++this.seqs.b, item] });
  }
  order(id: string) {
    this.push({ oa: [++this.seqs.o, id.slice(0, 8)] });
  }
  /** Mitspieler rechnen Wurfstellen und Vorschau selbst; geworfen und gesprungen wird beim Host */
  get nades() {
    if (this.game.mode !== 'practice') return undefined;
    return (this.calc ??= new Simulation({ mode: 'practice', nades: true, mapId: this.game.mapId, skipWarmup: true }).mode as NadePractice);
  }
  nade(wish: NadeWish) {
    this.push({ na: [++this.seqs.na, wish] });
    return true;
  }
  chat(text: string, team: boolean) {
    this.push({ cha: [++this.seqs.ch, text.slice(0, 120), team ? 1 : 0] });
  }
  team(t: Team) {
    this.push({ tma: [++this.seqs.tm, t] });
  }
  ping(rtt: number) {
    this.push({ rt: rtt });
  }

  async leave() {
    this.closed = true;
    clearInterval(this.watchdog);
    this.unsub();
    this.h = null;
    await this.chan.presence({ q: 1, c: null }).catch(() => undefined);
    await new Promise((r) => setTimeout(r, 150));
    await this.chan.leave().catch(() => undefined);
    void this.lobby;
  }
}

function cleanRosterName(e: RosterEntry) {
  return e.bot ? e.name : cleanName(e.name);
}

export async function joinFriendsGame(g: LobbyGame, playerName: string, signal?: AbortSignal): Promise<FriendsClient> {
  const lobby = await getRoom();
  if (!lobby) throw new Error('Kein Live-Kanal verfügbar');
  const chan = await lobby.join(`strike-${g.code}`);
  const c = new FriendsClient(g, lobby, chan, playerName);
  try {
    await c.ready(signal);
  } catch (e) {
    await c.leave();
    throw e;
  }
  return c;
}

void GAME;
