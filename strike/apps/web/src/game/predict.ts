import {
  BTN,
  TICK_DT,
  activeHeld,
  activeWeapon,
  bodyNear,
  cloneGunState,
  cloneMoveState,
  MOVEMENT,
  cmdAxes,
  eyeHeight,
  trailPoint,
  horizontalSpeed,
  maxGroundSpeed,
  newGunState,
  newMoveState,
  stepMove,
  stepWeapon,
  weaponSpeedScale,
  type Body,
  type CollisionWorld,
  type GunState,
  type MoveState,
  type SelfState,
  type ShotRequest,
  type UserCmd,
  type Vec3,
} from '@strike/shared';

export interface PredictedFrame {
  seq: number;
  cmd: UserCmd;
  move: MoveState;
  gun: GunState;
}

export interface PredictionOutput {
  shots: ShotRequest[];
  melee: { heavy: boolean } | null;
  thrown: boolean;
  jumped: boolean;
  landed: number;
  events: string[];
}

/** Wandelt den vom Server gemeldeten Waffenzustand in den Simulationszustand um. */
export function gunFromSelf(s: SelfState): GunState {
  const g = newGunState();
  const h = (x: [string, number, number] | null) => (x ? { id: x[0], mag: x[1], reserve: x[2] } : null);
  g.slots = { 1: h(s.gun.s1), 2: h(s.gun.s2), 3: h(s.gun.s3) };
  g.grenades = [...s.gun.gr];
  g.active = s.gun.active as GunState['active'];
  g.grenadeSel = s.gun.sel;
  g.time = s.gun.time;
  g.nextFire = s.gun.nextFire;
  g.reloadEnd = s.gun.reloadEnd;
  g.loads = s.gun.ld[0];
  g.loadsLeft = s.gun.ld[1];
  g.loadEmpty = s.gun.ld[2] === 1;
  g.drawEnd = s.gun.drawEnd;
  g.shotsFired = s.gun.shotsFired;
  g.recoilYaw = s.gun.rY;
  g.recoilPitch = s.gun.rP;
  g.accum = s.gun.accum;
  g.lastShot = s.gun.lastShot;
  g.zoom = s.gun.zoom;
  g.attackHeld = s.gun.aH;
  g.attack2Held = s.gun.a2H;
  g.pin = s.gun.pin as GunState['pin'];
  g.shotCounter = s.gun.sc;
  g.returnSlot = s.gun.ret as GunState['returnSlot'];
  g.switchAt = s.gun.swAt;
  if (s.gun.mod) g.mod = { reload: s.gun.mod[0], interval: s.gun.mod[1], mag: s.gun.mod[2] };
  return g;
}

/**
 * Client-seitige Vorhersage des eigenen Spielers mit exakt demselben Bewegungs- und Waffencode wie der Server.
 * Bei jedem Snapshot wird der bestätigte Serverzustand übernommen und alle unbestätigten Kommandos werden erneut
 * simuliert (Reconciliation). Abweichungen werden für die Debug-Anzeige gemessen und optisch weich ausgeglichen.
 */
export class Predictor {
  move: MoveState = newMoveState({ x: 0, y: 0, z: 0 });
  gun: GunState = newGunState();
  prevPos: Vec3 = { x: 0, y: 0, z: 0 };
  /** Rückstoß vor dem letzten Tick (Grad) – fürs weiche Bild zwischen den Ticks */
  prevRecoil = { yaw: 0, pitch: 0 };
  prevDuck = 0;
  alive = false;
  canMove = true;
  canFire = true;
  buyFree = false;
  /** Granatenübung: geworfene Granaten kommen sofort nach */
  keepNades = false;
  speedFactor = 1;
  pid = 0;
  private pending: PredictedFrame[] = [];
  /** Letzte gemessene Abweichung Vorhersage ↔ Server (Meter) */
  lastError = 0;
  maxError = 0;
  corrections = 0;
  /** Optischer Korrekturversatz, baut sich exponentiell ab */
  smooth: Vec3 = { x: 0, y: 0, z: 0 };
  /** Fährt im Zug mit (SPERRSTUNDE): Der Server setzt den Platz, hier bewegt sich nichts */
  ride = false;
  private initialized = false;
  /** Wird beim (Re-)Spawn mit der Spawn-Blickrichtung des Servers aufgerufen */
  onSpawn?: (yaw: number, pitch: number) => void;
  private spawnCount = -1;

