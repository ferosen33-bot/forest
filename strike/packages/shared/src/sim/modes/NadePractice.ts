import { giveWeapon } from '../../gunplay';
import type { Vec3 } from '../../math';
import { newMoveState } from '../../movement';
import { type FlightPath, flightPath, type Grenade, launchGrenade } from '../../projectiles';
import type { GrenadeKind } from '../../weapons';
import { placeName } from '../../world/places';
import { planThrow } from '../botNades';
import { holdPosts } from '../holdPosts';
import { searchLineups } from '../lineups';
import type { Simulation } from '../Simulation';
import type { SimPlayer } from '../types';
import { PracticeMode } from './PracticeMode';

/** Eine Wurfstelle der Bots mit dem Wurf, der von dort ankommt */
export interface NadeSpot {
  /** Kurzname, z. B. „A2“ */
  id: string;
  site: string;
  kind: 'smoke' | 'flash';
  from: Vec3;
  yaw: number;
  pitch: number;
  lob: boolean;
  /** Wo die Granate zündet */
  land: Vec3;
  /** Namen der Orte: Wurfstelle und Ziel */
  fromName: string;
  toName: string;
}

/** Der letzte eigene Wurf */
export interface NadeThrow {
  n: number;
  kind: GrenadeKind;
  lob: boolean;
  /** Zeitpunkt (Simulationszeit) */
  at: number;
  pos: Vec3;
  yaw: number;
  pitch: number;
  path: FlightPath;
  /** Wurfstelle, von der geworfen wurde, und Abstand des Zündpunkts zu ihrem Ziel (m) */
  spot: string | null;
  miss: number;
}

/** So nah steht man an einer Wurfstelle (m) */
export const SPOT_NEAR = 1.2;
/** Weiter daneben zählt ein Wurf nicht mehr als Versuch für diese Stelle (m) */
const SPOT_MISS = 7;
const ORDER: GrenadeKind[] = ['smoke', 'flash', 'frag', 'fire'];

/**
 * Granatenübung auf den Bombenmaps: ohne Gegner und Runden, jede Granate kommt sofort nach, nichts verletzt.
 * Zeigt die Wurfstellen, die sich die Bots suchen (lineups.ts), und rechnet jede Flugbahn mit der Physik des Spiels.
 * Läuft nur im Browser: `goTo`, `back` und `clear` ruft die Oberfläche direkt auf.
 */
export class NadePractice extends PracticeMode {
  readonly keepNades = true;
  readonly harmless = true;
  /** null = die Suche läuft noch */
  spots: NadeSpot[] | null = null;
  last: NadeThrow | null = null;
  private count = 0;

  constructor(private readonly s: Simulation) {
    super(s);
  }

  get world() {
    return this.s.world;
  }

  override update() {
    super.update();
    if (!this.spots) this.search(SEARCH_MS);
    for (const p of this.s.players.values()) if (p.alive && p.move.pos.y < this.s.map.bounds.min.y - 5) this.s.spawnPlayer(p, undefined, true);
  }

  /** Wurfstellen suchen, höchstens `ms` Millisekunden; true = fertig */
  search(ms: number): boolean {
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
        return [{ id: `${site}${n[site]}`, site, kind: spot.kind, from: spot.from, yaw: plan.yaw, pitch: plan.pitch, lob: plan.lob, land: plan.land, fromName: placeName(s.map, spot.from), toName: placeName(s.map, plan.land) }];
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
    const path = flightPath(this.s.world, g);
    // Wer von einer Wurfstelle aus ganz woanders hinwirft, meint nicht ihr Ziel
    let spot: NadeSpot | null = null,
      miss = SPOT_MISS;
    for (const o of this.near(p.move.pos)) {
      if (o.kind !== g.kind) continue;
      const d = Math.hypot(path.end.x - o.land.x, path.end.z - o.land.z);
      if (d < miss) (spot = o), (miss = d);
    }
    this.last = { n: ++this.count, kind: g.kind, lob, at: this.s.time, pos: { ...p.move.pos }, yaw: p.yaw, pitch: p.pitch, path, spot: spot?.id ?? null, miss: spot ? miss : 0 };
  }

  /** Wurfstellen, an denen man gerade steht */
  near(pos: Vec3): NadeSpot[] {
    return (this.spots ?? []).filter((o) => Math.hypot(o.from.x - pos.x, o.from.z - pos.z) < SPOT_NEAR && Math.abs(o.from.y - pos.y) < 1);
  }

  /** Flugbahn, wenn der Spieler jetzt so werfen würde */
  preview(eye: Vec3, vel: Vec3, kind: GrenadeKind, yaw: number, pitch: number, lob: boolean): FlightPath {
    return flightPath(this.s.world, launchGrenade(this.s.world, 0, kind, 0, 0, eye, yaw, pitch, vel, lob));
  }

  /** Zu einer Wurfstelle springen: Granate in der Hand, Blick wie beim Wurf */
  goTo(p: SimPlayer, id: string): boolean {
    const o = this.spots?.find((x) => x.id === id);
    if (!o || !p.alive) return false;
    this.place(p, o.from, o.yaw, o.pitch, o.kind);
    return true;
  }

  /** Zurück an die Stelle des letzten Wurfs, mit derselben Blickrichtung */
  back(p: SimPlayer): boolean {
    const l = this.last;
    if (!l || !p.alive) return false;
    this.place(p, l.pos, l.yaw, l.pitch, l.kind);
    return true;
  }

  /** Aufräumen: Rauch, Feuer und fliegende Granaten weg, Scheiben heil */
  clear() {
    this.s.clearUtility();
    for (const p of this.s.players.values()) p.flashUntil = 0;
    this.last = null;
  }

  private place(p: SimPlayer, pos: Vec3, yaw: number, pitch: number, kind: GrenadeKind) {
    p.move = newMoveState({ ...pos });
    p.move.onGround = true;
    p.yaw = yaw;
    p.pitch = pitch;
    p.queue.length = 0;
    // gilt für den Browser wie ein Einstieg: Position und Blick werden hart übernommen
    p.spawnCount = (p.spawnCount ?? 0) + 1;
    this.hold(p, kind);
    // Rauch, in dem man jetzt stünde, verdeckt Zielkreis und Ziel: weg damit. Aller andere bleibt liegen
    const eye = this.s.eyeAt(pos),
      { smokes } = this.s;
    for (let i = smokes.length - 1; i >= 0; i--) if (smokes[i].vol.body(eye.x, eye.y, eye.z, 1) > 0) smokes.splice(i, 1);
  }
}
/** Rechenzeit je Tick für die Suche (ms): kein Bild ruckelt deswegen */
const SEARCH_MS = 3;
