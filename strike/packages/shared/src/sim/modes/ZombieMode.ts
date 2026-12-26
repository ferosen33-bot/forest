import { MOVEMENT, TICK_DT, ZE_MUTATIONS, ZOMBIE, type ZeMutationId } from '../../config';
import { giveWeapon, newGunState, selectBest } from '../../gunplay';
import { playerHitboxes } from '../../hitbox';
import { anglesFromDir, dirFromAngles, hash32, q2, q3, type Vec3 } from '../../math';
import { bodyHeight, bodyNear, type Body } from '../../bodies';
import { newMoveState, stepMove, type MoveState } from '../../movement';
import type { NpcSnap, Phase, RoundInfo } from '../../protocol';
import type { HitRegion, WeaponDef } from '../../weapons';
import { computeDamage } from '../../gunplay';
import type { SpawnPoint, Zone, ZeStage } from '../../world/types';
import type { Simulation } from '../Simulation';
import type { GameMode, SimPlayer } from '../types';
import { ZeEvents, zePart, type ZeActor } from '../zeEvents';
import type { Wish } from '../tactics';
import { ZE_GATE, ZeGates } from './zeGates';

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
  /** Durch ein Ereignis der Route aufgetaucht: zählt nicht zum Bestand der Horde */
  extra?: boolean;
}