  constructor(private world: CollisionWorld) {}

  reset() {
    this.pending = [];
    this.initialized = false;
  }

  /** Augpunkte vor den letzten beiden Kommandos; gleiche Rechnung wie der Server (Klick zwischen zwei Ticks) */
  private trail: [Vec3, Vec3] = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
  private eye(): Vec3 {
    return { x: this.move.pos.x, y: this.move.pos.y + eyeHeight(this.move.duck), z: this.move.pos.z };
  }
  /** Augpunkt eines eben ausgelösten Schusses */
  shotEye(back: number): Vec3 {
    return trailPoint(this.eye(), this.trail[0], this.trail[1], back);
  }

  /** Simuliert einen Tick für ein neues Kommando (mit Effekt-Ausgabe). */
  step(cmd: UserCmd): PredictionOutput {
    this.trail = [this.eye(), this.trail[0]];
    this.prevPos = { ...this.move.pos };
    this.prevDuck = this.move.duck;
    this.prevRecoil = { yaw: this.gun.recoilYaw, pitch: this.gun.recoilPitch };
    const out = this.simulate(this.move, this.gun, cmd, ++this.age);
    this.pending.push({ seq: cmd.seq, cmd, move: cloneMoveState(this.move), gun: cloneGunState(this.gun) });
    if (this.pending.length > 256) this.pending.shift();
    return out;
  }

  /** Andere Spieler laut letztem Snapshot mit ihrer Geschwindigkeit (m/s); siehe setBodies */
  private others: (Body & { vx: number; vz: number })[] = [];
  /** Kommandos seit dem letzten Snapshot (Alter von `others` in Ticks) */
  private age = 0;

  /** Körper der anderen aus dem neuesten Snapshot; vor reconcile() aufrufen. */
  setBodies(list: (Body & { vx: number; vz: number })[]) {
    this.others = list;
  }

  /** Körper `ticks` nach dem Snapshot: geradeaus weitergerechnet, höchstens 1/8 s */
  private bodiesAt(ticks: number, near: Vec3): Body[] {
    const t = Math.min(8, ticks) * TICK_DT;
    const out: Body[] = [];
    for (const o of this.others) {
      const x = o.x + o.vx * t,
        z = o.z + o.vz * t;
      if (bodyNear(near, x, o.y, z)) out.push({ x, y: o.y, z, h: o.h, id: o.id, soft: o.soft });
    }
    return out;
  }

  private simulate(move: MoveState, gun: GunState, cmd: UserCmd, age: number): PredictionOutput {
    const out: PredictionOutput = { shots: [], melee: null, thrown: false, jumped: false, landed: 0, events: [] };
    if (!this.alive || !this.initialized || this.ride) return out;
    const ax = cmdAxes(cmd.buttons);
    const cm = this.canMove;
    const inp = {
      forward: cm ? ax.forward : 0,
      side: cm ? ax.side : 0,
      jump: cm && (cmd.buttons & BTN.JUMP) !== 0,
      crouch: (cmd.buttons & BTN.CROUCH) !== 0,
      walk: (cmd.buttons & BTN.WALK) !== 0,
      yaw: cmd.yaw,
      speedScale: weaponSpeedScale(gun) * this.speedFactor,
    };
    const ev = stepMove(move, inp, this.world, TICK_DT, undefined, this.bodiesAt(age, move.pos), this.pid);
    out.jumped = ev.jumped;
    out.landed = ev.landed;
    const m = { speed: horizontalSpeed(move), maxSpeed: maxGroundSpeed(inp, move.duck), onGround: move.onGround, duck: move.duck, fatigue: move.fatigue };
    const res = stepWeapon(gun, cmd, TICK_DT, m, this.pid * 7919, { canFire: this.canFire, keepNades: this.keepNades, aim: cmd.click ? { yaw: cmd.click[1], pitch: cmd.click[2] } : undefined });
    out.shots = res.shots;
    out.melee = res.melee;
    out.thrown = !!res.throwGrenade;
    out.events = res.events;
    if (this.buyFree) {
      const h = activeHeld(gun);
      if (h) h.reserve = activeWeapon(gun).reserve;
    }
    return out;
  }

