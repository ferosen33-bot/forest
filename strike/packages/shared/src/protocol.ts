/**
 * Netzwerkprotokoll zwischen Client und Server (Colyseus-Nachrichten, msgpack-kodiert).
 * Positionsdaten werden auf Zentimeter quantisiert und als kompakte Arrays übertragen.
 */
import type { Vec3 } from './math';
import type { ActId, CurfewInfo, CurfewResult, CurfewSnap, UseKind } from './sim/curfew';
import type { ShiftInfo, ShiftResult, ShiftSnap } from './sim/shift';
import type { GrenadeKind, HitRegion } from './weapons';
import type { MaterialId } from './world/types';

export type ModeId = 'competitive' | 'casual' | 'zombie' | 'practice' | 'deathmatch' | 'armsrace' | 'hub' | 'curfew' | 'shift';
/** Modi ohne Runden und Bombe, mit sofortigem Wiedereinstieg */
export const isFragMode = (m: string | undefined): m is 'deathmatch' | 'armsrace' => m === 'deathmatch' || m === 'armsrace';
export const MODE_NAMES: Record<ModeId, string> = {
  competitive: 'Ranked 5v5',
  casual: '5v5 Bombe',
  zombie: 'Zombie Escape',
  practice: 'Training',
  deathmatch: 'Deathmatch',
  armsrace: 'Wettrüsten',
  hub: 'Basis',
  curfew: 'Sperrstunde',
  shift: 'Letzte Schicht',
};
export type Team = 0 | 1 | 2;

/** Gesten auf der Basis */
export const EMOTES = ['wave', 'dance', 'cheer', 'fold', 'yes', 'no'] as const;
export type EmoteId = (typeof EMOTES)[number];
export const EMOTE_NAMES: Record<EmoteId, string> = { wave: 'Winken', dance: 'Tanzen', cheer: 'Jubeln', fold: 'Arme verschränken', yes: 'Ja', no: 'Nein' };
/** So lange dauert eine Geste (s); 0 = bis man weiterläuft */
export const EMOTE_TIME: Record<EmoteId, number> = { wave: 2.8, dance: 0, cheer: 3, fold: 0, yes: 2, no: 2.4 };

export const TEAM_NAMES: Record<'bomb' | 'zombie', Record<1 | 2, string>> = {
  bomb: { 1: 'RAVEN', 2: 'AEGIS' },
  zombie: { 1: 'ÜBERLEBENDE', 2: 'INFIZIERTE' },
};
/** Namen der beiden Seiten in einem Modus */
export const teamNames = (mode: ModeId) => (mode === 'curfew' ? CURFEW_TEAMS : mode === 'shift' ? SHIFT_TEAMS : mode === 'zombie' ? TEAM_NAMES.zombie : TEAM_NAMES.bomb);
const SHIFT_TEAMS: Record<1 | 2, string> = { 1: 'LETZTE SCHICHT', 2: 'DIE FLUT' };
const CURFEW_TEAMS: Record<1 | 2, string> = { 1: 'EINSTEIGER', 2: 'INFIZIERTE' };
export const TEAM_ROLE: Record<1 | 2, string> = { 1: 'Angreifer', 2: 'Verteidiger' };

export type Phase = 'warmup' | 'freeze' | 'live' | 'planted' | 'roundend' | 'halftime' | 'matchend' | 'countdown' | 'practice';

