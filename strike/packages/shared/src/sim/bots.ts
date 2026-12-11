import { MOVEMENT } from '../config';
import { activeHeld, activeWeapon } from '../gunplay';
import { BTN, type UserCmd } from '../input';
import { anglesFromDir, angleDiff, clamp, DEG, dirFromAngles, hash32, type Vec3 } from '../math';
import { eyeHeight } from '../movement';
import type { Simulation } from './Simulation';
import type { SimPlayer } from './types';
import type { BombMode } from './modes/BombMode';

export interface BotTarget {
  id: number;
  pos: Vec3;
  /** Höhe des Zielpunkts über den Füßen */
  aimHeight: number;
  headHeight: number;
  npc: boolean;
}

/**
 * Bot-KI: Wahrnehmung (Sichtlinie, Sichtfeld, Rauch, Blendung, Gehör), Reaktionszeit, begrenzte Drehrate,
 * Rückstoßkontrolle nach Skill, Navigation über das NavGrid, Ziele je Spielmodus.
 * Bots erzeugen normale UserCmds – sie unterliegen exakt denselben Bewegungs- und Waffenregeln wie Menschen.
 * Sie werden in allen Listen ausdrücklich als BOT gekennzeichnet.
 */
export class BotBrain {
  private seq = 0;
  private path: number[] = [];
  private pathIdx = 0;
  private pathGoal: Vec3 | null = null;
  private repathAt = 0;
  private target: BotTarget | null = null;
  private reactAt = 0;
  private lastKnown: Vec3 | null = null;
  private lastKnownAt = -10;
  private aimYaw = 0;
  private aimPitch = 0;
  private errYaw = 0;
  private errPitch = 0;
  private strafeDir = 1;
  private strafeSwitch = 0;
  private stuckCheck = 0;
  private stuckPos: Vec3 = { x: 0, y: 0, z: 0 };
  private jumpNext = false;
  private boughtRound = -1;
  private wanderGoal: Vec3 | null = null;
  private holdLook = 0;
  private burst = 0;
  private fireToggle = false;
  private perceiveTick = 0;

  constructor(
    private sim: Simulation,
    private p: SimPlayer,
  ) {}

  onSpawn() {
    this.path = [];
    this.pathGoal = null;
    this.target = null;
    this.wanderGoal = null;
    this.aimYaw = this.p.yaw;
    this.aimPitch = 0;
    this.lastKnown = null;
  }

  private get skill() {
    return clamp(this.p.skill, 0, 1);
  }

