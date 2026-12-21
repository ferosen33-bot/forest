import { MOVEMENT } from '../config';
import { activeHeld, activeWeapon } from '../gunplay';
import { BTN, type UserCmd } from '../input';
import { anglesFromDir, angleDiff, clamp, DEG, dirFromAngles, hash32, type Vec3 } from '../math';
import { eyeHeight } from '../movement';
import type { Simulation } from './Simulation';
import type { SimPlayer } from './types';
import type { BombMode } from './modes/BombMode';

const HOLD_T = 0.5;
const ENTRY_CACHE = new WeakMap<Simulation, Map<number, Vec3 | null>>();
/** Geteiltes Team-Wissen (wie ein Callout): letzte Gegnersichtung je Team. */
const INTEL = new WeakMap<Simulation, Record<number, { pos: Vec3; t: number } | undefined>>();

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
  /** Pro Sichtung gewürfelt: Kopf anvisieren? (sonst Oberkörper) */
  private aimHead = false;
  /** Pro Sichtung gewürfelt: vertikaler Versatz des Zielpunkts am Körper (m) */
  private aimOffY = 0;
  /** Pro Sichtung gewürfelt: wie stark der Rückstoß gegengezogen wird (unter 1 = Spray wandert hoch, über 1 = tief) */
  private comp = 0.8;
  /** Hält gerade einen Winkel (steht, Blick vorgerichtet) */
  private holding = false;
  /** Sichtungen je Gegner (erste/letzte Sichtung) – für Analysewerkzeuge */
  private retreatUntil = 0;
  private fleeGoal: Vec3 | null = null;
  private fleeFrom: Vec3 | null = null;
  readonly seen = new Map<number, { first: number; last: number }>();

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
      const aimPt = { x: t.pos.x, y: t.pos.y + (this.aimHead ? t.headHeight : t.aimHeight + this.aimOffY), z: t.pos.z };
      const d = { x: aimPt.x - eye.x, y: aimPt.y - eye.y, z: aimPt.z - eye.z };
      const dist = Math.hypot(d.x, d.y, d.z);
      const want = anglesFromDir(d);
      // Rückstoßkompensation: nie perfekt – Stärke pro Gefecht gewürfelt, dazu Zittern je Schuss
      const shotN = Math.floor(p.gun.shotsFired);
      const jit = (1 - this.skill) * 0.9 + 0.15;
      want.pitch -= (p.gun.recoilPitch * this.comp + (((hash32(p.id, shotN, 7) % 200) / 100 - 1) * jit * Math.min(1, shotN / 3))) * DEG;
      want.yaw += (p.gun.recoilYaw * this.comp + (((hash32(p.id, shotN, 8) % 200) / 100 - 1) * jit * Math.min(1, shotN / 3))) * DEG;
      this.turnTowards(want.yaw + this.errYaw, want.pitch + this.errPitch, dt, 1);
      // Zielfehler baut sich über die Zeit ab
      const decay = Math.exp(-dt * (1.5 + this.skill * 5));
      this.errYaw *= decay;
      this.errPitch *= decay;
      const errAng = Math.hypot(angleDiff(this.aimYaw, want.yaw), this.aimPitch - want.pitch);
      // Schusstoleranz: etwa halbe Körperbreite – auf Distanz entsprechend enger (kein Fern-Gespamme)
      const tol = Math.atan(0.32 / Math.max(1, dist)) + 0.003;
      const longRange = dist > 32 && def.category !== 'sniper' && def.category !== 'shotgun';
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
          // Nah: Dauerfeuer · Mittel: Feuerstöße · Fern: Einzelschüsse, erst wenn die Streuung abgeklungen ist
          const burstLen = longRange ? 1 + Math.round(this.skill) : dist > 14 ? 3 + Math.round(this.skill * 3) : 30;
          const settled = p.gun.accum < (longRange ? 0.12 : 0.3);
          if (this.burst < burstLen || (settled && p.gun.time - p.gun.lastShot > (longRange ? 0.32 : 0.22))) {
            if (this.burst >= burstLen) this.burst = 0;
            cmd.buttons |= BTN.ATTACK;
            if (p.gun.time - p.gun.lastShot < 0.02) this.burst++;
          }
        } else {
          this.fireToggle = !this.fireToggle;
          if (this.fireToggle && (!longRange || p.gun.accum < 0.2)) cmd.buttons |= BTN.ATTACK;
        }
        // Gute Bots stoppen zum Schießen (Counter-Strafe), schwache laufen weiter – auf Distanz stoppen fast alle
        if (this.skill < 0.45 && !(longRange && this.skill > 0.2)) moveDir = this.strafe(now);
      } else {
        moveDir = this.skill > 0.6 ? null : this.strafe(now);
      }
      // Zombie Escape: Überlebende halten Abstand zu Zombies (jeder Treffer infiziert)
      if (def.category !== 'knife' && dist < (this.sim.modeId === 'zombie' ? 7 : 3) && p.zclass === 0) moveDir = { x: -d.x, y: 0, z: -d.z };
      // In Unterzahl auf Distanz (≥3 Gegner gleichzeitig in Sicht): Sichtlinie brechen statt Duell
      if (p.zclass === 0 && def.category !== 'knife' && dist > 18 && now > this.retreatUntil - 3) {
        let vis = 0;
        for (const sn of this.seen.values()) if (now - sn.last < 0.3) vis++;
        if (vis >= 3) this.retreatUntil = now + 1.6;
      }
      // Zombie Escape: Überlebende schießen in der Bewegung und folgen dabei Route bzw. Ausweichpunkt (kein Stehenbleiben im Pulk)
      if (this.sim.modeId === 'zombie' && p.zclass === 0 && this.sim.botGoal) {
        this.retreatUntil = 0;
        const g = this.sim.botGoal(p);
        if (g?.use) holdUse = true;
        const next = g?.pos ? (g.direct ? g.pos : this.followPath(g.pos, now)) : null;
        if (next && g?.pos && Math.hypot(g.pos.x - p.move.pos.x, g.pos.z - p.move.pos.z) > 1.2) moveDir = { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z };
        else if (dist < 7) moveDir = { x: -d.x, y: 0, z: -d.z };
      }
      if (now < this.retreatUntil) {
        const spawns = this.sim.map.spawns[p.team === 2 ? 2 : 1];
        const next = this.followPath(spawns[p.id % spawns.length].pos, now);
        if (next) moveDir = { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z };
      }
      const danger = this.bombDanger();
      if (danger) {
        const g = this.flee(danger).pos;
        const next = g && this.followPath(g, now);
        if (next) moveDir = { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z };
      }
      if (p.zclass) moveDir = { x: d.x, y: 0, z: d.z };
      if (p.zclass && dist < 2.2) cmd.buttons |= BTN.ATTACK;
    } else {
      // --- Navigation ---
      const goal = this.chooseGoal(now);
      this.holding = !goal.pos && !!goal.look;
      if (goal.use) holdUse = true;
      wantWalk = goal.walk;
      if (goal.pos) {
        const next = goal.direct ? goal.pos : this.followPath(goal.pos, now);
        if (next) {
          moveDir = { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z };
          const ang = anglesFromDir({ x: moveDir.x, y: 0, z: moveDir.z });
          // Blick: in Laufrichtung, im Zielbereich umsehen
          this.turnTowards(ang.yaw, 0, dt, 0.5);
        } else if (goal.look) {
          this.turnTowards(goal.look.yaw, goal.look.pitch, dt, 0.25);
        }
      } else if (goal.look) {
        // Position bezogen: Winkel halten
        this.turnTowards(goal.look.yaw, goal.look.pitch, dt, 0.25);
      }
      if (!this.target && held && held.mag < activeWeapon(p.gun).magSize * 0.4 && held.reserve > 0) cmd.buttons |= BTN.RELOAD;
      if (p.gun.zoom >= 0 && !this.target) cmd.buttons |= p.gun.attack2Held ? 0 : BTN.ATTACK2;
    }
    if (this.target) this.holding = false;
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
      out.push({ id: o.id, pos: o.move.pos, aimHeight: o.move.duck > 0.5 ? 0.85 : 1.18, headHeight: eyeHeight(o.move.duck) + 0.02, npc: false });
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
      // Gehör: Schüsse bis 35 m, laute Schritte (Rennen, nicht Schleichen/Ducken) bis 16 m
      const running = enemy ? Math.hypot(enemy.move.vel.x, enemy.move.vel.z) > MOVEMENT.runSpeed * 0.55 && enemy.move.onGround : false;
      const heard = enemy ? (this.sim.tick - enemy.lastFireTick < 30 && d < 35) || (running && d < 16) : d < 4;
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
      const sn = this.seen.get(t.id);
      if (!sn || now - sn.last > 2) this.seen.set(t.id, { first: now, last: now });
      else sn.last = now;
      // Zombie Escape: infizierende Spielerzombies sind gefährlicher als die Horde → bevorzugt bekämpfen
      const score = this.sim.modeId === 'zombie' && !t.npc ? d * 0.4 : d;
      if (score < bestD) {
        bestD = score;
        best = t;
      }
    }
    if (best) {
      if (!this.target || this.target.id !== best.id) {
        // neue Sichtung: Reaktionszeit + anfänglicher Zielfehler
        let react = 0.55 - this.skill * 0.37 + (hash32(best.id, this.sim.tick) % 100) / 1000;
        let e = (1 - this.skill) * 6 + 1.5;
        // Vorgezielter Winkel: wer steht und schon in die Richtung schaut, reagiert schneller und genauer
        const bd = { x: best.pos.x - eye.x, y: best.pos.y + best.aimHeight - eye.y, z: best.pos.z - eye.z };
        const bl = Math.hypot(bd.x, bd.y, bd.z) || 1;
        const off = Math.acos(clamp((bd.x * look.x + bd.y * look.y + bd.z * look.z) / bl, -1, 1));
        const selfSpeed = Math.hypot(p.move.vel.x, p.move.vel.z);
        if (this.holding && off < 22 * DEG) {
          react *= 0.6;
          e *= 0.45;
        } else if (selfSpeed > MOVEMENT.runSpeed * 0.5) {
          react += 0.08;
        }
        // Gegner ist weit außerhalb der Blickmitte → erst umdrehen (Drehrate begrenzt das ohnehin), etwas später
        if (off > 60 * DEG) react += 0.1;
        this.reactAt = now + react;
        const r = (k: number) => (hash32(this.p.id, this.sim.tick, k) % 1000) / 1000;
        this.errYaw = (r(1) * 2 - 1) * e * DEG;
        this.errPitch = (r(2) * 2 - 1) * e * 0.6 * DEG;
        this.burst = 0;
        // Zielpunkt dieses Gefechts: meist Oberkörper, gelegentlich Kopf (mehr bei starken Bots)
        this.aimHead = r(3) < 0.06 + this.skill * 0.22;
        this.aimOffY = (r(4) * 2 - 1) * 0.14 - 0.04;
        this.comp = 0.5 + this.skill * 0.42 + (r(5) * 2 - 1) * 0.22;
      }
      this.target = best;
      if (!best.npc) {
        let intel = INTEL.get(this.sim);
        if (!intel) INTEL.set(this.sim, (intel = {}));
        intel[p.team] = { pos: { ...best.pos }, t: now };
      }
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
  private chooseGoal(now: number): { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number } } {
    const p = this.p;
    const sim = this.sim;
    // Explosion steht bevor → raus aus dem Radius (vor allem anderen)
    const danger = this.bombDanger();
    if (danger) return this.flee(danger);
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
        const d = Math.hypot(bp.x - p.move.pos.x, bp.z - p.move.pos.z);
        const left = mode.bomb.timer;
        if (p.team === 2) {
          // Retake gemeinsam: erst in ~20 m Abstand sammeln, alle starten zur selben Restzeit (Bot-übergreifend synchron)
          const need = (p.defuser ? 5 : 10) + 20 / (MOVEMENT.runSpeed * 0.9);
          if (left > need + 9 && mode.bomb.defuser !== p.id) return this.holdAround(bp, now, 23, bp, 18);
          return { pos: bp, use: d < 1.2, walk: false };
        }
        return this.holdAround(bp, now, 11, bp, 7);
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
        // Begleiter: meist mit der Bombe, je nach Runde drücken 1–2 den anderen Platz (bindet Verteidiger)
        const split = hash32(mode.round, 313) % 3; // 0: alle zusammen, 1: einer, 2: zwei am anderen Platz
        const others = [...sim.players.values()].filter((o) => o.team === 1 && o.bot && !o.hasBomb).sort((a, b) => a.id - b.id);
        const oi = others.indexOf(p);
        const lurk = sites.length > 1 && oi >= 0 && oi < split && now - mode.roundStart < 45;
        const tgt = lurk ? sites[(siteIdx + 1) % sites.length] : site;
        const tc = { x: (tgt.zone.min.x + tgt.zone.max.x) / 2, y: tgt.zone.min.y + 1, z: (tgt.zone.min.z + tgt.zone.max.z) / 2 };
        const off = ((p.id * 37) % 7) - 3;
        return { pos: { x: tc.x + off, y: tc.y, z: tc.z - off }, walk: false };
      }
      // Verteidiger: gleichmäßig auf die Plätze aufteilen, in Anlaufrichtung der Angreifer schauen
      const mates = [...sim.players.values()].filter((o) => o.team === 2 && o.bot).sort((a, b) => a.id - b.id);
      const ord = Math.max(0, mates.indexOf(p));
      let si = ord % Math.max(1, sites.length);
      // Callout: Angreifer an einem Platz gesichtet → alle außer dem Anker des eigenen Platzes rotieren dorthin
      const intel = INTEL.get(sim)?.[2];
      if (intel && now - intel.t < 12 && ord >= sites.length) {
        let best = -1,
          bestD = 40;
        sites.forEach((st, i) => {
          const dd = Math.hypot(intel.pos.x - (st.zone.min.x + st.zone.max.x) / 2, intel.pos.z - (st.zone.min.z + st.zone.max.z) / 2);
          if (dd < bestD) {
            bestD = dd;
            best = i;
          }
        });
        if (best >= 0) si = best;
      }
      const site = sites[si];
      if (!site) return { pos: null, walk: false };
      const c = { x: (site.zone.min.x + site.zone.max.x) / 2, y: site.zone.min.y + 1, z: (site.zone.min.z + site.zone.max.z) / 2 };
      // Haltepunkt: vom Platzzentrum ein Stück Richtung Anlauf (Engstelle im Blick, Angreifer kommen einzeln)
      const entry = this.siteEntry(si, c);
      const hold = entry ? { x: c.x + (entry.x - c.x) * HOLD_T, y: c.y, z: c.z + (entry.z - c.z) * HOLD_T } : c;
      return this.holdAround(hold, now, 4, entry);
    }
    // Training / sonst: herumstreifen
    return this.wander(now);
  }

  /**
   * Punkt im Bereich c (Radius r) beziehen und dort Winkel halten. Mit `focus` schaut der Bot in diese Richtung
   * (±35°) statt zufällig umher; `minR` hält Abstand zum Mittelpunkt (z. B. zur gelegten Bombe).
   */
  private holdAround(c: Vec3, now: number, r: number, focus?: Vec3 | null, minR = 0) {
    const p = this.p;
    if (!this.wanderGoal || Math.hypot(this.wanderGoal.x - c.x, this.wanderGoal.z - c.z) > r * 1.5 || now > this.holdLook) {
      const h = hash32(p.id, Math.floor(now / 6));
      const ang = ((h % 628) / 100);
      const rr = minR + (((h >>> 10) % 100) / 100) * Math.max(0.5, r - minR);
      let g = { x: c.x + Math.cos(ang) * rr, y: c.y, z: c.z + Math.sin(ang) * rr };
      const n = this.sim.nav.nearest(g, 4);
      if (n >= 0) g = this.sim.nav.pos(n);
      this.wanderGoal = g;
      this.holdLook = now + 6;
    }
    const d = Math.hypot(this.wanderGoal.x - p.move.pos.x, this.wanderGoal.z - p.move.pos.z);
    if (d < 1.5) {
      const jitter = ((hash32(p.id, Math.floor(now / 2.5)) % 100) / 100 - 0.5) * 70 * DEG;
      if (focus) {
        const a = anglesFromDir({ x: focus.x - p.move.pos.x, y: 0, z: focus.z - p.move.pos.z });
        return { pos: null, walk: true, look: { yaw: a.yaw + jitter, pitch: 0 } };
      }
      const ang = (hash32(p.id, Math.floor(now / 2.5)) % 628) / 100;
      return { pos: null, walk: true, look: { yaw: ang, pitch: 0 } };
    }
    return { pos: this.wanderGoal, walk: false };
  }

  /** Gelegte Bombe, deren Explosion diesen Bot erwischen würde (Entschärfen schafft er nicht mehr) – sonst null. */
  private bombDanger(): Vec3 | null {
    const sim = this.sim;
    if (sim.modeId !== 'competitive' && sim.modeId !== 'casual' && sim.modeId !== 'practice') return null;
    const mode = sim.mode as unknown as BombMode;
    if (mode.phase !== 'planted' || !mode.bomb) return null;
    const p = this.p;
    const bp = mode.bomb.pos;
    const d = Math.hypot(bp.x - p.move.pos.x, bp.z - p.move.pos.z);
    if (d > 36) return null;
    const left = mode.bomb.timer;
    if (p.team === 2) {
      if (mode.bomb.defuser === p.id) return null;
      const need = (p.defuser ? 5 : 10) + d / (MOVEMENT.runSpeed * 0.9) + 0.6;
      return left < need ? bp : null;
    }
    // Zeitbedarf bis außerhalb des Radius (≈ 36 m) bei aktueller Treffer-Verlangsamung, plus Puffer für Umwege
    const tEsc = (36 - d) / (MOVEMENT.runSpeed * 0.85 * Math.max(0.5, p.move.velMod)) + 4;
    return left < Math.max(10, tEsc) ? bp : null;
  }

  /** Weg vom Punkt bp, bis außerhalb des tödlichen Explosionsradius: nächster erreichbarer Punkt in ≥35 m Abstand
   * (Explosionsschaden 500·exp(−d²/162) ist erst ab ~33,6 m gerundet 0). */
  private flee(bp: Vec3) {
    const p = this.p;
    const d = Math.hypot(bp.x - p.move.pos.x, bp.z - p.move.pos.z);
    if (d > 35) return { pos: null, walk: false, look: anglesFromDir({ x: bp.x - p.move.pos.x, y: 0, z: bp.z - p.move.pos.z }) };
    if (!this.fleeGoal || this.fleeFrom !== bp) {
      const nav = this.sim.nav;
      let best: Vec3 | null = null;
      let bestD = Infinity;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        for (const r of [38, 46]) {
          const n = nav.nearest({ x: bp.x + Math.cos(a) * r, y: bp.y, z: bp.z + Math.sin(a) * r }, 6);
          if (n < 0) continue;
          const q = nav.pos(n);
          if (Math.hypot(q.x - bp.x, q.z - bp.z) < 35) continue;
          // Luftlinie als Schätzung; Punkte hinter der Bombe (Weg führt durch den Radius) bestrafen
          const away = (q.x - bp.x) * (p.move.pos.x - bp.x) + (q.z - bp.z) * (p.move.pos.z - bp.z);
          const cost = Math.hypot(q.x - p.move.pos.x, q.z - p.move.pos.z) + (away < 0 ? 40 : 0);
          if (cost < bestD) {
            bestD = cost;
            best = q;
          }
        }
      }
      const spawns = this.sim.map.spawns[p.team === 2 ? 2 : 1];
      this.fleeGoal = best ?? spawns[p.id % spawns.length].pos;
      this.fleeFrom = bp;
    }
    return { pos: this.fleeGoal, walk: false };
  }

  /** Anlaufpunkt der Angreifer zu Bombenplatz si: Wegpunkt ~16 m vor dem Platz auf dem Navigationspfad vom Angreifer-Spawn. */
  private siteEntry(si: number, c: Vec3): Vec3 | null {
    let cache = ENTRY_CACHE.get(this.sim);
    if (!cache) ENTRY_CACHE.set(this.sim, (cache = new Map()));
    if (cache.has(si)) return cache.get(si)!;
    const nav = this.sim.nav;
    const sp = this.sim.map.spawns[1][0]?.pos;
    let res: Vec3 | null = null;
    if (sp) {
      const path = nav.path(nav.nearest(sp, 6), nav.nearest(c, 6));
      if (path && path.length > 1) {
        let acc = 0;
        res = nav.pos(path[0]);
        for (let i = path.length - 1; i > 0; i--) {
          const a = nav.pos(path[i]), b = nav.pos(path[i - 1]);
          acc += Math.hypot(a.x - b.x, a.z - b.z);
          if (acc >= 16) {
            res = b;
            break;
          }
        }
      }
    }
    cache.set(si, res);
    return res;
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