export interface RoundInfo {
  phase: Phase;
  /** Restzeit der aktuellen Phase in Sekunden */
  timeLeft: number;
  round: number;
  score: [number, number];
  /** Bombe: 0 = getragen, 1 = liegt, 2 = gelegt, 3 = entschärft, 4 = explodiert */
  bomb?: { state: number; x: number; y: number; z: number; carrier: number; timer: number; site: string; defuser: number; progress: number; /** 1 = Position/Träger für diesen Empfänger verborgen (Sichtbarkeitsfilter) */ h?: 1 };
  /** Zombie-Escape-Ziel */
  objective?: { label: string; progress: number; timer: number; stage: number; stages: number };
  /** Laufende Aktion des Empfängers (Legen/Entschärfen), 0..1 */
  action?: number;
  canBuy?: boolean;
  buyTimeLeft?: number;
  /** In dieser Runde gekauft und noch unbenutzt: kann in der Kaufzeit zurückgegeben werden */
  refund?: string[];
  /** So viele Mitspieler laden noch: Die Vorbereitung wartet auf sie (SPERRSTUNDE, LETZTE SCHICHT) */
  wait?: number;
  winner?: Team;
  reason?: string;
  halftimeIn?: number;
  /** Ranked: verbleibende Auszeiten je Team; `pause` = Team, dessen Auszeit gerade läuft */
  timeouts?: [number, number];
  pause?: Team;
  /** Laufende Verlängerung (1, 2 …); fehlt in der regulären Spielzeit */
  overtime?: number;
  /** Team, das mit der nächsten gewonnenen Runde das Match gewinnt (beide = 3) */
  matchPoint?: 1 | 2 | 3;
  mvp?: number;
  /** Deathmatch/Wettrüsten: Ziel (Abschüsse bzw. Stufen), eigene Stufe, Führender */
  frag?: { limit: number; level?: number; lead?: number; leadLevel?: number };
  /** Zombie Escape: Lage und persönliche Fähigkeiten des Empfängers */
  ze?: {
    humans: number;
    zombies: number;
    /** Runden-Mutation (siehe ZE_MUTATIONS) */
    mutation: string;
    /** Spieler-ID des letzten Überlebenden im „Letzten Gefecht“ */
    lastStand?: number;
    /** nur für Zombies: Sekunden bis der Sprung (E) bereit ist, 0 = bereit */
    leap?: number;
    /** nur für Zombies: Sekunden bis Ende der Erwachens-/Verwandlungsstarre */
    awaken?: number;
  };
  /** SPERRSTUNDE: Lage und Stand des Empfängers (sim/curfew.ts) */
  cf?: CurfewInfo;
  /** LETZTE SCHICHT: Lage und Stand des Empfängers (sim/shift.ts) */
  sf?: ShiftInfo;
}

/** Kompakter Spielerzustand im Snapshot:
 * [id, x, y, z, yaw, pitch, duck, flags, weaponIndex, hp, zombieClass]; nur beim Nachladen zusätzlich
 * [Fortschritt 0..1, geladene Patronen (negativ, wenn die Waffe nicht leergeschossen war)] */
export type PlayerSnap = [number, number, number, number, number, number, number, number, number, number, number, number?, number?];

export interface ReloadInfo {
  /** Fortschritt 0..1 */
  r: number;
  /** leergeschossen: es wird durchgeladen */
  empty: boolean;
  /** Zahl der Patronen, die in die Waffe kommen */
  n: number;
}
/** Sichtbarer Teil des Nachladens zwischen zwei Snapshots (null = lädt nicht nach) */
export function reloadBetween(a: PlayerSnap, b: PlayerSnap, f: number): ReloadInfo | null {
  const cur = f > 0.5 ? b : a;
  if (cur[11] === undefined || !cur[12]) return null;
  const same = a[8] === b[8] && a[11] !== undefined && b[11] !== undefined && b[11] >= a[11];
  return { r: same ? a[11]! + (b[11]! - a[11]!) * f : cur[11], empty: cur[12] > 0, n: Math.abs(cur[12]) };
}
/** Umstände eines Abschusses (Bits in kill.f) */
export const KF = {
  /** durch Rauch */
  SMOKE: 1,
  /** Schütze war geblendet */
  BLIND: 2,
  /** Scharfschützengewehr ohne Zielfernrohr */
  NOSCOPE: 4,
  /** Schütze war in der Luft */
  AIR: 8,
  /** Vorlage durch Blendgranate (as = Werfer) */
  FLASH_ASSIST: 16,
} as const;

