import { useSyncExternalStore } from 'react';
import type { AgainState, Badge, GrenadeKind, ModeId, NadeSpot, NadeStance, RadioId, RosterEntry, RoundInfo, Job, RoundMvp, Team, UseKind, VoteState } from '@strike/shared';
import type { ConnStatus, ResultMsg } from '../net/connection';
import type { HubView } from './hubPlay';
import type { VoiceStatus } from '../net/voice';

/** Bester Spieler: so lange nach dem Rundenende erscheint die Einblendung, so lange bleibt sie (s) */
export const MVP_DELAY = 1.3;
export const MVP_SHOW = 4.7;

/** Team-Vorstellung zum Matchstart: Dauer (s) */
export const INTRO_SHOW = 5.5;

export interface KillEntry {
  id: number;
  killer: string;
  killerTeam: Team;
  victim: string;
  victimTeam: Team;
  weapon: string;
  hs: boolean;
  wb: boolean;
  mine: boolean;
  t: number;
  infect?: boolean;
  /** besondere Umstände (KF) */
  f?: number;
  /** Vorlage */
  assist?: string;
  assistTeam?: Team;
  /** SPERRSTUNDE: Farben von Täter, Opfer und Vorlage (sonst Teamfarben) */
  colors?: (string | undefined)[];
}

/** Schadensbericht: eine Zeile je Gegner */
export interface ReportRow {
  name: string;
  team: Team;
  bot: boolean;
  alive: boolean;
  /** ausgeteilt / eingesteckt: [Schaden, Treffer] */
  given: [number, number];
  taken: [number, number];
}

export interface ChatEntry {
  id: number;
  from?: string;
  text: string;
  team?: boolean;
  /** Ort des Absenders (nur Team-Chat) */
  at?: string;
  kind: 'info' | 'warn' | 'round' | 'chat';
  t: number;
}

export interface NadeHud {
  /** Vorschau der Flugbahn eingeschaltet */
  line: boolean;
  /** Die Wurfstellen der Bots werden noch gesucht */
  searching: boolean;
  /** Alle bekannten: der Bots, eigene (E…) und von Freunden (F…) */
  spots: NadeSpot[];
  /** Granate in der Hand */
  held: GrenadeKind | null;
  /** Wurfstelle, an der man steht */
  near: NadeSpot | null;
  /** Letzter Wurf, sobald er gezündet hat; `miss` = Abstand zum Ziel der Wurfstelle `spot` */
  last: { kind: GrenadeKind; stance: NadeStance; dist: number; time: number; spot: string | null; miss: number } | null;
  /** Letzter Wurf eines Freundes */
  friend: { name: string; kind: GrenadeKind; dist: number } | null;
  canBack: boolean;
  canSave: boolean;
  /** Es üben Freunde mit */
  canShare: boolean;
  /** Kurze Meldung (gespeichert, geteilt …) */
  note: string | null;
}

