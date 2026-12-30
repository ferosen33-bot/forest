import { MOVEMENT, TICK_DT, ZOMBIE } from '../config';
import { bodyHeight, bodyNear, type Body } from '../bodies';
import { computeDamage } from '../gunplay';
import { playerHitboxes } from '../hitbox';
import { dirFromAngles, q2, q3, type Vec3 } from '../math';
import { newMoveState, stepMove, type MoveState } from '../movement';
import type { NpcSnap } from '../protocol';
import type { HitRegion, WeaponDef } from '../weapons';
import type { SpawnPoint } from '../world/types';
import type { Simulation } from './Simulation';
import { countGun, type SimPlayer } from './types';

/** Zombie-Typen: normal, schnell, schwer; dazu in der LETZTEN SCHICHT Speier, Berster und der Vorarbeiter (Boss) */
export const ZOMBIE_TYPES = [
  { name: 'Wandler', hp: 120, speed: 0.86, damage: 18, scale: 1, attackCd: 0.9 },
  { name: 'Sprinter', hp: 70, speed: 1.18, damage: 11, scale: 0.92, attackCd: 0.6 },
  { name: 'Koloss', hp: 520, speed: 0.66, damage: 38, scale: 1.18, attackCd: 1.4 },
  { name: 'Speier', hp: 95, speed: 0.8, damage: 10, scale: 1.04, attackCd: 1 },
  { name: 'Berster', hp: 88, speed: 1.02, damage: 0, scale: 1.08, attackCd: 1 },
  { name: 'Der Vorarbeiter', hp: 6200, speed: 0.82, damage: 34, scale: 1.5, attackCd: 1.5 },
] as const;
export type NpcType = 0 | 1 | 2 | 3 | 4 | 5;

export interface Npc {
  id: number;
  type: NpcType;
  move: MoveState;
  yaw: number;
  hp: number;
  maxHp: number;
  cd: number;
  alive: boolean;
  diedAt: number;
  node: number;
  nodeAt: number;
  attacking: number;
  stunUntil: number;
  /** Durch ein Ereignis der Route aufgetaucht: zählt nicht zum Bestand der Horde */
  extra?: boolean;
  /** Klettert gerade über die Reling (Darstellung) */
  climbing?: boolean;
  /** Zustände für die Anzeige (NF) */
  flags?: number;
}

/**
 * Körper der serverseitigen Zombies: Treffer, Schaden, Tod, Hindernis und Netzformat. Wohin sie laufen, entscheidet der
 * Modus (Zombie Escape: immer zu den Überlebenden, SPERRSTUNDE: dem Lärm nach).
 */
export class Horde {
  list: Npc[] = [];
  /** Schaden je Spieler an der Horde (Rundenauswertung) */
  readonly dealt = new Map<number, number>();
  nextId = 1;
  onDeath?: (n: Npc, by: SimPlayer | null, how: { hs: boolean; weapon: string }) => void;
  /** Der Modus rechnet den Schaden eines Treffers um (Verbesserungen); 0 = kein Treffer */
  tune?: (n: Npc, by: SimPlayer, def: WeaponDef, region: HitRegion, dist: number, dmg: number) => number;

  constructor(
    private readonly sim: Simulation,
    /** Schadensfaktor eines Spielers gegen die Horde */
    private readonly power: (by: SimPlayer) => number = () => 1,
  ) {}

  get alive() {
    return this.list.filter((n) => n.alive);
  }

  /** In die Simulation einhängen: Kugeln, Messer, Granaten und Feuer treffen die Horde, Bots sehen sie */
  install() {
    const { sim } = this;
    sim.npcObstacles = () => this.alive.map((n) => ({ pos: n.move.pos, r: MOVEMENT.hullRadius + 0.02 }));
    sim.npcHitTargets = () => this.alive.map((n) => ({ id: n.id, boxes: playerHitboxes(n.move.pos, n.yaw, 0, ZOMBIE_TYPES[n.type].scale) }));
    sim.damageNpc = (id, by, def, region, dist, power, dir) => this.damage(id, by, def, region, dist, power, dir);
    sim.npcExplosion = (c, r, dmg, by) => {
      for (const n of this.list) {
        if (!n.alive) continue;
        const d = Math.hypot(n.move.pos.x - c.x, n.move.pos.y + 1 - c.y, n.move.pos.z - c.z);
        if (d < r) this.hurt(n, dmg * (1 - d / r), by, false, 'frag');
      }
    };
    sim.npcBurn = (hit, dmg, by) => {
      for (const n of this.list) if (n.alive && hit(n.move.pos)) this.hurt(n, dmg, by, false, 'fire');
    };
    sim.npcFlash = (c) => {
      for (const n of this.list) if (n.alive && Math.hypot(n.move.pos.x - c.x, n.move.pos.z - c.z) < 12) n.stunUntil = sim.time + 2.5;
    };
    sim.botNpcTargets = () =>
      this.alive.map((n) => ({ id: 100000 + n.id, pos: n.move.pos, aimHeight: 1.2 * ZOMBIE_TYPES[n.type].scale, headHeight: 1.66 * ZOMBIE_TYPES[n.type].scale, npc: true }));
  }

  snapshot(): NpcSnap[] | undefined {
    if (!this.list.length) return undefined;
    return this.list.map(
      (n) => [n.id, n.type, q2(n.move.pos.x), q2(n.move.pos.y), q2(n.move.pos.z), q3(n.yaw), n.alive ? (n.climbing ? 3 : n.attacking > this.sim.time ? 1 : 0) : 2, q2(n.hp / n.maxHp), ...(n.flags ? [n.flags] : [])] as NpcSnap,
    );
  }

