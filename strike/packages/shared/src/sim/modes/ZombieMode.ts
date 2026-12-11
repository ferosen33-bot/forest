import { TICK_DT, ZOMBIE } from '../../config';
import { giveWeapon, newGunState, selectBest } from '../../gunplay';
import { playerHitboxes } from '../../hitbox';
import { anglesFromDir, hash32, q2, q3, type Vec3 } from '../../math';
import { newMoveState, stepMove, type MoveState } from '../../movement';
import type { NpcSnap, Phase, RoundInfo } from '../../protocol';
import type { HitRegion, WeaponDef } from '../../weapons';
import { computeDamage } from '../../gunplay';
import type { SpawnPoint, Zone, ZeStage } from '../../world/types';
import type { Simulation } from '../Simulation';
import type { GameMode, SimPlayer } from '../types';

const inZone = (p: Vec3, z: Zone) => p.x >= z.min.x && p.x <= z.max.x && p.z >= z.min.z && p.z <= z.max.z && p.y >= z.min.y - 0.5 && p.y <= z.max.y;

/** Zombie-Typen: normal, schnell, schwer */
export const ZOMBIE_TYPES = [
  { name: 'Wandler', hp: 120, speed: 0.86, damage: 18, scale: 1, attackCd: 0.9 },
  { name: 'Sprinter', hp: 70, speed: 1.18, damage: 11, scale: 0.92, attackCd: 0.6 },
  { name: 'Koloss', hp: 520, speed: 0.66, damage: 38, scale: 1.18, attackCd: 1.4 },
] as const;

interface Npc {
  id: number;
  type: 0 | 1 | 2;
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
}

/**
 * Zombie Escape: Überlebende (Team 1) folgen einer Fluchtroute aus Abschnitten (Halten, Schalter, Evakuierung),
 * Zombies (Team 2 – Spieler & serverseitige NPC-Horde) infizieren sie. Infizierte wechseln sofort die Seite.
 */
export class ZombieMode implements GameMode {
  readonly id = 'zombie' as const;
  phase: Phase = 'countdown';
  phaseEnd = 0;
  round = 0;
  score: [number, number] = [0, 0];
  finished = false;
  readonly maxRounds = 4;
  stage = 0;
  stageStarted = false;
  stageTimer = 0;
  switched = false;
  evacStarted = false;
  npcs: Npc[] = [];
  private nextNpc = 1;
  private field: Float32Array | null = null;
  private fieldAt = 0;
  private doorNodes = new Map<string, number[]>();
  private openDoors = new Set<string>();
  private closeAt: { id: string; at: number }[] = [];
  lastWinner: 0 | 1 | 2 = 0;
  lastReason = '';
  private stages: ZeStage[];

  constructor(private sim: Simulation) {
    this.stages = sim.map.ze?.stages ?? [];
  }

  start() {
    // Navigationsraster mit offenen Türen aufbauen, dann Türknoten merken
    for (const d of this.sim.map.dynamics) this.sim.world.setEnabled(d.id, false);
    const nav = this.sim.nav;
    for (const d of this.sim.map.dynamics) this.doorNodes.set(d.id, nav.nodesOverlapping(d.min, d.max));
    this.sim.npcHitTargets = () => this.npcs.filter((n) => n.alive).map((n) => ({ id: n.id, boxes: playerHitboxes(n.move.pos, n.yaw, 0, ZOMBIE_TYPES[n.type].scale) }));
    this.sim.damageNpc = (id, by, def, region, dist, power, dir) => this.damageNpc(id, by, def, region, dist, power, dir);
    this.sim.npcExplosion = (c, r, dmg, by) => {
      for (const n of this.npcs) {
        if (!n.alive) continue;
        const d = Math.hypot(n.move.pos.x - c.x, n.move.pos.y + 1 - c.y, n.move.pos.z - c.z);
        if (d < r) this.hurtNpc(n, dmg * (1 - d / r), by, false);
      }
    };
    this.sim.npcFlash = (c) => {
      for (const n of this.npcs) if (n.alive && Math.hypot(n.move.pos.x - c.x, n.move.pos.z - c.z) < 12) n.stunUntil = this.sim.time + 2.5;
    };
    this.sim.infectOrDamage = (z, v, dmg) => this.clawHit(z, v, dmg);
    this.sim.botNpcTargets = () =>
      this.npcs.filter((n) => n.alive).map((n) => ({ id: 100000 + n.id, pos: n.move.pos, aimHeight: 1.2 * ZOMBIE_TYPES[n.type].scale, headHeight: 1.66 * ZOMBIE_TYPES[n.type].scale, npc: true }));
    this.sim.botGoal = (p) => this.botGoal(p);
    this.sim.decorateSnapshot = (snap) => {
      if (this.npcs.length)
        snap.npc = this.npcs.map(
          (n) => [n.id, n.type, q2(n.move.pos.x), q2(n.move.pos.y), q2(n.move.pos.z), q3(n.yaw), n.alive ? (n.attacking > this.sim.time ? 1 : 0) : 2, q2(n.hp / n.maxHp)] as NpcSnap,
        );
      snap.doors = [...this.openDoors];
    };
    this.startRound();
  }