export interface HudState {
  status: ConnStatus;
  statusMsg: string;
  loading: boolean;
  /** Anteil der geladenen Dateien (0–1) */
  loadShare: number;
  /** Leistungstest: Fortschritt und Ergebnis (null = kein Test) */
  bench: { progress: number; phase: 'warmup' | 'run' | 'done'; result: import('./benchmark').BenchResult | null } | null;
  offline: boolean;
  /** Eine Aufzeichnung läuft: nur zuschauen */
  replay: boolean;
  connLabel: string;
  /** Nur auf der Basis */
  hub: HubView | null;
  mode: ModeId;
  ranked: boolean;
  mapId: string;
  mapName: string;
  you: number;
  team: Team;
  alive: boolean;
  hp: number;
  armor: number;
  helmet: boolean;
  defuser: boolean;
  bomb: boolean;
  money: number;
  weaponId: string;
  weaponName: string;
  mag: number;
  magMax: number;
  reserve: number;
  reloading: number; // 0..1 oder -1
  slots: { slot: number; id: string; name: string; active: boolean }[];
  grenades: string[];
  round: RoundInfo | null;
  roster: RosterEntry[];
  killfeed: KillEntry[];
  /** Leben der Mitspieler (0 = tot) und Zustand der Gegner (1 = lebt, 0 = tot) für die Teamleiste */
  vit: Record<number, number>;
  /** Schadensbericht nach dem Tod bzw. am Rundenende */
  report: { t: number; rows: ReportRow[] } | null;
  chat: ChatEntry[];
  /** Letzte Funksprüche des Teams (Untertitel) */
  radio: { id: number; name: string; team: Team; text: string; at?: string; t: number }[];
  /** Bester Spieler der Runde (Einblendung ab Zeitpunkt t) */
  mvp: (RoundMvp & { t: number; name: string; team: Team; weapon: string; rank?: string; frame?: string; who?: string }) | null;
  /** Team-Vorstellung zu Beginn der ersten Runde */
  intro: { t: number; team: 1 | 2; players: { id: number; name: string; bot: boolean; me: boolean; rank?: string; frame?: string; who: string; badge?: Badge }[] } | null;
  center: { text: string; sub?: string; t: number; color?: string } | null;
  hit: { t: number; hs: boolean; kill: boolean };
  /** letzter eigener Abschuss (Einblendung); n = Abschüsse in dieser Runde bzw. in diesem Leben */
  myKill: { t: number; name: string; team: Team; hs: boolean; n: number } | null;
  /** Die eigene Waffe wird gerade angesehen: Waffe und Lackierung */
  look: { weapon: string; skin?: string } | null;
  /** letzte eigene Vorlage */
  myAssist: { t: number; name: string } | null;
  damage: { angle: number; t: number; amount: number }[];
  /** zuletzt vom Feuer verletzt (s) */
  burnAt: number;
  /** Funkmenü offen (Ansagen in Tastenreihenfolge 1–9, 0) */
  radioMenu: readonly RadioId[] | null;
  flash: number;
  scoped: boolean;
  zoom: number;
  spread: number; // Pixel-Abstand fürs dynamische Fadenkreuz
  /** Mitspieler, dem man nach dem Tod zuschaut */
  spec: {
    id: number;
    name: string;
    team: Team;
    bot: boolean;
    rank?: string;
    frame?: string;
    first: boolean;
    hp: number;
    armor: number;
    helmet: boolean;
    kit: boolean;
    weapon: string;
    mag: number;
    reserve: number;
  } | null;
  zclass: number;
  action: number; // Legen/Entschärfen 0..1
  /** Was die Benutzen-Taste gerade tut: Waffe aufheben, Schalter drücken */
  pickup: string | null;
  showScoreboard: boolean;
  buyOpen: boolean;
  /** Granatenübung: Liste der Wurfstellen offen */
  nadeMenu: boolean;
  /** Granatenübung: Stand der Anzeige, sonst null */
  nade: NadeHud | null;
  chatOpen: null | 'all' | 'team';
  menuOpen: boolean;
  pointerLocked: boolean;
  debug: boolean;
  result: ResultMsg | null;
  /** Nach dem Ergebnis: wer noch eine Runde will (nur mit anderen) und die eigene Zusage */
  again: AgainState | null;
  agreed: { yes: boolean; busy: boolean; error: string };
  net: { ping: number; jitter: number; interpMs: number; snapHz: number; tick: number; predErr: number; predMax: number; corrections: number; pending: number; loss: number };
  perf: { fps: number; frameMs: number; p99: number; worst: number; calls: number; tris: number; scale: number; gpu: string };
  training: { shots: number; hits: number; hs: number; last: { dist: number; region: string; dmg: number } | null; speed: number; reactionMs: number | null };
  /** Trefferbild der letzten Salve (nur Übungsplatz) */
  spray: import('./spray').SprayState | null;
  /** Grundkurs (nur Training mit tutorial) */
  tutorial: import('./tutorial').TutorialState | null;
  /** Killcam läuft (Wiederholung aus Sicht des Gegners) */
  /** `who` = Person der Figur (cast.ts), fehlt bei Infizierten; `badge` nur bei echten Spielern */
  killcam: { killer: string; weapon: string; hs: boolean; progress: number; who?: string; badge?: Badge } | null;
  recoil: { pattern: [number, number][]; index: number; yaw: number; pitch: number } | null;
  inaccuracy: number;
  speed: number;
  serverName: string;
  /** Team-Sprachchat (nur online) */
  voice: VoiceStatus | null;
  /** Abstimmung im Team (bleibt nach dem Ergebnis kurz stehen) */
  vote: VoteState | null;
  /** Sekunden bis zum Rauswurf wegen Untätigkeit, 0 = keine Warnung */
  idleLeft: number;
  /** Zombie Escape: Nähe des nächsten Zombies 0 (weit) … 1 (direkt dran) – für Herzschlag und Warnrand */
  zNear: number;
  /** SPERRSTUNDE: eigener Trupp, Strom weg, Taschenlampe an, man sitzt im Zug, Lage der Nacht, Notstrom (Restzeit in s) */
  curfew: { squad: number; dark: boolean; light: boolean; ride: boolean; night: number; power: number } | null;
  /** LETZTE SCHICHT: Meeresspiegel (m, 0 = Hauptdeck), sonst null */
  sea: number | null;
  /** Fundkarten der letzten Sekunden */
  loot: LootCard[];
  /** SPERRSTUNDE: eigene Aufträge mit Stand; `t` = zuletzt vorgerückt (s) */
  jobs: { job: Job; got: number; t: number; done: boolean }[];
}
/** Was man gerade eingesteckt hat; `from` = woraus, `secret` = Geheimfach */
export interface LootCard {
  id: number;
  items: number[];
  from: UseKind | 7;
  secret: boolean;
  t: number;
}