  /** Neuer Zombie an einem Punkt; `roll` streut Gleichzeitige auseinander */
  add(at: SpawnPoint, type: NpcType, hpScale: number, roll: number): Npc {
    const hp = Math.round(ZOMBIE_TYPES[type].hp * hpScale);
    const n: Npc = {
      id: this.nextId++,
      type,
      move: newMoveState({ x: at.pos.x + ((roll % 5) - 2) * 0.4, y: at.pos.y, z: at.pos.z + ((roll % 3) - 1) * 0.4 }),
      yaw: at.yaw,
      hp,
      maxHp: hp,
      cd: 1,
      alive: true,
      diedAt: 0,
      node: -1,
      nodeAt: 0,
      attacking: 0,
      stunUntil: 0,
    };
    this.list.push(n);
    return n;
  }

  /** Gefallene bleiben noch vier Sekunden liegen */
  sweep() {
    this.list = this.list.filter((n) => n.alive || this.sim.time - n.diedAt < 4);
  }

  /** Wegpunkt unter den Füßen (alle 0,15 s neu bestimmt) */
  nodeOf(n: Npc): number {
    if (this.sim.time >= n.nodeAt) {
      n.node = this.sim.nav.nearest(n.move.pos, 2);
      n.nodeAt = this.sim.time + 0.15;
    }
    return n.node;
  }

  step(n: Npc, forward: number, speed = 1) {
    const { sim } = this;
    stepMove(n.move, { forward, side: 0, jump: false, crouch: false, walk: false, yaw: n.yaw, speedScale: ZOMBIE_TYPES[n.type].speed * speed }, sim.world, TICK_DT, undefined, this.bodies(n), -n.id);
    if (sim.tick % 160 === n.id % 160 && sim.rng() < 0.3) this.sound('zgrowl', n, n.type);
  }

  /** Hieb ausgeführt: Abklingzeit, Bewegung, Laut */
  swing(n: Npc) {
    n.cd = ZOMBIE_TYPES[n.type].attackCd;
    n.attacking = this.sim.time + 0.4;
    this.sound('zattack', n);
  }

  private sound(s: 'zgrowl' | 'zattack' | 'zdie', n: Npc, p?: number) {
    this.sim.events.push({ e: 'snd', s, x: q2(n.move.pos.x), y: q2(n.move.pos.y), z: q2(n.move.pos.z), ...(p === undefined ? null : { p }) });
  }

  /** Die Horde läuft nicht ineinander und nicht in Spieler hinein */
  private bodies(n: Npc): Body[] {
    const out: Body[] = [];
    const c = n.move.pos;
    for (const m of this.list) if (m !== n && m.alive && bodyNear(c, m.move.pos.x, m.move.pos.y, m.move.pos.z)) out.push({ ...m.move.pos, h: bodyHeight(m.move.duck), id: -m.id, soft: true });
    for (const p of this.sim.players.values()) if (p.alive && bodyNear(c, p.move.pos.x, p.move.pos.y, p.move.pos.z)) out.push({ ...p.move.pos, h: bodyHeight(p.move.duck), id: p.id, soft: true });
    return out;
  }

  private damage(id: number, by: SimPlayer, def: WeaponDef, region: HitRegion, dist: number, power: number, dir: Vec3) {
    const eye = this.sim.eyePos(by);
    const n = this.list.find((x) => x.id === id && x.alive);
    if (!n) return;
    let dmg = computeDamage(def, region, dist, 0, false, power).health * this.power(by);
    if (this.tune) dmg = Math.round(this.tune(n, by, def, region, dist, dmg));
    by.stats.hits++;
    this.dealt.set(by.id, (this.dealt.get(by.id) ?? 0) + Math.min(dmg, Math.max(0, n.hp)));
    n.move.vel.x += dir.x * 0.6;
    n.move.vel.z += dir.z * 0.6;
    this.hurt(n, dmg, by, region === 'head', def.id);
    this.sim.events.push({ e: 'hit', a: by.id, v: -n.id, d: dmg, r: region, k: !n.alive, x: q2(eye.x + dir.x * dist), y: q2(eye.y + dir.y * dist), z: q2(eye.z + dir.z * dist), npc: true, ...(def.category === 'knife' ? { c: 1 as const } : null) });
  }

  hurt(n: Npc, dmg: number, by: SimPlayer | null, hs: boolean, weapon: string) {
    if (!n.alive) return;
    n.hp -= dmg;
    if (n.hp <= 0) {
      n.alive = false;
      n.diedAt = this.sim.time;
      if (by) {
        by.stats.score += 1;
        by.money += 50;
      }
      this.sound('zdie', n);
      this.sim.events.push({ e: 'kill', a: by?.id ?? 0, v: -n.id, w: weapon, hs, wb: false, as: 0, npc: true });
      if (by) countGun(by.stats, weapon);
      this.onDeath?.(n, by, { hs, weapon });
    }
  }
}

/** Zombie-Sprung (E): Satz nach vorn, Abklingzeit; nur vom Boden. */
export function zombieLeap(sim: Simulation, p: SimPlayer, cooldown: number) {
  if (sim.time < (p.leapReady ?? 0) || !p.move.onGround) return;
  const d = dirFromAngles(p.yaw, 0);
  p.knock.x += d.x * ZOMBIE.leapSpeed;
  p.knock.z += d.z * ZOMBIE.leapSpeed;
  p.knock.y = ZOMBIE.leapUp;
  p.leapReady = sim.time + cooldown;
  sim.events.push({ e: 'snd', s: 'zgrowl', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: 1 });
}
