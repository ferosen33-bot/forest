import { GAME, TICK_DT } from '../config';
import type { Vec3 } from '../math';
import type { CollisionWorld } from '../world/collision';
import type { MapDef, SpawnPoint, ZeEvent, Zone } from '../world/types';
import type { ZeFx } from '../protocol';

/**
 * Ereignisse auf der Fluchtroute (Zombie Escape): Rummel springt an, Brücke bricht, Kesselwagen rollt los …
 *
 * Der Server entscheidet, wann etwas beginnt, und überträgt nur Nummer und Tick der Ankündigung (`Snapshot.fx`). Alles
 * Weitere ist eine feste Funktion der Zeit danach: Kollision (`applyZeParts`), Bahn (`pathAt`), Bild und Ton im Client.
 * So sehen auch Nachzügler und Aufzeichnungen denselben Ablauf.
 *
 * Bewegliche oder verschwindende Körper sind Brushes mit `part`:
 *   „name“     verschwindet bei der Wirkung (`lead`), in `MapDef.late` entsteht er dann
 *   „name:go“  verschwindet schon, wenn sich der Körper in Bewegung setzt (`path.start`)
 */
export const zePart = (ev: Pick<ZeEvent, 'id'>, go = false) => (go ? `${ev.id}:go` : ev.id);
/** Zu welchem Ereignis gehört ein Teil? */
export const partEvent = (map: Pick<MapDef, 'ze'>, part: string | undefined): ZeEvent | undefined => (part ? map.ze?.events?.find((e) => e.id === part.split(':')[0]) : undefined);

/** Sekunden seit der Ankündigung */
export const sinceStart = (startTick: number, tick: number) => (tick - startTick) * TICK_DT;

/** Ort des Körpers `t` Sekunden nach der Ankündigung: gleichmäßig beschleunigt, zur Wirkung am Ziel */
export function pathAt(ev: ZeEvent, t: number): Vec3 {
  const p = ev.path!;
  const u = Math.max(0, Math.min(1, (t - p.start) / (ev.lead - p.start)));
  const k = u * u;
  return { x: p.from.x + (p.to.x - p.from.x) * k, y: p.from.y + (p.to.y - p.from.y) * k, z: p.from.z + (p.to.z - p.from.z) * k };
}

/** Überträgt den Stand auf eine Kollisionswelt (Server und Vorhersage im Client) */
export function applyZeParts(world: CollisionWorld, map: Pick<MapDef, 'ze'>, fx: readonly ZeFx[] | undefined, tick: number) {
  map.ze?.events?.forEach((ev, i) => {
    const f = fx?.find((x) => x[0] === i);
    const t = f ? sinceStart(f[1], tick) : -1;
    world.setPart(zePart(ev), t >= ev.lead);
    if (ev.path) world.setPart(zePart(ev, true), t >= ev.path.start);
  });
}

const inside = (p: Vec3, z: Zone) => p.x >= z.min.x && p.x <= z.max.x && p.z >= z.min.z && p.z <= z.max.z && p.y >= z.min.y && p.y <= z.max.y;
/** Schneidet die Strecke a→b das Rechteck (Grundriss)? */
function crosses(a: Vec3, b: Vec3, z: Zone) {
  let t0 = 0,
    t1 = 1;
  for (const k of ['x', 'z'] as const) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-6) {
      if (a[k] < z.min[k] || a[k] > z.max[k]) return false;
      continue;
    }
    const u = (z.min[k] - a[k]) / d,
      v = (z.max[k] - a[k]) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1;
}
/** Halbe Breite eines Spielers, ab der ihn ein Körper erfasst */
const BODY = 0.3;

export interface ZeActor {
  pos: Vec3;
  /** Überlebender (löst Zonen aus) */
  human: boolean;
  kill(): void;
  hurt(share: number): void;
}

export interface ZeHost {
  tick(): number;
  actors(): ZeActor[];
  /** Ankündigung: Meldung an alle */
  announce(ev: ZeEvent): void;
  /** Kollision, Wege und Gedränge nachführen; `go`: der Körper setzt sich in Bewegung, sonst die Wirkung */
  changed(ev: ZeEvent, go: boolean): void;
  burst(points: SpawnPoint[], ev: ZeEvent): void;
}

export class ZeEvents {
  readonly list: readonly ZeEvent[];
  /** Tick, zu dem das Ereignis angekündigt wird (nach `wait`); Infinity = noch nicht ausgelöst */
  private due: number[] = [];
  /** 0 = wartet, 1 = angekündigt, 2 = in Bewegung, 3 = eingetreten */
  private step: number[] = [];

  constructor(
    map: Pick<MapDef, 'ze' | 'late'>,
    private readonly host: ZeHost,
  ) {
    this.list = map.ze?.events ?? [];
    this.late = map.late ?? [];
    this.reset();
  }
  private readonly late: NonNullable<MapDef['late']>;

  reset() {
    this.due = this.list.map(() => Infinity);
    this.step = this.list.map(() => 0);
  }

  /** Für den Snapshot; undefined, solange nichts läuft (dann nicht übertragen) */
  snapshot(): ZeFx[] | undefined {
    const out: ZeFx[] = [];
    this.step.forEach((s, i) => s > 0 && out.push([i, this.due[i]]));
    return out.length ? out : undefined;
  }

  done(id: string) {
    return this.step[this.list.findIndex((e) => e.id === id)] === 3;
  }

