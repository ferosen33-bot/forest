import { giveWeapon, selectBest } from '../../gunplay';
import { playerHitboxes, rayHitboxes } from '../../hitbox';
import { q2, type Vec3 } from '../../math';
import type { RoundInfo, TargetSnap } from '../../protocol';
import type { WeaponDef } from '../../weapons';
import { computeDamage } from '../../gunplay';
import type { Simulation } from '../Simulation';
import type { GameMode, SimPlayer } from '../types';

/**
 * Trainingsmodus (Proving Grounds): kostenloses Kaufen überall, unendliche Reserve, sofortiger Respawn,
 * Zielscheiben (stehend & beweglich) mit Trefferauswertung, optionale Bots in der Arena.
 */
export class PracticeMode implements GameMode {
  readonly id = 'practice' as const;
  finished = false;
  readonly targets: { pos: Vec3; base: Vec3; hits: number }[] = [];

  constructor(private sim: Simulation) {}

  start() {
    for (const t of this.sim.map.targets ?? []) this.targets.push({ pos: { ...t.pos }, base: { ...t.pos }, hits: 0 });
    this.sim.targetHandler = (p, eye, dir, maxT, def) => this.shootTargets(p, eye, dir, maxT, def);
    this.sim.decorateSnapshot = (snap) => {
      snap.tg = this.targets.map((t, i) => [i, q2(t.pos.x), q2(t.pos.y), q2(t.pos.z), t.hits] as TargetSnap);
    };
  }

  private shootTargets(_p: SimPlayer, eye: Vec3, dir: Vec3, maxT: number, def: WeaponDef) {
    const defs = this.sim.map.targets ?? [];
    let best: { i: number; t: number; region: 'head' | 'chest' | 'stomach' | 'legs' } | null = null;
    this.targets.forEach((t, i) => {
      const h = rayHitboxes(eye, dir, playerHitboxes(t.pos, defs[i].yaw, 0), maxT + 0.01);
      if (h && (!best || h.t < best.t)) best = { i, t: h.t, region: h.region };
    });
    if (!best) return;
    const b = best as { i: number; t: number; region: 'head' | 'chest' | 'stomach' | 'legs' };
    const t = this.targets[b.i];
    t.hits++;
    const dmg = computeDamage(def, b.region, b.t, 100, true);
    this.sim.events.push({ e: 'tgt', i: b.i, d: dmg.health, r: b.region, dist: Math.round(b.t * 10) / 10 });
  }

  update() {
    const time = this.sim.time;
    const defs = this.sim.map.targets ?? [];
    this.targets.forEach((t, i) => {
      const d = defs[i];
      if (!d.move) return;
      const len = Math.hypot(d.move.x, d.move.z);
      const period = (len / (d.speed ?? 2)) * 2;
      const ph = (time % period) / period;
      const f = ph < 0.5 ? ph * 2 : 2 - ph * 2;
      t.pos.x = t.base.x + d.move.x * f;
      t.pos.z = t.base.z + d.move.z * f;
    });
    for (const p of this.sim.players.values()) {
      if (p.team === 0) continue;
      if (!p.alive && time >= p.respawnAt) {
        this.sim.spawnPlayer(p);
        this.equip(p);
      }
    }
  }

  equip(p: SimPlayer) {
    giveWeapon(p.gun, 'knife');
    giveWeapon(p.gun, 'p9');
    giveWeapon(p.gun, p.bot ? (this.sim.rng() < 0.5 ? 'ak' : 'm4') : 'ak');
    if (!p.bot) {
      p.gun.grenades.push('frag', 'flash', 'smoke', 'fire');
    }
    p.armor = 100;
    p.helmet = true;
    p.money = 16000;
    selectBest(p.gun);
  }

  onJoin(p: SimPlayer) {
    p.respawnAt = this.sim.time;
  }
  onLeave() {}
  inPlay() {
    return true;
  }
  canMove() {
    return true;
  }
  canFire() {
    return true;
  }
  canBuy() {
    return true;
  }
  buyFree() {
    return true;
  }
  onKill(_k: SimPlayer | null, v: SimPlayer) {
    v.respawnAt = this.sim.time + (v.bot ? 3 : 1.5);
  }
  allowDamage(a: SimPlayer, v: SimPlayer) {
    return a.team === v.team ? 0 : 1;
  }
  onUse() {}
  roundInfo(): RoundInfo {
    return { phase: 'practice', timeLeft: 0, round: 0, score: [0, 0], canBuy: true };
  }
}