  private setDoor(id: string, open: boolean) {
    if (open === this.openDoors.has(id)) return;
    if (open) this.openDoors.add(id);
    else this.openDoors.delete(id);
    this.sim.world.setEnabled(id, !open);
    for (const n of this.doorNodes.get(id) ?? []) this.sim.nav.blocked[n] = open ? 0 : 1;
    this.sim.events.push({ e: 'door', id, open });
    const d = this.sim.map.dynamics.find((x) => x.id === id);
    if (d) this.sim.events.push({ e: 'snd', s: 'door', x: q2((d.min.x + d.max.x) / 2), y: q2(d.min.y), z: q2((d.min.z + d.max.z) / 2) });
    // Spieler, die in einer schließenden Tür stehen, werden herausgeschoben
    if (!open && d)
      for (const p of this.sim.players.values())
        if (p.alive && this.sim.world.hullOverlaps(p.move.pos.x, p.move.pos.y, p.move.pos.z, 0.32, 1.8)) {
          const cz = (d.min.z + d.max.z) / 2,
            cx = (d.min.x + d.max.x) / 2;
          const alongX = d.max.x - d.min.x < d.max.z - d.min.z;
          if (alongX) p.move.pos.x = p.move.pos.x < cx ? d.min.x - 0.4 : d.max.x + 0.4;
          else p.move.pos.z = p.move.pos.z < cz ? d.min.z - 0.4 : d.max.z + 0.4;
        }
  }

  startRound() {
    this.round++;
    this.stage = 0;
    this.stageStarted = false;
    this.switched = false;
    this.evacStarted = false;
    this.npcs = [];
    this.closeAt = [];
    for (const d of this.sim.map.dynamics) {
      this.openDoors.delete(d.id);
      this.sim.world.setEnabled(d.id, true);
      for (const n of this.doorNodes.get(d.id) ?? []) this.sim.nav.blocked[n] = 1;
      if (d.startOpen) this.setDoor(d.id, true);
    }
    for (const p of this.sim.players.values()) {
      if (p.team === 0) continue;
      p.team = 1;
      this.makeHuman(p);
    }
    this.phase = 'countdown';
    this.phaseEnd = this.sim.time + ZOMBIE.infectCountdown;
    this.sim.events.push({ e: 'round', phase: 'countdown' });
    this.sim.msg(`Runde ${this.round}: Die Infektion beginnt in ${ZOMBIE.infectCountdown} Sekunden – folgt der Route!`, 'round');
  }

  private makeHuman(p: SimPlayer) {
    p.zclass = 0;
    p.maxHp = ZOMBIE.humanHealth;
    this.sim.spawnPlayer(p, this.sim.pickSpawn(1));
    p.gun = newGunState();
    giveWeapon(p.gun, 'knife');
    giveWeapon(p.gun, 'p9');
    const prim = ['mako', 'falcon', 'breacher', 'wasp', 'tempest'];
    giveWeapon(p.gun, prim[hash32(p.id, this.round) % prim.length]);
    // Begrenzte Ressourcen: Reserve halbiert, Nachschub an Checkpoints
    for (const s of [1, 2] as const) {
      const h = p.gun.slots[s];
      if (h) h.reserve = Math.round(h.reserve * 1.5);
    }
    p.gun.grenades.push('frag');
    p.armor = 0;
    p.helmet = false;
    selectBest(p.gun);
  }

