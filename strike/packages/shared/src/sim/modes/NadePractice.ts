import { giveWeapon } from '../../gunplay';
import { MOVEMENT } from '../../config';
import type { UserCmd } from '../../input';
import { clamp, type Vec3 } from '../../math';
import { horizontalSpeed, newMoveState } from '../../movement';
import { type FlightPath, flightPath, type Grenade, launchGrenade } from '../../projectiles';
import type { NadePlan, NadeStance, NadeThrow } from '../../protocol';
import type { GrenadeKind } from '../../weapons';
import type { CollisionWorld } from '../../world/collision';
import { placeName } from '../../world/places';
import type { MapDef } from '../../world/types';
import { planThrow } from '../botNades';
import { holdPosts } from '../holdPosts';
import { searchLineups } from '../lineups';
import type { Simulation } from '../Simulation';
import type { SimPlayer } from '../types';
import { PracticeMode } from './PracticeMode';

/** Eine Wurfstelle mit dem Wurf, der von dort ankommt */
export interface NadeSpot {
  /** Kurzname, z. B. „A2“ (Bots), „E1“ (eigene), „F1“ (von Freunden) */
  id: string;
  /** Bombenplatz der Wurfstellen, die sich die Bots suchen; '' bei gespeicherten */
  site: string;
  kind: GrenadeKind;
  from: Vec3;
  yaw: number;
  pitch: number;
  lob: boolean;
  stance: NadeStance;
  /** Wo die Granate zündet */
  land: Vec3;
  /** Namen der Orte: Wurfstelle und Ziel */
  fromName: string;
  toName: string;
  /** Selbst vergebener Name und, bei Wurfstellen von Freunden, wer sie geteilt hat */
  name?: string;
  by?: string;
}

/** Wunsch eines Spielers in der Granatenübung */
export type NadeWish = { a: 'go'; s: NadePlan } | { a: 'back' } | { a: 'clear' } | { a: 'share'; s: NadePlan };

/** So nah steht man an einer Wurfstelle (m) */
export const SPOT_NEAR = 1.2;
/** Weiter daneben zählt ein Wurf nicht mehr als Versuch für diese Stelle (m) */
const SPOT_MISS = 7;
export const NADE_NAME_MAX = 28;
const ORDER: GrenadeKind[] = ['smoke', 'flash', 'frag', 'fire'];
/** Ab dieser Geschwindigkeit zählt ein Wurf als „im Lauf“ (m/s); darunter gilt die Stelle als Standplatz */
const STILL = 0.5;
/** So lange zurück darf der Anlauf begonnen haben (s) */
const RUN_UP = 4;
/** So lange wartet ein Sprung an eine Wurfstelle höchstens auf die Bestätigung des Browsers (s) */
const FACE_TIME = 1;

const vec = (raw: unknown): Vec3 | null => {
  const v = raw as Partial<Vec3> | null;
  if (!v || typeof v !== 'object') return null;
  const { x, y, z } = v;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) ? { x: x!, y: y!, z: z! } : null;
};
const inside = (map: MapDef, p: Vec3) => {
  const { min, max } = map.bounds;
  return p.x >= min.x && p.x <= max.x && p.z >= min.z && p.z <= max.z && p.y >= min.y - 1 && p.y <= max.y + 40;
};
const wrap = (a: number) => (a >= 0 && a < Math.PI * 2 ? a : ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2));