export const PF = {
  ALIVE: 1,
  GROUND: 2,
  RELOAD: 4,
  FIRING: 8,
  BOMB: 16,
  DEFUSING: 32,
  PLANTING: 64,
  ZOOM: 128,
  WALK: 256,
  /** Granate: Stift gezogen / gerade geworfen */
  PIN: 512,
  THROWN: 1024,
  /** Messer oder Klauen: gerade zugeschlagen */
  MELEE: 2048,
  /** Zweite Art: Unterhandwurf bzw. schwerer Stich */
  ALT: 4096,
  /** Taschenlampe an */
  LIGHT: 8192,
} as const;

/** Sichtbare Armbewegung eines Spielers (0 = nichts, 1 = normal, 2 = Unterhandwurf bzw. Stich) */
export interface ActionInfo {
  pin: 0 | 1 | 2;
  thrown: 0 | 1 | 2;
  melee: 0 | 1 | 2;
}
export function actionOf(flags: number): ActionInfo {
  const kind = flags & PF.ALT ? 2 : 1;
  return { pin: flags & PF.PIN ? kind : 0, thrown: flags & PF.THROWN ? kind : 0, melee: flags & PF.MELEE ? kind : 0 };
}

/** NPC-Zombie: [id, type (ZOMBIE_TYPES), x, y, z, yaw, state(0 lauf,1 angriff,2 tot,3 klettert), hpFrac, Zustände (NF)?] */
export type NpcSnap = [number, number, number, number, number, number, number, number, number?];
/** Zustände eines NPC (Bits) */
export const NF = { BURN: 1, STUN: 2, CHARGE: 4, FUSE: 8 } as const;
/** Granate im Flug: [id, kindIndex, x, y, z] */
export type GrenadeSnap = [number, number, number, number, number];
/** Rauch: [id, x, y, z, Restzeit, 1 = Nebel der Bewässerung] */
export type SmokeSnap = [number, number, number, number, number, 1?];
/** Feuer: [id, x cm, y cm, z cm, Restzeit in 1/20 s, Bitmaske der brennenden Felder (fireCells)] – ganze Zahlen */
export type FireSnap = [number, number, number, number, number, number];
/** Waffe am Boden: [id, weaponIndex, x cm, y cm, z cm, Gierwinkel in Grad, Skin?] – ganze Zahlen, weil jede Zeile in jedem Snapshot steht */
export type DropSnap = [number, number, number, number, number, number, string?];
/** Trainingsziel: [index, x, y, z, hits] */
export type TargetSnap = [number, number, number, number, number];

export interface SelfState {
  pos: [number, number, number];
  vel: [number, number, number];
  onGround: boolean;
  duck: number;
  jumpHeld: boolean;
  /** Bewegungszustand für die Vorhersage: [Ermüdung, Treffer-Verlangsamung, Duck-Geschwindigkeit, Ducktaste gehalten] */
  mv?: [number, number, number, number];
  hp: number;
  armor: number;
  helmet: boolean;
  defuser: boolean;
  money: number;
  gun: {
    s1: [string, number, number] | null;
    s2: [string, number, number] | null;
    s3: [string, number, number] | null;
    gr: GrenadeKind[];
    active: number;
    sel: number;
    time: number;
    nextFire: number;
    reloadEnd: number;
    /** laufendes Nachladen: Patronen, davon noch offen, leergeschossen */
    ld: [number, number, 0 | 1];
    drawEnd: number;
    shotsFired: number;
    rY: number;
    rP: number;
    accum: number;
    lastShot: number;
    zoom: number;
    aH: boolean;
    a2H: boolean;
    pin: number;
    sc: number;
    ret: number;
    swAt: number;
    /** Verbesserungen: Nachladen, Schussabstand, Magazin (Faktoren) */
    mod?: [number, number, number];
  };
  flash: number;
  flashDur: number;
  spectate: number;
  bomb: boolean;
  /** Vorhersage-Hinweise: darf sich bewegen / schießen, freie Munition, Tempo-Faktor (Zombies) */
  cm: boolean;
  cf: boolean;
  bf: boolean;
  zs: number;
  /** Blickrichtung des letzten (Re-)Spawns – der Client übernimmt sie, sobald `sp` steigt */
  yaw: number;
  pitch: number;
  /** Spawn-Zähler */
  sp: number;
  /** Im Zug: Der Server führt die Position, der Client rechnet nichts voraus */
  ride?: 1;
  /** Nur für Tote: lebende Mitspieler zum Zuschauen
   * [id, Magazin, Reserve, Rüstung, Helm 1 + Entschärfer 2, Zielfernrohr-Stufe (-1 = aus), Rückstoß seitlich, hoch (Grad)] */
  mates?: [number, number, number, number, number, number, number, number][];
}

