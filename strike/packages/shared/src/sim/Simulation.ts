import { ZOMBIE } from '../config';
import { ECONOMY, GAME, MOVEMENT, TICK_DT } from '../config';
import {
  activeHeld,
  magOf,
  reloadProgress,
  activeWeapon,
  computeDamage,
  newGunState,
  shotDirections,
  stepWeapon,
  weaponSpeedScale,
  type ShotRequest,
} from '../gunplay';
import { playerHitboxes, rayHitboxes } from '../hitbox';
import { BTN, clickAim, cmdAxes, emptyCmd, trailPoint, type UserCmd } from '../input';
import { mapFor } from './curfew';
import { dirFromAngles, hashString, mulberry32, q2, q3, v3dist, type Vec3 } from '../math';
import { bodyHeight, bodyMatters, bodyNear, softBodies, type Body } from '../bodies';
import { applyTagging, eyeHeight, horizontalSpeed, maxGroundSpeed, newMoveState, stepMove } from '../movement';
import { NavGrid } from '../nav';
import { launchGrenade, stepGrenade, type Grenade } from '../projectiles';
import { CONTROLS, Controls } from './controls';
import { GLASS, GlassPanes } from './glass';
import { type SelfState, isFragMode, KF, PF, type MatchInfo, type ModeId, type PlayerSnap, type RosterEntry, type SimEvent, type SmokeSnap, type Snapshot, type Team } from '../protocol';
import { ORDER_LIMIT, orderMenu } from './orders';
import { SURVIVORS, TEAM_LOOKS, type LookSide, type LookWish } from '../looks';
import { FIRE, fireCells, inFire, type FireCell } from '../fire';
import { SMOKE, SmokeVolume, smokeTunnel } from '../smoke';
import { DEFAULT_PISTOL, GRENADE_KINDS, GRENADE_RULES, WEAPON_BY_ID, WEAPON_INDEX, type GrenadeKind, type HitRegion, type WeaponDef } from '../weapons';
import { CollisionWorld } from '../world/collision';
import { placeName } from '../world/places';
import { MATERIALS, type MapDef, type SpawnPoint } from '../world/types';
import { BombMode } from './modes/BombMode';
import { holdFace, NadePractice } from './modes/NadePractice';
import { PracticeMode } from './modes/PracticeMode';
import { FragMode } from './modes/FragMode';
import { HubMode } from './modes/HubMode';
import { ZombieMode } from './modes/ZombieMode';
import { CurfewMode } from './modes/CurfewMode';
import { ShiftMode } from './modes/ShiftMode';
import { BotBrain } from './bots';
import { isSeatMode } from './seats';
import { DROPS, WeaponDrops } from './drops';
import { giveWeapon, selectBest } from '../gunplay';
import { Radio } from './radio';
import { allied, VISIBILITY, VisibilityFilter } from './visibility';
import { countGun, newStats, type GameMode, type SimOptions, type SimPlayer } from './types';

export interface Smoke {
  id: number;
  pos: Vec3;
  until: number;
  vol: SmokeVolume;
  /** Nebel der Bewässerung statt Rauchgranate */
  mist?: boolean;
}
/** Lebensdauer einer Wolke (s): Granate oder Bewässerung */
export const smokeLife = (mist: unknown) => (mist ? CONTROLS.mistTime : GRENADE_RULES.smokeDuration);

export interface Fire {
  id: number;
  pos: Vec3;
  owner: number;
  born: number;
  until: number;
  /** nächster Schadensschritt */
  next: number;
  cells: FireCell[];
  /** Bitmaske der Felder, die noch brennen */
  mask: number;
}

interface HistEntry {
  x: number;
  y: number;
  z: number;
  yaw: number;
  duck: number;
  alive: boolean;
}

const HIST = 64;
/** So viele Ticks steht ein Messerhieb im Snapshot (kürzer als der Abstand zweier Hiebe, damit jeder einzeln zu sehen ist) */
const MELEE_SHOW = 12;
const BOT_NAMES = ['Atlas', 'Brick', 'Cipher', 'Dune', 'Echo', 'Flint', 'Gale', 'Havoc', 'Ion', 'Jinx', 'Kilo', 'Lynx', 'Mirage', 'Nomad', 'Onyx', 'Pike', 'Quill', 'Rook', 'Sable', 'Tango'];

/**
 * Autoritative Spielsimulation. Läuft identisch auf dem Colyseus-Server und im Offline-Trainingsmodus
 * des Browsers. Enthält keine Netzwerk- oder Rendering-Logik.
 */
/** Tempo-Faktor für Zombie-Spieler (1 = Mensch). Von Server und Client-Vorhersage gleich verwendet. */
export const zombieSpeed = (zclass: number) => (zclass ? (zclass === 1 ? 1.12 : 1.08) : 1);

/** Hörweite (m) von Spielergeräuschen – entspricht den Reichweiten im Client-Audio. */
export const SOUND_RANGE: Partial<Record<string, number>> = { step: VISIBILITY.stepRange, land: 30, jump: 25, reload: 20 };

/** Ausrüstung für die Teamanzeige (Gegenstück: parseEquipment) */
const equipmentOf = (p: SimPlayer) => [p.armor > 0 ? (p.helmet ? 2 : 1) : 0, p.gun.slots[1]?.id ?? '', p.gun.slots[2]?.id ?? '', p.gun.grenades.join(','), p.defuser ? 1 : 0].join(';');

/** Fertige Wegenetze je Map */
const navs = new WeakMap<MapDef, NavGrid>();

export class Simulation {
  readonly map: MapDef;
  readonly world: CollisionWorld;
  readonly opts: SimOptions;
  readonly mode: GameMode;
  readonly players = new Map<number, SimPlayer>();
  readonly grenades: Grenade[] = [];
  readonly smokes: Smoke[] = [];
  readonly fires: Fire[] = [];
  /** Brennende Spieler: wie viele Schadensschritte in Folge, letzter Schritt */
  private readonly burning = new Map<number, { n: number; at: number }>();
  events: SimEvent[] = [];
  tick = 0;
  time = 0;
  readonly rng: () => number;
  readonly friendlyFire: boolean;
  private nextId = 1;
  private nextEnt = 1;
  private nav_: NavGrid | null = null;
  private hist: Map<number, HistEntry>[] = Array.from({ length: HIST }, () => new Map());
  private readonly spawnCursor: Record<number, number> = { 1: 0, 2: 0 };
  /** Wird bei Match-Ende aufgerufen. */
  onMatchEnd?: (winner: Team) => void;
  /** Treffer Spieler → Spieler (Server: Aim-Analyse). */
  onPlayerHit?: (attacker: SimPlayer, victim: SimPlayer, region: HitRegion, killed: boolean, weapon: string, wallbang: boolean) => void;
  /** Sichtbarkeitsfilter (nur Server; Bombenmodi, Deathmatch, SPERRSTUNDE) – siehe visibility.ts */
  readonly vis: VisibilityFilter | null;
  /** Waffen am Boden (nur Bombenmodi) – siehe drops.ts */
  readonly drops: WeaponDrops | null;
  readonly radio = new Radio(this);
  readonly glass: GlassPanes;
  /** Schotts und Bewässerung (nur Maps, die welche haben) */
  readonly controls: Controls;

  /** So viele Mitspieler laden noch oder sind unterwegs: Die Vorbereitung in SPERRSTUNDE und LETZTE SCHICHT wartet auf sie */
  waiting = 0;

  /** Startwert dieses Matches (für Entscheidungen, die je Runde gleich bleiben, aber je Match verschieden sein sollen) */
  readonly seed: number;

  constructor(opts: SimOptions) {
    this.opts = opts;
    this.map = mapFor(opts.mode, opts.mapId);
    this.world = new CollisionWorld(this.map);
    this.glass = new GlassPanes(this.map, this.world, (e) => {
      this.events.push(e);
      if (e.e === 'glass' && e.s === 2) this.noise(e, 22, null);
    });
    this.controls = new Controls(this);
    this.seed = opts.seed ?? 12345;
    this.rng = mulberry32(this.seed);
    this.friendlyFire = opts.friendlyFire ?? (opts.mode === 'competitive');
    if (opts.mode === 'zombie') this.mode = new ZombieMode(this);
    else if (opts.mode === 'curfew') this.mode = new CurfewMode(this);
    else if (opts.mode === 'shift') this.mode = new ShiftMode(this);
    else if (opts.mode === 'hub') this.mode = new HubMode(this);
    else if (opts.mode === 'practice' && opts.nades) this.mode = new NadePractice(this);
    else if (opts.mode === 'practice' && this.map.mode === 'training') this.mode = new PracticeMode(this);
    else if (isFragMode(opts.mode)) this.mode = new FragMode(this, opts.mode, opts.fragLimit);
    else this.mode = new BombMode(this, opts);
    this.vis = opts.visibilityFilter && (this.mode instanceof BombMode || this.mode instanceof FragMode || this.mode instanceof CurfewMode) ? new VisibilityFilter(this) : null;
    const bomb = this.mode instanceof BombMode ? this.mode : null;
    this.drops = bomb && new WeaponDrops(this, () => (bomb.phase === 'warmup' ? DROPS.warmupLife : Infinity));
    this.mode.start();
  }

  get nav(): NavGrid {
    // Wege führen nie durch Fenster: das Netz entsteht mit heilen Scheiben, auch wenn schon welche zerbrochen sind.
    // Schotts gelten als offen – wer vor einem geschlossenen steht, drückt den Schalter
    // Je Map nur einmal bauen, jedes Match bekommt eine eigene Sicht darauf
    if (!this.nav_) {
      let base = navs.get(this.map);
      if (!base) navs.set(this.map, (base = this.controls.opened(() => this.glass.whole(() => new NavGrid(this.map, this.world)))));
      this.nav_ = base.share();
    }
    return this.nav_;
  }