  private makeZombie(p: SimPlayer, mother: boolean, at?: SpawnPoint) {
    const humans = this.sim.teamCount(1, true);
    p.team = 2;
    p.zclass = mother ? 1 : 2;
    p.maxHp = Math.round(ZOMBIE.playerZombieHealth * (mother ? 1.6 : 1) * (0.6 + Math.min(16, humans) * 0.06));
    const pos = at ?? { pos: { ...p.move.pos }, yaw: p.yaw };
    const wasAlive = p.alive;
    this.sim.spawnPlayer(p, pos);
    if (!wasAlive) p.protectUntil = this.sim.time + 1;
    p.gun = newGunState();
    p.gun.slots[3] = { id: 'claws', mag: 0, reserve: 0 };
    p.gun.slots[1] = null;
    p.gun.slots[2] = null;
    p.gun.active = 3;
    p.armor = 0;
  }

  private zombieSpawn(): SpawnPoint {
    for (let s = this.stage; s >= 0; s--) {
      const st = this.stages[s];
      if (st?.zombieSpawns?.length) return st.zombieSpawns[hash32(this.sim.tick, s) % st.zombieSpawns.length];
    }
    return this.sim.pickSpawn(2);
  }

  update(dt: number) {
    const now = this.sim.time;
    for (const c of this.closeAt.filter((x) => x.at <= now)) this.setDoor(c.id, false);
    this.closeAt = this.closeAt.filter((x) => x.at > now);

    if (this.phase === 'countdown') {
      if (now >= this.phaseEnd) {
        const humans = [...this.sim.players.values()].filter((p) => p.alive && p.team === 1);
        const count = humans.length >= 2 ? Math.max(1, Math.round(humans.length * ZOMBIE.motherZombieRatio)) : 0;
        const order = humans.sort((a, b) => hash32(a.id, this.round) - hash32(b.id, this.round));
        for (let i = 0; i < count; i++) {
          this.makeZombie(order[i], true);
          this.sim.events.push({ e: 'infect', v: order[i].id, a: 0 });
        }
        this.phase = 'live';
        this.phaseEnd = now + ZOMBIE.roundTime;
        this.sim.events.push({ e: 'round', phase: 'live' });
        this.sim.msg(count ? 'Die Infektion ist ausgebrochen!' : 'Die Horde kommt – haltet zusammen!', 'warn');
      }
    } else if (this.phase === 'live') {
      this.updateStages(now);
      this.updateNpcs(dt, now);
      // Zombie-Spieler respawnen
      for (const p of this.sim.players.values()) if (p.team === 2 && !p.alive && now >= p.respawnAt) this.makeZombie(p, false, this.zombieSpawn());
      const humansAlive = this.sim.teamCount(1, true);
      if (humansAlive === 0) this.endRound(2, 'Alle Überlebenden infiziert');
      else if (now >= this.phaseEnd) this.endRound(2, 'Zeit abgelaufen – Evakuierung verpasst');
    } else if (this.phase === 'roundend') {
      if (now >= this.phaseEnd) {
        if (this.round >= this.maxRounds) {
          this.finished = true;
          this.phase = 'matchend';
          this.sim.events.push({ e: 'round', phase: 'matchend', winner: this.score[0] >= this.score[1] ? 1 : 2 });
          this.sim.onMatchEnd?.(this.score[0] >= this.score[1] ? 1 : 2);
        } else this.startRound();
      }
      this.updateNpcs(dt, now);
    }
  }