/** Ereignis der Fluchtroute: Nummer in `map.ze.events`, Tick der Ankündigung (sim/zeEvents.ts) */
export type ZeFx = [index: number, tick: number];

export interface Snapshot {
  t: number;
  ack: number;
  me: SelfState | null;
  pl: PlayerSnap[];
  npc?: NpcSnap[];
  gr?: GrenadeSnap[];
  sm?: SmokeSnap[];
  fi?: FireSnap[];
  tg?: TargetSnap[];
  dw?: DropSnap[];
  doors?: string[];
  /** Glasscheiben, eine Ziffer je Scheibe (sim/glass.ts); fehlt = alle heil */
  gl?: string;
  /** Schotts und Bewässerung (sim/controls.ts); fehlt = Grundstellung */
  ct?: number[];
  /** Ereignisse der Fluchtroute, die in dieser Runde begonnen haben; fehlt = keine */
  fx?: ZeFx[];
  /** SPERRSTUNDE: Abschnitt, Behälter, Beutel, Zug (sim/curfew.ts) */
  cf?: CurfewSnap;
  /** LETZTE SCHICHT: Meer, Geschosse, Pfützen, Fangarme (sim/shift.ts) */
  sf?: ShiftSnap;
  r: RoundInfo;
}

/** Funksprüche (Texte und Aufnahmen: tools/assets/prepare_radio.py, Regeln: sim/radio.ts) */
export type RadioId =
  | 'reload'
  | 'frag'
  | 'flash'
  | 'smoke'
  | 'fire'
  | 'enemy'
  | 'enemyA'
  | 'enemyB'
  | 'goA'
  | 'goB'
  | 'go'
  | 'plant'
  | 'plantedA'
  | 'plantedB'
  | 'defuse'
  | 'bombDown'
  | 'bombUp'
  | 'kill'
  | 'manDown'
  | 'hurt'
  | 'last'
  | 'win'
  | 'lose'
  | 'zRun'
  | 'zMany'
  | 'zHold'
  | 'help'
  | 'cover'
  | 'back'
  | 'hold'
  | 'follow'
  | 'clear'
  | 'yes'
  | 'no'
  | 'nice'
  // Absprachen der Bots (teamplay.ts)
  | 'save'
  | 'force'
  | 'execute'
  | 'fakeA'
  | 'fakeB'
  | 'rush'
  | 'keep'
  | 'gift';

/**
 * Bester Spieler der Runde. `why`: Ass (alle Gegner allein ausgeschaltet), als Letzter gegen mehrere gewonnen,
 * Bombe entschärft/gelegt oder die meisten Abschüsse. k = Abschüsse, d = Schaden, n = Zahl der Gegner (Ass, 1 gegen n).
 */
export interface RoundMvp {
  p: number;
  why: 'ace' | 'clutch' | 'defuse' | 'plant' | 'kills';
  k: number;
  d: number;
  n?: number;
}

