import { q2, type Vec3 } from '../math';
import type { SimEvent } from '../protocol';
import type { CollisionWorld } from '../world/collision';
import { paneId, type MapDef, type Zone } from '../world/types';

export const GLASS = {
  /** Schaden bis zum Bruch: Gewehr und Pistole brauchen zwei Treffer, Scharfschützengewehr und Schrot einen */
  hp: 50,
  /** Reichweite, in der eine Splittergranate Scheiben zerlegt, und Schaden an der Scheibe direkt daneben */
  blastRange: 9,
  blastDamage: 160,
  /** Bombe: alles in diesem Umkreis, auch ohne Sichtlinie */
  bombRange: 34,
  /** Eine Granate fliegt durch die Scheibe weiter, aber langsamer */
  nadeSpeed: 0.7,
  /** Rest der Durchschlagskraft, den eine Scheibe kostet */
  powerLoss: 0.05,
  /** Modi ohne Runden: neue Scheibe nach dieser Zeit, sobald niemand in der Nähe steht */
  regrow: 40,
  regrowClear: 2.5,
};
/** 0 = heil, 1 = gesprungen, 2 = zerbrochen */
export type PaneState = 0 | 1 | 2;

/** Zustand aller Scheiben als Text, eine Ziffer je Scheibe; undefined, wenn alle heil sind (dann nicht übertragen). */
export const encodePanes = (s: ArrayLike<number>): string | undefined => {
  let out = '',
    any = false;
  for (let i = 0; i < s.length; i++) {
    out += s[i];
    any ||= s[i] > 0;
  }
  return any ? out : undefined;
};
export const decodePane = (code: string | undefined, i: number): PaneState => {
  const n = code ? code.charCodeAt(i) - 48 : 0;
  return n === 1 || n === 2 ? n : 0;
};

/** Überträgt einen Zustand auf eine Kollisionswelt: Zerbrochenes hält nichts mehr auf. */
export function applyPanes(world: CollisionWorld, count: number, code: string | undefined) {
  for (let i = 0; i < count; i++) world.setEnabled(paneId(i), decodePane(code, i) !== 2);
}

const nearest = (z: Zone, p: Vec3): Vec3 => ({
  x: Math.min(Math.max(p.x, z.min.x), z.max.x),
  y: Math.min(Math.max(p.y, z.min.y), z.max.y),
  z: Math.min(Math.max(p.z, z.min.z), z.max.z),
});

/** Scheiben einer Map: der Server entscheidet, was springt und bricht. */
export class GlassPanes {
  readonly state: Uint8Array;
  private readonly hp: Float32Array;
  private readonly brokenAt: Float64Array;
  private readonly panes: Zone[];

  constructor(
    map: Pick<MapDef, 'panes'>,
    private readonly world: CollisionWorld,
    private readonly emit: (e: SimEvent) => void,
  ) {
    this.panes = map.panes ?? [];
    const n = this.panes.length;
    this.state = new Uint8Array(n);
    this.hp = new Float32Array(n).fill(GLASS.hp);
    this.brokenAt = new Float64Array(n);
  }

  /** Treffer auf Scheibe `i` am Punkt `at` aus Richtung `dir` */
  hit(i: number, damage: number, at: Vec3, dir: Vec3, time: number) {
    if (!(i in this.panes) || this.state[i] === 2 || damage <= 0) return;
    this.hp[i] -= damage;
    const broken = this.hp[i] <= 0;
    this.state[i] = broken ? 2 : 1;
    if (broken) {
      this.brokenAt[i] = time;
      this.world.setEnabled(paneId(i), false);
    }
    this.emit({ e: 'glass', i, s: broken ? 2 : 1, x: q2(at.x), y: q2(at.y), z: q2(at.z), d: [q2(dir.x), q2(dir.y), q2(dir.z)] });
  }

  /** Druckwelle: `walls` = Mauern schützen die Scheibe */
  blast(center: Vec3, range: number, damage: number, walls: boolean, time: number) {
    this.panes.forEach((z, i) => {
      if (this.state[i] === 2) return;
      const p = nearest(z, center);
      const d = { x: p.x - center.x, y: p.y - center.y, z: p.z - center.z };
      const l = Math.hypot(d.x, d.y, d.z);
      if (l >= range) return;
      const mid = { x: (z.min.x + z.max.x) / 2, y: (z.min.y + z.max.y) / 2, z: (z.min.z + z.max.z) / 2 };
      if (walls && !this.world.lineOfSight(center, p) && !this.world.lineOfSight(center, mid)) return;
      const dir = l > 0.05 ? { x: d.x / l, y: d.y / l, z: d.z / l } : { x: 0, y: 1, z: 0 };
      this.hit(i, damage * (1 - l / range), p, dir, time);
    });
  }

  /** Neue Runde: alles wieder heil */
  reset() {
    this.state.fill(0);
    this.hp.fill(GLASS.hp);
    for (let i = 0; i < this.panes.length; i++) this.world.setEnabled(paneId(i), true);
  }

  /** Führt `f` aus, als wären alle Scheiben heil */
  whole<T>(f: () => T): T {
    this.panes.forEach((_, i) => this.world.setEnabled(paneId(i), true));
    const r = f();
    this.panes.forEach((_, i) => this.world.setEnabled(paneId(i), this.state[i] !== 2));
    return r;
  }

  /** Modi ohne Runden: Scheiben wachsen nach, wenn niemand davor oder darin steht */
  regrow(time: number, people: Iterable<Vec3>) {
    for (let i = 0; i < this.panes.length; i++) {
      if (this.state[i] !== 2 || time - this.brokenAt[i] < GLASS.regrow) continue;
      let free = true;
      for (const p of people) {
        const q = nearest(this.panes[i], p);
        if (Math.hypot(p.x - q.x, p.z - q.z) < GLASS.regrowClear) free = false;
      }
      if (!free) continue;
      this.state[i] = 0;
      this.hp[i] = GLASS.hp;
      this.world.setEnabled(paneId(i), true);
    }
  }

  code() {
    return encodePanes(this.state);
  }
}