  /** Übernimmt den Serverzustand (bestätigt bis `ack`) und simuliert unbestätigte Kommandos neu. */
  reconcile(me: SelfState | null, ack: number) {
    if (!me) {
      this.alive = false;
      return;
    }
    const wasAlive = this.alive;
    this.alive = me.hp > 0;
    this.canMove = me.cm;
    this.ride = !!me.ride;
    this.canFire = me.cf;
    this.buyFree = me.bf;
    this.speedFactor = me.zs || 1;
    const server = { pos: { x: me.pos[0], y: me.pos[1], z: me.pos[2] }, vel: { x: me.vel[0], y: me.vel[1], z: me.vel[2] }, onGround: me.onGround,
      duck: me.duck,
      jumpHeld: me.jumpHeld,
      fatigue: me.mv?.[0] ?? 0,
      velMod: me.mv?.[1] ?? 1,
      duckSpeed: me.mv?.[2] ?? 1 / MOVEMENT.duckTime + MOVEMENT.duckSpamCost,
      crouchHeld: (me.mv?.[3] ?? 0) === 1,
    };
    while (this.pending.length && this.pending[0].seq < ack) this.pending.shift();
    const atAck = this.pending.length && this.pending[0].seq === ack ? this.pending.shift()! : null;
    const initializedBefore = this.initialized;
    const respawned = me.sp !== this.spawnCount;
    this.spawnCount = me.sp;
    if (!this.initialized || !wasAlive || !this.alive || respawned) {
      // Erstinitialisierung, (Re-)Spawn oder Tod: harte Übernahme
      this.move = server;
      this.gun = gunFromSelf(me);
      this.prevPos = { ...server.pos };
      this.prevDuck = server.duck;
      this.smooth = { x: 0, y: 0, z: 0 };
      this.initialized = true;
      if (ack < 0) this.pending = [];
      if (this.alive && (!wasAlive || !initializedBefore || respawned)) {
        this.pending = [];
        this.onSpawn?.(me.yaw, me.pitch);
      }
      return;
    }
    if (atAck) {
      const e = Math.hypot(atAck.move.pos.x - server.pos.x, atAck.move.pos.y - server.pos.y, atAck.move.pos.z - server.pos.z);
      this.lastError = e;
      this.maxError = Math.max(this.maxError * 0.995, e);
      if (e > 0.001) this.corrections++;
    }
    const before = { ...this.move.pos };
    const move = server;
    const gun = gunFromSelf(me);
    this.age = 0;
    for (const f of this.pending) {
      this.simulate(move, gun, f.cmd, ++this.age);
      f.move = cloneMoveState(move);
      f.gun = cloneGunState(gun);
    }
    // Große Abweichungen (Teleport/Respawn/Rückstoß) sofort, kleine optisch glätten
    const dx = before.x - move.pos.x,
      dy = before.y - move.pos.y,
      dz = before.z - move.pos.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1.5) {
      this.smooth.x += dx;
      this.smooth.y += dy;
      this.smooth.z += dz;
    } else this.smooth = { x: 0, y: 0, z: 0 };
    this.prevPos = { x: this.prevPos.x - dx, y: this.prevPos.y - dy, z: this.prevPos.z - dz };
    this.move = move;
    // Waffenzustand: Server ist maßgeblich, aber nur wenn sich Munition/Slots unterscheiden (verhindert HUD-Flackern)
    this.gun = gun;
  }

  decaySmoothing(dt: number) {
    const k = Math.exp(-dt * 14);
    this.smooth.x *= k;
    this.smooth.y *= k;
    this.smooth.z *= k;
  }

  get pendingCount() {
    return this.pending.length;
  }
}