export type SimEvent =
  | { e: 'shot'; p: number; w: number; o: [number, number, number]; h: [number, number, number][] }
  | { e: 'impact'; x: number; y: number; z: number; nx: number; ny: number; nz: number; m: MaterialId }
  /** c: 1 = Schnitt/Klaue, 2 = Explosion, 3 = Sturz, 4 = Feuer (fehlt = Kugel); n = Schrotkugeln, wenn mehr als eine traf */
  | { e: 'hit'; a: number; v: number; d: number; r: HitRegion; k: boolean; x: number; y: number; z: number; npc?: boolean; c?: 1 | 2 | 3 | 4; n?: number }
  /** f = besondere Umstände (KF) */
  | { e: 'kill'; a: number; v: number; w: string; hs: boolean; wb: boolean; as: number; npc?: boolean; f?: number }
  /** Schadensbericht nur für Spieler p: an Gegner ausgeteilt und von ihnen eingesteckt, je [Gegner, Schaden, Treffer] */
  | { e: 'report'; p: number; g: [number, number, number][]; t: [number, number, number][] }
  | { e: 'snd'; s: SoundId; x: number; y: number; z: number; p?: number }
  | { e: 'nade'; k: GrenadeKind; x: number; y: number; z: number }
  | { e: 'flash'; p: number; amount: number; dur: number }
  /** Chat: from/p = Name und ID des Absenders, at = sein Ort (nur im Team-Chat) */
  | { e: 'msg'; text: string; kind?: 'info' | 'warn' | 'round' | 'chat'; from?: string; p?: number; team?: boolean; at?: string }
  | { e: 'round'; phase: Phase; winner?: Team; reason?: string; mvp?: RoundMvp }
  /** Basis: ins Wasser gefallen · Geste · Zwischenziel k von `of` auf der Sprungstrecke nach t Sekunden */
  | { e: 'splash'; p: number; x: number; z: number }
  | { e: 'emote'; p: number; id: EmoteId }
  | { e: 'course'; p: number; k: number; of: number; t: number }
  /** Funkspruch m von Spieler p, Variante v (nur für das eigene Team); o = von Hand über das Funkmenü; at = Ort, um den es geht */
  | { e: 'radio'; p: number; m: RadioId; v: number; o?: 1; at?: string }
  /** Spieler p ist der Letzte seines Teams gegen n Gegner */
  | { e: 'clutch'; p: number; n: number }
  /** item mit Vorzeichen: „-“ = zurückgegeben, „>“ = für Mitspieler gekauft und hingelegt */
  | { e: 'buy'; p: number; item: string; ok: boolean; reason?: string }
  | { e: 'tgt'; i: number; d: number; r: HitRegion; dist: number }
  | { e: 'infect'; v: number; a: number }
  /** SPERRSTUNDE: Beute genommen (p) · Fang (a hat v erwischt, n Kopfgeld) · wieder Mensch · Ereignis beginnt (s 0) oder endet */
  | { e: 'loot'; p: number; i: number[]; k: UseKind | 7; s?: 1; x: number; y: number; z: number }
  | { e: 'catch'; a: number; v: number; n: number }
  | { e: 'reborn'; v: number }
  | { e: 'act'; k: ActId; s: 0 | 1 | 2; x: number; y: number; z: number; q?: number; p?: number }
  /** LETZTE SCHICHT: sichtbare Wirkung an a (und b), Größe r, ausgelöst von Spieler p */
  | { e: 'fx'; k: FxKind; a: [number, number, number]; b?: [number, number, number]; r?: number; p?: number }
  | { e: 'door'; id: string; open: boolean }
  /** Scheibe i springt (1) oder bricht (2), getroffen bei x/y/z aus Richtung d */
  | { e: 'glass'; i: number; s: 1 | 2; x: number; y: number; z: number; d: [number, number, number] }
  /** Granatenübung: Spieler p hat so geworfen; p teilt eine eigene Wurfstelle mit den anderen */
  | { e: 'thrown'; p: number; t: NadeThrow }
  | { e: 'spot'; p: number; s: NadePlan };