export const initialHud = (): HudState => ({
  status: 'connecting',
  statusMsg: '',
  loading: true,
  loadShare: 0,
  bench: null,
  offline: false,
  replay: false,
  connLabel: '',
  hub: null,
  mode: 'practice',
  ranked: false,
  mapId: '',
  mapName: '',
  you: 0,
  team: 0,
  alive: false,
  hp: 0,
  armor: 0,
  helmet: false,
  defuser: false,
  bomb: false,
  money: 0,
  weaponId: '',
  weaponName: '',
  mag: 0,
  magMax: 0,
  reserve: 0,
  reloading: -1,
  slots: [],
  grenades: [],
  round: null,
  roster: [],
  killfeed: [],
  vit: {},
  report: null,
  chat: [],
  radio: [],
  mvp: null,
  intro: null,
  center: null,
  hit: { t: -10, hs: false, kill: false },
  myKill: null,
  look: null,
  myAssist: null,
  damage: [],
  burnAt: -9,
  radioMenu: null,
  flash: 0,
  scoped: false,
  zoom: 1,
  spread: 4,
  spec: null,
  zclass: 0,
  action: 0,
  pickup: null,
  showScoreboard: false,
  buyOpen: false,
  nadeMenu: false,
  nade: null,
  chatOpen: null,
  menuOpen: false,
  pointerLocked: false,
  debug: false,
  result: null,
  again: null,
  agreed: { yes: false, busy: false, error: '' },
  net: { ping: 0, jitter: 0, interpMs: 0, snapHz: 0, tick: 0, predErr: 0, predMax: 0, corrections: 0, pending: 0, loss: 0 },
  perf: { fps: 0, frameMs: 0, p99: 0, worst: 0, calls: 0, tris: 0, scale: 1, gpu: '' },
  training: { shots: 0, hits: 0, hs: 0, last: null, speed: 0, reactionMs: null },
  spray: null,
  tutorial: null,
  killcam: null,
  recoil: null,
  inaccuracy: 0,
  speed: 0,
  serverName: '',
  voice: null,
  vote: null,
  idleLeft: 0,
  zNear: 0,
  curfew: null,
  sea: null,
  loot: [],
  jobs: [],
});

export class HudStore {
  private state: HudState = initialHud();
  private listeners = new Set<() => void>();
  private dirty = false;

  get = () => this.state;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  /** Änderung vormerken (wird gebündelt per flush() an React gemeldet). */
  patch(p: Partial<HudState>) {
    this.state = { ...this.state, ...p };
    this.dirty = true;
  }
  /** sofort benachrichtigen (UI-Interaktionen) */
  set(p: Partial<HudState>) {
    this.patch(p);
    this.flush();
  }
  flush() {
    if (!this.dirty) return;
    this.dirty = false;
    for (const l of this.listeners) l();
  }
}

/** Waffe, durch deren Augen man gerade schaut: Abschusskamera, eigene oder die des Mitspielers */
export const shownWeapon = (x: Pick<HudState, 'killcam' | 'alive' | 'weaponId' | 'spec'>) => (x.killcam ? x.killcam.weapon : x.alive ? x.weaponId : (x.spec?.weapon ?? ''));

export function useHud<T>(store: HudStore, sel: (s: HudState) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()));
}