  private updateStages(now: number) {
    const st = this.stages[this.stage];
    if (!st) return;
    const humans = [...this.sim.players.values()].filter((p) => p.alive && p.team === 1);
    if (!this.stageStarted) {
      if (humans.some((h) => inZone(h.move.pos, st.trigger))) {
        this.stageStarted = true;
        this.switched = false;
        // Nachschub an Checkpoints
        for (const h of humans)
          for (const s of [1, 2] as const) {
            const w = h.gun.slots[s];
            if (w) w.reserve = Math.max(w.reserve, 60);
          }
        if (st.action.kind === 'hold') {
          this.stageTimer = now + st.action.seconds;
          this.sim.msg(`${st.label}: Haltet ${st.action.seconds} Sekunden durch!`, 'warn');
          this.sim.events.push({ e: 'snd', s: 'alarm', x: q2(humans[0].move.pos.x), y: q2(humans[0].move.pos.y), z: q2(humans[0].move.pos.z) });
        } else if (st.action.kind === 'switch') this.sim.msg(`${st.label}: Schalter aktivieren (E)!`, 'warn');
        else {
          this.stageTimer = now + st.action.seconds;
          this.evacStarted = true;
          this.sim.msg(`${st.label}: Evakuierung in ${st.action.seconds} Sekunden – erreicht die Zone!`, 'warn');
          this.sim.events.push({ e: 'snd', s: 'alarm', x: q2(humans[0].move.pos.x), y: q2(humans[0].move.pos.y), z: q2(humans[0].move.pos.z) });
        }
      }
      return;
    }
    const a = st.action;
    if (a.kind === 'hold' && now >= this.stageTimer) this.completeStage(st, a.opens);
    else if (a.kind === 'switch') {
      if (this.switched && now >= this.stageTimer) this.completeStage(st, a.opens);
    } else if (a.kind === 'evac' && now >= this.stageTimer) {
      // Wer in der Evakuierungszone ist, überlebt; alle anderen Menschen sterben
      let saved = 0;
      for (const h of humans) {
        if (inZone(h.move.pos, a.zone)) saved++;
        else this.sim.killPlayer(h, null, 'evac', false, false);
      }
      if (saved > 0) this.endRound(1, `${saved} Überlebende evakuiert`);
      else this.endRound(2, 'Niemand hat die Evakuierung erreicht');
    }
  }

  private completeStage(st: ZeStage, opens: string[]) {
    for (const d of opens) this.setDoor(d, true);
    for (const c of st.closes ?? []) this.closeAt.push({ id: c, at: this.sim.time + 6 });
    this.sim.msg(`${st.label} geschafft – weiter!`, 'info');
    this.stage++;
    this.stageStarted = false;
  }

  onUse(p: SimPlayer, holding: boolean) {
    if (!holding || p.team !== 1 || this.phase !== 'live') return;
    const st = this.stages[this.stage];
    if (!st || !this.stageStarted || st.action.kind !== 'switch' || this.switched) return;
    const s = st.action.switchPos;
    if (Math.hypot(p.move.pos.x - s.x, p.move.pos.z - s.z) < 2.2 && Math.abs(p.move.pos.y - s.y) < 2.5) {
      this.switched = true;
      this.stageTimer = this.sim.time + st.action.delay;
      this.sim.msg(`${p.name} hat den Schalter aktiviert – Tor öffnet in ${st.action.delay} s`, 'warn');
      this.sim.events.push({ e: 'snd', s: 'alarm', x: q2(s.x), y: q2(s.y), z: q2(s.z) });
    }
  }

  private endRound(winner: 1 | 2, reason: string) {
    if (this.phase === 'roundend' || this.phase === 'matchend') return;
    this.score[winner - 1]++;
    this.lastWinner = winner;
    this.lastReason = reason;
    this.phase = 'roundend';
    this.phaseEnd = this.sim.time + 8;
    this.sim.events.push({ e: 'round', phase: 'roundend', winner, reason });
    this.sim.msg(`${winner === 1 ? 'Die Überlebenden' : 'Die Infizierten'} gewinnen – ${reason}`, 'round');
    for (const p of this.sim.players.values()) if (p.team === winner) p.stats.score += 3;
  }

  // ---------------------------------------------------------------- NPC-Horde

  private humanTargets() {
    return [...this.sim.players.values()].filter((p) => p.alive && p.team === 1);
  }

