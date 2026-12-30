import type { GunState } from '../gunplay';
import type { UserCmd } from '../input';
import type { Vec3 } from '../math';
import type { MoveState } from '../movement';
import type { Badge } from '../dossier';
import type { MatchResult, ModeId, RadioId, RoundInfo, Team } from '../protocol';
import type { RoundConfig } from '../config';
import type { Wear } from '../items';
import type { LookWish } from '../looks';
import type { Grenade } from '../projectiles';
import type { GrenadeKind } from '../weapons';
import type { Wish } from './tactics';

export interface PlayerStats {
  kills: number;
  deaths: number;
  assists: number;
  hs: number;
  shots: number;
  hits: number;
  damage: number;
  mvps: number;
  score: number;
  roundKills: number;
  teamKills: number;
  teamDamage: number;
  /** Abschüsse je Waffe, Horden eingeschlossen (dossier.ts) */
  guns: Record<string, number>;
}

export const newStats = (): PlayerStats => ({
  kills: 0,
  deaths: 0,
  assists: 0,
  hs: 0,
  shots: 0,
  hits: 0,
  damage: 0,
  mvps: 0,
  score: 0,
  roundKills: 0,
  teamKills: 0,
  teamDamage: 0,
  guns: {},
});

export interface SimPlayer {
  id: number;
  name: string;
  team: Team;
  bot: boolean;
  skill: number;
  userId?: string;
  rankLabel?: string;
  /** Waffen-Skins (kosmetisch), siehe skins.ts */
  skins?: Record<string, string>;
  /** Emblem-Rahmen (kosmetisch), siehe rewards.ts */
  frame?: string;
  /** Stufe, Titel und Kartenbild (nur Anzeige), siehe dossier.ts */
  badge?: Badge;
  /** Handschuhe und Kleidung (kosmetisch), siehe items.ts */
  wear?: Wear;
  /** Aussehen auf der eigenen Seite, siehe looks.ts */
  look: number;
  lookWish?: LookWish;
  /** Zählt (Re-)Spawns – Client erkennt daran Teleports zu Rundenbeginn */
  spawnCount?: number;
  /**
   * Blick beim letzten Einstieg. Der Client übernimmt ihn, sobald `spawnCount` steigt; `yaw` taugt dafür nicht, denn
   * bis zum nächsten Spielstand hat oft schon ein Befehl mit dem alten Blick den neuen überschrieben.
   */
  spawnAim?: { yaw: number; pitch: number };
  /** Nach einem Sprung in der Granatenübung: dieser Blick gilt, bis der Browser ihn übernommen hat (NadePractice.holdFace) */
  face?: { yaw: number; pitch: number; tick: number; until: number };
  move: MoveState;
  yaw: number;
  pitch: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  armor: number;
  helmet: boolean;
  defuser: boolean;
  money: number;
  gun: GunState;
  queue: UserCmd[];
  lastSeq: number;
  /** Augpunkte nach den beiden vorigen Kommandos (für Klicks zwischen zwei Ticks) */
  trail: [Vec3, Vec3];
  tokens: number;
  lastButtons: number;
  stats: PlayerStats;
  roundDamage: Map<number, number>;
  /** In dieser Runde an Gegner ausgeteilt: Gegner → [Schaden, Treffer] (Schadensbericht) */
  dealt: Map<number, [number, number]>;
  /** In dieser Runde gekauft (für die Rückgabe) */
  bought: { item: string; price: number; armor: number }[];
  /** Wer zuletzt geblendet hat (Vorlage durch Blendgranate) */
  flashBy?: number;
  flashUntil: number;
  flashDur: number;
  connected: boolean;
  ping: number;
  respawnAt: number;
  /** Zombie-Klasse: 0 = Mensch, 1 = Mutterzombie, 2 = infiziert */
  zclass: number;
  hasBomb: boolean;
  action: { kind: 'plant' | 'defuse'; progress: number } | null;
  lastFireTick: number;
  /** letzter Schlag mit Messer/Klauen und letzte Granate (für die Bewegung der Figur) */
  lastMelee: { tick: number; heavy: boolean };
  lastLob: boolean;
  walking: boolean;
  stepDist: number;
  knock: Vec3;
  abandoned: boolean;
  disconnectedAt: number;
  /** Letzter Schaden durch Fallen/Teamkill-Schutz etc. */
  lastHurtBy: number;
  /** Spawnschutz bis (Simulationszeit) */
  protectUntil: number;
  /** Sekunden ohne eigene Eingabe, während der Spieler handeln könnte (nur Menschen) */
  idle: number;
  /** hat seit dem (Wieder-)Verbinden schon wirklich etwas getan; leere Befehle schickt die Seite auch, während sie noch lädt */
  acted: boolean;
  /** Drehungen seit dem Erscheinen: Die ersten stammen vom Übernehmen der Startblickrichtung, nicht vom Spieler */
  turns: number;
  /** Zusätzlicher Geschwindigkeitsfaktor des Modus (Zombie Escape: Raserei, Letztes Gefecht). Fließt in die Vorhersage (me.zs). */
  speedBonus?: number;
  /** Zombie Escape: Sprung des Zombies wieder bereit ab (Simulationszeit) */
  leapReady?: number;
  /** SPERRSTUNDE: Trupp (0–3). Bleibt auch als Infizierter: Man schadet dem eigenen Trupp nie. */
  squad?: number;
  /** Taschenlampe an */
  light?: boolean;
  /** Sitzt im Zug: unangreifbar, unsichtbar für Gegner, der Modus führt die Position */
  safe?: boolean;
  /** Feste Plätze (seats.ts): Ein Bot vertritt diesen Menschen, solange er getrennt ist; der Platz bleibt ihm */
  away?: Pick<SimPlayer, 'name' | 'userId' | 'skins' | 'frame' | 'badge' | 'wear' | 'lookWish'>;
  brain?: unknown;
}

