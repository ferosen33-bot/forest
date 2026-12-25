import { eyeHeight } from '../movement';
import type { Vec3 } from '../math';
import type { CollisionWorld } from '../world/collision';
import type { SimPlayer } from './types';

/**
 * Serverseitiger Sichtbarkeitsfilter gegen Wallhacks/ESP.
 *
 * Gegnerische Spieler werden einem Empfänger nur übertragen, wenn sie für ihn (oder – falls er tot ist –
 * für ein lebendes Teammitglied) **möglicherweise** sichtbar sind oder gerade hörbar laufen/schießen.
 * „Möglicherweise“ ist absichtlich großzügig, damit niemand unsichtbar um eine Ecke kommt:
 *  - Augenpunkte des Betrachters: aktuell, um die Latenz vorausberechnet (Geschwindigkeit × Vorlauf) und
 *    seitlich versetzt (Peek nach links/rechts);
 *  - Zielpunkte am Gegner: Kopf, Brust, Füße, seitlich versetzt und ebenfalls vorausberechnet;
 *  - einmal sichtbar bleibt ein Gegner noch `holdSec` übertragen (kein Flackern bei Paketverlust/Latenz).
 * Wände und zugezogene Vorhänge blockieren, Gitter/Zäune nicht (gleiche Regel wie `CollisionWorld.lineOfSight`). Rauch wird
 * bewusst nicht berücksichtigt (Darstellung des Rauchs im Client ist nicht exakt dieselbe Kugel).
 *
 * Das verhindert nicht jeden Informationsvorteil: Hörbare Gegner (Schritte, Schüsse) werden übertragen,
 * weil der Client sie räumlich abspielt – ein manipulierter Client kann diese Positionen anzeigen.
 */
export const VISIBILITY = {
  /** Vorlauf für Bewegung von Betrachter und Ziel (s) – deckt Ping/2 + Interpolation ab */
  lookahead: 0.25,
  /** seitlicher Versatz der Augenpunkte (Peek), m */
  peek: 0.65,
  /** seitlicher Versatz der Zielpunkte, m */
  targetSide: 0.45,
  /** so lange bleibt ein einmal sichtbarer Gegner übertragen (s) */
  holdSec: 0.6,
  /** unter dieser Entfernung immer sichtbar (m) */
  near: 4,
  /** Hörweite von Schritten (m) – entspricht der Reichweite im Client-Audio */
  stepRange: 40,
  /** so lange gilt ein laufender/schießender Gegner als hörbar (s) */
  audibleSec: 0.5,
} as const;

export interface VisibilitySource {
  readonly players: Map<number, SimPlayer>;
  readonly world: CollisionWorld;
  readonly time: number;
  /** Vorhänge, die nur die Sicht nehmen */
  readonly controls?: { veiled(a: Vec3, b: Vec3): boolean };
}

export class VisibilityFilter {
  /** zuletzt gesehen: key = viewer*65536+target → Zeitpunkt */
  private seen = new Map<number, number>();
  /** Zeitpunkt des letzten hörbaren Geräuschs je Spieler (Schritt/Sprung/Landung) und Reichweite */
  private noise = new Map<number, { t: number; range: number }>();
  /** Ergebnis des letzten update(): je Team die Menge der gegnerischen IDs, die übertragen werden dürfen */
  private allowed: Record<1 | 2, Set<number>> = { 1: new Set(), 2: new Set() };
  /** je Spieler die Gegner, die er selbst (nicht nur sein Team) gerade sieht – für die Aim-Analyse */
  private own = new Map<number, Set<number>>();
  /** Zahl der Sichtlinien-Prüfungen im letzten update() (Messung/Tests) */
  rays = 0;

  constructor(private src: VisibilitySource) {}

  /** Geräusch eines Spielers vermerken (aus den Sim-Ereignissen: Schritte, Schüsse, Landung …). */
  noteNoise(pid: number, range: number) {
    const cur = this.noise.get(pid);
    if (!cur || cur.t < this.src.time || cur.range < range) this.noise.set(pid, { t: this.src.time, range });
  }

