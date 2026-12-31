import { Benchmark, benchPath, loadStats, type BenchResult } from './benchmark';
import * as THREE from 'three';
import {
  BTN,
  CollisionWorld,
  DEFAULT_PISTOL,
  CURFEW,
  DEG,
  GAME,
  MOVEMENT,
  PF,
  ROUND,
  actionOf,
  bodyHeight,
  bodyMatters,
  softBodies,
  teamNames,
  TICK_DT,
  WEAPONS, WEAPON_BY_ID,
  ZOMBIE_TYPES,
  activeHeld,
  activeWeapon,
  angleDiff,
  currentInaccuracy,
  dirFromAngles,
  aimedDrop,
  aimedSwitch,
  CONTROLS,
  applyGates,
  darkOff,
  gateCenter,
  gateClosing,
  gateHalted,
  gateHurt,
  gatePassable,
  gateStep,
  mistReady,
  applyPanes,
  applyZeParts,
  eyeHeight,
  mapFor,
  matchWon,
  BOXES,
  CF_BASE,
  CF_TRAIN,
  NIGHTS,
  NIGHT_EYE,
  SQUADS,
  bestTier,
  cfPod,
  jobGoal,
  jobStep,
  seatPos,
  trainX,
  horizontalSpeed,
  lerpAngle,
  lookOf,
  sanitizeLooks,
  maxGroundSpeed,
  playerHitboxes,
  shotDirections,
  weaponByIndex,
  weaponSpeedScale,
  type MapDef,
  type MaterialId,
  type NpcSnap,
  NF,
  UPGRADES,
  magOf,
  CELLAR_SHUT,
  SEA_AT,
  STORMS,
  type ShiftInfo,
  type PlayerSnap,
  reloadBetween,
  type ReportReasonId,
  type RoundMvp,
  type Badge,
  personOf,
  readBadge,
  type RosterEntry,
  type SimEvent,
  type Snapshot,
  type Team,
  type GunState,
  reloadProgress,
  type ReloadInfo,
  type UserCmd,
  type WeaponDef,
  ARMS_LADDER,
  addSupply,
  addToCareer,
  fileTally,
  supplyGain,
  GRENADE_KINDS,
  newUnlocks,
  ORDER_LIMIT,
  unlocked,
  ownedWear,
  type Wear,
  orderMenu,
  isFragMode,
  MODE_NAMES,
  placeName,
  type EmoteId,
  type HubStation,
  type Vec3,
  type VoteState,
  VIEW_RECOIL,
  TITLE_BY_ID,
} from '@strike/shared';
import { levelTier } from '../levelLook';
import { deviceCareer, serverCareer } from '../career';
import { booksOf } from '../books';
import { deviceFile } from '../dossier';
import { nightBook } from '../night';
import { shiftBook } from '../shift';
import { account } from '../ui/account';
import { settings, type Settings } from '../settings';
import type { ConnHandlers, GameConnection, InfoMsg, ResultMsg } from '../net/connection';
import { audio, LOOK_SOUND, type CurfewSound } from './audio/audio';
import { enclosure } from './audio/ambience';
import { occlusion, roomAcoustics } from './audio/acoustics';
import { findEchoes } from './audio/echoes';
import { EMITTER_RADIUS, mapEmitters, type Emitter } from './audio/emitters';
import { HudStore, INTRO_SHOW, MVP_DELAY, MVP_SHOW, type HudState, type KillEntry, type ReportRow } from './hudStore';
import { InputManager, type UiAction } from './input';
import { kickOf, Shock, ViewRecoil } from './recoil';
import { SprayBook } from './spray';
import { mutes } from '../net/mutes';
import { VoiceChat } from '../net/voice';
import { Predictor } from './predict';
import { SnapClock } from './snapClock';
import { HubPeople } from './hubFolk';
import { greet, hush, speaking } from './audio/speech';
import { emoteAt, HubPlay } from './hubPlay';
import { pickMate, ViewGun } from './spectate';
import { mateColor } from './teamColors';
import { CharacterModel, type CharKind } from './render/characters';
import { blowPower, type Blow } from './render/ragdoll';
import { GroundWeapons } from './render/groundWeapons';
import { LooseParts } from './render/looseParts';
import { Effects } from './render/effects';
import { MapGlass } from './render/glass';
import { BombVisual, createCarriedBomb } from './render/bomb';
import { refreshMeter } from './refreshRate';
import { errorPlace, reportError } from '../errors';
import { place } from '../net/place';
import type { Crash } from '../ui/CrashScreen';
import { frameLoop } from './pacer';
import { installLightRange } from './render/lightRange';
import { MapRenderer, themeFor } from './render/mapRenderer';
import type { ZeEventFx } from './render/zeEvents';
import { RenderSystem } from './render/renderSystem';
import { gradeFor } from './render/grade';
import { RAYS } from './render/rays';
import { createEnvironment, createSky, horizonColor, loadSkyBackground, loadSkyEnvironment, nightSky } from './render/sky';
import { bakeStormSky, createStormSky } from './render/stormSky';
import { hasPhotoSky, lightSetup, skyKey } from './render/themes';
import { installGiShaders, loadGi } from './render/gi/volume';
import { onLateImages, setTextureDetail, whenLoaded } from './render/assets';
import { installPackedNormals, packNewMap } from './render/texPack';
import { installOneArm } from './render/armMap';
import { brass, shell } from './render/casings';
import { CoverPace } from './render/coverPace';
import { buildWeaponModel, preloadWeaponModels, setWeaponDetail } from './render/weaponModels';
import { preloadCharacters, preloadEmotes, TEAM_FIGURES, ZOMBIE_FIGURES } from './render/rig';
import { FIGURE_LIGHT } from './render/wounds';
import { IslandDay } from './render/island/islandDay';
import { IslandSky, SKY_QUALITY } from './render/island/islandSky';
import { isSoftware } from './render/texPack';
import { islandClock } from './islandClock';
import { preloadZombieArms } from './render/zombieArms';
import { preloadFpHands, type HandsLook } from './render/fphands';
import { Viewmodel, viewmodelEnvironment } from './render/viewmodel';
import { STRIDE } from './render/stride';
import { NadeTrainer } from './nadeTrainer';
import { Tutorial, TUTORIAL_STEPS } from './tutorial';
import { MvpStage } from './render/mvpStage';
import { BLACKOUT } from './render/blackoutPass';
import { torchCones, type Torch } from './render/curfewFx';
import { ShiftFx } from './render/shiftFx';
import { Blackout, blackoutLevel } from './render/blackoutPass';
import { FLASH } from './render/stormFlash';
import { drawPlates } from './render/namePlate';
import { Xray, type XrayKind } from './render/xray';
import { KillcamRecorder, type KillcamPlan } from './killcam';

const _nade = new THREE.Vector3();
/** Aussehen der Horde je Art (ZOMBIE_TYPES) */
const NPC_LOOK: CharKind[] = ['zombie', 'zombie_fast', 'zombie_heavy', 'zombie_spit', 'zombie_burst', 'zombie_boss'];
/** Farbe der Infizierten in Listen und Einblendungen */
const INFECTED = '#8aff4d';
const _head = new THREE.Vector3();
const _talk = new THREE.Matrix4();
const _talkQ = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);
type VmKind = HandsLook | 'zombie';
const _giA = new THREE.Color();
/** Anpassung der Augen an dunkle und helle Orte: Exponent, Grenzen der Belichtung, Gewicht der direkten Sonne, Zuschlag bei Nacht */
const EYE = { power: 0.3, min: 0.92, max: 1.9, sun: 0.35, night: 1.3 };

interface Sample {
  t: number;
  s: PlayerSnap;
}
interface Remote {
  id: number;
  model: CharacterModel | null;
  kind: CharKind | null;
  look?: number;
  /** Namensschild: gehört zur eigenen Seite */
  /** Schild frei zu sehen? zuletzt geprüft (s) und Ergebnis */
  seenAt?: number;
  seen?: boolean;
  buf: Sample[];
  last: PlayerSnap | null;
  vx: number;
  vz: number;
  stepAcc: number;
  lastPos: THREE.Vector3 | null;
}
interface NpcVis {
  model: CharacterModel;
  buf: { t: number; s: NpcSnap }[];
  attackT: number;
}

const tmpV = new THREE.Vector3();
// Detailstufe der Figuren: Sichtkegel der Kamera (pro Bild einmal berechnet)
const lodFrustum = new THREE.Frustum();
const lodMat = new THREE.Matrix4();
const lodSphere = new THREE.Sphere(new THREE.Vector3(), 1.3);

function hfovToV(hfovDeg: number, aspect = 16 / 9) {
  return (2 * Math.atan(Math.tan((hfovDeg * DEG) / 2) / aspect)) / DEG;
}

/**
 * Spiel-Client: verbindet Eingabe, Vorhersage, Netzwerk-Snapshots, Interpolation, Rendering, Audio und HUD.
 * Die Simulation selbst (Treffer, Schaden, Regeln) entscheidet der Server bzw. die lokale Offline-Simulation.
 */
const _hitV = new THREE.Vector3();