export interface SimOptions {
  mode: ModeId;
  mapId: string;
  ranked?: boolean;
  seed?: number;
  round?: Partial<RoundConfig>;
  friendlyFire?: boolean;
  /** Warm-up überspringen (Tests, Offline-Training) */
  skipWarmup?: boolean;
  /** Erwartete Spielerzahl (Matchmaking): Warm-up endet früher, sobald alle verbunden sind. */
  expectedPlayers?: number;
  botSkill?: number;
  /** Mit mode 'practice' auf einer Bombenmap: Granatenübung statt Bombenspiel */
  nades?: boolean;
  /** SPERRSTUNDE: Lage der Nacht (Nummer in NIGHTS); sonst ausgelost */
  night?: number;
  /** LETZTE SCHICHT: Schichtstufe (Nummer in TIERS) */
  tier?: number;
  /** Deathmatch: Abschüsse bis zum Sieg (Standard FRAG.dmLimit) */
  fragLimit?: number;
  /** Serverseitiger Sichtbarkeitsfilter für Snapshots (Anti-Wallhack). Nur Bombenmodi, nur auf dem Server sinnvoll. */
  visibilityFilter?: boolean;
}

export interface GameMode {
  readonly id: ModeId;
  start(): void;
  update(dt: number): void;
  onJoin(p: SimPlayer): void;
  onLeave(p: SimPlayer): void;
  /** Feste Plätze: Ein neuer Mensch sitzt hier (`new`), derselbe ist zurück (`back`), oder ein Bot spielt weiter (`bot`) */
  onSeat?(p: SimPlayer, who: 'new' | 'back' | 'bot'): void;
  canMove(p: SimPlayer): boolean;
  canFire(p: SimPlayer): boolean;
  canBuy(p: SimPlayer): boolean;
  buyFree(): boolean;
  onKill(killer: SimPlayer | null, victim: SimPlayer, weapon: string): void;
  /** Darf a dem Spieler v Schaden zufügen? */
  allowDamage(a: SimPlayer, v: SimPlayer): number;
  /** `pressed`: Tasten, die in diesem Schritt neu gedrückt wurden */
  onUse(p: SimPlayer, holding: boolean, pressed?: number): void;
  /** Granate ist gezündet (für die Bots: was nach Angriff klingt) */
  onNade?(kind: GrenadeKind, pos: Vec3, owner: SimPlayer | null): void;
  /** Granate wurde geworfen */
  onThrow?(p: SimPlayer, g: Grenade, lob: boolean): void;
  /** Zombie Escape: Krallenhieb auf eine Wand · Wunsch eines Bots, ein Tor zu schließen · Aufschlag der Wegsuche */
  onClaw?(p: SimPlayer, at: Vec3): void;
  gateWish?(p: SimPlayer): Wish | null;
  readonly pathCost?: Float32Array;
  /** Geworfene Granaten kommen sofort nach */
  readonly keepNades?: boolean;
  /** Nichts verletzt (auch kein Sturz) */
  readonly harmless?: boolean;
  /** Etwas war zu hören: Ort, Reichweite in m und Verursacher (SPERRSTUNDE: lockt Infizierte an) */
  onNoise?(at: Vec3, range: number, by: SimPlayer | null): void;
  /** Liegt dieser Punkt gerade im Dunkeln? */
  dark?(at: Vec3): boolean;
  /** Taschenlampen erlaubt */
  readonly torch?: boolean;
  /** Bot: diesen Gegner lässt er gerade in Ruhe (weit weg, es lohnt den Lärm nicht) */
  botSpares?(p: SimPlayer, foe: SimPlayer): boolean;
  /** Bot: weiterlaufen (und einsteigen), statt für dieses Ziel stehen zu bleiben */
  botRuns?(p: SimPlayer, npc: boolean, foe: SimPlayer | null): boolean;
  /** LETZTE SCHICHT: nachgeladen · durch so viele Gegner geht eine Kugel hindurch */
  onReload?(p: SimPlayer): void;
  pierce?(p: SimPlayer): number;
  /** Jede Waffe ist für jedes Team käuflich */
  readonly allWeapons?: boolean;
  /** Ansage aus dem Funkmenü. true = Bots im Team richten sich danach */
  onOrder?(p: SimPlayer, id: RadioId): boolean;
  /** Läuft gerade gewertetes Spiel (nicht Aufwärmen, Pause, Ende)? */
  inPlay(): boolean;
  roundInfo(forPlayer: SimPlayer | null): RoundInfo;
  readonly finished: boolean;
}

export const countGun = (s: PlayerStats, weapon: string) => {
  s.guns[weapon] = (s.guns[weapon] ?? 0) + 1;
};

/** Zeile eines Spielers im Endergebnis */
export const resultRow = (p: SimPlayer): MatchResult['players'][number] => ({
  id: p.id,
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
  abandoned: false,
  // Für Bots zählt niemand mit
  ...(!p.bot && { guns: { ...p.stats.guns } }),
});
