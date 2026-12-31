import { type Lineup, lineups, stepLineups } from './lineups';
import { HOLD_T, holdPosts, type HoldPost } from './holdPosts';
import { siteRoutes } from './routes';
import { BODY } from '../bodies';
import { MOVEMENT } from '../config';
import { activeHeld, activeWeapon } from '../gunplay';
import { BTN, type UserCmd } from '../input';
import { anglesFromDir, angleDiff, clamp, DEG, dirFromAngles, hash32, type Vec3 } from '../math';
import { eyeHeight } from '../movement';
import { isFragMode } from '../protocol';
import type { Simulation } from './Simulation';
import type { SimPlayer } from './types';
import { BombMode } from './modes/BombMode';
import { ORDERS } from './orders';
import { planThrow, type ThrowPlan } from './botNades';
import { GRENADE_RULES, WEAPON_BY_ID, type GrenadeKind } from '../weapons';
import { aimedSwitch, gateCenter, type SwitchHit } from './controls';
import { crossOf, gateState, tactic, wishDone, type Wish } from './tactics';
import { aimedDrop, DROPS, type DroppedWeapon } from './drops';
import { LOOT, pickLoot } from './botLoot';
import { shouldSave, UTILITY, type AttackPlan } from './teamplay';

/** So lange bleibt ein Verteidiger mindestens auf einem Halteposten, dazu bis zu `more` (s) */
const POST = { stay: 22, more: 14, near: 11 } as const;
/** Angreifer sehen beim Vorrücken Ecken an, aus denen geschossen werden kann: bis zu dieser Entfernung (m) und so lange je Ecke (s) */
const CLEAR = { dist: 30, time: 0.55 } as const;
/** Geteiltes Team-Wissen (wie ein Callout): letzte Gegnersichtung je Team. */
const INTEL = new WeakMap<Simulation, Record<number, { pos: Vec3; t: number } | undefined>>();
/** Geteilte Absprache zu Granaten je Runde und Team (nicht fünfmal Rauch auf denselben Punkt). */
const UTIL = new WeakMap<Simulation, Map<string, number>>();
/** Höchstabweichung des Zündpunkts vom Ziel, ab der ein Wurf verworfen wird (m) */
/** Retake: Runde, in der die Verteidiger gemeinsam losgelaufen sind */
const RETAKE_GO = new WeakMap<Simulation, number>();
/** Zugriff der Angreifer: wann war der erste am Sammelpunkt, läuft der Angriff schon? */
const ATTACK = new WeakMap<Simulation, { round: number; since: number; go: boolean; ready: number }>();
/** So lange warten die Ersten höchstens auf die anderen (s) */
const STAGE_WAIT = 7;
/** solange warten Angreifer am Sammelpunkt mindestens, wenn noch jemand Rauch werfen kann (s) */
const STAGE_UTIL = 3;
/** Abgesprochener Angriff: so lange bekommt der Rauch Zeit (s), so viel später fliegt die Blendgranate, spätestens dann geht es los */
const EXEC = { smoke: 4.5, flash: 0.5, max: 9, wait: 16 } as const;
/** So viele Rauchziele probiert ein Bot beim abgesprochenen Angriff, wenn es für seinen Weg keine Wurfstelle gibt */
const SMOKE_TRIES = 5;
/** Wer übernimmt welche Wurfstelle? (Schlüssel wie bei UTIL) */
const THROWERS = new WeakMap<Simulation, Map<string, number>>();
/** Finte: spätestens dann geht der echte Angriff los (s nach Rundenbeginn), so lange dürfen die Verteidiger darauf hereinfallen (s) */
const FAKE = { latest: 42, lure: 4.5, stay: 10 } as const;
/** Retake-Sammelpunkt je gelegter Bombe */
const RALLY_CACHE = new WeakMap<Simulation, { bp: Vec3; pos: Vec3 | null }>();
const NADE_ERR: Record<GrenadeKind, number> = { smoke: 3.5, flash: 5, frag: 3.5, fire: 2 };
/** Angesagte Blendgranaten („Flash!“): Bot-Mitspieler drehen sich bis zur Zündung weg. */
const FLASH_CALLS = new WeakMap<Simulation, { team: number; pos: Vec3; until: number }[]>();

interface NadeIntent {
  kind: GrenadeKind;
  target: Vec3;
  /** Absprache-Schlüssel (Runde/Team werden ergänzt) und Höchstzahl im Team */
  key?: string;
  max?: number;
  /** Teil eines abgesprochenen Angriffs: der nächste Wurf darf schnell folgen */
  quick?: boolean;
  /** Erlaubte Abweichung vom Ziel, wenn es nicht genau sein muss (Finte) */
  err?: number;
}

export interface BotTarget {
  id: number;
  pos: Vec3;
  /** Höhe des Zielpunkts über den Füßen */
  aimHeight: number;
  headHeight: number;
  npc: boolean;
}

/** Ab dieser Entfernung (m) dauert das Erkennen je Meter länger (s) */
const SPOT = { from: 30, perM: 0.015 };

/** Im Dunkeln (Lichtschalter, sim/controls.ts) fällt ein Gegner erst näher auf (m) und später (s) – außer er schießt */
const GLOOM = { sight: 17, react: 0.14 } as const;

/** So viele Wegknoten überspringt ein Bot höchstens, wenn er weiter vorn direkt hinlaufen kann */
const AHEAD = 4;
/** So lange holt ein Bot sichtbar aus (s) */
const COOK_TIME = 0.3;

/**
 * Bot-KI: Wahrnehmung (Sichtlinie, Sichtfeld, Rauch, Blendung, Gehör), Reaktionszeit, begrenzte Drehrate,
 * Rückstoßkontrolle nach Skill, Navigation über das NavGrid, Ziele je Spielmodus.
 * Bots erzeugen normale UserCmds – sie unterliegen exakt denselben Bewegungs- und Waffenregeln wie Menschen.
 * Sie werden in allen Listen ausdrücklich als BOT gekennzeichnet.
 */
export class BotBrain {
  /** Für Auswertungen abschaltbar (Vergleich mit/ohne Granaten) */
  static useGrenades = true;
  private seq = 0;
  private path: number[] = [];
  private pathIdx = 0;
  private pathGoal: Vec3 | null = null;
  private repathAt = 0;
  private noPath = false;
  /** Angriffsweg dieser Runde: Schlüssel (Runde/Platz/Weg), Wegpunkte, nächster Wegpunkt */
  private route: { key: string; way: Vec3[]; i: number; stage: number } | null = null;
  /** aktuelles Ziel (null = kein Gegner in Sicht) */
  target: BotTarget | null = null;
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
  /** So lange drückt der Bot schon gegen etwas, ohne voranzukommen (s) */
  private pushing = 0;
  /** Seitlicher Schritt um eine Kante: Richtung und Ende */
  private slip: { x: number; z: number; until: number } | null = null;
  /** Wer gerade im Weg steht (-1 = niemand) und bis wann dieser Bot Platz macht */
  private blockedBy = -1;
  private yieldUntil = 0;
  private boughtRound = -1;
  /** Waffe am Boden, zu der dieser Bot gerade geht, und wann er wieder danach sucht */
  private loot: DroppedWeapon | null = null;
  /** Schalter, zu dem dieser Bot unterwegs ist, und was er damit erreichen will */
  private job: (Wish & { until: number }) | null = null;
  private tacticAt = 0;
  private lootAt = 0;
  /** Seit wann er vor der Waffe steht, um zu tauschen, und welche er liegen lässt, weil es nicht ging */
  private swapSince = 0;
  private lootSkip = new Set<number>();
  /** Runde, in der dieser Bot einem Mitspieler schon eine Waffe hingeworfen hat */
  private giftRound = -1;
  /** Runde, in der dieser Bot seine Waffe rettet, statt die Bombe zu entschärfen */
  private saveRound = -1;
  /** Finte: seit wann dieser Bot vor dem falschen Platz steht und ob er fertig ist (Rundennummer) */
  private fakeSince = -1;
  private fakeDone = -1;
  /** Gesehene gegnerische Blendgranaten: ab wann dieser Bot darauf reagiert (Infinity = gar nicht) */
  private readonly flashSeen = new Map<number, number>();
  private wanderGoal: Vec3 | null = null;
  private holdLook = 0;
  /** Halteposten dieses Verteidigers (sim/holdPosts.ts): welcher, bis wann und ob er schon einmal dort stand */
  private post: { key: string; posts: HoldPost[]; i: number; until: number; there: boolean } | null = null;
  /** Punkt, den der Bot im Laufen anvisiert, statt in Laufrichtung zu schauen (alle 8 Ticks neu geprüft) */
  private watch: Vec3 | null = null;
  /** Schon angesehene Ecken dieser Runde (Angreifer): Blickzeit je Posten */
  private readonly cleared = new Map<HoldPost, number>();
  private burst = 0;
  private fireToggle = false;
  private perceiveTick = 0;
  /** Pro Sichtung gewürfelt: Kopf anvisieren? (sonst Oberkörper) */
  private aimHead = false;
  /** Pro Sichtung gewürfelt: vertikaler Versatz des Zielpunkts am Körper (m) */
  private aimOffY = 0;
  /** Pro Sichtung gewürfelt: wie stark der Rückstoß gegengezogen wird (unter 1 = Spray wandert hoch, über 1 = tief) */
  private comp = 0.6;
  /** Hält gerade einen Winkel (steht, Blick vorgerichtet) */
  private holding = false;
  /** Sichtungen je Gegner (erste/letzte Sichtung) – für Analysewerkzeuge */
  private retreatUntil = 0;
  private fleeGoal: Vec3 | null = null;
  private fleeFrom: Vec3 | null = null;
  readonly seen = new Map<number, { first: number; last: number }>();
  /** Laufender Granatenwurf: anhalten → zielen/auswählen → Stift ziehen → loslassen → (Blendgranate) wegschauen */
  /** Übernommene Wurfstelle (abgesprochener Angriff, Finte) */
  private place: Lineup | null = null;
  /** Zähler für das nächste Rauchziel (considerNade) */
  private smokeTry = 0;
  nade: (NadeIntent & { phase: 'stop' | 'aim' | 'release' | 'avert' | 'done'; plan: ThrowPlan | null; until: number; swAt: number; cookEnd: number }) | null = null;
  private nadeCheckAt = 0;
  private nadeFrom = 0;
  /** Würfe dieses Bots (für Tests/Auswertung) */
  readonly thrown: { kind: GrenadeKind; target: Vec3; land: Vec3; t: number }[] = [];

  constructor(
    private sim: Simulation,
    private p: SimPlayer,
  ) {}