  private updateNpcs(dt: number, now: number) {
    const nav = this.sim.nav;
    const humans = this.humanTargets();
    // Distanzfeld alle 0.4 s neu
    if (now - this.fieldAt > 0.4 || !this.field) {
      this.fieldAt = now;
      this.field = nav.distanceField(humans.map((h) => nav.nearest(h.move.pos)), 160);
    }
    // Population
    const want = this.phase === 'live' ? Math.min(ZOMBIE.maxNpc, 6 + humans.length * 5 + this.stage * 2) : 0;
    const alive = this.npcs.filter((n) => n.alive).length;
    if (alive < want && this.sim.tick % 16 === 0) this.spawnNpc(humans);
    this.npcs = this.npcs.filter((n) => n.alive || now - n.diedAt < 4);

    for (const n of this.npcs) {
      if (!n.alive) continue;
      const t = ZOMBIE_TYPES[n.type];
      n.cd -= dt;
      // nächstes Ziel
      let target: SimPlayer | null = null;
      let td = Infinity;
      for (const h of humans) {
        const d = Math.hypot(h.move.pos.x - n.move.pos.x, h.move.pos.z - n.move.pos.z);
        if (d < td && Math.abs(h.move.pos.y - n.move.pos.y) < 2.5) {
          td = d;
          target = h;
        }
      }
      let goal: Vec3 | null = null;
      if (target && td < 6 && this.sim.world.lineOfSight({ ...n.move.pos, y: n.move.pos.y + 1.2 }, { ...target.move.pos, y: target.move.pos.y + 1.2 })) goal = target.move.pos;
      else if (this.field) {
        if (now >= n.nodeAt) {
          n.node = nav.nearest(n.move.pos, 2);
          n.nodeAt = now + 0.15;
        }
        if (n.node >= 0) {
          let nx = nav.downhill(n.node, this.field);
          nx = nav.downhill(nx, this.field);
          if (nx !== n.node) goal = nav.pos(nx);
        }
      }
      const stunned = now < n.stunUntil;
      let forward = 0;
      if (goal && !stunned) {
        const ang = anglesFromDir({ x: goal.x - n.move.pos.x, y: 0, z: goal.z - n.move.pos.z });
        n.yaw = ang.yaw;
        forward = Math.hypot(goal.x - n.move.pos.x, goal.z - n.move.pos.z) > 0.6 ? 1 : 0;
      }
      if (target && td < 1.5 && n.cd <= 0 && !stunned) {
        n.cd = t.attackCd;
        n.attacking = now + 0.4;
        forward = 0;
        this.sim.events.push({ e: 'snd', s: 'zattack', x: q2(n.move.pos.x), y: q2(n.move.pos.y), z: q2(n.move.pos.z) });
        this.sim.applyDamage(target, t.damage, 0, null, 'zombie', 'chest', false);
        if (!target.alive) {
          // getötet von der Horde → wird selbst zum Zombie (Tod bereits gezählt)
          this.sim.events.push({ e: 'infect', v: target.id, a: 0 });
          this.makeZombie(target, false);
        }
      }
      stepMove(n.move, { forward, side: 0, jump: false, crouch: false, walk: false, yaw: n.yaw, speedScale: t.speed }, this.sim.world, TICK_DT);
      if (this.sim.tick % 160 === n.id % 160 && this.sim.rng() < 0.3)
        this.sim.events.push({ e: 'snd', s: 'zgrowl', x: q2(n.move.pos.x), y: q2(n.move.pos.y), z: q2(n.move.pos.z), p: n.type });
    }
  }