export const cleanNadeName = (raw: unknown) => (typeof raw === 'string' ? raw : '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '').trim().slice(0, NADE_NAME_MAX);

/** Prüft eine gespeicherte oder von einem Mitspieler geschickte Wurfstelle; null = unbrauchbar */
export function cleanPlan(raw: unknown, map: MapDef): NadePlan | null {
  const r = raw as Partial<NadePlan> | null;
  if (!r || typeof r !== 'object') return null;
  const from = vec(r.from),
    land = vec(r.land);
  if (!from || !land || !inside(map, from) || !inside(map, land)) return null;
  if (!ORDER.includes(r.kind!) || !Number.isFinite(r.yaw) || !Number.isFinite(r.pitch)) return null;
  const stance = ([0, 1, 2, 3] as const).find((s) => s === r.stance) ?? 0;
  return { name: cleanNadeName(r.name), kind: r.kind!, lob: r.lob === true, stance, from, yaw: wrap(r.yaw!), pitch: clamp(r.pitch!, -1.55, 1.55), land };
}

/** Gespeicherte Wurfstelle für Anzeige und Karte aufbereiten */
export const planSpot = (map: MapDef, s: NadePlan, id: string, by?: string): NadeSpot => ({ ...s, id, site: '', fromName: placeName(map, s.from), toName: placeName(map, s.land), ...(by && { by }) });

/** Flugbahn eines gemeldeten Wurfs nachrechnen: dieselbe Physik, also dieselbe Bahn */
export const throwPath = (world: CollisionWorld, t: NadeThrow): FlightPath => flightPath(world, { ...launchGrenade(world, 0, t.kind, 0, 0, t.pos, t.yaw, t.pitch, { x: 0, y: 0, z: 0 }, t.lob), pos: { ...t.pos }, vel: { ...t.vel } });

/** Wurfstellen, an denen man gerade steht */
export const spotsNear = (spots: readonly NadeSpot[], pos: Vec3): NadeSpot[] => spots.filter((o) => Math.hypot(o.from.x - pos.x, o.from.z - pos.z) < SPOT_NEAR && Math.abs(o.from.y - pos.y) < 1);

/** Zu welcher Wurfstelle gehört dieser Wurf, und wie weit ging er an ihrem Ziel vorbei? Wer ganz woanders hinwirft, meint sie nicht */
export function scoreThrow(spots: readonly NadeSpot[], t: NadeThrow, end: Vec3): { spot: NadeSpot; miss: number } | null {
  let best: { spot: NadeSpot; miss: number } | null = null;
  for (const spot of spotsNear(spots, t.from)) {
    const miss = Math.hypot(end.x - spot.land.x, end.z - spot.land.z);
    if (spot.kind === t.kind && miss < (best?.miss ?? SPOT_MISS)) best = { spot, miss };
  }
  return best;
}

/**
 * Granatenübung auf den Bombenmaps: ohne Gegner und Runden, jede Granate kommt sofort nach, nichts verletzt.
 * Die Simulation meldet jeden Wurf (`thrown`) und erfüllt geprüfte Wünsche (`request`) – im eigenen Browser wie für
 * Freunde, die bei einem Host mitüben. Suche der Bot-Wurfstellen und Vorschau rechnet jeder Browser selbst.
 */
export class NadePractice extends PracticeMode {
  readonly keepNades = true;
  readonly harmless = true;
  /** Wurfstellen, die sich die Bots suchen (lineups.ts); null = die Suche läuft noch */
  spots: NadeSpot[] | null = null;
  /** Letzter Wurf je Spieler */
  readonly last = new Map<number, NadeThrow>();
  /** Wo ein Spieler zuletzt ruhig am Boden stand */
  private stood = new Map<number, { pos: Vec3; at: number }>();
  private sharedAt = new Map<number, number>();

  constructor(private readonly s: Simulation) {
    super(s);
  }

  get world() {
    return this.s.world;
  }
  get map() {
    return this.s.map;
  }

  override update() {
    super.update();
    for (const p of this.s.players.values()) {
      if (!p.alive) continue;
      if (p.move.pos.y < this.s.map.bounds.min.y - 5) this.s.spawnPlayer(p, undefined, true);
      if (p.move.onGround && horizontalSpeed(p.move) < STILL) this.stood.set(p.id, { pos: { ...p.move.pos }, at: this.s.time });
    }
  }

  override onLeave(p?: SimPlayer) {
    if (!p) return;
    for (const m of [this.last, this.stood, this.sharedAt]) m.delete(p.id);
  }

  /** Wurfstellen suchen, höchstens `ms` Millisekunden; true = fertig */
  search(ms: number): boolean {
    if (this.spots) return true;
    const { s } = this;
    const found = searchLineups(s, (si, c, ri) => holdPosts(s, si, c, ri), ms);
    if (!found) return false;
    const n: Record<string, number> = {};
    this.spots = s.glass.whole(() =>
      found.flatMap(({ si, spot }): NadeSpot[] => {
        const eye = s.eyeAt(spot.from);
        const plan = planThrow(s.world, eye, spot.target, spot.kind, 4);
        if (!plan) return [];
        const site = s.map.bombsites[si].name;
        n[site] = (n[site] ?? 0) + 1;
        return [{ ...planSpot(s.map, { name: '', kind: spot.kind, from: spot.from, yaw: wrap(plan.yaw), pitch: plan.pitch, lob: plan.lob, stance: 0, land: plan.land }, `${site}${n[site]}`), site }];
      }),
    );
    return true;
  }

  override equip(p: SimPlayer) {
    super.equip(p);
    p.gun.grenades = [...ORDER];
    giveWeapon(p.gun, p.team === 2 ? 'm4' : 'ak');
    this.hold(p, 'smoke');
  }

  /** Granate in die Hand nehmen */
  private hold(p: SimPlayer, kind: GrenadeKind) {
    const g = p.gun;
    if (!g.grenades.includes(kind)) g.grenades.push(kind);
    if (g.active !== 4) g.returnSlot = g.active;
    g.active = 4;
    g.grenadeSel = g.grenades.indexOf(kind);
    g.pin = 0;
    g.switchAt = 0;
    g.reloadEnd = 0;
    g.zoom = -1;
    g.drawEnd = g.nextFire = g.time + 0.25;
  }

  onThrow(p: SimPlayer, g: Grenade, lob: boolean) {
    const { move } = p,
      { time } = this.s;
    const stance: NadeStance = !move.onGround ? 2 : horizontalSpeed(move) > STILL ? 1 : move.duck > 0.5 ? 3 : 0;
    // Bei Lauf und Sprung zählt, wo der Anlauf begann: Dorthin stellt man sich zum Nachmachen
    const s = stance === 1 || stance === 2 ? this.stood.get(p.id) : undefined;
    const from = s && time - s.at < RUN_UP ? { ...s.pos } : { ...move.pos };
    const t: NadeThrow = { kind: g.kind, lob, stance, from, yaw: wrap(p.yaw), pitch: p.pitch, pos: { ...g.pos }, vel: { ...g.vel } };
    this.last.set(p.id, t);
    this.s.events.push({ e: 'thrown', p: p.id, t });
  }

  /** Flugbahn, wenn der Spieler jetzt so werfen würde */
  preview(eye: Vec3, vel: Vec3, kind: GrenadeKind, yaw: number, pitch: number, lob: boolean, world: CollisionWorld = this.s.world): FlightPath {
    return flightPath(world, launchGrenade(world, 0, kind, 0, 0, eye, yaw, pitch, vel, lob));
  }

  /**
   * Wunsch eines Spielers. Kommt auch von Freunden über das Netz, deshalb wird alles geprüft: Ein Sprung geht nur an
   * Stellen, an denen man stehen kann. false = abgelehnt
   */
  request(p: SimPlayer, raw: unknown): boolean {
    const r = raw as { a?: unknown; s?: unknown } | null;
    if (!r || typeof r !== 'object') return false;
    switch (r.a) {
      case 'go': {
        const s = cleanPlan(r.s, this.s.map);
        return !!s && this.goTo(p, s);
      }
      case 'back': {
        const t = this.last.get(p.id);
        return !!t && this.goTo(p, t);
      }
      case 'clear':
        this.clear();
        if (this.s.players.size > 1) this.s.msg(`${p.name} hat aufgeräumt`);
        return true;
      case 'share': {
        const s = cleanPlan(r.s, this.s.map);
        if (!s || this.s.time - (this.sharedAt.get(p.id) ?? -9) < 1) return false;
        this.sharedAt.set(p.id, this.s.time);
        this.s.events.push({ e: 'spot', p: p.id, s });
        return true;
      }
      default:
        return false;
    }
  }

  /** An eine Wurfstelle springen: Granate in der Hand, Blick wie beim Wurf */
  goTo(p: SimPlayer, o: Pick<NadePlan, 'from' | 'yaw' | 'pitch' | 'kind'>): boolean {
    if (!p.alive || !this.stands(o.from)) return false;
    p.move = newMoveState({ ...o.from });
    p.move.onGround = true;
    p.yaw = wrap(o.yaw);
    p.pitch = o.pitch;
    p.queue.length = 0;
    // gilt für den Browser wie ein Einstieg: Position und Blick werden hart übernommen
    p.spawnCount = (p.spawnCount ?? 0) + 1;
    p.spawnAim = { yaw: p.yaw, pitch: p.pitch };
    p.face = { yaw: p.yaw, pitch: p.pitch, tick: this.s.tick, until: this.s.time + FACE_TIME };
    this.stood.set(p.id, { pos: { ...o.from }, at: this.s.time });
    this.hold(p, o.kind);
    // Rauch, in dem man jetzt stünde, verdeckt Zielkreis und Ziel: weg damit. Aller andere bleibt liegen
    const eye = this.s.eyeAt(o.from),
      { smokes } = this.s;
    for (let i = smokes.length - 1; i >= 0; i--) if (smokes[i].vol.body(eye.x, eye.y, eye.z, 1) > 0) smokes.splice(i, 1);
    return true;
  }

  /** Kann man hier stehen: Boden unter den Füßen und kein Hindernis im Körper? */
  private stands(at: Vec3): boolean {
    const { world } = this.s,
      r = MOVEMENT.hullRadius;
    return world.supportHeight(at.x, at.z, r, at.y - 0.4, at.y + 0.3) > -Infinity && !world.hullOverlaps(at.x, at.y + 0.35, at.z, r - 0.02, 1.2);
  }

  /** Aufräumen: Rauch, Feuer und fliegende Granaten weg, Scheiben heil */
  clear() {
    this.s.clearUtility();
    for (const p of this.s.players.values()) p.flashUntil = 0;
    this.last.clear();
  }
}

/**
 * Nach einem Sprung an eine Wurfstelle sind bei Freunden noch Eingaben mit dem alten Blick unterwegs. Bis der Browser den
 * neuen übernommen hat, bleibt der Spieler dort stehen und sieht dorthin, wo er hinsehen soll.
 */
export function holdFace(p: SimPlayer, cmd: UserCmd, time: number): UserCmd {
  const f = p.face!;
  const same = Math.abs(((cmd.yaw - f.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 2e-3 && Math.abs(cmd.pitch - f.pitch) < 2e-3;
  // Das Bild vom selben Tick ist schon vor dem Sprung verschickt: Erst ein späteres zeigt ihn
  if (same || cmd.viewTick > f.tick || time > f.until) {
    p.face = undefined;
    return cmd;
  }
  return { ...cmd, buttons: 0, yaw: f.yaw, pitch: f.pitch, sw: 0, click: undefined };
}