  onSpawn() {
    this.path = [];
    this.pathGoal = null;
    this.target = null;
    this.wanderGoal = null;
    this.post = null;
    this.watch = null;
    this.cleared.clear();
    this.aimYaw = this.p.yaw;
    this.aimPitch = 0;
    this.lastKnown = null;
    this.nade = null;
    this.route = null;
    this.smokeTry = 0;
    this.job = null;
    this.place = null;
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
    this.maybeGift(now);
    if (this.playsBomb()) stepLineups(sim, (si, c, ri) => holdPosts(sim, si, c, ri));

    // --- Wahrnehmung (alle 4 Ticks) ---
    if (++this.perceiveTick % 4 === 0) this.perceive(now);
    const flashed = p.flashUntil > now && p.flashUntil - now > p.flashDur * 0.35;

    const eye = sim.eyePos(p);
    const dodge = this.target && Math.hypot(this.target.pos.x - eye.x, this.target.pos.z - eye.z) < 8 ? null : this.flashDodge(now, eye);
    let moveDir: Vec3 | null = null;
    let wantWalk = false;
    let holdUse = false;
    let gateJob: SwitchHit | 'wait' | null = null;
    const def = activeWeapon(p.gun);
    const held = activeHeld(p.gun);

    // Stift gezogen: den Wurf zu Ende bringen, sonst flöge die Granate irgendwohin
    const cooking = this.nade?.phase === 'release' && p.gun.pin !== 0;
    if (dodge !== null && !cooking) {
      // Blendgranate im Anflug: wegdrehen, bis sie gezündet hat
      this.turnTowards(dodge, 0, dt, 3);
      moveDir = this.strafe(now);
    } else if (sim.controls.any && (gateJob = this.zombieSwitch(now, !!this.nade || cooking))) {
      // Zombie Escape: das Tor hinter der Gruppe geht vor, auch wenn schon Zombies zu sehen sind
      moveDir = this.operate(gateJob, now, dt, cmd);
    } else if (this.target && !flashed && this.nade?.phase !== 'avert' && !cooking) {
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
        moveDir = this.toCover() ?? this.strafe(now);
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
        // Wer an seiner Ecke steht, bleibt stehen und zielt
        moveDir = this.skill > 0.6 || this.atCorner(1.6) ? null : this.strafe(now);
      }
      // Zombie Escape: Überlebende halten Abstand zu Zombies (jeder Treffer infiziert)
      if (def.category !== 'knife' && dist < (this.sim.modeId === 'zombie' || sim.modeId === 'shift' || (sim.modeId === 'curfew' && (t.npc || !!sim.players.get(t.id)?.zclass)) ? 7 : 3) && p.zclass === 0) moveDir = { x: -d.x, y: 0, z: -d.z };
      // In Unterzahl auf Distanz (≥3 Gegner gleichzeitig in Sicht): Sichtlinie brechen statt Duell
      if (p.zclass === 0 && def.category !== 'knife' && dist > 18 && now > this.retreatUntil - 3 && !isFragMode(sim.modeId)) {
        let vis = 0;
        for (const sn of this.seen.values()) if (now - sn.last < 0.3) vis++;
        if (vis >= 3) this.retreatUntil = now + 1.6;
      }
      // Zombie Escape: Überlebende schießen in der Bewegung und folgen dabei Route bzw. Ausweichpunkt (kein Stehenbleiben im Pulk)
      if (p.zclass === 0 && this.sim.botGoal && (this.sim.modeId === 'zombie' || sim.mode.botRuns?.(p, t.npc, sim.players.get(t.id) ?? null))) {
        this.retreatUntil = 0;
        const g = this.sim.botGoal(p);
        // Behälter warten, bis die Luft rein ist; in den Zug steigt er auch unter Beschuss
        if (g?.use && (this.sim.modeId === 'zombie' || sim.modeId === 'shift' || g.board)) holdUse = true;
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
      if (p.zclass) {
        // Zombies: geradeaus nur bei freier Bahn auf Kniehöhe, sonst um das Hindernis herum
        const knee = { x: p.move.pos.x, y: p.move.pos.y + 0.55, z: p.move.pos.z };
        const free = dist < 2.5 || (Math.abs(t.pos.y - p.move.pos.y) < 1 && sim.world.lineOfSight(knee, { x: t.pos.x, y: t.pos.y + 0.55, z: t.pos.z }));
        const next = free ? null : this.followPath(t.pos, now);
        moveDir = next ? { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z } : { x: d.x, y: 0, z: d.z };
      }
      if (p.zclass && dist < 2.2) cmd.buttons |= BTN.ATTACK;
    } else if (this.nadeStep(now, dt, cmd)) {
      moveDir = null;
    } else {
      // --- Navigation ---
      // Ansage „Flash!“ eines Mitspielers: bis zur Zündung wegschauen (statt in Laufrichtung), weiterlaufen
      const call = FLASH_CALLS.get(sim)?.find((c) => c.team === p.team && c.until > now && Math.hypot(c.pos.x - eye.x, c.pos.z - eye.z) < 34 && sim.world.lineOfSight(eye, c.pos));
      const look = (yaw: number, pitch: number, mul: number) => {
        if (call) this.turnTowards(anglesFromDir({ x: eye.x - call.pos.x, y: 0, z: eye.z - call.pos.z }).yaw, 0, dt, 3);
        else this.turnTowards(yaw, pitch, dt, mul);
      };
      const goal = this.chooseGoal(now);
      this.holding = !goal.pos && !!goal.look;
      if (goal.use) holdUse = true;
      wantWalk = goal.walk;
      const claw = p.zclass && sim.controls.any ? this.clawGate(goal) : null;
      if (claw) {
        this.turnTowards(claw.yaw, claw.pitch, dt, 1);
        cmd.buttons |= BTN.ATTACK;
      }
      const job = sim.controls.any && !p.zclass && !goal.use ? this.switchJob(goal, now) : null;
      if (job) {
        moveDir = this.operate(job, now, dt, cmd);
      } else if (goal.pos && goal.pos === this.loot?.pos && this.swap(now, dt, cmd)) {
        moveDir = null;
      } else if (goal.pos) {
        const next = goal.direct ? goal.pos : this.followPath(goal.pos, now);
        if (next) {
          moveDir = { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z };
          // Blick: dorthin, wo ein Gegner auftauchen kann, sonst in Laufrichtung
          if (this.perceiveTick % 8 === 0) this.watch = this.watchPoint(goal.face ?? null, moveDir, eye);
          const w = this.watch;
          const ang = claw ?? anglesFromDir(w ? { x: w.x - eye.x, y: w.y - eye.y, z: w.z - eye.z } : { x: moveDir.x, y: 0, z: moveDir.z });
          look(ang.yaw, ang.pitch, 0.5);
        } else if (goal.look) {
          look(goal.look.yaw, goal.look.pitch, 0.25);
        }
      } else if (goal.look) {
        // Position bezogen: Winkel halten
        look(goal.look.yaw, goal.look.pitch, 0.25);
      }
      if (call && !goal.pos && !goal.look) look(0, 0, 0);
      if (!this.target && held && held.mag < activeWeapon(p.gun).magSize * (sim.modeId === 'shift' ? 0.85 : 0.4) && held.reserve > 0) cmd.buttons |= BTN.RELOAD;
      if (p.gun.zoom >= 0 && !this.target) cmd.buttons |= p.gun.attack2Held ? 0 : BTN.ATTACK2;
    }
    if (this.target) this.holding = false;
    if (holdUse) {
      cmd.buttons |= BTN.USE;
      moveDir = null;
    }
    // Feuer: hinaus, wenn es brennt; sonst davor warten oder daran vorbei (Zombies kennen keine Angst)
    if (sim.fires.length && !p.zclass) {
      const step = this.fireStep(moveDir, holdUse);
      if (step !== undefined) {
        moveDir = step;
        if (holdUse && step) {
          holdUse = false;
          cmd.buttons &= ~BTN.USE;
        }
        wantWalk &&= !step;
      }
    }
    // Waffe wählen: Primär > Sekundär > Messer; Zombies nur Klauen
    if (this.target && this.nade && this.nade.phase !== 'release' && this.nade.phase !== 'avert' && p.gun.pin === 0) this.nade = null;
    if (!p.zclass && !this.nade) {
      if (p.gun.active !== 1 && p.gun.slots[1] && (p.gun.slots[1].mag > 0 || p.gun.slots[1].reserve > 0)) cmd.sw = 1;
      else if (p.gun.active === 3 && p.gun.slots[2]) cmd.sw = 2;
      else if (p.gun.active === 4) cmd.sw = p.gun.slots[1] ? 1 : 2;
    }

    const free = sim.mode.canMove(p);
    // Wer steht, weil er warten will oder die Runde noch nicht läuft, hängt nicht fest: Messung beginnt beim Losgehen
    if (!moveDir || !free) {
      this.stuckPos = { ...p.move.pos };
      this.stuckCheck = now + 1.0;
      this.pushing = 0;
      this.slip = null;
    }
    if (moveDir) moveDir = this.around(moveDir, now);
    if (moveDir && this.slip) {
      if (now < this.slip.until) moveDir = { x: this.slip.x, y: 0, z: this.slip.z };
      else this.slip = null;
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
        if (free) this.unstick(moveDir.x / l, moveDir.z / l, now, dt);
      }
      // Stuck-Erkennung
      if (now > this.stuckCheck) {
        const moved = Math.hypot(p.move.pos.x - this.stuckPos.x, p.move.pos.z - this.stuckPos.z);
        if (moved < 0.35 && !this.target) {
          // Steht jemand im Weg, tritt einer der beiden kurz zurück; sonst hilft ein neuer Weg
          if (this.blockedBy >= 0 && p.id > this.blockedBy) this.yieldUntil = now + 0.7;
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

  /** Laufrichtung um andere Spieler herum; bei Gegenverkehr hält sich jeder rechts */
  private around(dir: Vec3, now: number): Vec3 {
    const p = this.p;
    this.blockedBy = -1;
    const l = Math.hypot(dir.x, dir.z);
    if (l < 0.05) return dir;
    const dx = dir.x / l,
      dz = dir.z / l;
    if (now < this.yieldUntil) return { x: -dx - dz * 0.8, y: 0, z: -dz + dx * 0.8 };
    let near = 1.5,
      side = 0;
    for (const b of this.sim.bodiesFor(p)) {
      if (b.soft || Math.abs(b.y - p.move.pos.y) > 1.2) continue;
      const bx = b.x - p.move.pos.x,
        bz = b.z - p.move.pos.z;
      const ahead = bx * dx + bz * dz;
      // Abstand quer zur Laufrichtung, positiv = Hindernis rechts
      const off = -bx * dz + bz * dx;
      if (ahead <= 0 || ahead > near || Math.abs(off) > BODY.gap) continue;
      near = ahead;
      side = off < -0.12 ? 1 : off > 0.12 ? -1 : 1;
      this.blockedBy = b.id;
    }
    if (!side) return dir;
    const free = (s: number) => !this.sim.world.hullOverlaps(p.move.pos.x + (dx * 0.3 - dz * s) * 0.55, p.move.pos.y + 0.3, p.move.pos.z + (dz * 0.3 + dx * s) * 0.55, MOVEMENT.hullRadius, 1.2);
    if (!free(side)) side = free(-side) ? -side : 0;
    if (!side) return dir;
    const k = near < 0.9 ? 1.6 : 0.8;
    return { x: dx - dz * side * k, y: 0, z: dz + dx * side * k };
  }

  /** Hängt an einer Kante (Türrahmen, Pfosten, Stufe von der Seite): erst seitlich vorbei, wenn das nicht hilft, springen */
  private unstick(dx: number, dz: number, now: number, dt: number) {
    const p = this.p;
    if (this.blockedBy >= 0 || !p.move.onGround || Math.hypot(p.move.vel.x, p.move.vel.z) > 0.6) {
      this.pushing = 0;
      return;
    }
    this.pushing += dt;
    if (this.pushing > 0.7) {
      this.jumpNext = true;
      this.pushing = 0;
    } else if (this.pushing > 0.12 && !this.slip) {
      const { x, y, z } = p.move.pos;
      const open = (side: number, fwd: number) => !this.sim.world.hullOverlaps(x + dx * fwd - dz * side, y + 0.35, z + dz * fwd + dx * side, MOVEMENT.hullRadius, 1.2);
      for (const w of [0.25, 0.5, 0.8])
        for (const s of p.id % 2 ? [w, -w] : [-w, w])
          if (open(s, 0) && open(s, 0.35)) {
            const k = Math.sign(s);
            this.slip = { x: -dz * k + dx * 0.3, z: dx * k + dz * 0.3, until: now + 0.08 + Math.abs(s) * 0.45 };
            return;
          }
    }
  }

  // ------------------------------------------------------------------ Granaten

  private countUtil(key: string) {
    let u = UTIL.get(this.sim);
    if (!u) UTIL.set(this.sim, (u = new Map()));
    const k = this.utilKey(key);
    u.set(k, (u.get(k) ?? 0) + 1);
  }

  private utilKey(key: string) {
    const mode = this.sim.mode as unknown as BombMode;
    return `${mode.round}:${this.p.team}:${key}`;
  }

  private playsBomb(): boolean {
    const { modeId, map } = this.sim;
    return modeId === 'competitive' || modeId === 'casual' || (modeId === 'practice' && map.mode === 'bomb');
  }

  /** Wann lohnt sich welche Granate wohin? Nur Bombenmodi, nie mit Gegner in Sicht. */
  private considerNade(now: number): NadeIntent | null {
    const sim = this.sim,
      p = this.p;
    if (p.zclass || !this.playsBomb()) return null;
    if (!BotBrain.useGrenades || p.gun.grenades.length === 0) return null;
    const mode = sim.mode as unknown as BombMode;
    if (mode.phase !== 'live' && mode.phase !== 'planted') return null;
    if (now < this.nadeFrom) return null;
    const plan = p.team === 1 && mode.phase === 'live' ? mode.plan : null;
    const step = plan ? this.execStep(plan, now) : null;
    const has = (k: GrenadeKind) => p.gun.grenades.includes(k);
    const pos = p.move.pos;
    const d2 = (a: Vec3) => Math.hypot(a.x - pos.x, a.z - pos.z);
    const matesNear = (a: Vec3, r: number) => [...sim.players.values()].some((o) => o !== p && o.alive && o.team === p.team && Math.hypot(o.move.pos.x - a.x, o.move.pos.z - a.z) < r);
    // 1) Gegner kürzlich gesehen/gehört (selbst oder per Callout), aber gerade nicht in Sicht
    const intel = INTEL.get(sim)?.[p.team];
    const known = this.lastKnown && now - this.lastKnownAt < 3 ? this.lastKnown : intel && now - intel.t < 3 ? intel.pos : null;
    // nur eine Blendgranate des Teams gleichzeitig in der Luft (sonst blenden sich die Werfer gegenseitig)
    const flashBusy = (FLASH_CALLS.get(sim) ?? []).some((c) => c.team === p.team && c.until > now);
    // Gelegte Bombe wird gerade entschärft (das ist zu hören): Feuer auf die Bombe zwingt den Verteidiger weg
    if (p.team === 1 && mode.phase === 'planted' && mode.bomb.defuser && has('fire') && d2(mode.bomb.pos) >= 6 && d2(mode.bomb.pos) <= 26 && !sim.fireAt(mode.bomb.pos, 1))
      return { kind: 'fire', target: { ...mode.bomb.pos }, key: 'firebomb', max: 2 };
    // (wer am Sammelpunkt eine Wurfstelle übernommen hat, wirft zuerst von dort)
    if (known && d2(known) >= 8 && d2(known) <= 28 && !(plan && this.place)) {
      // vertreibt den Gegner aus seiner Deckung bzw. sperrt ihm den Weg; nicht zwei Feuer an dieselbe Stelle
      if (has('fire') && !matesNear(known, 5) && !sim.fireAt(known, 3)) return { kind: 'fire', target: { ...known }, key: 'fire', max: 2 };
      if (has('frag') && !matesNear(known, 6)) return { kind: 'frag', target: { ...known } };
      // (die letzte Blendgranate bleibt für den abgesprochenen Angriff)
      if (has('flash') && !flashBusy && !matesNear(known, 7) && !(step && p.gun.grenades.filter((g) => g === 'flash').length < 2)) {
        // knapp vor dem Gegner und hoch: dort, wohin er vermutlich schaut (zu uns)
        const l = d2(known) || 1;
        return { kind: 'flash', target: { x: known.x + ((pos.x - known.x) / l) * 2.5, y: known.y + 2.2, z: known.z + ((pos.z - known.z) / l) * 2.5 } };
      }
    }
    const sites = sim.map.bombsites;
    const center = (i: number) => {
      const z = sites[i].zone;
      return { x: (z.min.x + z.max.x) / 2, y: z.min.y + 0.2, z: (z.min.z + z.max.z) / 2 };
    };
    // 2) Angreifer vor dem Platz: Rauch tief in den Platz (Richtung Verteidiger-Spawn), Blendgranate beim Betreten
    if (p.team === 1 && mode.phase === 'live' && sites.length) {
      if (step === 'wait') return null;
      let si = 0;
      sites.forEach((_, i) => {
        if (d2(center(i)) < d2(center(si))) si = i;
      });
      const c = center(si),
        d = d2(c);
      const z = sites[si].zone;
      const inSite = pos.x > z.min.x && pos.x < z.max.x && pos.z > z.min.z && pos.z < z.max.z;
      // Finte: am falschen Platz fliegt nur, was die Täuscher dafür mitbringen
      const faking = !!plan && si === plan.fakeSite && plan.fakers.includes(p.id);
      const quick = !!step || faking;
      // Wurfstelle dieses Wegs: hingehen, dann von dort werfen
      const mine = quick ? this.lineup(si, faking) : null;
      if (mine) {
        if (d2(mine.from) > 0.8 || (mine.kind === 'smoke' ? step === 'flash' : step === 'smoke' || flashBusy)) return null;
        return { kind: mine.kind, target: mine.target, key: mine.key, max: 1, quick, err: mine.kind === 'smoke' ? 4 : 5 };
      }
      // Rauch lässt sich von hier nicht werfen (Dach, Wand): nicht endlos probieren, wenn andere darauf warten
      if (has('smoke') && step !== 'flash' && !(quick && this.covered(si, 'smoke')) && !(quick && this.smokeTry >= SMOKE_TRIES) && d >= (quick ? 10 : 14) && d <= 34) {
        // Ziele: Seite der Verteidiger, danach ihre besten Halteposten gegen den eigenen Angriffsweg. Je Ziel ein Rauch;
        // ist ein Ziel von hier nicht erreichbar (Dach, Wand), ist beim nächsten Versuch das nächste dran.
        const targets: Vec3[] = [];
        const ct = sim.map.spawns[2];
        if (ct?.length) {
          const sx = ct.reduce((a, s) => a + s.pos.x, 0) / ct.length,
            sz = ct.reduce((a, s) => a + s.pos.z, 0) / ct.length;
          const l = Math.hypot(sx - c.x, sz - c.z) || 1;
          targets.push({ x: c.x + ((sx - c.x) / l) * 6, y: c.y, z: c.z + ((sz - c.z) / l) * 6 });
        }
        const ri = this.route?.key.startsWith(`${mode.round}/${si}/`) ? +this.route.key.split('/')[2] : 0;
        for (const h of holdPosts(this.sim, si, c, ri).slice(0, 2)) targets.push({ x: h.pos.x, y: h.pos.y + 0.2, z: h.pos.z });
        const deep = targets.length;
        // Vom Sammelpunkt aus ist die Tiefe des Platzes oft zu weit weg: dann nimmt der Rauch im Zugang die Sicht
        const entry = quick ? siteRoutes(sim.map, sim.nav, si)[ri]?.entry : undefined;
        if (entry) for (const f of [0.6, 0.35]) targets.push({ x: entry.x + (c.x - entry.x) * f, y: entry.y + 0.2, z: entry.z + (c.z - entry.z) * f });
        if (targets.length) {
          const k = this.smokeTry % targets.length;
          return { kind: 'smoke', target: targets[k], key: `smoke${si}/${k < deep ? k : 'e'}`, max: 1, quick, ...(faking && { err: 9 }) };
        }
      }
      // Splitter auf den wahrscheinlichsten Halteposten, bevor die Gruppe hineingeht
      if (has('frag') && step !== 'flash' && !faking && d >= 12 && d <= 32 && !inSite) {
        const ri = this.route?.key.startsWith(`${mode.round}/${si}/`) ? +this.route.key.split('/')[2] : 0;
        const h = holdPosts(this.sim, si, c, ri)[0];
        if (h && !matesNear(h.pos, 7)) return { kind: 'frag', target: { x: h.pos.x, y: h.pos.y + 0.2, z: h.pos.z }, key: `frag${si}`, max: 1 };
      }
      // Verteidiger halten den Zugang → Blitz zwischen Zugang und Platzmitte, hoch über Kopf (in ihrem Blickfeld)
      // (beim abgesprochenen Angriff schon vom Sammelpunkt aus, sobald der Rauch steht)
      if (has('flash') && !flashBusy && !inSite && step !== 'smoke' && !(quick && this.covered(si, 'flash')) && d >= 7 && d <= (step === 'flash' || faking ? 30 : 18))
        return { kind: 'flash', target: { x: c.x + (pos.x - c.x) * 0.45, y: c.y + 2.6, z: c.z + (pos.z - c.z) * 0.45 }, key: `flash${si}`, max: 2, quick, ...(faking && { err: 9 }) };
    }
    // 3) Verteidiger am Platz, auf den gerade Rauch und Blendgranaten fliegen: den Zugang mit eigenem Rauch oder Feuer
    // sperren, das hält die Gruppe auf, bis die anderen da sind. Splittergranaten gehen dorthin, wo sich die Gruppe sammelt
    if (p.team === 2 && mode.phase === 'live' && (has('smoke') || has('fire') || has('frag'))) {
      let site = mode.pressure.read(now).site;
      let from: Vec3 | null = null;
      if (intel && now - intel.t < 4) {
        const i = sites.findIndex((_, k) => Math.hypot(intel.pos.x - center(k).x, intel.pos.z - center(k).z) < 34);
        if (i >= 0) (site = i), (from = intel.pos);
      }
      if (site >= 0 && d2(center(site)) < 22) {
        // der Zugang, durch den sie kommen: am nächsten an der letzten Sichtung, sonst der kürzeste Weg
        const near = (e: Vec3) => (from ? Math.hypot(e.x - from.x, e.z - from.z) : 0);
        const way = siteRoutes(sim.map, sim.nav, site)
          .slice(0, 3)
          .sort((a, b) => near(a.entry) - near(b.entry))[0];
        const entry = way?.entry;
        const stage = way?.way[Math.min(way.stage, way.way.length - 1)];
        if (stage && has('frag') && d2(stage) >= 11 && d2(stage) <= 36 && !matesNear(stage, 7)) return { kind: 'frag', target: { ...stage }, key: `stage${site}`, max: 2, err: 5 };
        if (entry && d2(entry) >= 6 && d2(entry) <= 30 && !matesNear(entry, 5)) {
          if (has('fire') && !sim.fireAt(entry, 3)) return { kind: 'fire', target: { ...entry }, key: `block${site}`, max: 1, err: 3 };
          if (has('smoke')) return { kind: 'smoke', target: { ...entry }, key: `shut${site}`, max: 1, err: 4 };
        }
      }
    }
    // In etwa jeder zweiten Runde sperrt einer schon früh den kürzesten Zugang seines Platzes, bevor jemand da ist
    if (p.team === 2 && mode.phase === 'live' && has('smoke') && now - mode.roundStart > 10 && now - mode.roundStart < 26) {
      const si = sites.findIndex((_, i) => d2(center(i)) < 20);
      const entry = si >= 0 && (hash32(sim.seed, mode.round, si, 811) >>> 9) % 2 === 0 ? siteRoutes(sim.map, sim.nav, si)[0]?.entry : null;
      if (entry && d2(entry) >= 6 && d2(entry) <= 30 && !matesNear(entry, 5)) return { kind: 'smoke', target: { ...entry }, key: `early${si}`, max: 1, err: 4 };
    }
    // 4) Verteidiger beim gemeinsamen Retake: Blendgranate über die gelegte Bombe, danach Rauch darauf (deckt das Entschärfen)
    if (p.team === 2 && mode.phase === 'planted' && this.saveRound !== mode.round && (has('flash') || has('smoke')) && !flashBusy) {
      const bp = mode.bomb.pos;
      const d = d2(bp);
      if (has('smoke') && RETAKE_GO.get(sim) === mode.round && d >= 7 && d <= 26) return { kind: 'smoke', target: { ...bp }, key: 'retakesmoke', max: 1 };
      if (!has('flash')) return null;
      const need = (p.defuser ? 5 : 10) + 20 / (MOVEMENT.runSpeed * 0.9);
      if (d >= 10 && d <= 24 && mode.bomb.timer <= need + 9) return { kind: 'flash', target: { x: bp.x, y: bp.y + 1.8, z: bp.z }, key: 'retakeflash', max: 2 };
    }
    return null;
  }

  /** Offene Wurfstellen auf dem Weg dieses Bots zu Platz `si` */
  private openLineups(si: number): Lineup[] {
    const mode = this.sim.mode as BombMode,
      r = this.route;
    if (!r?.key.startsWith(`${mode.round}/${si}/`)) return [];
    const used = UTIL.get(this.sim);
    return (lineups(this.sim, si, +r.key.split('/')[2]) ?? []).filter((l) => !used?.get(this.utilKey(l.key)));
  }

  /** Übernimmt schon jemand eine Wurfstelle für diese Granate? */
  private covered(si: number, kind: GrenadeKind): boolean {
    const by = THROWERS.get(this.sim);
    return this.openLineups(si).some((l) => l.kind === kind && by?.has(this.utilKey(l.key)));
  }

  /** Wurfstelle, die dieser Bot am Sammelpunkt übernimmt: jede Stelle einer, jeder höchstens eine; der Bombenträger zuletzt */
  private lineup(si: number, faking: boolean): Lineup | null {
    const sim = this.sim,
      plan = (sim.mode as BombMode).plan;
    const open = this.openLineups(si);
    if (!open.length) return null;
    let by = THROWERS.get(sim);
    if (!by) THROWERS.set(sim, (by = new Map()));
    const can = (o: SimPlayer | undefined, l: Lineup) => !!o?.alive && o.gun.grenades.includes(l.kind);
    const taken = new Set<number>();
    for (const l of open) {
      const k = this.utilKey(l.key),
        id = by.get(k);
      if (id === undefined) continue;
      if (can(sim.players.get(id), l) && !taken.has(id)) taken.add(id);
      else by.delete(k);
    }
    const group = [...sim.players.values()]
      .filter((o) => o.team === 1 && o.bot && o.alive && (!!plan?.fakers.includes(o.id) && (o.brain as BotBrain | undefined)?.fakeDone !== plan.round) === faking && (o.brain as BotBrain | undefined)?.route?.key === this.route?.key)
      .sort((a, b) => +a.hasBomb - +b.hasBomb || a.id - b.id);
    for (const l of open) {
      const k = this.utilKey(l.key);
      if (by.has(k)) continue;
      const o = group.find((q) => !taken.has(q.id) && can(q, l));
      if (o) by.set(k, o.id), taken.add(o.id);
    }
    return open.find((l) => by.get(this.utilKey(l.key)) === this.p.id) ?? null;
  }

  /** Zur eigenen Wurfstelle gehen und dort in Wurfrichtung warten; null = keine übernommen */
  private toLineup(si: number, faking: boolean): { pos: Vec3 | null; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number } } | null {
    const l = (this.place = this.lineup(si, faking));
    if (!l) return null;
    const pos = this.p.move.pos;
    const d = Math.hypot(l.from.x - pos.x, l.from.z - pos.z);
    if (d > 0.5) return { pos: l.from, walk: false, direct: d < 1.5 };
    return { pos: null, walk: true, look: { yaw: anglesFromDir({ x: l.target.x - pos.x, y: 0, z: l.target.z - pos.z }).yaw, pitch: 0 } };
  }

  /** Steht dieser Bot an seiner Wurfstelle (oder hat er keine)? */
  get placed(): boolean {
    const l = this.place;
    return !l || Math.hypot(l.from.x - this.p.move.pos.x, l.from.z - this.p.move.pos.z) < 0.9;
  }

  /** Vor dem abgesprochenen Angriff läuft niemand einzeln einem Gegner nach: Die Gruppe sammelt sich erst */
  private awaitsAttack(): boolean {
    const mode = this.sim.mode as BombMode;
    if (this.p.team !== 1 || !mode.plan || mode.phase !== 'live' || mode.plan.round !== mode.round || (mode.plan.kind !== 'execute' && mode.plan.kind !== 'fake')) return false;
    const st = ATTACK.get(this.sim);
    return !(st?.round === mode.round && st.go);
  }

  /**
   * Abgesprochener Angriff am Sammelpunkt: Was ist gerade dran? 'wait' = noch nichts werfen (die Finte läuft oder die
   * Gruppe ist noch nicht vollständig), 'smoke' = Rauch, 'flash' = Blendgranate, null = keine Absprache.
   */
  private execStep(plan: AttackPlan, now: number): 'wait' | 'smoke' | 'flash' | null {
    if ((plan.kind !== 'execute' && plan.kind !== 'fake') || plan.fakers.includes(this.p.id)) return null;
    const st = ATTACK.get(this.sim);
    if (st?.round === plan.round && st.go) return null;
    if (st?.round !== plan.round || st.ready < 0) return 'wait';
    const smoke = (this.sim.mode as BombMode).pressure.last('smoke', plan.site, st.ready);
    const left = [...this.sim.players.values()].some((o) => o.team === 1 && o.bot && o.alive && !plan.fakers.includes(o.id) && o.gun.grenades.includes('smoke') && ((o.brain as BotBrain | undefined)?.smokeTry ?? 0) < SMOKE_TRIES);
    return (smoke >= 0 && now - smoke >= EXEC.flash) || (smoke < 0 && (!left || now - st.ready > EXEC.smoke)) ? 'flash' : 'smoke';
  }

  /** Sind Rauch und Blendgranate durch, geht die Gruppe hinein */
  private execDone(plan: AttackPlan, group: SimPlayer[], ready: number, now: number): boolean {
    if (now - ready > EXEC.max) return true;
    const press = (this.sim.mode as BombMode).pressure;
    if (press.last('flash', plan.site, ready) >= 0) return true;
    if (group.some((o) => o.gun.grenades.includes('flash'))) return false;
    const smoke = press.last('smoke', plan.site, ready);
    return smoke >= 0 ? now - smoke > 1 : !group.some((o) => o.gun.grenades.includes('smoke')) || now - ready > EXEC.smoke;
  }

  /** Finte: Am falschen Platz Rauch und Blendgranate werfen, dann zum echten Angriff stoßen. null = fertig */
  private fakeWay(plan: AttackPlan, mode: BombMode, now: number) {
    if (this.fakeDone === plan.round) return null;
    const way = this.attackWay(plan.fakeSite, mode, 0, now, true);
    const r = this.route;
    const there = !way || (r && r.key.startsWith(`${plan.round}/${plan.fakeSite}/`) && r.i > r.stage);
    if (!there) {
      this.fakeSince = -1;
      return now - mode.roundStart > FAKE.latest ? this.endFake(plan, now) : way;
    }
    if (this.fakeSince < 0) this.fakeSince = now;
    const spot = this.toLineup(plan.fakeSite, true);
    const armed = this.p.gun.grenades.includes('smoke') || this.p.gun.grenades.includes('flash');
    if ((!armed && !this.nade) || now - this.fakeSince > FAKE.stay) return this.endFake(plan, now);
    if (spot) return spot;
    const c = this.sim.map.bombsites[plan.fakeSite].zone;
    const a = anglesFromDir({ x: (c.min.x + c.max.x) / 2 - this.p.move.pos.x, y: 0, z: (c.min.z + c.max.z) / 2 - this.p.move.pos.z });
    return { pos: null, walk: false, look: { yaw: a.yaw, pitch: 0 } };
  }

  private endFake(plan: AttackPlan, now: number) {
    this.fakeDone = plan.round;
    if (plan.fakedAt < 0) plan.fakedAt = now;
    return null;
  }

  /** Ist die Finte durch (oder keine geplant), sodass der echte Angriff beginnen darf? */
  private lured(plan: AttackPlan, mode: BombMode, now: number): boolean {
    if (plan.kind !== 'fake' || now - mode.roundStart > FAKE.latest) return true;
    if (plan.fakedAt < 0 && !plan.fakers.some((id) => this.sim.players.get(id)?.alive)) plan.fakedAt = now;
    return plan.fakedAt >= 0 && now - plan.fakedAt > FAKE.lure;
  }

  /** Würde der Wurf Mitspieler treffen bzw. blenden? (Positionen und Blickrichtung des eigenen Teams sind bekannt.) */
  private endangersMates(plan: ThrowPlan): boolean {
    const sim = this.sim;
    for (const o of sim.players.values()) {
      if (o === this.p || !o.alive || o.team !== this.p.team) continue;
      const eye = sim.eyePos(o);
      const d = Math.hypot(eye.x - plan.land.x, eye.y - plan.land.y, eye.z - plan.land.z);
      if (plan.kind === 'frag') {
        if (d < 6) return true;
        continue;
      }
      if (plan.kind === 'fire') {
        if (d < 5) return true;
        continue;
      }
      if (d > 28 || !sim.world.lineOfSight(plan.land, eye)) continue;
      if (d < 4) return true;
      // Bot-Mitspieler hören die Ansage und schauen weg (außer im Gefecht)
      if (o.bot && !(o.brain as BotBrain | undefined)?.target && !(o.brain as BotBrain | undefined)?.nade) continue;
      // Mitspieler blickt grob in Richtung Zündpunkt (oder läuft gerade dorthin) → würde geblendet
      const look = dirFromAngles(o.yaw, o.pitch);
      const dot = (look.x * (plan.land.x - eye.x) + look.y * (plan.land.y - eye.y) + look.z * (plan.land.z - eye.z)) / d;
      if (dot > -0.3) return true;
    }
    return false;
  }

  /**
   * Gegnerische Blendgranate im Blickfeld: Wer sie rechtzeitig sieht, dreht sich weg (gute Bots öfter). Liefert die
   * Blickrichtung weg von der Granate oder null.
   */
  private flashDodge(now: number, eye: Vec3): number | null {
    const p = this.p,
      sim = this.sim;
    if (p.zclass || p.flashUntil > now) return null;
    for (const g of sim.grenades) {
      if (g.kind !== 'flash' || g.team === p.team) continue;
      const x = g.pos.x - eye.x,
        y = g.pos.y - eye.y,
        z = g.pos.z - eye.z;
      const d = Math.hypot(x, y, z);
      if (d > 26 || !sim.world.lineOfSight(eye, g.pos)) continue;
      let seen = this.flashSeen.get(g.id);
      if (seen === undefined) {
        const look = dirFromAngles(this.aimYaw, this.aimPitch);
        if ((look.x * x + look.y * y + look.z * z) / (d || 1) < 0.45) continue;
        // Reaktionszeit; unaufmerksame oder überraschte Bots bemerken sie gar nicht
        seen = (hash32(p.id, g.id, 17) >>> 9) % 100 < 25 + this.skill * 55 ? now + 0.42 - this.skill * 0.17 : Infinity;
        if (this.flashSeen.size > 40) this.flashSeen.clear();
        this.flashSeen.set(g.id, seen);
      }
      if (now >= seen) return anglesFromDir({ x: -x, y: 0, z: -z }).yaw;
    }
    return null;
  }

  /** Führt einen Wurf aus. true = dieser Tick gehört dem Wurf (keine Navigation). */
  private nadeStep(now: number, dt: number, cmd: UserCmd): boolean {
    const p = this.p,
      sim = this.sim;
    if (!this.nade) {
      if (now < this.nadeCheckAt) return false;
      this.nadeCheckAt = now + 0.5;
      const want = this.considerNade(now);
      if (!want) return false;
      if (want.key) {
        let u = UTIL.get(sim);
        if (!u) UTIL.set(sim, (u = new Map()));
        if ((u.get(this.utilKey(want.key)) ?? 0) >= (want.max ?? 1)) {
          if (want.kind === 'smoke') this.smokeTry++;
          if (want.quick) this.nadeCheckAt = now;
          return false;
        }
      }
      this.nade = { ...want, phase: 'stop', plan: null, until: now + 3.5, swAt: 0, cookEnd: 0 };
    }
    const n = this.nade;
    if (now > n.until || (n.phase !== 'avert' && n.phase !== 'done' && !p.gun.grenades.includes(n.kind) && n.phase !== 'release')) {
      this.nade = null;
      this.nadeFrom = now + 5;
      return false;
    }
    // Ansage eines Mitspielers: eigenen Wurf kurz zurückstellen und wegschauen
    if (n.phase === 'stop' || n.phase === 'aim') {
      const eye = sim.eyePos(p);
      const call = FLASH_CALLS.get(sim)?.find((c) => c.team === p.team && c.until > now && Math.hypot(c.pos.x - eye.x, c.pos.z - eye.z) < 34 && sim.world.lineOfSight(eye, c.pos));
      if (call) {
        this.turnTowards(anglesFromDir({ x: eye.x - call.pos.x, y: 0, z: eye.z - call.pos.z }).yaw, 0, dt, 3);
        n.until = Math.max(n.until, call.until + 1.5);
        return true;
      }
    }
    switch (n.phase) {
      case 'stop': {
        if (Math.hypot(p.move.vel.x, p.move.vel.z) > 0.4) return true;
        const eye = sim.eyePos(p);
        const plan = planThrow(sim.world, eye, n.target, n.kind, n.err ?? NADE_ERR[n.kind]);
        const friendly = plan && n.kind !== 'smoke' && this.endangersMates(plan);
        // nicht in den eigenen Wirkungsbereich werfen (Splitter 7,5 m, Blitz direkt vor sich)
        const own = plan ? Math.hypot(plan.land.x - p.move.pos.x, plan.land.z - p.move.pos.z) : 0;
        const tooClose = plan && own < (n.kind === 'frag' ? 11 : n.kind === 'flash' || n.kind === 'fire' ? 6 : 0);
        if (!plan || friendly || tooClose) {
          this.nade = null;
          // anderer Wurf erst später wieder prüfen; wartet die Gruppe darauf, sofort das nächste Rauchziel
          this.nadeFrom = now + (n.quick ? (n.kind === 'smoke' ? 0 : 0.7) : n.kind === 'smoke' ? 1 : 3);
          if (n.quick && n.kind === 'smoke') this.nadeCheckAt = now;
          if (n.kind === 'smoke') this.smokeTry++;
          // Von der Wurfstelle geht es doch nicht (Bot steht anders als berechnet): abhaken, dann wird frei geworfen
          if (!plan && n.key?.startsWith('stelle')) this.countUtil(n.key);
          return false;
        }
        n.plan = plan;
        n.phase = 'aim';
        return true;
      }
      case 'aim': {
        const plan = n.plan!;
        this.turnTowards(plan.yaw, plan.pitch, dt, 1.4);
        const g = p.gun;
        if (g.active !== 4 || g.grenades[g.grenadeSel] !== n.kind) {
          if (now >= n.swAt) {
            cmd.sw = 4;
            n.swAt = now + 0.3;
          }
          return true;
        }
        const aimed = Math.abs(angleDiff(this.aimYaw, plan.yaw)) < 0.015 && Math.abs(this.aimPitch - plan.pitch) < 0.015;
        if (aimed && g.time >= g.drawEnd && g.time >= g.nextFire && g.pin === 0 && g.switchAt === 0) {
          // unmittelbar vor dem Wurf erneut prüfen (Mitspieler können inzwischen in Sicht gelaufen sein)
          if (n.kind !== 'smoke' && this.endangersMates(plan)) {
            this.nade = null;
            this.nadeFrom = now + 3;
            return false;
          }
          cmd.buttons |= plan.lob ? BTN.ATTACK2 : BTN.ATTACK;
          n.phase = 'release';
          n.cookEnd = now + COOK_TIME;
          n.until = Math.max(n.until, n.cookEnd + 0.1);
          if (n.kind === 'flash') {
            let calls = FLASH_CALLS.get(sim);
            if (!calls) FLASH_CALLS.set(sim, (calls = []));
            for (let i = calls.length - 1; i >= 0; i--) if (calls[i].until < now) calls.splice(i, 1);
            calls.push({ team: p.team, pos: plan.land, until: now + COOK_TIME + GRENADE_RULES.fuse.flash + 0.4 });
          }
        }
        return true;
      }
      case 'release': {
        const plan = n.plan!;
        this.turnTowards(plan.yaw, plan.pitch, dt, 1.4);
        if (p.gun.pin === 0) {
          // Stift wurde nicht gezogen (z. B. Wechsel noch nicht fertig) → erneut
          n.phase = 'aim';
          return true;
        }
        if (now < n.cookEnd) {
          cmd.buttons |= plan.lob ? BTN.ATTACK2 : BTN.ATTACK;
          return true;
        }
        // Ist inzwischen ein Mitspieler in Gefahr, Waffe wechseln statt werfen
        if (n.kind !== 'smoke' && this.endangersMates(plan)) {
          cmd.sw = p.gun.slots[1] ? 1 : p.gun.slots[2] ? 2 : 3;
          this.nade = null;
          this.nadeFrom = now + 3;
          return true;
        }
        // Taste nicht mehr gedrückt → die Granate fliegt in diesem Tick
        this.thrown.push({ kind: n.kind, target: n.target, land: plan.land, t: now });
        // Abgesprochener Angriff: Rauch und Blendgranaten folgen dicht aufeinander, sonst liegt Zeit zwischen zwei Würfen
        this.nadeFrom = now + (n.quick ? 2 : 5);
        if (n.key) this.countUtil(n.key);
        // Wurf erst im nächsten Tick abschließen: ein Waffenwechsel im selben Befehl würde den Wurf verhindern
        if (n.kind === 'flash') {
          n.phase = 'avert';
          n.until = now + GRENADE_RULES.fuse.flash + 0.25;
        } else {
          n.phase = 'done';
          if (n.kind === 'frag') this.lastKnownAt = Math.min(this.lastKnownAt, now - 3.5);
        }
        return true;
      }
      case 'done':
        this.nade = null;
        return false;
      case 'avert': {
        // von der eigenen Blendgranate wegschauen
        this.turnTowards(n.plan!.yaw + Math.PI, 0, dt, 3);
        return true;
      }
    }
  }

  /**
   * Verhalten an Brandflächen. undefined = Feuer spielt gerade keine Rolle, null = stehen bleiben,
   * Vektor = Laufrichtung (aus dem Feuer heraus bzw. daran vorbei).
   */
  private fireStep(move: Vec3 | null, use: boolean): Vec3 | null | undefined {
    const sim = this.sim,
      p = this.p,
      pos = p.move.pos;
    const free = (x: number, z: number) => {
      const q = { x: pos.x + x, y: pos.y, z: pos.z + z };
      return !sim.fireAt(q, 0.25) && sim.world.lineOfSight({ x: pos.x, y: pos.y + 0.6, z: pos.z }, { x: q.x, y: q.y + 0.6, z: q.z });
    };
    const mode = sim.mode as unknown as BombMode;
    // Die Bombe geht vor: Entschärfen zu Ende bringen, wenn die Lebenspunkte reichen oder sonst alles verloren ist
    const planted = !!mode.bomb && mode.phase === 'planted' && p.team === 2;
    if (sim.fireAt(pos)) {
      if (use && planted) {
        const left = (p.defuser ? 5 : 10) - (p.action?.progress ?? 0);
        if (p.hp > left * 40 || mode.bomb.timer < left + 5) return undefined;
      }
      // kürzester Weg hinaus: rundum tasten, bei Gleichstand möglichst in die ohnehin gewünschte Richtung
      let best: Vec3 | null = null,
        cost = Infinity;
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2,
          dx = Math.sin(a),
          dz = Math.cos(a);
        for (let r = 1; r <= 5; r++) {
          if (!sim.world.lineOfSight({ x: pos.x, y: pos.y + 0.6, z: pos.z }, { x: pos.x + dx * r, y: pos.y + 0.6, z: pos.z + dz * r })) break;
          if (!free(dx * r, dz * r)) continue;
          const l = move ? Math.hypot(move.x, move.z) || 1 : 1;
          const c = r - (move ? ((move.x * dx + move.z * dz) / l) * 0.6 : 0);
          if (c < cost) {
            cost = c;
            best = { x: dx, y: 0, z: dz };
          }
          break;
        }
      }
      return best ?? undefined;
    }
    if (!move) return undefined;
    const l = Math.hypot(move.x, move.z);
    if (l < 0.05) return undefined;
    const dx = move.x / l,
      dz = move.z / l;
    const blocked = (x: number, z: number) => [0.7, 1.4, 2.1].some((r) => r < l + 0.8 && sim.fireAt({ x: pos.x + x * r, y: pos.y, z: pos.z + z * r }, 0.15));
    if (!blocked(dx, dz)) return undefined;
    // Zeit reicht nicht zum Warten → hindurch
    if (planted && mode.bomb.timer < (p.defuser ? 5 : 10) + 12 && p.hp > 45) return undefined;
    for (const a of [0.6, -0.6, 1.1, -1.1]) {
      const c = Math.cos(a),
        s = Math.sin(a);
      const x = dx * c - dz * s,
        z = dx * s + dz * c;
      if (!blocked(x, z) && free(x * 2, z * 2)) return { x, y: 0, z };
    }
    return null;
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

  private darkAt(at: Vec3): boolean {
    return !!this.sim.controls.darkAt(at) || !!this.sim.mode.dark?.(at);
  }

  private enemiesOf(): BotTarget[] {
    const out: BotTarget[] = [];
    for (const o of this.sim.players.values()) {
      if (!o.alive || o === this.p || o.safe || o.team === 0 || this.sim.allied(o, this.p) || this.sim.mode.botSpares?.(this.p, o)) continue;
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
      // Im Dunkeln fällt auf Entfernung nur auf, wer schießt oder eine Taschenlampe trägt; Infizierte sehen auch so
      const gloom = d > GLOOM.sight && !p.zclass && (enemy ? this.sim.tick - enemy.lastFireTick > 40 && !enemy.light : !!this.sim.mode.dark) && this.darkAt(head);
      if (!visible || gloom || this.sim.smokeBlocks(eye, head)) {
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
      // LETZTE SCHICHT: beim einmal erfassten Gegner bleiben, sonst zielt ein Bot im Gedränge reihum und schießt nie
      const score = this.sim.modeId === 'zombie' && !t.npc ? d * 0.4 : this.sim.modeId === 'shift' && this.target?.id === t.id ? d * 0.6 - 1 : d;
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
          // an der eigenen Ecke weiß er genau, wo jemand auftaucht
          react *= this.atCorner(1.2) ? 0.5 : 0.6;
          e *= 0.45;
        } else if (selfSpeed > MOVEMENT.runSpeed * 0.5) {
          // im Lauf fällt einem später etwas auf; der Wert stellt auch die Seiten ein, denn Angreifer laufen mehr (gemessen)
          // (im Zombie-Modus laufen alle Überlebenden: dort bleibt es beim kleineren Wert)
          react += this.sim.modeId === 'zombie' ? 0.08 : 0.13;
        }
        // Kleine Figur in weiter Ferne: fällt erst später auf
        if (bl > SPOT.from) react += (bl - SPOT.from) * SPOT.perM;
        if (!p.zclass && this.darkAt(best.pos)) react += GLOOM.react;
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
        this.comp = 0.34 + this.skill * 0.42 + (r(5) * 2 - 1) * 0.22;
      }
      this.target = best;
      if (!best.npc) {
        let intel = INTEL.get(this.sim);
        if (!intel) INTEL.set(this.sim, (intel = {}));
        if (now - (intel[p.team]?.t ?? -99) > 6 && this.sim.mode instanceof BombMode) this.sim.mode.callContact(p, best.pos);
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
    // ohne Weg erst nach einer Pause neu suchen (jede vergebliche Suche läuft über die ganze Map)
    if (goalMoved || now > this.repathAt || (this.pathIdx >= this.path.length && !this.noPath)) {
      const s = nav.nearest(p.move.pos);
      const t = nav.nearest(goal, 6, true);
      const path = nav.path(s, t, undefined, this.sim.mode.pathCost);
      this.path = path ?? [];
      this.noPath = !path;
      this.pathIdx = 0;
      this.pathGoal = { ...goal };
      this.repathAt = now + (path ? 2.5 : 0.8) + (p.id % 5) * 0.2;
      if (!path) return null;
    }
    while (this.pathIdx < this.path.length) {
      // Angekommen ist auch, wer die Knoten davor in einer Kurve abgeschnitten hat: sonst bliebe er am übersprungenen Ziel stehen
      let done = -1;
      for (let k = 0; k <= AHEAD && this.pathIdx + k < this.path.length; k++) {
        const np = nav.pos(this.path[this.pathIdx + k]);
        if (Math.hypot(np.x - p.move.pos.x, np.z - p.move.pos.z) < 0.7 && Math.abs(np.y - p.move.pos.y) < 1.2) done = k;
      }
      if (done >= 0) {
        this.pathIdx += done + 1;
        continue;
      }
      // Vorausschauen: Knoten überspringen, wenn direkt erreichbar
      let best = this.pathIdx;
      for (let k = 1; k <= AHEAD && this.pathIdx + k < this.path.length; k++) {
        const q = nav.pos(this.path[this.pathIdx + k]);
        if (Math.abs(q.y - p.move.pos.y) > MOVEMENT.stepHeight) break;
        const a = { x: p.move.pos.x, y: p.move.pos.y + 0.5, z: p.move.pos.z };
        const b = { x: q.x, y: q.y + 0.5, z: q.z };
        if (this.sim.world.lineOfSight(a, b) && this.sim.world.lineOfSight({ ...a, y: a.y + 1 }, { ...b, y: b.y + 1 }) && this.paved(p.move.pos, q)) best = this.pathIdx + k;
        else break;
      }
      return nav.pos(this.path[best]);
    }
    return null;
  }

  /** Liegt auf der Abkürzung überall Boden? Sonst schneidet er an einer Treppenöffnung die Ecke und stürzt ab. */
  private paved(a: Vec3, b: Vec3) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.6);
    for (let i = 1; i < n; i++) {
      const y = a.y + ((b.y - a.y) * i) / n;
      if (this.sim.world.supportHeight(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n, 0.1, y - 1, y + 0.6) === -Infinity) return false;
    }
    return true;
  }

  /**
   * Schalter, zu dem dieser Bot jetzt geht: vor einem geschlossenen Tor auf seinem Weg oder aus taktischen Gründen
   * (sim/tactics.ts). 'wait' = das Tor geht gerade auf, kurz davor stehen bleiben.
   */
  private switchJob(goal: { pos: Vec3 | null; direct?: boolean }, now: number): SwitchHit | 'wait' | null {
    const { sim, job } = this;
    // dranbleiben, bis geschaltet ist (von wem auch immer)
    if (job && now < job.until && !wishDone(sim, job)) return job.hit;
    this.job = null;
    const shut = this.shutGate(goal);
    if (shut === 'wait') return shut;
    const wish = shut ? { hit: shut, want: false } : this.tactic(now);
    if (wish) this.job = { ...wish, until: now + 9 };
    return wish?.hit ?? null;
  }

  /** Zombie Escape, Überlebende: Tor schließen oder vor einem geschlossenen öffnen, solange kein Zombie zu nah ist */
  private zombieSwitch(now: number, busy: boolean): SwitchHit | 'wait' | null {
    const { sim, p, target } = this;
    if (busy || p.zclass || !sim.mode.gateWish) return null;
    if (target && Math.hypot(target.pos.x - p.move.pos.x, target.pos.z - p.move.pos.z) < 3.5) return null;
    const goal = sim.botGoal?.(p);
    return goal && !goal.use ? this.switchJob(goal, now) : null;
  }

  /** Infizierte: Blick auf das geschlossene Tor, das den Weg versperrt und in Reichweite liegt */
  private clawGate(goal: { pos: Vec3 | null; direct?: boolean }): { yaw: number; pitch: number } | null {
    const { sim, p } = this,
      hit = this.shutGate(goal);
    if (!hit || hit === 'wait' || sim.controls.gateNear(p.move.pos) !== hit.i) return null;
    const g = sim.map.gates![hit.i],
      s = -Math.sign(crossOf(g, p.move.pos));
    return anglesFromDir(g.axis === 'x' ? { x: 0, y: 0, z: s } : { x: s, y: 0, z: 0 });
  }

  /** Geschlossenes Tor auf dem Weg: der Schalter auf dieser Seite */
  private shutGate(goal: { pos: Vec3 | null; direct?: boolean }): SwitchHit | 'wait' | null {
    const { sim, p } = this,
      { gates } = sim.map,
      at = p.move.pos;
    if (!gates || !goal.pos || goal.direct) return null;
    for (let i = 0; i < gates.length; i++) {
      const state = gateState(sim, i);
      if (state === 'free') continue;
      const g = gates[i],
        c = gateCenter(g);
      if (Math.hypot(c.x - at.x, c.z - at.z) > 14 || Math.abs(c.y - at.y) > 2.5) continue;
      const along = (v: Vec3) => (g.axis === 'x' ? v.x : v.z);
      const through = this.path.slice(this.pathIdx, this.pathIdx + 16).some((n) => {
        const q = sim.nav.pos(n);
        return Math.abs(crossOf(g, q)) < 0.8 && along(q) > g.a0 - 0.3 && along(q) < g.a1 + 0.3 && Math.abs(q.y - g.y0) < 1.5;
      });
      if (!through) continue;
      const cross = crossOf(g, at);
      if (state === 'opening') return Math.abs(cross) < 1.4 ? 'wait' : null;
      const s = g.switches.findIndex((x) => Math.sign(crossOf(g, x.pos)) === Math.sign(cross));
      if (s >= 0) return { kind: 'gate', i, s, sw: g.switches[s] };
    }
    return null;
  }

  private tactic(now: number): Wish | null {
    const { sim, p } = this;
    if (now < this.tacticAt || this.nade || p.action) return null;
    this.tacticAt = now + 0.4 + (p.id % 5) * 0.03;
    if (sim.mode.gateWish) return sim.mode.gateWish(p);
    if (!(sim.mode instanceof BombMode)) return null;
    const mode = sim.mode,
      st = ATTACK.get(sim),
      heard = INTEL.get(sim)?.[p.team];
    const enemy = this.lastKnown && now - this.lastKnownAt < 3 ? this.lastKnown : heard && now - heard.t < 3 ? heard.pos : null;
    const r = this.route?.key.startsWith(`${mode.round}/`) ? this.route : null;
    return tactic({ sim, mode, p, enemy, staging: !!r && st?.round === mode.round && st.since >= 0 && !st.go, ahead: r ? r.way.slice(r.i, r.i + 5) : [] });
  }

  /** Zum Schalter gehen, hinsehen, drücken. Ergebnis: Laufrichtung */
  private operate(job: SwitchHit | 'wait', now: number, dt: number, cmd: UserCmd): Vec3 | null {
    if (job === 'wait') return null;
    const { p, sim } = this,
      { sw } = job,
      eye = sim.eyePos(p);
    const stand = { x: sw.pos.x + Math.sin(sw.yaw) * 0.8, y: p.move.pos.y, z: sw.pos.z + Math.cos(sw.yaw) * 0.8 };
    const d = Math.hypot(stand.x - p.move.pos.x, stand.z - p.move.pos.z);
    if (d > 1.6) {
      const next = this.followPath(stand, now);
      if (!next) return null;
      const dir = { x: next.x - p.move.pos.x, y: 0, z: next.z - p.move.pos.z };
      this.turnTowards(anglesFromDir(dir).yaw, 0, dt, 0.5);
      return dir;
    }
    const a = anglesFromDir({ x: sw.pos.x - eye.x, y: sw.pos.y - eye.y, z: sw.pos.z - eye.z });
    this.turnTowards(a.yaw, a.pitch, dt, 1.5);
    const seen = aimedSwitch(sim.map, eye, this.aimYaw, this.aimPitch);
    if (seen?.kind === job.kind && seen.i === job.i && seen.s === job.s && !(p.lastButtons & BTN.USE)) cmd.buttons |= BTN.USE;
    return d > 0.3 ? { x: stand.x - p.move.pos.x, y: 0, z: stand.z - p.move.pos.z } : null;
  }

  /** Modusabhängiges Ziel. */
  private chooseGoal(now: number): { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number }; face?: Vec3; board?: boolean } {
    const p = this.p;
    const sim = this.sim;
    // Explosion steht bevor → raus aus dem Radius (vor allem anderen)
    const danger = this.bombDanger();
    if (danger) return this.flee(danger);
    // scharfe Splittergranate in der Nähe (gegnerisch oder eigene) → aus dem Radius
    for (const g of sim.grenades) {
      const by = sim.players.get(g.owner);
      if (g.kind !== 'frag' || ((by ? sim.allied(by, p) : g.team === p.team) && g.owner !== p.id && !sim.friendlyFire)) continue;
      const dx = p.move.pos.x - g.pos.x,
        dz = p.move.pos.z - g.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 8.5) return { pos: { x: p.move.pos.x + (dx / (d || 1)) * 6, y: p.move.pos.y, z: p.move.pos.z + (dz / (d || 1)) * 6 }, walk: false, direct: true };
    }
    const ordered = this.orderGoal(now);
    if (ordered) return ordered;
    const loot = this.lootGoal(now);
    if (loot) return { pos: loot, walk: false, direct: Math.hypot(loot.x - p.move.pos.x, loot.z - p.move.pos.z) < 2 };
    // Verteidiger vor dem Legen: Gegner gehört/gesehen → Position halten und den Winkel dorthin vorzielen,
    // statt einzeln in die anrückende Gruppe zu laufen (der Angreifer muss den Winkel betreten)
    if (this.lastKnown && now - this.lastKnownAt < 5 && p.team === 2 && this.holdsSite()) {
      const dk = Math.hypot(this.lastKnown.x - p.move.pos.x, this.lastKnown.z - p.move.pos.z);
      if (dk < 40) {
        // An der eigenen Ecke bleibt er dort. Weiter weg gilt: stehen bleiben und zielen, statt in den Gegner hineinzulaufen (gemessen)
        const held = this.post?.key.startsWith(`${(sim.mode as unknown as BombMode).round}/`) ? this.holdPost(now) : null;
        if (held && !(held.pos && Math.hypot(held.pos.x - p.move.pos.x, held.pos.z - p.move.pos.z) > 4)) return held;
        const a = anglesFromDir({ x: this.lastKnown.x - p.move.pos.x, y: 0, z: this.lastKnown.z - p.move.pos.z });
        return { pos: null, walk: true, look: { yaw: a.yaw, pitch: 0 } };
      }
    }
    // Weit entfernte Gegner locken niemanden vom Platz weg (sonst läuft er ihnen in die offene Straße entgegen)
    const far = this.lastKnown && p.team === 2 && Math.hypot(this.lastKnown.x - p.move.pos.x, this.lastKnown.z - p.move.pos.z) >= 40 && this.holdsSite();
    // Zuletzt gesehenen Gegner verfolgen – nicht einzeln, wenn sich die Verteidiger für die gelegte Bombe sammeln
    if (this.lastKnown && now - this.lastKnownAt < 5 && p.zclass === 0 && sim.modeId !== 'zombie' && sim.modeId !== 'curfew' && sim.modeId !== 'shift' && !far && !this.regroups() && !this.awaitsAttack()) return { pos: this.lastKnown, walk: false };
    if (sim.botGoal) {
      const g = sim.botGoal(p);
      if (g) return g;
    }
    if (this.playsBomb()) {
      const mode = sim.mode as unknown as BombMode;
      const sites = sim.map.bombsites;
      const siteIdx = mode.attackSite();
      // Auslosung der Runde: hängt auch am Match, sonst liefe jedes Match nach demselben Plan ab
      const roll = (salt: number) => hash32(sim.seed, mode.round, salt) >>> 9;
      if (mode.phase === 'planted') {
        const bp = mode.bomb.pos;
        const d = Math.hypot(bp.x - p.move.pos.x, bp.z - p.move.pos.z);
        const left = mode.bomb.timer;
        if (p.team === 2) {
          if (this.keepsGun(mode, d, left)) return this.flee(bp);
          // Retake gemeinsam: auf der eigenen Seite (Weg vom Verteidiger-Spawn) ~20 m vor der Bombe sammeln,
          // los geht es, sobald alle lebenden Verteidiger da sind – spätestens, wenn die Zeit knapp wird
          const need = (p.defuser ? 5 : 10) + 22 / (MOVEMENT.runSpeed * 0.9);
          const rally = this.retakeRally(bp);
          const alive = [...sim.players.values()].filter((o) => o.team === 2 && o.alive && o.bot); // Menschen entscheiden selbst
          const gathered = alive.every((o) => Math.hypot(o.move.pos.x - rally.x, o.move.pos.z - rally.z) < 9);
          const go = RETAKE_GO.get(sim);
          if (gathered && go !== mode.round) RETAKE_GO.set(sim, mode.round);
          const started = RETAKE_GO.get(sim) === mode.round;
          if (!started && left > need + 4 && mode.bomb.defuser !== p.id) return this.holdAround(rally, now, 4, bp);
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
          const inSite = p.move.pos.x > site.zone.min.x + 1 && p.move.pos.x < site.zone.max.x - 1 && p.move.pos.z > site.zone.min.z + 1 && p.move.pos.z < site.zone.max.z - 1 && p.move.pos.y < site.zone.max.y;
          if (inSite) this.attackGo(mode.round);
          const way = inSite ? null : this.attackWay(siteIdx, mode, 0, now);
          return way ?? { pos: c, use: inSite && p.move.onGround, walk: false };
        }
        const plan = mode.plan;
        if (plan?.kind === 'fake' && plan.fakers.includes(p.id)) {
          const way = this.fakeWay(plan, mode, now);
          if (way) return way;
        }
        // Begleiter: meist mit der Bombe, je nach Runde drücken 1–2 den anderen Platz (bindet Verteidiger)
        const split = plan && plan.kind !== 'default' ? 0 : roll(313) % 3; // 0: alle zusammen, 1: einer, 2: zwei am anderen Platz
        const others = [...sim.players.values()].filter((o) => o.team === 1 && o.bot && !o.hasBomb).sort((a, b) => a.id - b.id);
        const oi = others.indexOf(p);
        const lurk = sites.length > 1 && oi >= 0 && oi < split && now - mode.roundStart < 45;
        const tgt = lurk ? sites[(siteIdx + 1) % sites.length] : site;
        const tc = { x: (tgt.zone.min.x + tgt.zone.max.x) / 2, y: tgt.zone.min.y + 1, z: (tgt.zone.min.z + tgt.zone.max.z) / 2 };
        const off = ((p.id * 37) % 7) - 3;
        // Zange: in zwei von drei Runden kommen zwei der Begleiter auf einem anderen Weg zum selben Platz
        const flank = !lurk && plan?.kind !== 'rush' && roll(577) % 3 > 0 && oi >= others.length - 2;
        const way = this.attackWay(lurk ? (siteIdx + 1) % sites.length : siteIdx, mode, flank ? 1 : 0, now, lurk);
        return way ?? { pos: { x: tc.x + off, y: tc.y, z: tc.z - off }, walk: false };
      }
      // Verteidiger: gleichmäßig auf die Plätze aufteilen, in Anlaufrichtung der Angreifer schauen
      const mates = [...sim.players.values()].filter((o) => o.team === 2 && o.bot).sort((a, b) => a.id - b.id);
      const ord = Math.max(0, mates.indexOf(p));
      // bei ungerader Zahl steht auf einem Platz einer mehr: jede Runde ausgelost, sonst wäre Platz A immer stärker besetzt
      const own = (ord + (mates.length % 2 ? roll(167) : 0)) % Math.max(1, sites.length);
      let si = own;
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
      // Nur Rauch und Blendgranaten, niemand zu sehen: Das kann eine Finte sein. Ab der zweiten Granate gehen sie hinüber,
      // in jeder dritten Runde warten sie, bis wirklich jemand gesichtet wird
      else if (ord >= sites.length && roll(733) % 3 > 0) {
        const press = mode.pressure.read(now);
        if (press.site >= 0 && press.site !== own && press.n >= 2) si = press.site;
      }
      // Ansage „Alle zu A/B“: ebenso, der Anker des anderen Platzes bleibt
      const called = mode.called[2];
      if (called && now - called.at < 30 && ord >= sites.length) si = called.site;
      const site = sites[si];
      if (!site) return { pos: null, walk: false };
      const c = { x: (site.zone.min.x + site.zone.max.x) / 2, y: site.zone.min.y + 1, z: (site.zone.min.z + site.zone.max.z) / 2 };
      // Haltepunkt: vom Platzzentrum ein Stück Richtung Anlauf (Engstelle im Blick, Angreifer kommen einzeln)
      // Mitspieler am selben Platz bewachen verschiedene Zugänge, jede Runde anders verteilt
      const routes = siteRoutes(sim.map, sim.nav, si);
      const slot = Math.floor(ord / Math.max(1, sites.length)) + (si === own ? 0 : 2);
      const ri = routes.length ? (slot + roll(71 + si)) % Math.min(routes.length, 3) : 0;
      const entry = routes[ri]?.entry ?? null;
      // Ecke mit Blick auf den Zugang: jede Runde andere Posten, Mitspieler am selben Platz auf verschiedenen
      const posts = holdPosts(this.sim, si, c, ri);
      if (posts.length) {
        const key = `${mode.round}/${si}/${ri}`;
        if (this.post?.key !== key) this.post = { key, posts, i: (roll(71 + si) + slot) % posts.length, until: 0, there: false };
        const held = this.holdPost(now);
        if (held) return held;
      }
      const t = sim.map.botHold ?? HOLD_T;
      const hold = entry ? { x: c.x + (entry.x - c.x) * t, y: c.y, z: c.z + (entry.z - c.z) * t } : c;
      return this.holdAround(hold, now, 4, entry);
    }
    // Training / sonst: herumstreifen
    return this.wander(now);
  }

  /** Ansage eines Mitspielers aus dem Funkmenü (nur Bombenmodus). null = keine, die diesen Bot betrifft */
  private orderGoal(now: number): { pos: Vec3 | null; walk: boolean; look?: { yaw: number; pitch: number } } | null {
    const p = this.p,
      sim = this.sim;
    if (!(sim.mode instanceof BombMode) || p.team === 0) return null;
    const mode = sim.mode;
    const o = mode.orders[p.team as 1 | 2];
    if (!o || o.by === p.id || now - o.at > (ORDERS[o.id]?.bots ?? 0)) return null;
    // Entschärfen geht immer vor; wer die Bombe gerade legt, legt sie zu Ende
    if ((mode.phase === 'planted' && p.team === 2) || p.action) return null;
    const pos = p.move.pos;
    const by = sim.players.get(o.by);
    const dist = (q: Vec3) => Math.hypot(q.x - pos.x, q.z - pos.z);
    /** gehört dieser Bot zu den `n` nächsten Mitspielern (höchstens `max` m entfernt)? */
    const nearest = (q: Vec3, n: number, max: number) => {
      const d = dist(q);
      if (d > max) return false;
      let closer = 0;
      for (const m of sim.players.values()) if (m !== p && m.bot && m.alive && m.team === p.team && Math.hypot(m.move.pos.x - q.x, m.move.pos.z - q.z) < d) closer++;
      return closer < n;
    };
    const face = this.lastKnown && now - this.lastKnownAt < 8 ? anglesFromDir({ x: this.lastKnown.x - pos.x, y: 0, z: this.lastKnown.z - pos.z }).yaw : this.aimYaw;
    switch (o.id) {
      case 'follow': {
        if (!by?.alive || !nearest(by.move.pos, 3, 60)) return null;
        // dicht dabei: Rundumsicht aufteilen statt alle in dieselbe Richtung
        if (dist(by.move.pos) < 3.5) return { pos: null, walk: false, look: { yaw: by.yaw + ((p.id % 3) - 1) * 0.9, pitch: 0 } };
        return { pos: by.move.pos, walk: false };
      }
      case 'help':
        if (!nearest(by?.alive ? by.move.pos : o.pos, 2, 70)) return null;
        if (dist(o.pos) < 4) return { pos: null, walk: false, look: { yaw: by?.alive ? by.yaw : face, pitch: 0 } };
        return { pos: o.pos, walk: false };
      case 'hold':
        return { pos: null, walk: true, look: { yaw: face, pitch: 0 } };
      case 'back': {
        const s = sim.map.spawns[p.team as 1 | 2];
        const home = s[p.id % s.length].pos;
        return dist(home) < 6 ? null : { pos: home, walk: false };
      }
      default:
        return null;
    }
  }

  /** Verteidiger nach dem Legen, solange der gemeinsame Rückweg zur Bombe noch nicht begonnen hat (oder die Waffe gerettet wird) */
  private regroups(): boolean {
    const mode = this.sim.mode;
    if (!(mode instanceof BombMode) || this.p.team !== 2 || mode.phase !== 'planted') return false;
    return this.saveRound === mode.round || RETAKE_GO.get(this.sim) !== mode.round;
  }

  /** Bombenmodus vor dem Legen, Rundenphase läuft: Verteidiger halten ihre Plätze */
  private holdsSite(): boolean {
    const sim = this.sim;
    if (sim.modeId !== 'competitive' && sim.modeId !== 'casual' && !(sim.modeId === 'practice' && sim.map.mode === 'bomb')) return false;
    return (sim.mode as unknown as BombMode).phase === 'live';
  }

  /** Zum eigenen Halteposten gehen und ihn halten; zum Nachladen oder schwer verletzt einen Schritt hinter die Ecke */
  private holdPost(now: number): { pos: Vec3 | null; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number }; face?: Vec3 } | null {
    const st = this.post,
      p = this.p,
      at = p.move.pos;
    if (!st) return null;
    const heard = this.lastKnown && now - this.lastKnownAt < 5 ? this.lastKnown : null;
    if (st.there && now > st.until) {
      // Nach einer Weile leise auf einen anderen Posten in der Nähe, den gerade kein Mitspieler hat – nie, während jemand kommt
      const taken = (q: Vec3) => [...this.sim.players.values()].some((o) => o !== p && o.alive && o.team === p.team && Math.hypot(o.move.pos.x - q.x, o.move.pos.z - q.z) < 2.5);
      const next = heard ? [] : st.posts.map((_, k) => k).filter((k) => k !== st.i && Math.hypot(st.posts[k].pos.x - at.x, st.posts[k].pos.z - at.z) < POST.near && !taken(st.posts[k].pos));
      if (next.length) st.i = next[hash32(p.id, Math.floor(now)) % next.length];
      st.until = now + POST.stay + (hash32(p.id, Math.floor(now), 5) % 100) * (POST.more / 100);
    }
    const post = st.posts[st.i];
    const hide = post.cover && (p.gun.reloadEnd > 0 || (p.hp < 35 && !!heard && now - this.lastKnownAt > 1.5));
    const to = hide ? post.cover! : post.pos;
    const d = Math.hypot(to.x - at.x, to.z - at.z);
    // Gehörter Gegner aus ganz anderer Richtung geht vor, sonst bleibt der Zugang im Visier
    const dir = (q: Vec3) => anglesFromDir({ x: q.x - at.x, y: 0, z: q.z - at.z }).yaw;
    const from = heard && Math.abs(angleDiff(dir(heard), dir(post.look))) > 50 * DEG ? heard : post.look;
    if (d > 0.45) return { pos: to, walk: st.there, direct: d < 1.8 && Math.abs(to.y - at.y) < 0.4, face: from };
    if (!st.there) {
      st.there = true;
      st.until = now + POST.stay + (hash32(p.id, Math.floor(now), 5) % 100) * (POST.more / 100);
    }
    // Der Blick wandert nur wenig um den Punkt, an dem ein Gegner zuerst auftaucht
    const jitter = ((hash32(p.id, Math.floor(now / 2.5)) % 100) / 100 - 0.5) * 12 * DEG;
    const dy = from.y - at.y;
    const a = anglesFromDir({ x: from.x - at.x, y: Math.abs(dy) > 1.5 ? dy : 0, z: from.z - at.z });
    return { pos: null, walk: true, look: { yaw: a.yaw + jitter, pitch: a.pitch } };
  }

  /** Steht dieser Verteidiger (höchstens `r` m daneben) an seinem Posten? */
  private atCorner(r: number): HoldPost | null {
    const post = this.post?.there ? this.post.posts[this.post.i] : null;
    return post && Math.hypot(post.pos.x - this.p.move.pos.x, post.pos.z - this.p.move.pos.z) < r && this.holdsSite() ? post : null;
  }

  /** Laufrichtung hinter die eigene Ecke, null = hier gibt es keine */
  private toCover(): Vec3 | null {
    const c = this.atCorner(2.2)?.cover,
      at = this.p.move.pos;
    return c ? { x: c.x - at.x, y: 0, z: c.z - at.z } : null;
  }

  /**
   * Wohin der Bot im Laufen schaut (null = Laufrichtung). Verteidiger: auf den Zugang, sobald er zu sehen ist. Angreifer: nacheinander
   * auf die Ecken am Platz, aus denen geschossen werden kann.
   */
  private watchPoint(face: Vec3 | null, move: Vec3, eye: Vec3): Vec3 | null {
    const sim = this.sim,
      p = this.p;
    if (face) return sim.world.lineOfSight(eye, { x: face.x, y: face.y + 1.4, z: face.z }) ? { x: face.x, y: face.y + 1.4, z: face.z } : null;
    if (p.team !== 1 || !this.route || !(sim.mode instanceof BombMode) || sim.mode.phase !== 'live') return null;
    const [, si, ri] = this.route.key.split('/').map(Number);
    const zone = sim.map.bombsites[si].zone;
    const c = { x: (zone.min.x + zone.max.x) / 2, y: zone.min.y + 1, z: (zone.min.z + zone.max.z) / 2 };
    if (Math.hypot(c.x - eye.x, c.z - eye.z) > CLEAR.dist + 15) return null;
    const run = anglesFromDir({ x: move.x, y: 0, z: move.z }).yaw;
    let best: HoldPost | null = null,
      bestD: number = CLEAR.dist;
    for (const h of holdPosts(sim, si, c, ri)) {
      const d = Math.hypot(h.pos.x - eye.x, h.pos.z - eye.z);
      if (d >= bestD || d < 2.5 || (this.cleared.get(h) ?? 0) >= CLEAR.time || (hash32(p.id, sim.mode.round, Math.round(h.pos.x * 7)) >>> 9) % 100 > 30 + this.skill * 60) continue;
      if (Math.abs(angleDiff(run, anglesFromDir({ x: h.pos.x - eye.x, y: 0, z: h.pos.z - eye.z }).yaw)) > 100 * DEG) continue;
      if (!sim.world.lineOfSight(eye, { x: h.pos.x, y: h.pos.y + 1.3, z: h.pos.z })) continue;
      best = h;
      bestD = d;
    }
    if (!best) return null;
    this.cleared.set(best, (this.cleared.get(best) ?? 0) + 8 / 64);
    return { x: best.pos.x, y: best.pos.y + 1.3, z: best.pos.z };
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
      const n = this.sim.nav.nearest(g, 4, true);
      if (n >= 0) g = this.sim.nav.pos(n);
      this.wanderGoal = g;
      this.holdLook = now + 6;
    }
    const d = Math.hypot(this.wanderGoal.x - p.move.pos.x, this.wanderGoal.z - p.move.pos.z);
    if (d < 1.5) {
      // mit Fokus nur leicht pendeln (±15°), damit der vorgezielte Winkel auch wirklich gehalten wird
      const jitter = ((hash32(p.id, Math.floor(now / 2.5)) % 100) / 100 - 0.5) * (focus ? 30 : 70) * DEG;
      if (focus) {
        // Höhe nur bei Zugängen auf einer anderen Ebene (Balkon, Rampe), sonst Blick waagerecht
        const dy = focus.y - p.move.pos.y;
        const a = anglesFromDir({ x: focus.x - p.move.pos.x, y: Math.abs(dy) > 1.5 ? dy : 0, z: focus.z - p.move.pos.z });
        return { pos: null, walk: true, look: { yaw: a.yaw + jitter, pitch: a.pitch } };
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
          const n = nav.nearest({ x: bp.x + Math.cos(a) * r, y: bp.y, z: bp.z + Math.sin(a) * r }, 6, true);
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

  /** Sammelpunkt für den Retake: Wegpunkt ~20 m vor der Bombe auf dem Navigationspfad vom Verteidiger-Spawn */
  private retakeRally(bp: Vec3): Vec3 {
    let cache = RALLY_CACHE.get(this.sim);
    if (!cache || cache.bp !== bp) RALLY_CACHE.set(this.sim, (cache = { bp, pos: null }));
    if (cache.pos) return cache.pos;
    const nav = this.sim.nav;
    const sp = this.sim.map.spawns[2][0]?.pos;
    let res: Vec3 = bp;
    if (sp) {
      const path = nav.path(nav.nearest(sp, 6), nav.nearest(bp, 6, true));
      if (path && path.length > 1) {
        let acc = 0;
        res = nav.pos(path[0]);
        for (let i = path.length - 1; i > 0; i--) {
          const a = nav.pos(path[i]), b = nav.pos(path[i - 1]);
          acc += Math.hypot(a.x - b.x, a.z - b.z);
          if (acc >= 20) {
            res = b;
            break;
          }
        }
      }
    }
    cache.pos = res;
    return res;
  }

  private attackGo(round: number) {
    ATTACK.set(this.sim, { round, since: this.sim.time, go: true, ready: this.sim.time });
  }

  /**
   * Nächstes Ziel auf dem Angriffsweg zu Platz `si`. Jede Runde nimmt das Team einen anderen Weg, kurze Wege öfter
   * als lange. `alt` = 1: ein anderer Weg als die Hauptgruppe. Vor dem Platz sammeln sich alle Gruppen und gehen
   * gemeinsam hinein (wer allein unterwegs ist, `lone`, wartet nicht). null = am Platz oder kein Umweg nötig.
   */
  private attackWay(si: number, mode: BombMode, alt: number, now: number, lone = false): { pos: Vec3 | null; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number } } | null {
    const sim = this.sim,
      pos = this.p.move.pos,
      round = mode.round;
    const routes = siteRoutes(sim.map, sim.nav, si);
    if (!routes.length) return null;
    const pick = (salt: number, skip: number) => {
      const w = routes.map((r, k) => (k === skip ? 0 : (routes[0].length / r.length) ** 4));
      let x = (((hash32(sim.seed, round, salt, si) >>> 9) % 1000) / 1000) * w.reduce((a, b) => a + b, 0);
      for (let k = 0; k < w.length; k++) if ((x -= w[k]) < 0) return k;
      return skip === 0 ? w.length - 1 : 0;
    };
    let ri = pick(911, -1);
    if (alt && routes.length > 1) ri = pick(647, ri);
    const key = `${round}/${si}/${ri}`;
    const d = (q: Vec3) => Math.hypot(q.x - pos.x, q.z - pos.z) + (Math.abs(q.y - pos.y) > 2.2 ? 12 : 0);
    if (this.route?.key !== key) {
      const { way, stage } = routes[ri];
      let i = 0;
      for (let k = 1; k < way.length; k++) if (d(way[k]) < d(way[i])) i = k;
      this.route = { key, way, i, stage };
    }
    const r = this.route;
    // Am Sammelpunkt: warten, bis alle lebenden Mitspieler dieses Angriffs da sind, Kontakt gemeldet wird oder die Zeit reicht
    let st = ATTACK.get(sim);
    if (st?.round !== round) ATTACK.set(sim, (st = { round, since: -1, go: false, ready: -1 }));
    const plan = mode.plan?.round === round && mode.plan.site === si ? mode.plan : null;
    if (plan?.kind === 'rush') st.go = true;
    if (!lone && !st.go && r.i > r.stage) {
      if (st.since < 0) st.since = now;
      const group = [...sim.players.values()].filter((o) => o.team === 1 && o.bot && o.alive && !(plan?.fakers.includes(o.id) && (o.brain as BotBrain | undefined)?.fakeDone !== round));
      const planned = !!plan && (plan.kind === 'execute' || plan.kind === 'fake');
      const spot = planned ? this.toLineup(si, false) : null;
      const ready = group.every((o) => {
        const b = o.brain as BotBrain | undefined,
          q = b?.route;
        return !b || !q || !q.key.startsWith(`${round}/${si}/`) || (q.i > q.stage && (!planned || b.placed));
      });
      const intel = INTEL.get(sim)?.[1];
      // wer noch Rauch hat, bekommt vor dem gemeinsamen Vorstoß Zeit für den Wurf
      const util = group.some((o) => !!(o.brain as BotBrain | undefined)?.nade || (now - st.since < STAGE_UTIL && o.gun.grenades.includes('smoke')));
      // Nebel, Dunkelheit oder Vorhang als Deckung: warten, bis geschaltet ist und der Nebel steht
      const cover = now - st.since < STAGE_WAIT && (group.some((o) => (o.brain as BotBrain | undefined)?.job?.want) || sim.controls.mistRising(1.8));
      const lured = !planned || this.lured(plan, mode, now);
      const contact = !!intel && intel.t > st.since && now - intel.t < 2;
      // Kontakt am Sammelpunkt: nicht länger auf Nachzügler warten, sondern sofort mit Rauch und Blendgranate anfangen
      if (planned && (lured || contact) && st.ready < 0 && (ready || contact || now - st.since > STAGE_WAIT)) st.ready = now;
      const go = planned ? st.ready >= 0 && this.execDone(plan, group, st.ready, now) && !cover : (ready && !util && !cover) || now - st.since > STAGE_WAIT;
      if (go || (planned && lured && now - st.since > EXEC.wait + (plan.kind === 'fake' ? FAKE.latest : 0)) || (!planned && contact) || now - mode.roundStart > 60) st.go = true;
      else if (spot) return spot;
      else {
        const next = r.way[Math.min(r.i, r.way.length - 1)];
        const a = anglesFromDir({ x: next.x - pos.x, y: 0, z: next.z - pos.z });
        return { pos: null, walk: true, look: { yaw: a.yaw, pitch: 0 } };
      }
    }
    // erreichte und durch Verfolgung übersprungene Wegpunkte abhaken
    for (let k = Math.min(r.way.length - 1, r.i + 3); k >= r.i; k--)
      if (d(r.way[k]) < 4) {
        r.i = k + 1;
        break;
      }
    // letzter Wegpunkt = Platzmitte (dorthin führt das eigentliche Ziel); weit abgekommen → direkter Weg
    if (r.i >= r.way.length - 1 || d(r.way[r.i]) > 30) return null;
    return { pos: r.way[r.i], walk: false };
  }

  private wander(now: number) {
    const nav = this.sim.nav;
    if (!this.wanderGoal || Math.hypot(this.wanderGoal.x - this.p.move.pos.x, this.wanderGoal.z - this.p.move.pos.z) < 2 || now > this.holdLook) {
      // zufälliger erreichbarer Knoten in der Nähe des eigenen Spawnbereichs
      const spawns = this.sim.map.spawns[this.p.team === 2 ? 2 : 1];
      const base = spawns[hash32(this.p.id, Math.floor(now / 9)) % spawns.length].pos;
      const n = nav.nearest({ x: base.x + ((hash32(this.p.id, Math.floor(now)) % 24) - 12), y: base.y, z: base.z + ((hash32(Math.floor(now), this.p.id) % 40) - 20) }, 8, true);
      this.wanderGoal = n >= 0 ? nav.pos(n) : base;
      this.holdLook = now + 9;
    }
    return { pos: this.wanderGoal, walk: false };
  }

  private maybeBuy() {
    const sim = this.sim;
    if (sim.modeId === 'zombie' || sim.modeId === 'curfew' || sim.modeId === 'shift' || isFragMode(sim.modeId) || (sim.modeId === 'practice' && sim.map.mode === 'training')) return;
    const mode = sim.mode as unknown as BombMode;
    if (mode.phase !== 'freeze' || this.boughtRound === mode.round) return;
    this.boughtRound = mode.round;
    this.buy(mode);
  }

  /**
   * Einkauf nach der gemeinsamen Entscheidung (BombMode.buyPlan): voll, was geht, Pistolenrunde oder sparen.
   * Granaten nach Aufgabe im Team, damit Rauch und Blendgranaten für einen gemeinsamen Angriff da sind.
   */
  private buy(mode: BombMode) {
    const sim = this.sim,
      p = this.p;
    const team = p.team as 1 | 2;
    const plan = mode.buyPlan?.[team] ?? 'full';
    const rifle = team === 1 ? 'ak' : 'm4';
    const cost = WEAPON_BY_ID[rifle].price;
    const mates = [...sim.players.values()].filter((o) => o.team === team && o.bot).sort((a, b) => a.id - b.id);
    // Aufgaben wechseln von Runde zu Runde
    const role = (Math.max(0, mates.indexOf(p)) + (hash32(sim.seed, mode.round, 401) >>> 9)) % UTILITY[team].length;
    /** kauft, solange danach noch `keep` übrig bleibt */
    const get = (item: string, price: number, keep = 0) => p.money - price >= keep && sim.buy(p.id, item);
    const nades = (keep: number) => {
      for (const g of UTILITY[team][role]) get(g, WEAPON_BY_ID[g].price, keep);
    };
    if (plan === 'pistol') {
      // zwei stärkere Pistolen bzw. Granaten, der Rest geht mit Weste voran; ein Verteidiger nimmt das Entschärfer-Set
      if (role === 0) (hash32(sim.seed, p.id, 77) >>> 9) % 2 ? get('merlin', 300) && get('smoke', 300) : get('vector45', 500);
      else if (role === 1) get('smoke', 300);
      if (role === 1 && team === 2) get('defuser', 400);
      else if (role > 1) get('kevlar', 650);
      get('flash', 200);
      return;
    }
    if (plan === 'save') {
      // nur ausgeben, was nächste Runde nicht für Gewehr und Weste fehlt
      const keep = Math.max(0, cost + 1000 - mode.lossBonus(team));
      if (p.gun.slots[1]) p.armor < 50 && get('kevlar', 650, keep);
      else get('harrier', 700, keep) || get('vector45', 500, keep) || get('merlin', 300, keep);
      get('flash', 200, keep);
      return;
    }
    if (!p.gun.slots[1]) {
      const kit = p.armor >= 50 ? 0 : 650;
      if (this.skill > 0.6 && plan === 'full' && (hash32(sim.seed, p.id, mode.round) >>> 9) % 8 === 0 && p.money >= 4750 + kit) sim.buy(p.id, 'awm');
      // einer hält mit dem Maschinengewehr einen Weg zu, wenn Geld übrig ist
      else if (plan === 'full' && team === 2 && (hash32(sim.seed, p.id, mode.round, 3) >>> 9) % 10 === 0 && p.money >= WEAPON_BY_ID.bastion.price + kit + 1000) sim.buy(p.id, 'bastion');
      else if (p.money >= cost + kit) sim.buy(p.id, rifle);
      else {
        const pick = hash32(sim.seed, p.id, mode.round) >>> 9;
        const guns = [...(pick % 3 === 1 ? ['hornet'] : []), ...(pick % 2 ? ['falcon'] : []), 'mako', 'wasp', 'breacher'];
        const g = guns.find((id) => p.money >= WEAPON_BY_ID[id].price + kit);
        if (g) sim.buy(p.id, g);
        else get('vector45', 500) || get('merlin', 300);
      }
    }
    if (p.armor < 50) get('helmet', 1000) || get('kevlar', 650);
    else if (!p.helmet) get('helmet', 350);
    if (team === 2 && !p.defuser) get('defuser', 400);
    nades(plan === 'force' ? 0 : Math.min(300, p.money));
  }

  /** Kurz vor Rundenbeginn: Wer viel Geld hat, kauft einem Mitspieler ohne Gewehr eins und wirft es ihm hin */
  private maybeGift(now: number) {
    const sim = this.sim,
      p = this.p;
    if (!(sim.mode instanceof BombMode) || !sim.drops) return;
    const mode = sim.mode,
      team = p.team as 1 | 2;
    if (mode.phase !== 'freeze' || mode.phaseEnd - now > 2.5 || this.giftRound === mode.round || mode.buyPlan[team] !== 'full') return;
    this.giftRound = mode.round;
    const rifle = team === 1 ? 'ak' : 'm4';
    const price = WEAPON_BY_ID[rifle].price;
    const all = [...sim.players.values()].filter((o) => o.team === team && o.alive);
    const long = (o: SimPlayer) => !!o.gun.slots[1];
    const rich = all.filter((o) => o.bot && long(o) && o.money >= price + 1000).sort((a, b) => b.money - a.money || a.id - b.id);
    const poor = all.filter((o) => !long(o) && o.money < price).sort((a, b) => +a.bot - +b.bot || a.money - b.money || a.id - b.id);
    const to = poor[rich.indexOf(p)];
    if (!to || Math.hypot(to.move.pos.x - p.move.pos.x, to.move.pos.z - p.move.pos.z) > 14) return;
    this.aimYaw = p.yaw = anglesFromDir({ x: to.move.pos.x - p.move.pos.x, y: 0, z: to.move.pos.z - p.move.pos.z }).yaw;
    if (sim.buy(p.id, `>${rifle}`)) sim.radio.say(p, 'gift');
  }

  /** Waffe am Boden, die dieser Bot brauchen kann: hingehen. Ohne eigene genügt Darüberlaufen, sonst tauscht `swap` */
  private lootGoal(now: number): Vec3 | null {
    const { sim, p } = this,
      { mode } = sim;
    if (!(mode instanceof BombMode) || !sim.drops || p.team === 0 || p.action) return null;
    if (now < this.lootAt) return this.loot && sim.drops.list.includes(this.loot) ? this.loot.pos : null;
    this.lootAt = now + 0.5;
    const over = mode.phase === 'roundend',
      own = !!p.gun.slots[1];
    let reach: number = over ? LOOT.over : own ? LOOT.better : LOOT.none;
    if (p.hasBomb && !over) reach = LOOT.carrier;
    if (mode.phase === 'planted' && own) reach = LOOT.planted;
    // Mit Gewehr in der Hand hat der Tausch Zeit, bis es ruhig ist
    const busy = own && !over && (mode.phase === 'freeze' || (!!this.lastKnown && now - this.lastKnownAt < LOOT.quiet));
    const next = busy ? null : pickLoot(p, sim.drops.list, sim.players.values(), reach, DROPS.ownDelay, this.lootSkip, (at) => sim.world.lineOfSight(sim.eyePos(p), at));
    if (next !== this.loot) this.swapSince = 0;
    this.loot = next;
    return next?.pos ?? null;
  }

  /** Steht vor der Waffe und hat selbst eine: hinsehen und die Benutzen-Taste drücken, wie ein Spieler auch */
  private swap(now: number, dt: number, cmd: UserCmd): boolean {
    const { sim, p, loot } = this;
    if (!loot || !p.gun.slots[1] || !sim.drops?.list.includes(loot)) return false;
    if (Math.hypot(loot.pos.x - p.move.pos.x, loot.pos.z - p.move.pos.z) > LOOT.grab) return false;
    const eye = sim.eyePos(p);
    this.swapSince ||= now;
    if (now - this.swapSince > LOOT.tries) {
      this.lootSkip.add(loot.id);
      this.loot = null;
      return false;
    }
    const a = anglesFromDir({ x: loot.pos.x - eye.x, y: loot.pos.y - eye.y, z: loot.pos.z - eye.z });
    this.turnTowards(a.yaw, a.pitch, dt, 1.5);
    if (!(p.lastButtons & BTN.USE) && aimedDrop(eye, this.aimYaw, this.aimPitch, sim.drops.list, sim.world) === loot) cmd.buttons |= BTN.USE;
    return true;
  }

  /** Runde nicht mehr zu retten: Abstand zur Bombe und die Waffe für die nächste Runde behalten */
  private keepsGun(mode: BombMode, d: number, left: number): boolean {
    const p = this.p,
      sim = this.sim;
    if (mode.bomb.defuser === p.id) return false;
    const w = p.gun.slots[1];
    let mates = 0,
      foes = 0;
    for (const o of sim.players.values()) if (o.alive) o.team === 2 ? mates++ : o.team === 1 && foes++;
    // Entscheidet das Team gemeinsam. Lebt noch ein Mensch, lassen ihn die Bots nicht allein
    const brave = (hash32(sim.seed, mode.round, 853) >>> 9) % 4 === 0 || [...sim.players.values()].some((o) => o.team === 2 && o.alive && !o.bot);
    // Entschärft gerade ein Mitspieler oder sind genug da: dabeibleiben
    const save = !mode.bomb.defuser && shouldSave({ left, reach: (d * 1.25) / (MOVEMENT.runSpeed * 0.9), defuse: p.defuser ? 5 : 10, mates, foes, gun: w ? WEAPON_BY_ID[w.id].price : 0, last: mode.lastBuy(2), brave });
    if (!save) return (this.saveRound = -1), false;
    if (this.saveRound !== mode.round) {
      this.saveRound = mode.round;
      sim.radio.say(p, 'keep');
    }
    return true;
  }
}