export class Game {
  readonly hud = new HudStore();
  readonly canvas: HTMLCanvasElement;
  private rs: RenderSystem;
  private scene = new THREE.Scene();
  // Nahgrenze so weit vorn wie möglich: Doppelter Abstand heißt doppelte Tiefengenauigkeit in der Ferne (kein Flackern).
  // Der Kopf kommt Wänden auf 0,32 m, Decken auf 0,16 m nahe.
  private camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 1500);
  private vm: Viewmodel | null = null;
  private mapR: MapRenderer | null = null;
  private effects: Effects | null = null;
  private glass: MapGlass | null = null;
  private map: MapDef | null = null;
  private world: CollisionWorld | null = null;
  private pred: Predictor | null = null;
  readonly input: InputManager;
  private info: InfoMsg | null = null;
  private you = 0;
  private team: Team = 0;
  private remotes = new Map<number, Remote>();
  private npcs = new Map<number, NpcVis>();
  private nadeMeshes = new Map<number, THREE.Group>();
  private targetMeshes: THREE.Group[] = [];
  private bombV: BombVisual | null = null;
  /** Trillern der letzten Sekunde schon ausgelöst */
  private bombLast = false;
  /** wer gerade legt: bricht er ab, verstummt das Tippen */
  private planter: { id: number; t: number } | null = null;
  private bombMarker: HTMLDivElement | null = null;
  private bombMarkerTarget: { x: number; y: number; z: number; label: string; color: string } | null = null;
  private nameOf = new Map<number, RosterEntry>();
  private lastSnap: Snapshot | null = null;
  private seq = 0;
  private sentCmds: UserCmd[] = [];
  private acc = 0;
  private lastFrame = 0;
  private stopLoop = () => {};
  private clock = new SnapClock();
  private snapTimes: number[] = [];
  private ping = 0;
  private pingSentAt = 0;
  private killId = 0;
  private chatId = 0;
  private recentLocalImpacts: { p: THREE.Vector3; t: number }[] = [];
  private debugGroup = new THREE.Group();
  private serverShotMarks: { from: THREE.Vector3; to: THREE.Vector3; t: number }[] = [];
  private localShotMarks: { from: THREE.Vector3; to: THREE.Vector3; t: number }[] = [];
  private frameTimes: number[] = [];
  private perfAt = 0;
  private hudAt = 0;
  private stepAcc = 0;
  /** eigene Schritte sind gerade zu hören */
  private stepping = false;
  private flashUntil = 0;
  private flashDur = 1;
  private shake = 0;
  /** rein visuelle Kamerafedern (verändern die Zielrichtung der Schüsse nicht): Rollen/Nicken beim Schuss, Einfedern beim Landen */
  private punch = { dip: 0, dipV: 0, wasGround: true, fallV: 0 };
  /** Rückstoß im Bild und kurzer Ruck je Schuss (Grad) */
  private viewRecoil = new ViewRecoil();
  private jolt = { pitch: new Shock(42, 0.6), roll: new Shock(34, 0.5) };
  /** Wem man nach dem Tod zuschaut, ob durch dessen Augen, und die gerade gezeigte fremde Ich-Ansicht */
  private specId: number | null = null;
  private specFirst = true;
  private specHeld = 0;
  private specGone = 0;
  private viewId: number | null = null;
  private viewGun = new ViewGun();
  /** nur Entwicklungsmodus (Kontrollbilder): feste Kameraposition */
  private roomCheckFlip = false;
  debugCam: { pos: [number, number, number]; yaw: number; pitch: number } | null = null;
  /** Leistungstest (nur offline): feste Kamerafahrt */
  /** Nur auf der Basis: Kamera hinter der Figur, Stationen, Sprungstrecke */
  private hubPlay: HubPlay | null = null;
  private people: HubPeople | null = null;
  /** Ein Bildschirm liegt über der Basis, vielleicht schon bevor sie geladen ist */
  private covered = false;
  /** Bild anhalten (Bildschirm mit eigener 3D-Bühne davor); Verbindung und Spiel laufen weiter */
  private resting = false;
  private redraw = 0;
  /** Nur in der Granatenübung */
  readonly nades: NadeTrainer | null = null;
  private bench: Benchmark | null = null;
  private benchMapId = '';
  /** Dauer des letzten Ladebildschirms */
  private loadMs = 0;
  private deadSince = 0;
  /** eigene Abschüsse in dieser Runde bzw. seit dem letzten Einstieg */
  private kills = 0;
  private killKick = 0;
  private s: Settings;
  private unsub: () => void;
  private unsubMutes: () => void;
  private unsubFile: () => void;
  private targetSpawnT = 0;
  private burnCry = -9;
  private lastHitT = 0;
  private alivePrev = false;
  private lastEye = new THREE.Vector3();
  private disposed = false;
  /** Audio-Engine (Diagnose/Tests: window.__strike.audio) */
  readonly audio = audio;
  /** Umgebungsatmo: geglättete Raumerkennung (0 draußen … 1 drinnen), Zeitpunkt der letzten Prüfung (s) */
  private ambEnc = -1;
  private ambCheck = 0;
  /** Team-Sprachchat – nur bei Online-Verbindungen (Server vermittelt, nur innerhalb des Teams) */
  readonly voice: VoiceChat | null = null;
  /** Nebel-Grunddichte der Map (Stromausfall-Mutation verdichtet ihn) und nächster Herzschlag */
  private fogBase = 0;
  private hbAt = 0;
  private voiceWarned = '';

  constructor(
    readonly container: HTMLElement,
    readonly conn: GameConnection,
    private opts: { onLeave: (to?: 'replays') => void; onCrash?: (c: Crash) => void; onAgain?: (c: GameConnection) => void; direct?: boolean; onStation?: (s: HubStation) => void; hubStart?: string },
  ) {
    this.s = settings.get();
    this.tutorial = conn.tutorial ? new Tutorial() : null;
    if (this.tutorial) this.hud.patch({ tutorial: this.tutorial.state() });
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'game-canvas';
    this.canvas.tabIndex = 0;
    container.appendChild(this.canvas);
    this.rs = new RenderSystem(this.canvas, this.s);
    this.input = new InputManager(this.canvas);
    this.input.onUi = (a) => this.onUi(a);
    if (conn.nades) {
      const names = () => this.hud.get().roster;
      this.nades = new NadeTrainer(conn.nades, conn.nades.map, (w) => conn.nade?.(w) ?? false, { me: () => this.you, name: (id) => names().find((e) => e.id === id)?.name, others: () => names().length > 1 }, this.hud, this.scene);
      this.input.nades = true;
      this.input.rebind();
    }
    this.input.onLockChange = (l) => {
      if (!l) this.voice?.setPtt(false);
      this.hud.set({ pointerLocked: l, menuOpen: !l && !conn.replay && !this.hud.get().hub?.open && !this.hud.get().buyOpen && !this.hud.get().nadeMenu && !this.hud.get().chatOpen && !this.hud.get().result });
    };
    this.canvas.addEventListener('click', () => {
      audio.ensure();
      const h = this.hud.get();
      if (!h.buyOpen && !h.nadeMenu && !h.chatOpen && !h.result && !h.hub?.open) {
        if (h.hub && h.menuOpen) this.hud.set({ menuOpen: false });
        void this.input.lock();
      }
    });
    this.unsub = settings.subscribe((s) => this.applySettings(s));
    // Neue Stufe, anderer Titel: Die Mitspieler sehen es gleich
    this.unsubFile = deviceFile.subscribe(() => this.info && this.conn.setFrame?.(this.s.emblemFrame));
    this.unsubMutes = mutes.subscribe(() => this.applyMutes());
    this.scene.add(this.debugGroup);
    window.addEventListener('resize', this.onResize);
    audio.ensure();
    audio.occlusion = (a, b) => (this.world ? occlusion(this.world, a, b) : null);
    this.hud.set({ offline: conn.kind !== 'online', replay: !!conn.replay, connLabel: conn.label });
    if (conn.voiceSignal && VoiceChat.supported()) {
      const v = new VoiceChat(() => audio.ctx, (to, d) => conn.voiceSignal?.(to, d), this.voiceOptions(this.s));
      v.onChange = (st) => {
        this.hud.patch({ voice: st });
        if ((st.mic === 'denied' || st.mic === 'unsupported' || st.mic === 'error') && this.voiceWarned !== st.mic) {
          this.voiceWarned = st.mic;
          const text =
            st.mic === 'denied'
              ? 'Mikrofon blockiert – erlaube den Zugriff in der Adressleiste, um im Team zu sprechen (Zuhören geht trotzdem)'
              : st.mic === 'unsupported'
                ? 'Dieser Browser/Kontext erlaubt kein Mikrofon (HTTPS nötig) – Zuhören geht trotzdem'
                : 'Mikrofon konnte nicht geöffnet werden';
          this.pushChat({ text, kind: 'warn' });
        }
      };
      (this as { voice: VoiceChat | null }).voice = v;
      if (this.s.voiceMode === 'open') void v.ensureMic();
    }
    const h: ConnHandlers = {
      onInfo: (i) => this.onInfo(i),
      onSnapshot: (s) => this.onSnapshot(s),
      onEvents: (e) => this.onEvents(e),
      onRoster: (r) => this.onRoster(r),
      onResult: (r) => this.onResult(r),
      onPong: (t, st) => this.onPong(t, st),
      onJump: () => this.onJump(),
      onStatus: (s, msg) => this.hud.set({ status: s, statusMsg: msg ?? '' }),
      onVoiceCfg: (c) => this.voice?.setIce(Array.isArray(c?.ice) ? c.ice : []),
      onVoicePeers: (p) => this.voice?.setAllowed(Array.isArray(p) ? p.filter((x) => typeof x === 'number') : []),
      onVoiceSignal: (from, d) => void this.voice?.onSignal(from, d),
      onVote: (v) => this.onVote(v),
      onAgain: (again) => this.hud.set({ again, ...((again.live || this.hud.get().again?.live) && { agreed: { yes: false, busy: false, error: '' } }) }),
      onIdle: (left) => {
        if (left && !this.hud.get().idleLeft) audio.uiClick('ready');
        this.hud.set({ idleLeft: left });
      },
    };
    conn.setHandlers(h);
    this.start();
  }

  // ------------------------------------------------------------------ Lebenszyklus

  private start() {
    this.lastFrame = performance.now();
    this.stopLoop = frameLoop(
      (now) => this.frame(now),
      () => !!this.voice?.connecting,
      (e, stuck) => {
        if (!stuck) console.error('[bild]', e);
        const sent = reportError('bild', e);
        if (stuck) this.crash({ error: e, sent });
      },
    );
    // Der Browser kann der Seite die Grafikkarte entziehen (Treiber neu gestartet, Speicher voll). Vorberechnete Bilder sind dann weg.
    this.canvas.addEventListener('webglcontextlost', () => {
      if (this.disposed) return;
      const e = new Error('WebGL-Kontext verloren');
      this.crash({ error: e, sent: reportError('webgl', e, this.rs.gpu), gpu: true });
    });
  }

  /** Aufhören zu zeichnen und den Absturz zeigen; die Verbindung bleibt, damit der Platz nach dem Neuladen noch da ist */
  private crash(c: Crash) {
    this.stopLoop?.();
    if (document.pointerLockElement) document.exitPointerLock();
    this.opts.onCrash?.(c);
  }

  async leave(to?: 'replays') {
    const p = this.conn.leave();
    this.dispose();
    this.opts.onLeave(to);
    await p;
  }

  /** Dieselbe Art Match noch einmal: mit anderen als Zusage an den Raum, sonst (oder wenn es den Raum nicht mehr gibt) gleich ein neues */
  async again() {
    if (this.disposed || this.hud.get().agreed.busy) return;
    if (this.conn.more?.({})) return this.hud.set({ agreed: { yes: true, busy: false, error: '' } });
    if (!this.conn.again || !this.opts.onAgain) return this.hud.set({ agreed: { yes: false, busy: false, error: 'Dieses Spiel gibt es nicht mehr.' } });
    this.hud.set({ agreed: { yes: false, busy: true, error: '' } });
    try {
      const next = await this.conn.again();
      if (this.disposed) return void next.leave();
      const p = this.conn.leave();
      this.dispose();
      this.opts.onAgain(next);
      await p;
    } catch (e) {
      this.hud.set({ agreed: { yes: false, busy: false, error: `Das hat nicht geklappt: ${(e as Error).message}` } });
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.islandDay?.dispose();
    // Was für diese Map noch lädt, darf der nächsten nicht dazwischenkommen
    this.mapLoadToken++;
    onLateImages(null);
    errorPlace.game = '';
    place.stop();
    audio.setAmbience(null);
    audio.setEmitters([], false, false, false, false);
    audio.setFires([]);
    this.stopLoop();
    this.unsub();
    this.unsubMutes();
    this.unsubFile();
    clearTimeout(this.radioTimer);
    audio.music.sceneStop(2.5);
    this.input.dispose();
    this.voice?.dispose();
    window.removeEventListener('resize', this.onResize);
    this.mapR?.dispose();
    this.mvpStage?.dispose();
    this.nades?.dispose();
    this.xray?.dispose();
    this.rs.dispose();
    this.canvas.remove();
    this.bombMarker?.remove();
    audio.setRinging(0);
  }

  private onResize = () => {
    this.rs.resize();
    this.redraw = 2;
  };

  rest(on: boolean) {
    this.resting = on;
    if (!on) this.mapR?.hub?.show?.dress();
    // Zwei Bilder noch, damit die Kantenglättung fertig ist
    this.redraw = 2;
  }

  private voiceOptions(s: Settings) {
    return { mode: s.voiceMode, volume: s.voiceVolume, micGain: s.micGain, threshold: s.voiceThreshold, deviceId: s.micDevice || undefined };
  }

  private applySettings(s: Settings) {
    this.voice?.setOptions(this.voiceOptions(s));
    setWeaponDetail(s.profile !== 'competitive');
    const rebuildMap = s.shadows !== this.s.shadows || s.effects !== this.s.effects || s.profile !== this.s.profile;
    const skinsChanged = JSON.stringify(s.skins) !== JSON.stringify(this.s.skins);
    const wearChanged = JSON.stringify(s.wear) !== JSON.stringify(this.s.wear);
    const frameChanged = s.emblemFrame !== this.s.emblemFrame;
    const looksChanged = JSON.stringify(s.looks) !== JSON.stringify(this.s.looks);
    this.s = s;
    if (skinsChanged && this.info) this.conn.setSkins?.(s.skins);
    if (frameChanged && this.info) this.conn.setFrame?.(s.emblemFrame);
    if (wearChanged && this.info) this.conn.setWear?.(s.wear);
    if (looksChanged && this.info) this.conn.setLooks?.(sanitizeLooks(s.looks));
    this.rs.applySettings(s);
    for (const v of this.vms.values()) this.placeVm(v);
    if (rebuildMap && this.info) this.loadMap(this.info.mapId, true);
  }

  // ------------------------------------------------------------------ Netzwerk

  private onInfo(i: InfoMsg) {
    // Nächste Runde im selben Raum: CURFEW und LAST SHIFT verändern ihre Karte, darum baut ein neues Spiel sie frisch auf
    if (this.info && this.info.matchId !== i.matchId && (i.mode === 'curfew' || i.mode === 'shift') && this.conn.hold && this.opts.onAgain) {
      this.conn.hold(i);
      this.dispose();
      return this.opts.onAgain(this.conn);
    }
    // CURFEW spielt auf derselben Karte mit anderen Dingen darauf
    const next = mapFor(i.mode, i.mapId),
      mapChanged = next !== this.map;
    const newMatch = mapChanged || this.info?.matchId !== i.matchId || this.you !== i.you;
    this.info = i;
    errorPlace.game = `${i.mode} ${i.mapId}`;
    place.play(i.mode, i.mapId);
    this.you = i.you;
    this.conn.setSkins?.(this.s.skins);
    this.conn.setFrame?.(this.s.emblemFrame);
    this.conn.setWear?.(this.s.wear);
    this.conn.setLooks?.(sanitizeLooks(this.s.looks));
    this.voice?.setMe(i.you);
    // Die Sequenznummer läuft weiter: der Server akzeptiert jede höhere Nummer (nach Reconnect gilt lastSeq = -1).
    if (newMatch) {
      this.sentCmds = [];
      this.pred?.reset();
    }
    const mapName = next.name;
    this.hud.set({ mode: i.mode, ranked: i.ranked, mapId: i.mapId, mapName, you: i.you, serverName: i.serverName ?? '', result: null, connLabel: this.conn.label });
    if (mapChanged) this.loadMap(i.mapId, false);
    else if (!this.hud.get().loading) this.conn.ready?.(); // nach einem Verbindungsabbruch
  }

  private mapLoadToken = 0;
  /** fallengelassene Magazine und Hülsen der Figuren */
  private loose = new LooseParts();
  /** Aufhebbare Waffen am Boden (Bombenmodi) */
  private ground: GroundWeapons | null = null;

  private loadMap(mapId: string, keepState: boolean) {
    this.mapLoadToken++;
    this.loadMs = -performance.now();
    this.hud.set({ loading: true, loadShare: 0 });
    this.coverPace.reset();
    onLateImages(null);
    packNewMap();
    // Altes aufräumen
    if (this.mapR) {
      this.scene.remove(this.mapR.group);
      this.mapR.dispose();
    }
    if (this.glass) {
      this.scene.remove(this.glass.group);
      this.glass.dispose();
      this.glass = null;
    }
    if (this.effects) {
      this.scene.remove(this.effects.group);
      this.effects.smokes.dispose();
    }
    this.people?.dispose();
    this.people = null;
    for (const r of this.remotes.values()) r.model?.dispose();
    this.remotes.clear();
    for (const n of this.npcs.values()) n.model.dispose();
    this.npcs.clear();
    this.loose.clear();
    this.ground?.clear();
    this.ground = null;
    for (const m of this.nadeMeshes.values()) m.removeFromParent();
    this.nadeMeshes.clear();
    for (const t of this.targetMeshes) t.removeFromParent();
    this.targetMeshes = [];
    this.scene.children.filter((c) => c.name === 'sky').forEach((c) => this.scene.remove(c));

    const map = mapFor(this.info?.mode ?? 'casual', mapId);
    this.map = map;
    if (this.conn.benchmark && this.conn.localSim) {
      this.bench = new Benchmark(benchPath(map, this.conn.localSim.nav, this.conn.localSim.world));
      this.benchMapId = map.name ?? mapId;
      this.hud.set({ bench: { progress: 0, phase: 'warmup', result: null } });
    }
    if (!keepState || !this.world) {
      this.world = new CollisionWorld(map);
      if (map.curfew) this.world.setPart(CF_BASE, true);
      this.pred = new Predictor(this.world);
      this.pred.onSpawn = (yaw, pitch) => {
        this.input.yaw = yaw;
        this.input.pitch = pitch;
        this.hubPlay?.face(this.you, yaw);
        this.hubPlay?.abort();
      };
      this.pred.keepNades = !!this.nades;
      this.openHub(map);
    }
    const s = this.s;
    const quality = {
      textures: (s.effects === 'high' ? 'high' : 'low') as 'high' | 'low',
      maxLights: s.profile === 'competitive' ? 2 : s.profile === 'balanced' ? 8 : 16,
      shadows: s.shadows,
      decorDetail: s.effects === 'high' ? 1 : s.effects === 'medium' ? 0.6 : 0.3,
      reflections: s.effects === 'high',
    };
    installPackedNormals();
    installOneArm();
    installGiShaders();
    installLightRange();
    setTextureDetail(s.profile !== 'competitive' && this.rs.packer.able);
    const mapR = (this.mapR = new MapRenderer(map, quality));
    this.scene.add(this.mapR.group);
    if (mapR.hub) mapR.hub.skinOf = (w) => this.mySkin(w);
    this.eyeLight = { up: new THREE.Color(), down: new THREE.Color(), level: 1, sun: 1, dim: 1, exposure: 1, fresh: true };
    this.rs.renderer.toneMappingExposure = 1;
    const gi = loadGi(map).then(
      (v) => {
        if (this.disposed || mapR !== this.mapR) return v.dispose();
        mapR.setGi(v);
        FIGURE_LIGHT.value.x = 0.35 + v.open * 0.2; // Nachtkarten: dunkle Uniform vor dunkler Wand braucht anteilig mehr
      },
      () => undefined, // ohne Datei bleibt das einfache Umgebungslicht; gemeldet wird es über whenLoaded()
    );
    const theme = themeFor(map);
    // Raumklang je Umgebung (Nachhallzeit s, Helligkeit)
    const REVERB: Record<string, [number, number]> = { desert: [1.1, 0.6], industrial: [2.0, 0.45], neon: [1.6, 0.5], arctic: [0.8, 0.3], training: [1.3, 0.5], outbreak: [1.7, 0.45], garden: [1.4, 0.5], harbor: [1.2, 0.35], ocean: [1.5, 0.55] };
    const rv = REVERB[map.theme] ?? [1.2, 0.5];
    audio.setEnvironment(rv[0], rv[1]);
    audio.setAmbience(map.theme);
    audio.setEmitters([...mapEmitters(map), ...(mapR.train ? [mapR.train.emitter] : []), ...(map.rig ? [this.rotor] : [])], !!(map.gates || map.mists || map.darks), !!map.curfew, !!map.rig, !!map.ze);
    this.ambEnc = -1;
    this.fogBase = theme.fogDensity * (s.profile === 'competitive' ? 0.5 : 1);
    this.scene.fog = new THREE.FogExp2(theme.fog, this.fogBase);
    this.scene.background = null;
    this.islandDay?.dispose();
    this.islandDay = null;
    this.rs.setBloom(0.82, 0.2);
    if (map.hub) {
      // Insel: Himmel und Licht laufen mit der Uhr (islandDay.ts); bis sie geladen sind, steht der einfache Verlauf da
      const loadToken = this.mapLoadToken,
        plain = Object.assign(createSky(theme), { name: 'sky' });
      this.scene.add(plain);
      this.scene.environment = createEnvironment(this.rs.renderer, theme);
      const q = isSoftware(this.rs.gpu) ? 'still' : s.effects === 'high' ? 'high' : s.effects === 'medium' ? 'medium' : 'low';
      void IslandSky.load(this.rs.renderer, SKY_QUALITY[q])
        .then((sky) => {
          if (loadToken !== this.mapLoadToken || this.disposed) return sky.dispose();
          plain.removeFromParent();
          this.islandDay = new IslandDay(sky, mapR, { scene: this.scene, renderer: this.rs.renderer, setGrade: (x) => this.rs.setGrade(x), setBloom: (a, b) => this.rs.setBloom(a, b) });
          this.islandDay.update(islandClock.now(), 0);
        })
        .catch(() => undefined);
    } else if (hasPhotoSky(skyKey(map))) {
      // Foto-Himmel (HDRI): Hintergrund + bildbasiertes Umgebungslicht; Nebelfarbe passend zum Horizont
      const loadToken = this.mapLoadToken;
      this.scene.environment = createEnvironment(this.rs.renderer, theme);
      this.scene.environmentIntensity = theme.night ? 0.35 : 0.7;
      void loadSkyBackground(skyKey(map))
        .then((bg) => {
          if (loadToken !== this.mapLoadToken) return bg.dispose();
          // Nacht: Himmel abgedunkelt/eingefärbt, Nebel in der Map-Farbe (statt des hellen Foto-Horizonts)
          if (theme.night) bg = nightSky(bg);
          else if (theme.storm) bg = nightSky(bg, [0.5, 0.61, 0.8], false); // Polardämmerung
          this.scene.background = bg;
          this.scene.backgroundIntensity = 1;
          mapR.setSky(bg);
          const hc = theme.night ? null : horizonColor(bg);
          if (hc && this.scene.fog) (this.scene.fog as THREE.FogExp2).color.copy(hc);
        })
        .catch(() => this.scene.add(Object.assign(createSky(theme), { name: 'sky' })));
      void loadSkyEnvironment(this.rs.renderer, skyKey(map))
        .then((env) => {
          if (loadToken !== this.mapLoadToken) return env.dispose();
          this.scene.environment = env;
          this.scene.environmentIntensity = lightSetup(map).envIntensity;
        })
        .catch(() => undefined);
    } else if (mapR.rig) {
      this.scene.add(createStormSky(theme, mapR.rig.flare));
      const sky = bakeStormSky(this.rs.renderer, theme, mapR.rig.flare);
      mapR.setPanorama(sky.panorama.texture);
      mapR.keep(sky.panorama);
      this.scene.environment = sky.env;
      this.scene.environmentIntensity = lightSetup(map).envIntensity;
    } else {
      this.scene.add(Object.assign(createSky(theme), { name: 'sky' }));
      this.scene.environment = createEnvironment(this.rs.renderer, theme);
      this.scene.environmentIntensity = theme.night ? 0.35 : 0.7;
    }
    this.effects = new Effects(s.effects);
    this.effects.setLightLevel(theme.night, theme.sunIntensity);
    this.scene.add(this.effects.group);
    this.glass = new MapGlass(
      map,
      mapR.facadePanes,
      mapR.glassFronts,
      this.world,
      {
        hit: (at, normal, broken, size) => {
          if (broken) this.effects?.shatter(at, normal, size);
          else this.effects?.impact(at, normal, 'glass', false);
          audio.pane(at, broken);
        },
      },
      s.effects,
    );
    this.scene.add(this.glass.group);
    audio.shardsAt = (p) => !!this.glass?.underfoot(p, performance.now() / 1000);
    // vor dem Übersetzen der Shader anlegen (Licht zählt mit)
    this.bombV ??= new BombVisual();
    this.scene.add(this.bombV.group);
    this.effects.smokes.setLight(map.theme, this.mapR.sunDirection, this.mapR.sun, this.scene.fog);
    this.rs.setSmokes(this.effects.smokes);
    this.rs.setDarks(this.mapR.darks);
    if (map.rig) {
      const rig = this.mapR.rig!;
      this.shift = new ShiftFx(map, { kit: this.mapR.kit, effects: () => this.effects, rig, sound: (k, p) => audio.shift(k, p) });
      this.scene.add(this.shift.group);
      rig.onThunder = (k, dist, at) => audio.thunder(k, dist, at);
    }
    this.rs.setBlackout(this.mapR.curfew?.blackout ?? (map.rig ? this.outage : null));
    this.effects.smokes.lightAt = (p, tint) => (this.mapR?.gi ? this.mapR.gi.level(p, tint) : (tint.set(0xffffff), 1));
    // Rauch-Shader schon beim Laden übersetzen, sonst ruckelt die erste Rauchgranate
    if (this.world && map.spawns[1][0]) this.effects.smokes.warm(this.world, map.spawns[1][0].pos, performance.now() / 1000);
    this.dropVms();
    this.useVm('aegis');
    this.rs.setGrade(gradeFor(map));
    this.rs.setSun(this.mapR.sunDirection, theme.night ? null : (RAYS[map.theme] ?? null));
    this.rs.applySettings(s);
    // Trainingsziele
    if (map.targets) {
      for (const t of map.targets) {
        const g = new THREE.Group();
        const board = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.04, 24), new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 }));
        board.rotation.x = Math.PI / 2;
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 24), new THREE.MeshStandardMaterial({ color: 0xd62828, side: THREE.DoubleSide }));
        ring.position.z = 0.025;
        const bull = new THREE.Mesh(new THREE.CircleGeometry(0.06, 16), new THREE.MeshStandardMaterial({ color: 0xd62828 }));
        bull.position.z = 0.026;
        g.add(board, ring, bull);
        // Silhouette mit Hitbox-Maßen für realistische Trefferzonen
        const sil = new CharacterModel('raven', 1);
        sil.root.position.set(0, -1.2, -0.35);
        g.add(sil.root);
        sil.update({ x: 0, y: -1.2, z: -0.35, yaw: 0, pitch: 0, duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: null }, 0, 0);
        g.position.set(t.pos.x, t.pos.y, t.pos.z);
        g.rotation.y = t.yaw;
        this.scene.add(g);
        this.targetMeshes.push(g);
      }
    }
    this.camera.fov = hfovToV(s.fov);
    this.camera.updateProjectionMatrix();
    // Ladebildschirm erst ausblenden, wenn Texturen, Himmel und Modelle geladen sind
    setWeaponDetail(s.profile !== 'competitive');
    void preloadWeaponModels();
    const horde = map.mode === 'zombie' || !!map.curfew || !!map.rig;
    void preloadCharacters(horde ? ZOMBIE_FIGURES : TEAM_FIGURES);
    if (map.hub) void preloadEmotes();
    else void preloadFpHands();
    if (horde) void preloadZombieArms();
    const token = this.mapLoadToken;
    const share = (x: number) => token === this.mapLoadToken && this.hud.set({ loadShare: x });
    void whenLoaded(undefined, undefined, share).then(async (failed) => {
      if (token !== this.mapLoadToken) return;
      if (failed.length) console.warn('[assets] nicht geladen:', failed);
      const current = () => token === this.mapLoadToken;
      await this.rs.packer.run(current, this.scene);
      // Bilder, die erst später durchkommen, stehen dann schon in ihrer mittleren Farbe da und werden nachgereicht
      if (current()) onLateImages(() => void this.rs.packer.run(current, this.scene));
      if (token !== this.mapLoadToken) return;
      // Szene der besten Spieler und alle Shader noch hinter dem Ladebildschirm, höchstens 8 s
      this.warmMvp();
      // Licht und Gegenstände müssen in der Szene stehen: Lampenzahl und Lichtraster gehören zum Shader
      const ready = Promise.allSettled([gi, mapR.ready]).then(() => (token === this.mapLoadToken ? this.warmShaders() : undefined));
      await Promise.race([ready, new Promise((r) => setTimeout(r, 8000))]);
      if (token !== this.mapLoadToken) return;
      this.loadMs += performance.now();
      this.hud.set({ loading: false });
      this.conn.ready?.();
      // „Noch eine Nacht“: Die Maus gehört gleich wieder dem Spiel, sofern der Browser das ohne neuen Klick erlaubt
      if (this.opts.direct) void this.input.lock();
    });
  }

  /** Körper der anderen für die Vorhersage; Geschwindigkeit aus den letzten beiden Snapshots */
  private bodiesOf(s: Snapshot) {
    const soft = softBodies(this.info?.mode ?? 'casual');
    const mine = (s.pl.find((p) => p[0] === this.you)?.[10] ?? 0) > 0;
    const out: Parameters<Predictor['setBodies']>[0] = [];
    for (const p of s.pl) {
      if (p[0] === this.you || !(p[7] & PF.ALIVE) || !bodyMatters(soft, mine, p[10] > 0)) continue;
      const last = this.remotes.get(p[0])?.buf.at(-1);
      const dt = last && last.s[7] & PF.ALIVE ? (s.t - last.t) * TICK_DT : 0;
      const v = dt > 0 && dt < 0.2 ? 1 / dt : 0;
      out.push({ x: p[1], y: p[2], z: p[3], h: bodyHeight(p[6]), id: p[0], soft, vx: v && (p[1] - last!.s[1]) * v, vz: v && (p[3] - last!.s[3]) * v });
    }
    return out;
  }

  private onSnapshot(s: Snapshot) {
    const now = performance.now();
    this.clock.arrive(s.t, now, this.conn.snapEvery ?? GAME.snapshotEvery);
    this.snapTimes.push(now);
    while (this.snapTimes.length && now - this.snapTimes[0] > 1000) this.snapTimes.shift();
    this.lastSnap = s;
    this.kcRec.push(s.t, s.pl);
    if (!this.world || !this.pred) return;
    // Türen (ZE)
    if (s.doors && this.map) {
      const open = new Set(s.doors);
      for (const d of this.map.dynamics) {
        const isOpen = open.has(d.id);
        this.world.setEnabled(d.id, !isOpen);
        this.mapR?.setDoorOpen(d.id, isOpen);
      }
    }
    // Teile, die ein Ereignis auf der Fluchtroute entfernt oder hinzufügt
    if (this.map) applyZeParts(this.world, this.map, s.fx, s.t);
    // Glas: Zerbrochenes hält weder Spieler noch Rauch auf
    if (this.map?.panes) {
      applyPanes(this.world, this.map.panes.length, s.gl);
      this.glass?.sync(s.gl, now / 1000);
    }
    if (this.map?.gates) applyGates(this.world, this.map, s.ct);
    this.mapR?.controls?.sync(s.ct);
    if (this.map?.darks) this.mapR?.darks?.zones.forEach((z, i) => (z.off = darkOff(this.map!, s.ct, i)));
    if (this.map?.curfew) {
      this.world.setPart(CF_TRAIN, s.cf?.z?.[0] === 1);
      for (const [k, st] of s.cf?.d ?? []) if (st) this.world.setPart(cfPod(k), true);
      this.mapR?.curfew?.sync(s.cf);
      if (s.cf && s.cf.s !== this.curfewStage) this.onCurfewStage(s.cf.s);
    }
    this.shift?.sync(s.sf, s.r.sf ?? null);
    this.pred.pid = this.you;
    this.pred.setBodies(this.bodiesOf(s));
    this.pred.reconcile(s.me, s.ack);
    if (this.planter && performance.now() / 1000 - this.planter.t > 0.25) {
      const row = s.pl.find((p) => p[0] === this.planter!.id);
      if (row && !(row[7] & PF.PLANTING)) {
        audio.plantStop();
        this.planter = null;
      }
    }
    // Interpolationspuffer
    const seen = new Set<number>();
    for (const p of s.pl) {
      seen.add(p[0]);
      if (p[0] === this.you) {
        this.team = (this.nameOf.get(this.you)?.team ?? this.team) as Team;
        this.ownBody ??= { id: this.you, model: null, kind: null, buf: [], last: null, vx: 0, vz: 0, stepAcc: 0, lastPos: null };
        this.ownBody.buf.push({ t: s.t, s: p });
        if (this.ownBody.buf.length > 40) this.ownBody.buf.shift();
        continue;
      }
      let r = this.remotes.get(p[0]);
      if (!r) this.remotes.set(p[0], (r = { id: p[0], model: null, kind: null, buf: [], last: null, vx: 0, vz: 0, stepAcc: 0, lastPos: null }));
      r.buf.push({ t: s.t, s: p });
      if (r.buf.length > 40) r.buf.shift();
    }
    for (const [id, r] of this.remotes)
      if (!seen.has(id)) {
        if (this.nameOf.has(id)) {
          // Vom Server-Sichtbarkeitsfilter ausgeblendet (Gegner hinter Wänden): Modell behalten, aber verstecken.
          // Beim Wiederauftauchen beginnt die Interpolation neu (kein Gleiten von der alten Position).
          r.buf = [];
          r.last = null;
          r.lastPos = null;
          if (r.model) r.model.root.visible = false;
        } else {
          r.model?.dispose();
          this.remotes.delete(id);
        }
      }
    // NPCs
    const npcSeen = new Set<number>();
    for (const n of s.npc ?? []) {
      npcSeen.add(n[0]);
      let v = this.npcs.get(n[0]);
      if (!v) {
        const kind = NPC_LOOK[n[1]] ?? 'zombie';
        const model = new CharacterModel(kind, ZOMBIE_TYPES[n[1]]?.scale ?? 1, n[0]);
        this.equip(model, -n[0]);
        this.scene.add(model.root);
        this.npcs.set(n[0], (v = { model, buf: [], attackT: 0 }));
      }
      v.buf.push({ t: s.t, s: n });
      if (v.buf.length > 30) v.buf.shift();
    }
    for (const [id, v] of this.npcs)
      if (!npcSeen.has(id)) {
        v.model.dispose();
        this.npcs.delete(id);
      }
    // Granaten im Flug
    const gSeen = new Set<number>();
    for (const [id, kind, x, y, z] of s.gr ?? []) {
      gSeen.add(id);
      let m = this.nadeMeshes.get(id);
      if (!m) {
        m = buildWeaponModel(WEAPON_BY_ID[GRENADE_KINDS[kind] ?? 'smoke'], false);
        // etwas größer als in der Hand, damit man die Granate im Flug erkennt
        m.scale.setScalar(1.25);
        this.scene.add(m);
        this.nadeMeshes.set(id, m);
        m.position.set(x, y, z);
      }
      m.userData.target = new THREE.Vector3(x, y, z);
    }
    for (const [id, m] of this.nadeMeshes)
      if (!gSeen.has(id)) {
        m.removeFromParent();
        this.nadeMeshes.delete(id);
      }
    if (this.world && s.dw && !this.ground) this.ground = new GroundWeapons(this.scene, this.world);
    this.ground?.sync(s.dw, s.t);
    this.effects?.smokes.sync(s.sm, now / 1000, this.world);
    if (this.effects && this.world && (s.fi || this.effects.fires.burns.size)) {
      for (const p of this.effects.fires.sync(s.fi, this.world).doused) {
        this.effects.douse(p);
        audio.fireOut(p);
      }
      audio.setFires([...this.effects.fires.burns.values()]);
    }
    // Trainingsziele (bewegte)
    for (const [i, x, y, z] of s.tg ?? []) {
      const g = this.targetMeshes[i];
      if (g) g.userData.target = new THREE.Vector3(x, y, z);
    }
    // Bombe
    this.updateBomb(s);
    // Blendung
    if (s.me && s.me.flash > 0) {
      const until = now / 1000 + s.me.flash;
      if (until > this.flashUntil + 0.05) {
        this.flashUntil = until;
        this.flashDur = Math.max(0.5, s.me.flashDur);
      }
    }
  }

  private updateBomb(s: Snapshot) {
    const b = s.r.bomb;
    // h = Server verbirgt Lage/Träger (Sichtbarkeitsfilter) → nichts zeichnen
    const st = !b || b.h ? 'hidden' : b.state === 1 ? 'dropped' : b.state === 2 ? 'planted' : b.state === 3 ? 'defused' : 'hidden';
    if (!this.bombV) return;
    // Die Lichtsäule ragt über Mauern: bei einer fallengelassenen Bombe nur für Angreifer, sonst wüssten Verteidiger die Lage
    this.bombV.set(st, b?.x ?? 0, b?.y ?? 0, b?.z ?? 0, st === 'planted' && b && b.defuser ? b.progress : 0, st !== 'dropped' || this.team !== 2);
    // Bildschirm-Marker: Angreifer (und Zuschauer) sehen die genaue Lage, wenn die Bombe liegt oder gelegt ist.
    // Verteidiger sehen nach dem Legen nur den Platz (Mitte der Zone), nicht die genaue Stelle.
    this.bombMarkerTarget = null;
    if (b && (st === 'dropped' || st === 'planted') && s.r.phase !== 'roundend') {
      if (this.team !== 2) {
        this.bombMarkerTarget = { x: b.x, y: b.y + 0.6, z: b.z, label: st === 'planted' ? `BOMBE ${b.site}` : 'BOMBE', color: st === 'planted' ? '#ff3b1f' : '#ff6a1a' };
      } else if (st === 'planted') {
        const site = this.map?.bombsites.find((x) => x.name === b.site);
        if (site) {
          const z = site.zone;
          this.bombMarkerTarget = { x: (z.min.x + z.max.x) / 2, y: z.min.y + 2.4, z: (z.min.z + z.max.z) / 2, label: `PLATZ ${b.site}`, color: '#ff3b1f' };
        }
      }
    }
  }

  private static readonly _mv = new THREE.Vector3();

  /** Bildpunkt einer Stelle im Raum; außerhalb des Bildes an den Rand geschoben (`edge`) */
  screenPoint(x: number, y: number, z: number, m = 36) {
    const v = Game._mv.set(x, y, z);
    const dist = v.distanceTo(this.camera.position);
    v.project(this.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const behind = v.z > 1;
    let sx = (v.x * 0.5 + 0.5) * w;
    let sy = (-v.y * 0.5 + 0.5) * h;
    if (behind) {
      sx = w - sx;
      sy = h - 40;
    }
    const edge = behind || sx < m || sx > w - m || sy < m || sy > h - m;
    return { x: Math.min(w - m, Math.max(m, sx)), y: Math.min(h - m, Math.max(m, sy)), dist, edge };
  }

  /** Bomben-Licht/Animation und Bildschirm-Marker, jeden Frame */
  private updateBombFrame(dt: number, t: number) {
    this.bombV?.frame(dt, t, this.camera.position);
    const tg = this.bombMarkerTarget;
    if (!tg) {
      if (this.bombMarker) this.bombMarker.style.display = 'none';
      return;
    }
    if (!this.bombMarker) {
      const el = document.createElement('div');
      el.className = 'bomb-marker';
      el.dataset.testid = 'bomb-marker';
      el.innerHTML =
        '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2 L22 12 L12 22 L2 12 Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7 L17 12 L12 17 L7 12 Z" fill="currentColor"/></svg><b></b><span></span>';
      this.container.appendChild(el);
      this.bombMarker = el;
    }
    const el = this.bombMarker;
    const { x: sx, y: sy, dist, edge } = this.screenPoint(tg.x, tg.y, tg.z);
    el.style.display = 'flex';
    el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
    el.style.color = tg.color;
    el.classList.toggle('edge', edge);
    el.classList.toggle('near', dist < 6);
    const label = el.children[1] as HTMLElement;
    const d = el.children[2] as HTMLElement;
    if (label.textContent !== tg.label) label.textContent = tg.label;
    const ds = `${Math.round(dist)} m`;
    if (d.textContent !== ds) d.textContent = ds;
  }

  /** Aufzeichnung: Sprung an eine andere Stelle. Alles, was aus dem Verlauf davor stammt, verschwindet. */
  private onJump() {
    for (const r of this.remotes.values()) {
      r.buf = [];
      r.last = r.lastPos = null;
      r.model?.jumpCut();
      if (r.model) r.model.root.visible = false;
    }
    for (const n of this.npcs.values()) n.model.dispose();
    this.npcs.clear();
    for (const m of this.nadeMeshes.values()) m.removeFromParent();
    this.nadeMeshes.clear();
    this.ground?.clear();
    this.ground = null;
    this.loose.clear();
    this.blows.clear();
    this.effects?.clearDecals();
    this.effects?.smokes.sync([], Infinity, null);
    if (this.effects && this.world) this.effects.fires.sync([], this.world);
    audio.setFires([]);
    this.glass?.reset();
    this.kcRec.clear();
    this.planter = null;
    audio.plantStop();
    this.hud.set({ killfeed: [], center: null, radio: [], chat: [] });
  }

  /** Modus mit Infizierten (Zombie Escape, CURFEW): Überlebende gegen Zombies statt KRAWALL gegen DEAD AIR */
  private get horde() {
    return this.info?.mode === 'zombie' || this.info?.mode === 'curfew' || this.info?.mode === 'shift';
  }
  /** CURFEW: Trupp eines Spielers, sonst undefined */
  private squadOf(id: number): number | undefined {
    return this.info?.mode === 'curfew' ? this.nameOf.get(id)?.sq : undefined;
  }
  /** Gehört jemand zur eigenen Seite? In CURFEW zählt der Trupp; Infizierte jagen alle gemeinsam (wie Simulation.allied) */
  private ours(id: number): boolean {
    const team = this.nameOf.get(id)?.team ?? 0;
    if (this.info?.mode !== 'curfew') return team === this.team;
    return team === this.team && (team === 2 || this.squadOf(id) === this.squadOf(this.you));
  }
  /** Farbe eines Namens in Listen und Einblendungen; undefined = Teamfarbe */
  private nameColor(id: number, team = this.nameOf.get(id)?.team ?? 0): string | undefined {
    const q = this.squadOf(id);
    return q === undefined ? undefined : team === 2 ? INFECTED : SQUADS[q].color;
  }

  private onRoster(r: RosterEntry[]) {
    this.nameOf.clear();
    for (const e of r) this.nameOf.set(e.id, e);
    const me = this.nameOf.get(this.you);
    if (me) this.team = me.team;
    this.hud.patch({ roster: r, team: this.team });
    this.applyMutes();
  }
  /** Stummgeschaltete auch im Sprachchat stumm lassen (sie können jederzeit dazukommen) */
  private applyMutes() {
    if (this.voice) for (const e of this.nameOf.values()) if (!e.bot && this.voice.isMuted(e.id) !== mutes.has(e.name)) this.voice.mute(e.id, mutes.has(e.name));
  }
  private showsChat(e: { from?: string; p?: number; team?: boolean }) {
    if (e.p === this.you) return true;
    return this.s.textChat !== 'off' && (e.team || this.s.textChat === 'all') && !mutes.has(e.from);
  }

  /** Spiel auf dem Server mit Konto (nicht offline, nicht „Mit Freunden“) */
  private get onServer() {
    return typeof this.conn.report === 'function';
  }
  /** Eigener Skin, soweit er in diesem Match freigeschaltet ist (der Server prüft dasselbe) */
  private mySkin(w: string) {
    const id = this.s.skins[w];
    return id && unlocked(id, this.onServer ? serverCareer() : deviceCareer.get()) ? id : undefined;
  }

  /** Handschuhe und Kleidung eines Spielers, eigene nur soweit vorhanden (der Server prüft dasselbe) */
  private wearOf(id: number): Wear | undefined {
    if (id !== this.you) {
      const p = this.nameOf.get(id);
      return p && (p.gl || p.of) ? { glove: p.gl, outfit: p.of } : undefined;
    }
    const w = this.s.wear;
    return w.glove || w.outfit ? ownedWear(w, this.onServer ? serverCareer() : deviceCareer.get()) : undefined;
  }

  private onResult(r: ResultMsg) {
    if (this.onServer) {
      if (r.books) account.setBooks(r.books);
      void account.refresh();
    }
    if (!this.onServer && r.result.mode !== 'practice' && this.hud.get().result?.result !== r.result) {
      const p = r.result.players.find((x) => x.id === r.you);
      if (p) {
        const before = deviceCareer.get();
        const after = addToCareer(before, { mode: r.result.mode, won: matchWon(r.result, p), kills: p.kills, hs: p.hs, mvps: p.mvps });
        deviceCareer.set(after);
        const gain = supplyGain({ durationSec: r.result.durationSec, won: matchWon(r.result, p), kills: p.kills, mvps: p.mvps });
        const supply = addSupply(deviceCareer.bag().supply, gain);
        deviceCareer.setBag({ ...deviceCareer.bag(), supply });
        const stats = this.conn.nightTally?.();
        const night = r.result.curfew && stats && !r.late ? nightBook.settle(r.result.curfew, r.you, stats) : undefined;
        const shift = r.result.shift && !r.late ? shiftBook.settle(r.result.shift, r.you, this.shiftInfo?.up ?? []) : undefined;
        const tally = r.late ? null : fileTally(r.result, r.you);
        const file = tally ? deviceFile.settle(tally) : undefined;
        r = { ...r, unlocks: newUnlocks(before, deviceCareer.get()), gain, supply, night, shift, file };
      }
    }
    this.input.unlock();
    const won = matchWon(r.result, r.result.players.find((p) => p.id === r.you));
    if (!audio.music.sceneStart(won ? 'win' : 'lose')) audio.uiClick(won ? 'win' : 'lose');
    this.hud.set({ result: r, buyOpen: false, showScoreboard: false });
  }

  private onPong(t: number, serverTick: number) {
    if (this.conn.kind !== 'online') {
      this.ping = 0;
      return;
    }
    const rtt = performance.now() - t;
    this.ping = this.ping ? this.ping * 0.8 + rtt * 0.2 : rtt;
    void serverTick;
  }

  // ------------------------------------------------------------------ Ereignisse

  private name(id: number) {
    return this.nameOf.get(id)?.name ?? (id >= 100000 ? 'Zombie' : `#${id}`);
  }

  private onEvents(list: SimEvent[]) {
    const now = performance.now() / 1000;
    for (const e of list) {
      switch (e.e) {
        case 'shot': {
          if (!this.killcam) this.remotes.get(e.p)?.model?.shot();
          if (!this.killcam) this.kcRec.pushShot({ t: this.lastSnap?.t ?? 0, p: e.p, w: e.w, o: e.o, h: e.h });
          const def = weaponByIndex(e.w);
          const o = new THREE.Vector3(...e.o);
          if (def) this.effects?.smokes.shot(o, e.h, def, now);
          if (e.p === this.you) {
            if (this.hud.get().debug) for (const h of e.h) this.serverShotMarks.push({ from: o.clone(), to: new THREE.Vector3(...h), t: now });
            break;
          }
          if (!def) break;
          const first = e.h[0] ? new THREE.Vector3(...e.h[0]) : o.clone();
          const dir = first.clone().sub(o).normalize();
          const muzzle = o.clone().addScaledVector(dir, 0.6);
          muzzle.y -= 0.12;
          const mine = e.p === this.viewId && !this.killcam;
          if (mine) {
            this.vm?.onShot(def);
            this.jolt.pitch.hit(kickOf(def).view);
          }
          if (def.category !== 'knife' && def.category !== 'grenade') {
            if (mine) this.effects?.ownShot(muzzle.copy(this.ownMuzzle(o, dir)), dir, kickOf(def).flash);
            else this.effects?.muzzleFlash(muzzle, def.category === 'sniper' ? 0.8 : 0.5, this.s.effects !== 'low');
            if (Math.random() < (def.pellets > 1 ? 0.6 : 0.5)) for (const h of e.h.slice(0, 3)) this.effects?.tracer(muzzle, new THREE.Vector3(...h));
          }
          audio.stopReload(e.p);
          audio.gunshot(def, mine ? null : o, mine);
          // Vorbeifliegende Kugel
          const eye = this.lastEye;
          const toEye = eye.clone().sub(o);
          const along = toEye.dot(dir);
          if (!mine && along > 2 && along < first.distanceTo(o)) {
            const closest = o.clone().addScaledVector(dir, along);
            if (closest.distanceTo(eye) < 2) audio.bulletBy(closest);
          }
          break;
        }
        case 'impact': {
          const p = new THREE.Vector3(e.x, e.y, e.z);
          const dup = this.recentLocalImpacts.some((x) => now - x.t < 0.8 && x.p.distanceTo(p) < 0.35);
          if (!dup) this.impactAt(p, new THREE.Vector3(e.nx, e.ny, e.nz), e.m, now);
          break;
        }
        case 'glass':
          this.glass?.event(e, now);
          break;
        case 'thrown':
        case 'spot':
          if (this.world) this.nades?.event(e, this.world, now);
          break;
        case 'hit': {
          const p = new THREE.Vector3(e.x, e.y, e.z);
          const attacker = this.remotes.get(e.a)?.last;
          // Schussrichtung: eigene Treffer von der Kamera aus, fremde von der letzten bekannten Position des Schützen
          const src = e.a === this.you ? this.camera.position : attacker ? new THREE.Vector3(attacker[1], attacker[2] + 1.5, attacker[3]) : null;
          const dir = src ? p.clone().sub(src).normalize() : new THREE.Vector3(0, 0, 1);
          const zombieVictim = !!e.npc || (this.remotes.get(e.v)?.last?.[10] ?? 0) > 0;
          if (e.v !== this.you) {
            const victim = e.npc ? this.npcs.get(-e.v)?.model : this.remotes.get(e.v)?.model;
            if (this.s.gore) this.woundVictim(e, p, dir, zombieVictim);
            if (e.c !== 4) {
              victim?.flinch(dir, e.r === 'head', e.d);
              const held = e.a === this.you ? (this.pred ? activeWeapon(this.pred.gun) : null) : attacker ? weaponByIndex(attacker[8]) : null;
              audio.flesh(p, held?.category === 'knife');
            }
            if (e.k && !e.npc) audio.bodyFall(p);
          }
          if (e.k) {
            const w = e.a === this.you ? (this.pred ? activeWeapon(this.pred.gun) : null) : attacker ? weaponByIndex(attacker[8]) : null;
            // im Feuer sackt die Figur zusammen, statt von einer Kugel umgerissen zu werden
            this.blows.set(e.v, { t: now, blow: e.c === 4 ? { dir: new THREE.Vector3(), part: e.r, power: 0.2 } : { dir: src ? dir : new THREE.Vector3(), part: e.r, power: blowPower(w ?? null) } });
          }
          // Feuer trifft viermal je Sekunde: nur der Abschuss wird bestätigt
          if (e.a === this.you && e.v !== this.you && (e.c !== 4 || e.k)) {
            this.hud.patch({ hit: { t: now, hs: e.r === 'head', kill: e.k } });
            if (e.k && !e.npc) this.kills++;
            audio.hitmarker(e.r === 'head', e.k, e.npc ? 0 : this.kills);
            if (e.k && !e.npc) this.killKick = 1;
            this.lastHitT = now;
          }
          if (e.v === this.you) {
            const me = this.pred?.move.pos;
            let angle = 0;
            if (attacker && me) {
              const ax = attacker[1] - me.x,
                az = attacker[3] - me.z;
              const yawTo = Math.atan2(-ax, -az);
              angle = angleDiff(this.input.yaw, yawTo);
            }
            if (e.c === 4) this.hud.patch({ burnAt: now });
            else this.hud.patch({ damage: [...this.hud.get().damage.filter((d) => now - d.t < 1.5), { angle, t: now, amount: e.d }] });
            // im Feuer nicht bei jedem Schadensschritt aufschreien
            if (e.c !== 4 || now - this.burnCry > 0.9) audio.hurt(e.d > 40);
            if (e.c === 4 && now - this.burnCry > 0.9) this.burnCry = now;
            this.shake = Math.min(1, this.shake + e.d / 60);
          }
          break;
        }
        case 'kill': {
          const killer = e.a ? this.nameOf.get(e.a) : null;
          const victim = this.nameOf.get(e.v);
          this.blastBlow(e.v, e.w, now);
          if (!e.npc) audio.stopReload(e.v === this.you ? undefined : e.v);
          const k: KillEntry = {
            id: ++this.killId,
            killer: e.a ? this.name(e.a) : '',
            killerTeam: killer?.team ?? 0,
            victim: e.npc ? 'Zombie' : this.name(e.v),
            victimTeam: e.npc ? 2 : (victim?.team ?? 0),
            weapon: e.w,
            hs: e.hs,
            wb: e.wb,
            mine: e.a === this.you || e.v === this.you,
            t: now,
            f: e.f,
            ...(e.as ? { assist: this.name(e.as), assistTeam: this.nameOf.get(e.as)?.team ?? 0 } : null),
            ...(this.info?.mode === 'curfew' && { colors: [e.a ? this.nameColor(e.a) : INFECTED, e.npc ? INFECTED : this.nameColor(e.v), e.as ? this.nameColor(e.as) : undefined] }),
          };
          if (!e.npc) this.diedAt.set(e.v, now);
          // Infektionen stehen bereits als „infiziert“ im Killfeed (eigenes Ereignis)
          if (e.w !== 'claws' && (!e.npc || e.a === this.you)) this.hud.patch({ killfeed: [...this.hud.get().killfeed.filter((x) => now - x.t < 7).slice(-5), k] });
          if (e.a === this.you && e.v !== this.you && !e.npc && e.w !== 'claws')
            this.hud.patch({ myKill: { t: now, name: k.victim, team: k.victimTeam, hs: e.hs, n: this.kills } });
          if (e.a && e.a !== e.v && !e.npc && WEAPON_BY_ID[e.w]) this.killWeapon.set(e.a, e.w);
          if (e.as === this.you) this.hud.patch({ myAssist: { t: now, name: k.victim } });
          if (e.v === this.you) {
            this.deadSince = now;
            this.closeRadio();
            // ohne Runden zählt die Serie bis zum eigenen Tod
            if (isFragMode(this.info?.mode)) this.kills = 0;
            this.queueKillcam(e.a, e.w, e.hs, !!e.npc);
          }
          break;
        }
        case 'report':
          if (e.p === this.you) this.hud.patch({ report: { t: now, rows: this.reportRows(e.g, e.t) } });
          break;
        case 'snd':
          this.onSound(e);
          break;
        case 'nade': {
          const p = new THREE.Vector3(e.x, e.y, e.z);
          if (e.k === 'frag') {
            this.blast = { p, t: now };
            this.effects?.explosion(p);
            this.effects?.smokes.blast({ x: e.x, y: e.y + 0.2, z: e.z }, now);
            this.glass?.blast({ x: e.x, y: e.y + 0.3, z: e.z }, 7, () => performance.now() / 1000);
            audio.explosion(p);
            const d = this.lastEye.distanceTo(p);
            if (d < 15) this.shake = Math.min(1.5, this.shake + (15 - d) / 10);
          } else if (e.k === 'flash') {
            this.effects?.flashbang(p);
            audio.flashbang(p);
          } else if (e.k === 'fire') {
            this.effects?.ignite(p);
            audio.ignite(p);
          } else audio.smokePop(p);
          break;
        }
        case 'flash':
          if (e.p === this.you) {
            this.flashUntil = now + e.dur;
            this.flashDur = Math.max(0.3, e.dur);
          }
          break;
        case 'emote':
          this.modelOf(e.p)?.emote(e.id);
          break;
        case 'splash': {
          const at = new THREE.Vector3(e.x, (this.map?.hub?.sea ?? 0) + 0.05, e.z);
          this.effects?.splash(at);
          audio.splash(at);
          break;
        }
        case 'course':
          if (e.p === this.you) {
            audio.uiClick(e.k >= e.of ? 'ready' : 'click');
            this.hubPlay?.course(e, now);
          }
          if (e.k >= e.of) this.pushChat({ text: `${this.name(e.p)} schafft die Sprungstrecke in ${e.t.toFixed(2).replace('.', ',')} s`, kind: 'info' });
          break;
        case 'msg':
          if (e.kind === 'chat' && !this.showsChat(e)) break;
          this.pushChat({ from: e.from, text: e.text, team: e.team, at: e.at, kind: e.kind ?? 'info' });
          // Curfew: Die Abschnitte haben eigene, kurze Überschriften
          if (e.kind === 'round' && this.info?.mode !== 'curfew') this.hud.patch({ center: { text: e.text, t: now } });
          break;
        case 'round':
          this.onRoundEvent(e.phase, e.winner, e.reason);
          if (e.mvp && !this.conn.replay) this.showMvp(e.mvp);
          break;
        case 'radio': {
          const who = this.nameOf.get(e.p);
          // eigene Meldungen hört nur das Team
          if (!who || (e.p === this.you && !e.o) || !this.ours(e.p)) break;
          const text = audio.radio(e.m, e.p, e.v);
          if (this.s.radioText) this.hud.patch({ radio: [...this.hud.get().radio.slice(-2), { id: ++this.chatId, name: who.name, team: who.team, text, at: e.at, t: now }] });
          break;
        }
        case 'clutch':
          if (this.ours(e.p)) {
            const me = e.p === this.you;
            this.hud.patch({ center: { text: me ? `Clutch – 1 v ${e.n}` : `1 v ${e.n}`, sub: me ? undefined : `${this.name(e.p)} ist allein`, t: performance.now() / 1000, color: '#ffd166' } });
            if (me) audio.uiClick('round');
          }
          break;
        case 'buy':
          if (e.p === this.you) {
            if (e.ok) audio.uiClick('buy');
            else {
              audio.uiClick('error');
              this.pushChat({ text: `Kauf fehlgeschlagen: ${e.reason ?? e.item}`, kind: 'warn' });
            }
          }
          break;
        case 'tgt': {
          const tr = this.hud.get().training;
          this.hud.patch({ training: { ...tr, hits: tr.hits + 1, hs: tr.hs + (e.r === 'head' ? 1 : 0), last: { dist: e.dist, region: e.r, dmg: e.d } } });
          this.hud.patch({ hit: { t: now, hs: e.r === 'head', kill: false } });
          audio.hitmarker(e.r === 'head', false);
          if (this.tutorial) {
            const before = this.tutorial.index;
            this.tutorial.onTargetHit(performance.now() / 1000, e.r === 'head');
            this.tutorialChanged(before);
          }
          break;
        }
        case 'infect': {
          const k: KillEntry = { id: ++this.killId, killer: e.a ? this.name(e.a) : 'Zombie', killerTeam: 2, victim: this.name(e.v), victimTeam: 1, weapon: 'claws', hs: false, wb: false, mine: e.v === this.you || e.a === this.you, t: now, infect: true };
          const curfew = this.info?.mode === 'curfew';
          // dort steht der Abschuss schon in der Liste, die Verwandlung folgt erst beim Wiedereinstieg
          if (!curfew) this.hud.patch({ killfeed: [...this.hud.get().killfeed.slice(-5), k] });
          if (e.v === this.you) {
            this.hud.patch({ center: { text: 'You’re infected!', sub: curfew ? `Jag die anderen Trupps: ${CURFEW.bounty} Kopfgeld je Mensch` : 'Jage die Überlebenden', t: now, color: INFECTED } });
            this.flashUntil = now + 0.6;
            this.flashDur = 0.6;
          }
          break;
        }
        case 'loot':
          if (e.p === this.you) {
            this.hud.patch({ loot: [...this.hud.get().loot.slice(-3), { id: ++this.killId, items: e.i, from: e.k, secret: !!e.s, t: now }] });
            if (e.k !== 6) audio.curfewFind(bestTier(e.i));
          } else if (e.i.includes(NIGHT_EYE)) this.pushChat({ text: `${this.name(e.p)} (Trupp ${SQUADS[this.squadOf(e.p) ?? 0].name}) hat das Night Eye. Alle sehen, wo es ist.`, kind: 'warn' });
          break;
        case 'catch':
          if (e.a === this.you) {
            const lvl = Math.min(CURFEW.levels, this.hud.get().round?.cf?.lvl ?? 0);
            this.hud.patch({ center: { text: 'Caught!', sub: `+${e.n} Kopfgeld · ${this.name(e.v)} · Stufe ${Math.min(CURFEW.levels, lvl + 1)}`, t: now, color: INFECTED } });
            audio.curfewCue('rise');
          }
          break;
        case 'reborn':
          if (e.v === this.you) {
            this.hud.patch({ center: { text: 'Human again', sub: 'Schnapp dir Beute und schaff es in den Zug.', t: now, color: '#ffd166' } });
            audio.curfewCue('rise');
          } else if (this.squadOf(e.v) === this.squadOf(this.you)) this.pushChat({ text: `${this.name(e.v)} ist wieder ein Mensch`, kind: 'info' });
          break;
        case 'fx':
          this.onShiftFx(e);
          break;
        case 'act':
          this.onCurfewAct(e, now);
          break;
        case 'door':
          this.mapR?.setDoorOpen(e.id, e.open);
          break;
      }
    }
  }

  /** Kugel trifft die Map: Fenster der Hauswände springen, alles andere zeigt den Einschlag seines Materials */
  private impactAt(p: THREE.Vector3, normal: THREE.Vector3, mat: MaterialId, now: number) {
    if (this.glass?.wallHit(p, normal, now)) return;
    this.effects?.impact(p, normal, mat);
    audio.impact(p, audio.surfaceOf(mat));
  }

  /** Einschuss auf der Figur, Spritzer dahinter. Der Server nennt den Treffpunkt am heutigen Standort des Ziels. */
  private woundVictim(e: Extract<SimEvent, { e: 'hit' }>, p: THREE.Vector3, dir: THREE.Vector3, zombie: boolean) {
    if (!e.d || e.c === 3 || e.c === 4) return;
    const r = e.npc ? this.npcs.get(-e.v) : this.remotes.get(e.v);
    const m = r?.model;
    // gezeichnet wird das Ziel leicht verzögert: Punkt um denselben Weg verschieben
    const last = e.npc ? this.npcs.get(-e.v)?.buf.at(-1)?.s.slice(2, 5) : this.remotes.get(e.v)?.buf.at(-1)?.s.slice(1, 4);
    if (m && last) p.add(m.root.position).sub(_hitV.set(...(last as [number, number, number])));
    const kind = e.c === 1 ? 'cut' : e.c === 2 ? 'blast' : (e.n ?? 1) > 1 ? 'pellet' : 'bullet';
    const at = m?.wound(p, dir, kind, e.d / 60, e.c === 2 ? 4 : e.n) ?? p;
    this.effects?.blood(at, dir, e.r === 'head' || e.k, zombie);
    if (!this.world || (!e.k && Math.random() > 0.6)) return;
    const wall = this.world.raycast(at, dir, 3.2);
    if (wall) this.effects?.gore.splat(_hitV.copy(at).addScaledVector(dir, wall.t), new THREE.Vector3(wall.nx, wall.ny, wall.nz), 0.35 + wall.t * 0.18 + (e.k ? 0.25 : 0), zombie);
    const floor = this.world.raycast({ x: at.x + dir.x * 0.5, y: at.y, z: at.z + dir.z * 0.5 }, { x: 0, y: -1, z: 0 }, 2.5);
    if (floor && (e.k || Math.random() < 0.4)) this.effects?.gore.splat(_hitV.set(at.x + dir.x * 0.5, at.y - floor.t, at.z + dir.z * 0.5), new THREE.Vector3(floor.nx, floor.ny, floor.nz), 0.4 + Math.random() * 0.3, zombie);
  }

  /** Lache unter einer liegenden Leiche (auf Kanten kleiner, damit nichts in der Luft hängt) */
  private bloodPool(m: CharacterModel, zombie: boolean) {
    const p = m.takeRest();
    if (!p || !this.s.gore || !this.world) return;
    const down = { x: 0, y: -1, z: 0 };
    const hit = this.world.raycast({ x: p.x, y: p.y + 0.3, z: p.z }, down, 1.5);
    if (!hit) return;
    const y = p.y + 0.3 - hit.t;
    let size = 0.95 + Math.random() * 0.4;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const h = this.world.raycast({ x: p.x + dx * size * 0.42, y: y + 0.4, z: p.z + dz * size * 0.42 }, down, 0.6);
      if (!h || Math.abs(h.t - 0.4) > 0.04) size = Math.min(size, 0.4);
    }
    this.effects?.gore.pool(new THREE.Vector3(p.x, y, p.z), new THREE.Vector3(hit.nx, hit.ny, hit.nz), size, zombie);
  }

  private onSound(e: Extract<SimEvent, { e: 'snd' }>) {
    const p = { x: e.x, y: e.y, z: e.z };
    const own = e.p === this.you;
    switch (e.s) {
      case 'step':
        if (own) return; // eigene Schritte werden lokal vorhergesagt
        audio.footstep(p, this.surfaceAt(p), false);
        break;
      case 'jump':
        if (!own) audio.jump(p, false, this.surfaceAt(p));
        break;
      case 'land':
        if (!own) audio.land(p, false, false, this.surfaceAt(p));
        break;
      case 'reload': {
        if (own) return;
        const r = e.p ? this.remotes.get(e.p)?.last : null;
        const def = r ? weaponByIndex(r[8]) : null;
        if (!def) break;
        // Patronenzahl aus dem neuesten Zustand: durchgeladen wird nur nach leergeschossenem Magazin
        const row = this.remotes.get(e.p!)?.buf.at(-1)?.s;
        const rl = row && reloadBetween(row, row, 1);
        audio.reload(def, p, rl && !rl.empty ? Math.min(rl.n, def.magSize - 1) : def.magSize, rl?.n, e.p);
        break;
      }
      case 'draw':
        if (own) break;
        if (e.p) audio.stopReload(e.p);
        audio.draw(p);
        break;
      case 'dry':
        if (!own) audio.dry(p);
        break;
      case 'bounce':
        audio.bounce(p);
        break;
      case 'beep':
        {
          const left = this.lastSnap?.r.bomb?.timer ?? 99;
          if (left > 1.15) audio.beep(p, left < 10);
          else if (!this.bombLast) audio.bombFinal(p);
          this.bombLast = left <= 1.15;
        }
        this.bombV?.beep();
        break;
      case 'plant':
        audio.plant(p, ROUND.plantTime);
        this.planter = e.p ? { id: e.p, t: performance.now() / 1000 } : null;
        break;
      case 'planted':
        this.hud.patch({ center: { text: 'Bomb planted', t: performance.now() / 1000, color: '#ff6a4d' } });
        audio.planted(p);
        audio.uiClick('round');
        this.bombLast = false;
        break;
      case 'defuse':
        audio.defuse(p);
        break;
      case 'defused':
        audio.defused(p);
        break;
      case 'explode':
        audio.bombExplosion(p);
        this.effects?.explosion(new THREE.Vector3(p.x, p.y + 0.5, p.z));
        this.glass?.blast({ x: p.x, y: p.y + 1, z: p.z }, 26, () => performance.now() / 1000, false);
        this.blast = { p: new THREE.Vector3(p.x, p.y, p.z), t: performance.now() / 1000 };
        this.shake = 2;
        break;
      case 'zgrowl':
        audio.growl(p, e.p === 2);
        break;
      case 'zattack':
        audio.zombieAttack(p);
        if (e.p === undefined) {
          // NPC-Angriffsanimation
          let best: NpcVis | null = null,
            bd = 2.5;
          for (const n of this.npcs.values()) {
            const l = n.buf[n.buf.length - 1]?.s;
            if (!l) continue;
            const d = Math.hypot(l[2] - p.x, l[4] - p.z);
            if (d < bd) {
              bd = d;
              best = n;
            }
          }
          if (best) best.attackT = 1;
        }
        break;
      case 'knife':
        if (!own) audio.gunshot(WEAPON_BY_ID.knife, p, false);
        break;
      case 'zdie':
        audio.zombieDie(p);
        break;
      case 'pickup':
        // Mit Spieler = Waffe aufgehoben (räumlich), ohne = Bombe
        if (e.p && !own) audio.draw(p);
        else audio.pickup();
        break;
      case 'door':
        audio.door(p);
        break;
      case 'switch':
      case 'gate':
      case 'gateshut':
      case 'roll':
      case 'rollshut':
      case 'veil':
      case 'mist':
        audio.control(e.s, p);
        break;
      case 'gatehit':
      case 'gatebreak': {
        // ein Zombie-Tor bekommt Schläge ab oder bricht durch: Staub aus den Schienen, beim Durchbruch Funken und Erschütterung
        const g = this.map?.gates?.find((q) => Math.hypot(gateCenter(q).x - e.x, gateCenter(q).z - e.z) < 0.5),
          broke = e.s === 'gatebreak';
        audio.control(e.s, p, broke ? 1 : 1.25 + Math.random() * 0.4);
        if (!g) break;
        for (let i = 0; i < (broke ? 18 : 3); i++) {
          const a = broke || i ? g.a0 + Math.random() * (g.a1 - g.a0) : g.a0,
            c = g.c + (g.push ?? 1) * 0.25,
            y = broke ? g.y0 + Math.random() * (g.y1 - g.y0) : g.y1 - 0.1;
          this.effects!.puff(g.axis === 'x' ? { x: a, y, z: c } : { x: c, y, z: a }, { color: 0x8c8880, size: broke ? 0.7 + Math.random() * 0.6 : 0.22, life: broke ? 1.3 : 0.7, alpha: broke ? 0.42 : 0.3, rise: broke ? 0.3 : -0.4, spread: broke ? 0.8 : 0.2 });
        }
        if (!broke) break;
        this.effects!.chips({ x: e.x, y: e.y + 0.6, z: e.z }, { n: 26, reach: (g.a1 - g.a0) / 2, up: 1.5, speed: 6, size: 0.04, color: 0xffc070, life: 0.6, glow: true });
        const d = Math.hypot(p.x - this.camera.position.x, p.z - this.camera.position.z);
        this.shake = Math.min(2, Math.max(this.shake, 1.1 * Math.max(0, 1 - d / 22)));
        break;
      }
      case 'breaker': {
        // das Ereignis kommt mit dem Snapshot, der schon den neuen Stand trägt
        const i = this.map?.darks?.findIndex((d) => d.switches.some((s) => Math.hypot(s.pos.x - e.x, s.pos.z - e.z) < 0.5)) ?? -1;
        audio.control(i >= 0 && darkOff(this.map!, this.lastSnap?.ct, i) ? 'lightsoff' : 'lightson', p);
        break;
      }
      case 'airlock': {
        audio.control(e.s, p);
        // Druckausgleich: Dampf aus den Dichtungen unten und oben
        const g = this.map?.gates?.find((q) => Math.hypot(gateCenter(q).x - e.x, gateCenter(q).z - e.z) < 0.5);
        if (g)
          for (let i = 0; i < 14; i++) {
            const a = g.a0 + ((g.a1 - g.a0) * (i + 0.5)) / 14,
              s = i % 2 ? 1 : -1,
              y = g.y0 + (i % 3 ? 0.12 : g.y1 - g.y0 - 0.1);
            this.effects!.puff(g.axis === 'x' ? { x: a, y, z: g.c + s * 0.2 } : { x: g.c + s * 0.2, y, z: a }, { color: 0xeaf4ff, size: 0.34, life: 1.1, alpha: 0.3, rise: 0.15, spread: 0.25, ...(g.axis === 'x' ? { vz: s * 1.3 } : { vx: s * 1.3 }) });
          }
        break;
      }
      case 'alarm':
        audio.alarm(p);
        break;
      case 'drill':
      case 'vault':
      case 'loot':
      case 'blackout':
      case 'horn':
      case 'train':
      case 'leave':
      case 'light':
      case 'clank':
      case 'perfect':
      case 'secret':
      case 'thud':
      case 'siren':
      case 'power':
      case 'tube':
      case 'lure':
      case 'stim':
      case 'sonar':
      case 'thermite':
      case 'scream':
        this.curfewSound(e.s, p, e.p);
        break;
    }
  }

  private surfaceAt(p: { x: number; y: number; z: number }) {
    const h = this.world?.raycast({ x: p.x, y: p.y + 0.3, z: p.z }, { x: 0, y: -1, z: 0 }, 1.2);
    return audio.surfaceOf(h?.mat ?? null);
  }

  /** Zeitpunkt des letzten Todes je Spieler: Die Punktetafel kommt nur einmal je Sekunde */
  private diedAt = new Map<number, number>();
  private vitKey = '';
  /** Teamleiste: Leben der Mitspieler aus dem Snapshot, bei Gegnern nur „lebt“ oder „tot“ */
  private updateVit(now: number) {
    if (!this.lastSnap) return;
    const vit: Record<number, number> = {};
    const rows = new Map(this.lastSnap.pl.map((p) => [p[0], p]));
    for (const r of this.nameOf.values()) {
      if (r.team === 0) continue;
      const row = rows.get(r.id);
      if (row && (this.ours(r.id) || this.conn.replay)) vit[r.id] = row[7] & PF.ALIVE ? Math.max(1, row[9]) : 0;
      else vit[r.id] = r.alive && now - (this.diedAt.get(r.id) ?? -9) > 2.5 ? 1 : 0;
    }
    const key = JSON.stringify(vit);
    if (key === this.vitKey) return;
    this.vitKey = key;
    this.hud.patch({ vit });
  }

  private reportRows(given: [number, number, number][], taken: [number, number, number][]): ReportRow[] {
    const rows = new Map<number, ReportRow>();
    const row = (id: number) => {
      let r = rows.get(id);
      if (!r) {
        const e = this.nameOf.get(id);
        rows.set(id, (r = { name: this.name(id), team: e?.team ?? 0, bot: !!e?.bot, alive: (this.hud.get().vit[id] ?? 0) > 0 && !(this.diedAt.get(id)! > performance.now() / 1000 - 2.5), given: [0, 0], taken: [0, 0] }));
      }
      return r;
    };
    for (const [id, d, n] of given) row(id).given = [d, n];
    for (const [id, d, n] of taken) row(id).taken = [d, n];
    return [...rows.values()].sort((a, b) => b.given[0] + b.taken[0] - a.given[0] - a.taken[0]);
  }

  private onRoundEvent(phase: string, winner?: Team, reason?: string) {
    const now = performance.now() / 1000;
    const mode = this.info?.mode;
    const names = teamNames(mode ?? 'casual');
    if (mode === 'curfew') return this.onCurfewPhase(phase, reason);
    if (mode === 'shift') {
      if (phase !== 'roundend') return;
      const saved = winner === 1;
      this.hud.patch({ center: { text: saved ? 'Rescued!' : 'The rig is lost', sub: reason, t: now, color: saved ? '#4dff88' : '#ff5a4d' }, buyOpen: false });
      audio.uiClick(saved ? 'win' : 'lose');
      return;
    }
    if (isFragMode(mode) && phase !== 'roundend' && phase !== 'matchend') {
      const dm = mode === 'deathmatch';
      if (phase === 'freeze') this.hud.patch({ center: { text: MODE_NAMES[mode], sub: dm ? 'B – Waffen frei wählen' : 'Jeder Abschuss gibt die nächste Waffe', t: now, color: '#ffd166' } });
      else if (phase === 'live') this.hud.patch({ center: { text: 'Go!', t: now, color: '#ffd166' } });
      return;
    }
    if (phase === 'roundend' || phase === 'matchend') {
      const mine = winner === this.team;
      const text = winner ? `${names[winner as 1 | 2]} ${phase === 'matchend' || isFragMode(mode) ? 'wins the match' : 'wins the round'}` : 'Draw';
      this.hud.patch({ center: { text, sub: reason, t: now, color: winner ? (mine ? '#4dff88' : '#ff5a4d') : '#fff' } });
      if (phase !== 'matchend' || !audio.music.sceneStart(mine ? 'win' : 'lose')) audio.uiClick(mine ? 'win' : 'lose');
      this.hud.patch({ buyOpen: false });
    } else if (phase === 'freeze') {
      this.kills = 0;
      this.killWeapon.clear();
      this.diedAt.clear();
      this.hud.patch({ report: null });
      this.hideMvp();
      this.effects?.clearDecals();
      this.glass?.reset();
      this.hud.patch({ center: { text: 'Buy Phase', sub: 'B – Buy Menu', t: now } });
      audio.uiClick('round');
    } else if (phase === 'live') {
      this.hud.patch({ center: { text: 'Go!', t: now, color: '#ffd166' } });
    } else if (phase === 'halftime') {
      this.hideMvp();
      this.hud.patch({ center: { text: 'Halftime – Switching Sides', t: now } });
    } else if (phase === 'countdown') {
      this.hud.patch({ center: { text: 'Infection incoming', sub: 'Folgt der Route zum Ausgang!', t: now, color: '#ffd166' } });
    }
  }

  // ------------------------------------------------------------------ Bester Spieler der Runde

  private mvpStage: MvpStage | null = null;
  /** Waffe des letzten Abschusses je Spieler in dieser Runde (für das Bild des besten Spielers) */
  private killWeapon = new Map<number, string>();

  /** Shader der kleinen Szene während des Ladens übersetzen, sonst ruckelt das erste Rundenende */
  private async warmShaders() {
    this.mapR?.settle(this.rs.renderer, this.scene);
    this.mapR?.prepareReflection(this.scene);
    // Lampen der Waffenansicht stehen fest, bevor ihre Shader entstehen
    for (const vm of this.vms.values()) this.lightVm(vm);
    const held = new THREE.Group();
    for (const w of WEAPONS) if (w.id !== 'claws') held.add(buildWeaponModel(w, true, this.mySkin(w.id)));
    const box = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    for (const m of [brass, shell.mat]) held.add(new THREE.Mesh(box, m));
    // Was erst im Lauf der Runde in die Szene kommt: Bombe auf dem Rücken, Waffen in fremden Händen und am Boden
    const later = createCarriedBomb();
    for (const w of WEAPONS) if (w.id !== 'claws') later.add(buildWeaponModel(w, false));
    try {
      // Arme beider Teams: die der Gegner erscheinen in der Killcam
      const arms = [this.vmKind(1), this.vmKind(2)];
      if (this.horde) arms.push(this.vmKind(1, 1)); // umgefärbte Ärmel: ein Shader für alle drei
      await this.rs.precompile(held, arms.map((k) => this.vmOf(k)), later);
    } catch (e) {
      // ohne Vorwärmen läuft das Spiel auch, nur mit kurzem Stocken beim ersten Auftauchen
      console.warn('[shader] Vorwärmen fehlgeschlagen:', e);
    }
    await this.captureProbes();
  }

  /** Spiegelungen des wirklichen Ortes aufnehmen (Ausgewogen und Ultra, nur mit echter Grafikkarte) */
  private async captureProbes() {
    const mapR = this.mapR,
      token = this.mapLoadToken;
    if (!mapR || !this.world || this.s.profile === 'competitive' || !this.rs.canCapture) return;
    const q = this.s.profile === 'ultra' ? { count: 24, size: 256 } : { count: 16, size: 128 };
    const n = Number(new URLSearchParams(location.search).get('probes'));
    if (n > 0) q.count = Math.min(32, n);
    try {
      await mapR.captureProbes(this.rs.renderer, this.scene, this.world, q, () => token === this.mapLoadToken);
    } catch (e) {
      // ohne Aufnahmen spiegelt sich wie bisher der Himmel
      console.warn('[spiegelung] Aufnahme fehlgeschlagen:', e);
    }
  }

  /** Waffe und Arme bekommen das Licht der Map, sobald deren Lichtvolumen da ist */
  private lightVm(vm: Viewmodel) {
    const m = this.mapR;
    if (!m?.gi) return;
    const shadow = this.s.shadows === 'high' ? 1024 : this.s.shadows === 'off' ? 0 : 512;
    vm.setPlace({ gi: m.gi, sun: m.sun, dir: m.sunDirection, shadow });
  }

  private warmMvp() {
    if (this.horde || this.info?.mode === 'practice') return;
    this.mvpStage ??= new MvpStage(this.rs.renderer);
    this.mvpStage.show('raven', WEAPON_BY_ID.ak ?? null, () => undefined, 0, viewmodelEnvironment(this.rs.renderer));
    this.mvpStage.render(0, { x: 0, y: 0, w: 4, h: 4 }, 0.004);
    this.mvpStage.hide();
  }

  private showMvp(m: RoundMvp) {
    const who = this.nameOf.get(m.p);
    if (!who) return;
    const held = m.p === this.you ? this.hud.get().weaponId : weaponByIndex(this.remotes.get(m.p)?.last?.[8] ?? -1)?.id;
    const weapon = WEAPON_BY_ID[this.killWeapon.get(m.p) ?? held ?? ''] ?? null;
    this.hud.patch({ mvp: { ...m, rank: who.rank, frame: who.fr, name: who.name, team: who.team, who: this.personOf(m.p), weapon: weapon?.name ?? '', t: performance.now() / 1000 + MVP_DELAY } });
    this.mvpStage ??= new MvpStage(this.rs.renderer);
    this.mvpStage.show(this.charKind(who.team, 0), weapon, (w) => (m.p === this.you ? this.mySkin(w) : who.sk?.[w]), lookOf(who, m.p), viewmodelEnvironment(this.rs.renderer), this.wearOf(m.p));
  }

  /** Person zur Figur eines Spielers (cast.ts); Infizierte sind niemand mehr */
  private personOf(id: number): string | undefined {
    const e = this.nameOf.get(id);
    if (!e || e.team === 0 || (this.horde && e.team === 2)) return undefined;
    return personOf(this.horde ? 3 : e.team, lookOf(e, id)).id;
  }

  private hideMvp() {
    if (!this.hud.get().intro) this.mvpStage?.hide();
    if (this.hud.get().mvp) this.hud.patch({ mvp: null });
  }

  /** Zu Beginn der ersten Runde einmal das eigene Team zeigen (nicht im sparsamen Grafikprofil) */
  private introDone = false;
  private introDrawn = false;
  private checkIntro(now: number) {
    if (this.introDone || this.conn.replay) return;
    const { round: r, loading } = this.hud.get();
    if (!r || loading || !this.nameOf.size || r.phase === 'warmup') return;
    this.introDone = true;
    if ((this.info?.mode !== 'casual' && this.info?.mode !== 'competitive') || this.bench || this.s.effects === 'low') return;
    if (r.phase !== 'freeze' || r.round !== 1 || r.timeLeft < 4 || (this.team !== 1 && this.team !== 2)) return;
    const team = this.team;
    // man selbst steht in der Mitte
    const mates = [...this.nameOf.values()].filter((p) => p.team === team && p.id !== this.you).slice(0, 4);
    const me = this.nameOf.get(this.you);
    const row = me ? [...mates.slice(0, Math.floor(mates.length / 2)), me, ...mates.slice(Math.floor(mates.length / 2))] : mates;
    if (!row.length) return;
    audio.music.sceneStart('entrance');
    const arms = team === 1 ? ['ak', 'awm', 'mako', 'falcon'] : ['m4', 'awm', 'mako', 'm4'];
    this.mvpStage ??= new MvpStage(this.rs.renderer);
    this.introDrawn = false;
    this.mvpStage.showLine(
      this.charKind(team, 0),
      row.map((p, i) => ({ weapon: WEAPON_BY_ID[p.id === this.you ? this.s.loadout.primary[team] : arms[i % arms.length]] ?? null, skinOf: (w) => (p.id === this.you ? this.mySkin(w) : p.sk?.[w]), seed: p.id, look: lookOf(p, p.id), wear: this.wearOf(p.id) })),
      viewmodelEnvironment(this.rs.renderer),
    );
    this.hud.patch({ center: null, intro: { t: now, team, players: row.map((p) => ({ id: p.id, name: p.name, bot: p.bot, me: p.id === this.you, rank: p.rank, frame: p.fr, who: this.personOf(p.id)!, badge: readBadge(p) })) } });
  }
  hideIntro() {
    if (!this.hud.get().intro) return;
    this.mvpStage?.hide();
    audio.music.sceneStop(3, 'entrance');
    this.hud.patch({ intro: null });
  }

  private drawMvp(dt: number, now: number) {
    const intro = this.hud.get().intro;
    if (intro) {
      // Die Zeit läuft erst ab dem ersten fertigen Bild (Figuren aufbauen dauert auf schwachen Rechnern)
      if (!this.introDrawn) {
        if (!document.getElementById('intro-slot')) return;
        this.introDrawn = true;
        this.drawStage(0, 'intro-slot', 0.01);
        this.hud.patch({ intro: { ...intro, t: performance.now() / 1000 } });
        return;
      }
      if (now > intro.t + INTRO_SHOW) return this.hideIntro();
      this.drawStage(dt, 'intro-slot', Math.max(0.01, Math.min((now - intro.t) / 0.35, (intro.t + INTRO_SHOW - now) / 0.35)));
      return;
    }
    const m = this.hud.get().mvp;
    if (m && now > m.t + MVP_SHOW) return this.hideMvp();
    if (m && now >= m.t) this.drawStage(dt, 'mvp-slot', (now - m.t) / 0.25);
  }

  /** Kleine Szene genau in das Bildfeld der Einblendung zeichnen */
  private drawStage(dt: number, slotId: string, fade: number) {
    const slot = document.getElementById(slotId);
    if (!slot) return;
    const a = slot.getBoundingClientRect(),
      c = this.canvas.getBoundingClientRect();
    this.mvpStage!.render(dt, { x: a.left - c.left, y: a.top - c.top, w: a.width, h: a.height }, fade);
  }

  private pushChat(c: { from?: string; text: string; team?: boolean; at?: string; kind: 'info' | 'warn' | 'round' | 'chat' }) {
    const now = performance.now() / 1000;
    this.hud.patch({ chat: [...this.hud.get().chat.slice(-30), { id: ++this.chatId, ...c, t: now }] });
  }

  // ------------------------------------------------------------------ UI-Aktionen

  private onUi(a: UiAction) {
    // In einer Aufzeichnung gibt es nichts zu kaufen, zu sagen oder abzustimmen
    if (this.conn.replay && a !== 'scoreboardDown' && a !== 'scoreboardUp' && a !== 'debug') return;
    const h = this.hud.get();
    if (this.hubPlay && this.hubUi(a, h)) return;
    switch (a) {
      case 'buy': {
        if (!h.round?.canBuy) {
          audio.uiClick('error');
          this.pushChat({ text: 'Kaufen ist hier oder jetzt nicht möglich', kind: 'warn' });
          return;
        }
        this.hideIntro();
        this.hud.set({ buyOpen: !h.buyOpen });
        if (!h.buyOpen) this.input.unlock();
        break;
      }
      case 'scoreboardDown':
        this.hud.set({ showScoreboard: true });
        break;
      case 'scoreboardUp':
        this.hud.set({ showScoreboard: false });
        break;
      case 'voiceDown':
        if (!this.voice) {
          if (this.conn.kind !== 'online') this.pushChat({ text: 'Sprachchat gibt es nur in Online-Matches', kind: 'warn' });
        } else if (this.s.voiceMode === 'off') this.pushChat({ text: 'Sprachchat ist in den Einstellungen ausgeschaltet', kind: 'warn' });
        else this.voice.setPtt(true);
        break;
      case 'voiceUp':
        this.voice?.setPtt(false);
        break;
      case 'chat':
      case 'teamChat':
        if (this.s.textChat === 'off') {
          this.pushChat({ text: 'Textchat ist in den Einstellungen ausgeschaltet', kind: 'warn' });
          break;
        }
        this.hud.set({ chatOpen: a === 'chat' ? 'all' : 'team' });
        this.input.suspended = true;
        this.input.unlock();
        break;
      case 'quickBuy':
        this.quickBuy();
        break;
      case 'radio':
        if (h.radioMenu) this.closeRadio();
        else this.openRadio();
        break;
      case 'voteYes':
      case 'voteNo':
        if (a === 'voteYes' && this.shiftInfo?.ready && !h.vote?.can) this.shiftReady();
        else this.castVote(a === 'voteYes');
        break;
      case 'nadeMenu':
        this.hud.set({ nadeMenu: true });
        this.input.unlock();
        break;
      case 'nadeBack':
        audio.uiClick(this.nades?.back() ? 'click' : 'error');
        break;
      case 'nadeLine':
        this.nades?.toggleLine();
        audio.uiClick('click');
        break;
      case 'nadeClear':
        this.clearNades();
        break;
      case 'nadeSave':
        audio.uiClick(this.nades?.save(performance.now() / 1000) ? 'click' : 'error');
        break;
      case 'debug':
        this.hud.set({ debug: !h.debug });
        break;
      case 'escape':
        if (h.chatOpen) this.closeChat();
        else if (h.buyOpen) this.closeBuy();
        else if (h.nadeMenu) this.closeNades();
        else if (h.radioMenu) this.closeRadio();
        break;
    }
  }

  // ------------------------------------------------------------------ Basis

  private ownFeet = new THREE.Vector3();
  private useHeld = false;

  private openHub(map: MapDef) {
    this.people?.dispose();
    this.people = null;
    this.hubPlay = map.hub && this.world ? new HubPlay(map, this.world) : null;
    this.input.onWheel = this.hubPlay ? (d) => this.hubPlay?.zoom(d) : null;
    this.input.loose = !!this.hubPlay;
    this.hud.set({ hub: this.hubPlay?.view ?? null });
    if (!this.hubPlay) return;
    const bar = map.hub!.pieces.find((p) => p.kind === 'bar')!;
    audio.music.go('island', { pos: { ...bar.pos, y: bar.pos.y + 2.4 }, near: 6, far: 34 });
    this.hubPlay.onStation = (s) => {
      audio.uiClick('ready');
      this.opts.onStation?.(s);
    };
    this.hubPlay.onBest = () => audio.uiClick('buy');
    const people = (this.people = new HubPeople(map.hub!.folk, (m, x, y, z) => this.lodFor(m, x, y, z), (x, y, z) => this.freeTo(x, y, z)));
    people.offers(this.folkJobs);
    this.scene.add(people.group);
    // Von sich aus grüßt nur, wer niemandem ins Wort fällt
    people.onHello = (who) => void (!speaking() && !this.hubPlay?.view.open && greet(who));
    this.hubPlay.folk = (p, busy) => people.near(p, this.input.yaw, busy);
    this.hubPlay.onTalk = (who) => this.hubTalk(who);
    // Der Klick auf „Enter the Island“ gilt noch: Die Maus gehört gleich dem Spiel, außer etwas liegt darüber
    if (this.covered) this.hubPanel(true);
    else void this.input.lock();
  }

  private hubTick(keys: number, now: number) {
    const hub = this.hubPlay!;
    // Zurück aus einem Match: weiter vor dem Tor, durch das man gegangen ist
    if (this.opts.hubStart && this.pred!.alive) {
      this.conn.hub?.({ to: this.opts.hubStart });
      this.opts.hubStart = undefined;
    }
    if (this.pred!.alive) hub.walk(this.pred!.move.pos, this.pred!.move.onGround, now);
    const use = (keys & BTN.USE) !== 0;
    if (use && !this.useHeld) hub.use();
    this.useHeld = use;
  }

  /** Oberfläche der Basis: eigene Karte, Gesten statt Funk, kein Kaufen; false = wie im Match */
  private hubUi(a: UiAction, h: HudState): boolean {
    switch (a) {
      case 'map':
        this.hubMap(!h.menuOpen);
        return true;
      case 'radio':
        this.emotes(!h.hub?.emotes);
        return true;
      case 'escape':
        if (h.chatOpen) this.closeChat();
        else if (h.hub?.emotes) this.emotes(false);
        else if (h.menuOpen) this.hubMap(false);
        return true;
      case 'teamChat':
        this.onUi('chat');
        return true;
      case 'chat':
      case 'debug':
      case 'scoreboardDown':
      case 'scoreboardUp':
        return false;
    }
    return true;
  }

  /** Karte mit Schnellwahl öffnen oder schließen */
  hubMap(open: boolean) {
    this.emotes(false);
    this.hud.set({ menuOpen: open });
    if (open) this.input.unlock();
    else void this.input.lock();
  }

  /** Ein Bildschirm liegt über der Basis (Station, Einstellungen …) */
  hubPanel(open: boolean) {
    this.covered = open;
    if (!this.hubPlay || this.hubPlay.view.open === open) return;
    this.hubPlay.open(open);
    if (this.people) this.people.talk = null;
    this.input.onDigit = null;
    this.input.suspended = open;
    this.hud.set({ hub: this.hubPlay.view, ...(open && { menuOpen: false }) });
    if (open) this.input.unlock();
    else void this.input.lock();
  }

  private folkJobs: string[] = [];
  /** Wer gerade einen neuen Auftrag für einen hat (Zeichen über dem Kopf) */
  offers(ids: string[]) {
    this.folkJobs = ids;
    this.people?.offers(ids);
  }
  /** Gespräch mit einer Person beginnen; null beendet es */
  hubTalk(who: string | null) {
    const hub = this.hubPlay;
    if (!hub || !this.people || hub.view.talk === who) return;
    if (who) {
      hub.talk(who);
      if (speaking()?.who !== who) greet(who);
      this.input.unlock();
    } else {
      hub.open(false);
      hush();
      void this.input.lock();
    }
    this.people.talk = who;
    this.input.onDigit = null;
    this.input.suspended = !!who;
    this.hud.set({ hub: hub.view });
  }
  /** Antwort mit einer Geste, z. B. wenn man einen Auftrag annimmt */
  folkEmote(who: string, id: EmoteId) {
    this.people?.emote(who, id);
  }
  private talkT = 0;
  private talkAt: { pos: THREE.Vector3; look: THREE.Vector3 } | null = null;
  /** Gespräch: die Kamera fährt von der Schulter vor das Gesicht des Gegenübers und wieder zurück */
  private talkCam(dt: number) {
    const shot = this.people?.shot(this.camera.aspect) ?? null;
    this.talkT = Math.min(1, Math.max(0, this.talkT + (shot ? dt : -dt) * 2.4));
    if (shot) this.talkAt = shot;
    if (!this.talkT || !this.talkAt) return;
    const k = this.talkT * this.talkT * (3 - 2 * this.talkT);
    _talk.lookAt(this.talkAt.pos, this.talkAt.look, UP);
    this.camera.position.lerp(this.talkAt.pos, k);
    this.camera.quaternion.slerp(_talkQ.setFromRotationMatrix(_talk), k);
  }

  /** Schnellreise von der Karte aus */
  travel(id: string) {
    this.conn.hub?.({ to: id });
    this.hubMap(false);
  }

  emotes(on: boolean) {
    if (!this.hubPlay || this.hubPlay.view.emotes === on) return;
    this.hubPlay.emotes(on);
    this.input.onDigit = on ? (n) => this.emote(emoteAt(n)) : null;
    this.hud.set({ hub: this.hubPlay.view });
  }
  emote(id: EmoteId | undefined) {
    if (!id) return;
    this.conn.hub?.({ emote: id });
    this.emotes(false);
  }

  private modelOf(id: number) {
    return (id === this.you ? this.ownBody : this.remotes.get(id))?.model ?? null;
  }

  private voteTimer: ReturnType<typeof setTimeout> | undefined;
  private onVote(v: VoteState) {
    const old = this.hud.get().vote;
    if (!old || old.result) audio.uiClick('ready');
    clearTimeout(this.voteTimer);
    if (v.result) this.voteTimer = setTimeout(() => this.hud.set({ vote: null }), 3000);
    this.hud.set({ vote: v });
  }
  castVote(yes: boolean) {
    if (this.hud.get().vote?.can) this.conn.castVote?.(yes);
  }

  /** Funkmenü: Laufen und Zielen gehen weiter, nur die Zifferntasten wählen jetzt eine Ansage */
  private openRadio() {
    const h = this.hud.get();
    const list = this.info ? orderMenu(this.info.mode) : [];
    if (!list.length || !h.alive || h.zclass) {
      audio.uiClick('error');
      this.pushChat({ text: list.length ? 'Funken geht nur, solange du lebst' : 'Hier gibt es kein Team zum Anfunken', kind: 'warn' });
      return;
    }
    this.hud.set({ radioMenu: list });
    this.input.onDigit = (n) => this.order(n === 0 ? 9 : n - 1);
    clearTimeout(this.radioTimer);
    this.radioTimer = window.setTimeout(() => this.closeRadio(), 7000);
  }
  closeRadio() {
    clearTimeout(this.radioTimer);
    this.input.onDigit = null;
    if (this.hud.get().radioMenu) this.hud.set({ radioMenu: null });
  }
  private radioTimer = 0;
  private orderTimes: number[] = [];
  private order(i: number) {
    const id = this.hud.get().radioMenu?.[i];
    if (!id) return;
    this.closeRadio();
    // gleiche Regel wie im Server – so kommt der Hinweis sofort und auch im Freunde-Spiel an
    const now = performance.now() / 1000;
    this.orderTimes = this.orderTimes.filter((t) => now - t < ORDER_LIMIT.window);
    if (this.orderTimes.length >= ORDER_LIMIT.burst || now - (this.orderTimes.at(-1) ?? -99) < ORDER_LIMIT.gap) {
      this.pushChat({ text: 'Funk: kurz warten', kind: 'warn' });
      return;
    }
    this.orderTimes.push(now);
    this.conn.order(id);
  }

  closeBuy() {
    this.hud.set({ buyOpen: false });
    void this.input.lock();
  }
  // Granatenübung
  nadeGo(id: string) {
    audio.uiClick(this.nades?.go(id) ? 'click' : 'error');
    this.closeNades();
  }
  /** Knöpfe der Liste: teilen, übernehmen, löschen, umbenennen */
  nadeShare(id: string) {
    audio.uiClick(this.nades?.share(id, performance.now() / 1000) ? 'click' : 'error');
  }
  nadeKeep(id: string) {
    audio.uiClick(this.nades?.keep(id) ? 'click' : 'error');
  }
  nadeRemove(id: string) {
    this.nades?.remove(id);
    audio.uiClick('click');
  }
  nadeRename(id: string, name: string) {
    this.nades?.rename(id, name);
  }
  closeNades() {
    this.hud.set({ nadeMenu: false });
    void this.input.lock();
  }
  private clearNades() {
    this.nades?.clear();
    this.flashUntil = 0;
    this.effects?.clearDecals();
    audio.uiClick('click');
  }
  closeChat() {
    this.hud.set({ chatOpen: null });
    this.input.suspended = false;
    void this.input.lock();
  }
  /** Melden ist nur online möglich (Offline/Freunde-Spiel: kein Server, der speichert) */
  get canReport() {
    return this.conn.kind === 'online' && typeof this.conn.report === 'function';
  }
  report(target: number, reason: ReportReasonId) {
    this.conn.report?.(target, reason);
  }

  sendChat(text: string, team: boolean) {
    if (text.trim()) this.conn.chat(text, team);
    this.closeChat();
  }
  buy(item: string) {
    this.conn.buy(item);
  }
  /** in dieser Runde Gekauftes zurückgeben */
  refund(item: string) {
    this.conn.buy(`-${item}`);
  }
  /** Waffe für Mitspieler kaufen und hinlegen */
  gift(item: string) {
    this.conn.buy(`>${item}`);
  }
  quickBuy() {
    const L = this.s.loadout;
    const t = (this.team === 2 ? 2 : 1) as 1 | 2;
    const pistol = L.pistol[t] !== DEFAULT_PISTOL[t] ? L.pistol[t] : '';
    const items = [L.armor === 'helmet' ? 'helmet' : L.armor === 'kevlar' ? 'kevlar' : '', L.primary[t], pistol, ...L.grenades, t === 2 && L.defuser ? 'defuser' : ''].filter(Boolean);
    for (const i of items) this.conn.buy(i);
  }
  chooseTeam(t: Team) {
    this.conn.team(t);
  }
  resume() {
    this.hud.set({ menuOpen: false });
    void this.input.lock();
  }

  // ------------------------------------------------------------------ Leistungstest

  private benchFrame(dt: number) {
    const b = this.bench!;
    if (b.phase === 'done') return;
    const pose = b.pose(dt);
    this.camera.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
    this.camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
    if (this.vm) this.vm.scene.visible = false;
    if ((b.phase as string) === 'done') {
      const r: BenchResult = b.result({
        map: this.benchMapId,
        gpu: this.rs.gpu,
        viewport: `${this.canvas.clientWidth}×${this.canvas.clientHeight} @${window.devicePixelRatio || 1}x`,
        profile: this.s.profile,
        hz: refreshMeter.hz,
        load: loadStats(this.loadMs, performance.getEntriesByType('resource') as PerformanceResourceTiming[]),
      });
      try {
        const key = 'strike.bench.v1';
        const prev = JSON.parse(localStorage.getItem(key) ?? '[]') as BenchResult[];
        localStorage.setItem(key, JSON.stringify([r, ...prev].slice(0, 10)));
      } catch {
        /* Speicher voll/gesperrt – Ergebnis wird trotzdem angezeigt */
      }
      this.hud.patch({ bench: { progress: 1, phase: 'done', result: r } });
      this.input.unlock?.();
    } else if (Math.floor(b.progress() * 100) !== Math.floor((this.hud.get().bench?.progress ?? 0) * 100) || this.hud.get().bench?.phase !== b.phase) {
      this.hud.patch({ bench: { progress: b.progress(), phase: b.phase, result: null } });
    }
  }

  // ------------------------------------------------------------------ Frame

  /** Tag und Nacht auf der Insel (nur dort) */
  private islandDay: IslandDay | null = null;
  readonly dayClock = islandClock;
  /** Licht an der Kamera, geglättet; `exposure` = Anpassung der Augen */
  private eyeLight = { up: new THREE.Color(), down: new THREE.Color(), level: 1, sun: 1, dim: 1, exposure: 1, fresh: true };

  /** Licht der Umgebung auf Waffe und Arme übertragen und die Helligkeit langsam anpassen (dunkle Räume heller) */
  private updateEyeLight(dt: number) {
    // Insel ohne Waffe in der Hand: nur die Tageszeit zählt, bis das Lichtraster da ist
    const gi = this.mapR?.gi;
    if (!gi || !this.world || !this.vm) return;
    const p = this.camera.position,
      L = this.eyeLight,
      s = this.mapR!.sunDirection;
    const k = L.fresh ? 1 : 1 - Math.exp(-dt * 9);
    // ausgeschaltetes Licht: Waffe und Arme so dunkel wie der Raum um sie herum
    const black = this.mapR!.curfew?.blackout;
    const dim = black?.level ? black.at(p, this.torchOn) : this.mapR!.darks?.active ? this.mapR!.darks.at(p) : 1;
    L.up.lerp(gi.at(p, [0, 1, 0], _giA), k);
    L.down.lerp(gi.at(p, [0, -1, 0], _giA), k);
    const lum = L.dim * (L.up.r * 0.2126 + L.up.g * 0.7152 + L.up.b * 0.0722 + L.down.r * 0.2126 + L.down.g * 0.7152 + L.down.b * 0.0722) / 2;
    L.level = lum / gi.open;
    const lit = this.world.lineOfSight(p, { x: p.x + s.x * 70, y: p.y + s.y * 70, z: p.z + s.z * 70 });
    L.sun += ((lit ? 1 : 0) - L.sun) * k;
    this.vm.setLight(L.up, L.down, L.level, L.sun);
    L.dim += (dim - L.dim) * k;
    this.vm.dim(L.dim);
    // Augen: folgen der Helligkeit nur zum Teil, sonst sähen Räume aus wie draußen
    const sun = this.mapR!.sun,
      direct = sun ? sun.intensity * (sun.color.r * 0.2126 + sun.color.g * 0.7152 + sun.color.b * 0.0722) * EYE.sun : 0;
    const seen = (lum + direct * L.sun) / (gi.open + direct);
    // ohne Strom rechnet der Durchgang in blackoutPass.ts mit festen Werten: Die Augen bleiben auf 1
    const target = black?.level ? 1 : Math.min(EYE.max, Math.max(EYE.min, Math.pow(Math.max(0.02, seen), -EYE.power)) * (this.mapR!.theme.night ? EYE.night : 1)) * (this.islandDay?.exposure ?? 1);
    L.exposure += (target - L.exposure) * (L.fresh ? 1 : 1 - Math.exp(-dt * (target > L.exposure ? 1.6 : 3.2)));
    this.rs.renderer.toneMappingExposure = L.exposure;
    L.fresh = false;
  }

  // ------------------------------------------------------------------ LAST SHIFT

  private shift: ShiftFx | null = null;
  /** Sturmwarnung „Stromausfall“: nur Lampen, Blitze und was von selbst leuchtet */
  private readonly outage = new Blackout();
  private outageAt = -1;
  private readonly rotor: Emitter = { kind: 'rotor', pos: { x: 0, y: 0, z: 0 }, radius: EMITTER_RADIUS.rotor, gain: 1.5, seed: 0.5, moving: true, off: true, ref: 14 };
  private get shiftInfo() {
    return this.lastSnap?.r.sf;
  }
  get rig() {
    return this.map?.rig;
  }
  shiftPick(i: number) {
    if (!this.conn.shift?.({ pick: i })) audio.uiClick('error');
  }
  shiftVote(v: 0 | 1) {
    audio.uiClick(this.conn.shift?.({ vote: v }) ? 'click' : 'error');
  }
  private shiftReady() {
    audio.uiClick(this.conn.shift?.({ ready: true }) ? 'ready' : 'error');
  }
  /** Solange in der Pause etwas zu wählen ist, gehören die Zifferntasten den Karten */
  private shiftDigit = (n: number) => {
    const sf = this.shiftInfo;
    if (sf?.offer && sf.offer.i < 0) this.shiftPick(n - 1);
    else if (n === 1 || n === 2) this.shiftVote((n - 1) as 0 | 1);
  };
  private shiftSeen = { st: '', wave: 0, boss: false, task: -1, state: 0 };
  /** Abschnitt, Einsatz und eigener Zustand: Überschriften und Klangzeichen bei jedem Wechsel */
  private watchShift(sf: ShiftInfo) {
    const old = this.shiftSeen,
      now = performance.now() / 1000,
      say = (text: string, sub: string | undefined, color: string) => this.hud.patch({ center: { text, sub, t: now, color } }),
      state = sf.crew.find((c) => c[0] === this.you)?.[1] ?? 0,
      task = sf.task?.[0] ?? -1;
    if (sf.st !== old.st || sf.wave !== old.wave) {
      const storm = sf.storm && STORMS[sf.storm];
      if (sf.st === 'prep') {
        audio.shiftCue('cards');
        say('Last Shift', 'Haltet zehn Wellen durch, dann holt euch der Hubschrauber', '#ffd166');
      } else if (sf.st === 'wave') {
        audio.shiftCue('horn');
        // Wer mitten in der Pause weiterläuft, hört auch, wie das Meer steigt
        const flood = SEA_AT[sf.wave] > CELLAR_SHUT - 0.8 && SEA_AT[sf.wave - 1] <= CELLAR_SHUT - 0.8;
        say(`Wave ${sf.wave}`, storm ? `${storm.name}: ${storm.text}` : flood ? 'Das Kellerdeck läuft voll' : sf.wave === 1 ? 'Sie kommen über die Reling' : undefined, storm ? '#ff7a5c' : '#ffffff');
      } else if (sf.st === 'boss') {
        audio.shiftCue('boss');
        audio.music.sceneStart('boss');
        say(sf.wave === 5 ? 'The Foreman' : 'The Deep', sf.wave === 5 ? 'Weich dem roten Streifen aus. Rennt er gegen eine Wand, trifft jeder Schuss härter' : 'Schieß auf die Fangarme, am besten wenn sie auf dem Deck liegen', '#ff5a4d');
      } else if (sf.st === 'rest') {
        audio.music.sceneStop(4, 'boss');
        audio.shiftCue('clear');
        audio.shiftCue('cards');
      } else if (sf.st === 'evac') {
        audio.shiftCue('boss');
        say('She’s going down', 'Lauft zum Hubschrauberdeck. Nur wer dort steht, wird gerettet', '#ffd166');
      }
    }
    if (task >= 0 && task !== old.task) audio.shiftCue('task');
    if (state === 0 && old.state > 0) audio.shiftCue('raise');
    this.shiftSeen = { st: sf.st, wave: sf.wave, boss: !!sf.boss, task, state };
    const h = this.hud.get(),
      choose = (sf.st === 'rest' || sf.st === 'prep') && ((sf.offer && sf.offer.i < 0) || (sf.vote && sf.vote.mine < 0)) && !h.buyOpen && !h.radioMenu && h.chatOpen === null;
    if (choose) this.input.onDigit = this.shiftDigit;
    else if (this.input.onDigit === this.shiftDigit) this.input.onDigit = null;
  }
  /** Was E hier bewirkt */
  private shiftHint(): string | null {
    const near = this.shiftInfo?.near;
    if (near === undefined) return null;
    if (near >= 200) return `${this.name(near - 200)} aufhelfen (halten)`;
    if (near === 100) return `${this.map!.rig!.tasks[this.shiftInfo!.task?.[0] ?? 0].name} (halten)`;
    return this.map!.rig!.lockers[near]?.kind === 'med' ? 'Wunden versorgen' : 'Munition auffüllen';
  }

  /** Brennen, Lähmung, Zündung und Staub der Horde */
  private npcState(model: CharacterModel, s: NpcSnap, dt: number) {
    const f = s[8] ?? 0,
      at = model.root.position,
      h = model.scale,
      fx = this.effects!;
    if (s[1] === 3 || s[1] === 4) model.swell(f & NF.FUSE ? 1 : s[1] === 3 && s[6] === 1 ? 0.6 : 0);
    if (s[6] === 2 || !f || at.distanceTo(this.camera.position) > 45) return;
    if (f & NF.BURN && Math.random() < dt * 34)
      fx.puff({ x: at.x + (Math.random() - 0.5) * 0.4, y: at.y + 0.3 + Math.random() * 1.2 * h, z: at.z + (Math.random() - 0.5) * 0.4 }, { color: Math.random() < 0.4 ? 0xffc46a : 0xff6a1c, size: 0.34 * h, life: 0.42, alpha: 0.7, rise: 1.7, spread: 0.25, gravity: -1.4, glow: true });
    if (f & NF.STUN && Math.random() < dt * 14) fx.sparksAt({ x: at.x + (Math.random() - 0.5) * 0.5, y: at.y + (0.7 + Math.random()) * h, z: at.z + (Math.random() - 0.5) * 0.5 }, 2, 0, 2, 0);
    if (f & NF.CHARGE && Math.random() < dt * 40) fx.puff({ x: at.x, y: at.y + 0.2, z: at.z }, { color: 0xaeb8bc, size: 0.9, life: 0.7, alpha: 0.35, rise: 0.7, spread: 1.3 });
  }

  private onShiftFx(e: Extract<SimEvent, { e: 'fx' }>) {
    const at = { x: e.a[0], y: e.a[1], z: e.a[2] },
      eye = this.camera.position,
      d = Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z);
    this.shift?.event(e.k, e.a, e.b, e.r ?? 1, eye);
    const jolt = (reach: number, k: number) => (this.shake = Math.min(2, Math.max(this.shake, k * Math.max(0, 1 - d / reach))));
    if (e.k === 'slam') jolt(26, 1.6);
    else if (e.k === 'blast') jolt(14, 1);
    else if (e.k === 'bolt') jolt(24, 1.3);
    else if (e.k === 'sever') jolt(30, 1);
    else if (e.k === 'roar') jolt(e.r && e.r >= 1 ? 40 : 90, 0.9);
    if (e.k === 'up') {
      if (e.p === this.you) audio.shiftCue('pick', Math.max(0, Math.min(2, Math.round(e.r ?? 0))));
    } else audio.shift(e.k, at, e.p === this.you);
  }

  private updateShift(dt: number, now: number) {
    const fx = this.shift;
    if (!fx || !this.world) return;
    const info = this.shiftInfo;
    if (info && !this.hud.get().result) this.watchShift(info);
    const
      eye = this.camera.position;
    let boss: THREE.Vector3 | null = null;
    for (const n of this.npcs.values()) if (n.buf.at(-1)?.s[1] === 5) boss = n.model.root.position;
    const drone = !!info?.up.some(([i]) => UPGRADES[i]?.id === 'drone') && this.viewId === null && !!this.pred?.alive;
    fx.update(dt, now, this.curfewTick(), { eye, yaw: this.input.yaw, drone }, boss, info?.st === 'end');
    this.rotor.off = !fx.heliAt;
    if (fx.heliAt) Object.assign(this.rotor.pos, { x: fx.heliAt.x, y: fx.heliAt.y, z: fx.heliAt.z });
    // Sturmwarnung „Stromausfall“
    const off = info?.storm === 'dark' && (info.st === 'wave' || info.st === 'boss');
    if (off && this.outageAt < 0) this.outageAt = now;
    else if (!off) this.outageAt = -1;
    const b = this.outage,
      want = off ? blackoutLevel(now - this.outageAt) : 0;
    b.level = want > 0 ? Math.max(0.02, want * (1 - Math.min(0.85, FLASH.w))) : 0;
    if (b.level) {
      this.torches.length = 0;
      this.collectTorches(this.torches, true);
      b.cones = [];
      torchCones(b.cones, this.torches, eye, (p) => this.world!.lineOfSight(eye, p));
      b.spots = this.effects!.brightSpots();
    }
  }

  // ------------------------------------------------------------------ CURFEW

  /** Sitzt jemand im letzten Zug? */
  private riding(id: number) {
    return !!this.lastSnap?.cf?.p?.includes(id);
  }
  /** Auge auf dem eigenen Platz im Zug, sonst null */
  private seatEye(now: number): THREE.Vector3 | null {
    const cf = this.lastSnap?.cf,
      def = this.map?.curfew;
    if (!def || !cf?.p || !this.lastSnap?.me?.ride) return null;
    const k = cf.p.indexOf(this.you),
      x = trainX(def, cf.z, this.renderTick(now * 1000));
    if (k < 0 || x === null) return null;
    const p = seatPos(def, k, x);
    return new THREE.Vector3(p.x, p.y + eyeHeight(0), p.z);
  }
  /** Taschenlampe dessen, durch dessen Augen man schaut */
  private get torchOn() {
    const id = this.viewId ?? (this.pred?.alive ? this.you : null);
    return id !== null && ((this.lastSnap?.pl.find((p) => p[0] === id)?.[7] ?? 0) & PF.LIGHT) !== 0;
  }
  private readonly torches: Torch[] = [];
  /** Alle Taschenlampen im Bild; `all` = jeder hat eine an (Bohrinsel ohne Strom) */
  private collectTorches(T: Torch[], all: boolean) {
    const world = this.world!,
      cam = this.camera;
    const lamp = (x: number, y: number, z: number, yaw: number, pitch: number, own: boolean) => {
      const cp = Math.cos(pitch);
      const h = own ? null : world.raycast({ x, y, z }, { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }, BLACKOUT.reach);
      T.push({ p: { x, y, z }, yaw, pitch, own, wall: h ? h.t : BLACKOUT.reach });
    };
    if (all ? this.viewId !== null || this.pred?.alive : this.torchOn) {
      // unter dem Lauf, ein Stück rechts der Augen: So wirft Deckung sichtbare Kanten
      const p = _nade.set(0.16, -0.14, -0.1).applyQuaternion(cam.quaternion).add(cam.position);
      cam.getWorldDirection(tmpV);
      lamp(p.x, p.y, p.z, Math.atan2(-tmpV.x, -tmpV.z), Math.asin(Math.max(-1, Math.min(1, tmpV.y))), true);
    }
    for (const r of this.remotes.values()) {
      const l = r.last;
      if (!l || r.id === this.viewId || !(l[7] & PF.ALIVE) || !(all || l[7] & PF.LIGHT) || !r.model?.root.visible) continue;
      const s = Math.sin(l[4]),
        c = Math.cos(l[4]);
      lamp(l[1] + c * 0.14 - s * 0.42, l[2] + eyeHeight(l[6]) - 0.2, l[3] - s * 0.14 - c * 0.42, l[4], l[5], false);
    }
  }

  /** Behälter, Zug, Dunkelheit und alle Taschenlampen */
  private updateCurfew(dt: number, now: number) {
    const fx = this.mapR?.curfew;
    if (!fx || !this.world) return;
    const cam = this.camera,
      eye = cam.position,
      T = this.torches;
    T.length = 0;
    if (fx.blackout.level > 0) this.collectTorches(T, false);
    // Nachtwächter und Träger des Nachtauges leuchten, Thermit sprüht
    const lights = fx.blackout.level > 0 ? this.effects!.brightSpots() : [];
    if (fx.blackout.level > 0) {
      const boss = this.curfewBoss();
      if (boss) lights.push({ p: { x: boss.x, y: boss.y - 0.6, z: boss.z }, r: 3, c: [0.5, 0.16, 0.85] });
      const eyeAt = this.remotes.get(this.lastSnap?.cf?.e ?? -1)?.model?.root;
      if (eyeAt?.visible) lights.push({ p: { x: eyeAt.position.x, y: eyeAt.position.y + 1.3, z: eyeAt.position.z }, r: 2, c: [0.75, 0.07, 0.2] });
    }
    for (const at of fx.acts.burning) if (Math.random() < dt * 40) this.effects!.chips(at, { n: 5, reach: 0.05, up: 2.2, speed: 4.2, size: 0.016, color: 0xffe0a0, life: 0.6, glow: true });
    const infected = (this.viewId === null ? this.zclass() : (this.remotes.get(this.viewId)?.last?.[10] ?? 0)) > 0;
    fx.update(dt, now, this.renderTick(now * 1000), eye, T, infected, lights, (p) => this.world!.lineOfSight(eye, p), this.pred!.alive && !!this.lastSnap?.me?.ride);
  }

  private curfewStage = -1;
  /** Überschrift zu Beginn jedes Abschnitts (nicht beim Einstieg mitten hinein) */
  private onCurfewStage(st: number) {
    const from = this.curfewStage,
      t = performance.now() / 1000;
    this.curfewStage = st;
    if (from !== st - 1) return;
    const say: Record<number, [string, string, string]> = {
      1: ['Break-In', 'Holt Beute aus Crates und Safes. Bohren ist laut.', '#ffffff'],
      2: ['Blackout', 'Die Vaults sind offen. Sie laufen dem Lärm nach.', '#ff7a5c'],
      3: ['Last Train', `${this.lastSnap?.r.cf?.seats ?? CURFEW.seats} Plätze. Wer nicht einsteigt, bleibt hier.`, '#ffd166'],
    };
    if (say[st]) this.hud.patch({ center: { text: say[st][0], sub: say[st][1], t, color: say[st][2] } });
  }

  private onCurfewPhase(phase: string, reason?: string) {
    const now = performance.now() / 1000;
    if (phase === 'freeze') {
      this.kills = 0;
      this.diedAt.clear();
      // Die Lage der Nacht steht erst im Snapshot, der gleich nach diesem Ereignis kommt
      queueMicrotask(() => {
        const n = NIGHTS[this.lastSnap?.cf?.n ?? 0];
        this.hud.patch({ loot: [], center: { text: n.id === 'clear' ? 'CURFEW' : n.name, sub: n.id === 'clear' ? 'Vier Trupps, ein Zug, sechs Plätze' : n.text, t: now + 0.5, color: n.color } });
      });
      audio.uiClick('round');
    } else if (phase === 'live') audio.uiClick('round');
    else if (phase === 'roundend') {
      const q = this.squadOf(this.you),
        win = this.lastSnap?.r.cf?.res?.win ?? -1;
      this.hud.patch({ center: { text: 'The train is gone', sub: reason, t: now, color: win >= 0 ? SQUADS[win].color : '#fff' }, buyOpen: false });
      audio.uiClick(win >= 0 && win === q ? 'win' : 'lose');
    }
  }

  /** Vorderseite des Behälters an dieser Stelle, in Höhe des Bohrers */
  private boxAt(p: Vec3): Vec3 | null {
    const b = this.map?.curfew?.boxes.find((c) => Math.hypot(c.pos.x - p.x, c.pos.z - p.z) < 0.3);
    if (!b) return null;
    const d = BOXES[b.kind].d / 2 + 0.05;
    return { x: p.x + Math.sin(b.yaw) * d, y: p.y, z: p.z + Math.cos(b.yaw) * d };
  }

  /** Ereignis der Nacht beginnt oder endet */
  private onCurfewAct(e: Extract<SimEvent, { e: 'act' }>, t: number) {
    if (e.k === 'tip' && e.q !== this.squadOf(this.you)) return;
    if (e.k === 'tip' && this.zclass()) return;
    const say: Partial<Record<string, [string, string, string]>> = {
      tip0: ['Inside Tip', 'In einem Behälter liegt etwas Legendary. Er ist markiert.', '#ffb02e'],
      drop0: ['Supply Drop', 'Eine Kapsel mit drei seltenen Stücken fällt. Jeder hat es gehört.', '#ff8a3c'],
      alarm0: ['Alarm Vault', `Ein Vault lässt sich ${CURFEW.alarm} Sekunden lang schon jetzt aufbohren.`, '#ff5d5d'],
      power0: ['Emergency Power', `${CURFEW.power.time} Sekunden Licht. Bohrer laufen doppelt so schnell.`, '#8fe0ff'],
      power2: ['Lights Out', 'Die Emergency Power ist aus.', '#ff7a5c'],
      guard0: ['The Watchman is awake', 'Er ist zäh und trägt drei wertvolle Stücke.', '#b06cff'],
    };
    const s = say[`${e.k}${e.s}`];
    if (!s) return;
    this.hud.patch({ center: { text: s[0], sub: s[1], t, color: s[2] } });
    if (e.s === 0) audio.curfewCue('act');
  }

  private perfects = 0;
  /** eigene perfekte Treffer seit dem Start: danach braucht man die Erklärung nicht mehr */
  perfectSeen = 0;
  private lastDrill = 0;
  get curfewDef() {
    return this.map?.curfew;
  }
  get eye(): Readonly<Vec3> {
    return this.camera.position;
  }
  playerName(id: number) {
    return id === this.you ? 'du' : this.name(id);
  }
  /** Zeit des Servers in Ticks, für Zeiger und Restzeiten von CURFEW. Ein Klick braucht die halbe Laufzeit bis dorthin. */
  curfewTick() {
    const now = performance.now();
    return this.conn.replay ? this.renderTick(now) : this.clock.serverTick(now) + (this.ping / 2000) * GAME.tickRate;
  }
  /** Gemeinsamer Stand des Modus aus dem letzten Snapshot */
  get curfewSnap() {
    return this.lastSnap?.cf;
  }
  /** Nachtwächter im Bild (Mitte des Körpers), solange er lebt */
  private xray: Xray | null = null;
  /** Orte aus `scan`, an denen gerade die echte Figur durchscheint (die Anzeige braucht dort keine Marke) */
  readonly shining = new Set<unknown>();
  private updateXray(dt: number) {
    const scan = this.lastSnap?.r.cf?.scan;
    this.shining.clear();
    if (!scan && !this.xray) return;
    const list: { mesh: THREE.SkinnedMesh; kind: XrayKind }[] = [];
    for (const at of scan ?? []) {
      if (at[3] >= 10) continue;
      let best = 2.5,
        hit: THREE.SkinnedMesh | null = null;
      const look = (m?: CharacterModel | null) => {
        const d = m?.root.visible && m.skin ? Math.hypot(m.root.position.x - at[0], m.root.position.y + 1.2 - at[1], m.root.position.z - at[2]) : 9;
        if (d < best) (best = d), (hit = m!.skin);
      };
      for (const r of this.remotes.values()) if (r.id !== this.you) look(r.model);
      for (const n of this.npcs.values()) look(n.model);
      if (!hit) continue;
      this.shining.add(at);
      list.push({ mesh: hit, kind: at[3] === 1 ? 'man' : 'infected' });
    }
    (this.xray ??= new Xray()).set(list, dt);
  }

  curfewBoss(): THREE.Vector3 | null {
    const id = this.lastSnap?.cf?.bo,
      n = id ? this.npcs.get(id) : undefined;
    return n ? tmpV.copy(n.model.root.position).setY(n.model.root.position.y + 2.1) : null;
  }

  /** Geräusche und Funken des Modus */
  private curfewSound(s: CurfewSound, p: Vec3, who?: number) {
    const own = who === this.you;
    if (own && s === 'perfect') this.perfects++, this.perfectSeen++;
    else if (own && (s === 'clank' || s === 'vault')) this.perfects = 0;
    // wer im Zug sitzt, hört ihn um sich herum statt draußen am Bahnsteig
    audio.curfew(s, p, own || (this.riding(this.you) && (s === 'horn' || s === 'leave')), Math.max(0, this.perfects - 1));
    if (s === 'perfect' || s === 'clank') {
      const b = this.boxAt(p);
      if (b) this.effects!.chips(b, s === 'perfect' ? { n: 16, reach: 0.08, up: 1.8, speed: 3.6, size: 0.014, color: 0xfff0b0, life: 0.55, glow: true } : { n: 10, reach: 0.06, up: 0.8, speed: 1.8, size: 0.02, color: 0x9aa4ab, life: 0.7 });
      if (own && s === 'clank') this.shake = Math.max(this.shake, 0.35);
    } else if (s === 'thud') {
      const d = Math.hypot(p.x - this.camera.position.x, p.z - this.camera.position.z);
      this.shake = Math.max(this.shake, 0.9 * Math.max(0, 1 - d / 45));
      this.effects!.chips({ x: p.x, y: p.y + 0.1, z: p.z }, { n: 40, reach: 0.9, up: 2.2, speed: 4.5, size: 0.035, color: 0x8a8f94, life: 1.1 });
    } else if (s === 'scream') {
      const d = Math.hypot(p.x - this.camera.position.x, p.z - this.camera.position.z);
      if (!own) this.shake = Math.max(this.shake, 0.5 * Math.max(0, 1 - d / CURFEW.scream.range));
    } else if (s === 'drill') {
      // Späne aus dem Bohrloch, zur Front des Behälters hin
      const b = this.boxAt(p);
      if (b) this.effects!.chips(b, { n: 5, reach: 0.05, up: 1.2, speed: 2.6, size: 0.012, color: 0xffc070, life: 0.45, glow: true });
    } else if (s === 'blackout') this.shake = Math.max(this.shake, 0.5);
  }

  private readonly coverPace = new CoverPace();
  /** Rechenzeiten des letzten Bildes (Leistungstest) */
  private work = { cpu: 0, sim: 0, draw: 0 };

  private frame(now: number) {
    const cap = this.s.fpsCap;
    if (cap > 0 && now - this.lastFrame < 1000 / cap - 0.6) return;
    const rawMs = now - this.lastFrame;
    const dtMs = Math.min(250, rawMs);
    this.lastFrame = now;
    const dt = dtMs / 1000;
    this.frameTimes.push(dtMs);
    if (this.bench) {
      const info = this.rs.renderer.info,
        w = this.work;
      const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
      this.bench.record(rawMs, info.render.calls, info.render.triangles, this.rs.scale, { ...w, gpu: this.rs.timer.ms, programs: info.programs?.length ?? 0, textures: info.memory.textures, geometries: info.memory.geometries, heap });
    }
    refreshMeter.note(rawMs);
    const t0 = performance.now();
    if (!this.map || !this.pred || !this.world || !this.mapR || !this.effects || !this.vm) {
      this.hud.flush();
      return;
    }
    // Eine Aufzeichnung wartet, bis der Ladebildschirm weg ist
    const rp = this.conn.replay;
    if (!rp || !this.hud.get().loading) this.conn.pump?.(dt);
    // Zeit im Bild: steht bei angehaltener Aufzeichnung, läuft in Zeitlupe langsamer
    const wdt = rp ? dt * rp.rate : dt;
    if (rp && !rp.rate) this.holdStill(now / 1000);
    const t1 = performance.now();
    // Ping alle 2 s
    if (now - this.pingSentAt > 2000) {
      this.pingSentAt = now;
      this.conn.ping(Math.round(this.ping));
    }
    // Feste Ticks für Eingabe/Vorhersage
    this.acc += dt;
    let ticks = 0;
    while (this.acc >= TICK_DT && ticks < 6) {
      this.acc -= TICK_DT;
      this.tick(now / 1000);
      ticks++;
    }
    if (ticks >= 6) this.acc = 0;
    const alpha = this.acc / TICK_DT;
    this.eagerShot(now / 1000);
    this.pred.decaySmoothing(dt);
    this.updateCamera(alpha, dt, now / 1000);
    this.updateEyeLight(dt);
    this.updateRemotes(now, wdt);
    this.input.seen = { back: 2 - alpha, view: this.renderTick(now) };
    this.loose.update(wdt);
    this.ground?.update(wdt, this.killcam ? this.killcamTick() : this.renderTick(now), !!this.killcam);
    this.updateWorldBits(dt, now / 1000);
    this.updateBombFrame(dt, now / 1000);
    this.nades && this.world && this.nades.frame({ pred: this.pred, world: this.world, yaw: this.input.yaw, pitch: this.input.pitch, camera: this.camera, time: now / 1000, w: this.canvas.clientWidth, h: this.canvas.clientHeight, show: !this.hud.get().loading });
    this.updateDebug(now / 1000);
    const refl = this.mapR.reflection,
      show = this.mapR.hub?.show;
    const t2 = performance.now();
    if (this.hud.get().loading ? this.coverPace.next(now, rawMs) : !this.resting || this.redraw-- > 0) this.rs.render(dt, dtMs, refl ? () => show?.reflect(this.rs.renderer, this.scene, this.camera) || refl.update(this.rs.renderer, this.scene, this.camera) : undefined, () => {
      if (this.mvpStage?.active) this.drawMvp(dt, now / 1000);
      else drawPlates(this.rs.renderer, this.camera);
    });
    this.updateXray(dt);
    this.xray?.draw(this.rs.renderer, this.camera);
    const t3 = performance.now();
    this.updateHud(now);
    this.work = { cpu: performance.now() - t0, sim: t1 - t0, draw: t3 - t2 };
  }

  private interpDelayTicks() {
    const every = this.conn.snapEvery ?? GAME.snapshotEvery;
    return this.conn.replay ? every * 2 : this.clock.delay(every);
  }

  private renderTick(now: number) {
    if (this.conn.replay) return this.conn.replay.tick - this.interpDelayTicks();
    return this.clock.view(now, this.conn.snapEvery ?? GAME.snapshotEvery);
  }

  private tick(nowSec: number) {
    const pred = this.pred!;
    const { buttons: keys, sw, click } = this.input.sampleButtons();
    const h = this.hud.get();
    // Basis: Es gibt keine Waffe; die Benutzen-Taste gehört den Stationen
    const buttons = this.hubPlay ? keys & (BTN.FORWARD | BTN.BACK | BTN.LEFT | BTN.RIGHT | BTN.CROUCH | BTN.WALK | BTN.JUMP) : keys;
    if (this.hubPlay && !h.loading) this.hubTick(keys, nowSec);
    const blocked = h.buyOpen || h.nadeMenu || h.chatOpen || !!h.result;
    const cmd: UserCmd = {
      seq: this.seq++,
      // Hinter dem Ladebildschirm zählt keine Taste: Niemand läuft blind los
      buttons: h.loading ? 0 : blocked ? buttons & (BTN.FORWARD | BTN.BACK | BTN.LEFT | BTN.RIGHT | BTN.CROUCH | BTN.WALK | BTN.JUMP) : buttons,
      yaw: ((this.input.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2),
      pitch: this.input.pitch,
      viewTick: !this.clock.ready ? 0 : Math.max(0, this.renderTick(performance.now())),
      sw,
    };
    // Klick zwischen zwei Ticks: Blickrichtung und Bild dieses Augenblicks mitschicken
    if (click && cmd.buttons & BTN.ATTACK && this.clock.ready) {
      cmd.click = [click.back, ((click.yaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2), click.pitch];
      cmd.viewTick = Math.max(0, click.view);
    }
    if (cmd.buttons & BTN.INSPECT && pred.alive) this.vm?.inspect();
    if (this.killcam && (pred.alive || (cmd.buttons & BTN.JUMP && nowSec - this.killcam.startedAt / 1000 > 0.4))) this.endKillcam();
    if (this.kcPending && (pred.alive || nowSec * 1000 >= this.kcPending.at)) {
      const k = this.kcPending;
      this.kcPending = null;
      if (!pred.alive) this.startKillcam(k);
    }
    this.spectateKeys(cmd.buttons, nowSec);
    const prevPos = { ...pred.move.pos };
    const wasGround = pred.move.onGround;
    const out = pred.step(cmd);
    if (this.tutorial && pred.alive) {
      const tu = this.tutorial;
      const before = tu.index;
      tu.sample({
        t: nowSec,
        yaw: this.input.yaw,
        pitch: this.input.pitch,
        x: pred.move.pos.x,
        z: pred.move.pos.z,
        onGround: pred.move.onGround,
        duck: pred.move.duck,
        speed: horizontalSpeed(pred.move),
        reloading: pred.gun.reloadEnd > 0,
        buyOpen: h.buyOpen,
        weapons: [1, 2, 3].map((k) => pred.gun.slots[k as 1 | 2 | 3]?.id).filter((x): x is string => !!x),
        grenades: pred.gun.grenades.length,
        walking: (cmd.buttons & BTN.WALK) !== 0,
      });
      this.tutorialChanged(before);
    }
    // Eigene Schritte/Sprünge lokal vorhersagen (sofortiges Audio-Feedback)
    if (pred.alive) {
      const moved = Math.hypot(pred.move.pos.x - prevPos.x, pred.move.pos.z - prevPos.z);
      const loud = pred.move.onGround && !(cmd.buttons & BTN.WALK) && pred.move.duck < 0.5;
      this.stepping = loud && horizontalSpeed(pred.move) > MOVEMENT.runSpeed * 0.55;
      if (loud) {
        this.stepAcc += moved;
        if (this.stepAcc > STRIDE) {
          this.stepAcc = 0;
          if (this.stepping) audio.footstep(pred.move.pos, this.surfaceAt(pred.move.pos), true);
        }
      }
      if (out.jumped) audio.jump(pred.move.pos, true, this.surfaceAt(pred.move.pos));
      if (out.landed > 3 && !wasGround) audio.land(pred.move.pos, true, out.landed > 8, this.surfaceAt(pred.move.pos));
      for (const ev of out.events) {
        const def = activeWeapon(pred.gun);
        if (ev === 'reload') {
          const held = activeHeld(pred.gun);
          const left = held?.mag ?? 0,
            spent = left > 0 ? Math.min(def.magSize - 1, magOf(pred.gun, def) - left) : def.magSize;
          audio.reload(def, null, spent, Math.min(spent, held?.reserve ?? spent), -1, pred.gun.mod?.reload);
        }
        if (ev === 'draw' || ev === 'reloadStop') audio.stopReload();
        if (ev === 'draw') audio.draw(null, def);
        if (ev === 'dry') {
          audio.dry(null);
          this.vm?.onDry();
        }
      }
      if (out.melee) {
        this.vm?.onMelee(out.melee.heavy);
        audio.gunshot(WEAPON_BY_ID.knife, null, true);
      }
      if (out.thrown) {
        this.vm?.onThrow();
        audio.throwNade(null);
      }
      for (const shot of out.shots) this.localShot(shot, nowSec);
    }
    // Senden: aktuelles + 2 vorige Kommandos (Redundanz gegen Paketverlust)
    this.sentCmds.push(cmd);
    if (this.sentCmds.length > 3) this.sentCmds.shift();
    this.conn.sendCmds(this.conn.kind === 'local' ? [cmd] : this.sentCmds);
    this.input.setCurrentSlot(pred.gun.active);
  }

  /** Wohin der nächste Schuss gegenüber der Bildmitte geht (Pixel): „Fadenkreuz folgt dem Rückstoß“ */
  aimShift(): [number, number] {
    const g = this.pred?.alive ? this.pred.gun : null;
    if (!g) return [0, 0];
    const f = this.canvas.clientHeight / 2 / Math.tan((this.camera.fov * DEG) / 2);
    return [Math.tan((g.recoilYaw - this.viewRecoil.yaw) * DEG) * f, -Math.tan((g.recoilPitch - this.viewRecoil.pitch) * DEG) * f];
  }

  /** Beim Klick schon gezeigter Schuss, dessen Rechnung noch auf den nächsten Tick wartet */
  private eager: { id: string; until: number } | null = null;

  /**
   * Klick zwischen zwei Ticks: Knall, Ruck und Mündungsfeuer beginnen sofort, nicht erst beim nächsten Tick (bis 15,6 ms
   * später). Nur wenn die Waffe sicher schießen wird; Treffer rechnen weiter Tick und Server.
   */
  private eagerShot(nowSec: number) {
    const pred = this.pred!,
      g = pred.gun;
    if (this.eager && nowSec >= this.eager.until) this.eager = null;
    if (this.eager || !this.input.clickPending || !pred.alive || !pred.canFire || g.attackHeld) return;
    const h = this.hud.get();
    if (h.buyOpen || h.chatOpen || h.result) return;
    const def = activeWeapon(g),
      held = activeHeld(g);
    if (def.category === 'knife' || def.category === 'grenade' || !held || held.mag <= 0 || g.reloadEnd > 0) return;
    if (g.time + TICK_DT < Math.max(g.nextFire, g.drawEnd)) return;
    this.eager = { id: def.id, until: nowSec + 0.05 };
    this.shotFeel(def, Math.floor(g.shotsFired), held.mag - 1);
  }

  /** Alles, was man vom eigenen Schuss sofort spürt */
  private shotFeel(def: WeaponDef, shot: number, left: number) {
    this.vm?.onShot(def, shot);
    audio.gunshot(def, null, true, left);
    if (def.category === 'knife' || def.category === 'grenade') return;
    const k = kickOf(def);
    this.jolt.pitch.hit(k.view);
    this.jolt.roll.hit(k.view * 0.8 * (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.6));
  }

  /** Mündung der eigenen (oder beobachteten) Waffe in der Welt; durchs Zielfernrohr knapp unter dem Auge */
  private ownMuzzle(eye: THREE.Vector3, dir: THREE.Vector3): THREE.Vector3 {
    return this.vm?.muzzleIn(this.camera, new THREE.Vector3()) ?? eye.clone().addScaledVector(dir, 1.2).add(new THREE.Vector3(0, -0.09, 0));
  }

  private localShot(shot: ReturnType<typeof shotDirections> extends never ? never : Parameters<typeof shotDirections>[0], nowSec: number) {
    const pred = this.pred!;
    const def: WeaponDef = shot.weapon;
    const eye = pred.shotEye(shot.back);
    // Knall und Ruck liefen beim Klick schon an (eagerShot)
    if (this.eager && this.eager.id === def.id && nowSec < this.eager.until) this.eager = null;
    else this.shotFeel(def, Math.max(0, Math.floor(pred.gun.shotsFired) - 1), activeHeld(pred.gun)?.mag ?? 9);
    if (def.category === 'knife' || def.category === 'grenade') return;
    const dirs = shotDirections(shot);
    const eyeV = new THREE.Vector3(eye.x, eye.y, eye.z);
    const first = new THREE.Vector3(dirs[0].x, dirs[0].y, dirs[0].z);
    const muzzle = this.ownMuzzle(eyeV, first);
    this.effects!.ownShot(muzzle, first, kickOf(def).flash);
    for (let i = 0; i < dirs.length; i++) {
      const d = dirs[i];
      // Scheiben hält keine Kugel auf (Riss und Bruch meldet der Server)
      let hit = this.world!.raycast(eye, d, def.range),
        from = 0;
      for (let k = 0; k < 4 && hit && hit.pane >= 0; k++) {
        from += hit.tExit + 0.01;
        hit = this.world!.raycast({ x: eye.x + d.x * from, y: eye.y + d.y * from, z: eye.z + d.z * from }, d, def.range - from);
      }
      const end = eyeV.clone().addScaledVector(new THREE.Vector3(d.x, d.y, d.z), hit ? from + hit.t : Math.min(def.range, 200));
      if (hit) {
        this.impactAt(end, new THREE.Vector3(hit.nx, hit.ny, hit.nz), hit.mat, nowSec);
        this.recentLocalImpacts.push({ p: end.clone(), t: nowSec });
      }
      if (i < 3) this.effects!.tracer(muzzle, end);
      if (this.hud.get().debug) this.localShotMarks.push({ from: eyeV.clone(), to: end, t: nowSec });
    }
    if (this.recentLocalImpacts.length > 64) this.recentLocalImpacts.splice(0, this.recentLocalImpacts.length - 64);
    const tr = this.hud.get().training;
    if (this.info?.mode === 'practice') this.hud.patch({ training: { ...tr, shots: tr.shots + 1 }, spray: (this.sprayBook ??= new SprayBook(localStorage)).shot(def, shot.yaw, shot.pitch, nowSec) });
    this.tutorial?.onShot(nowSec, horizontalSpeed(pred.move), MOVEMENT.runSpeed * def.speedFactor * 0.34);
  }

  private updateCamera(alpha: number, dt: number, now: number) {
    const pred = this.pred!;
    const s = this.lastSnap;
    let eye: THREE.Vector3;
    this.viewId = null;
    this.hiddenRecoil = [0, 0];
    let yaw = this.input.yaw,
      pitch = this.input.pitch;
    const kcv = !pred.alive && this.killcam ? this.killcamView() : null;
    if (kcv) {
      eye = kcv.eye;
      yaw = kcv.yaw;
      pitch = kcv.pitch;
      this.viewId = this.killcam!.plan.killer;
    } else if (pred.alive) {
      const p = pred.move.pos,
        q = pred.prevPos;
      const duck = pred.prevDuck + (pred.move.duck - pred.prevDuck) * alpha;
      eye = new THREE.Vector3(q.x + (p.x - q.x) * alpha + pred.smooth.x, q.y + (p.y - q.y) * alpha + pred.smooth.y + eyeHeight(duck), q.z + (p.z - q.z) * alpha + pred.smooth.z);
      // Rückstoß zwischen den letzten beiden Ticks, weich nachgeführt
      const r0 = pred.prevRecoil,
        g = pred.gun;
      const ry = r0.yaw + (g.recoilYaw - r0.yaw) * alpha,
        rp = r0.pitch + (g.recoilPitch - r0.pitch) * alpha;
      this.viewRecoil.update(dt, ry, rp);
      this.hiddenRecoil = [ry * (1 - VIEW_RECOIL), rp * (1 - VIEW_RECOIL)];
      yaw -= this.viewRecoil.yaw * DEG;
      pitch += this.viewRecoil.pitch * DEG;
      const seat = this.seatEye(now);
      if (seat) eye.copy(seat);
      this.alivePrev = true;
      this.body = this.lastSpec = null;
      if (this.hubPlay) {
        this.ownFeet.set(eye.x, eye.y - eyeHeight(duck), eye.z);
        eye = this.hubPlay.camera(eye, yaw, (pitch = Math.max(-1.25, Math.min(0.95, pitch))), dt);
        this.input.pitch = pitch;
      }
    } else {
      if (this.alivePrev) {
        this.alivePrev = false;
        this.deadSince = now;
      }
      // Zuschauen: lebende Teammitglieder (nach 1,5 s), sonst Übersicht
      // (mit sofortigem Wiedereinstieg bleibt das Bild beim eigenen Körper)
      const r = now - this.deadSince > 1.5 && s?.me !== undefined && (!isFragMode(this.info?.mode) || this.conn.replay) ? this.spectated(now) : null;
      if (this.conn.replay && r) this.watchTeam(r.id);
      if (this.fly) eye = this.flyCam(dt, yaw, pitch);
      else if (r) {
        const l = r.last!;
        const head = new THREE.Vector3(l[1], l[2] + eyeHeight(l[6]), l[3]);
        if (this.specFirst) {
          const mate = this.mate(r.id);
          eye = head;
          this.viewRecoil.update(dt, mate?.[6] ?? 0, mate?.[7] ?? 0);
          this.hiddenRecoil = [(mate?.[6] ?? 0) * (1 - VIEW_RECOIL), (mate?.[7] ?? 0) * (1 - VIEW_RECOIL)];
          yaw = l[4] - this.viewRecoil.yaw * DEG;
          pitch = l[5] + this.viewRecoil.pitch * DEG;
          this.viewId = r.id;
        } else {
          // Schulterblick: Die Maus dreht die Kamera um den Mitspieler, Wände halten sie auf
          eye = this.shoulderCam(head, yaw, pitch);
        }
      } else if (pred.move.pos.x !== 0 || pred.move.pos.z !== 0) {
        // Todeskamera: schräg hinter dem eigenen Körper; lebt vom Team niemand mehr, beim zuletzt beobachteten Mitspieler
        const l = this.lastSpec === null ? null : this.remotes.get(this.lastSpec)?.last;
        const p = pred.move.pos;
        eye = l ? this.bodyCam(now, this.lastSpec!, new THREE.Vector3(l[1], l[2], l[3])) : this.bodyCam(now, this.you, new THREE.Vector3(p.x, p.y, p.z), eyeHeight(pred.move.duck));
        yaw = this.input.yaw;
        pitch = this.input.pitch;
      } else {
        const b = this.map!.bounds;
        const cx = (b.min.x + b.max.x) / 2,
          cz = (b.min.z + b.max.z) / 2;
        eye = new THREE.Vector3(cx + Math.cos(now * 0.05) * 50, 40, cz + Math.sin(now * 0.05) * 50);
        const look = new THREE.Vector3(cx, 0, cz).sub(eye).normalize();
        yaw = Math.atan2(-look.x, -look.z);
        pitch = Math.asin(look.y);
      }
    }
    // Erschütterung
    this.shake = Math.max(0, this.shake - dt * 2.5);
    const sh = this.shake * 0.012;
    // Kamerafedern (kritisch gedämpft, semi-implizit)
    const P = this.punch;
    if (pred.alive) {
      if (pred.move.onGround && !P.wasGround) P.dipV -= Math.min(2.2, 0.35 + Math.abs(P.fallV) * 0.18);
      P.wasGround = pred.move.onGround;
      P.fallV = pred.move.vel.y;
    }
    this.jolt.pitch.step(dt);
    this.jolt.roll.step(dt);
    for (let t = dt; t > 0; t -= 1 / 120) {
      const h = Math.min(t, 1 / 120);
      P.dipV += (-P.dip * 120 - P.dipV * 14) * h;
      P.dip += P.dipV * h;
    }
    this.camera.position.copy(eye);
    if (pred.alive && !(this.hubPlay && !this.hubPlay.first)) this.camera.position.y += P.dip * 0.3;
    // Handgriffe, Schläge und Landungen nimmt der Kopf ein wenig mit
    const tilt = this.vm?.visible ? this.vm.heft.cam : null;
    this.camera.rotation.set(pitch + (Math.random() - 0.5) * sh + this.jolt.pitch.v * DEG + (tilt?.pitch ?? 0), yaw + (Math.random() - 0.5) * sh, this.jolt.roll.v * DEG + (tilt?.roll ?? 0), 'YXZ');
    if (this.people) this.talkCam(dt);
    // Leistungstest: Kamerafahrt erst nach dem Laden (Aufwärmphase inklusive)
    if (this.bench && !this.hud.get().loading) this.benchFrame(dt);
    // Nur im Entwicklungsmodus: freie Kamera für Kontrollbilder (im Produktions-Build entfernt)
    if (import.meta.env.DEV && this.debugCam) {
      this.camera.position.set(...this.debugCam.pos);
      this.camera.rotation.set(this.debugCam.pitch, this.debugCam.yaw, 0, 'YXZ');
    }
    // Zoom
    const vg = pred.alive ? pred.gun : this.viewId !== null ? this.updateViewGun(now) : null;
    const zoom = vg && vg.zoom >= 0 ? (activeWeapon(vg).zoom?.[vg.zoom] ?? 1) : 1;
    const baseV = hfovToV(this.s.fov, 16 / 9);
    const target = zoom < 1 ? (2 * Math.atan(Math.tan((baseV * DEG) / 2) * zoom)) / DEG : baseV;
    // Abschuss: das Bild zieht für einen Moment minimal an, die Zielrichtung bleibt unverändert
    this.killKick = Math.max(0, this.killKick - dt * 5);
    const aimed = target * (1 - 0.025 * this.killKick);
    if (Math.abs(this.camera.fov - aimed) > 0.01) {
      this.camera.fov += (aimed - this.camera.fov) * Math.min(1, dt * 25);
      this.camera.updateProjectionMatrix();
    }
    this.input.zoomFactor = pred.alive ? zoom : 1;
    this.lastEye.copy(eye);
    const fwd = dirFromAngles(yaw, pitch);
    audio.setListener({ x: eye.x, y: eye.y, z: eye.z }, fwd);
    // Atmo: Raumerkennung (Dach/Wände) ~5× pro Sekunde, geglättet (now in Sekunden)
    if (now - this.ambCheck > 0.2 && this.world) {
      this.ambCheck = now;
      const e = enclosure(this.world, eye);
      this.ambEnc = this.ambEnc < 0 ? e : this.ambEnc + (e - this.ambEnc) * 0.5;
      // abwechselnd (je ~2,5× pro Sekunde): Innenhall nach Raumgröße und Wandmaterial, Echos von den Wänden ringsum
      if ((this.roomCheckFlip = !this.roomCheckFlip)) audio.setEchoes(findEchoes(this.world, eye));
      else if (this.ambEnc > 0.15) audio.setRoom(roomAcoustics(this.world, eye));
    }
    audio.updateAmbience(Math.max(0, this.ambEnc));
    this.updateViewmodel(this.conn.replay ? dt * this.conn.replay.rate : dt, now, yaw, pitch, zoom);
    // Blendung + Ohrenpfeifen
    const fl = Math.max(0, this.flashUntil - now);
    const flash = fl > 0 ? Math.min(1, fl / Math.max(0.3, this.flashDur * 0.35)) : 0;
    audio.setRinging(flash * 0.8);
    this.hud.patch({ flash });
    this.effects!.setPixelScale(this.canvas.clientHeight * this.rs.scale, this.camera.fov);
    this.mapR!.rig?.resize(this.canvas.clientHeight * this.rs.scale, this.camera.fov);
  }

  // ------------------------------------------------------------------ Zuschauen

  /** Ausrüstung eines Mitspielers laut Server (nur solange man tot ist) */
  private mate(id: number) {
    return this.lastSnap?.me?.mates?.find((m) => m[0] === id);
  }

  /** Beobachteter Mitspieler; stirbt er, bleibt das Bild kurz stehen und springt dann zum nächsten */
  private spectated(now: number): Remote | null {
    const alive = this.watchable();
    if (this.specId !== null && !alive.includes(this.specId)) {
      if (!this.specGone) this.specGone = now;
      const body = this.remotes.get(this.specId);
      if (now - this.specGone < 1.2 && body?.last) return body;
    }
    this.specGone = 0;
    this.specId = pickMate(alive, this.specId);
    if (this.specId !== null) this.lastSpec = this.specId;
    return this.specId === null ? null : (this.remotes.get(this.specId) ?? null);
  }

  /** Zum nächsten (1) oder vorigen (-1) Mitspieler */
  cycleSpectate(dir: number) {
    this.specGone = 0;
    this.specId = pickMate(this.watchable(), this.specId, dir);
  }

  /** Lebende, denen man zuschauen darf: das eigene Team, in einer Aufzeichnung alle */
  private watchable(): number[] {
    const out: number[] = [];
    for (const r of this.remotes.values()) {
      const team = this.nameOf.get(r.id)?.team ?? 0;
      if (r.last && r.last[7] & PF.ALIVE && !this.riding(r.id) && (this.conn.replay ? team !== 0 : this.ours(r.id))) out.push(r.id);
    }
    return out;
  }

  /** Aufzeichnung: bestimmten Spieler ansehen */
  watch(id: number) {
    if (!this.conn.replay || !this.watchable().includes(id)) return;
    this.specGone = 0;
    this.specId = id;
    this.fly = null;
  }

  /** Aufzeichnung: freie Kamera (sonst Ich-Ansicht oder Schulterblick) */
  private fly: THREE.Vector3 | null = null;
  get viewMode(): 'first' | 'shoulder' | 'free' {
    return this.fly ? 'free' : this.specFirst ? 'first' : 'shoulder';
  }
  setViewMode(m: 'first' | 'shoulder' | 'free') {
    if (this.fly === null && m === 'free') {
      this.fly = this.camera.position.clone();
      this.input.yaw = this.camera.rotation.y;
      this.input.pitch = this.camera.rotation.x;
      return;
    }
    this.fly = null;
    this.specFirst = m === 'first';
    const l = this.specId === null ? null : this.remotes.get(this.specId)?.last;
    if (l && !this.specFirst) {
      this.input.yaw = l[4];
      this.input.pitch = Math.max(-0.5, Math.min(0.2, l[5] - 0.12));
    }
  }

  private flyCam(dt: number, yaw: number, pitch: number): THREE.Vector3 {
    const b = this.specHeld;
    const f = dirFromAngles(yaw, pitch);
    const v = new THREE.Vector3();
    if (b & BTN.FORWARD) v.add(f);
    if (b & BTN.BACK) v.sub(f);
    if (b & BTN.RIGHT) v.add({ x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) });
    if (b & BTN.LEFT) v.sub({ x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) });
    if (v.lengthSq() > 0) this.fly!.addScaledVector(v.normalize(), dt * (b & BTN.WALK ? 4 : 14));
    const lim = this.map!.bounds;
    this.fly!.clamp(new THREE.Vector3(lim.min.x - 20, lim.min.y + 0.5, lim.min.z - 20), new THREE.Vector3(lim.max.x + 20, lim.max.y + 40, lim.max.z + 20));
    return this.fly!.clone();
  }

  /** Angehaltene Aufzeichnung: Rauch und Feuer altern nicht weiter */
  private holdStill(now: number) {
    const s = this.lastSnap;
    if (!s || !this.world) return;
    this.effects?.smokes.sync(s.sm, now, this.world);
    if (s.fi) this.effects?.fires.sync(s.fi, this.world);
  }

  /** Tasten beim Zuschauen: Maus 1/2 = nächster/voriger, Springen = Ich-Ansicht oder Schulterblick */
  private spectateKeys(buttons: number, now: number) {
    const hit = buttons & ~this.specHeld;
    this.specHeld = buttons;
    if (this.pred!.alive || this.killcam || this.kcPending || (isFragMode(this.info?.mode) && !this.conn.replay) || now - this.deadSince < 1.5) return;
    if (this.fly && hit & (BTN.ATTACK | BTN.ATTACK2)) this.setViewMode('first');
    if (hit & BTN.ATTACK) this.cycleSpectate(1);
    if (hit & BTN.ATTACK2) this.cycleSpectate(-1);
    if (hit & BTN.JUMP) this.setViewMode(this.fly ? 'first' : this.specFirst ? 'shoulder' : this.conn.replay ? 'free' : 'first');
  }

  /** Aufzeichnung: Funk, Bombenmarke und Teamfarben gelten für das Team des Beobachteten */
  private watchTeam(id: number) {
    const team = this.nameOf.get(id)?.team;
    if (!team || team === this.team) return;
    this.team = team;
    this.hud.patch({ team });
  }

  /** Zuletzt beobachteter Mitspieler */
  private lastSpec: number | null = null;
  /** Kamera hinter einem gefallenen Körper: Schwenk vom Auge dorthin (`done` = schon gedrehter Anteil) */
  private body: { id: number; at: number; yaw: number; pitch: number; done: number } | null = null;

  /** Kamera hinter dem Gefallenen, in seiner Blickrichtung. Steht dort eine Wand, wird eine freie Richtung in der Nähe gewählt. */
  private bodyCam(now: number, id: number, feet: THREE.Vector3, from?: number): THREE.Vector3 {
    const c = feet.clone();
    c.y += 0.8;
    const LEN = 3.2,
      TILT = -0.34;
    const free = (yaw: number, pitch: number) => {
      const f = dirFromAngles(yaw, pitch);
      const hit = this.world!.raycast(c, { x: -f.x, y: -f.y, z: -f.z }, LEN + 0.25);
      return hit ? Math.max(0.25, hit.t - 0.25) : LEN;
    };
    if (this.body?.id !== id) {
      let best = 0,
        score = -Infinity;
      for (let i = 0; i < 16; i++) {
        const turn = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 8);
        const v = free(this.input.yaw + turn, TILT) - 0.35 * Math.abs(turn);
        if (v > score) (score = v), (best = turn);
      }
      this.body = { id, at: now, yaw: best, pitch: TILT - this.input.pitch, done: 0 };
    }
    const b = this.body!;
    const k = THREE.MathUtils.smoothstep(now - b.at, 0, 0.7);
    this.input.yaw += b.yaw * (k - b.done);
    this.input.pitch = THREE.MathUtils.clamp(this.input.pitch + b.pitch * (k - b.done), -1.2, 0.3);
    b.done = k;
    const f = dirFromAngles(this.input.yaw, this.input.pitch);
    const eye = c.addScaledVector(new THREE.Vector3(f.x, f.y, f.z), -free(this.input.yaw, this.input.pitch));
    return from !== undefined && k < 1 ? new THREE.Vector3(feet.x, feet.y + from, feet.z).lerp(eye, k) : eye;
  }

  private shoulderCam(head: THREE.Vector3, yaw: number, pitch: number): THREE.Vector3 {
    const f = dirFromAngles(yaw, pitch);
    // schräg hinter dem Kopf: Der Mitspieler steht links neben der Bildmitte und verdeckt nichts
    const off = new THREE.Vector3(-f.x * 2.3 + Math.cos(yaw) * 0.5, -f.y * 2.3 + 0.22, -f.z * 2.3 - Math.sin(yaw) * 0.5);
    const len = off.length();
    off.divideScalar(len);
    const hit = this.world!.raycast(head, off, len + 0.25);
    return head.clone().addScaledVector(off, hit ? Math.max(0, hit.t - 0.25) : len);
  }

  /** Waffenzustand des Spielers, durch dessen Augen man gerade sieht (Zuschauen oder Killcam) */
  private updateViewGun(now: number): GunState | null {
    const id = this.viewId!;
    let row = this.remotes.get(id)?.last ?? null,
      reload: ReloadInfo | null = null;
    if (this.killcam) {
      const s = this.kcRec.sample(id, this.killcamTick());
      if (!s) return null;
      row = s.f > 0.5 ? s.B : s.A;
      reload = reloadBetween(s.A, s.B, s.f);
    } else if (row) reload = this.reloadOf.get(id) ?? null;
    if (!row) return null;
    const v = this.viewGun.update(id, row, reload, now, this.killcam ? undefined : this.mate(id));
    if (v.melee) this.vm?.onMelee(v.melee === 2);
    if (v.thrown) this.vm?.onThrow();
    return v.gun;
  }
  private sprayBook: SprayBook | null = null;
  /** Nachladestand der Mitspieler zum dargestellten Zeitpunkt */
  private reloadOf = new Map<number, ReloadInfo | null>();

  private vms = new Map<VmKind, Viewmodel>();
  /** Arme einer Seite; Überlebende tragen die Ärmel und Handschuhe ihrer Figur */
  private vmKind(team: Team, look = 0): VmKind {
    if (this.horde) return team === 2 ? 'zombie' : (`survivor${look ? look + 1 : ''}` as VmKind);
    return team === 2 ? 'aegis' : 'raven';
  }
  /** Arme und Waffe des Teams, dessen Augen man gerade benutzt */
  private useVm(kind: VmKind) {
    const vm = this.vmOf(kind);
    if (vm === this.vm) return;
    this.vm = vm;
    this.eyeLight.fresh = true;
    this.rs.setScenes(this.scene, this.camera, vm.scene, vm.camera);
  }
  private vmOf(kind: VmKind): Viewmodel {
    let vm = this.vms.get(kind);
    if (!vm) {
      vm = new Viewmodel(this.s.viewmodelFov, this.map ? themeFor(this.map) : null, kind);
      vm.skinOf = (w) => (this.viewId === null ? this.mySkin(w) : this.nameOf.get(this.viewId)?.sk?.[w]);
      vm.scene.environment = viewmodelEnvironment(this.rs.renderer);
      this.placeVm(vm);
      this.lightVm(vm);
      this.vms.set(kind, vm);
    }
    return vm;
  }
  private placeVm(vm: Viewmodel) {
    vm.setFov(this.s.viewmodelFov);
    vm.offset.set(this.s.viewmodelX, this.s.viewmodelY, -this.s.viewmodelZ).multiplyScalar(0.01);
  }
  private dropVms() {
    for (const v of this.vms.values()) v.dispose();
    this.vms.clear();
    this.vm = null;
  }

  private lookNo = -1;
  /** Beim Ansehen der eigenen Waffe: Handgriffe hören, Karte zur Lackierung zeigen, Hintergrund weich */
  private followLook(dt: number, speed: number) {
    const L = this.viewId === null && this.vm?.visible ? this.vm.looking : null,
      no = L ? L.serial : -1;
    if (no !== this.lookNo) {
      this.lookNo = no;
      if (L) audio.handle(L.sounds);
      else audio.stopReload(LOOK_SOUND);
    }
    const show = L && L.t > 0.35 && L.t < L.len - 0.45,
      h = this.hud.get().look;
    if (!show && h) this.hud.patch({ look: null });
    else if (show && L && h?.weapon !== L.id) this.hud.patch({ look: { weapon: L.id, skin: this.mySkin(L.id) } });
    // im Laufen bleibt das Bild klar, damit niemand blind um eine Ecke geht
    const want = this.s.inspectBlur && this.s.effects !== 'low' && L ? Math.min(1, L.t / 0.45, Math.max(0, L.len - L.t) / 0.45) * (1 - Math.min(1, speed / 3)) : 0;
    this.rs.focus += (want - this.rs.focus) * (1 - Math.exp(-dt * (want < this.rs.focus ? 26 : 9)));
  }

  /** Rückstoß, den die Kugeln haben, das Bild aber nicht zeigt (Grad): nach rechts, nach oben */
  private hiddenRecoil: [number, number] = [0, 0];
  private wall = { at: 0, d: 9 };
  /** Abstand zur Wand vor dem Auge; zwanzigmal je Sekunde genügt, die Bewegung ist weich */
  private wallAhead(now: number, yaw: number, pitch: number) {
    const W = this.wall;
    if (this.world && now - W.at > 0.05) {
      W.at = now;
      const e = this.lastEye,
        hit = this.world.raycast({ x: e.x, y: e.y - 0.08, z: e.z }, dirFromAngles(yaw, pitch), 1.6);
      W.d = hit ? hit.t : 9;
    }
    return W.d;
  }

  private updateViewmodel(dt: number, now: number, yaw: number, pitch: number, zoom: number) {
    const pred = this.pred!;
    const id = this.viewId;
    const team = id === null ? this.team : ((this.nameOf.get(id)?.team ?? this.team) as Team);
    if (team) this.useVm(this.vmKind(team, lookOf(this.nameOf.get(id ?? this.you), id ?? this.you)));
    this.vm!.setWear(this.wearOf(id ?? this.you));
    this.vm!.follow(this.camera, this.scene);
    const gun = id === null ? pred.gun : this.viewGun.gun;
    const r = id === null ? null : this.remotes.get(id);
    const alive = this.hubPlay ? false : id === null ? pred.alive : !!r?.last && (this.killcam !== null || (r.last[7] & PF.ALIVE) !== 0);
    this.vm!.visible = alive && !this.riding(id ?? this.you);
    this.vm!.update(dt, now, gun, {
      speed: r ? Math.hypot(r.vx, r.vz) : horizontalSpeed(pred.move),
      onGround: r ? !r.last || (r.last[7] & PF.GROUND) !== 0 : pred.move.onGround,
      yaw: id === null ? this.input.yaw : yaw,
      pitch: id === null ? this.input.pitch : pitch,
      duck: r?.last ? r.last[6] : pred.move.duck,
      scoped: zoom < 1,
      bob: this.s.viewmodelBob,
      carry: this.s.viewmodelCarry,
      side: (r ? r.vx : pred.move.vel.x) * Math.cos(yaw) - (r ? r.vz : pred.move.vel.z) * Math.sin(yaw),
      fwd: -(r ? r.vx : pred.move.vel.x) * Math.sin(yaw) - (r ? r.vz : pred.move.vel.z) * Math.cos(yaw),
      vy: r ? 0 : pred.move.vel.y,
      step: id === null && this.stepping ? this.stepAcc / STRIDE : undefined,
      ahead: id === null ? this.acc : 0,
      hiddenYaw: this.hiddenRecoil[0],
      hiddenPitch: this.hiddenRecoil[1],
      wall: this.wallAhead(now, yaw, pitch),
    });
    this.followLook(dt, horizontalSpeed(pred.move));
    this.hud.patch({ scoped: zoom < 1 && activeWeapon(gun).category === 'sniper', zoom });
  }

  /** Anzeige für den beobachteten Spieler */
  private specInfo(): HudState['spec'] {
    const pred = this.pred!;
    if (pred.alive || this.fly || this.killcam || this.kcPending || this.specId === null || performance.now() / 1000 - this.deadSince < 1.5) return null;
    const r = this.remotes.get(this.specId);
    const ent = this.nameOf.get(this.specId);
    if (!r?.last || !ent) return null;
    const m = this.mate(this.specId);
    const def = weaponByIndex(r.last[8]);
    const dead = !(r.last[7] & PF.ALIVE);
    return { id: r.id, name: ent.name, team: ent.team as Team, bot: !!ent.bot, rank: ent.rank, frame: ent.fr, first: this.specFirst, hp: dead ? 0 : r.last[9], armor: m?.[3] ?? 0, helmet: !!((m?.[4] ?? 0) & 1), kit: !!((m?.[4] ?? 0) & 2), weapon: def?.id ?? 'knife', mag: m?.[1] ?? 0, reserve: m?.[2] ?? 0 };
  }

  private charKind(team: Team, zclass: number): CharKind {
    if (this.horde) return team === 2 ? (zclass === 1 ? 'mother' : 'zombie') : 'survivor';
    return team === 2 ? 'aegis' : 'raven';
  }

  /** Tödliche Treffer je Spieler (NPCs mit negativer Nummer): bestimmen, wie die Figur fällt */
  private blows = new Map<number, { t: number; blow: Blow }>();
  private blast: { p: THREE.Vector3; t: number } | null = null;

  /** Von einer Explosion getötet: Der Körper fliegt vom Zentrum weg */
  private blastBlow(v: number, weapon: string, now: number) {
    const b = this.blast;
    if (!b || now - b.t > 0.2 || !(weapon === 'frag' || weapon === 'bomb')) return;
    const s = v < 0 ? this.npcs.get(-v)?.model.root.position : v === this.you ? this.pred?.move.pos : this.remotes.get(v)?.model?.root.position;
    if (!s) return;
    const dir = new THREE.Vector3(s.x, s.y + 1.1, s.z).sub(b.p);
    const d = dir.length();
    this.blows.set(v, { t: now, blow: { dir: dir.normalize(), part: 'blast', power: weapon === 'bomb' ? 1.5 : Math.max(0.45, 1.25 - d / 9) } });
  }

  /** Figur an Map-Kollision, tödliche Treffer und lose Teile anschließen */
  private equip(m: CharacterModel, id: number) {
    m.world = this.world;
    m.dropsWeapon = this.horde || isFragMode(this.info?.mode) || id < 0;
    m.blowOf = () => {
      const b = this.blows.get(id);
      return b && (this.killcam || performance.now() / 1000 - b.t < 1.5) ? b.blow : null;
    };
    m.onDrop = (part, vel, life, thick) => {
      const p = part.position;
      const h = this.world?.raycast({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 }, 8);
      if (h) this.loose.add(part, vel, p.y - h.t, life, thick);
      else part.removeFromParent();
    };
  }

  /** Detailstufe nach Abstand zur Kamera und Sichtbarkeit setzen */
  private lodFor(m: CharacterModel, x: number, y: number, z: number) {
    const c = this.camera.position;
    lodSphere.center.set(x, y + 0.9, z);
    // Durchs Zielfernrohr zählt die scheinbare Entfernung
    const zoom = Math.min(1, Math.tan((this.camera.fov * Math.PI) / 360) / 0.62);
    m.setLod(Math.hypot(x - c.x, y - c.y, z - c.z) * zoom, lodFrustum.intersectsSphere(lodSphere));
  }

  private updateRemotes(now: number, dt: number) {
    const kc = this.killcam;
    const rt = kc ? this.killcamTick() : this.renderTick(now);
    const nowS = now / 1000;
    this.camera.updateMatrixWorld();
    lodFrustum.setFromProjectionMatrix(lodMat.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    if (kc) this.killcamShots(rt);
    const hub = this.hubPlay;
    const own = (hub || !this.pred!.alive) && this.ownBody;
    if (!own && this.ownBody?.model) this.dropOwnBody();
    for (const r of kc ? this.killcamRemotes() : own ? [...this.remotes.values(), own] : this.remotes.values()) {
      let A: PlayerSnap, B: PlayerSnap, f: number, span: number;
      if (kc) {
        // Killcam: Zustand aus der aufbewahrten Geschichte
        const k = this.kcRec.sample(r.id, rt);
        if (!k) {
          if (r.model) r.model.root.visible = false;
          continue;
        }
        ({ A, B, f, span } = k);
      } else if (hub && r === own && r.buf.length) {
        // Basis: die eigene Figur steht dort, wo die Vorhersage sie hat – ohne die Verzögerung der anderen
        const p = this.pred!,
          k = r.buf[r.buf.length - 1].s;
        A = B = [r.id, this.ownFeet.x, this.ownFeet.y, this.ownFeet.z, this.input.yaw, this.input.pitch, p.move.duck, PF.ALIVE | (p.move.onGround ? PF.GROUND : 0), k[8], 100, 0];
        f = 1;
        span = 0;
        const g = Math.min(1, dt * 18);
        r.vx += (p.move.vel.x - r.vx) * g;
        r.vz += (p.move.vel.z - r.vz) * g;
      } else {
        if (!r.buf.length) {
          if (r.model) r.model.root.visible = false;
          continue;
        }
        // Samples um rt finden
        let a = r.buf[0],
          b = r.buf[0];
        for (let i = 0; i < r.buf.length; i++) {
          if (r.buf[i].t <= rt) a = r.buf[i];
          if (r.buf[i].t >= rt) {
            b = r.buf[i];
            break;
          }
          b = r.buf[i];
        }
        span = b.t - a.t;
        f = span > 0 ? Math.min(1, Math.max(0, (rt - a.t) / span)) : 1;
        A = a.s;
        B = b.s;
      }
      // Teleport (Respawn) nicht interpolieren
      const jump = Math.hypot(B[1] - A[1], B[3] - A[3]) > 3;
      const ff = jump ? 1 : f;
      const x = A[1] + (B[1] - A[1]) * ff,
        y = A[2] + (B[2] - A[2]) * ff,
        z = A[3] + (B[3] - A[3]) * ff;
      const cur = ff > 0.5 ? B : A;
      r.last = [cur[0], x, y, z, lerpAngle(A[4], B[4], ff), A[5] + (B[5] - A[5]) * ff, A[6] + (B[6] - A[6]) * ff, cur[7], cur[8], cur[9], cur[10]];
      const team = (this.nameOf.get(r.id)?.team ?? 0) as Team;
      if (team === 0) {
        if (r.model) r.model.root.visible = false;
        continue;
      }
      const kind = this.charKind(team, cur[10]);
      const look = lookOf(this.nameOf.get(r.id), r.id);
      if (!r.model || r.kind !== kind || r.look !== look) {
        r.model?.dispose();
        r.model = new CharacterModel(kind, cur[10] === 1 ? 1.12 : 1, r.id, look);
        r.look = look;
        const pid = r.id;
        r.model.skinOf = (w) => (pid === this.you ? this.mySkin(w) : this.nameOf.get(pid)?.sk?.[w]);
        this.equip(r.model, pid);
        r.kind = kind;
        this.scene.add(r.model.root);
      }
      // Seiten können mitten im Match wechseln (CURFEW: Infizierte jagen gemeinsam)
      const tag = this.ours(r.id) || !!hub,
        ent = this.nameOf.get(r.id);
      if (ent && !kc && (hub || r.id !== this.you)) this.namePlate(r, ent, tag, team as Team);
      r.model.root.visible = true;
      if (cur[10] === 0) r.model.setWear(this.wearOf(r.id));
      // Geschwindigkeit für Animation
      if (jump) r.vx = r.vz = 0; // Respawn ist keine Bewegung, sonst schleudert ein früher Tod die Leiche weg
      else if (span > 0) {
        r.vx = r.vx * 0.7 + (((B[1] - A[1]) / span) * GAME.tickRate) * 0.3;
        r.vz = r.vz * 0.7 + (((B[3] - A[3]) / span) * GAME.tickRate) * 0.3;
      }
      const flags = cur[7];
      const def = hub ? null : (weaponByIndex(cur[8]) ?? null);
      this.lodFor(r.model, x, y, z);
      r.model.update(
        { x, y, z, yaw: hub ? hub.facing(r.id, r.vx, r.vz, r.last[4], dt) : r.last[4], pitch: hub ? 0 : r.last[5], duck: r.last[6], alive: (flags & PF.ALIVE) !== 0, onGround: (flags & PF.GROUND) !== 0, vx: r.vx, vz: r.vz, firing: (flags & PF.FIRING) !== 0, reload: reloadBetween(A, B, ff), planting: (flags & (PF.PLANTING | PF.DEFUSING)) !== 0, weapon: def, bomb: (flags & PF.BOMB) !== 0, action: actionOf(flags) },
        dt,
        nowS,
      );
      if (!kc) this.bloodPool(r.model, cur[10] > 0);
      r.model.updateNameTag(this.camera, kc || (hub && this.talkAt) ? 0 : Math.hypot(x - this.camera.position.x, y + 1.6 - this.camera.position.y, z - this.camera.position.z), this.camera.aspect, nowS, !hub || r === own || this.sees(r, x, y, z, nowS));
      if (!kc) this.reloadOf.set(r.id, reloadBetween(A, B, ff));
      // Wer selbst schaut, sieht seinen eigenen Körper nicht (auch nicht, wenn eine Wand den Schulterblick bis zum Kopf schiebt)
      if (r.id === this.viewId || (!kc && (hub || !this.pred!.alive) && (r.id === this.specId || r === own) && this.camera.position.distanceTo(_head.set(x, y + 1.5, z)) < 0.7)) r.model.root.visible = false;
    }
    // Im Gespräch steht niemand zwischen Kamera und Gesicht, auch man selbst nicht
    if (hub && this.talkT > 0.25) for (const r of own ? [...this.remotes.values(), own] : this.remotes.values()) if (r.model && r.model.root.position.distanceTo(_head.set(this.talkAt!.pos.x, r.model.root.position.y, this.talkAt!.pos.z)) < 1.3) r.model.root.visible = false;
    this.people?.update(this.camera.position, this.ownFeet, this.camera, dt, nowS);
    CharacterModel.placeNames([...[...this.remotes.values()].flatMap((r) => (r.model?.root.visible ? [r.model] : [])), ...(this.people?.tagged() ?? [])], this.camera);
    // NPC-Zombies
    for (const n of this.npcs.values()) {
      if (!n.buf.length) continue;
      let a = n.buf[0],
        b = n.buf[0];
      for (let i = 0; i < n.buf.length; i++) {
        if (n.buf[i].t <= rt) a = n.buf[i];
        if (n.buf[i].t >= rt) {
          b = n.buf[i];
          break;
        }
        b = n.buf[i];
      }
      const span = b.t - a.t;
      const f = span > 0 ? Math.min(1, Math.max(0, (rt - a.t) / span)) : 1;
      const A = a.s,
        B = b.s;
      const x = A[2] + (B[2] - A[2]) * f,
        y = A[3] + (B[3] - A[3]) * f,
        z = A[4] + (B[4] - A[4]) * f;
      const vx = span > 0 ? ((B[2] - A[2]) / span) * GAME.tickRate : 0,
        vz = span > 0 ? ((B[4] - A[4]) / span) * GAME.tickRate : 0;
      n.attackT = Math.max(0, n.attackT - dt * 3);
      this.lodFor(n.model, x, y, z);
      n.model.update({ x, y, z, yaw: lerpAngle(A[5], B[5], f), pitch: 0, duck: 0, alive: B[6] !== 2, onGround: true, vx, vz, firing: false, reload: null, planting: false, weapon: null, attackAnim: n.attackT }, dt, nowS);
      if (this.shift) this.npcState(n.model, B, dt);
      this.bloodPool(n.model, true);
    }
  }

  /** Zombie Escape: Nebel bei „Stromausfall“, Herzschlag und Warnrand, wenn ein Zombie nah ist. */
  private updateZombieFx(dt: number, now: number) {
    const h = this.hud.get();
    if (!this.horde) return;
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (fog) {
      const target = this.fogBase * (h.round?.ze?.mutation === 'blackout' ? 4.5 : 1) * (1 + 3.2 * (this.mapR?.events?.squall ?? 0)) * (NIGHTS[this.lastSnap?.cf?.n ?? 0].id === 'fog' ? 5 : 1);
      fog.density += (target - fog.density) * Math.min(1, dt * 1.5);
    }
    let near = 0;
    if (h.alive && h.team === 1 && !h.curfew?.ride) {
      const me = this.camera.position;
      let d = Infinity;
      for (const r of this.remotes.values())
        if (r.last && r.last[10] > 0 && r.last[7] & PF.ALIVE && r.model?.root.visible) d = Math.min(d, r.model.root.position.distanceTo(me));
      for (const n of this.npcs.values()) {
        const last = n.buf[n.buf.length - 1];
        if (last && last.s[6] !== 2) d = Math.min(d, n.model.root.position.distanceTo(me));
      }
      near = d < 10 ? 1 - d / 10 : 0;
      if (near > 0.05 && now >= this.hbAt) {
        audio.heartbeat(near);
        this.hbAt = now + 1.15 - near * 0.55;
      }
    }
    const q = Math.round(near * 20) / 20;
    if (q !== h.zNear) this.hud.patch({ zNear: q });
  }

  /** Ereignisse auf der Fluchtroute mit Effekten, Ton und Kamera verbinden, sobald ihre Teile in der Szene stehen */
  private hostEvents(ev: ZeEventFx) {
    if (!this.effects || !this.map) return;
    const at = (p: Vec3) => new THREE.Vector3(p.x, p.y, p.z);
    ev.host = {
      effects: this.effects,
      play: (name, pos, o) => void audio.play(name, pos, o),
      shake: (amount, pos, reach) => {
        const k = 1 - this.camera.position.distanceTo(at(pos)) / reach;
        if (k > 0) this.shake = Math.min(2, Math.max(this.shake, amount * k));
      },
      boom: (pos) => {
        this.effects?.explosion(at(pos));
        audio.bombExplosion(pos);
      },
    };
    audio.setEmitters([...mapEmitters(this.map), ...ev.emitters]);
  }

  /** Orte aller lebenden Spieler (Vorhänge schwingen, wenn jemand hindurchgeht) */
  private *walkers(): Generator<{ x: number; y: number; z: number }> {
    if (this.pred?.alive) yield this.pred.move.pos;
    for (const r of this.remotes.values()) if (r.last && r.last[7] & PF.ALIVE) yield { x: r.last[1], y: r.last[2], z: r.last[3] };
  }

  /** Wer gerade durch die Wiese läuft: man selbst und die drei nächsten anderen */
  private feetNear(): { x: number; y: number; z: number }[] {
    const me = this.pred?.alive ? this.pred.move.pos : null,
      c = this.camera.position,
      near: { x: number; y: number; z: number; d: number }[] = [];
    for (const r of this.remotes.values()) {
      const l = r.last;
      if (!l || !(l[7] & PF.ALIVE)) continue;
      const d = (l[1] - c.x) ** 2 + (l[3] - c.z) ** 2;
      if (d < 900) near.push({ x: l[1], y: l[2], z: l[3], d });
    }
    near.sort((a, b) => a.d - b.d);
    return me ? [me, ...near.slice(0, 3)] : near.slice(0, 4);
  }

  private updateWorldBits(dt: number, now: number) {
    this.updateZombieFx(dt, now);
    const ev = this.mapR!.events;
    if (ev && this.lastSnap) {
      if (!ev.host) this.hostEvents(ev);
      ev.update(this.lastSnap.fx, this.conn.replay ? this.renderTick(now * 1000) : this.clock.serverTick(now * 1000), dt, now);
    }
    this.mapR!.controls?.update(now, dt, this.conn.replay ? this.renderTick(now * 1000) : this.clock.serverTick(now * 1000), this.map?.gates ? this.walkers() : []);
    this.updateCurfew(dt, now);
    this.updateShift(dt, now);
    if (this.islandDay) {
      this.islandDay.update(islandClock.now(), dt);
      this.mapR!.renewProbes(this.rs.renderer, this.scene, dt);
    }
    if (this.map?.terrain) this.mapR!.feet = this.feetNear();
    this.mapR!.update(now, dt, this.camera);
    this.effects!.update(dt);
    const dark = this.mapR!.darks;
    if (dark) {
      dark.update(dt);
      if (dark.active) dark.flashes = this.effects!.brightSpots();
    }
    this.glass?.update(now);
    this.effects!.smokes.update(now, this.world);
    this.effects!.fires.update(this.camera.position);
    for (const m of this.nadeMeshes.values()) {
      const t = m.userData.target as THREE.Vector3 | undefined;
      if (!t) continue;
      const from = _nade.copy(m.position);
      m.position.lerp(t, Math.min(1, dt * 20));
      // überschlägt sich im Flug und rollt aus: Drehachse quer zur Bewegung
      const d = from.sub(m.position).negate();
      const len = d.length();
      if (len > 1e-4) m.rotateOnWorldAxis(d.set(d.z, 0.15 * len, -d.x).normalize(), Math.min(0.5, len * 5));
    }
    for (const g of this.targetMeshes) {
      const t = g.userData.target as THREE.Vector3 | undefined;
      if (t) g.position.lerp(t, Math.min(1, dt * 15));
    }
  }

  /** Angesehene Waffe am Boden (dieselbe Regel wie auf dem Server) */
  private pickupName(): string | null {
    const p = this.pred;
    if (!p?.alive || !this.ground || !this.world || this.killcam) return null;
    // Auf dem Bombenplatz legt die Taste zuerst die Bombe
    const pos = p.move.pos;
    const inZone = (z: { min: { x: number; z: number }; max: { x: number; z: number } }) => pos.x >= z.min.x && pos.x <= z.max.x && pos.z >= z.min.z && pos.z <= z.max.z;
    if (this.lastSnap?.me?.bomb && this.map?.bombsites.some((b) => inZone(b.zone))) return null;
    const o = aimedDrop({ x: pos.x, y: pos.y + eyeHeight(p.move.duck), z: pos.z }, this.input.yaw, this.input.pitch, this.ground.current(), this.world);
    return o ? WEAPON_BY_ID[o.weapon].name : null;
  }

  /** Eigene Zombie-Art, 0 = Mensch */
  private zclass() {
    return this.lastSnap?.pl.find((p) => p[0] === this.you)?.[10] ?? 0;
  }

  /** Infizierte: geschlossenes Tor in Schlagweite */
  private gateToBreak(at: Vec3): string | null {
    const ct = this.lastSnap?.ct;
    if (!ct) return null;
    for (const [i, g] of (this.map?.gates ?? []).entries()) {
      if (!g.hp || gatePassable(g, gateStep(ct[i]))) continue;
      const [a, c] = g.axis === 'x' ? [at.x, at.z] : [at.z, at.x];
      if (a > g.a0 - 0.4 && a < g.a1 + 0.4 && Math.abs(c - g.c) < 2.2 && Math.abs(at.y - g.y0) < 2) return `${g.name} einschlagen · hält noch ${Math.round((1 - gateHurt(ct[i])) * 100)} %`;
    }
    return null;
  }

  /** Was die Benutzen-Taste gerade täte: Schalter gehen vor, dann Waffen am Boden (Reihenfolge wie auf dem Server) */
  private useHint(): string | null {
    const p = this.pred;
    if (!p?.alive || !this.map || this.killcam) return null;
    const pos = p.move.pos,
      shift = this.shiftHint();
    if (shift) return shift;
    // Infizierte bedienen nichts, sie schlagen geschlossene Tore ein
    if (this.zclass()) return this.gateToBreak(pos);
    const hit = aimedSwitch(this.map, { x: pos.x, y: pos.y + eyeHeight(p.move.duck), z: pos.z }, this.input.yaw, this.input.pitch);
    if (!hit) {
      const w = this.pickupName();
      return w && `${w} aufheben`;
    }
    const ct = this.lastSnap?.ct;
    if (hit.kind === 'dark') return `${this.map.darks![hit.i].name} ${darkOff(this.map, ct, hit.i) ? 'einschalten' : 'ausschalten'}`;
    if (hit.kind === 'gate') {
      const g = this.map.gates![hit.i],
        v = ct?.[hit.i],
        shut = gateClosing(v),
        hurt = gateHurt(v);
      if (hurt === 1) return null;
      // Rolltor in Fahrt: ein Druck hält es an
      if (g.kind === 'roll' && !gateHalted(v) && gateStep(v) !== (shut ? CONTROLS.steps : 0)) return `${g.name} anhalten`;
      return `${g.name} ${g.kind === 'veil' ? (shut ? 'aufziehen' : 'zuziehen') : shut ? 'öffnen' : 'schließen'}${hurt ? ` · hält noch ${Math.round((1 - hurt) * 100)} %` : ''}`;
    }
    const name = this.map.mists![hit.i].name,
      left = (mistReady(this.map, ct, hit.i) - (this.lastSnap?.t ?? 0)) / GAME.tickRate;
    return left > 0 ? `${name} – wieder bereit in ${Math.ceil(left)} s` : `${name} einschalten`;
  }

  private updateDebug(now: number) {
    const dbg = this.hud.get().debug;
    this.debugGroup.visible = dbg || this.s.showHitboxes;
    if (!this.debugGroup.visible) return;
    this.debugGroup.clear();
    const mat = new THREE.LineBasicMaterial({ color: 0x4dff88, depthTest: false, transparent: true });
    const head = new THREE.LineBasicMaterial({ color: 0xff4d4d, depthTest: false, transparent: true });
    // Hitboxen (an der interpolierten Position = was der Client sieht; Server spult auf genau diesen Zeitpunkt zurück)
    for (const r of this.remotes.values()) {
      if (!r.last || !(r.last[7] & PF.ALIVE)) continue;
      for (const hb of playerHitboxes({ x: r.last[1], y: r.last[2], z: r.last[3] }, r.last[4], r.last[6])) {
        const geo = new THREE.WireframeGeometry(new THREE.CapsuleGeometry(hb.r, Math.hypot(hb.b.x - hb.a.x, hb.b.y - hb.a.y, hb.b.z - hb.a.z), 2, 6));
        const l = new THREE.LineSegments(geo, hb.region === 'head' ? head : mat);
        l.position.set((hb.a.x + hb.b.x) / 2, (hb.a.y + hb.b.y) / 2, (hb.a.z + hb.b.z) / 2);
        const dir = new THREE.Vector3(hb.b.x - hb.a.x, hb.b.y - hb.a.y, hb.b.z - hb.a.z);
        if (dir.lengthSq() > 1e-6) l.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        l.renderOrder = 20;
        this.debugGroup.add(l);
      }
    }
    if (!dbg) return;
    // Schussstrahlen: grün = Client-Vorhersage, rot = Server-Ergebnis
    this.localShotMarks = this.localShotMarks.filter((m) => now - m.t < 3);
    this.serverShotMarks = this.serverShotMarks.filter((m) => now - m.t < 3);
    const line = (from: THREE.Vector3, to: THREE.Vector3, color: number) => {
      const g = new THREE.BufferGeometry().setFromPoints([from, to]);
      const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.8 }));
      l.renderOrder = 21;
      this.debugGroup.add(l);
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), new THREE.MeshBasicMaterial({ color, depthTest: false }));
      dot.position.copy(to);
      dot.renderOrder = 22;
      this.debugGroup.add(dot);
    };
    for (const m of this.localShotMarks) line(m.from, m.to, 0x4dff88);
    for (const m of this.serverShotMarks) line(m.from, m.to, 0xff4d4d);
  }

  private updateHud(now: number) {
    if (now - this.hudAt < 33) return;
    this.hudAt = now;
    const pred = this.pred!;
    const s = this.lastSnap;
    const g = pred.gun;
    const def = activeWeapon(g);
    const held = activeHeld(g);
    const me = s?.me;
    const watch = this.viewId === null ? null : this.remotes.get(this.viewId);
    const slots: { slot: number; id: string; name: string; active: boolean }[] = [];
    for (const k of [1, 2, 3] as const) {
      const h = g.slots[k];
      if (h) slots.push({ slot: k, id: h.id, name: WEAPON_BY_ID[h.id]?.name ?? h.id, active: g.active === k });
    }
    g.grenades.forEach((k, i) => slots.push({ slot: 4, id: k, name: WEAPON_BY_ID[k]?.name ?? 'Granate', active: g.active === 4 && i === Math.min(g.grenadeSel, g.grenades.length - 1) }));
    // Fadenkreuz-Spreizung: reale Streuung in Pixel umrechnen
    const m = { speed: horizontalSpeed(pred.move), maxSpeed: maxGroundSpeed({ walk: false, speedScale: weaponSpeedScale(g) }, pred.move.duck), onGround: pred.move.onGround, duck: pred.move.duck, fatigue: pred.move.fatigue };
    let inacc = def.category === 'knife' || def.category === 'grenade' ? 0 : currentInaccuracy(g, def, m);
    if (watch?.last) {
      const vg = this.viewGun.gun,
        vd = activeWeapon(vg);
      inacc = vd.category === 'knife' || vd.category === 'grenade' ? 0 : currentInaccuracy(vg, vd, { ...m, speed: Math.hypot(watch.vx, watch.vz), onGround: (watch.last[7] & PF.GROUND) !== 0, duck: watch.last[6], fatigue: 0 });
    }
    const pxPerRad = this.canvas.clientHeight / 2 / Math.tan((this.camera.fov * DEG) / 2);
    const spread = Math.tan(inacc * DEG) * pxPerRad;
    // Leistung (gleitend über 1 s)
    if (now - this.perfAt > 1000) {
      this.perfAt = now;
      const ft = [...this.frameTimes].sort((a, b) => a - b);
      this.frameTimes = [];
      const avg = ft.reduce((a, b) => a + b, 0) / Math.max(1, ft.length);
      const info = this.rs.renderer.info;
      this.hud.patch({
        perf: { fps: Math.round(1000 / Math.max(1, avg)), frameMs: +avg.toFixed(2), p99: +(ft[Math.floor(ft.length * 0.99)] ?? 0).toFixed(1), worst: +(ft[ft.length - 1] ?? 0).toFixed(1), calls: info.render.calls, tris: info.render.triangles, scale: +this.rs.scale.toFixed(2), gpu: this.rs.gpu },
        net: {
          ping: Math.round(this.ping),
          jitter: +this.clock.jitter.toFixed(1),
          interpMs: Math.round((this.interpDelayTicks() / GAME.tickRate) * 1000),
          snapHz: this.snapTimes.length,
          tick: s?.t ?? 0,
          predErr: +(pred.lastError * 100).toFixed(1),
          predMax: +(pred.maxError * 100).toFixed(1),
          corrections: pred.corrections,
          pending: pred.pendingCount,
          loss: 0,
        },
      });
    }
    const def2 = def;
    // Arms Race: neue Stufe kurz ansagen
    const lv = s?.r.frag?.level ?? 0;
    if (lv !== this.fragLevel) {
      if (lv > this.fragLevel && this.fragLevel > 0 && s?.r.phase === 'live') {
        this.hud.patch({ center: { text: WEAPON_BY_ID[ARMS_LADDER[lv - 1]]?.name ?? '', sub: `Stufe ${lv} von ${ARMS_LADDER.length}`, t: performance.now() / 1000, color: '#7fe7ff' } });
        audio.uiClick('buy');
      }
      this.fragLevel = lv;
    }
    if (this.hubPlay) {
      this.hubPlay.people(Math.max(1, [...this.nameOf.values()].filter((e) => !e.bot).length));
      if (this.hud.get().hub !== this.hubPlay.view) this.hud.patch({ hub: this.hubPlay.view });
    }
    this.updateVit(now / 1000);
    this.checkIntro(now / 1000);
    this.hud.patch({
      alive: pred.alive,
      hp: me ? Math.round(me.hp) : 0,
      armor: me?.armor ?? 0,
      helmet: me?.helmet ?? false,
      defuser: me?.defuser ?? false,
      bomb: me?.bomb ?? false,
      money: me?.money ?? 0,
      weaponId: def2.id,
      weaponName: def2.name,
      mag: held?.mag ?? 0,
      magMax: magOf(g, def2),
      reserve: held?.reserve ?? 0,
      reloading: reloadProgress(g),
      slots,
      grenades: g.grenades,
      round: s?.r ?? null,
      action: s?.r.action ?? 0,
      pickup: this.useHint(),
      spec: this.specInfo(),
      spread: Math.max(2, spread),
      inaccuracy: inacc,
      speed: horizontalSpeed(pred.move),
      team: this.team,
      zclass: this.nameOf.get(this.you) ? this.zclass() : 0,
      curfew: this.info?.mode === 'curfew' ? this.curfewHud() : null,
      sea: s?.sf ? Math.round(s.sf.s / 10) / 10 : null,
      recoil: def2.pattern.length ? { pattern: def2.pattern, index: g.shotsFired, yaw: g.recoilYaw, pitch: g.recoilPitch } : null,
      training: { ...this.hud.get().training, speed: horizontalSpeed(pred.move) },
    });
    this.hud.flush();
    void this.targetSpawnT;
    void this.lastHitT;
  }
  private jobsAt = 0;
  /** Aufträge von CURFEW: laufend mitzählen; ein erledigter meldet sich sofort */
  private watchJobs() {
    const now = performance.now() / 1000;
    if (now < this.jobsAt || !this.conn.nightTally || this.hud.get().result) return;
    this.jobsAt = now + 0.4;
    const t = this.conn.nightTally();
    if (!t) return;
    const old = this.hud.get().jobs,
      jobs = booksOf(this.onServer).night.jobs.map((job, k) => {
        const got = jobStep(job, t),
          done = got >= jobGoal(job);
        return { job, got, t: old[k] && got > old[k].got ? now : (old[k]?.t ?? 0), done };
      });
    if (old.length === jobs.length && jobs.every((j, k) => j.got === old[k].got)) return;
    if (old.length && jobs.some((j, k) => j.done && !old[k].done)) audio.curfewCue('rise');
    this.hud.patch({ jobs });
  }
  private fragLevel = 0;
  /** gleiches Objekt, solange sich nichts ändert (sonst zeichnete die Anzeige jedes Mal neu) */
  private curfewState: HudState['curfew'] = null;
  private curfewHud() {
    const cf = this.lastSnap?.cf,
      left = cf?.pw ? Math.ceil((cf.pw[1] - this.curfewTick()) / GAME.tickRate) : 0;
    const o = { squad: this.squadOf(this.you) ?? 0, dark: (cf?.s ?? 0) >= 2, light: this.torchOn && this.viewId === null, ride: this.riding(this.you), night: cf?.n ?? 0, power: Math.max(0, left) },
      c = this.curfewState;
    if (!c || (Object.keys(o) as (keyof typeof o)[]).some((k) => c[k] !== o[k])) this.curfewState = o;
    // Werkzeug, mit dem man einsteigt, für die nächste Nacht merken
    const info = this.lastSnap?.r.cf;
    if (info?.st === 0 && info.tool && !this.onServer) nightBook.setTool(info.tool[0]); // im Konto merkt es sich der Server
    this.watchJobs();
    // Treffer, der nicht perfekt war: leises Einrasten
    const chk = this.lastSnap?.r.cf?.chk;
    if (chk && chk[3] !== this.lastDrill) {
      this.lastDrill = chk[3];
      if (chk[2] === 1) audio.uiClick('click');
    }
    return this.curfewState;
  }

  // ------------------------------------------------------------------ Killcam

  private kcRec = new KillcamRecorder(GAME.tickRate);
  private kcPending: { plan: KillcamPlan; at: number; killer: string; weapon: string; hs: boolean ; who?: string; badge?: Badge } | null = null;
  private killcam: { plan: KillcamPlan; startedAt: number; lastT: number; killer: string; weapon: string; hs: boolean } | null = null;
  /** Eigene Figur: nur nach dem Tod und in der Killcam zu sehen */
  private ownBody: Remote | null = null;
  private dropOwnBody() {
    this.ownBody?.model?.dispose();
    if (this.ownBody) this.ownBody.model = null;
  }

  /** Killcam nur in Unranked/offline gegen Bots (nicht Ranked, nicht Zombie Escape, nicht Training) */
  private killcamAllowed() {
    return this.s.killcam && this.info?.mode === 'casual' && !this.bench;
  }

  private queueKillcam(killer: number, weapon: string, hs: boolean, npc: boolean) {
    if (npc || !killer || killer === this.you || !this.killcamAllowed() || !this.lastSnap) return;
    const plan = this.kcRec.plan(killer, this.you, this.lastSnap.t);
    if (!plan) return;
    // kurz den eigenen Tod zeigen, dann abspielen
    this.kcPending = { plan, at: performance.now() + 1100, killer: this.name(killer), weapon: WEAPON_BY_ID[weapon]?.name ?? weapon, hs, who: this.personOf(killer), badge: readBadge(this.nameOf.get(killer)) };
  }

  private startKillcam(k: NonNullable<Game['kcPending']>) {
    this.killcam = { plan: k.plan, startedAt: performance.now(), lastT: k.plan.from, killer: k.killer, weapon: k.weapon, hs: k.hs };
    this.hud.patch({ killcam: { killer: k.killer, weapon: k.weapon, hs: k.hs, who: k.who, badge: k.badge, progress: 0 } });
  }

  private endKillcam() {
    this.killcam = null;
    this.dropOwnBody();
    // Lebende Modelle wieder aus dem Live-Puffer setzen (nächstes Bild)
    for (const r of this.remotes.values()) {
      r.lastPos = null;
      r.model?.jumpCut();
    }
    this.hud.patch({ killcam: null });
  }

  /** Abspielzeitpunkt (Server-Tick); am Ende kurz stehen bleiben, dann beenden */
  private killcamTick() {
    const k = this.killcam!;
    const t = k.plan.from + ((performance.now() - k.startedAt) / 1000) * GAME.tickRate;
    const prog = Math.min(1, (t - k.plan.from) / (k.plan.to - k.plan.from));
    if (Math.abs(prog - (this.hud.get().killcam?.progress ?? 0)) > 0.02) this.hud.patch({ killcam: { ...this.hud.get().killcam!, progress: prog } });
    if (t > k.plan.to + GAME.tickRate * 0.8) queueMicrotask(() => this.killcam === k && this.endKillcam());
    return Math.min(t, k.plan.to);
  }

  /** Spieler, die in der Wiederholung vorkommen – einschließlich des eigenen (sonst nie gezeichneten) Körpers */
  private killcamRemotes(): Remote[] {
    const k = this.killcam!;
    const out: Remote[] = [];
    for (const id of this.kcRec.idsBetween(k.plan.from, k.plan.to)) {
      if (id === this.you) {
        if (this.ownBody) out.push(this.ownBody);
      } else {
        const r = this.remotes.get(id);
        if (r) out.push(r);
      }
    }
    // Wer nicht in der Wiederholung vorkommt, ist ausgeblendet
    for (const r of this.remotes.values()) if (!out.includes(r) && r.model) r.model.root.visible = false;
    return out;
  }

  /** Mündungsfeuer, Leuchtspuren und Schussgeräusch des Gegners in der Wiederholung */
  private killcamShots(rt: number) {
    const k = this.killcam!;
    for (const sh of this.kcRec.shotsBetween(k.lastT, rt)) {
      const def = weaponByIndex(sh.w);
      if (!def || def.category === 'knife' || def.category === 'grenade') continue;
      (sh.p === this.you ? this.ownBody : this.remotes.get(sh.p))?.model?.shot();
      const o = new THREE.Vector3(...sh.o);
      const first = sh.h[0] ? new THREE.Vector3(...sh.h[0]) : o.clone();
      const dir = first.clone().sub(o).normalize();
      const muzzle = o.clone().addScaledVector(dir, 0.6);
      muzzle.y -= 0.12;
      if (sh.p !== k.plan.killer) this.effects?.muzzleFlash(muzzle, 0.5, this.s.effects !== 'low');
      else {
        this.vm?.onShot(def);
        muzzle.copy(this.ownMuzzle(o, dir));
      }
      for (const h of sh.h.slice(0, 3)) this.effects?.tracer(muzzle, new THREE.Vector3(...h));
      audio.gunshot(def, o, sh.p === k.plan.killer);
    }
    k.lastT = rt;
  }

  /** Kamera im Auge des Gegners */
  private killcamView(): { eye: THREE.Vector3; yaw: number; pitch: number } | null {
    const k = this.killcam!;
    const s = this.kcRec.sample(k.plan.killer, this.killcamTick());
    if (!s) return null;
    const { A, B, f } = s;
    const x = A[1] + (B[1] - A[1]) * f,
      y = A[2] + (B[2] - A[2]) * f,
      z = A[3] + (B[3] - A[3]) * f;
    const duck = A[6] + (B[6] - A[6]) * f;
    return { eye: new THREE.Vector3(x, y + eyeHeight(duck), z), yaw: lerpAngle(A[4], B[4], f), pitch: A[5] + (B[5] - A[5]) * f };
  }

  /** Grundkurs (nur Offline-Training mit tutorial) */
  readonly tutorial: Tutorial | null;
  private tutorialProg = -1;
  private tutorialChanged(before: number) {
    const tu = this.tutorial!;
    const st = tu.state();
    if (tu.index !== before) {
      audio.uiClick(tu.done ? 'buy' : 'hover');
      this.hud.patch({ center: { text: tu.done ? 'Basic Training complete' : `✓ ${TUTORIAL_STEPS[before].title}`, sub: tu.done ? 'Weiter geht es mit „Offline gegen Bots“' : undefined, t: performance.now() / 1000, color: '#5ee6a8' } });
    }
    const q = Math.round(st.progress * 20);
    if (tu.index !== before || q !== this.tutorialProg) {
      this.tutorialProg = q;
      this.hud.patch({ tutorial: st });
    }
  }

  /** Schild über dem Kopf: auf der Insel für alle (auch über einem selbst), im Match nur für das eigene Team */
  private namePlate(r: Remote, ent: RosterEntry, show: boolean, team: Team) {
    const model = r.model!;
    if (!show) return model.setNameTag(null);
    const mine = r.id === this.you,
      hub = !!this.mapR?.hub,
      color = this.mateColor(r.id) ?? (hub ? '#f1f5f9' : team === 2 ? '#9fd8ff' : '#ffc89a');
    let lv = ent.bot ? undefined : ent.lv;
    if (mine && lv !== undefined) lv = this.ownLevel(lv, model.plate?.shown === 1);
    model.setNameTag({ name: ent.bot ? ent.name.replace(/^BOT /, '') : ent.name, color, lv, bot: !!ent.bot, sub: hub && ent.ti ? TITLE_BY_ID[ent.ti]?.name : undefined, match: !hub }, () => {
      if (mine) audio.uiClick('level');
      audio.play('case_find', mine ? null : model.root.position, { variant: Math.min(4, levelTier(ent.lv ?? 1)), gain: mine ? 0.7 : 0.9 });
    });
  }

  /** Eigene Stufe auf dem Schild: Was seit dem letzten Besuch dazukam, springt erst vor den eigenen Augen um */
  private ownLevel(lv: number, shown: boolean): number {
    const P = this.plateLv;
    if (P.shown === lv) return lv;
    P.shown ??= Number(localStorage.getItem('strike.schild.v1')) || lv;
    if (shown) P.since ||= performance.now();
    if (lv < P.shown || (P.since && performance.now() - P.since > 1400)) {
      P.shown = lv;
      P.since = 0;
    }
    if (P.shown === lv)
      try {
        localStorage.setItem('strike.schild.v1', String(lv));
      } catch {
        // ohne Speicher wird beim nächsten Mal noch einmal gefeiert
      }
    return P.shown;
  }
  private plateLv: { shown?: number; since: number } = { since: 0 };

  /** Steht zwischen Kamera und Kopf eine Wand? (5-mal je Sekunde geprüft) */
  private sees(r: Remote, x: number, y: number, z: number, now: number): boolean {
    if (r.seenAt === undefined || now - r.seenAt > 0.2) {
      r.seenAt = now + Math.random() * 0.05;
      r.seen = this.freeTo(x, y + 1.75, z);
    }
    return r.seen!;
  }
  private freeTo(x: number, y: number, z: number): boolean {
    const c = this.camera.position,
      d = Math.hypot(x - c.x, y - c.y, z - c.z);
    if (!this.world || d < 0.5) return true;
    const hit = this.world.raycast({ x: c.x, y: c.y, z: c.z }, { x: (x - c.x) / d, y: (y - c.y) / d, z: (z - c.z) / d }, d);
    return !hit || hit.t > d - 0.4;
  }

  mateColor(id: number): string | null {
    const m = this.info?.mode;
    return m === 'casual' || m === 'competitive' ? mateColor([...this.nameOf.values()], id) : (this.nameColor(id) ?? null);
  }

  /** Stelle des Zuges (x der Mitte) und geleerte Behälter für die Minimap */
  trainAt() {
    return this.mapR?.curfew?.trainAt ?? null;
  }
  boxEmpty(i: number) {
    return (this.lastSnap?.cf?.b[i] ?? 0) >= 100;
  }

  /** Minimap-Daten (für die HUD-Komponente) */
  minimapData() {
    const pred = this.pred;
    const out: { x: number; y: number; z: number; yaw: number; kind: 'me' | 'mate' | 'enemy' | 'npc' | 'bomb'; name?: string; color?: string }[] = [];
    if (pred?.alive) out.push({ x: pred.move.pos.x, y: pred.move.pos.y, z: pred.move.pos.z, yaw: this.input.yaw, kind: 'me' });
    const eye = this.lastEye;
    for (const r of this.remotes.values()) {
      if (!r.last || !(r.last[7] & PF.ALIVE)) continue;
      const team = this.nameOf.get(r.id)?.team ?? 0;
      if (this.conn.replay) {
        if (team) out.push({ x: r.last[1], y: r.last[2], z: r.last[3], yaw: r.last[4], kind: this.specId === r.id && !this.fly ? 'me' : 'mate', name: this.name(r.id), color: team === 1 ? '#ff9a3c' : '#4fb4ff' });
      } else if (this.ours(r.id) || this.hubPlay) out.push({ x: r.last[1], y: r.last[2], z: r.last[3], yaw: r.last[4], kind: this.specId === r.id && !pred?.alive ? 'me' : 'mate', name: this.name(r.id), color: this.mateColor(r.id) ?? undefined });
      else if (this.world && pred?.alive) {
        // Gegner nur, wenn gerade direkt sichtbar (keine zusätzlichen Informationen)
        const target = { x: r.last[1], y: r.last[2] + 1.5, z: r.last[3] };
        const dx = target.x - eye.x,
          dz = target.z - eye.z;
        const ang = Math.abs(angleDiff(this.input.yaw, Math.atan2(-dx, -dz)));
        if (ang < 1.2 && this.world.lineOfSight({ x: eye.x, y: eye.y, z: eye.z }, target)) out.push({ x: r.last[1], y: r.last[2], z: r.last[3], yaw: r.last[4], kind: 'enemy' });
      }
    }
    for (const n of this.npcs.values()) {
      const l = n.buf[n.buf.length - 1]?.s;
      if (l && l[6] !== 2 && pred && Math.hypot(l[2] - pred.move.pos.x, l[4] - pred.move.pos.z) < 30) out.push({ x: l[2], y: l[3], z: l[4], yaw: l[5], kind: 'npc' });
    }
    const watched = this.specId === null ? null : this.remotes.get(this.specId)?.last;
    const b = this.lastSnap?.r.bomb;
    if (b && (b.state === 1 || b.state === 2) && (this.team === 1 || this.conn.replay)) out.push({ x: b.x, y: b.y, z: b.z, yaw: 0, kind: 'bomb' });
    return { map: this.map, ct: this.lastSnap?.ct, points: out, place: this.map && pred?.alive ? placeName(this.map, pred.move.pos) : this.map && watched ? placeName(this.map, { x: watched[1], y: watched[2], z: watched[3] }) : '' };
  }

  get mapDef() {
    return this.map;
  }
  get youId() {
    return this.you;
  }
  get modeId() {
    return this.info?.mode;
  }
}

export { tmpV as _tmp };