  private spawnNpc(humans: SimPlayer[]) {
    const pts = [...(this.sim.map.ze?.npcSpawns ?? []), ...(this.stages[this.stage]?.zombieSpawns ?? [])];
    if (!pts.length) return;
    // Spawnpunkt außer Sicht- und Nahbereich, aber nicht zu weit weg
    const scored = pts
      .map((s) => {
        let dmin = Infinity;
        for (const h of humans) dmin = Math.min(dmin, Math.hypot(h.move.pos.x - s.pos.x, h.move.pos.z - s.pos.z));
        return { s, dmin };
      })
      .filter((x) => x.dmin > 16 && x.dmin < 90)
      .filter((x) => {
        // nur Punkte, von denen die Menschen erreichbar sind (nicht hinter geschlossenen Toren)
        if (!this.field) return true;
        const n = this.sim.nav.nearest(x.s.pos, 3);
        return n >= 0 && Number.isFinite(this.field[n]);
      });
    if (!scored.length) return;
    scored.sort((a, b) => a.dmin - b.dmin);
    const pick = scored[hash32(this.sim.tick, this.nextNpc) % Math.min(3, scored.length)].s;
    const roll = hash32(this.nextNpc, 5) % 100;
    const type: 0 | 1 | 2 = roll < 62 ? 0 : roll < 88 ? 1 : 2;
    const hpScale = 0.8 + Math.min(16, humans.length) * 0.05;
    const n: Npc = {
      id: this.nextNpc++,
      type,
      move: newMoveState({ x: pick.pos.x + ((roll % 5) - 2) * 0.4, y: pick.pos.y, z: pick.pos.z + ((roll % 3) - 1) * 0.4 }),
      yaw: pick.yaw,
      hp: Math.round(ZOMBIE_TYPES[type].hp * hpScale),
      maxHp: Math.round(ZOMBIE_TYPES[type].hp * hpScale),
      cd: 1,
      alive: true,
      diedAt: 0,
      node: -1,
      nodeAt: 0,
      attacking: 0,
      stunUntil: 0,
    };
    this.npcs.push(n);
  }

  private damageNpc(id: number, by: SimPlayer, def: WeaponDef, region: HitRegion, dist: number, power: number, dir: Vec3) {
    const n = this.npcs.find((x) => x.id === id && x.alive);
    if (!n) return;
    const dmg = computeDamage(def, region, dist, 0, false, power).health;
    by.stats.hits++;
    n.move.vel.x += dir.x * 0.6;
    n.move.vel.z += dir.z * 0.6;
    this.hurtNpc(n, dmg, by, region === 'head');
    this.sim.events.push({ e: 'hit', a: by.id, v: -n.id, d: dmg, r: region, k: !n.alive, x: q2(n.move.pos.x), y: q2(n.move.pos.y + 1.4), z: q2(n.move.pos.z), npc: true });
  }

  private hurtNpc(n: Npc, dmg: number, by: SimPlayer | null, hs: boolean) {
    if (!n.alive) return;
    n.hp -= dmg;
    if (n.hp <= 0) {
      n.alive = false;
      n.diedAt = this.sim.time;
      if (by) {
        by.stats.score += 1;
        by.money += 50;
      }
      this.sim.events.push({ e: 'snd', s: 'zdie', x: q2(n.move.pos.x), y: q2(n.move.pos.y), z: q2(n.move.pos.z) });
      this.sim.events.push({ e: 'kill', a: by?.id ?? 0, v: -n.id, w: 'npc', hs, wb: false, as: 0, npc: true });
    }
  }

  private clawHit(z: SimPlayer, v: SimPlayer, _dmg: number) {
    if (v.team !== 1 || this.phase !== 'live') return;
    // Infektion: Rüstung schützt einmalig
    if (v.armor > 0) {
      v.armor = 0;
      this.sim.events.push({ e: 'hit', a: z.id, v: v.id, d: 0, r: 'chest', k: false, x: q2(v.move.pos.x), y: q2(v.move.pos.y + 1.1), z: q2(v.move.pos.z) });
      return;
    }
    this.infect(v, z);
  }

  private infect(v: SimPlayer, by: SimPlayer | null) {
    if (by) {
      by.stats.kills++;
      by.stats.score += 3;
    }
    this.sim.events.push({ e: 'infect', v: v.id, a: by?.id ?? 0 });
    this.sim.events.push({ e: 'kill', a: by?.id ?? 0, v: v.id, w: 'claws', hs: false, wb: false, as: 0 });
    v.stats.deaths++;
    this.makeZombie(v, false);
  }