  private trigger(i: number) {
    if (this.due[i] === Infinity) this.due[i] = this.host.tick() + Math.round((this.list[i].wait ?? 0) * GAME.tickRate);
  }

  /** Ein Abschnitt beginnt, sein Schalter wurde gezogen oder er ist geschafft */
  stage(id: string, at: 'start' | 'switch' | 'done') {
    this.list.forEach((ev, i) => ev.on.some((o) => 'stage' in o && o.stage === id && o.at === at) && this.trigger(i));
  }

  /** `open`: neue Ereignisse dürfen beginnen (laufende Runde) */
  update(open: boolean) {
    if (!this.list.length) return;
    const now = this.host.tick();
    let actors: ZeActor[] | null = null;
    const all = () => (actors ??= this.host.actors());
    this.list.forEach((ev, i) => {
      if (this.due[i] === Infinity) {
        if (!open || now % 8 !== i % 8) return;
        for (const o of ev.on) if ('zone' in o && all().some((a) => a.human && inside(a.pos, o.zone))) this.trigger(i);
        if (this.due[i] === Infinity) return;
      }
      if (now < this.due[i]) return;
      if (this.step[i] === 0) {
        this.step[i] = 1;
        this.host.announce(ev);
      }
      const t = sinceStart(this.due[i], now);
      if (this.step[i] === 1 && ev.path && t >= ev.path.start) {
        this.step[i] = 2;
        this.host.changed(ev, true);
      }
      if (this.step[i] === 2) {
        // was der Körper auf seinem Weg erfasst, überlebt nicht
        const c = pathAt(ev, t),
          h = ev.path!.half;
        for (const a of all()) if (Math.abs(a.pos.x - c.x) < h.x + BODY && Math.abs(a.pos.z - c.z) < h.z + BODY && a.pos.y + 1.7 > c.y && a.pos.y < c.y + 2 * h.y) a.kill();
      }
      if (this.step[i] < 3 && t >= ev.lead) {
        this.step[i] = 3;
        this.host.changed(ev, false);
        if (ev.blast)
          for (const a of all()) {
            const d = Math.hypot(a.pos.x - ev.at.x, a.pos.y + 1 - ev.at.y, a.pos.z - ev.at.z);
            if (d < ev.blast) a.hurt(1 - d / ev.blast);
          }
        if (ev.burst) this.host.burst(ev.burst, ev);
      }
      if (this.step[i] === 3 && ev.deadly && now % 4 === 0) for (const a of all()) if (inside(a.pos, ev.deadly)) a.kill();
    });
  }

  /** Fläche, auf der es gleich gefährlich wird: Bahn des Körpers bzw. Standfläche dessen, was dort entsteht */
  private danger(i: number): Zone | null {
    const ev = this.list[i];
    const M = 1.2;
    if (ev.path) {
      const { from: a, to: b, half: h } = ev.path;
      return { min: { x: Math.min(a.x, b.x) - h.x - M, y: -1, z: Math.min(a.z, b.z) - h.z - M }, max: { x: Math.max(a.x, b.x) + h.x + M, y: 3, z: Math.max(a.z, b.z) + h.z + M } };
    }
    if (sinceStart(this.due[i], this.host.tick()) < ev.lead - 6) return null;
    let z: Zone | null = null;
    for (const b of this.late) {
      if (b.part !== ev.id || b.min.y > (z?.min.y ?? b.min.y) + 2) continue;
      if (!z) z = { min: { ...b.min }, max: { ...b.max } };
      else {
        z.min.x = Math.min(z.min.x, b.min.x), (z.min.z = Math.min(z.min.z, b.min.z));
        z.max.x = Math.max(z.max.x, b.max.x), (z.max.z = Math.max(z.max.z, b.max.z));
      }
    }
    if (z) (z.min.x -= M), (z.min.z -= M), (z.max.x += M), (z.max.z += M), (z.min.y -= 1);
    return z;
  }

  /**
   * Bots räumen den Weg. Wer in einer Gefahrenzone steht, bekommt den nächsten Punkt daneben (`out`); wer sie auf dem
   * Weg zu `goal` kreuzen müsste, wartet auf seiner Seite. null = nichts zu beachten. `free` prüft, ob man dort stehen kann.
   */
  steer(p: Vec3, goal: Vec3, free: (q: Vec3) => boolean): { pos: Vec3; out: boolean } | null {
    let hold: Vec3 | null = null;
    for (let i = 0; i < this.list.length; i++) {
      if (this.step[i] !== 1 && this.step[i] !== 2) continue;
      const z = this.danger(i);
      if (!z) continue;
      if (inside(p, z)) {
        const c = [
          { x: z.min.x - 0.5, y: p.y, z: p.z },
          { x: z.max.x + 0.5, y: p.y, z: p.z },
          { x: p.x, y: p.y, z: z.min.z - 0.5 },
          { x: p.x, y: p.y, z: z.max.z + 0.5 },
        ]
          .map((q) => ({ q, d: Math.abs(q.x - p.x) + Math.abs(q.z - p.z) }))
          .sort((a, b) => a.d - b.d);
        return { pos: (c.find((e) => free(e.q)) ?? c[0]).q, out: true };
      }
      if (crosses(p, goal, z)) hold = p;
    }
    return hold && { pos: { ...hold }, out: false };
  }
}