/**
 * zap Blitz a→b · blast Explosion · ring Druckwelle · bolt Blitzschlag vom Himmel · spit/splat Säure · slam Aufschlag ·
 * roar Gebrüll · ric Querschläger a→b · sever Fangarm getrennt · splash Gischt · climb Hand an der Reling · up gerettet · buddy Drohnenschuss a→b
 */
export type FxKind = 'zap' | 'blast' | 'ring' | 'bolt' | 'spit' | 'splat' | 'slam' | 'roar' | 'ric' | 'sever' | 'splash' | 'climb' | 'up' | 'buddy' | 'flare';

/** Wie man bei einem Wurf steht: ruhig, im Lauf, im Sprung, geduckt */
export type NadeStance = 0 | 1 | 2 | 3;
/** Ein Wurf der Granatenübung mit allem, was man zum Nachmachen und Nachrechnen braucht */
export interface NadeThrow {
  kind: GrenadeKind;
  lob: boolean;
  stance: NadeStance;
  /** Hier stand der Spieler (bei Lauf und Sprung: vor dem Anlauf) und dorthin sah er beim Loslassen */
  from: Vec3;
  yaw: number;
  pitch: number;
  /** Abwurfpunkt und Geschwindigkeit */
  pos: Vec3;
  vel: Vec3;
}
/** Eine Wurfstelle, wie Spieler sie speichern und teilen */
export interface NadePlan {
  name: string;
  kind: GrenadeKind;
  lob: boolean;
  stance: NadeStance;
  from: Vec3;
  yaw: number;
  pitch: number;
  /** Wo die Granate zündet */
  land: Vec3;
}

export type SoundId =
  | 'step'
  | 'land'
  | 'jump'
  | 'reload'
  | 'draw'
  | 'dry'
  | 'bounce'
  | 'plant'
  | 'planted'
  | 'defuse'
  | 'defused'
  | 'beep'
  | 'explode'
  | 'zgrowl'
  | 'zattack'
  | 'zdie'
  | 'pickup'
  | 'knife'
  | 'door'
  | 'switch'
  | 'gate'
  | 'gateshut'
  | 'roll'
  | 'rollshut'
  | 'gatehit'
  | 'gatebreak'
  | 'veil'
  | 'airlock'
  | 'breaker'
  | 'mist'
  | 'alarm'
  // SPERRSTUNDE
  | 'drill'
  | 'vault'
  | 'loot'
  | 'blackout'
  | 'horn'
  | 'train'
  | 'leave'
  | 'light'
  | 'perfect'
  | 'clank'
  | 'secret'
  | 'thud'
  | 'siren'
  | 'power'
  | 'tube'
  | 'lure'
  | 'stim'
  | 'sonar'
  | 'thermite'
  | 'scream';

export interface RosterEntry {
  id: number;
  name: string;
  team: Team;
  bot: boolean;
  kills: number;
  deaths: number;
  assists: number;
  hs: number;
  damage: number;
  score: number;
  mvps: number;
  money: number;
  ping: number;
  alive: boolean;
  connected: boolean;
  rank?: string;
  /** Waffen-Skins des Spielers (Waffen-ID → Skin-ID), nur abweichende */
  sk?: Record<string, string>;
  /** freigeschalteter Emblem-Rahmen */
  fr?: string;
  /** Stufe, Titel und Kartenbild (dossier.ts) */
  lv?: number;
  ti?: string;
  ca?: string;
  /** Handschuhe und Kleidung aus Kisten (Gegenstand-IDs) */
  gl?: string;
  of?: string;
  /** SPERRSTUNDE: Trupp (0–3), auch wenn der Spieler inzwischen infiziert ist */
  sq?: number;
  /** Aussehen im Team (0 … TEAM_LOOKS − 1); fehlt in älteren Aufzeichnungen */
  lk?: number;
  /** Ausrüstung, nur für das eigene Team: Panzerung (0, 1, 2 = mit Helm); Hauptwaffe; Pistole; Granaten; Entschärfer – mit „;“ getrennt */
  eq?: string;
}
export interface Equipment {
  armor: 0 | 1 | 2;
  primary: string;
  pistol: string;
  nades: GrenadeKind[];
  defuser: boolean;
}
export function parseEquipment(eq: string | undefined): Equipment | null {
  if (!eq) return null;
  const [a, w, q, g, d] = eq.split(';');
  return { armor: Number(a) as 0 | 1 | 2, primary: w ?? '', pistol: q ?? '', nades: (g ? g.split(',') : []) as GrenadeKind[], defuser: d === '1' };
}