  /** Einmal je Snapshot-Tick: Sichtbarkeit aller Gegnerpaare neu berechnen. */
  update() {
    const { players, time } = this.src;
    this.rays = 0;
    const alive = [...players.values()].filter((p) => p.alive && (p.team === 1 || p.team === 2));
    const allowed: Record<1 | 2, Set<number>> = { 1: new Set(), 2: new Set() };
    this.own.clear();
    for (const v of alive) {
      const mine = new Set<number>();
      this.own.set(v.id, mine);
      for (const t of alive) {
        if (t.team === v.team) continue;
        const key = v.id * 65536 + t.id;
        let vis = this.canSee(v, t);
        if (vis) this.seen.set(key, time);
        else if (time - (this.seen.get(key) ?? -1e9) <= VISIBILITY.holdSec) vis = true;
        if (vis) {
          mine.add(t.id);
          allowed[v.team as 1 | 2].add(t.id);
        }
      }
    }
    // Hörbare Gegner: für das ganze gegnerische Team, wenn irgendein lebendes Mitglied in Hörweite ist
    for (const t of alive) {
      const n = this.noise.get(t.id);
      if (!n || time - n.t > VISIBILITY.audibleSec) continue;
      const other = (t.team === 1 ? 2 : 1) as 1 | 2;
      if (allowed[other].has(t.id)) continue;
      for (const v of alive) {
        if (v.team !== other) continue;
        const d = Math.hypot(v.move.pos.x - t.move.pos.x, v.move.pos.y - t.move.pos.y, v.move.pos.z - t.move.pos.z);
        if (d <= n.range) {
          allowed[other].add(t.id);
          break;
        }
      }
    }
    this.allowed = allowed;
    // alte Einträge aufräumen
    if (this.seen.size > 4096) for (const [k, t] of this.seen) if (time - t > 5) this.seen.delete(k);
  }

  /** Darf `viewer` den Spieler `target` übertragen bekommen? */
  allows(viewer: SimPlayer | undefined, target: SimPlayer): boolean {
    if (!viewer) return false;
    if (viewer.team !== 1 && viewer.team !== 2) return true; // Zuschauer (nur Unranked)
    if (target.team === viewer.team || target.team === 0) return true;
    if (!target.alive) return true; // Tote verraten nichts mehr
    return this.allowed[viewer.team as 1 | 2].has(target.id);
  }

  /** Sieht `viewer` selbst (nicht sein Team) gerade `target`? Für die Aim-Analyse. */
  seesDirectly(viewerId: number, targetId: number): boolean {
    return this.own.get(viewerId)?.has(targetId) ?? false;
  }

  /** Großzügige Sichtprüfung mit Vorlauf und seitlichen Versätzen. */
  canSee(v: SimPlayer, t: SimPlayer): boolean {
    const L = VISIBILITY.lookahead;
    const vp = v.move.pos,
      tp = t.move.pos;
    const dx = tp.x - vp.x,
      dz = tp.z - vp.z;
    const dist = Math.hypot(dx, tp.y - vp.y, dz);
    if (dist < VISIBILITY.near) return true;
    const hl = Math.hypot(dx, dz) || 1;
    // Seitenvektor senkrecht zur Blickrichtung Betrachter → Ziel
    const sx = -dz / hl,
      sz = dx / hl;
    const vEyeY = vp.y + eyeHeight(v.move.duck);
    const eyes: Vec3[] = [
      { x: vp.x, y: vEyeY, z: vp.z },
      { x: vp.x + v.move.vel.x * L, y: vEyeY, z: vp.z + v.move.vel.z * L },
      { x: vp.x + sx * VISIBILITY.peek, y: vEyeY, z: vp.z + sz * VISIBILITY.peek },
      { x: vp.x - sx * VISIBILITY.peek, y: vEyeY, z: vp.z - sz * VISIBILITY.peek },
    ];
    const tEye = eyeHeight(t.move.duck);
    const fx = tp.x + t.move.vel.x * L,
      fz = tp.z + t.move.vel.z * L;
    const S = VISIBILITY.targetSide;
    const targets: Vec3[] = [
      { x: tp.x, y: tp.y + tEye, z: tp.z },
      { x: tp.x, y: tp.y + tEye * 0.6, z: tp.z },
      { x: tp.x, y: tp.y + 0.15, z: tp.z },
      { x: fx, y: tp.y + tEye, z: fz },
      { x: tp.x + sx * S, y: tp.y + tEye * 0.7, z: tp.z + sz * S },
      { x: tp.x - sx * S, y: tp.y + tEye * 0.7, z: tp.z - sz * S },
    ];
    const w = this.src.world;
    for (const e of eyes) {
      // Augenpunkt darf nicht in einer Wand liegen (seitlicher Versatz an einer Wand)
      if (e !== eyes[0] && !w.lineOfSight(eyes[0], e)) continue;
      for (const p of targets) {
        this.rays++;
        if (w.lineOfSight(e, p) && !this.src.controls?.veiled(e, p)) return true;
      }
    }
    return false;
  }
}