  think(dt: number): UserCmd {
    const p = this.p;
    const sim = this.sim;
    const cmd: UserCmd = { seq: ++this.seq, buttons: 0, yaw: this.aimYaw, pitch: this.aimPitch, viewTick: sim.tick, sw: 0 };
    if (!p.alive) return cmd;
    const now = sim.time;
    this.maybeBuy();

    // --- Wahrnehmung (alle 4 Ticks) ---
    if (++this.perceiveTick % 4 === 0) this.perceive(now);
    const flashed = p.flashUntil > now && p.flashUntil - now > p.flashDur * 0.35;

    const eye = sim.eyePos(p);
    let moveDir: Vec3 | null = null;
    let wantWalk = false;
    let holdUse = false;
    const def = activeWeapon(p.gun);
    const held = activeHeld(p.gun);

    if (this.target && !flashed) {
      const t = this.target;
      const aimPt = { x: t.pos.x, y: t.pos.y + (this.skill > 0.55 && hash32(t.id, Math.floor(now)) % 3 === 0 ? t.headHeight : t.aimHeight), z: t.pos.z };
      const d = { x: aimPt.x - eye.x, y: aimPt.y - eye.y, z: aimPt.z - eye.z };
      const dist = Math.hypot(d.x, d.y, d.z);
      const want = anglesFromDir(d);
      // Rückstoßkompensation (Skill-abhängig)
      const comp = 0.3 + this.skill * 0.65;
      want.pitch -= p.gun.recoilPitch * DEG * comp;
      want.yaw += p.gun.recoilYaw * DEG * comp;
      this.turnTowards(want.yaw + this.errYaw, want.pitch + this.errPitch, dt, 1);
      // Zielfehler baut sich über die Zeit ab
      const decay = Math.exp(-dt * (1.5 + this.skill * 5));
      this.errYaw *= decay;
      this.errPitch *= decay;
      const errAng = Math.hypot(angleDiff(this.aimYaw, want.yaw), this.aimPitch - want.pitch);
      const tol = Math.atan(0.3 / Math.max(1, dist)) + 0.01;
      const canShoot = now >= this.reactAt && errAng < tol * (2.2 - this.skill) && def.category !== 'grenade';
      if (def.category === 'knife') {
        moveDir = { x: d.x, y: 0, z: d.z };
        if (dist < 2) cmd.buttons |= BTN.ATTACK;
      } else if (held && held.mag === 0) {
        cmd.buttons |= BTN.RELOAD;
        moveDir = this.strafe(now);
      } else if (canShoot) {
        if (def.zoom && p.gun.zoom < 0 && dist > 8) cmd.buttons |= BTN.ATTACK2;
        else if (def.auto) {
          // Feuerstöße auf Distanz, Dauerfeuer auf kurze Distanz
          const burstLen = dist > 25 ? 3 + Math.round(this.skill * 2) : 30;
          if (this.burst < burstLen || p.gun.accum < 0.3) {
            cmd.buttons |= BTN.ATTACK;
            if (p.gun.time - p.gun.lastShot < 0.02) this.burst++;
          } else if (p.gun.time - p.gun.lastShot > 0.3) this.burst = 0;
        } else {
          this.fireToggle = !this.fireToggle;
          if (this.fireToggle) cmd.buttons |= BTN.ATTACK;
        }
        // Gute Bots stoppen zum Schießen (Counter-Strafe), schwache laufen weiter
        if (this.skill < 0.45) moveDir = this.strafe(now);
      } else {
        moveDir = this.skill > 0.6 ? null : this.strafe(now);
      }
      if (def.category !== 'knife' && dist < 3 && p.zclass === 0) moveDir = { x: -d.x, y: 0, z: -d.z };
      if (p.zclass) moveDir = { x: d.x, y: 0, z: d.z };
      if (p.zclass && dist < 2.2) cmd.buttons |= BTN.ATTACK;
    } else {
      // --- Navigation ---
      const goal = this.chooseGoal(now);
      if (goal.use) holdUse = true;
      wantWalk = goal.walk;
      if (goal.pos) {
        const next = this.followPath(goal.pos, now);
        if (next) {
          moveDir = { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z };
          const ang = anglesFromDir({ x: moveDir.x, y: 0, z: moveDir.z });
          // Blick: in Laufrichtung, im Zielbereich umsehen
          this.turnTowards(ang.yaw, 0, dt, 0.5);
        } else if (goal.look) {
          this.turnTowards(goal.look.yaw, goal.look.pitch, dt, 0.25);
        }
      }
      if (!this.target && held && held.mag < activeWeapon(p.gun).magSize * 0.4 && held.reserve > 0) cmd.buttons |= BTN.RELOAD;
      if (p.gun.zoom >= 0 && !this.target) cmd.buttons |= p.gun.attack2Held ? 0 : BTN.ATTACK2;
    }
    if (holdUse) {
      cmd.buttons |= BTN.USE;
      moveDir = null;
    }
    // Waffe wählen: Primär > Sekundär > Messer; Zombies nur Klauen
    if (!p.zclass) {
      if (p.gun.active !== 1 && p.gun.slots[1] && (p.gun.slots[1].mag > 0 || p.gun.slots[1].reserve > 0)) cmd.sw = 1;
      else if (p.gun.active === 3 && p.gun.slots[2]) cmd.sw = 2;
      else if (p.gun.active === 4) cmd.sw = p.gun.slots[1] ? 1 : 2;
    }

    if (moveDir) {
      const l = Math.hypot(moveDir.x, moveDir.z);
      if (l > 0.05) {
        const fx = -Math.sin(this.aimYaw),
          fz = -Math.cos(this.aimYaw);
        const rx = Math.cos(this.aimYaw),
          rz = -Math.sin(this.aimYaw);
        const f = (moveDir.x * fx + moveDir.z * fz) / l;
        const r = (moveDir.x * rx + moveDir.z * rz) / l;
        if (f > 0.38) cmd.buttons |= BTN.FORWARD;
        if (f < -0.38) cmd.buttons |= BTN.BACK;
        if (r > 0.38) cmd.buttons |= BTN.RIGHT;
        if (r < -0.38) cmd.buttons |= BTN.LEFT;
      }
      // Stuck-Erkennung
      if (now > this.stuckCheck) {
        const moved = Math.hypot(p.move.pos.x - this.stuckPos.x, p.move.pos.z - this.stuckPos.z);
        if (moved < 0.35 && !this.target) {
          this.jumpNext = true;
          this.repathAt = 0;
          this.path = [];
        }
        this.stuckPos = { ...p.move.pos };
        this.stuckCheck = now + 1.0;
      }
    }
    if (this.jumpNext && p.move.onGround) {
      cmd.buttons |= BTN.JUMP;
      this.jumpNext = false;
    }
    if (wantWalk) cmd.buttons |= BTN.WALK;
    cmd.yaw = ((this.aimYaw % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    cmd.pitch = clamp(this.aimPitch, -1.5, 1.5);
    return cmd;
  }

  private strafe(now: number): Vec3 {
    if (now > this.strafeSwitch) {
      this.strafeDir *= -1;
      this.strafeSwitch = now + 0.35 + ((hash32(this.p.id, Math.floor(now * 10)) % 100) / 100) * 0.6;
    }
    const rx = Math.cos(this.aimYaw),
      rz = -Math.sin(this.aimYaw);
    return { x: rx * this.strafeDir, y: 0, z: rz * this.strafeDir };
  }

  private turnTowards(yaw: number, pitch: number, dt: number, speedMul: number) {
    const maxRate = (240 + 620 * this.skill) * DEG * speedMul;
    const dy = angleDiff(this.aimYaw, yaw);
    const dp = pitch - this.aimPitch;
    // weiche Annäherung mit begrenzter Drehrate
    const k = Math.min(1, dt * (8 + 10 * this.skill));
    this.aimYaw += clamp(dy * k * 3, -maxRate * dt, maxRate * dt);
    this.aimPitch += clamp(dp * k * 3, -maxRate * dt, maxRate * dt);
  }

  private enemiesOf(): BotTarget[] {
    const out: BotTarget[] = [];
    for (const o of this.sim.players.values()) {
      if (!o.alive || o === this.p || o.team === this.p.team || o.team === 0) continue;
      out.push({ id: o.id, pos: o.move.pos, aimHeight: o.move.duck > 0.5 ? 0.9 : 1.25, headHeight: eyeHeight(o.move.duck) + 0.02, npc: false });
    }
    if (this.sim.botNpcTargets && this.p.zclass === 0) out.push(...this.sim.botNpcTargets());
    return out;
  }

  private perceive(now: number) {
    const p = this.p;
    const eye = this.sim.eyePos(p);
    const look = dirFromAngles(this.aimYaw, this.aimPitch);
    const flashed = p.flashUntil > now;
    let best: BotTarget | null = null;
    let bestD = Infinity;
    for (const t of this.enemiesOf()) {
      const head = { x: t.pos.x, y: t.pos.y + t.headHeight, z: t.pos.z };
      const dx = head.x - eye.x,
        dy = head.y - eye.y,
        dz = head.z - eye.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > 90) continue;
      const dot = (dx * look.x + dy * look.y + dz * look.z) / d;
      const enemy = t.npc ? null : this.sim.players.get(t.id);
      const heard = enemy ? this.sim.tick - enemy.lastFireTick < 30 && d < 35 : d < 4;
      const inFov = dot > Math.cos(70 * DEG);
      if (!inFov && !heard && !(this.target && this.target.id === t.id)) continue;
      if (flashed && d > 3) continue;
      const chest = { x: t.pos.x, y: t.pos.y + t.aimHeight, z: t.pos.z };
      const visible = this.sim.world.lineOfSight(eye, head) || this.sim.world.lineOfSight(eye, chest);
      if (!visible || this.sim.smokeBlocks(eye, head)) {
        if (heard && enemy) {
          this.lastKnown = { ...t.pos };
          this.lastKnownAt = now;
        }
        continue;
      }
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    if (best) {
      if (!this.target || this.target.id !== best.id) {
        // neue Sichtung: Reaktionszeit + anfänglicher Zielfehler
        const react = 0.55 - this.skill * 0.37 + (hash32(best.id, this.sim.tick) % 100) / 1000;
        this.reactAt = now + react;
        const e = (1 - this.skill) * 6 + 1;
        this.errYaw = ((hash32(this.p.id, this.sim.tick, 1) % 200) / 100 - 1) * e * DEG;
        this.errPitch = ((hash32(this.p.id, this.sim.tick, 2) % 200) / 100 - 1) * e * 0.6 * DEG;
        this.burst = 0;
      }
      this.target = best;
      this.lastKnown = { ...best.pos };
      this.lastKnownAt = now;
    } else if (this.target) {
      this.target = null;
    }
  }

  private followPath(goal: Vec3, now: number): Vec3 | null {
    const p = this.p;
    const nav = this.sim.nav;
    const goalMoved = !this.pathGoal || Math.hypot(goal.x - this.pathGoal.x, goal.z - this.pathGoal.z) > 2.5;
    if (goalMoved || now > this.repathAt || this.pathIdx >= this.path.length) {
      const s = nav.nearest(p.move.pos);
      const t = nav.nearest(goal, 6);
      const path = nav.path(s, t);
      this.path = path ?? [];
      this.pathIdx = 0;
      this.pathGoal = { ...goal };
      this.repathAt = now + 2.5 + (p.id % 5) * 0.2;
      if (!path) return null;
    }
    while (this.pathIdx < this.path.length) {
      const n = this.path[this.pathIdx];
      const np = nav.pos(n);
      const d = Math.hypot(np.x - p.move.pos.x, np.z - p.move.pos.z);
      if (d < 0.7 && Math.abs(np.y - p.move.pos.y) < 1.2) {
        this.pathIdx++;
        continue;
      }
      // Vorausschauen: bis zu 4 Knoten überspringen, wenn direkt erreichbar
      let best = this.pathIdx;
      for (let k = 1; k <= 4 && this.pathIdx + k < this.path.length; k++) {
        const q = nav.pos(this.path[this.pathIdx + k]);
        if (Math.abs(q.y - p.move.pos.y) > MOVEMENT.stepHeight) break;
        const a = { x: p.move.pos.x, y: p.move.pos.y + 0.5, z: p.move.pos.z };
        const b = { x: q.x, y: q.y + 0.5, z: q.z };
        if (this.sim.world.lineOfSight(a, b) && this.sim.world.lineOfSight({ ...a, y: a.y + 1 }, { ...b, y: b.y + 1 })) best = this.pathIdx + k;
        else break;
      }
      return nav.pos(this.path[best]);
    }
    return null;
  }

  /** Modusabhängiges Ziel. */
  private chooseGoal(now: number): { pos: Vec3 | null; use?: boolean; walk: boolean; look?: { yaw: number; pitch: number } } {
    const p = this.p;
    const sim = this.sim;
    // Zuletzt gesehenen Gegner verfolgen
    if (this.lastKnown && now - this.lastKnownAt < 5 && p.zclass === 0 && sim.modeId !== 'zombie') return { pos: this.lastKnown, walk: false };
    if (sim.botGoal) {
      const g = sim.botGoal(p);
      if (g) return g;
    }
    if (sim.modeId === 'competitive' || sim.modeId === 'casual' || (sim.modeId === 'practice' && sim.map.mode === 'bomb')) {
      const mode = sim.mode as unknown as BombMode;
      const sites = sim.map.bombsites;
      const siteIdx = hash32(mode.round, 991) % Math.max(1, sites.length);
      if (mode.phase === 'planted') {
        const bp = mode.bomb.pos;
        if (p.team === 2) {
          const d = Math.hypot(bp.x - p.move.pos.x, bp.z - p.move.pos.z);
          return { pos: bp, use: d < 1.2, walk: false };
        }
        return this.holdAround(bp, now, 6);
      }
      if (p.team === 1) {
        if (mode.bomb.state === 1) {
          // nächster Angreifer holt die Bombe
          return { pos: mode.bomb.pos, walk: false };
        }
        const site = sites[siteIdx];
        if (!site) return { pos: null, walk: false };
        const c = { x: (site.zone.min.x + site.zone.max.x) / 2, y: site.zone.min.y + 1, z: (site.zone.min.z + site.zone.max.z) / 2 };
        if (p.hasBomb) {
          const inSite = p.move.pos.x > site.zone.min.x + 1 && p.move.pos.x < site.zone.max.x - 1 && p.move.pos.z > site.zone.min.z + 1 && p.move.pos.z < site.zone.max.z - 1;
          return { pos: c, use: inSite && p.move.onGround, walk: false };
        }
        // Begleiter: leicht versetzt zum Platz
        const off = ((p.id * 37) % 7) - 3;
        return { pos: { x: c.x + off, y: c.y, z: c.z - off }, walk: false };
      }
      // Verteidiger: auf Plätze aufteilen und halten
      const site = sites[p.id % Math.max(1, sites.length)];
      if (!site) return { pos: null, walk: false };
      const c = { x: (site.zone.min.x + site.zone.max.x) / 2, y: site.zone.min.y + 1, z: (site.zone.min.z + site.zone.max.z) / 2 };
      return this.holdAround(c, now, 5);
    }
    // Training / sonst: herumstreifen
    return this.wander(now);
  }

  private holdAround(c: Vec3, now: number, r: number) {
    const p = this.p;
    if (!this.wanderGoal || Math.hypot(this.wanderGoal.x - c.x, this.wanderGoal.z - c.z) > r * 1.5 || now > this.holdLook) {
      const h = hash32(p.id, Math.floor(now / 6));
      this.wanderGoal = { x: c.x + ((h % 100) / 50 - 1) * r, y: c.y, z: c.z + (((h >>> 8) % 100) / 50 - 1) * r };
      this.holdLook = now + 6;
    }
    const d = Math.hypot(this.wanderGoal.x - p.move.pos.x, this.wanderGoal.z - p.move.pos.z);
    if (d < 1.5) {
      const ang = (hash32(p.id, Math.floor(now / 2.5)) % 628) / 100;
      return { pos: null, walk: true, look: { yaw: ang, pitch: 0 } };
    }
    return { pos: this.wanderGoal, walk: false };
  }

  private wander(now: number) {
    const nav = this.sim.nav;
    if (!this.wanderGoal || Math.hypot(this.wanderGoal.x - this.p.move.pos.x, this.wanderGoal.z - this.p.move.pos.z) < 2 || now > this.holdLook) {
      // zufälliger erreichbarer Knoten in der Nähe des eigenen Spawnbereichs
      const spawns = this.sim.map.spawns[this.p.team === 2 ? 2 : 1];
      const base = spawns[hash32(this.p.id, Math.floor(now / 9)) % spawns.length].pos;
      const n = nav.nearest({ x: base.x + ((hash32(this.p.id, Math.floor(now)) % 24) - 12), y: base.y, z: base.z + ((hash32(Math.floor(now), this.p.id) % 40) - 20) }, 8);
      this.wanderGoal = n >= 0 ? nav.pos(n) : base;
      this.holdLook = now + 9;
    }
    return { pos: this.wanderGoal, walk: false };
  }

  private maybeBuy() {
    const sim = this.sim;
    if (sim.modeId === 'zombie' || (sim.modeId === 'practice' && sim.map.mode === 'training')) return;
    const mode = sim.mode as unknown as BombMode;
    if (mode.phase !== 'freeze' || this.boughtRound === mode.round) return;
    this.boughtRound = mode.round;
    const p = this.p;
    const team = p.team as 1 | 2;
    const rifle = team === 1 ? 'ak' : 'm4';
    const rifleCost = team === 1 ? 2700 : 2900;
    if (!p.gun.slots[1]) {
      if (p.money >= rifleCost + 1000) {
        sim.buy(p.id, 'helmet');
        if (this.skill > 0.6 && hash32(p.id, mode.round) % 8 === 0 && p.money >= 4750) sim.buy(p.id, 'awm');
        else sim.buy(p.id, rifle);
      } else if (p.money >= rifleCost + 650) {
        sim.buy(p.id, 'kevlar');
        sim.buy(p.id, rifle);
      } else if (p.money >= 2000 && mode.round > 1) {
        sim.buy(p.id, 'kevlar');
        sim.buy(p.id, hash32(p.id, mode.round) % 2 ? 'mako' : 'falcon');
      } else if (p.money >= 1000 && mode.round > 1) {
        sim.buy(p.id, 'kevlar');
      }
    } else if (p.armor < 50 && p.money >= 1000) sim.buy(p.id, 'helmet');
    if (team === 2 && p.money >= 400 && !p.defuser) sim.buy(p.id, 'defuser');
    for (const g of ['smoke', 'flash', 'frag']) if (p.money >= 1200) sim.buy(p.id, g);
    if (!p.gun.slots[1] && p.money >= 700 && mode.round > 1) sim.buy(p.id, 'vector45');
  }
}