export interface MatchInfo {
  matchId: string;
  mode: ModeId;
  ranked: boolean;
  mapId: string;
  you: number;
  tickRate: number;
  serverName?: string;
  rules: { roundsToWin: number; roundsPerHalf: number; friendlyFire: boolean };
}

export interface MatchResult {
  matchId: string;
  mode: ModeId;
  ranked: boolean;
  mapId: string;
  winner: Team;
  score: [number, number];
  rounds: number;
  durationSec: number;
  players: {
    id: number;
    userId?: string;
    name: string;
    team: Team;
    bot: boolean;
    kills: number;
    deaths: number;
    assists: number;
    hs: number;
    shots: number;
    hits: number;
    damage: number;
    mvps: number;
    abandoned: boolean;
    /** Abschüsse je Waffe */
    guns?: Record<string, number>;
  }[];
  /** SPERRSTUNDE: Beute je Trupp und Spieler */
  curfew?: CurfewResult;
  /** LETZTE SCHICHT: Ende des Laufs */
  shift?: ShiftResult;
}
/** Hat dieser Spieler gewonnen? In der SPERRSTUNDE gewinnt ein Trupp, sonst eine Seite */
export const matchWon = (r: Pick<MatchResult, 'winner' | 'curfew'>, p: { id: number; team: Team } | undefined): boolean =>
  !p ? false : r.curfew ? r.curfew.win >= 0 && r.curfew.players.some((x) => x[0] === p.id && x[1] === r.curfew!.win) : r.winner !== 0 && r.winner === p.team;

/** Client → Server */
export interface C2S {
  cmd: { c: unknown[] };
  buy: { item: string };
  team: { team: Team };
  chat: { text: string; team?: boolean };
  ping: { t: number };
}

/** Größte Gruppe, die zusammen suchen kann (ein volles Team) */
export const GROUP_MAX = 5;

/** Stand einer Gruppe (Server → Mitglied, Raum „group“) */
export interface GroupState {
  /** Beitrittscode, zugleich Raum-ID */
  code: string;
  you: number;
  leader: number;
  /** gemeinsame Ranked-Suche läuft */
  searching: boolean;
  /** Der Leiter spielt schon, und dort ist noch Platz: Wer kein Match hat, kann ihm folgen */
  follow?: boolean;
  members: { id: number; name: string; guest: boolean; rank: string | null; online: boolean; playing: boolean }[];
}

/** Verhältnis zu einem anderen Konto: befreundet, Anfrage gestellt, Anfrage bekommen, blockiert */
export type LinkState = 'friend' | 'out' | 'in' | 'blocked';
/** Zeile der Freundesliste; was jemand gerade tut, steht nur bei bestätigten Freunden */
export interface FriendEntry {
  id: string;
  name: string;
  state: LinkState;
  rank?: string;
  online?: boolean;
  /** Modus des laufenden Spiels; `solo`: Training oder gegen Bots */
  at?: string;
  ranked?: boolean;
  /** Man kann direkt dazustoßen */
  join?: boolean;
}
export interface SocialState {
  friends: FriendEntry[];
}
/** Einladung in die Gruppe eines Freundes; `mode`: Dort läuft schon ein Match */
export interface SocialInvite {
  name: string;
  code: string;
  mode?: string;
}