  matchInfo(you: number, matchId = 'local'): MatchInfo {
    const rules = this.mode instanceof BombMode ? this.mode.rules : null;
    return {
      matchId,
      mode: this.opts.mode,
      ranked: !!this.opts.ranked,
      mapId: this.map.id,
      you,
      tickRate: GAME.tickRate,
      rules: { roundsToWin: rules?.roundsToWin ?? 0, roundsPerHalf: rules?.roundsPerHalf ?? 0, friendlyFire: this.friendlyFire },
    };
  }

  // ------------------------------------------------------------------ Spieler

  addPlayer(o: { name: string; bot?: boolean; skill?: number; userId?: string; team?: Team; rankLabel?: string }): SimPlayer {
    const id = this.nextId++;
    const p: SimPlayer = {
      id,
      name: o.name.slice(0, 24),
      team: 0,
      bot: !!o.bot,
      skill: o.skill ?? 0.5,
      userId: o.userId,
      rankLabel: o.rankLabel,
      look: 0,
      move: newMoveState({ x: 0, y: 0, z: 0 }),
      yaw: 0,
      pitch: 0,
      alive: false,
      hp: 100,
      maxHp: 100,
      armor: 0,
      helmet: false,
      defuser: false,
      money: 800,
      gun: newGunState(),
      queue: [],
      lastSeq: -1,
      trail: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }],
      tokens: GAME.maxCmdBurst,
      lastButtons: 0,
      stats: newStats(),
      roundDamage: new Map(),
      dealt: new Map(),
      bought: [],
      flashUntil: 0,
      flashDur: 0,
      connected: true,
      ping: 0,
      respawnAt: 0,
      zclass: 0,
      hasBomb: false,
      action: null,
      lastFireTick: -100,
      lastMelee: { tick: -100, heavy: false },
      lastLob: false,
      walking: false,
      stepDist: 0,
      knock: { x: 0, y: 0, z: 0 },
      abandoned: false,
      disconnectedAt: 0,
      lastHurtBy: 0,
      protectUntil: 0,
      idle: 0,
      acted: false,
      turns: 0,
    };
    if (p.bot) p.brain = new BotBrain(this, p);
    this.players.set(id, p);
    this.joinTeam(p, o.team ?? this.autoTeam());
    this.mode.onJoin(p);
    return p;
  }

  /** Team setzen und dazu ein Aussehen: der Wunsch des Spielers, sonst das im Team seltenste */
  joinTeam(p: SimPlayer, team: Team) {
    p.team = team;
    const used = Array.from({ length: TEAM_LOOKS }, (_, look) => [...this.players.values()].filter((o) => o !== p && this.lookSide(o.team) === this.lookSide(team) && o.look === look).length);
    p.look = p.lookWish?.[this.lookSide(team)] ?? used.indexOf(Math.min(...used));
  }
  /** Zombie Escape: Auch wer gerade infiziert ist, behält seine Figur für die nächste Runde als Überlebender */
  private lookSide(team: Team): LookSide {
    return this.opts.mode === 'zombie' || this.opts.mode === 'shift' ? SURVIVORS : (team as LookSide);
  }
  /** Seitenwechsel zur Halbzeit: Wer keinen Wunsch hat, behält seine Nummer – das Team bleibt gemischt */
  swapTeam(p: SimPlayer, team: Team) {
    p.team = team;
    p.look = p.lookWish?.[this.lookSide(team)] ?? p.look;
  }
  /** Wunsch-Aussehen übernehmen; ein Bot mit demselben Aussehen bekommt dafür das bisherige */
  setLooks(p: SimPlayer, wish: LookWish) {
    if (this.opts.mode === 'curfew') return; // jeder Trupp trägt seine Figur
    p.lookWish = wish;
    const side = this.lookSide(p.team), want = wish[side];
    if (want === undefined || want === p.look) return;
    const bot = [...this.players.values()].find((o) => o.bot && this.lookSide(o.team) === side && o.look === want);
    if (bot) bot.look = p.look;
    p.look = want;
  }

  private botName() {
    const used = new Set([...this.players.values()].map((p) => p.name));
    return `BOT ${BOT_NAMES.find((n) => !used.has(`BOT ${n}`)) ?? this.nextId}`;
  }
  /** Bots ausdrücklich als Bots hinzufügen (Name mit Präfix „BOT“). */
  addBot(team: Team, skill = this.opts.botSkill ?? 0.5) {
    return this.addPlayer({ name: this.botName(), bot: true, skill, team });
  }

  // ---- Feste Plätze (seats.ts)

  /** Ein Mensch übernimmt den Platz eines Bots: Ort, Waffen, Beute und Verbesserungen bleiben, die Statistik beginnt neu. */
  sit(id: number, o: { name: string; userId?: string }): SimPlayer | null {
    const p = this.players.get(id);
    if (!p || !p.bot || p.away) return null;
    p.name = o.name.slice(0, 24);
    p.userId = o.userId;
    p.stats = newStats();
    p.bought = [];
    p.dealt.clear();
    p.roundDamage.clear();
    this.human(p, 'new');
    return p;
  }
  private human(p: SimPlayer, who: 'new' | 'back') {
    p.bot = false;
    p.brain = undefined;
    p.connected = true;
    this.fresh(p);
    // Der Browser übernimmt Ort und Blick wie bei einem Einstieg
    p.spawnCount = (p.spawnCount ?? 0) + 1;
    p.spawnAim = { yaw: p.yaw, pitch: p.pitch };
    this.mode.onSeat?.(p, who);
  }
  /** Ein Bot spielt auf diesem Platz weiter. Mit `hold` bleibt der Platz dem Menschen, bis er zurück ist. */
  private standIn(p: SimPlayer, hold: boolean) {
    if (!p.bot) {
      const { name, userId, skins, frame, badge, wear, lookWish } = p;
      p.away = { name, userId, skins, frame, badge, wear, lookWish };
      p.bot = true;
      p.name = this.botName();
      p.userId = p.skins = p.frame = p.badge = p.wear = p.lookWish = undefined;
      p.ping = 0;
      p.brain = new BotBrain(this, p);
      if (p.alive) (p.brain as BotBrain).onSpawn();
      this.fresh(p);
      this.mode.onSeat?.(p, 'bot');
      this.msg(hold ? `${name} hat die Verbindung verloren, ${p.name} vertritt den Platz` : `${name} ist gegangen, ${p.name} übernimmt`, 'warn');
    }
    if (!hold) p.away = undefined;
  }
  private fresh(p: SimPlayer) {
    p.queue.length = 0;
    p.lastSeq = -1;
    p.tokens = GAME.maxCmdBurst;
    p.lastButtons = 0;
    p.idle = p.turns = 0;
    p.acted = false;
    p.face = undefined;
    p.action = null;
    p.gun.zoom = -1;
  }

  removePlayer(id: number) {
    const p = this.players.get(id);
    if (!p) return;
    if (isSeatMode(this.opts.mode)) return this.standIn(p, false);
    this.mode.onLeave(p);
    if (p.alive) this.killPlayer(p, null, 'disconnect', false, false, true);
    this.players.delete(id);
  }

  /**
   * Verbindungsstatus (Server): Getrennte Spieler sterben sofort (Bombe fällt), spawnen nicht neu und
   * können innerhalb des Reconnect-Fensters wieder übernehmen. Sequenznummern beginnen danach neu.
   * Mit festen Plätzen (SPERRSTUNDE, LETZTE SCHICHT) spielt stattdessen ein Bot weiter.
   */
  setConnected(id: number, connected: boolean) {
    const p = this.players.get(id);
    if (!p) return;
    if (isSeatMode(this.opts.mode)) {
      if (!connected) this.standIn(p, true);
      else if (p.away) {
        Object.assign(p, p.away, { away: undefined });
        this.human(p, 'back');
        this.msg(`${p.name} ist wieder da`);
      }
      return;
    }
    if (p.connected === connected) return;
    p.connected = connected;
    p.queue.length = 0;
    p.lastSeq = -1;
    p.tokens = GAME.maxCmdBurst;
    p.idle = 0;
    p.acted = false;
    if (!connected) {
      p.disconnectedAt = this.time;
      this.mode.onLeave(p);
      if (p.alive) {
        this.killPlayer(p, null, 'disconnect', false, false, true);
        p.stats.deaths = Math.max(0, p.stats.deaths - 1);
      }
      this.msg(`${p.name} hat die Verbindung verloren`, 'warn');
    } else this.msg(`${p.name} ist wieder verbunden`);
  }

  autoTeam(): Team {
    let a = 0,
      b = 0;
    for (const p of this.players.values()) {
      if (p.team === 1) a++;
      else if (p.team === 2) b++;
    }
    if (this.opts.mode === 'zombie' || this.opts.mode === 'curfew' || this.opts.mode === 'shift') return 1;
    return a <= b ? 1 : 2;
  }

  /** Stehen beide auf derselben Seite? (siehe visibility.ts) */
  allied(a: SimPlayer, b: SimPlayer): boolean {
    return allied(a, b);
  }

  /** Etwas war zu hören (Reichweite in m) */
  noise(at: { x: number; y: number; z: number }, range: number, by: SimPlayer | null) {
    this.mode.onNoise?.({ x: at.x, y: at.y, z: at.z }, range, by);
  }

  teamCount(team: Team, aliveOnly = false) {
    let n = 0;
    for (const p of this.players.values()) if (p.team === team && (!aliveOnly || p.alive)) n++;
    return n;
  }

  queueCmd(id: number, cmd: UserCmd) {
    const p = this.players.get(id);
    if (!p || p.bot) return;
    if (cmd.seq <= p.lastSeq) return;
    if (p.queue.length && cmd.seq <= p.queue[p.queue.length - 1].seq) return;
    p.queue.push(cmd);
    // Puffer begrenzen: zu viele Kommandos (Speedhack / Flut) werden verworfen
    while (p.queue.length > GAME.maxCmdBurst * 4) p.queue.shift();
  }

  pickSpawn(team: 1 | 2, custom?: SpawnPoint[]): SpawnPoint {
    const list = custom && custom.length ? custom : this.map.spawns[team];
    // Freien Spawn suchen (keine Überlappung mit lebenden Spielern)
    for (let k = 0; k < list.length; k++) {
      const s = list[(this.spawnCursor[team] + k) % list.length];
      let free = true;
      for (const p of this.players.values()) if (p.alive && Math.hypot(p.move.pos.x - s.pos.x, p.move.pos.z - s.pos.z) < 0.9 && Math.abs(p.move.pos.y - s.pos.y) < 2) free = false;
      if (free) {
        this.spawnCursor[team] = (this.spawnCursor[team] + k + 1) % list.length;
        return s;
      }
    }
    return list[this.spawnCursor[team]++ % list.length];
  }

  spawnPlayer(p: SimPlayer, at?: SpawnPoint, keepGear = false) {
    if (!p.connected && !p.bot) {
      p.alive = false;
      return;
    }
    const s = at ?? this.pickSpawn(p.team === 2 ? 2 : 1);
    p.move = newMoveState(s.pos);
    // Auf Boden absetzen
    const sup = this.world.supportHeight(s.pos.x, s.pos.z, MOVEMENT.hullRadius, s.pos.y - 2, s.pos.y + 1);
    if (sup > -Infinity) p.move.pos.y = sup;
    p.move.onGround = true;
    p.yaw = s.yaw;
    p.pitch = 0;
    p.turns = 0;
    p.spawnCount = (p.spawnCount ?? 0) + 1;
    p.spawnAim = { yaw: s.yaw, pitch: 0 };
    p.alive = true;
    p.hp = p.maxHp;
    p.action = null;
    p.flashUntil = 0;
    p.knock = { x: 0, y: 0, z: 0 };
    p.protectUntil = this.time + (this.opts.mode === 'practice' ? 1.5 : 0);
    if (!keepGear) {
      p.gun = newGunState();
    }
    p.gun.time = 0;
    p.gun.nextFire = 0;
    p.gun.drawEnd = 0;
    p.gun.reloadEnd = 0;
    if (p.brain) (p.brain as BotBrain).onSpawn();
  }

  // ------------------------------------------------------------------ Simulation

  step() {
    const dt = TICK_DT;
    this.time += dt;
    for (const p of this.turn()) {
      if (p.bot) {
        const cmd = (p.brain as BotBrain).think(dt);
        this.processCmd(p, cmd);
        continue;
      }
      p.tokens = Math.min(GAME.maxCmdBurst, p.tokens + 1);
      let processed = 0;
      // Mehr, als das Guthaben hergibt: die ältesten verwerfen, sonst liefe der Spieler ab jetzt für immer hinterher
      const keep = Math.floor(p.tokens) + GAME.cmdBacklog;
      if (p.queue.length > keep) p.queue.splice(0, p.queue.length - keep);
      while (p.queue.length && p.tokens >= 1) {
        const c = p.queue.shift()!;
        p.tokens -= 1;
        this.processCmd(p, c);
        processed++;
      }
      if (processed === 0 && p.alive) {
        // Kein Kommando: Schwerkraft/Physik trotzdem fortsetzen (Spieler schwebt nicht bei Paketverlust)
        if (!p.move.onGround) this.simulateIdle(p);
      }
      if (p.alive && p.connected && !p.safe && this.mode.canMove(p) && this.mode.inPlay()) p.idle += dt;
    }
    // Granaten
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      if (stepGrenade(g, this.world, dt, (i, at, dir) => this.glass.hit(i, GLASS.hp, at, dir, this.time))) this.events.push({ e: 'snd', s: 'bounce', x: q2(g.pos.x), y: q2(g.pos.y), z: q2(g.pos.z) });
      if (g.fuse <= 0) {
        this.grenades.splice(i, 1);
        this.detonate(g);
      }
    }
    for (let i = this.smokes.length - 1; i >= 0; i--) if (this.smokes[i].until <= this.time) this.smokes.splice(i, 1);
    if (this.controls.any) this.controls.step();
    if (this.fires.length) this.burn();
    this.mode.update(dt);
    // Ohne Runden (Aufwärmen, Deathmatch, Wettrüsten, Training) kommen neue Scheiben nach einer Weile
    const rounds = this.mode instanceof ZombieMode || this.mode instanceof CurfewMode || this.mode instanceof ShiftMode || (this.mode instanceof BombMode && this.mode.phase !== 'warmup');
    if (!rounds && this.tick % GAME.tickRate === 0) this.glass.regrow(this.time, [...this.players.values()].filter((p) => p.alive).map((p) => p.move.pos));
    this.drops?.step(dt);
    this.radio.update();
    this.recordHistory();
    this.tick++;
  }

  /**
   * Reihenfolge, in der alle drankommen. In SPERRSTUNDE wandert sie mit jedem Schritt: Bei fester Reihenfolge wählte der
   * erste Trupp immer zuerst seinen Behälter und schoss bei Gleichstand zuerst (gemessen: 35 zu 12 Siege in 96 Matches).
   */
  private turn(): Iterable<SimPlayer> {
    if (this.modeId !== 'curfew') return this.players.values();
    const all = [...this.players.values()],
      k = ((this.tick + this.seed) >>> 0) % (all.length || 1);
    return k ? [...all.slice(k), ...all.slice(0, k)] : all;
  }

  private simulateIdle(p: SimPlayer) {
    const cmd = emptyCmd(p.lastSeq);
    cmd.yaw = p.yaw;
    cmd.pitch = p.pitch;
    stepMove(p.move, { forward: 0, side: 0, jump: false, crouch: p.move.duck > 0.5, walk: false, yaw: p.yaw, speedScale: 1 }, this.world, TICK_DT, undefined, this.bodiesFor(p), p.id);
  }

  /** Körper in Reichweite, an denen dieser Spieler hängen bleibt (siehe bodies.ts) */
  bodiesFor(p: SimPlayer): Body[] {
    const out: Body[] = [];
    const soft = softBodies(this.modeId);
    const c = p.move.pos;
    for (const q of this.players.values()) {
      if (q === p || !q.alive || !bodyMatters(soft, p.zclass > 0, q.zclass > 0)) continue;
      const v = q.move.pos;
      if (bodyNear(c, v.x, v.y, v.z)) out.push({ x: v.x, y: v.y, z: v.z, h: bodyHeight(q.move.duck), id: q.id, soft });
    }
    return out;
  }

  /** Verarbeitet genau einen Eingabetick eines Spielers (Bewegung, Waffe, Aktionen). */
  processCmd(p: SimPlayer, cmd: UserCmd) {
    p.lastSeq = Math.max(p.lastSeq, cmd.seq);
    if (p.face) cmd = holdFace(p, cmd, this.time);
    if (cmd.yaw !== p.yaw || cmd.pitch !== p.pitch) p.turns++;
    if (cmd.buttons || p.turns > 3) {
      p.idle = 0;
      p.acted = true;
      p.turns = Math.min(p.turns, 3);
    }
    const aim = cmd.click ? clickAim(cmd, p.yaw, p.pitch) : undefined;
    p.trail = [this.eyePos(p), p.trail[0]];
    p.yaw = cmd.yaw;
    p.pitch = cmd.pitch;
    if (!p.alive || p.safe) {
      p.lastButtons = cmd.buttons;
      return;
    }
    const canMove = this.mode.canMove(p) && !p.action;
    const ax = cmdAxes(cmd.buttons);
    // Rückstoß durch Treffer (Zombies)
    if (p.knock.x || p.knock.z || p.knock.y) {
      p.move.vel.x += p.knock.x;
      p.move.vel.z += p.knock.z;
      if (p.knock.y > 0 && p.move.onGround) {
        p.move.vel.y = p.knock.y;
        p.move.onGround = false;
      }
      p.knock.x = p.knock.y = p.knock.z = 0;
    }
    const speedScale = weaponSpeedScale(p.gun) * zombieSpeed(p.zclass) * (p.speedBonus ?? 1);
    const inp = {
      forward: canMove ? ax.forward : 0,
      side: canMove ? ax.side : 0,
      jump: canMove && (cmd.buttons & BTN.JUMP) !== 0,
      crouch: (cmd.buttons & BTN.CROUCH) !== 0,
      walk: (cmd.buttons & BTN.WALK) !== 0,
      yaw: cmd.yaw,
      speedScale,
    };
    p.walking = inp.walk;
    const before = { ...p.move.pos };
    const ev = stepMove(p.move, inp, this.world, TICK_DT, undefined, this.bodiesFor(p), p.id);
    if (ev.jumped) this.noise(p.move.pos, 6, p);
    if (ev.landed > 3) this.noise(p.move.pos, 12, p);
    if (ev.jumped) this.events.push({ e: 'snd', s: 'jump', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: p.id });
    if (ev.landed > 3) this.events.push({ e: 'snd', s: 'land', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: p.id });
    if (ev.landed > MOVEMENT.fallDamageSpeed) {
      const dmg = Math.round((ev.landed - MOVEMENT.fallDamageSpeed) * MOVEMENT.fallDamagePerMs);
      if (dmg > 0) this.applyDamage(p, dmg, 0, null, 'fall', 'legs', false);
      if (!p.alive) return;
    }
    // Schritte (hörbar nur beim Rennen)
    if (p.move.onGround && !inp.walk && p.move.duck < 0.5) {
      p.stepDist += Math.hypot(p.move.pos.x - before.x, p.move.pos.z - before.z);
      if (p.stepDist > 1.9) {
        p.stepDist = 0;
        if (horizontalSpeed(p.move) > MOVEMENT.runSpeed * 0.55) {
          this.events.push({ e: 'snd', s: 'step', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: p.id });
          this.noise(p.move.pos, 10, p);
        }
      }
    }
    if (p.move.pos.y < this.map.bounds.min.y - 10) {
      this.applyDamage(p, 1000, 0, null, 'fall', 'chest', false);
      return;
    }

    // Waffe
    const m = { speed: horizontalSpeed(p.move), maxSpeed: maxGroundSpeed(inp, p.move.duck), onGround: p.move.onGround, duck: p.move.duck, fatigue: p.move.fatigue };
    const res = stepWeapon(p.gun, cmd, TICK_DT, m, p.id * 7919, { canFire: this.mode.canFire(p) && this.time >= p.protectUntil - 1.4, aim, keepNades: this.mode.keepNades });
    for (const e of res.events) {
      if (e === 'reload' || e === 'draw' || e === 'dry')
        this.events.push({ e: 'snd', s: e, x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: p.id });
    }
    if (res.events.includes('reload')) {
      this.radio.say(p, 'reload');
      this.mode.onReload?.(p);
      this.noise(p.move.pos, 7, p);
    }
    for (const shot of res.shots) this.fireShot(p, shot, cmd.viewTick);
    // Wer schießt, gibt den Einstiegsschutz auf
    if (isFragMode(this.modeId) && (res.shots.length || res.melee)) p.protectUntil = Math.min(p.protectUntil, this.time);
    if (res.melee) this.melee(p, res.melee.heavy, cmd.viewTick);
    if (res.throwGrenade) this.throwGrenade(p, res.throwGrenade.kind, res.throwGrenade.lob);
    // Unendliche Reserve im Trainingsmodus
    if (this.mode.buyFree()) {
      const h = activeHeld(p.gun);
      if (h) h.reserve = activeWeapon(p.gun).reserve;
    }
    if (this.mode.torch && !p.zclass && cmd.buttons & ~p.lastButtons & BTN.LIGHT) {
      p.light = !p.light;
      this.events.push({ e: 'snd', s: 'light', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: p.id });
    }
    this.mode.onUse(p, (cmd.buttons & BTN.USE) !== 0, cmd.buttons & ~p.lastButtons);
    // Schalter vor Waffen am Boden: Ein Tastendruck tut nur eins von beidem
    const pressed = this.controls.any && !p.action && !p.zclass && (cmd.buttons & ~p.lastButtons & BTN.USE) !== 0 && this.mode.canMove(p) && this.controls.press(this.eyePos(p), p.yaw, p.pitch, p.id);
    this.drops?.input(p, pressed ? cmd.buttons & ~BTN.USE : cmd.buttons);
    p.lastButtons = cmd.buttons;
  }

  eyePos(p: SimPlayer): Vec3 {
    return { x: p.move.pos.x, y: p.move.pos.y + eyeHeight(p.move.duck), z: p.move.pos.z };
  }

  /** Augpunkt eines stehenden Spielers, dessen Füße auf `pos` sind */
  eyeAt(pos: Vec3): Vec3 {
    return { x: pos.x, y: pos.y + eyeHeight(0), z: pos.z };
  }

  // ------------------------------------------------------------------ Lag Compensation

  private recordHistory() {
    const slot = this.hist[this.tick % HIST];
    slot.clear();
    for (const p of this.players.values()) slot.set(p.id, { x: p.move.pos.x, y: p.move.pos.y, z: p.move.pos.z, yaw: p.yaw, duck: p.move.duck, alive: p.alive });
  }

  /** Pose eines Spielers zum (gebrochenen) Tick t; begrenzt auf GAME.maxRewind. */
  poseAt(id: number, t: number): HistEntry | null {
    const maxBack = Math.round(GAME.maxRewind * GAME.tickRate);
    const lo = this.tick - 1 - maxBack;
    const tt = Math.max(lo, Math.min(this.tick - 1, t));
    const t0 = Math.floor(tt),
      t1 = Math.min(this.tick - 1, t0 + 1);
    const a = this.hist[((t0 % HIST) + HIST) % HIST].get(id);
    const b = this.hist[((t1 % HIST) + HIST) % HIST].get(id);
    if (!a) return b ?? null;
    if (!b) return a;
    const f = tt - t0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, yaw: b.yaw, duck: a.duck + (b.duck - a.duck) * f, alive: a.alive && b.alive };
  }

  // ------------------------------------------------------------------ Kampf

  private fireShot(p: SimPlayer, shot: ShotRequest, viewTick: number) {
    p.stats.shots++;
    p.lastFireTick = this.tick;
    const eye = shot.back > 0 ? trailPoint(this.eyePos(p), p.trail[0], p.trail[1], shot.back) : this.eyePos(p);
    const def = shot.weapon;
    const dirs = shotDirections(shot);
    const ends: [number, number, number][] = [];
    const rewind = p.bot ? this.tick - 1 : viewTick;
    // Kandidaten (zurückgespulte Posen)
    const cands: { p: SimPlayer; boxes: ReturnType<typeof playerHitboxes>; pose: Vec3 }[] = [];
    for (const o of this.players.values()) {
      if (o === p || !o.alive || o.safe) continue;
      if (this.allied(o, p) && (!this.friendlyFire || this.opts.mode === 'zombie')) continue;
      const pose = this.poseAt(o.id, rewind) ?? { x: o.move.pos.x, y: o.move.pos.y, z: o.move.pos.z, yaw: o.yaw, duck: o.move.duck, alive: true };
      if (!pose.alive) continue;
      cands.push({ p: o, boxes: playerHitboxes(pose, pose.yaw, pose.duck), pose });
    }
    const npcTargets = this.npcHitTargets(p);
    const hitDamage = new Map<SimPlayer, { hp: number; ap: number; region: HitRegion; wall: boolean; dist: number; dir: Vec3; at: Vec3; n: number }>();
    for (const dir of dirs) {
      const worldHits = this.world.raycastAll(eye, dir, def.range);
      let power = 1;
      let wall = false;
      let end = def.range;
      // Spieler-/NPC-Treffer entlang des Strahls
      let bestPlayer: { t: number; region: HitRegion; target: SimPlayer | null; npc: number; pose?: Vec3 } | null = null;
      for (const c of cands) {
        const h = rayHitboxes(eye, dir, c.boxes, def.range);
        if (h && (!bestPlayer || h.t < bestPlayer.t)) bestPlayer = { t: h.t, region: h.region, target: c.p, npc: -1, pose: c.pose };
      }
      for (const n of npcTargets) {
        const h = rayHitboxes(eye, dir, n.boxes, def.range);
        if (h && (!bestPlayer || h.t < bestPlayer.t)) bestPlayer = { t: h.t, region: h.region, target: null, npc: n.id };
      }
      for (const wh of worldHits) {
        if (bestPlayer && wh.t > bestPlayer.t) break;
        if (power <= 0) break;
        if (wh.pane >= 0) {
          // Glas: springt oder bricht, die Kugel fliegt weiter
          this.glass.hit(wh.pane, def.damage * power, { x: eye.x + dir.x * wh.t, y: eye.y + dir.y * wh.t, z: eye.z + dir.z * wh.t }, dir, this.time);
          power -= GLASS.powerLoss;
          continue;
        }
        // Einschlag
        this.events.push({ e: 'impact', x: q3(eye.x + dir.x * wh.t), y: q3(eye.y + dir.y * wh.t), z: q3(eye.z + dir.z * wh.t), nx: q2(wh.nx), ny: q2(wh.ny), nz: q2(wh.nz), m: wh.mat });
        const thick = Math.max(0.05, wh.tExit - wh.t);
        const loss = wh.shootThrough ? 0.08 : (MATERIALS[wh.mat].penetrationLoss * thick) / Math.max(0.01, def.penetration);
        power -= loss;
        wall ||= !wh.shootThrough;
        if (power <= 0.15) {
          power = 0;
          end = wh.t;
          break;
        }
      }
      if (power > 0 && bestPlayer) {
        end = bestPlayer.t;
        if (bestPlayer.target) {
          const v = bestPlayer.target;
          const dmg = computeDamage(def, bestPlayer.region, bestPlayer.t, v.armor, v.helmet, power);
          const prev = hitDamage.get(v);
          if (prev) {
            prev.hp += dmg.health;
            prev.ap += dmg.armor;
            prev.n++;
            if (bestPlayer.region === 'head') prev.region = 'head';
          } else {
            // Trefferpunkt vom zurückgespulten auf den heutigen Standort des Ziels übertragen (nur für die Darstellung)
            const o = bestPlayer.pose!,
              t = bestPlayer.t;
            const at = { x: eye.x + dir.x * t - o.x + v.move.pos.x, y: eye.y + dir.y * t - o.y + v.move.pos.y, z: eye.z + dir.z * t - o.z + v.move.pos.z };
            hitDamage.set(v, { hp: dmg.health, ap: dmg.armor, region: bestPlayer.region, wall, dist: bestPlayer.t, dir, at, n: 1 });
          }
        } else {
          // Durchschlag: weitere Gegner auf derselben Bahn, solange keine Wand dazwischen ist
          let more = this.mode.pierce?.(p) ?? 0;
          const first = bestPlayer;
          this.damageNpc(first.npc, p, def, first.region, first.t, power, dir);
          if (more > 0) {
            const stop = worldHits.find((w) => w.pane < 0 && !w.shootThrough && w.t > first.t)?.t ?? def.range;
            const line = npcTargets
              .filter((n) => n.id !== first.npc)
              .flatMap((n) => {
                const h = rayHitboxes(eye, dir, n.boxes, stop);
                return h && h.t > first.t ? [{ ...h, id: n.id }] : [];
              })
              .sort((a, b) => a.t - b.t);
            for (const h of line) {
              if (more-- <= 0) break;
              this.damageNpc(h.id, p, def, h.region, h.t, power * 0.8, dir);
              end = h.t;
            }
          }
        }
      } else if (power > 0) {
        // Trainingsziele (kein Spieler getroffen)
      }
      ends.push([q2(eye.x + dir.x * end), q2(eye.y + dir.y * end), q2(eye.z + dir.z * end)]);
      for (const s of this.smokes) s.vol.shot(eye, { x: eye.x + dir.x * end, y: eye.y + dir.y * end, z: eye.z + dir.z * end }, smokeTunnel(def), this.time);
      this.hitTrainingTargets(p, eye, dir, end, def);
    }
    for (const [v, h] of hitDamage) {
      p.stats.hits++;
      this.applyDamage(v, h.hp, h.ap, p, def.id, h.region, h.wall, h.at, h.n);
      if (v.zclass && v.alive) {
        // Rückstoß auf Zombies
        const k = (def.damage * def.pellets * 0.012 + 0.3) * (v.zclass === 1 ? 0.7 : 1) * ZOMBIE.knockbackScale;
        v.knock.x += h.dir.x * k;
        v.knock.z += h.dir.z * k;
      }
    }
    this.noise(eye, def.category === 'pistol' ? 38 : def.category === 'sniper' ? 56 : def.category === 'lmg' ? 52 : 46, p);
    this.events.push({ e: 'shot', p: p.id, w: WEAPON_INDEX[def.id], o: [q2(eye.x), q2(eye.y), q2(eye.z)], h: ends });
  }

  /** Hook für Trainingsziele (PracticeMode überschreibt über setTargetHandler). */
  targetHandler: ((p: SimPlayer, eye: Vec3, dir: Vec3, maxT: number, def: WeaponDef) => void) | null = null;
  private hitTrainingTargets(p: SimPlayer, eye: Vec3, dir: Vec3, maxT: number, def: WeaponDef) {
    this.targetHandler?.(p, eye, dir, maxT, def);
  }

  /** Hooks für NPC-Zombies (ZombieMode). */
  npcHitTargets: (p: SimPlayer) => { id: number; boxes: ReturnType<typeof playerHitboxes> }[] = () => [];
  damageNpc: (id: number, by: SimPlayer, def: WeaponDef, region: HitRegion, dist: number, power: number, dir: Vec3) => void = () => {};

  private melee(p: SimPlayer, heavy: boolean, viewTick: number) {
    p.lastMelee = { tick: this.tick, heavy };
    const eye = this.eyePos(p);
    const dir = dirFromAngles(p.yaw, p.pitch);
    const def = activeWeapon(p.gun);
    const range = def.range;
    const wh = this.world.raycast(eye, dir, range);
    const maxT = wh ? wh.t : range;
    let best: { t: number; region: HitRegion; v: SimPlayer } | null = null;
    for (const o of this.players.values()) {
      if (o === p || !o.alive || o.safe) continue;
      if (this.allied(o, p) && (!this.friendlyFire || this.opts.mode === 'zombie')) continue;
      const pose = (p.bot ? null : this.poseAt(o.id, viewTick)) ?? { x: o.move.pos.x, y: o.move.pos.y, z: o.move.pos.z, yaw: o.yaw, duck: o.move.duck, alive: true };
      // Nahkampf: etwas großzügigere Hitboxen (Klingenbreite)
      const h = rayHitboxes(eye, dir, playerHitboxes(pose, pose.yaw, pose.duck, 1.25), maxT);
      if (h && (!best || h.t < best.t)) best = { t: h.t, region: h.region, v: o };
    }
    const npcBest = (() => {
      let b: { t: number; id: number; region: HitRegion } | null = null;
      for (const n of this.npcHitTargets(p)) {
        const h = rayHitboxes(eye, dir, n.boxes.map((x) => ({ ...x, r: x.r * 1.25 })), maxT);
        if (h && (!b || h.t < b.t)) b = { t: h.t, id: n.id, region: h.region };
      }
      return b;
    })();
    this.events.push({ e: 'snd', s: p.zclass ? 'zattack' : 'knife', x: q2(eye.x), y: q2(eye.y), z: q2(eye.z), p: p.id });
    if (best && (!npcBest || best.t <= npcBest.t)) {
      const v = best.v;
      // Rückenstich: deutlich mehr Schaden
      const toV = Math.atan2(-(v.move.pos.x - p.move.pos.x), -(v.move.pos.z - p.move.pos.z));
      const back = Math.abs(((v.yaw - toV + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 0.9;
      let dmg = heavy ? (back ? 180 : 65) : back ? 90 : def.damage;
      if (p.zclass) {
        this.infectOrDamage(p, v, dmg);
        return;
      }
      const ap = v.armor > 0 ? Math.min(v.armor, dmg * 0.15) : 0;
      if (v.armor > 0) dmg = Math.round(dmg * def.armorPen);
      p.stats.hits++;
      this.applyDamage(v, dmg, ap, p, def.id, best.region, false, { x: eye.x + dir.x * best.t, y: eye.y + dir.y * best.t, z: eye.z + dir.z * best.t });
    } else if (npcBest) {
      this.damageNpc(npcBest.id, p, def, npcBest.region, npcBest.t, heavy ? 1.6 : 1, dir);
    } else if (wh && wh.pane >= 0) {
      this.glass.hit(wh.pane, GLASS.hp, { x: eye.x + dir.x * wh.t, y: eye.y + dir.y * wh.t, z: eye.z + dir.z * wh.t }, dir, this.time);
    } else if (wh) {
      if (p.zclass) this.mode.onClaw?.(p, { x: eye.x + dir.x * wh.t, y: eye.y + dir.y * wh.t, z: eye.z + dir.z * wh.t });
      this.events.push({ e: 'impact', x: q3(eye.x + dir.x * wh.t), y: q3(eye.y + dir.y * wh.t), z: q3(eye.z + dir.z * wh.t), nx: q2(wh.nx), ny: q2(wh.ny), nz: q2(wh.nz), m: wh.mat });
    }
  }

  /** Zombie-Treffer auf Menschen: infiziert (ZombieMode) oder Schaden. */
  infectOrDamage: (z: SimPlayer, v: SimPlayer, dmg: number) => void = (z, v, dmg) => this.applyDamage(v, dmg, 0, z, 'claws', 'chest', false);

  private throwGrenade(p: SimPlayer, kind: GrenadeKind, lob: boolean) {
    p.lastLob = lob;
    const eye = this.eyePos(p);
    const g = launchGrenade(this.world, this.nextEnt++, kind, p.id, p.team, eye, p.yaw, p.pitch, p.move.vel, lob);
    this.grenades.push(g);
    this.mode.onThrow?.(p, g, lob);
    this.radio.say(p, kind);
    this.events.push({ e: 'snd', s: 'draw', x: q2(eye.x), y: q2(eye.y), z: q2(eye.z), p: p.id });
  }

  /** Die Horde steht schließenden Toren im Weg (ZombieMode) */
  npcObstacles: () => Iterable<{ pos: Vec3; r: number }> = () => [];

  /** Was einem Schott im Weg sein kann: lebende Spieler, die Horde und Granaten */
  *obstacles() {
    yield* this.npcObstacles();
    for (const p of this.players.values()) if (p.alive) yield { pos: p.move.pos, r: MOVEMENT.hullRadius + 0.02 };
    for (const g of this.grenades) yield { pos: g.pos, r: 0.12 };
  }

  /** Eine Düse der Bewässerung geht auf: sichtdichter Nebel, der auch Feuer löscht */
  mist(at: Vec3) {
    const vol = new SmokeVolume(this.world, at);
    this.smokes.push({ id: this.nextEnt++, pos: at, until: this.time + CONTROLS.mistTime, vol, mist: true });
    this.douse(vol);
  }

  private detonate(g: Grenade) {
    const pos = { ...g.pos };
    this.events.push({ e: 'nade', k: g.kind, x: q2(pos.x), y: q2(pos.y), z: q2(pos.z) });
    const owner = this.players.get(g.owner) ?? null;
    this.mode.onNade?.(g.kind, pos, owner);
    this.noise(pos, g.kind === 'frag' ? 56 : g.kind === 'flash' ? 42 : 24, owner);
    if (g.kind === 'smoke') {
      // wie übertragen gerundet, damit Server und Client dieselben Zellen füllen
      const at = { x: q2(pos.x), y: q2(pos.y), z: q2(pos.z) };
      const vol = new SmokeVolume(this.world, at);
      this.smokes.push({ id: g.id, pos: at, until: this.time + GRENADE_RULES.smokeDuration, vol });
      this.douse(vol);
      return;
    }
    if (g.kind === 'fire') {
      const cells = fireCells(this.world, pos);
      if (!cells.length) return;
      this.fires.push({ id: g.id, pos, owner: g.owner, born: this.time, until: this.time + FIRE.duration, next: this.time + 0.1, cells, mask: 2 ** cells.length - 1 });
      // In stehendem Rauch zündet sie nicht
      for (const s of this.smokes) this.douse(s.vol);
      return;
    }
    if (g.kind === 'frag') {
      const def = WEAPON_BY_ID.frag;
      const center = { x: pos.x, y: pos.y + 0.2, z: pos.z };
      for (const s of this.smokes) s.vol.blast(center, this.time);
      this.glass.blast(center, GLASS.blastRange, GLASS.blastDamage, true, this.time);
      for (const v of this.players.values()) {
        if (!v.alive) continue;
        if (owner && v !== owner && this.allied(v, owner) && !this.friendlyFire) continue;
        const chest = { x: v.move.pos.x, y: v.move.pos.y + 1.1, z: v.move.pos.z };
        const d = v3dist(center, chest);
        if (d > def.range) continue;
        if (!this.world.lineOfSight(center, chest) && !this.world.lineOfSight(center, this.eyePos(v))) continue;
        let dmg = def.damage * Math.pow(1 - d / def.range, 1.4);
        let ap = 0;
        if (v.armor > 0) {
          ap = Math.min(v.armor, dmg * 0.4);
          dmg *= def.armorPen;
        }
        if (dmg >= 1) this.applyDamage(v, Math.round(dmg), Math.round(ap), owner, 'frag', 'chest', false);
      }
      this.npcExplosion?.(center, def.range, def.damage * 3, owner);
      return;
    }
    if (g.kind === 'flash') {
      const center = { x: pos.x, y: pos.y + 0.15, z: pos.z };
      for (const v of this.players.values()) {
        if (!v.alive) continue;
        const eye = this.eyePos(v);
        const d = v3dist(center, eye);
        if (d > 32 || !this.world.lineOfSight(center, eye)) continue;
        if (this.smokeBlocks(center, eye)) continue;
        const look = dirFromAngles(v.yaw, v.pitch);
        const to = { x: (center.x - eye.x) / d, y: (center.y - eye.y) / d, z: (center.z - eye.z) / d };
        const dot = look.x * to.x + look.y * to.y + look.z * to.z;
        const angF = dot > 0.5 ? 1 : dot > -0.2 ? 0.55 : 0.18;
        const distF = Math.max(0, 1 - d / 32);
        const dur = GRENADE_RULES.flashMaxDuration * angF * (0.35 + 0.65 * distF);
        if (dur < 0.25) continue;
        v.flashUntil = this.time + dur;
        v.flashDur = dur;
        v.flashBy = g.owner;
        this.events.push({ e: 'flash', p: v.id, amount: q2(angF * distF), dur: q2(dur) });
      }
      this.npcFlash?.(center);
    }
  }

  /** Neue Runde: fliegende Granaten, Rauch und Feuer der alten Runde verschwinden, Scheiben sind wieder heil */
  clearUtility() {
    this.grenades.length = this.smokes.length = this.fires.length = 0;
    this.burning.clear();
    this.glass.reset();
    this.controls.reset();
  }

  /** Ansage aus dem Funkmenü. Gibt einen Fehlertext zurück, wenn sie nicht möglich ist. */
  order(pid: number, id: string): string | null {
    const p = this.players.get(pid);
    if (!p || p.team === 0) return 'Ohne Team kein Funk';
    if (!p.alive || p.zclass > 0) return 'Funken geht nur, solange du lebst';
    const m = orderMenu(this.modeId).find((x) => x === id);
    if (!m) return 'Diese Ansage gibt es hier nicht';
    const log = (this.orderLog.get(pid) ?? []).filter((t) => this.time - t < ORDER_LIMIT.window);
    if (log.length >= ORDER_LIMIT.burst || (log.length && this.time - log[log.length - 1] < ORDER_LIMIT.gap)) return 'Funk: kurz warten';
    log.push(this.time);
    this.orderLog.set(pid, log);
    // „Brauche Hilfe“, „Alles klar“, „Position halten“: dazu gehört, wo man steht
    this.radio.order(p, m, m === 'help' || m === 'clear' || m === 'hold' || m === 'follow' ? placeName(this.map, p.move.pos) : '');
    if (this.mode.onOrder?.(p, m)) this.radio.team(p.team, 'yes', 0.3);
    return null;
  }
  private readonly orderLog = new Map<number, number[]>();

  /** Rauch löscht alle Felder, die er bedeckt. */
  private douse(smoke: SmokeVolume) {
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      f.cells.forEach((c, k) => {
        if (smoke.body(c.x, c.y + 0.35, c.z, 1) > 0.5) f.mask &= ~(1 << k);
      });
      if (!f.mask) this.fires.splice(i, 1);
    }
  }

  /** Brandflächen: Schaden in festen Schritten, steigt mit jedem Schritt ohne Pause. Mehrere Feuer zählen nur einmal. */
  private burn() {
    const hurt = new Set<number>();
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i];
      if (f.until <= this.time) {
        this.fires.splice(i, 1);
        continue;
      }
      if (this.time < f.next) continue;
      f.next += FIRE.tick;
      const age = this.time - f.born;
      const owner = this.players.get(f.owner) ?? null;
      for (const v of this.players.values()) {
        if (!v.alive || hurt.has(v.id)) continue;
        if (owner && v !== owner && this.allied(v, owner) && !this.friendlyFire) continue;
        if (!inFire(f.cells, f.mask, age, v.move.pos)) continue;
        hurt.add(v.id);
        let b = this.burning.get(v.id);
        // zweites Feuer im selben Takt: kein doppelter Schaden
        if (b && this.time - b.at < FIRE.tick * 0.9) continue;
        if (!b || this.time - b.at > 0.8) this.burning.set(v.id, (b = { n: 0, at: 0 }));
        const dmg = Math.min(FIRE.damageMax, FIRE.damageStart + FIRE.damageStep * b.n) * (v.zclass ? FIRE.zombieFactor : 1);
        b.n++;
        b.at = this.time;
        this.applyDamage(v, Math.round(dmg), 0, owner, 'fire', 'legs', false);
      }
      this.npcBurn?.((p) => inFire(f.cells, f.mask, age, p), FIRE.damageMax * FIRE.zombieFactor, owner);
    }
  }

  /** Brennt es an dieser Stelle (oder gleich)? Für Bots; `margin` in m */
  fireAt(p: Vec3, margin = 0): Fire | null {
    for (const f of this.fires) if (inFire(f.cells, f.mask, this.time - f.born, p, margin)) return f;
    return null;
  }

  /** Hooks für Bots in Sondermodi */
  botNpcTargets?: () => import('./bots').BotTarget[];
  /** direct: Ziel liegt in unmittelbarer, frei begehbarer Nähe (kein Pfad nötig) */
  botGoal?: (p: SimPlayer) => { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number }; board?: boolean } | null;

  npcExplosion?: (center: Vec3, radius: number, damage: number, by: SimPlayer | null) => void;
  npcFlash?: (center: Vec3) => void;
  npcBurn?: (hit: (p: Vec3) => boolean, damage: number, by: SimPlayer | null) => void;

  /** Verdeckt Rauch oder ein Vorhang die Strecke a–b? Löcher durch Explosionen und Schüsse zählen als frei. */
  smokeBlocks(a: Vec3, b: Vec3): boolean {
    if (this.controls.veiled(a, b)) return true;
    let depth = 0;
    for (const s of this.smokes) {
      const left = s.until - this.time;
      depth += s.vol.depth(a, b, this.time, smokeLife(s.mist) - left, left, SMOKE.blockDepth - depth);
      if (depth >= SMOKE.blockDepth) return true;
    }
    return false;
  }

  applyDamage(v: SimPlayer, hp: number, ap: number, attacker: SimPlayer | null, weapon: string, region: HitRegion, wallbang: boolean, at?: Vec3, pellets = 1) {
    if (!v.alive || v.safe || this.mode.harmless) return;
    if (this.time < v.protectUntil && attacker) return;
    let mult = 1;
    if (attacker && attacker !== v) mult = this.mode.allowDamage(attacker, v);
    if (mult <= 0) return;
    const dHp = Math.max(1, Math.round(hp * mult));
    v.armor = Math.max(0, v.armor - Math.round(ap * mult));
    const real = Math.min(v.hp, dHp);
    v.hp -= dHp;
    if (attacker && attacker !== v) {
      v.lastHurtBy = attacker.id;
      if (this.allied(attacker, v)) attacker.stats.teamDamage += real;
      else {
        attacker.stats.damage += real;
        v.roundDamage.set(attacker.id, (v.roundDamage.get(attacker.id) ?? 0) + real);
        const d = attacker.dealt.get(v.id);
        if (d) (d[0] += real), d[1]++;
        else attacker.dealt.set(v.id, [real, 1]);
      }
    }
    const killed = v.hp <= 0;
    if (attacker && attacker !== v) this.onPlayerHit?.(attacker, v, region, killed, weapon, wallbang);
    // Treffer verlangsamen („Tagging“), nicht bei Fallschaden und nicht bei Zombies (die haben Rückstoß)
    if (attacker && !killed && weapon !== 'fall' && weapon !== 'fire' && !v.zclass) applyTagging(v.move, real);
    // Zombie Escape: Treffer bremsen Zombies spürbar und summieren sich (erholt sich über tagRecovery)
    if (attacker && !killed && v.zclass) v.move.velMod = Math.max(ZOMBIE.slowMin, v.move.velMod - real * ZOMBIE.slowPerDamage);
    this.events.push({
      e: 'hit',
      a: attacker?.id ?? 0,
      v: v.id,
      d: real,
      r: region,
      k: killed,
      x: q2(at?.x ?? v.move.pos.x),
      y: q2(at?.y ?? v.move.pos.y + (region === 'head' ? 1.65 : 1.1)),
      z: q2(at?.z ?? v.move.pos.z),
      ...(WEAPON_BY_ID[weapon]?.category === 'knife' || weapon === 'claws' || weapon === 'zombie' ? { c: 1 as const } : weapon === 'frag' || weapon === 'bomb' ? { c: 2 as const } : weapon === 'fall' ? { c: 3 as const } : weapon === 'fire' ? { c: 4 as const } : null),
      ...(pellets > 1 ? { n: pellets } : null),
    });
    if (attacker && !killed && v.hp < 40 && v.hp + real >= 40) this.radio.say(v, 'hurt');
    if (killed) this.killPlayer(v, attacker, weapon, region === 'head', wallbang);
  }

  killPlayer(v: SimPlayer, killer: SimPlayer | null, weapon: string, hs: boolean, wb: boolean, silent = false) {
    v.alive = false;
    v.hp = 0;
    v.action = null;
    v.stats.deaths++;
    let assister = 0;
    let flags = killer && killer !== v ? this.killFlags(killer, v, WEAPON_BY_ID[weapon]) : 0;
    if (killer && killer !== v) {
      if (this.allied(killer, v)) {
        killer.stats.teamKills++;
        killer.stats.kills = Math.max(0, killer.stats.kills - 1);
        killer.stats.score -= 2;
      } else {
        killer.stats.kills++;
        killer.stats.roundKills++;
        killer.stats.score += 2;
        if (hs) killer.stats.hs++;
        countGun(killer.stats, weapon);
      }
      for (const [aid, dmg] of v.roundDamage)
        if (aid !== killer.id && dmg >= 40) {
          const a = this.players.get(aid);
          if (a) {
            a.stats.assists++;
            a.stats.score += 1;
            assister = aid;
          }
          break;
        }
      // keine Vorlage durch Schaden: hat ein Mitspieler das Opfer geblendet, zählt das
      const fl = !assister && v.flashUntil > this.time ? this.players.get(v.flashBy ?? 0) : undefined;
      if (fl && fl !== killer && this.allied(fl, killer) && !this.allied(fl, v)) {
        fl.stats.assists++;
        fl.stats.score += 1;
        assister = fl.id;
        flags |= KF.FLASH_ASSIST;
      }
    }
    this.mode.onKill(killer, v, weapon);
    this.drops?.dropBest(v);
    if (!silent) this.events.push({ e: 'kill', a: killer?.id ?? 0, v: v.id, w: weapon, hs, wb, as: assister, ...(flags ? { f: flags } : null) });
    if (!silent && !v.bot && this.drops) this.damageReport(v);
  }

  /** Umstände eines Abschusses mit Schusswaffe (Bits KF) */
  private killFlags(k: SimPlayer, v: SimPlayer, def: WeaponDef | undefined): number {
    if (!def || def.category === 'knife' || def.category === 'grenade') return 0;
    let f = 0;
    if (k.flashUntil - this.time > 0.4) f |= KF.BLIND;
    if (def.category === 'sniper' && k.gun.zoom < 0) f |= KF.NOSCOPE;
    if (!k.move.onGround) f |= KF.AIR;
    const a = this.eyePos(k),
      b = this.eyePos(v);
    let smoke = 0;
    // Löcher zählen hier nicht: Auch durch den eigenen Schusstunnel ging es durch den Rauch
    for (const s of this.smokes) smoke += s.vol.depth(a, b, -1, smokeLife(s.mist) - (s.until - this.time), s.until - this.time, 0.6);
    if (smoke >= 0.6) f |= KF.SMOKE;
    return f;
  }

  /** Schadensbericht dieser Runde an Spieler p schicken (nach dem Tod und am Rundenende) */
  damageReport(p: SimPlayer) {
    const g = [...p.dealt].map(([id, [d, n]]): [number, number, number] => [id, d, n]);
    const t: [number, number, number][] = [];
    for (const o of this.players.values()) {
      const d = o.dealt.get(p.id);
      if (d) t.push([o.id, d[0], d[1]]);
    }
    if (g.length || t.length) this.events.push({ e: 'report', p: p.id, g, t });
  }

  // ------------------------------------------------------------------ Kaufen

  /**
   * Kaufwunsch. `item` mit Vorzeichen: „-ak“ gibt einen in dieser Runde gekauften, unbenutzten Gegenstand zurück,
   * „>ak“ kauft eine Waffe für Mitspieler und legt sie vor die Füße.
   */
  buy(pid: number, item: string): boolean {
    const p = this.players.get(pid);
    if (!p || !p.alive) return false;
    const fail = (reason: string) => {
      this.events.push({ e: 'buy', p: pid, item, ok: false, reason });
      return false;
    };
    if (!this.mode.canBuy(p)) return fail('Kaufen ist hier oder jetzt nicht möglich');
    const free = this.mode.buyFree();
    if (item[0] === '-') {
      const why = free ? 'Hier gibt es nichts zurückzugeben' : this.sellBack(p, item.slice(1));
      if (why) return fail(why);
      this.events.push({ e: 'buy', p: pid, item, ok: true });
      return true;
    }
    if (item[0] === '>') {
      const def = Object.hasOwn(WEAPON_BY_ID, item.slice(1)) ? WEAPON_BY_ID[item.slice(1)] : undefined;
      if (free || !this.drops || !def || def.category === 'knife' || def.category === 'grenade') return fail('Das lässt sich nicht weitergeben');
      if (!def.teams.includes(p.team as 1 | 2)) return fail('Für dein Team nicht verfügbar');
      if (p.money < def.price) return fail('Nicht genug Geld');
      p.money -= def.price;
      this.drops.gift(p, def);
      this.events.push({ e: 'buy', p: pid, item, ok: true });
      return true;
    }
    let price = 0;
    const def = WEAPON_BY_ID[item];
    if (item === 'kevlar' || item === 'helmet') {
      if (item === 'kevlar' && p.armor >= 100) return fail('Bereits gepanzert');
      if (item === 'helmet' && p.armor >= 100 && p.helmet) return fail('Bereits ausgerüstet');
      price = item === 'kevlar' ? 650 : p.armor >= 100 ? 350 : 1000;
    } else if (item === 'defuser') {
      if (p.team !== 2) return fail('Nur für Verteidiger');
      if (p.defuser) return fail('Bereits vorhanden');
      price = 400;
    } else if (def) {
      if (def.category === 'knife') return fail('Nicht käuflich');
      if (!def.teams.includes(p.team as 1 | 2) && !free && !this.mode.allWeapons) return fail('Für dein Team nicht verfügbar');
      price = def.price;
      if (def.category === 'grenade') {
        const k = def.grenade!;
        if (p.gun.grenades.length >= GRENADE_RULES.maxTotal) return fail('Granatenlimit erreicht');
        if (p.gun.grenades.filter((g) => g === k).length >= GRENADE_RULES.maxPerKind[k]) return fail('Limit für diese Granate');
      }
    } else return fail('Unbekannter Gegenstand');
    if (!free && p.money < price) return fail('Nicht genug Geld');
    if (!free) {
      p.money -= price;
      p.bought.push({ item, price, armor: p.armor });
    }
    if (item === 'kevlar') p.armor = 100;
    else if (item === 'helmet') {
      p.armor = 100;
      p.helmet = true;
    } else if (item === 'defuser') p.defuser = true;
    else if (def) {
      if (def.category === 'grenade') p.gun.grenades.push(def.grenade!);
      else {
        const slot = def.slot as 1 | 2;
        // Die kostenlose Startpistole verschwindet einfach (sonst ließen sich mit Kauf und Rückgabe Pistolen stapeln)
        if (!free && p.gun.slots[slot]?.id !== DEFAULT_PISTOL[p.team as 1 | 2]) this.drops?.dropSlot(p, slot);
        p.gun.slots[slot] = { id: def.id, mag: magOf(p.gun, def), reserve: def.reserve };
        p.gun.active = 3;
        p.gun.slots[3] = p.gun.slots[3] ?? { id: 'knife', mag: 0, reserve: 0 };
        // direkt ausrüsten
        p.gun.drawEnd = p.gun.time + def.drawTime;
        p.gun.active = slot;
        p.gun.reloadEnd = 0;
        p.gun.zoom = -1;
      }
    }
    this.events.push({ e: 'buy', p: pid, item, ok: true });
    return true;
  }

  /** Noch unbenutzt und deshalb zurückzugeben? */
  private canReturn(p: SimPlayer, b: { item: string; armor: number }): boolean {
    const def = WEAPON_BY_ID[b.item];
    if (b.item === 'helmet') return p.helmet && p.armor >= 100;
    if (b.item === 'kevlar') return p.armor >= 100 && !p.bought.some((x) => x.item === 'helmet');
    if (b.item === 'defuser') return p.defuser;
    if (!def) return false;
    if (def.category === 'grenade') return p.gun.grenades.includes(def.grenade!) && !p.gun.pin;
    const h = p.gun.slots[def.slot as 1 | 2];
    return !!h && h.id === def.id && h.mag === magOf(p.gun, def) && h.reserve === def.reserve;
  }

  /** Kauf rückgängig machen; liefert einen Fehlertext, wenn es nicht geht */
  private sellBack(p: SimPlayer, item: string): string | null {
    const i = p.bought.map((b) => b.item).lastIndexOf(item);
    if (i < 0) return 'Nicht in dieser Runde gekauft';
    const b = p.bought[i];
    if (!this.canReturn(p, b)) return 'Schon benutzt oder nicht mehr vorhanden';
    const def = WEAPON_BY_ID[item];
    if (item === 'helmet') {
      p.helmet = false;
      p.armor = b.armor;
    } else if (item === 'kevlar') p.armor = b.armor;
    else if (item === 'defuser') p.defuser = false;
    else if (def.category === 'grenade') {
      p.gun.grenades.splice(p.gun.grenades.lastIndexOf(def.grenade!), 1);
      p.gun.grenadeSel = 0;
      if (p.gun.active === 4 && !p.gun.grenades.length) selectBest(p.gun);
    } else {
      const slot = def.slot as 1 | 2;
      p.gun.slots[slot] = null;
      if (slot === 2) giveWeapon(p.gun, DEFAULT_PISTOL[p.team as 1 | 2]);
      p.gun.active = 3;
      selectBest(p.gun);
    }
    p.bought.splice(i, 1);
    p.money = Math.min(ECONOMY.maxMoney, p.money + b.price);
    return null;
  }

  /** Was der Spieler gerade zurückgeben kann (für das Kaufmenü) */
  refundable(p: SimPlayer): string[] {
    return p.bought.filter((b) => this.canReturn(p, b)).map((b) => b.item);
  }

  // ------------------------------------------------------------------ Snapshots

  takeEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    if (this.vis) {
      // Hörbare Geräusche vormerken: solche Gegner werden auch ohne Sichtlinie übertragen (räumlicher Klang)
      for (const ev of e) {
        if (ev.e === 'shot') this.vis.noteNoise(ev.p, 150);
        else if (ev.e === 'snd' && ev.p) {
          const r = SOUND_RANGE[ev.s];
          if (r) this.vis.noteNoise(ev.p, r);
        }
      }
    }
    return e;
  }

  playerSnaps(): PlayerSnap[] {
    const out: PlayerSnap[] = [];
    for (const p of this.players.values()) {
      if (p.team === 0) continue;
      let flags = 0;
      if (p.alive) flags |= PF.ALIVE;
      if (p.move.onGround) flags |= PF.GROUND;
      if (p.gun.reloadEnd > 0) flags |= PF.RELOAD;
      if (this.tick - p.lastFireTick < 4) flags |= PF.FIRING;
      if (p.hasBomb) flags |= PF.BOMB;
      if (p.action?.kind === 'defuse') flags |= PF.DEFUSING;
      if (p.action?.kind === 'plant') flags |= PF.PLANTING;
      if (p.gun.zoom >= 0) flags |= PF.ZOOM;
      if (p.walking) flags |= PF.WALK;
      if (p.light && p.alive) flags |= PF.LIGHT;
      // Reihenfolge wichtig: ALT gehört immer zu der einen laufenden Bewegung
      if (this.tick - p.lastMelee.tick < MELEE_SHOW) flags |= PF.MELEE | (p.lastMelee.heavy ? PF.ALT : 0);
      else if (p.gun.active === 4 && p.gun.switchAt > 0) flags |= PF.THROWN | (p.lastLob ? PF.ALT : 0);
      else if (p.gun.active === 4 && p.gun.pin) flags |= PF.PIN | (p.gun.pin === 2 ? PF.ALT : 0);
      const row: PlayerSnap = [
        p.id,
        q2(p.move.pos.x),
        q2(p.move.pos.y),
        q2(p.move.pos.z),
        q3(p.yaw),
        q3(p.pitch),
        q2(p.move.duck),
        flags,
        WEAPON_INDEX[activeWeapon(p.gun).id] ?? 0,
        Math.max(0, Math.round(p.hp)),
        p.zclass,
      ];
      if (p.gun.reloadEnd > 0) row.push(q3(reloadProgress(p.gun)), p.gun.loadEmpty ? p.gun.loads : -p.gun.loads);
      out.push(row);
    }
    return out;
  }

  /** Snapshot für einen Empfänger (shared = gemeinsamer Teil, der einmal pro Tick berechnet wird). */
  snapshotFor(pid: number, shared: Omit<Snapshot, 'ack' | 'me' | 'r'> & { r?: Snapshot['r'] }): Snapshot {
    const p = this.players.get(pid) ?? null;
    const g = p?.gun;
    const s = (h: { id: string; mag: number; reserve: number } | null): [string, number, number] | null => (h ? [h.id, h.mag, h.reserve] : null);
    const vis = this.vis;
    const pl = vis && !p ? [] : vis && p ? shared.pl.filter((row) => row[0] === pid || (this.players.get(row[0]) ? vis.allows(p, this.players.get(row[0])!) : true)) : shared.pl;
    return {
      ...shared,
      pl,
      ...(vis && shared.dw ? { dw: this.drops!.visibleTo(shared.dw, p?.team ?? 0) } : {}),
      ack: p?.lastSeq ?? -1,
      me:
        p && g
          ? {
              pos: [p.move.pos.x, p.move.pos.y, p.move.pos.z],
              vel: [p.move.vel.x, p.move.vel.y, p.move.vel.z],
              onGround: p.move.onGround,
              duck: p.move.duck,
              jumpHeld: p.move.jumpHeld,
              mv: [p.move.fatigue, p.move.velMod, p.move.duckSpeed, p.move.crouchHeld ? 1 : 0],
              hp: Math.max(0, p.hp),
              armor: p.armor,
              helmet: p.helmet,
              defuser: p.defuser,
              money: p.money,
              gun: {
                s1: s(g.slots[1]),
                s2: s(g.slots[2]),
                s3: s(g.slots[3]),
                gr: [...g.grenades],
                active: g.active,
                sel: g.grenadeSel,
                time: g.time,
                nextFire: g.nextFire,
                reloadEnd: g.reloadEnd,
                ld: [g.loads, g.loadsLeft, g.loadEmpty ? 1 : 0],
                drawEnd: g.drawEnd,
                shotsFired: g.shotsFired,
                rY: g.recoilYaw,
                rP: g.recoilPitch,
                accum: g.accum,
                lastShot: g.lastShot,
                zoom: g.zoom,
                aH: g.attackHeld,
                a2H: g.attack2Held,
                pin: g.pin,
                sc: g.shotCounter,
                ret: g.returnSlot,
                swAt: g.switchAt,
                ...(g.mod ? { mod: [g.mod.reload, g.mod.interval, g.mod.mag] as [number, number, number] } : null),
              },
              flash: Math.max(0, p.flashUntil - this.time),
              flashDur: p.flashDur,
              spectate: 0,
              bomb: p.hasBomb,
              cm: this.mode.canMove(p) && !p.action,
              cf: this.mode.canFire(p) && this.time >= p.protectUntil - 1.4,
              bf: this.mode.buyFree(),
              zs: zombieSpeed(p.zclass) * (p.speedBonus ?? 1),
              yaw: p.spawnAim?.yaw ?? p.yaw,
              pitch: p.spawnAim?.pitch ?? p.pitch,
              sp: p.spawnCount ?? 0,
              ...(p.safe ? { ride: 1 as const } : null),
              ...(!p.alive && !isFragMode(this.modeId) ? { mates: this.matesOf(p) } : {}),
            }
          : null,
      r: this.mode.roundInfo(p),
    } as Snapshot;
  }

  /** Lebende Mitspieler, denen ein Toter zuschauen kann (nur das eigene Team) */
  private matesOf(p: SimPlayer): NonNullable<SelfState['mates']> {
    return this.mateStates((q) => q !== p && this.allied(q, p));
  }
  /** Ausrüstung lebender Spieler, wie sie Zuschauer brauchen */
  mateStates(who: (q: SimPlayer) => boolean): NonNullable<SelfState['mates']> {
    const out: NonNullable<SelfState['mates']> = [];
    for (const q of this.players.values()) {
      if (!q.alive || q.team === 0 || !who(q)) continue;
      const h = activeHeld(q.gun);
      out.push([q.id, h?.mag ?? 0, h?.reserve ?? 0, Math.round(q.armor), (q.helmet ? 1 : 0) + (q.defuser ? 2 : 0), q.gun.zoom, q2(q.gun.recoilYaw), q2(q.gun.recoilPitch)]);
    }
    return out;
  }

  sharedSnapshot(): Omit<Snapshot, 'ack' | 'me' | 'r'> {
    const snap: Omit<Snapshot, 'ack' | 'me' | 'r'> = {
      t: this.tick,
      pl: this.playerSnaps(),
    };
    this.vis?.update();
    if (this.grenades.length) snap.gr = this.grenades.map((g) => [g.id, GRENADE_KINDS.indexOf(g.kind), q2(g.pos.x), q2(g.pos.y), q2(g.pos.z)]);
    if (this.smokes.length) snap.sm = this.smokes.map((s): SmokeSnap => {
      const row: SmokeSnap = [s.id, q2(s.pos.x), q2(s.pos.y), q2(s.pos.z), q2(s.until - this.time)];
      if (s.mist) row.push(1);
      return row;
    });
    if (this.fires.length) snap.fi = this.fires.map((f) => [f.id, Math.round(f.pos.x * 100), Math.round(f.pos.y * 100), Math.round(f.pos.z * 100), Math.round((f.until - this.time) * 20), f.mask]);
    if (this.drops?.list.length) snap.dw = this.drops.snapshot();
    const gl = this.glass.code();
    if (gl) snap.gl = gl;
    const ct = this.controls.any ? this.controls.code() : undefined;
    if (ct) snap.ct = ct;
    this.decorateSnapshot?.(snap);
    return snap;
  }

  decorateSnapshot?: (snap: Omit<Snapshot, 'ack' | 'me' | 'r'>) => void;

  /** Spielerliste. Mit `viewerTeam` wird das Geld gegnerischer Spieler verborgen (-1), damit kein Informationsvorteil entsteht. */
  roster(viewerTeam?: Team): RosterEntry[] {
    return [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      bot: p.bot,
      kills: p.stats.kills,
      deaths: p.stats.deaths,
      assists: p.stats.assists,
      hs: p.stats.hs,
      damage: p.stats.damage,
      score: p.stats.score,
      mvps: p.stats.mvps,
      money: viewerTeam === undefined || viewerTeam === p.team ? p.money : -1,
      ping: p.ping,
      alive: p.alive,
      connected: p.connected,
      rank: p.rankLabel,
      ...(p.skins && Object.keys(p.skins).length ? { sk: p.skins } : {}),
      ...(p.frame ? { fr: p.frame } : {}),
      ...(p.badge && !p.bot ? p.badge : {}),
      ...(p.wear?.glove ? { gl: p.wear.glove } : {}),
      ...(p.wear?.outfit ? { of: p.wear.outfit } : {}),
      lk: p.look,
      ...(p.squad === undefined ? {} : { sq: p.squad }),
      ...(p.alive && p.team !== 0 && this.drops && (viewerTeam === undefined || viewerTeam === p.team) ? { eq: equipmentOf(p) } : {}),
    }));
  }

  msg(text: string, kind: 'info' | 'warn' | 'round' = 'info') {
    this.events.push({ e: 'msg', text, kind });
  }

  seedFor(s: string) {
    return hashString(s);
  }

  get modeId(): ModeId {
    return this.opts.mode;
  }
}