  onJoin(p: SimPlayer) {
    p.team = 1;
    if (this.phase === 'countdown') this.makeHuman(p);
    else {
      // Späteinsteiger spawnen als Zombie
      p.team = 2;
      p.respawnAt = this.sim.time + 2;
    }
  }
  onLeave() {}
  canMove() {
    return this.phase !== 'matchend';
  }
  canFire() {
    return this.phase !== 'matchend';
  }
  canBuy(p: SimPlayer) {
    return this.phase === 'countdown' && p.team === 1;
  }
  buyFree() {
    return this.phase === 'countdown';
  }
  onKill(_k: SimPlayer | null, v: SimPlayer) {
    v.respawnAt = this.sim.time + (v.team === 2 ? 4 : 3);
    // Menschen, die sterben (z. B. Fallschaden), werden zu Zombies
    if (v.team === 1 && this.phase === 'live') {
      v.team = 2;
      v.zclass = 2;
    }
  }
  allowDamage(a: SimPlayer, v: SimPlayer) {
    if (a.team === v.team) return 0;
    if (a.team === 2) return 0; // Zombies infizieren über clawHit
    return this.phase === 'live' ? 1 : 0;
  }

  private botGoal(p: SimPlayer) {
    if (p.team === 2) {
      // nächsten Menschen jagen
      let best: SimPlayer | null = null,
        bd = Infinity;
      for (const h of this.humanTargets()) {
        const d = Math.hypot(h.move.pos.x - p.move.pos.x, h.move.pos.z - p.move.pos.z);
        if (d < bd) {
          bd = d;
          best = h;
        }
      }
      return { pos: best ? best.move.pos : null, walk: false };
    }
    const st = this.stages[this.stage];
    if (!st) return null;
    if (this.stageStarted && st.action.kind === 'switch' && !this.switched) {
      const s = st.action.switchPos;
      const d = Math.hypot(s.x - p.move.pos.x, s.z - p.move.pos.z);
      return { pos: s, use: d < 1.8, walk: false };
    }
    const z = st.action.kind === 'evac' && this.stageStarted ? st.action.zone : st.trigger;
    const c = { x: (z.min.x + z.max.x) / 2 + ((p.id % 5) - 2), y: z.min.y + 0.5, z: (z.min.z + z.max.z) / 2 + ((p.id % 3) - 1) };
    return { pos: c, walk: false };
  }

  roundInfo(): RoundInfo {
    const st = this.stages[this.stage];
    const now = this.sim.time;
    let label = '';
    let timer = 0;
    if (this.phase === 'countdown') label = 'Infektion beginnt';
    else if (st) {
      if (!this.stageStarted) label = `Ziel: ${st.label}`;
      else if (st.action.kind === 'hold') {
        label = `${st.label} – durchhalten`;
        timer = Math.max(0, this.stageTimer - now);
      } else if (st.action.kind === 'switch') {
        label = this.switched ? `${st.label} – Tor öffnet` : `${st.label} – Schalter aktivieren`;
        timer = this.switched ? Math.max(0, this.stageTimer - now) : 0;
      } else {
        label = `${st.label} – zur Evakuierung!`;
        timer = Math.max(0, this.stageTimer - now);
      }
    }
    const tz = st ? (st.action.kind === 'evac' && this.stageStarted ? st.action.zone : st.action.kind === 'switch' && this.stageStarted ? null : st.trigger) : null;
    const sw = st && st.action.kind === 'switch' && this.stageStarted && !this.switched ? st.action.switchPos : null;
    const markerPos = sw ?? (tz ? { x: (tz.min.x + tz.max.x) / 2, y: tz.min.y + 1, z: (tz.min.z + tz.max.z) / 2 } : null);
    return {
      phase: this.phase,
      timeLeft: Math.round(Math.max(0, this.phaseEnd - now) * 10) / 10,
      round: this.round,
      score: this.score,
      objective: { label, progress: this.stage / Math.max(1, this.stages.length), timer: Math.round(timer * 10) / 10, stage: this.stage, stages: this.stages.length },
      bomb: markerPos ? { state: 5, x: q2(markerPos.x), y: q2(markerPos.y), z: q2(markerPos.z), carrier: 0, timer: 0, site: '', defuser: 0, progress: 0 } : undefined,
      canBuy: this.phase === 'countdown',
      winner: this.phase === 'roundend' || this.phase === 'matchend' ? this.lastWinner : undefined,
      reason: this.phase === 'roundend' ? this.lastReason : undefined,
    };
  }
}