export const MSG = {
  CMD: 'c',
  SNAP: 's',
  EVENTS: 'e',
  INFO: 'i',
  ROSTER: 'r',
  RESULT: 'x',
  BUY: 'b',
  TEAM: 't',
  CHAT: 'h',
  PING: 'p',
  PONG: 'q',
  DROP: 'd',
  /** Client → Server nach Reconnect: INFO + Roster erneut anfordern */
  RESYNC: 'y',
  /**
   * Client → Server: „ich lese noch mit“ – höchstens 1×/s als Antwort auf empfangene Snapshots. Steht die Seite still
   * (Laden, Ruckler), bleibt es aus, und der Server legt eine Sendepause ein (siehe unreadMax in apps/server/src/ctx.ts).
   */
  ALIVE: 'al',
  /** Client → Server: Spieler melden { target: pid, reason } */
  REPORT: 'rp',
  /** Server → Client: Sprachchat-Konfiguration { ice: ICE-Server } */
  VOICE_CFG: 'vc',
  /** Server → Client: Spieler-IDs, mit denen eine Sprachverbindung erlaubt ist (Teammitglieder) */
  VOICE_PEERS: 'vp',
  /** beide Richtungen: WebRTC-Signalisierung { to | from, d } – der Server leitet nur innerhalb des Teams weiter */
  VOICE_SIGNAL: 'vs',
  /** Client → Server: Waffen-Skins { Waffen-ID: Skin-ID } (geprüft mit sanitizeSkins) */
  SKINS: 'sk',
  /** Client → Server: Emblem-Rahmen { id } (nur freigeschaltete, siehe rewards.ts) */
  FRAME: 'ef',
  /** Client → Server: Handschuhe und Kleidung { glove?, outfit? } (geprüft mit sanitizeWear, nur was man besitzt) */
  WEAR: 'wr',
  /** Client → Server: gewünschtes Aussehen je Team { 1?: 0–3, 2?: 0–3 } (geprüft mit sanitizeLooks) */
  LOOKS: 'lk',
  /** Client → Server: Ansage aus dem Funkmenü { id } (geprüft in Simulation.order) */
  ORDER: 'o',
  /**
   * Abstimmung im Team. Client → Server: { call: VoteKind, target?: pid } oder { yes: boolean }.
   * Server → Client: VoteState (mit `result`, wenn sie vorbei ist)
   */
  VOTE: 'v',
  /** Server → Client: { left } Sekunden bis zum Rauswurf wegen Untätigkeit; 0 = wieder aktiv */
  IDLE: 'id',
  /** Client → Server, nur auf der Basis: { to: Station } Schnellreise oder { emote: EmoteId } Geste */
  HUB: 'hb',
  /** Client → Server: Karte ist geladen, es kann losgehen (die Vorbereitung wartet darauf, siehe sim/crowd.ts) */
  READY: 'rd',
  /** LETZTE SCHICHT, Client → Server: ShiftWish (Karte, Stimme oder bereit) */
  SHIFT: 'sw',
  /** SPERRSTUNDE, Server → Client: NightTally des Empfängers, wenn sie sich geändert haben (Fortschritt der Aufträge) */
  TALLY: 'ty',
  /** Nach dem Ergebnis: Client → Server AgainWish, Server → Client AgainState (sim/crowd.ts) */
  AGAIN: 'ag',
} as const;

/** Wunsch an die Basis (siehe HubMode) */
export interface HubWish {
  to?: string;
  emote?: EmoteId;
}

export type VoteKind = 'kick' | 'surrender' | 'timeout';
export interface VoteState {
  kind: VoteKind;
  /** Namen des Antragstellers und (beim Rauswurf) des Betroffenen */
  by: string;
  target?: string;
  yes: number;
  no: number;
  need: number;
  /** verbleibende Sekunden */
  left: number;
  /** Der Empfänger darf (noch) abstimmen */
  can: boolean;
  result?: 'passed' | 'failed';
}

export const REPORT_REASONS = { aim: 'Cheat: Zielhilfe', wall: 'Cheat: Wallhack', grief: 'Absichtliches Sabotieren', abuse: 'Beleidigung' } as const;
export type ReportReasonId = keyof typeof REPORT_REASONS;