/** Hordenfaktor einer Map; ein Paar gilt für bis zu 6 bzw. ab 14 Überlebende beim Start, dazwischen gleitend */
export function hordeFactor(h: number | [number, number] | undefined, humans: number): number {
  if (h === undefined) return 1;
  if (typeof h === 'number') return h;
  const t = Math.min(1, Math.max(0, (humans - 6) / 8));
  return h[0] + (h[1] - h[0]) * t;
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
  readonly events: ZeEvents;
  private gates!: ZeGates;
  /** Wie `field`, aber versperrte Tore sind Wände; null, solange alle offen stehen */
  private around: Float32Array | null = null;
  /** Wegpunkte, die ein Ereignis sperrt (weggebrochener Boden, neue Hindernisse), und die davon gerade gesperrten */
  private eventNodes = new Map<string, number[]>();
  private lost = new Set<number>();
  /** Mutation der laufenden Runde */
  mutation: ZeMutationId = 'none';
  /** Zufall der Runde: wer Mutterzombie wird, Waffen, Zusammensetzung der Horde */
  private salt = 0;
  /** Spieler-ID im „Letzten Gefecht“ (0 = keiner) */
  lastStand = 0;
  private startHumans = 0;
  private dmgBase = new Map<number, number>();
  private npcDmg = new Map<number, number>();
  private infections = new Map<number, number>();
  /** Mutterzombies erwachen erst nach kurzer Starre am Zombie-Spawn (fairer Start für die Überlebenden) */
  private awakenUntil = new Map<number, number>();
  private liveAt = 0;
  private calmUntil = 0;

  constructor(private sim: Simulation) {
    this.stages = sim.map.ze?.stages ?? [];
    this.events = new ZeEvents(sim.map, {
      tick: () => sim.tick,
      actors: () => this.actors(),
      announce: (ev) => {
        if (ev.text) sim.msg(ev.text, 'warn');
      },
      changed: (ev, go) => this.applyEvent(zePart(ev, go)),
      burst: (points) => this.burst(points),
    });
  }

  start() {
    // Navigationsraster mit offenen Türen aufbauen, dann Türknoten merken
    for (const d of this.sim.map.dynamics) this.sim.world.setEnabled(d.id, false);
    const nav = this.sim.nav;
    for (const d of this.sim.map.dynamics) this.doorNodes.set(d.id, nav.nodesOverlapping(d.min, d.max));
    const lose = (part: string, nodes: number[]) => this.eventNodes.set(part, [...(this.eventNodes.get(part) ?? []), ...nodes]);
    // auf einem Teil, das wegbricht, steht danach niemand mehr; wo etwas Neues steht, führt kein Weg durch
    for (const b of this.sim.map.brushes) if (b.part && !b.noCollide) lose(b.part, nav.nodesOverlapping(b.min, { ...b.max, y: b.max.y + 0.05 }).filter((n) => Math.abs(nav.ys[n] - b.max.y) < 0.05));
    for (const b of this.sim.map.late ?? []) lose(b.part!, nav.nodesOverlapping(b.min, b.max));
    this.gates = new ZeGates(this.sim);
    this.sim.npcObstacles = () => this.npcs.filter((n) => n.alive).map((n) => ({ pos: n.move.pos, r: MOVEMENT.hullRadius + 0.02 }));
    this.sim.npcHitTargets = () => this.npcs.filter((n) => n.alive).map((n) => ({ id: n.id, boxes: playerHitboxes(n.move.pos, n.yaw, 0, ZOMBIE_TYPES[n.type].scale) }));
    this.sim.damageNpc = (id, by, def, region, dist, power, dir) => this.damageNpc(id, by, def, region, dist, power, dir);
    this.sim.npcExplosion = (c, r, dmg, by) => {
      for (const n of this.npcs) {
        if (!n.alive) continue;
        const d = Math.hypot(n.move.pos.x - c.x, n.move.pos.y + 1 - c.y, n.move.pos.z - c.z);
        if (d < r) this.hurtNpc(n, dmg * (1 - d / r), by, false, 'frag');
      }
    };
    this.sim.npcBurn = (hit, dmg, by) => {
      for (const n of this.npcs) if (n.alive && hit(n.move.pos)) this.hurtNpc(n, dmg, by, false, 'fire');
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
      snap.fx = this.events.snapshot();
    };
    this.startRound();
  }

  private setDoor(id: string, open: boolean) {
    if (open === this.openDoors.has(id)) return;
    if (open) this.openDoors.add(id);
    else this.openDoors.delete(id);
    this.sim.world.setEnabled(id, !open);
    for (const n of this.doorNodes.get(id) ?? []) this.sim.nav.blocked[n] = open && !this.lost.has(n) ? 0 : 1;
    this.sim.events.push({ e: 'door', id, open });
    if (open) this.sim.radio.team(1, 'zRun', 0.5);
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

  /** Ein Teil eines Ereignisses der Route tritt ein: Kollision und Wege anpassen, Eingeklemmte herausschieben */
  private applyEvent(part: string) {
    const { world, nav, map } = this.sim;
    world.setPart(part, true);
    for (const n of this.eventNodes.get(part) ?? []) (this.lost.add(n), (nav.blocked[n] = 1));
    this.fieldAt = this.threatAt = this.routeAt = -9;
    if (!map.late?.some((b) => b.part === part)) return;
    const free = (m: MoveState) => {
      if (!world.hullOverlaps(m.pos.x, m.pos.y, m.pos.z, 0.32, 1.8)) return;
      let best = -1,
        bd = Infinity;
      for (let n = 0; n < nav.size; n++) {
        const d = Math.hypot(nav.xs[n] - m.pos.x, nav.zs[n] - m.pos.z) + Math.abs(nav.ys[n] - m.pos.y) * 2;
        if (d < bd && !nav.blocked[n]) (bd = d), (best = n);
      }
      if (best >= 0) m.pos = nav.pos(best);
    };
    for (const p of this.sim.players.values()) if (p.alive) free(p.move);
    for (const n of this.npcs) if (n.alive) free(n.move);
  }

  private resetEvents() {
    this.events.reset();
    this.lost.clear();
    for (const [part, nodes] of this.eventNodes) {
      this.sim.world.setPart(part, false);
      for (const n of nodes) this.sim.nav.blocked[n] = 0;
    }
  }

  /** Alle, die ein Ereignis treffen kann: Überlebende, Infizierte und die Horde */
  private actors(): ZeActor[] {
    const out: ZeActor[] = [];
    for (const p of this.sim.players.values())
      if (p.alive)
        out.push({
          pos: p.move.pos,
          human: p.team === 1,
          kill: () => p.alive && this.sim.killPlayer(p, null, 'crush', false, false),
          hurt: (s) => this.sim.applyDamage(p, Math.round(s * (p.team === 1 ? 70 : p.maxHp * 0.6)), 0, null, 'frag', 'chest', false),
        });
    for (const n of this.npcs) if (n.alive) out.push({ pos: n.move.pos, human: false, kill: () => this.hurtNpc(n, 1e6, null, false, 'crush'), hurt: (s) => this.hurtNpc(n, s * 400, null, false, 'frag') });
    return out;
  }

  /** Zombies, die ein Ereignis freisetzt; kleine Gruppen bekommen weniger davon ab */
  private burst(points: SpawnPoint[]) {
    if (this.phase !== 'live') return;
    const n = Math.max(1, Math.round(points.length * this.smallGroup()));
    for (const s of points.slice(0, n)) if (this.npcs.length < ZOMBIE.maxNpc) this.addNpc(s).extra = true;
  }

  /** Kleine Gruppen: die festen Anteile der Horde mit der Startgröße abschwächen */
  private smallGroup() {
    return Math.min(1, Math.max(ZOMBIE.smallGroupMin, this.startHumans / ZOMBIE.smallGroupFull));
  }

  startRound() {
    this.round++;
    this.salt = Math.floor(this.sim.rng() * 1e9);
    this.stage = 0;
    this.stageStarted = false;
    this.switched = false;
    this.evacStarted = false;
    this.npcs = [];
    this.closeAt = [];
    this.lastStand = 0;
    this.calmUntil = 0;
    this.npcDmg.clear();
    this.infections.clear();
    this.mutation = this.pickMutation();
    this.sim.radio.clear();
    this.sim.glass.reset();
    this.sim.controls.reset();
    this.gates.reset();
    this.around = null;
    this.resetEvents();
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
    if (this.mutation !== 'none') this.sim.msg(`Mutation: ${ZE_MUTATIONS[this.mutation].label} – ${ZE_MUTATIONS[this.mutation].desc}`, 'warn');
  }

  /** Runde 1 immer Standard, danach eine zufällige Mutation, nie zweimal hintereinander dieselbe. */
  private pickMutation(): ZeMutationId {
    if (this.round <= 1) return 'none';
    const ids = (Object.keys(ZE_MUTATIONS) as ZeMutationId[]).filter((m) => m !== 'none' && m !== this.mutation);
    return ids[Math.floor(this.sim.rng() * ids.length) % ids.length];
  }

  private makeHuman(p: SimPlayer) {
    p.zclass = 0;
    p.maxHp = ZOMBIE.humanHealth;
    p.speedBonus = 1;
    p.leapReady = 0;
    this.sim.spawnPlayer(p, this.sim.pickSpawn(1));
    p.gun = newGunState();
    giveWeapon(p.gun, 'knife');
    giveWeapon(p.gun, 'p9');
    const prim = ['mako', 'falcon', 'breacher', 'wasp', 'tempest'];
    giveWeapon(p.gun, prim[hash32(p.id, this.salt) % prim.length]);
    // Begrenzte Ressourcen: Reserve halbiert, Nachschub an Checkpoints
    for (const s of [1, 2] as const) {
      const h = p.gun.slots[s];
      if (h) h.reserve = Math.round(h.reserve * (this.mutation === 'supply' ? 3 : 1.5));
    }
    p.gun.grenades.push('frag');
    if (this.mutation === 'supply') p.gun.grenades.push('flash');
    // Schutzweste: fängt den ersten Zombietreffer ab (siehe clawHit)
    p.armor = 100;
    p.helmet = false;
    selectBest(p.gun);
  }

  private makeZombie(p: SimPlayer, mother: boolean, at?: SpawnPoint) {
    const humans = this.sim.teamCount(1, true);
    p.team = 2;
    p.zclass = mother ? 1 : 2;
    p.maxHp = Math.round(ZOMBIE.playerZombieHealth * (mother ? 1.25 : 1) * (0.6 + Math.min(16, humans) * 0.06) * (this.mutation === 'frenzy' ? 0.75 : 1));
    p.speedBonus = this.mutation === 'frenzy' ? 1.12 : 1;
    p.leapReady = this.sim.time + 2;
    if (p.id === this.lastStand) this.lastStand = 0;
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
    // Spawns eines Abschnitts erst, wenn er begonnen hat – sonst stünden Infizierte schon am Weg der Überlebenden
    for (let s = this.stageStarted ? this.stage : this.stage - 1; s >= 0; s--) {
      const st = this.stages[s];
      if (st?.zombieSpawns?.length) return st.zombieSpawns[hash32(this.sim.tick, s) % st.zombieSpawns.length];
    }
    return this.sim.pickSpawn(2);
  }

  update(dt: number) {
    const now = this.sim.time;
    for (const c of this.closeAt.filter((x) => x.at <= now)) this.setDoor(c.id, false);
    this.closeAt = this.closeAt.filter((x) => x.at > now);
    this.events.update(this.phase === 'live');
    if (this.gates.update()) this.fieldAt = this.threatAt = -9;

    if (this.phase === 'countdown') {
      if (now >= this.phaseEnd) {
        const humans = [...this.sim.players.values()].filter((p) => p.alive && p.team === 1);
        const count = humans.length >= 2 ? Math.max(1, Math.round(humans.length * ZOMBIE.motherZombieRatio)) : 0;
        const order = humans.sort((a, b) => hash32(a.id, this.salt) - hash32(b.id, this.salt));
        this.awakenUntil.clear();
        for (let i = 0; i < count; i++) {
          this.makeZombie(order[i], true, this.zombieSpawn());
          this.awakenUntil.set(order[i].id, now + ZOMBIE.motherAwaken);
          this.sim.events.push({ e: 'infect', v: order[i].id, a: 0 });
        }
        this.startHumans = humans.length;
        this.dmgBase.clear();
        for (const p of this.sim.players.values()) this.dmgBase.set(p.id, p.stats.damage);
        this.phase = 'live';
        this.liveAt = now;
        this.phaseEnd = now + ZOMBIE.roundTime;
        this.sim.events.push({ e: 'round', phase: 'live' });
        this.sim.msg(count ? `Die Infektion ist ausgebrochen! ${count === 1 ? 'Der Mutterzombie erwacht' : 'Die Mutterzombies erwachen'} in ${ZOMBIE.motherAwaken} s hinter euch – lauft!` : 'Die Horde kommt – haltet zusammen!', 'warn');
      }
    } else if (this.phase === 'live') {
      this.updateStages(now);
      this.updateNpcs(dt, now);
      // Zombie-Spieler respawnen
      for (const p of this.sim.players.values()) if (p.team === 2 && !p.alive && now >= p.respawnAt) this.makeZombie(p, false, this.zombieSpawn());
      const humansAlive = this.sim.teamCount(1, true);
      if (humansAlive === 1 && !this.lastStand && this.startHumans >= ZOMBIE.lastStandMinHumans) this.beginLastStand();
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

  /** Der letzte Überlebende bekommt mehr Lebenspunkte, Schaden und Tempo – ein Moment, auf den alle schauen. */
  private beginLastStand() {
    const h = [...this.sim.players.values()].find((p) => p.alive && p.team === 1);
    if (!h) return;
    this.lastStand = h.id;
    h.maxHp = ZOMBIE.lastStandHealth;
    h.hp = ZOMBIE.lastStandHealth;
    h.speedBonus = ZOMBIE.lastStandSpeed;
    for (const s of [1, 2] as const) {
      const w = h.gun.slots[s];
      if (w) w.reserve = Math.max(w.reserve, 90);
    }
    this.sim.msg(`Letztes Gefecht: ${h.name} ist der letzte Überlebende!`, 'round');
    this.sim.events.push({ e: 'snd', s: 'alarm', x: q2(h.move.pos.x), y: q2(h.move.pos.y), z: q2(h.move.pos.z) });
  }

  private updateStages(now: number) {
    const st = this.stages[this.stage];
    if (!st) return;
    const humans = [...this.sim.players.values()].filter((p) => p.alive && p.team === 1);
    if (!this.stageStarted) {
      if (humans.some((h) => inZone(h.move.pos, st.trigger))) {
        this.stageStarted = true;
        this.switched = false;
        this.events.stage(st.id, 'start');
        // Nachschub an Checkpoints
        for (const h of humans) {
          for (const s of [1, 2] as const) {
            const w = h.gun.slots[s];
            if (w) w.reserve = Math.max(w.reserve, 60);
          }
          if (h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + ZOMBIE.checkpointHeal);
          if (!h.gun.grenades.includes('flash')) h.gun.grenades.push('flash');
        }
        this.sim.msg(`Checkpoint ${st.label}: Munition, Verbandszeug und Blendgranate aufgefüllt`, 'info');
        if (st.tip && this.round === 1) this.sim.msg(st.tip, 'info');
        if (st.seal) {
          this.closeAt.push({ id: st.seal.door, at: now + st.seal.after });
          this.sim.msg(`Das Tor hinter euch schließt in ${st.seal.after} Sekunden – alle durch!`, 'warn');
        }
        if (st.action.kind === 'hold') {
          this.stageTimer = now + st.action.seconds;
          this.sim.msg(`${st.label}: Haltet ${st.action.seconds} Sekunden durch!`, 'warn');
          this.sim.radio.team(1, 'zHold', 0.4);
          if (st.action.seconds >= 15) this.sim.radio.team(1, 'zMany', 8);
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
    this.events.stage(st.id, 'done');
    // Atempause nach einem gehaltenen Abschnitt: kurz keine neue Horde, damit der Aufbruch nicht im Pulk endet
    if (st.action.kind === 'hold') this.calmUntil = this.sim.time + ZOMBIE.calmAfterHold;
    this.stage++;
    this.stageStarted = false;
  }

  onUse(p: SimPlayer, holding: boolean) {
    if (holding && p.team === 2 && p.zclass && p.alive && this.phase === 'live') return this.leap(p);
    if (!holding || p.team !== 1 || this.phase !== 'live') return;
    const st = this.stages[this.stage];
    if (!st || !this.stageStarted || st.action.kind !== 'switch' || this.switched) return;
    const s = st.action.switchPos;
    if (Math.hypot(p.move.pos.x - s.x, p.move.pos.z - s.z) < 2.2 && Math.abs(p.move.pos.y - s.y) < 2.5) {
      this.switched = true;
      this.stageTimer = this.sim.time + st.action.delay;
      this.events.stage(st.id, 'switch');
      this.sim.msg(`${p.name} hat den Schalter aktiviert – Tor öffnet in ${st.action.delay} s`, 'warn');
      this.sim.events.push({ e: 'snd', s: 'alarm', x: q2(s.x), y: q2(s.y), z: q2(s.z) });
    }
  }

  /** Krallenhieb auf eine Wand: trifft er ein geschlossenes Tor? */
  onClaw(_p: SimPlayer, at: Vec3) {
    const i = this.phase === 'live' ? this.gates.near(at, 0.3) : -1;
    if (i >= 0) this.gates.strike(i, ZE_GATE.claw);
  }

  /** Aufschlag der Bot-Wegsuche für versperrte Tore */
  get pathCost() {
    return this.gates.cost;
  }

  /** Will dieser Überlebende (Bot) jetzt ein Tor schließen? */
  gateWish(p: SimPlayer): Wish | null {
    if (this.phase !== 'live' || p.team !== 1) return null;
    return this.gates.wish(p, this.routeField, this.npcs.filter((n) => n.alive).map((n) => n.move.pos));
  }

  /** Zombie-Sprung (E): Satz nach vorn, Abklingzeit; nur vom Boden. */
  private leap(p: SimPlayer) {
    const now = this.sim.time;
    if (now < (p.leapReady ?? 0) || !p.move.onGround) return;
    const d = dirFromAngles(p.yaw, 0);
    p.knock.x += d.x * ZOMBIE.leapSpeed;
    p.knock.z += d.z * ZOMBIE.leapSpeed;
    p.knock.y = ZOMBIE.leapUp;
    p.leapReady = now + (p.zclass === 1 ? ZOMBIE.leapCooldownMother : ZOMBIE.leapCooldown);
    this.sim.events.push({ e: 'snd', s: 'zgrowl', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: 1 });
  }

  /** Rundenauswertung: bester Verteidiger (Schaden an Zombies) und meiste Infektionen */
  private roundSummary(): string {
    let def: SimPlayer | null = null,
      dBest = 0,
      inf: SimPlayer | null = null,
      iBest = 0;
    for (const p of this.sim.players.values()) {
      const d = p.stats.damage - (this.dmgBase.get(p.id) ?? p.stats.damage) + (this.npcDmg.get(p.id) ?? 0);
      if (d > dBest) (dBest = d), (def = p);
      const i = this.infections.get(p.id) ?? 0;
      if (i > iBest) (iBest = i), (inf = p);
    }
    const parts: string[] = [];
    if (def) parts.push(`Bester Verteidiger: ${def.name} (${Math.round(dBest)} Schaden)`);
    if (inf) parts.push(`Meiste Infektionen: ${inf.name} (${iBest})`);
    return parts.join(' · ');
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
    const sum = this.roundSummary();
    if (sum) this.sim.msg(sum, 'info');
    if (winner === 1) this.sim.radio.team(1, 'win', 1.2);
    if (this.lastStand && winner === 1) this.sim.msg(`${this.sim.players.get(this.lastStand)?.name ?? 'Der letzte Überlebende'} hat das Letzte Gefecht überstanden!`, 'info');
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
      // Ziel ist immer der Boden daneben: sonst fände die Horde niemanden, der auf einer Kiste steht
      const goals = humans.map((h) => nav.nearest(h.move.pos, 4, true));
      this.field = nav.distanceField(goals, 160);
      this.around = this.gates.shut ? this.gates.walled(() => nav.distanceField(goals, 160)) : null;
    }
    // Population
    // Horde wächst über die Rundenzeit (Startphase ≈ 30 %), in Halte-Abschnitten kommt eine Welle dazu
    const st = this.stages[this.stage];
    const surge = this.stageStarted && st && st.action.kind !== 'switch' ? 6 : 0;
    const ramp = Math.min(1, 0.2 + (now - this.liveAt) / 90);
    const base = ((3 + this.stage * 2 + surge) * this.smallGroup() + humans.length * 1.8) * ramp * hordeFactor(this.sim.map.ze?.horde, this.startHumans);
    const want = this.phase === 'live' ? Math.min(ZOMBIE.maxNpc, Math.round(base * (this.mutation === 'giants' ? 0.6 : this.mutation === 'blackout' ? 1.15 : 1))) : 0;
    const alive = this.npcs.filter((n) => n.alive && !n.extra).length;
    if (alive < want && this.sim.tick % 24 === 0 && now >= this.calmUntil) this.spawnNpc(humans);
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
      let gate = -1;
      if (target && td < 6 && this.sim.world.lineOfSight({ ...n.move.pos, y: n.move.pos.y + 1.2 }, { ...target.move.pos, y: target.move.pos.y + 1.2 })) goal = target.move.pos;
      else if (this.field) {
        if (now >= n.nodeAt) {
          n.node = nav.nearest(n.move.pos, 2);
          n.nodeAt = now + 0.15;
        }
        if (n.node >= 0) {
          // um ein geschlossenes Tor herum, wenn der Umweg kurz genug ist; sonst hindurch
          const { around } = this;
          const f: Float32Array = around && around[n.node] < this.field[n.node] + ZE_GATE.detour ? around : this.field;
          let nx = nav.downhill(n.node, f);
          nx = nav.downhill(nx, f);
          if (nx !== n.node) goal = nav.pos(nx);
          if (around && f === this.field) gate = this.gates.near(n.move.pos);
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
        this.sim.applyDamage(target, Math.round(t.damage * ZOMBIE.npcDamageScale), 0, null, 'zombie', 'chest', false);
        if (!target.alive) {
          // getötet von der Horde → wird selbst zum Zombie (Tod bereits gezählt)
          this.sim.events.push({ e: 'infect', v: target.id, a: 0 });
          this.makeZombie(target, false);
        }
      }
      if (gate >= 0 && n.cd <= 0 && !stunned && this.phase === 'live') {
        n.cd = t.attackCd;
        n.attacking = now + 0.4;
        this.gates.strike(gate, t.damage);
      }
      stepMove(n.move, { forward, side: 0, jump: false, crouch: false, walk: false, yaw: n.yaw, speedScale: t.speed }, this.sim.world, TICK_DT, undefined, this.npcBodies(n), -n.id);
      if (this.sim.tick % 160 === n.id % 160 && this.sim.rng() < 0.3)
        this.sim.events.push({ e: 'snd', s: 'zgrowl', x: q2(n.move.pos.x), y: q2(n.move.pos.y), z: q2(n.move.pos.z), p: n.type });
    }
  }

  /** Die Horde läuft nicht ineinander und nicht in Spieler hinein */
  private npcBodies(n: Npc): Body[] {
    const out: Body[] = [];
    const c = n.move.pos;
    for (const m of this.npcs) if (m !== n && m.alive && bodyNear(c, m.move.pos.x, m.move.pos.y, m.move.pos.z)) out.push({ ...m.move.pos, h: bodyHeight(m.move.duck), id: -m.id, soft: true });
    for (const p of this.sim.players.values()) if (p.alive && bodyNear(c, p.move.pos.x, p.move.pos.y, p.move.pos.z)) out.push({ ...p.move.pos, h: bodyHeight(p.move.duck), id: p.id, soft: true });
    return out;
  }

  private spawnNpc(humans: SimPlayer[]) {
    const pts = [...(this.sim.map.ze?.npcSpawns ?? []), ...(this.stages[this.stage]?.zombieSpawns ?? [])];
    if (!pts.length) return;
    // Spawnpunkt außer Sicht- und Nahbereich, aber nicht zu weit weg
    let scored = pts
      .map((s) => {
        let dmin = Infinity;
        for (const h of humans) dmin = Math.min(dmin, Math.hypot(h.move.pos.x - s.pos.x, h.move.pos.z - s.pos.z));
        return { s, dmin };
      })
      .filter((x) => x.dmin > 20 && x.dmin < 90)
      .filter((x) => {
        // nur Punkte, von denen die Menschen erreichbar sind (nicht hinter geschlossenen Toren)
        if (!this.field) return true;
        const n = this.sim.nav.nearest(x.s.pos, 3);
        return n >= 0 && Number.isFinite(this.field[n]);
      });
    if (!scored.length) return;
    // Hinter einem geschlossenen Tor kommt niemand aus dem Nichts: Nachschub entsteht davor, solange es dort Punkte gibt
    const { around } = this;
    const outside = around ? scored.filter((x) => around[this.sim.nav.nearest(x.s.pos, 3)] === Infinity) : [];
    if (outside.length) scored = outside;
    scored.sort((a, b) => a.dmin - b.dmin);
    this.addNpc(scored[hash32(this.sim.tick, this.nextNpc, this.salt) % Math.min(3, scored.length)].s);
  }

  private addNpc(pick: SpawnPoint): Npc {
    const roll = hash32(this.nextNpc, 5, this.salt) % 100;
    const [pNormal, pSprint] = this.mutation === 'sprinter' ? [25, 92] : this.mutation === 'giants' ? [40, 50] : [62, 88];
    const type: 0 | 1 | 2 = roll < pNormal ? 0 : roll < pSprint ? 1 : 2;
    const hpScale = 0.7 + Math.min(16, this.sim.teamCount(1, true)) * 0.035;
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
    return n;
  }

  private damageNpc(id: number, by: SimPlayer, def: WeaponDef, region: HitRegion, dist: number, power: number, dir: Vec3) {
    const eye = this.sim.eyePos(by);
    const n = this.npcs.find((x) => x.id === id && x.alive);
    if (!n) return;
    const dmg = computeDamage(def, region, dist, 0, false, power).health * (by.id === this.lastStand ? ZOMBIE.lastStandDamage : 1);
    by.stats.hits++;
    this.npcDmg.set(by.id, (this.npcDmg.get(by.id) ?? 0) + Math.min(dmg, Math.max(0, n.hp)));
    n.move.vel.x += dir.x * 0.6;
    n.move.vel.z += dir.z * 0.6;
    this.hurtNpc(n, dmg, by, region === 'head', def.id);
    this.sim.events.push({ e: 'hit', a: by.id, v: -n.id, d: dmg, r: region, k: !n.alive, x: q2(eye.x + dir.x * dist), y: q2(eye.y + dir.y * dist), z: q2(eye.z + dir.z * dist), npc: true, ...(def.category === 'knife' ? { c: 1 as const } : null) });
  }

  private hurtNpc(n: Npc, dmg: number, by: SimPlayer | null, hs: boolean, weapon: string) {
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
      this.sim.events.push({ e: 'kill', a: by?.id ?? 0, v: -n.id, w: weapon, hs, wb: false, as: 0, npc: true });
    }
  }

  private clawHit(z: SimPlayer, v: SimPlayer, _dmg: number) {
    if (v.team !== 1 || this.phase !== 'live') return;
    // Infektion: Rüstung schützt einmalig
    if (v.armor > 0) {
      v.armor = 0;
      // Westen-Konter: der Zombie taumelt kurz zurück, der Überlebende bekommt einen Moment zum Absetzen
      const dx = z.move.pos.x - v.move.pos.x,
        dz = z.move.pos.z - v.move.pos.z;
      const l = Math.hypot(dx, dz) || 1;
      z.knock.x += (dx / l) * ZOMBIE.vestPush;
      z.knock.z += (dz / l) * ZOMBIE.vestPush;
      this.awakenUntil.set(z.id, Math.max(this.awakenUntil.get(z.id) ?? 0, this.sim.time + ZOMBIE.vestStagger));
      this.sim.events.push({ e: 'hit', a: z.id, v: v.id, d: 0, r: 'chest', k: false, x: q2(v.move.pos.x), y: q2(v.move.pos.y + 1.1), z: q2(v.move.pos.z) });
      return;
    }
    this.infect(v, z);
  }

  private infect(v: SimPlayer, by: SimPlayer | null) {
    if (by) {
      by.stats.kills++;
      by.stats.score += 3;
      this.infections.set(by.id, (this.infections.get(by.id) ?? 0) + 1);
    }
    this.sim.events.push({ e: 'infect', v: v.id, a: by?.id ?? 0 });
    this.sim.events.push({ e: 'kill', a: by?.id ?? 0, v: v.id, w: 'claws', hs: false, wb: false, as: 0 });
    v.stats.deaths++;
    this.makeZombie(v, false);
    // kurze Verwandlung: verhindert Ketteninfektionen im selben Augenblick und gibt den Umstehenden eine Chance
    this.awakenUntil.set(v.id, this.sim.time + ZOMBIE.turnSeconds);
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
  inPlay() {
    return this.phase === 'live';
  }
  canMove(p: SimPlayer) {
    return this.phase !== 'matchend' && !((this.awakenUntil.get(p.id) ?? 0) > this.sim.time);
  }
  canFire(p: SimPlayer) {
    return this.phase !== 'matchend' && !((this.awakenUntil.get(p.id) ?? 0) > this.sim.time);
  }
  canBuy(p: SimPlayer) {
    return this.phase === 'countdown' && p.team === 1;
  }
  buyFree() {
    return this.phase === 'countdown';
  }
  onKill(_k: SimPlayer | null, v: SimPlayer) {
    v.respawnAt = this.sim.time + (v.team === 2 ? ZOMBIE.respawnDelay : 3);
    // Menschen, die sterben (z. B. Fallschaden), werden zu Zombies
    if (v.team === 1 && this.phase === 'live') {
      v.team = 2;
      v.zclass = 2;
    }
  }
  allowDamage(a: SimPlayer, v: SimPlayer) {
    if (a.team === v.team) return 0;
    if (a.team === 2) return 0; // Zombies infizieren über clawHit
    return this.phase === 'live' ? (a.id === this.lastStand ? ZOMBIE.lastStandDamage : 1) : 0;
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
      // Sprung, wenn ein Mensch in mittlerer Distanz ist
      return { pos: best ? best.move.pos : null, walk: false, use: bd > 4 && bd < 12 && this.sim.time >= (p.leapReady ?? 0) };
    }
    const st = this.stages[this.stage];
    if (!st) return null;
    const now = this.sim.time;
    // Ergebnis kurz zwischenspeichern: Bots fragen jeden Tick, Ausweichsuche und Felder brauchen das nicht so oft
    const cached = this.goalCache.get(p.id);
    if (cached && now - cached.at < 0.15 && cached.stage === this.stage) return cached.g;
    const g = this.humanGoal(p, st, now);
    this.goalCache.set(p.id, { at: now, stage: this.stage, g });
    return g;
  }

  private goalCache = new Map<number, { at: number; stage: number; g: { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean } }>();

  private humanGoal(p: SimPlayer, st: ZeStage, now: number): { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean } {
    const nav = this.sim.nav;
    const z = st.action.kind === 'evac' && this.stageStarted ? st.action.zone : st.trigger;
    this.updateBotFields(now, z);
    const me = nav.nearest(p.move.pos, 3);
    // im Abschnitt verteilt stehen (nicht alle auf einem Fleck), beim Folgen geschlossener
    const hold = this.stageStarted && st.action.kind !== 'switch';
    const spread = hold ? 0.24 : 0.12;
    const cx = (z.min.x + z.max.x) / 2,
      cz = (z.min.z + z.max.z) / 2;
    const ox = ((hash32(p.id, 3) % 1000) / 1000 - 0.5) * (z.max.x - z.min.x) * spread * 2;
    const oz = ((hash32(p.id, 4) % 1000) / 1000 - 0.5) * (z.max.z - z.min.z) * spread * 2;
    const goal = { x: cx + ox, y: this.zoneFloor, z: cz + oz };
    // aus der Bahn, wenn gleich ein Kesselwagen kommt, ein Container fällt oder der Hubschrauber aufsetzt
    const clear = this.events.steer(p.move.pos, goal, (q) => nav.nearest(q, 1.2) >= 0);
    if (clear?.out) return { pos: clear.pos, walk: false, direct: true };
    // Ausweichen: Bedrohung (Zombie-Spieler oder Horde) auf kurzem Weg → lokal den Punkt suchen, der Abstand schafft
    // und dabei möglichst in Routenrichtung liegt (statt rückwärts in die nächste Ecke zu laufen)
    if (me >= 0 && this.threatField && this.threatField[me] < 7.5) {
      const esc = this.gates.walled(() => this.escapePoint(me, st.action.kind === 'evac' && this.stageStarted ? st.action.zone : null));
      if (esc) return { pos: esc, walk: false, direct: true };
    }
    if (this.stageStarted && st.action.kind === 'switch' && !this.switched) {
      const s = st.action.switchPos;
      const d = Math.hypot(s.x - p.move.pos.x, s.z - p.move.pos.z);
      return { pos: s, use: d < 1.8, walk: false };
    }
    return { pos: clear?.pos ?? goal, walk: false };
  }

  // Bot-Hilfsfelder (nur für Bots; Server-Kosten gemessen in scratch/ze): Weg zum Abschnittsziel, Abstand zur nächsten Bedrohung
  private routeField: Float32Array | null = null;
  private routeKey = '';
  private zoneFloor = 0;
  private routeAt = 0;
  private threatField: Float32Array | null = null;
  private threatAt = -1;

  private updateBotFields(now: number, z: Zone) {
    const nav = this.sim.nav;
    const key = `${this.stage}:${this.stageStarted}:${z.min.x},${z.min.z}`;
    if (key !== this.routeKey || now - this.routeAt > 3) {
      this.routeKey = key;
      this.routeAt = now;
      const nodes = nav.nodesInZone(z);
      this.routeField = nav.distanceField(nodes, 400);
      // Zonen beginnen unter dem Boden; mit deren Unterkante fände die Wegsuche kein Ziel und die Bots blieben stehen
      const ys = nodes.map((n) => nav.ys[n]).sort((a, b) => a - b);
      this.zoneFloor = ys[Math.floor(ys.length / 10)] ?? z.min.y + 1; // unterste Ebene, nicht Dach oder Kisten
    }
    if (now - this.threatAt >= 0.4) {
      this.threatAt = now;
      const src: number[] = [];
      for (const o of this.sim.players.values()) if (o.alive && o.team === 2) src.push(nav.nearest(o.move.pos, 2));
      for (const n of this.npcs) if (n.alive) src.push(nav.nearest(n.move.pos, 2));
      this.threatField = this.gates.walled(() => nav.distanceField(src, 10));
    }
  }

  private escapePoint(start: number, keepIn: Zone | null): Vec3 | null {
    const nav = this.sim.nav;
    const tf = this.threatField!,
      rf = this.routeField;
    const seen = new Map<number, number>([[start, 0]]);
    const queue = [start];
    let best = start,
      bestS = -Infinity;
    const r0 = rf ? rf[start] : 0;
    while (queue.length) {
      const c = queue.shift()!;
      const depth = seen.get(c)!;
      const t = Math.min(10, tf[c]);
      const rd = rf && Number.isFinite(rf[c]) ? rf[c] - r0 : 0;
      // offene Flächen bevorzugen (Ecken sind Fallen), in Evakuierung die Zone nicht verlassen
      let s = t - 0.45 * rd + (nav.adj[c].length >= 8 ? 0.6 : 0);
      if (keepIn && !inZone(nav.pos(c), keepIn)) s -= 20;
      if (s > bestS) {
        bestS = s;
        best = c;
      }
      if (depth >= 6) continue;
      for (const nb of nav.adj[c])
        if (!seen.has(nb) && !nav.blocked[nb]) {
          seen.set(nb, depth + 1);
          queue.push(nb);
        }
    }
    return best === start ? null : nav.pos(best);
  }

  roundInfo(p: SimPlayer | null = null): RoundInfo {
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
      ze: {
        humans: this.sim.teamCount(1, true),
        zombies: this.sim.teamCount(2, true) + this.npcs.filter((n) => n.alive).length,
        mutation: this.mutation,
        lastStand: this.lastStand || undefined,
        leap: p && p.team === 2 && p.zclass ? Math.round(Math.max(0, (p.leapReady ?? 0) - now) * 10) / 10 : undefined,
        awaken: p && (this.awakenUntil.get(p.id) ?? 0) > now ? Math.round(((this.awakenUntil.get(p.id) ?? 0) - now) * 10) / 10 : undefined,
      },
      winner: this.phase === 'roundend' || this.phase === 'matchend' ? this.lastWinner : undefined,
      reason: this.phase === 'roundend' ? this.lastReason : undefined,
    };
  }
}
