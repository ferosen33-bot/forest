import { ECONOMY, TICK_DT } from '../../config';
import { activeHeld, activeWeapon, giveWeapon, magOf, newGunState, selectBest } from '../../gunplay';
import type { Hitbox } from '../../hitbox';
import { anglesFromDir, dirFromAngles, hash32, q2, type Vec3 } from '../../math';
import { newMoveState } from '../../movement';
import { NF, type FxKind, type Phase, type RoundInfo, type SoundId, type Team } from '../../protocol';
import { WEAPON_BY_ID, type HitRegion, type WeaponDef } from '../../weapons';
import type { ClimbPoint, RigDef } from '../../world/types';
import type { BotTarget } from '../bots';
import { Horde, ZOMBIE_TYPES, type Npc, type NpcType } from '../horde';
import {
  ARM,
  ARM_OUT,
  ARM_POINTS,
  ARM_WEAK,
  armCurve,
  armRadius,
  CELLAR_SHUT,
  drawCards,
  isBoss,
  mixFor,
  SEA_AT,
  SEA_EVAC,
  SET_AT,
  SHIFT,
  stormFor,
  tagLevel,
  TASK_GAIN,
  TIERS,
  UPGRADE_BY_ID,
  UPGRADE_INDEX,
  V,
  waveCount,
  type ArmPose,
  type CrewState,
  type Owned,
  type ShiftInfo,
  type ShiftResult,
  type StormId,
} from '../shift';
import type { Simulation } from '../Simulation';
import type { GameMode, SimPlayer } from '../types';

/** Was der Modus sich zu jedem Mitglied der Schicht merkt */
interface Crew {
  up: Owned;
  state: CrewState;
  /** Liegt noch bis (Simulationszeit), danach erst wieder in der Pause */
  until: number;
  at: Vec3;
  offer: string[];
  pick: number;
  vote: -1 | 0 | 1;
  ready: boolean;
  /** Treffer insgesamt, Treffer für den Kettenblitz (je Schuss einer) */
  hits: number;
  volleys: number;
  volleyTick: number;
  hurtAt: number;
  shockAt: number;
  stormAt: number;
  droneAt: number;
  nextWind: boolean;
  /** benutzte Schränke dieser Welle (Bitmaske) */
  used: number;
  act: { k: 1 | 2; id: number; t: number } | null;
  /** Bruchteile von Leben aus Heilung */
  heal: number;
  drownAt: number;
  thinkAt: number;
  kills: number;
  damage: number;
  raised: number;
  downs: number;
  saved: boolean;
}
/** Zustand eines Zombies, den nur dieser Modus kennt */
interface Mind {
  climb: { from: Vec3; to: Vec3; t: number } | null;
  burnUntil: number;
  burnNext: number;
  burnBy: number;
  slow: number;
  slowUntil: number;
  /** Berster: zündet um · Speier: nächster Wurf */
  fuse: number;
  spitAt: number;
  /** seit wann ohne Weg */
  lost: number;
  at: Vec3;
}
interface Arm extends ArmPose {
  site: number;
  id: number;
  since: number;
  dur: number;
  hp: number;
  slams: number;
  deck: number;
  struck: boolean;
}
interface Blast {
  at: Vec3;
  r: number;
  dmg: number;
  by: number;
  t: number;
  /** trifft auch Spieler mit so viel Schaden */
  hurts?: number;
  fire?: boolean;
  kind: FxKind;
}
type Goal = { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number }; board?: boolean };

const ARM_ID = 50000;
/** Meldet die Nummern der Bots, Fangarme und Zombies auseinander: NPC-Ziele beginnen bei 100000 (sim/horde.ts) */
const TARGET = 100000;
const flat = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.z - b.z);
const inside = (a: Vec3, b: Vec3, r: number, dy = 1.6) => flat(a, b) < r && Math.abs(a.y - b.y) < dy;
/** Kaufliste der Bots, bestes zuerst */
const BOT_BUYS = ['ak', 'falcon', 'tempest', 'mako', 'wasp', 'breacher'];

/** LETZTE SCHICHT: vier Leute, zehn Wellen, eine sinkende Bohrinsel. Zahlen und Texte stehen in sim/shift.ts. */
export class ShiftMode implements GameMode {
  readonly id = 'shift' as const;
  readonly allWeapons = true;
  readonly torch = true;
  finished = false;
  phase: Phase = 'live';
  st: ShiftInfo['st'] = 'prep';
  wave = 0;
  tier: number;
  storm: StormId | null = null;
  /** Meeresspiegel jetzt; das Ziel kommt aus der Welle, die Lenzpumpe zieht etwas ab */
  sea: number = SEA_AT[0];
  private pumped = 0;
  private readonly rig: RigDef;
  readonly horde: Horde;
  readonly crew = new Map<number, Crew>();
  private readonly minds = new Map<number, Mind>();
  private stageEnd = 0;
  private stageAt = 0;
  private queue = 0;
  total = 0;
  private spawnAt = 0;
  private field: Float32Array | null = null;
  private fieldAt = -9;
  private threat: Float32Array | null = null;
  private threatAt = -9;
  private nextStorm: StormId = 'rush';
  private danger = false;
  private bonusCard = false;
  private shut = false;
  private readonly cellarNodes: number[];
  private boss: Npc | null = null;
  private bossAct: { k: 'charge' | 'slam'; t: number; run: boolean; yaw: number; hit: Set<number> } | null = null;
  private bossReady = { charge: 0, slam: 0 };
  private bossStuck = 0;
  arms: Arm[] = [];
  private armPool = 0;
  private armPoolMax = 1;
  private armAt = 0;
  private globs: { id: number; pos: Vec3; vel: Vec3 }[] = [];
  private pools: { id: number; pos: Vec3; until: number; next: number }[] = [];
  private bolts: { at: Vec3; t: number }[] = [];
  private boltAt = 0;
  private blasts: Blast[] = [];
  private entId = 1;
  private task: { i: number; until: number; t: number } | null = null;
  private taskAt = 0;
  private lastTask = -1;
  private fence = 0;
  private evacBonus = 0;
  private boardedAt = 0;
  private startedAt = 0;
  private lullAt = 0;
  private tally = { bosses: 0, storms: 0, tasks: 0 };
  result: ShiftResult | null = null;

  constructor(private readonly sim: Simulation) {
    const { rig } = sim.map;
    if (!rig) throw new Error(`Karte ${sim.map.id} hat keine Bohrinsel (MapDef.rig)`);
    this.rig = rig;
    this.tier = Math.max(0, Math.min(TIERS.length - 1, Math.floor(sim.opts.tier ?? 0)));
    this.horde = new Horde(sim, (p) => (p.bot ? SHIFT.bot : 1));
    this.cellarNodes = [];
  }

  start() {
    const { sim } = this;
    for (let n = 0; n < sim.nav.size; n++) if (sim.nav.ys[n] < -3.7) this.cellarNodes.push(n);
    this.horde.install();
    this.horde.tune = (n, by, def, region, dist, dmg) => this.tune(n, by, def, region, dist, dmg);
    this.horde.onDeath = (n, by, how) => this.fallen(n, by, how.hs);
    const hits = sim.npcHitTargets,
      strike = sim.damageNpc,
      boom = sim.npcExplosion,
      seen = sim.botNpcTargets;
    sim.npcHitTargets = (p) => (this.arms.length ? [...hits(p), ...this.armTargets()] : hits(p));
    sim.damageNpc = (id, by, def, region, dist, power, dir) => (id >= ARM_ID ? this.hitArm(id, by, def, region, dist, power, dir) : strike(id, by, def, region, dist, power, dir));
    sim.npcExplosion = (c, r, dmg, by) => {
      const n = by ? this.own(by, 'nades') : 0;
      const k = V.nades(n) * (1 + this.wave * 0.08);
      boom?.(c, r * this.reachOf(by), dmg * k, by);
      for (const a of this.arms) if (this.armNear(a, c, r)) this.drain(a, dmg * k * 0.6, by);
    };
    sim.npcBurn = (hit, _dmg, by) => {
      for (const n of this.horde.list) if (n.alive && hit(n.move.pos)) this.ignite(n, by);
    };
    sim.botNpcTargets = () => {
      const out: BotTarget[] = (seen?.() ?? []).filter((t) => t.pos.y > this.sea - 1);
      for (const a of this.arms) {
        if (a.ph === ARM.rise || a.ph === ARM.sink || a.ph === ARM.cut) continue;
        const c = this.curve(a)[Math.round(ARM_WEAK * (ARM_POINTS - 1))];
        out.push({ id: TARGET + a.id, pos: c, aimHeight: 0, headHeight: 0, npc: true });
      }
      return out;
    };
    sim.botGoal = (p) => this.botGoal(p);
    sim.decorateSnapshot = (snap) => {
      const npc = this.horde.snapshot();
      if (npc) snap.npc = npc;
      const cm = (v: number) => Math.round(v * 100);
      const now = sim.time;
      const b = this.boss,
        act = this.bossAct;
      snap.sf = {
        s: cm(this.sea),
        ...(this.globs.length ? { g: this.globs.map((g) => [g.id, q2(g.pos.x), q2(g.pos.y), q2(g.pos.z)] as [number, number, number, number]) } : null),
        ...(this.pools.length ? { p: this.pools.map((g) => [g.id, q2(g.pos.x), q2(g.pos.y), q2(g.pos.z), q2(g.until - now)] as [number, number, number, number, number]) } : null),
        ...(this.bolts.length ? { b: this.bolts.map((g) => [q2(g.at.x), q2(g.at.y), q2(g.at.z), q2(Math.max(0, g.t - now))] as [number, number, number, number]) } : null),
        ...(this.arms.length ? { a: this.arms.map((a) => [a.site, a.ph, Math.round(a.since * 64), q2(a.yaw), q2(a.len), q2(a.hp / this.armHp()), a.deck] as [number, number, number, number, number, number, number]) } : null),
        ...(b && act?.k === 'charge' && !act.run ? { c: [q2(b.move.pos.x), q2(b.move.pos.z), q2(act.yaw), q2(act.t - now)] as [number, number, number, number] } : null),
        ...(b && act?.k === 'slam' ? { k: [q2(b.move.pos.x), q2(b.move.pos.z), q2(act.t - now)] as [number, number, number] } : null),
        ...(this.st === 'evac' ? { h: q2(Math.max(0, this.stageEnd - now)) } : null),
      };
    };
    this.go('prep', SHIFT.prep);
    this.nextStorm = stormFor(sim.seed, 1, null);
    sim.events.push({ e: 'round', phase: 'live' });
    sim.msg('LETZTE SCHICHT: Die Insel sinkt. Haltet zehn Wellen durch, dann holt euch der Hubschrauber.', 'info');
  }

  private go(st: ShiftInfo['st'], seconds: number) {
    this.st = st;
    this.stageAt = this.sim.time;
    this.stageEnd = this.sim.time + seconds;
  }
  private rnd() {
    return this.sim.rng();
  }
  private own(p: SimPlayer, id: string) {
    return this.crew.get(p.id)?.up[id] ?? 0;
  }
  private set(c: Crew, tag: Parameters<typeof tagLevel>[1]) {
    return tagLevel(c.up, tag) >= SET_AT;
  }
  /** Explosionen größer durch den Satz „Sprengung“ */
  private reachOf(by: SimPlayer | null) {
    const c = by && this.crew.get(by.id);
    return c && this.set(c, 'spreng') ? 1.35 : 1;
  }
  private fx(k: FxKind, a: Vec3, b?: Vec3, r?: number, p?: number) {
    this.sim.events.push({ e: 'fx', k, a: [q2(a.x), q2(a.y), q2(a.z)], ...(b ? { b: [q2(b.x), q2(b.y), q2(b.z)] as [number, number, number] } : null), ...(r === undefined ? null : { r: q2(r) }), ...(p === undefined ? null : { p }) });
  }
  private sound(s: SoundId, at: Vec3, p?: number) {
    this.sim.events.push({ e: 'snd', s, x: q2(at.x), y: q2(at.y), z: q2(at.z), ...(p === undefined ? null : { p }) });
  }
  /** Leben eines Gegners: Welle, Schichtstufe, Zahl der Leute */
  private scale() {
    const n = this.crew.size;
    return (SHIFT.hp[0] + SHIFT.hp[1] * this.wave) * TIERS[this.tier].hp * (0.7 + 0.075 * n);
  }
  private bossScale() {
    let humans = 0;
    for (const p of this.sim.players.values()) if (!p.bot) humans++;
    return TIERS[this.tier].hp * (0.62 + 0.38 * Math.max(1, humans));
  }

  // ---------------------------------------------------------------- Mannschaft

  onJoin(p: SimPlayer) {
    p.team = 1;
    p.money = SHIFT.money.start;
    const c: Crew = {
      up: {},
      state: 0,
      until: 0,
      at: { x: 0, y: 0, z: 0 },
      offer: [],
      pick: -1,
      vote: -1,
      ready: false,
      hits: 0,
      volleys: 0,
      volleyTick: -1,
      hurtAt: -9,
      shockAt: 0,
      stormAt: 0,
      droneAt: 0,
      nextWind: true,
      used: 0,
      act: null,
      heal: 0,
      drownAt: 0,
      thinkAt: 0,
      kills: 0,
      damage: 0,
      raised: 0,
      downs: 0,
      saved: false,
    };
    this.crew.set(p.id, c);
    if (this.st === 'prep' || this.st === 'rest') this.deal(p, c, 'calm', 3);
    this.sim.spawnPlayer(p);
    if (p.alive) this.gear(p, c);
  }
  private gear(p: SimPlayer, c: Crew) {
    p.gun = newGunState();
    giveWeapon(p.gun, 'knife');
    giveWeapon(p.gun, 'p9');
    p.gun.slots[2]!.reserve *= 2;
    p.gun.grenades.push('frag');
    p.armor = 50;
    selectBest(p.gun);
    this.fit(p, c);
  }
  onLeave(p: SimPlayer) {
    this.crew.delete(p.id);
  }
  /** Neuer Mensch auf dem Platz eines Bots: Waffen, Geld und Verbesserungen bleiben. Vor der ersten Welle fängt er frisch an. */
  onSeat(p: SimPlayer, who: 'new' | 'back' | 'bot') {
    const c = this.crew.get(p.id);
    if (!c) return;
    c.act = null;
    this.goals.delete(p.id);
    if (who === 'bot') {
      c.thinkAt = this.sim.time + 1;
      return;
    }
    if (who === 'back') return;
    this.horde.dealt.delete(p.id);
    c.kills = c.raised = c.downs = 0;
    c.vote = -1;
    c.ready = false;
    if (this.st === 'prep') {
      p.maxHp = 100;
      this.onJoin(p);
    } else if (c.pick < 0 && c.offer.length) this.sound('beep', p.move.pos, p.id);
  }

  /** Verbesserungen auf Waffe, Leben und Tempo übertragen */
  private fit(p: SimPlayer, c: Crew) {
    const u = (id: string) => c.up[id] ?? 0;
    const max = 100 + V.hide(u('hide'));
    if (max > p.maxHp && p.alive) p.hp += max - p.maxHp;
    p.maxHp = max;
    p.gun.mod = { reload: V.reload(u('reload')), interval: V.rate(u('rate')), mag: V.mag(u('mag')) };
  }

  private deal(p: SimPlayer, c: Crew, kind: 'calm' | 'danger' | 'boss', n: number) {
    c.offer = drawCards(() => this.rnd(), c.up, kind, n);
    c.pick = -1;
    c.ready = false;
    c.thinkAt = this.sim.time + 2 + this.rnd() * 5;
    if (!c.offer.length) c.ready = true;
    if (!p.bot) this.sound('beep', p.move.pos, p.id);
  }
  /** Karte i aus der eigenen Auswahl nehmen */
  /** Wunsch eines Spielers, ungeprüft aus dem Netz */
  wish(pid: number, raw: unknown): boolean {
    const w = raw as { pick?: unknown; vote?: unknown; ready?: unknown } | null | undefined;
    if (typeof w?.pick === 'number') return this.choose(pid, w.pick);
    if (typeof w?.vote === 'number') return this.ballot(pid, w.vote);
    return w?.ready === true && this.setReady(pid);
  }
  choose(pid: number, i: number): boolean {
    const p = this.sim.players.get(pid),
      c = this.crew.get(pid);
    if (!p || !c || c.pick >= 0 || !Number.isInteger(i) || i < 0 || i >= c.offer.length) return false;
    const u = UPGRADE_BY_ID[c.offer[i]];
    c.pick = i;
    c.up[u.id] = Math.min(u.max, (c.up[u.id] ?? 0) + 1);
    this.fit(p, c);
    if (u.id === 'nades') this.arm(p, 1);
    if (u.id === 'vest') p.armor = Math.min(100, p.armor + V.vest(1));
    this.fx('up', p.move.pos, undefined, u.rarity, pid);
    return true;
  }
  /** Stimme für die nächste Welle: 0 = ruhige See, 1 = Sturmwarnung */
  ballot(pid: number, v: number): boolean {
    const c = this.crew.get(pid);
    if (!c || this.st !== 'rest' || !this.canVote() || (v !== 0 && v !== 1)) return false;
    c.vote = v;
    return true;
  }
  setReady(pid: number): boolean {
    const c = this.crew.get(pid);
    if (!c || (this.st !== 'rest' && this.st !== 'prep') || (c.offer.length > 0 && c.pick < 0)) return false;
    c.ready = !c.ready;
    return true;
  }
  /** Vor einer Boss-Welle gibt es nichts zu wählen */
  private canVote() {
    return this.st === 'rest' && this.wave >= 1 && this.wave < SHIFT.waves && !isBoss(this.wave + 1);
  }
  private votes(): [number, number] {
    const n: [number, number] = [0, 0];
    for (const [id, c] of this.crew) if (c.vote >= 0 && !this.sim.players.get(id)?.bot) n[c.vote as 0 | 1]++;
    return n;
  }

  private *living(): Iterable<SimPlayer> {
    for (const p of this.sim.players.values()) if (p.alive && this.crew.get(p.id)?.state === 0) yield p;
  }
  /** Die Tasche auffüllen: Granaten, falls Platz ist */
  private arm(p: SimPlayer, n: number) {
    for (let i = 0; i < n; i++) if (p.gun.grenades.filter((g) => g === 'frag').length < 3) p.gun.grenades.push('frag');
  }
  private reload(p: SimPlayer, share: number) {
    for (const s of [1, 2] as const) {
      const h = p.gun.slots[s],
        d = h && WEAPON_BY_ID[h.id];
      if (h && d) h.reserve = Math.min(d.reserve * 2, Math.max(h.reserve, Math.round(h.reserve + d.reserve * 2 * share)));
    }
  }

  /** Schaden an einem Spieler (Horde, Säure, Blitz …). Die Weste fängt die Hälfte ab. */
  private hurt(p: SimPlayer, dmg: number, by: Npc | null, weapon = 'zombie') {
    const c = this.crew.get(p.id);
    if (!c || !p.alive || c.state !== 0 || this.sim.time < p.protectUntil) return;
    const d = dmg * TIERS[this.tier].damage * (c.act?.k === 1 ? SHIFT.revive.calm : 1);
    const vest = Math.min(p.armor, d * 0.5);
    c.hurtAt = this.sim.time;
    if (by && c.up.fence) {
      this.zap(p, { x: p.move.pos.x, y: p.move.pos.y + 1, z: p.move.pos.z }, by, 90 * (1 + this.wave * 0.12));
      by.stunUntil = Math.max(by.stunUntil, this.sim.time + 0.9);
    }
    this.sim.applyDamage(p, d - vest, vest, null, weapon, 'chest', false);
    if (p.alive && c.up.shock && p.hp < V.shock.below && this.sim.time >= c.shockAt) {
      c.shockAt = this.sim.time + V.shock.every;
      this.shockwave(p);
    }
  }
  private shockwave(p: SimPlayer) {
    const r = V.shock.r * this.reachOf(p);
    this.fx('ring', p.move.pos, undefined, r, p.id);
    for (const n of this.horde.list) {
      if (!n.alive || !inside(n.move.pos, p.move.pos, r, 2.5)) continue;
      const d = Math.max(0.5, flat(n.move.pos, p.move.pos));
      if (n.type !== 5) {
        n.move.vel.x += ((n.move.pos.x - p.move.pos.x) / d) * 11;
        n.move.vel.z += ((n.move.pos.z - p.move.pos.z) / d) * 11;
        n.move.vel.y = 3.4;
        n.move.onGround = false;
      }
      n.stunUntil = Math.max(n.stunUntil, this.sim.time + 1.6);
      this.wound(n, 60 * (1 + this.wave * 0.12), p, 'frag');
    }
  }

  onKill(_k: SimPlayer | null, v: SimPlayer, weapon: string) {
    const c = this.crew.get(v.id);
    if (!c || weapon === 'disconnect') return;
    const wind = !!c.up.again && c.nextWind;
    c.state = 1;
    c.at = { ...v.move.pos };
    c.act = null;
    c.downs++;
    c.until = this.sim.time + (wind ? 1.7 : SHIFT.revive.bleed);
    if (wind) this.sim.msg(`${v.name} schnappt nach Luft …`, 'info');
    else this.sim.msg(`${v.name} liegt am Boden${this.st === 'wave' || this.st === 'boss' ? ' – hilf auf (E)' : ''}`, 'warn');
  }
  private raise(p: SimPlayer, c: Crew, hp: number, at: Vec3 = c.at) {
    const n = this.sim.nav.nearest(at, 3, true);
    const pos = n >= 0 && flat(this.sim.nav.pos(n), at) > 1.2 ? this.sim.nav.pos(n) : at;
    this.sim.spawnPlayer(p, { pos: { ...pos }, yaw: p.yaw }, true);
    if (!p.alive) return;
    p.hp = Math.min(p.maxHp, hp);
    p.protectUntil = this.sim.time + 1.6;
    c.state = 0;
    c.heal = 0;
    this.fit(p, c);
    this.fx('up', p.move.pos, undefined, 0, p.id);
  }

  private tendCrew(dt: number, now: number) {
    let up = 0;
    for (const p of this.sim.players.values()) {
      const c = this.crew.get(p.id);
      if (!c) continue;
      if (c.state === 1 && now >= c.until) {
        if (c.up.again && c.nextWind) {
          c.nextWind = false;
          this.raise(p, c, p.maxHp * 0.6);
          this.shockwave(p);
        } else {
          c.state = 2;
          this.sim.msg(`${p.name} ist raus bis zur Pause`, 'warn');
        }
      }
      if (c.state === 0 || (c.state === 1 && c.up.again && c.nextWind)) up++;
      if (c.state !== 0 || !p.alive) continue;
      this.wade(p, c, now);
      if (!p.alive) continue;
      // Heilung
      let rate = this.set(c, 'leben') ? 2 : 0;
      if (now - c.hurtAt > 4) rate += V.regen(c.up.regen ?? 0);
      if (rate && p.hp < p.maxHp) {
        c.heal += rate * dt;
        if (c.heal >= 1) {
          const n = Math.floor(c.heal);
          c.heal -= n;
          p.hp = Math.min(p.maxHp, p.hp + n);
        }
      }
      if (this.st === 'wave' || this.st === 'boss' || this.st === 'evac') this.gadgets(p, c, now);
    }
    if (!up && this.st !== 'end' && this.crew.size) this.end(false);
  }

  /** Drohne und Sturmrufer */
  private gadgets(p: SimPlayer, c: Crew, now: number) {
    if (c.up.drone && now >= c.droneAt) {
      c.droneAt = now + V.drone.every;
      const from = { x: p.move.pos.x, y: p.move.pos.y + 2.5, z: p.move.pos.z };
      const n = this.closest(from, V.drone.range, (m) => this.sim.world.lineOfSight(from, this.heart(m)));
      if (n) {
        this.fx('buddy', from, this.heart(n), undefined, p.id);
        this.wound(n, V.drone.dmg * (1 + this.wave * 0.12), p, 'p9');
      }
    }
    if (c.up.storm && now >= c.stormAt) {
      c.stormAt = now + V.storm.every;
      let best: Npc | null = null;
      for (const n of this.horde.list) if (n.alive && !this.mind(n).climb && flat(n.move.pos, p.move.pos) < V.storm.range && this.open(n.move.pos) && (!best || n.hp > best.hp)) best = n;
      if (best) {
        this.fx('bolt', best.move.pos, undefined, 1.5, p.id);
        this.wound(best, V.storm.dmg * (1 + this.wave * 0.08), p, 'p9');
        if (this.set(c, 'strom') && best.type !== 5) best.stunUntil = Math.max(best.stunUntil, now + 0.8);
      } else c.stormAt = now + 0.5;
    }
  }

  private wade(p: SimPlayer, c: Crew, now: number) {
    const legs = 1 + V.legs(c.up.legs ?? 0) + (this.set(c, 'geraet') ? 0.08 : 0);
    const depth = this.sea - p.move.pos.y,
      W = SHIFT.wade;
    const wet = depth > W.from ? Math.min(1, (depth - W.from) / 0.9) * W.slow * (c.up.legs ? 0.5 : 1) : 0;
    p.speedBonus = Math.round(legs * (1 - wet) * 100) / 100;
    if (depth > 2.4 || (depth > 1.2 && !p.move.onGround && p.move.pos.y < -5.5)) {
      // Über Bord: Eine Welle wirft einen an der nächsten Stelle zurück an Deck
      this.fx('splash', p.move.pos, undefined, 1.6);
      const spot = this.rig.climbs.filter((q) => q.deck === 1).sort((a, b) => flat(a.pos, p.move.pos) - flat(b.pos, p.move.pos))[0];
      p.move = newMoveState({ ...spot.pos });
      p.spawnCount = (p.spawnCount ?? 0) + 1;
      p.spawnAim = { yaw: spot.yaw, pitch: 0 };
      p.yaw = spot.yaw;
      this.sim.msg(`${p.name} ging über Bord`, 'warn');
      this.hurt(p, SHIFT.overboard / TIERS[this.tier].damage, null, 'fall');
      return;
    }
    if (depth > W.drown && now >= c.drownAt) {
      c.drownAt = now + 1;
      this.hurt(p, W.damage, null, 'fall');
    }
  }

  // ---------------------------------------------------------------- Handgriffe (E)

  onUse(p: SimPlayer, holding: boolean, pressed = 0) {
    const c = this.crew.get(p.id);
    if (!c || c.state !== 0) return;
    if (!holding) {
      c.act = null;
      return;
    }
    if (!c.act) {
      if (!pressed && !p.bot) return;
      const near = this.nearFor(p, c);
      if (near === undefined) return;
      if (near >= 200) c.act = { k: 1, id: near - 200, t: 0 };
      else if (near === 100) c.act = { k: 2, id: this.task!.i, t: 0 };
      else return this.openLocker(p, c, near);
    }
    const a = c.act;
    if (!a) return;
    if (a.k === 1) {
      const q = this.sim.players.get(a.id),
        d = this.crew.get(a.id);
      if (!q || !d || d.state !== 1 || !inside(d.at, p.move.pos, SHIFT.revive.reach + 0.4)) return void (c.act = null);
      a.t += TICK_DT;
      // Wer aufgeholfen bekommt, verblutet so lange nicht
      d.until += TICK_DT;
      if (a.t >= SHIFT.revive.time) {
        c.act = null;
        c.raised++;
        this.pay(p, 150);
        this.raise(q, d, SHIFT.revive.hp);
        this.sim.msg(`${p.name} hat ${q.name} aufgeholfen`, 'info');
      }
      return;
    }
    const t = this.task;
    if (!t || t.i !== a.id || !inside(this.rig.tasks[t.i].pos, p.move.pos, SHIFT.reach + 0.4)) return void (c.act = null);
    t.t += TICK_DT;
    a.t = t.t;
    if (t.t >= SHIFT.task.time) {
      c.act = null;
      this.taskDone(p);
    }
  }
  /** Was E hier täte: 200 + Spieler (aufhelfen), 100 (Einsatz), Nummer des Schranks */
  private nearFor(p: SimPlayer, c: Crew): number | undefined {
    let best: number | undefined,
      bd: number = SHIFT.revive.reach;
    for (const [id, d] of this.crew) {
      if (d.state !== 1 || id === p.id || !inside(d.at, p.move.pos, bd)) continue;
      bd = flat(d.at, p.move.pos);
      best = 200 + id;
    }
    if (best !== undefined) return best;
    if (this.task && inside(this.rig.tasks[this.task.i].pos, p.move.pos, SHIFT.reach)) return 100;
    const i = this.rig.lockers.findIndex((l, k) => !(c.used & (1 << k)) && inside(l.pos, p.move.pos, SHIFT.reach));
    return i >= 0 ? i : undefined;
  }
  private openLocker(p: SimPlayer, c: Crew, i: number) {
    const l = this.rig.lockers[i];
    if (l.kind === 'med') {
      if (p.hp >= p.maxHp) return;
      p.hp = Math.min(p.maxHp, p.hp + 60);
    } else this.reload(p, 1);
    c.used |= 1 << i;
    this.sound(l.kind === 'med' ? 'defuse' : 'reload', l.pos, p.id);
  }
  onReload(p: SimPlayer) {
    const c = this.crew.get(p.id);
    if (!c?.up.phoenix) return;
    const r = 5.5 * this.reachOf(p);
    this.fx('flare', p.move.pos, undefined, r, p.id);
    for (const n of this.horde.list) if (n.alive && inside(n.move.pos, p.move.pos, r, 2)) this.ignite(n, p), this.wound(n, 40 * (1 + this.wave * 0.12), p, 'fire');
  }
  pierce(p: SimPlayer) {
    return V.pierce(this.own(p, 'pierce'));
  }

  // ---------------------------------------------------------------- Treffer an der Horde

  private mind(n: Npc): Mind {
    let m = this.minds.get(n.id);
    if (!m) this.minds.set(n.id, (m = { climb: null, burnUntil: 0, burnNext: 0, burnBy: 0, slow: 0, slowUntil: 0, fuse: 0, spitAt: 0, lost: 0, at: { ...n.move.pos } }));
    return m;
  }
  private heart(n: Npc): Vec3 {
    return { x: n.move.pos.x, y: n.move.pos.y + 1.15 * ZOMBIE_TYPES[n.type].scale, z: n.move.pos.z };
  }
  private closest(at: Vec3, r: number, ok: (n: Npc) => boolean = () => true): Npc | null {
    let best: Npc | null = null,
      bd = r;
    for (const n of this.horde.list) {
      if (!n.alive) continue;
      const d = Math.hypot(n.move.pos.x - at.x, n.move.pos.y + 1 - at.y, n.move.pos.z - at.z);
      if (d < bd && ok(n)) {
        bd = d;
        best = n;
      }
    }
    return best;
  }
  /** Freier Himmel über diesem Punkt? */
  private open(p: Vec3) {
    return !this.sim.world.raycast({ x: p.x, y: p.y + 2, z: p.z }, { x: 0, y: 1, z: 0 }, 30, { ignoreShootThrough: true });
  }

  /** Schaden aus einer Verbesserung (kein Treffer im engeren Sinn: löst selbst keine weiteren aus) */
  private wound(n: Npc, dmg: number, by: SimPlayer | null, weapon: string) {
    if (!n.alive) return;
    if (by) this.horde.dealt.set(by.id, (this.horde.dealt.get(by.id) ?? 0) + Math.min(dmg, Math.max(0, n.hp)));
    this.horde.hurt(n, dmg * (by?.bot ? SHIFT.bot : 1), by, false, weapon);
  }
  private ignite(n: Npc, by: SimPlayer | null) {
    const m = this.mind(n),
      now = this.sim.time;
    if (m.burnUntil <= now) m.burnNext = now + V.burn.tick;
    m.burnUntil = now + V.burn.time;
    m.burnBy = by?.id ?? 0;
  }
  private zap(p: SimPlayer, from: Vec3, n: Npc, dmg: number) {
    this.fx('zap', from, this.heart(n), undefined, p.id);
    this.wound(n, dmg, p, 'p9');
    const c = this.crew.get(p.id);
    if (c && this.set(c, 'strom') && n.type !== 5) n.stunUntil = Math.max(n.stunUntil, this.sim.time + 0.8);
  }

  private tune(n: Npc, by: SimPlayer, def: WeaponDef, region: HitRegion, dist: number, dmg: number): number {
    const c = this.crew.get(by.id);
    if (!c) return dmg;
    const now = this.sim.time,
      u = (id: string) => c.up[id] ?? 0,
      m = this.mind(n),
      bullet = def.category !== 'knife';
    let k = this.boost(c, def, region, dist);
    if (n.type === 5) k *= (region === 'head' ? 0.5 : 1) * (now < n.stunUntil ? SHIFT.brute.weak : 1);
    const out = dmg * k;
    if (!bullet) return out;
    // Treffer je Schuss zählen, nicht je Schrotkugel
    if (c.volleyTick !== this.sim.tick) {
      c.volleyTick = this.sim.tick;
      c.volleys++;
      if (u('chain') && c.volleys % V.chain(u('chain')).every === 0) {
        const z = V.chain(u('chain'));
        let from = n;
        const seen = new Set([n.id]);
        for (let i = 0; i < z.targets; i++) {
          const next = this.closest(this.heart(from), 8, (o) => !seen.has(o.id));
          if (!next) break;
          seen.add(next.id);
          this.zap(by, this.heart(from), next, z.dmg * (1 + this.wave * 0.12));
          from = next;
        }
      }
    }
    const h = activeHeld(by.gun);
    if (u('tracer') && h && h.mag <= magOf(by.gun, def) * V.tracer(u('tracer'))) this.ignite(n, by);
    if (u('numb') && n.type !== 5) {
      m.slow = V.numb(u('numb'));
      m.slowUntil = now + 1.5;
    }
    if (u('ricochet')) {
      let from = n;
      const seen = new Set([n.id]),
        { jumps, share } = V.ricochet(u('ricochet'));
      for (let i = 0; i < jumps; i++) {
        const next = this.closest(this.heart(from), 7, (o) => !seen.has(o.id));
        if (!next) break;
        seen.add(next.id);
        this.fx('ric', this.heart(from), this.heart(next), undefined, by.id);
        this.wound(next, out * share, by, def.id);
        from = next;
      }
    }
    if (u('execute') && n.type !== 5 && n.hp - out < n.maxHp * V.execute(u('execute'))) return Math.max(out, n.hp + 1);
    return out;
  }
  /** Faktor aus Verbesserungen für einen Treffer mit dieser Waffe */
  private boost(c: Crew, def: WeaponDef, region: HitRegion, dist: number) {
    if (def.category === 'knife') return 1 + this.wave * 0.2;
    const u = (id: string) => c.up[id] ?? 0;
    let k = 1;
    if (region === 'head') k += V.crit(u('crit'));
    if (dist < 7) k += V.close(u('close'));
    if (dist > 14) k += V.far(u('far'));
    if (this.set(c, 'kugel')) k += 0.2;
    if (u('double') && ++c.hits % 4 === 0) k *= V.double;
    return k;
  }

  /** Ein Zombie ist tot */
  private fallen(n: Npc, by: SimPlayer | null, hs: boolean) {
    const c = by && this.crew.get(by.id),
      m = this.minds.get(n.id),
      now = this.sim.time,
      at = { x: n.move.pos.x, y: n.move.pos.y + 0.9, z: n.move.pos.z };
    if (by && c) {
      c.kills++;
      by.stats.kills++;
      if (hs) by.stats.hs++;
      const u = (id: string) => c.up[id] ?? 0,
        w = 1 + this.wave * 0.12;
      if (u('money')) this.pay(by, 50 * V.money(u('money')));
      if (u('leech') && by.alive) by.hp = Math.min(by.maxHp, by.hp + V.leech(u('leech')));
      const h = activeHeld(by.gun);
      if (u('refund') && h && h.mag > 0) h.mag = Math.min(magOf(by.gun, activeWeapon(by.gun)), h.mag + V.refund(u('refund')));
      if (hs && u('boom')) this.blasts.push({ at, r: V.boom(u('boom')).r * this.reachOf(by), dmg: V.boom(u('boom')).dmg * w, by: by.id, t: now + 0.05, kind: 'blast' });
      if (u('spark') && this.rnd() < V.spark) this.blasts.push({ at, r: 3.4 * this.reachOf(by), dmg: 110 * w, by: by.id, t: now + 0.12, kind: 'blast' });
      if (u('oil') && m && m.burnUntil > now) this.blasts.push({ at, r: 3.2 * this.reachOf(by), dmg: 55 * w, by: by.id, t: now + 0.1, kind: 'flare', fire: true });
    }
    if (n.type === 4 && !(m && m.climb)) this.burst(n, by);
    if (n === this.boss) {
      this.boss = null;
      this.bossAct = null;
      this.tally.bosses++;
      this.sim.msg('Der Vorarbeiter ist gefallen!', 'round');
      this.fx('roar', at, undefined, 1);
      for (const [id] of this.crew) {
        const p = this.sim.players.get(id);
        if (p) this.pay(p, 1500);
      }
    }
  }
  private burst(n: Npc, by: SimPlayer | null) {
    const B = SHIFT.burster;
    this.blasts.push({ at: { x: n.move.pos.x, y: n.move.pos.y + 0.9, z: n.move.pos.z }, r: B.r, dmg: B.horde * (1 + this.wave * 0.1), by: by?.id ?? 0, t: this.sim.time + 0.12, hurts: B.player, kind: 'blast' });
  }
  private explode(now: number) {
    if (!this.blasts.length) return;
    const due = this.blasts.filter((b) => b.t <= now);
    if (!due.length) return;
    this.blasts = this.blasts.filter((b) => b.t > now);
    for (const b of due) {
      const by = this.sim.players.get(b.by) ?? null;
      this.fx(b.kind, b.at, undefined, b.r);
      this.sim.noise(b.at, 40, by);
      for (const n of this.horde.list) {
        if (!n.alive) continue;
        const d = Math.hypot(n.move.pos.x - b.at.x, n.move.pos.y + 0.9 - b.at.y, n.move.pos.z - b.at.z);
        if (d >= b.r) continue;
        if (b.fire) this.ignite(n, by);
        this.wound(n, b.dmg * (1 - 0.6 * (d / b.r)), by, 'frag');
      }
      for (const a of this.arms) if (this.armNear(a, b.at, b.r)) this.drain(a, b.dmg * 0.6, by);
      if (b.hurts) for (const p of [...this.living()]) {
        const d = Math.hypot(p.move.pos.x - b.at.x, p.move.pos.y + 0.9 - b.at.y, p.move.pos.z - b.at.z);
        if (d < b.r && this.sim.world.lineOfSight(b.at, this.sim.eyePos(p))) this.hurt(p, b.hurts * (1 - 0.7 * (d / b.r)), null, 'frag');
      }
    }
  }
  private burning(now: number) {
    for (const n of this.horde.list) {
      const m = n.alive ? this.minds.get(n.id) : undefined;
      if (!m || m.burnUntil <= now || now < m.burnNext) continue;
      m.burnNext = now + V.burn.tick;
      const by = this.sim.players.get(m.burnBy) ?? null,
        c = by && this.crew.get(by.id);
      if (c && this.set(c, 'feuer')) for (const o of this.horde.list) if (o !== n && o.alive && inside(o.move.pos, n.move.pos, 2.2) && this.mind(o).burnUntil <= now) this.ignite(o, by);
      this.wound(n, V.burn.dmg * V.hotter(c?.up.hotter ?? 0) * (1 + this.wave * 0.12) * (n.type === 5 ? 2 : 1), by, 'fire');
    }
  }
  private pay(p: SimPlayer, n: number) {
    p.money = Math.min(ECONOMY.maxMoney, Math.round(p.money + n));
  }

  // ---------------------------------------------------------------- Ablauf

  update(dt: number) {
    const now = this.sim.time;
    this.runSea(dt);
    if (this.st === 'end') {
      if (now >= this.stageEnd && !this.finished) {
        this.finished = true;
        this.phase = 'matchend';
        const winner: Team = this.result?.win ? 1 : 2;
        this.sim.events.push({ e: 'round', phase: 'matchend', winner });
        this.sim.onMatchEnd?.(winner);
      }
      return;
    }
    if (!this.startedAt) this.startedAt = now;
    this.tendCrew(dt, now);
    if ((this.st as ShiftInfo['st']) === 'end') return;
    if (this.st === 'prep' || this.st === 'rest') this.rest(now);
    else {
      this.spawner(now);
      this.taskStep(now);
      if (this.storm === 'bolts') this.thunder(now);
    }
    this.fallingBolts(now);
    this.explode(now);
    this.burning(now);
    this.runHorde(dt, now);
    this.runGlobs(dt, now);
    this.runArms(now);
    if (this.st === 'wave' && this.queue === 0 && this.horde.alive.length === 0 && now - this.stageAt > 2) this.waveDone();
    else if (this.st === 'boss' && !this.boss && this.armPool <= 0 && !this.arms.length && now - this.stageAt > 3) {
      // Der Boss ist weg: Die Begleitung geht mit ihm unter
      this.queue = 0;
      if (this.horde.alive.length === 0 || now - this.lullAt > 14) {
        for (const n of this.horde.alive) this.horde.hurt(n, 1e6, null, false, 'crush');
        this.waveDone();
      }
    } else this.lullAt = now;
    if (this.st === 'evac') this.evac(now);
  }

  private runSea(dt: number) {
    const want = this.st === 'evac' || (this.st === 'end' && this.wave >= SHIFT.waves) ? SEA_EVAC : SEA_AT[Math.min(this.wave, SEA_AT.length - 1)] - this.pumped;
    const rate = this.st === 'evac' ? 0.055 : 0.09;
    this.sea += Math.max(-rate * dt, Math.min(rate * dt, want - this.sea));
    const shut = this.sea > CELLAR_SHUT;
    if (shut === this.shut) return;
    this.shut = shut;
    for (const n of this.cellarNodes) this.sim.nav.blocked[n] = shut ? 1 : 0;
    this.fieldAt = -9;
    if (shut) {
      this.sim.msg('Das Kellerdeck steht unter Wasser', 'warn');
      for (const n of this.horde.list) if (n.alive && n.move.pos.y < -3.7) this.retire(n);
    }
  }

  private rest(now: number) {
    const waiting = this.st === 'prep' && this.sim.waiting > 0;
    if (waiting) this.stageEnd += TICK_DT;
    let humans = 0,
      ready = 0;
    for (const p of this.sim.players.values()) {
      const c = this.crew.get(p.id);
      if (!c) continue;
      if (p.bot) {
        if (now >= c.thinkAt) {
          if (c.pick < 0 && c.offer.length) this.choose(p.id, this.taste(c));
          this.botBuys(p);
          c.thinkAt = Infinity;
        }
        continue;
      }
      humans++;
      if (c.ready) ready++;
    }
    if (humans && ready === humans && !waiting && this.stageEnd - now > SHIFT.hurry) this.stageEnd = now + SHIFT.hurry;
    if (now < this.stageEnd) return;
    for (const [id, c] of this.crew) if (c.pick < 0 && c.offer.length) this.choose(id, this.taste(c));
    this.begin(this.wave + 1);
  }
  /** Womit ein Bot (oder wer zu lange wartet) seine Sammlung am besten ergänzt */
  private taste(c: Crew): number {
    const score = c.offer.map((id) => UPGRADE_BY_ID[id].rarity * 1.5 + tagLevel(c.up, UPGRADE_BY_ID[id].tag) * 0.6 + (c.up[id] ?? 0) * 0.4 + this.rnd() * 0.8);
    return score.indexOf(Math.max(...score));
  }
  private botBuys(p: SimPlayer) {
    if (!p.alive) return;
    const have = WEAPON_BY_ID[p.gun.slots[1]?.id ?? '']?.price ?? 0;
    const w = BOT_BUYS.find((id) => WEAPON_BY_ID[id].price <= p.money && WEAPON_BY_ID[id].price > have + 300);
    if (w) this.sim.buy(p.id, w);
    if (p.armor < 60 && p.money >= 650) this.sim.buy(p.id, 'kevlar');
  }

  begin(wave: number) {
    const now = this.sim.time;
    const v = this.votes();
    this.danger = this.canVote() && v[1] > v[0];
    this.storm = this.danger ? this.nextStorm : null;
    if (this.danger) this.tally.storms++;
    this.wave = wave;
    this.nextStorm = stormFor(this.sim.seed, wave + 1, this.storm);
    this.go(isBoss(wave) ? 'boss' : 'wave', 9999);
    this.total = this.queue = waveCount(wave, this.storm, this.tier, this.crew.size);
    this.spawnAt = now + 1.2;
    this.lullAt = now;
    this.taskAt = wave >= 2 && !isBoss(wave) ? now + SHIFT.task.after : Infinity;
    this.boltAt = now + 4;
    for (const [id, c] of this.crew) {
      c.used = 0;
      c.vote = -1;
      c.ready = false;
      c.offer = [];
      const p = this.sim.players.get(id);
      if (p?.alive && c.up.vest) p.armor = Math.min(100, p.armor + V.vest(c.up.vest));
    }
    if (wave === 5) this.callBrute();
    else if (wave === 10) this.callDeep();
  }

  private waveDone() {
    this.task = null;
    this.fence = 0;
    this.globs = [];
    this.pools = [];
    this.bolts = [];
    const boss = isBoss(this.wave);
    for (const p of this.sim.players.values()) {
      const c = this.crew.get(p.id);
      if (!c) continue;
      this.pay(p, SHIFT.money.wave[0] + SHIFT.money.wave[1] * this.wave + (this.danger ? SHIFT.money.danger : 0));
      if (c.state !== 0) this.raise(p, c, p.maxHp, c.at);
      p.hp = p.maxHp;
      this.reload(p, 0.5);
      if (c.up.nades) this.arm(p, c.up.nades);
      p.bought = [];
    }
    if (this.wave >= SHIFT.waves) return this.callHeli();
    const kind = boss ? 'boss' : this.danger ? 'danger' : 'calm',
      n = 3 + (this.danger || boss ? 1 : 0) + (this.bonusCard ? 1 : 0);
    this.bonusCard = false;
    this.storm = null;
    this.go('rest', SHIFT.rest);
    for (const [id, c] of this.crew) this.deal(this.sim.players.get(id)!, c, kind, Math.min(4, n));
  }

  private callHeli() {
    this.storm = null;
    this.danger = false;
    this.go('evac', SHIFT.evac + this.evacBonus);
    this.queue = 9999;
    this.total = 0;
    this.spawnAt = this.sim.time + 3;
    this.taskAt = Infinity;
    this.fx('roar', { x: 0, y: 0, z: 0 }, undefined, 0.6);
  }
  private onPad(p: Vec3) {
    return p.y > this.rig.pad.pos.y - 0.6 && flat(p, this.rig.pad.pos) < this.rig.pad.r;
  }
  private evac(now: number) {
    const left = this.stageEnd - now;
    const alive = [...this.living()];
    const landed = left < SHIFT.board - 4;
    const all = alive.length > 0 && landed && alive.every((p) => this.onPad(p.move.pos));
    if (!all) this.boardedAt = 0;
    else if (!this.boardedAt) this.boardedAt = now;
    if (left > 0 && !(this.boardedAt && now - this.boardedAt > 2)) return;
    let saved = 0;
    for (const p of alive) {
      if (!this.onPad(p.move.pos)) continue;
      this.crew.get(p.id)!.saved = true;
      p.protectUntil = Infinity;
      saved++;
    }
    this.end(saved > 0);
  }
  private end(win: boolean) {
    this.go('end', SHIFT.end);
    this.phase = 'roundend';
    const crew: ShiftResult['crew'] = [];
    for (const p of this.sim.players.values()) {
      const c = this.crew.get(p.id);
      if (c) crew.push([p.id, p.name, p.bot ? 1 : 0, c.kills, Math.round(this.horde.dealt.get(p.id) ?? 0), c.raised, c.downs, c.saved ? 1 : 0]);
    }
    this.result = { win, wave: this.wave, tier: this.tier, time: Math.round(this.sim.time - this.startedAt), crew, ...this.tally };
    const reason = win ? 'Die Schicht ist gerettet' : `Die Schicht ging in Welle ${Math.max(1, this.wave)} unter`;
    this.sim.events.push({ e: 'round', phase: 'roundend', winner: win ? 1 : 2, reason });
    this.sim.msg(`${reason}.`, 'info');
  }

  // ---------------------------------------------------------------- Einsätze

  private taskStep(now: number) {
    if (!this.task) {
      if (now < this.taskAt || this.queue + this.horde.alive.length < 5) return;
      const list = this.rig.tasks.map((_, i) => i).filter((i) => i !== this.lastTask && (!this.shut || this.rig.tasks[i].pos.y > -4));
      const i = list[Math.floor(this.rnd() * list.length)];
      this.task = { i, until: now + SHIFT.task.limit, t: 0 };
      this.lastTask = i;
      this.taskAt = Infinity;
      this.sound('beep', this.rig.tasks[i].pos);
      return;
    }
    if (now > this.task.until) {
      this.task = null;
      this.sim.msg('Einsatz verpasst', 'info');
    }
  }
  private taskDone(by: SimPlayer) {
    const { i } = this.task!,
      t = this.rig.tasks[i],
      now = this.sim.time;
    this.task = null;
    this.tally.tasks++;
    this.bonusCard = true;
    for (const [id] of this.crew) {
      const p = this.sim.players.get(id);
      if (p) this.pay(p, SHIFT.money.task);
    }
    this.sim.msg(`${t.done}: ${TASK_GAIN[i]}`, 'round');
    const w = 1 + this.wave * 0.12;
    if (i === 0) this.pumped = Math.min(2.4, this.pumped + 1.2);
    else if (i === 1) {
      for (const n of this.horde.list) if (n.alive) (n.stunUntil = Math.max(n.stunUntil, now + 4)), this.wound(n, 90 * w, by, 'fire');
      this.fx('ring', t.pos, undefined, 14);
    } else if (i === 2) this.evacBonus += 8;
    else if (i === 3 || i === 4) {
      const top = this.horde.alive.sort((a, b) => b.hp - a.hp).slice(0, i === 3 ? 4 : 1);
      for (const n of top) {
        this.fx('slam', n.move.pos, undefined, 2.4);
        this.wound(n, (i === 3 ? 420 : 1500) * w, by, 'crush');
      }
    } else if (i === 5) this.fence = now + 40;
    else if (i === 6)
      for (const p of this.living()) {
        this.reload(p, 1);
        this.arm(p, 1);
      }
    else if (i === 7)
      for (const [id, c] of this.crew) {
        const p = this.sim.players.get(id);
        if (!p) continue;
        if (c.state !== 0) this.raise(p, c, p.maxHp * 0.6);
        else p.hp = Math.min(p.maxHp, p.hp + 50);
      }
  }

  // ---------------------------------------------------------------- Horde

  private spawner(now: number) {
    const cap = Math.min(SHIFT.alive[2], Math.round((SHIFT.alive[0] + SHIFT.alive[1] * this.wave) * (this.storm === 'double' ? 1.4 : this.storm === 'giants' ? 0.5 : 1) * (this.st === 'boss' ? 0.55 : 1) * (0.55 + 0.1125 * this.crew.size)));
    if (this.queue <= 0 || now < this.spawnAt || this.horde.alive.length >= cap) return;
    const pack = Math.min(this.queue, cap - this.horde.alive.length, this.rnd() < 0.3 ? 3 : 1);
    this.spawnAt = now + Math.max(0.35, 0.95 - this.wave * 0.05) * (0.6 + this.rnd() * 0.8) * (this.st === 'boss' ? 2 : 1);
    const p = this.entryPoint();
    for (let i = 0; i < pack; i++) this.release(p, i);
    this.queue -= pack;
  }
  private entryPoint(): ClimbPoint | null {
    const crew = [...this.living()];
    if (!crew.length) return null;
    const who = crew[Math.floor(this.rnd() * crew.length)];
    const low = !this.shut && crew.some((p) => p.move.pos.y < -3);
    const list: { p: ClimbPoint; w: number }[] = [];
    for (const p of this.rig.climbs) {
      if (p.deck === 0 && (this.shut || (!low && this.rnd() < 0.7))) continue;
      let near = Infinity;
      for (const q of crew) near = Math.min(near, flat(q.move.pos, p.pos) + Math.abs(q.move.pos.y - p.pos.y));
      if (near < 6) continue;
      const d = flat(who.move.pos, p.pos);
      list.push({ p, w: 1 / (1 + Math.pow(Math.max(0, d - 10) / 9, 2)) });
    }
    if (this.shut) for (const s of this.rig.wells) if (this.sea < -1.2 || this.st === 'evac') list.push({ p: { pos: s.pos, yaw: s.yaw, deck: 0 }, w: 0.8 });
    let x = this.rnd() * list.reduce((a, b) => a + b.w, 0);
    for (const l of list) if ((x -= l.w) <= 0) return l.p;
    return list[0]?.p ?? this.rig.climbs[0];
  }
  /** Ein Zombie steigt an dieser Stelle über die Reling */
  private release(p: ClimbPoint | null, i: number, type?: NpcType): Npc {
    const at = p ?? this.rig.climbs[0],
      mix = mixFor(this.wave, this.storm);
    let roll = this.rnd() * 100,
      t = 0;
    while (t < 4 && roll >= mix[t]) roll -= mix[t++];
    const kind = type ?? (t as NpcType);
    const f = dirFromAngles(at.yaw, 0),
      side = { x: -f.z, z: f.x },
      off = i === 0 ? 0 : i === 1 ? 1.1 : -1.1;
    const well = this.rig.wells.some((w) => w.pos === at.pos);
    const to = { x: at.pos.x + side.x * off * (well ? 0.4 : 1), y: at.pos.y, z: at.pos.z + side.z * off * (well ? 0.4 : 1) };
    const n = this.horde.add({ pos: to, yaw: at.yaw }, kind, kind === 5 ? this.bossScale() : this.scale() * (this.storm === 'double' ? 0.6 : 1), 2);
    n.move.pos = { ...to };
    const m = this.mind(n);
    if (well) return n;
    m.climb = { from: { x: to.x - f.x * 1.5, y: to.y - SHIFT.climb.below - i * 0.5, z: to.z - f.z * 1.5 }, to, t: -i * 0.35 };
    n.climbing = true;
    n.move.pos = { ...m.climb.from };
    return n;
  }
  /** Ohne Abschuss vom Feld: kommt später an anderer Stelle wieder */
  private retire(n: Npc) {
    n.alive = false;
    n.diedAt = -9;
    if (n === this.boss) return void this.replaceBoss(n);
    this.queue++;
  }
  private replaceBoss(old: Npc) {
    const n = this.release(this.entryPoint(), 0, 5);
    n.hp = old.hp;
    n.maxHp = old.maxHp;
    this.boss = n;
    this.bossAct = null;
  }

  private runHorde(dt: number, now: number) {
    const { sim, horde } = this,
      nav = sim.nav,
      crew = [...this.living()];
    if (now - this.fieldAt > 0.4 || !this.field) {
      this.fieldAt = now;
      this.field = nav.distanceField(crew.map((p) => nav.nearest(p.move.pos, 4, true)), 160);
    }
    horde.sweep();
    if (this.minds.size > horde.list.length + 8) for (const id of this.minds.keys()) if (!horde.list.some((n) => n.id === id)) this.minds.delete(id);
    const last = this.queue === 0 && horde.alive.length <= 3;
    for (const n of [...horde.list]) {
      if (!n.alive) continue;
      const t = ZOMBIE_TYPES[n.type],
        m = this.mind(n);
      n.flags = (m.burnUntil > now ? NF.BURN : 0) | (now < n.stunUntil ? NF.STUN : 0) | (m.fuse ? NF.FUSE : 0) | (n === this.boss && this.bossAct?.k === 'charge' ? NF.CHARGE : 0);
      if (m.climb) {
        this.climb(n, m, dt, now);
        continue;
      }
      if (n.move.pos.y < Math.min(this.sea - 1, -6)) {
        this.fx('splash', n.move.pos, undefined, 1);
        if (n === this.boss) this.retire(n);
        else horde.hurt(n, 1e6, null, false, 'fall');
        continue;
      }
      n.cd -= dt;
      let target: SimPlayer | null = null,
        td = Infinity;
      for (const h of crew) {
        const d = flat(h.move.pos, n.move.pos);
        if (h.alive && d < td && Math.abs(h.move.pos.y - n.move.pos.y) < 2.5) (td = d), (target = h);
      }
      const eye = { x: n.move.pos.x, y: n.move.pos.y + 1.2, z: n.move.pos.z };
      const sees = !!target && td < 22 && (n.type === 3 || n.type === 5 || td < 6) && sim.world.lineOfSight(eye, { ...target.move.pos, y: target.move.pos.y + 1.2 });
      let goal: Vec3 | null = null;
      if (target && td < 6 && sees) goal = target.move.pos;
      else if (this.field && horde.nodeOf(n) >= 0) {
        let nx = nav.downhill(n.node, this.field);
        nx = nav.downhill(nx, this.field);
        if (nx !== n.node) goal = nav.pos(nx);
      }
      const stunned = now < n.stunUntil;
      // Ohne Weg und ohne Fortschritt: an anderer Stelle neu
      if (flat(m.at, n.move.pos) > 0.6 || stunned || (target && td < 3)) {
        m.at = { ...n.move.pos };
        m.lost = now;
      } else if (now - m.lost > (goal ? 9 : 5) && crew.length) {
        this.retire(n);
        continue;
      }
      let forward = 0,
        speed = (1 + 0.013 * this.wave) * (this.storm === 'rush' ? 1.12 : 1) * (m.slowUntil > now ? 1 - m.slow : 1) * (last ? 1.3 : 1) * (this.sea - n.move.pos.y > 0.5 ? 0.85 : 1);
      if (n === this.boss) {
        this.brute(n, target, td, sees, goal, stunned, dt, now);
        continue;
      }
      // Speier halten Abstand und werfen
      if (n.type === 3 && target && sees && td < SHIFT.spit.far && td > 3 && !stunned) {
        n.yaw = anglesFromDir({ x: target.move.pos.x - n.move.pos.x, y: 0, z: target.move.pos.z - n.move.pos.z }).yaw;
        if (now >= m.spitAt) {
          m.spitAt = now + SHIFT.spit.every * (0.8 + this.rnd() * 0.5);
          this.spit(n, target);
        }
        horde.step(n, td < SHIFT.spit.near ? -0.7 : td > 12 ? 0.6 : 0, speed);
        continue;
      }
      if (n.type === 4) {
        if (!m.fuse && target && td < SHIFT.burster.at && !stunned) m.fuse = now + SHIFT.burster.fuse;
        if (m.fuse && now >= m.fuse) {
          horde.hurt(n, 1e6, null, false, 'frag');
          continue;
        }
        if (m.fuse) speed *= 0.4;
      }
      if (goal && !stunned) {
        n.yaw = anglesFromDir({ x: goal.x - n.move.pos.x, y: 0, z: goal.z - n.move.pos.z }).yaw;
        forward = flat(goal, n.move.pos) > 0.6 ? 1 : 0;
      }
      if (target && td < 1.5 && n.cd <= 0 && !stunned && n.type !== 4) {
        horde.swing(n);
        forward = 0;
        this.hurt(target, t.damage * SHIFT.damage * (1 + 0.035 * this.wave), n);
      }
      horde.step(n, forward, speed);
    }
  }
  private climb(n: Npc, m: Mind, dt: number, now: number) {
    const c = m.climb!,
      before = c.t;
    c.t += (dt / SHIFT.climb.time) * (n.type === 1 ? 1.5 : n.type === 2 || n.type === 5 ? 0.7 : 1);
    if (c.t < 0) return;
    if (before < 0.55 && c.t >= 0.55) {
      this.fx('climb', { x: c.from.x, y: c.to.y, z: c.from.z });
      if (now < this.fence && n.type !== 5) {
        this.fx('zap', { x: c.from.x - 1, y: c.to.y + 1, z: c.from.z }, this.heart(n));
        this.horde.hurt(n, 420 * (1 + this.wave * 0.12), null, false, 'crush');
        if (!n.alive) return;
      }
    }
    const t = Math.min(1, c.t),
      up = Math.min(1, t / 0.68),
      over = Math.max(0, (t - 0.68) / 0.32);
    n.move.pos.x = c.from.x + (c.to.x - c.from.x) * over;
    n.move.pos.z = c.from.z + (c.to.z - c.from.z) * over;
    n.move.pos.y = c.from.y + (c.to.y + 0.55 - c.from.y) * up + (over > 0 ? Math.sin(over * Math.PI) * 0.55 - over * 0.55 : 0);
    n.move.vel = { x: 0, y: 0, z: 0 };
    if (t < 1) return;
    n.move.pos = { ...c.to };
    n.move.onGround = true;
    n.climbing = false;
    m.climb = null;
    m.lost = now;
  }

  private spit(n: Npc, p: SimPlayer) {
    const from = { x: n.move.pos.x, y: n.move.pos.y + 1.6, z: n.move.pos.z };
    const d = flat(p.move.pos, from),
      T = Math.max(0.35, d / SHIFT.spit.speed);
    const err = 0.5;
    const tx = p.move.pos.x + p.move.vel.x * T * 0.5 + (this.rnd() - 0.5) * err,
      tz = p.move.pos.z + p.move.vel.z * T * 0.5 + (this.rnd() - 0.5) * err,
      ty = p.move.pos.y + 0.9;
    this.globs.push({ id: this.entId++, pos: from, vel: { x: (tx - from.x) / T, y: (ty - from.y) / T + 4.9 * T, z: (tz - from.z) / T } });
    n.attacking = this.sim.time + 0.4;
    this.fx('spit', from);
  }
  private runGlobs(dt: number, now: number) {
    const S = SHIFT.spit;
    for (let i = this.globs.length - 1; i >= 0; i--) {
      const g = this.globs[i],
        a = { ...g.pos };
      g.vel.y -= 9.8 * dt;
      g.pos.x += g.vel.x * dt;
      g.pos.y += g.vel.y * dt;
      g.pos.z += g.vel.z * dt;
      const len = Math.hypot(g.pos.x - a.x, g.pos.y - a.y, g.pos.z - a.z) || 1e-6;
      let hit: Vec3 | null = null;
      for (const p of this.living())
        if (flat(p.move.pos, g.pos) < 0.55 && g.pos.y > p.move.pos.y - 0.1 && g.pos.y < p.move.pos.y + 1.9) {
          this.hurt(p, S.hit * (1 + 0.05 * this.wave), null, 'fire');
          hit = g.pos;
          break;
        }
      const w = hit ? null : this.sim.world.raycast(a, { x: (g.pos.x - a.x) / len, y: (g.pos.y - a.y) / len, z: (g.pos.z - a.z) / len }, len, { ignoreShootThrough: true });
      if (w) hit = { x: a.x + ((g.pos.x - a.x) / len) * w.t, y: a.y + ((g.pos.y - a.y) / len) * w.t, z: a.z + ((g.pos.z - a.z) / len) * w.t };
      if (!hit && g.pos.y > this.sea) continue;
      this.globs.splice(i, 1);
      if (!hit) continue;
      this.fx('splat', hit);
      const y = this.sim.world.supportHeight(hit.x, hit.z, 0.1, hit.y - 4, hit.y + 0.3);
      if (y > -Infinity && y > this.sea) this.pools.push({ id: this.entId++, pos: { x: hit.x, y, z: hit.z }, until: now + S.stay, next: now + 0.3 });
    }
    for (let i = this.pools.length - 1; i >= 0; i--) {
      const q = this.pools[i];
      if (now >= q.until) {
        this.pools.splice(i, 1);
        continue;
      }
      if (now < q.next) continue;
      q.next = now + 0.5;
      for (const p of this.living()) if (inside(p.move.pos, q.pos, S.pool, 0.8)) this.hurt(p, S.burn, null, 'fire');
    }
  }

  // ---------------------------------------------------------------- Blitze

  private thunder(now: number) {
    if (now < this.boltAt) return;
    this.boltAt = now + Math.max(1.1, 2.4 - this.wave * 0.1);
    const crew = [...this.living()].filter((p) => this.open(p.move.pos)),
      foes = this.horde.alive.filter((n) => !n.climbing && this.open(n.move.pos));
    const pick = this.rnd() < 0.55 && crew.length ? crew[Math.floor(this.rnd() * crew.length)].move.pos : foes.length ? foes[Math.floor(this.rnd() * foes.length)].move.pos : null;
    if (!pick) return;
    const a = this.rnd() * 6.283,
      r = this.rnd() * 3.5,
      at = { x: pick.x + Math.cos(a) * r, y: pick.y, z: pick.z + Math.sin(a) * r };
    const n = this.sim.nav.nearest(at, 2);
    if (n >= 0 && this.open(this.sim.nav.pos(n))) this.bolts.push({ at: this.sim.nav.pos(n), t: now + SHIFT.bolt.warn });
  }
  private fallingBolts(now: number) {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i],
        B = SHIFT.bolt;
      if (now < b.t) continue;
      this.bolts.splice(i, 1);
      this.fx('bolt', b.at, undefined, B.r);
      for (const n of this.horde.list) if (n.alive && inside(n.move.pos, b.at, B.r, 2.5)) (n.stunUntil = Math.max(n.stunUntil, now + 1)), this.wound(n, B.horde * (1 + this.wave * 0.1), null, 'crush');
      for (const p of [...this.living()]) if (inside(p.move.pos, b.at, B.r, 2.5)) this.hurt(p, B.player, null, 'frag');
    }
  }

  // ---------------------------------------------------------------- Boss 1: Der Vorarbeiter

  private callBrute() {
    this.boss = this.release(this.entryPoint(), 0, 5);
    this.bossAct = null;
    this.bossReady = { charge: this.sim.time + 6, slam: this.sim.time + 4 };
    this.fx('roar', this.boss.move.pos, undefined, 1);
  }
  private brute(n: Npc, target: SimPlayer | null, td: number, sees: boolean, goal: Vec3 | null, stunned: boolean, dt: number, now: number) {
    const B = SHIFT.brute,
      { horde } = this,
      rage = n.hp < n.maxHp * 0.5;
    const act = this.bossAct;
    if (stunned) {
      this.bossAct = null;
      return horde.step(n, 0);
    }
    if (act?.k === 'slam') {
      if (now >= act.t) {
        this.bossAct = null;
        this.bossReady.slam = now + B.slamEvery * (rage ? 0.65 : 1);
        n.attacking = now + 0.4;
        this.fx('slam', n.move.pos, undefined, B.slamR);
        for (const p of [...this.living()]) {
          const d = flat(p.move.pos, n.move.pos);
          if (d > B.slamR || Math.abs(p.move.pos.y - n.move.pos.y) > 1.2 || !p.move.onGround) continue;
          const k = 1 - 0.6 * (d / B.slamR);
          this.hurt(p, B.slam * k * 1.3, null);
          p.knock.x += ((p.move.pos.x - n.move.pos.x) / Math.max(0.5, d)) * 7 * k;
          p.knock.z += ((p.move.pos.z - n.move.pos.z) / Math.max(0.5, d)) * 7 * k;
          p.knock.y = 4;
        }
      }
      return horde.step(n, 0);
    }
    if (act) {
      if (!act.run) {
        n.yaw = act.yaw;
        if (target && act.t - now > 0.35) act.yaw = n.yaw = anglesFromDir({ x: target.move.pos.x - n.move.pos.x, y: 0, z: target.move.pos.z - n.move.pos.z }).yaw;
        if (now >= act.t) (act.run = true), (act.t = now + B.chargeTime), this.fx('roar', n.move.pos, undefined, 0.8);
        return horde.step(n, 0);
      }
      const f = dirFromAngles(act.yaw, 0),
        x = n.move.pos.x,
        z = n.move.pos.z;
      n.move.vel.x = f.x * B.charge;
      n.move.vel.z = f.z * B.charge;
      horde.step(n, 1, 2.6);
      const went = (n.move.pos.x - x) * f.x + (n.move.pos.z - z) * f.z;
      for (const p of [...this.living()])
        if (!act.hit.has(p.id) && inside(p.move.pos, n.move.pos, 1.5, 1.5)) {
          act.hit.add(p.id);
          this.hurt(p, B.chargeHit, null);
          p.knock.x += f.x * 9;
          p.knock.z += f.z * 9;
          p.knock.y = 4.5;
        }
      for (const o of horde.list) if (o !== n && o.alive && inside(o.move.pos, n.move.pos, 1.4)) horde.hurt(o, 400, null, false, 'crush');
      this.bossStuck = went < B.charge * dt * 0.35 ? this.bossStuck + 1 : 0;
      if (this.bossStuck > 3) {
        this.bossAct = null;
        this.bossStuck = 0;
        this.bossReady.charge = now + B.chargeEvery;
        n.stunUntil = now + B.stun;
        this.fx('slam', n.move.pos, undefined, 2.6);
        return;
      }
      if (now >= act.t) {
        this.bossAct = null;
        this.bossReady.charge = now + B.chargeEvery * (rage ? 0.6 : 1);
      }
      return;
    }
    if (target && td < 5 && now >= this.bossReady.slam) {
      this.bossAct = { k: 'slam', t: now + B.slamWind, run: false, yaw: n.yaw, hit: new Set() };
      this.sound('zgrowl', n.move.pos, 5);
      return horde.step(n, 0);
    }
    if (target && sees && td > 6 && td < 21 && Math.abs(target.move.pos.y - n.move.pos.y) < 0.8 && now >= this.bossReady.charge) {
      this.bossAct = { k: 'charge', t: now + B.chargeWind, run: false, yaw: n.yaw, hit: new Set() };
      this.sound('zgrowl', n.move.pos, 5);
      return horde.step(n, 0);
    }
    let forward = 0;
    if (goal) {
      n.yaw = anglesFromDir({ x: goal.x - n.move.pos.x, y: 0, z: goal.z - n.move.pos.z }).yaw;
      forward = flat(goal, n.move.pos) > 0.6 ? 1 : 0;
    }
    if (target && td < 2.1 && n.cd <= 0) {
      horde.swing(n);
      this.hurt(target, ZOMBIE_TYPES[5].damage * SHIFT.damage * 1.2, n);
      forward = 0;
    }
    horde.step(n, forward, rage ? 1.25 : 1.05);
  }

  // ---------------------------------------------------------------- Boss 2: Die Tiefe

  private armHp() {
    return SHIFT.deep.arm * this.bossScale();
  }
  private callDeep() {
    this.armPool = this.armPoolMax = SHIFT.deep.hp * this.bossScale();
    this.armAt = this.sim.time + 2.5;
    this.fx('roar', { x: 0, y: -6, z: -34 }, undefined, 0.5);
  }
  private curve(a: Arm): Vec3[] {
    return armCurve(this.rig.arms[a.site], a, this.sea, this.sim.time, a.deck);
  }
  private armTargets(): { id: number; boxes: Hitbox[] }[] {
    return this.arms
      .filter((a) => a.ph !== ARM.cut && a.ph !== ARM.sink)
      .map((a) => {
        const c = this.curve(a),
          boxes: Hitbox[] = [];
        for (let i = 0; i < ARM_POINTS - 1; i++) {
          if (c[i].y < this.sea - 1 && c[i + 1].y < this.sea - 1) continue;
          const s = (i + 0.5) / (ARM_POINTS - 1),
            weak = Math.abs(s - ARM_WEAK) < 0.075;
          boxes.push({ region: weak ? 'head' : 'chest', a: c[i], b: c[i + 1], r: armRadius(s) + (weak ? 0.12 : 0) });
        }
        return { id: a.id, boxes };
      });
  }
  private armNear(a: Arm, at: Vec3, r: number) {
    return this.curve(a).some((p) => Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z) < r + 0.6);
  }
  private hitArm(id: number, by: SimPlayer, def: WeaponDef, region: HitRegion, dist: number, power: number, dir: Vec3) {
    const a = this.arms.find((x) => x.id === id),
      c = this.crew.get(by.id);
    if (!a || !c) return;
    const fall = Math.pow(def.falloff, dist / 25);
    const base = def.damage * fall * power * (by.bot ? SHIFT.bot : 1) * (region === 'head' ? SHIFT.deep.weak : 0.75) * this.boost(c, def, region, dist);
    by.stats.hits++;
    const eye = this.sim.eyePos(by);
    this.drain(a, base, by);
    this.sim.events.push({ e: 'hit', a: by.id, v: -id, d: Math.round(base), r: region, k: a.ph === ARM.cut, x: q2(eye.x + dir.x * dist), y: q2(eye.y + dir.y * dist), z: q2(eye.z + dir.z * dist), npc: true });
  }
  private drain(a: Arm, dmg: number, by: SimPlayer | null) {
    if (a.ph === ARM.cut || a.ph === ARM.sink || dmg <= 0) return;
    if (by) this.horde.dealt.set(by.id, (this.horde.dealt.get(by.id) ?? 0) + dmg);
    a.hp -= dmg;
    this.armPool = Math.max(0, this.armPool - dmg);
    if (a.hp > 0 && this.armPool > 0) return;
    const cut = (x: Arm) => {
      this.fx('sever', this.curve(x)[Math.round(ARM_WEAK * (ARM_POINTS - 1))], undefined, 1.4);
      this.turnArm(x, ARM.cut, SHIFT.deep.sink);
    };
    cut(a);
    if (by) this.pay(by, 300);
    if (this.armPool > 0) return;
    for (const x of this.arms) if (x.ph !== ARM.cut) cut(x);
    this.tally.bosses++;
    this.sim.msg('Die Tiefe zieht sich zurück!', 'round');
    this.fx('roar', { x: 0, y: -6, z: -34 }, undefined, 0.45);
    for (const [id] of this.crew) {
      const p = this.sim.players.get(id);
      if (p) this.pay(p, 1500);
    }
  }
  private turnArm(a: Arm, ph: number, dur: number) {
    a.ph = ph;
    a.since = this.sim.time;
    a.age = 0;
    a.dur = dur;
    a.struck = false;
  }
  private runArms(now: number) {
    const D = SHIFT.deep;
    if (this.st === 'boss' && this.wave === 10 && this.armPool > 0) {
      const want = this.armPool < this.armPoolMax * 0.5 ? D.arms[1] : D.arms[0];
      if (this.arms.length < want && now >= this.armAt) {
        this.armAt = now + 1.6;
        const crew = [...this.living()];
        const free = this.rig.arms.map((_, i) => i).filter((i) => !this.arms.some((a) => a.site === i));
        const near = (i: number) => Math.min(...crew.map((p) => flat(p.move.pos, this.rig.arms[i].pos)));
        free.sort((a, b) => near(a) + hash32(a, Math.floor(now)) % 7 - near(b) - (hash32(b, Math.floor(now)) % 7));
        if (crew.length && free.length) {
          const site = free[0];
          this.arms.push({ site, id: ARM_ID + this.entId++, ph: ARM.rise, age: 0, since: now, dur: D.rise, yaw: this.rig.arms[site].yaw, len: 8, hp: this.armHp(), slams: 0, deck: 0, struck: false });
          this.fx('splash', this.rig.arms[site].pos, undefined, 3);
        }
      }
    }
    for (const a of [...this.arms]) {
      a.age = now - a.since;
      if (a.age < a.dur) {
        // Beim Ausholen folgt er dem Ziel bis kurz vor dem Schlag
        if (a.ph === ARM.wind && a.age < D.wind * 0.55) this.aimArm(a);
        continue;
      }
      if (a.ph === ARM.rise || a.ph === ARM.lift) a.ph === ARM.lift && a.slams >= D.slams ? this.turnArm(a, ARM.sink, D.sink) : this.turnArm(a, ARM.sway, D.sway[0] + this.rnd() * (D.sway[1] - D.sway[0]));
      else if (a.ph === ARM.sway) {
        this.aimArm(a);
        this.turnArm(a, ARM.wind, D.wind);
      } else if (a.ph === ARM.wind) this.turnArm(a, ARM.slam, D.slam);
      else if (a.ph === ARM.slam) {
        a.slams++;
        this.strike(a);
        this.turnArm(a, ARM.rest, D.rest);
      } else if (a.ph === ARM.rest) this.turnArm(a, ARM.lift, D.lift);
      else this.arms = this.arms.filter((x) => x !== a);
    }
  }
  private aimArm(a: Arm) {
    const foot = this.rig.arms[a.site];
    let best: SimPlayer | null = null,
      bd = 26;
    for (const p of this.living()) {
      const d = flat(p.move.pos, foot.pos);
      if (d < bd && p.move.pos.y > -1) (bd = d), (best = p);
    }
    if (!best) return;
    const want = anglesFromDir({ x: best.move.pos.x - foot.pos.x, y: 0, z: best.move.pos.z - foot.pos.z }).yaw;
    let off = ((want - foot.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    off = Math.max(-0.95, Math.min(0.95, off));
    a.yaw = foot.yaw + off;
    a.deck = best.move.pos.y > 7 ? 8 : best.move.pos.y > 3.5 ? 4 : 0;
    const f = dirFromAngles(a.yaw, 0),
      from = { x: foot.pos.x + f.x * ARM_OUT, y: a.deck + 1.3, z: foot.pos.z + f.z * ARM_OUT };
    const wall = this.sim.world.raycast(from, f, 16, { ignoreShootThrough: true });
    a.len = Math.max(2.5, Math.min(bd - ARM_OUT + 1.6, 15, wall ? wall.t + 0.4 : 99));
  }
  private strike(a: Arm) {
    const foot = this.rig.arms[a.site].pos,
      f = dirFromAngles(a.yaw, 0),
      D = SHIFT.deep;
    const from = { x: foot.x + f.x * ARM_OUT, y: a.deck, z: foot.z + f.z * ARM_OUT },
      to = { x: from.x + f.x * a.len, y: a.deck, z: from.z + f.z * a.len };
    this.fx('slam', from, to, D.half);
    const hits = (p: Vec3, half: number) => {
      const dx = p.x - from.x,
        dz = p.z - from.z,
        l = dx * f.x + dz * f.z;
      return l > -1 && l < a.len + 0.5 && Math.abs(-dx * f.z + dz * f.x) < half && Math.abs(p.y - a.deck) < 1.6;
    };
    for (const p of [...this.living()])
      if (hits(p.move.pos, D.half + 0.3)) {
        this.hurt(p, D.hit, null);
        const s = Math.sign(-(p.move.pos.x - from.x) * f.z + (p.move.pos.z - from.z) * f.x) || 1;
        p.knock.x += -f.z * s * 8;
        p.knock.z += f.x * s * 8;
        p.knock.y = 4;
      }
    for (const n of this.horde.list) if (n.alive && hits(n.move.pos, D.half + 0.3)) this.horde.hurt(n, 800, null, false, 'crush');
  }

  // ---------------------------------------------------------------- Regeln

  inPlay() {
    return this.st === 'wave' || this.st === 'boss' || this.st === 'evac';
  }
  canMove(p: SimPlayer) {
    return this.phase !== 'matchend' && !this.crew.get(p.id)?.act;
  }
  canFire(p: SimPlayer) {
    return this.phase === 'live' && !this.crew.get(p.id)?.act;
  }
  canBuy(p: SimPlayer) {
    return (this.st === 'prep' || this.st === 'rest') && p.alive;
  }
  buyFree() {
    return false;
  }
  allowDamage() {
    return 0;
  }
  dark(at: Vec3) {
    return this.storm === 'dark' && at.y > -99;
  }

  // ---------------------------------------------------------------- Bots

  botRuns() {
    return true;
  }
  private readonly goals = new Map<number, { at: number; g: Goal }>();
  private readonly posts = new Map<number, { pos: Vec3; until: number }>();
  private botGoal(p: SimPlayer): Goal {
    const now = this.sim.time,
      cached = this.goals.get(p.id);
    if (cached && now - cached.at < 0.15) return cached.g;
    const g = this.think(p, now);
    this.goals.set(p.id, { at: now, g });
    return g;
  }
  private think(p: SimPlayer, now: number): Goal {
    const { sim, rig } = this,
      nav = sim.nav,
      c = this.crew.get(p.id);
    if (!c) return { pos: null, walk: false };
    if (now - this.threatAt > 0.3) {
      this.threatAt = now;
      this.threat = nav.distanceField(this.horde.alive.filter((n) => !n.climbing || this.mind(n).climb!.t > 0.5).map((n) => nav.nearest(n.move.pos, 2)), 10);
    }
    const me = nav.nearest(p.move.pos, 3);
    const danger = me >= 0 && this.threat ? this.threat[me] : 99;
    // Raus aus allem, was gleich einschlägt
    const dodge = this.dodge(p);
    if (dodge) return { pos: dodge, walk: false, direct: true };
    const mates = [...this.living()];
    // Aufhelfen: Der Nächste geht, die anderen decken
    if (c.act) return { pos: this.crew.get(c.act.id)?.at ?? rig.tasks[c.act.id]?.pos ?? null, use: c.act.k === 2 ? danger > 2.5 : danger > 1.1, walk: false };
    for (const d of this.crew.values()) {
      if (d.state !== 1 || (d.up.again && d.nextWind) || (this.st === 'evac' && this.stageEnd - now < 14 && !this.onPad(d.at))) continue;
      const first = mates.filter((q) => q.bot).sort((a, b) => flat(a.move.pos, d.at) + Math.abs(a.move.pos.y - d.at.y) * 3 - flat(b.move.pos, d.at) - Math.abs(b.move.pos.y - d.at.y) * 3)[0];
      if (first !== p) continue;
      const near = inside(d.at, p.move.pos, SHIFT.revive.reach - 0.3);
      if (near && danger < 1.7) break;
      return { pos: d.at, use: near, walk: false };
    }
    if (danger < 5.5 && this.st !== 'evac') {
      const e = this.escape(me);
      if (e) return { pos: e, walk: false, direct: true };
    }
    if (this.st === 'evac') {
      const a = hash32(p.id, 5) % 628;
      return { pos: { x: rig.pad.pos.x + Math.cos(a / 100) * 5, y: rig.pad.pos.y, z: rig.pad.pos.z + Math.sin(a / 100) * 5 }, walk: false };
    }
    // Leben und Munition holen
    const need = (kind: 'med' | 'ammo') => {
      let best = -1,
        bd = 30;
      rig.lockers.forEach((l, i) => {
        const d = flat(l.pos, p.move.pos) + Math.abs(l.pos.y - p.move.pos.y) * 3;
        if (l.kind === kind && !(c.used & (1 << i)) && d < bd) (bd = d), (best = i);
      });
      return best;
    };
    const gun = p.gun.slots[1] ?? p.gun.slots[2];
    const want = p.hp < p.maxHp * 0.4 ? need('med') : gun && gun.reserve < WEAPON_BY_ID[gun.id].magSize ? need('ammo') : -1;
    if (want >= 0) {
      const l = rig.lockers[want].pos;
      const near = inside(l, p.move.pos, SHIFT.reach - 0.3);
      if (near) this.openLocker(p, c, want);
      else return { pos: l, walk: false };
    }
    // Einsatz: ein Bot übernimmt ihn, wenn sich länger kein Mensch darum kümmert
    if (this.task && this.task.until - now < SHIFT.task.limit - 14 && mates.filter((q) => q.bot).sort((a, b) => flat(a.move.pos, rig.tasks[this.task!.i].pos) - flat(b.move.pos, rig.tasks[this.task!.i].pos))[0] === p) {
      const t = rig.tasks[this.task.i].pos;
      if (![...this.crew.values()].some((o) => o.act?.k === 2)) return { pos: t, use: inside(t, p.move.pos, SHIFT.reach - 0.4) && danger > 4, walk: false };
    }
    // Sonst: in der Nähe der Menschen auf einem Posten
    const lead = mates.find((q) => !q.bot) ?? mates[0];
    let post = this.posts.get(p.id);
    if (!post || now > post.until || flat(post.pos, lead.move.pos) > 17 || (this.shut && post.pos.y < -3)) {
      const taken = [...this.posts].filter(([id]) => id !== p.id).map(([, v]) => v.pos);
      const list = rig.stands
        .filter((s) => !taken.some((t) => flat(t, s) < 1))
        .map((s) => ({ s, d: flat(s, lead.move.pos) + Math.abs(s.y - lead.move.pos.y) * 2.5 + this.rnd() * 5 }))
        .sort((a, b) => a.d - b.d);
      post = { pos: list[0]?.d < 24 ? list[0].s : lead.move.pos, until: now + 12 + this.rnd() * 14 };
      this.posts.set(p.id, post);
    }
    if (flat(post.pos, p.move.pos) > 1.4) return { pos: post.pos, walk: false };
    // Blick reihum aufs Meer hinaus
    const turn = hash32(p.id, Math.floor(now / 2.5)) % 628;
    return { pos: null, walk: false, look: { yaw: turn / 100, pitch: -0.05 } };
  }
  /** Ausweichpunkt vor Schlägen, Pfützen und Blitzen (oder nichts) */
  private dodge(p: SimPlayer): Vec3 | null {
    const at = p.move.pos;
    const away = (x: number, z: number, r: number): Vec3 | null => {
      const dx = at.x - x,
        dz = at.z - z,
        d = Math.hypot(dx, dz) || 1;
      for (const turn of [0, 0.8, -0.8, 1.6, -1.6]) {
        const c = Math.cos(turn),
          s = Math.sin(turn),
          q = { x: at.x + ((dx * c - dz * s) / d) * r, y: at.y, z: at.z + ((dx * s + dz * c) / d) * r };
        const n = this.sim.nav.nearest(q, 1);
        if (n >= 0 && !this.sim.nav.blocked[n] && Math.abs(this.sim.nav.ys[n] - at.y) < 0.8) return this.sim.nav.pos(n);
      }
      return null;
    };
    for (const b of this.bolts) if (inside(at, b.at, SHIFT.bolt.r + 0.5, 2.5)) return away(b.at.x, b.at.z, 4);
    for (const q of this.pools) if (inside(at, q.pos, SHIFT.spit.pool + 0.3, 1)) return away(q.pos.x, q.pos.z, 3);
    const n = this.boss;
    if (n && this.bossAct?.k === 'slam' && inside(at, n.move.pos, SHIFT.brute.slamR + 0.5)) return away(n.move.pos.x, n.move.pos.z, 5);
    const side = (from: Vec3, yaw: number, len: number, half: number): Vec3 | null => {
      const f = dirFromAngles(yaw, 0),
        dx = at.x - from.x,
        dz = at.z - from.z,
        l = dx * f.x + dz * f.z,
        q = -dx * f.z + dz * f.x;
      if (l < -1 || l > len + 1.5 || Math.abs(q) > half + 0.6) return null;
      const s = q >= 0 ? 1 : -1;
      return away(at.x + f.z * s, at.z - f.x * s, 3.4);
    };
    if (n && this.bossAct?.k === 'charge') {
      const d = side(n.move.pos, this.bossAct.yaw, 15, 1.6);
      if (d) return d;
    }
    for (const a of this.arms) {
      if (a.ph !== ARM.wind && a.ph !== ARM.slam) continue;
      const foot = this.rig.arms[a.site].pos,
        f = dirFromAngles(a.yaw, 0);
      const d = Math.abs(at.y - a.deck) < 1.6 ? side({ x: foot.x + f.x * ARM_OUT, y: a.deck, z: foot.z + f.z * ARM_OUT }, a.yaw, a.len, SHIFT.deep.half) : null;
      if (d) return d;
    }
    return null;
  }
  private escape(start: number): Vec3 | null {
    const nav = this.sim.nav,
      tf = this.threat;
    if (start < 0 || !tf) return null;
    const seen = new Map<number, number>([[start, 0]]),
      queue = [start];
    let best = start,
      bestS = -Infinity;
    while (queue.length) {
      const c = queue.shift()!,
        depth = seen.get(c)!;
      const s = Math.min(10, tf[c]) + (nav.adj[c].length >= 8 ? 0.6 : 0) - depth * 0.05;
      if (s > bestS) (bestS = s), (best = c);
      if (depth >= 6) continue;
      for (const nb of nav.adj[c]) if (!seen.has(nb) && !nav.blocked[nb]) seen.set(nb, depth + 1), queue.push(nb);
    }
    return best === start ? null : nav.pos(best);
  }

  // ---------------------------------------------------------------- Anzeige

  info(p: SimPlayer | null): ShiftInfo {
    const now = this.sim.time,
      c = p && this.crew.get(p.id),
      rest = this.st === 'prep' || this.st === 'rest';
    const left = this.st === 'evac' ? 0 : this.queue + this.horde.alive.filter((n) => n !== this.boss).length;
    let ready = 0,
      humans = 0;
    for (const [id, d] of this.crew) if (!this.sim.players.get(id)?.bot) humans++, d.ready && ready++;
    const near = p && c && c.state === 0 && !c.act ? this.nearFor(p, c) : undefined;
    return {
      wave: this.wave,
      st: this.st,
      left,
      total: this.total,
      tier: this.tier,
      ...(this.storm ? { storm: this.storm } : null),
      ...(this.boss ? { boss: { n: 'DER VORARBEITER', hp: Math.round((this.boss.hp / this.boss.maxHp) * 200) / 200 } } : this.armPool > 0 ? { boss: { n: 'DIE TIEFE', hp: Math.round((this.armPool / this.armPoolMax) * 200) / 200 } } : null),
      ...(rest && c?.offer.length ? { offer: { c: [...c.offer], i: c.pick } } : null),
      ...(this.canVote() ? { vote: { s: this.nextStorm, mine: c?.vote ?? -1, n: this.votes() } } : null),
      ...(rest ? { ready: [ready, humans, c?.ready ? 1 : 0] as [number, number, 0 | 1] } : null),
      up: c ? Object.entries(c.up).map(([id, n]) => [UPGRADE_INDEX[id], n] as [number, number]) : [],
      crew: [...this.crew].map(([id, d]) => {
        const q = this.sim.players.get(id);
        const at = d.state === 0 && q ? q.move.pos : d.at;
        return [id, d.state, d.state === 1 ? Math.ceil(d.until - now) : 0, Math.round(at.x), Math.round(at.y), Math.round(at.z)] as ShiftInfo['crew'][number];
      }),
      ...(this.task ? { task: [this.task.i, Math.ceil(this.task.until - now), Math.round((this.task.t / SHIFT.task.time) * 50) / 50] as [number, number, number] } : null),
      used: c?.used ?? 0,
      ...(c?.act ? { act: [c.act.k, Math.round((c.act.t / (c.act.k === 1 ? SHIFT.revive.time : SHIFT.task.time)) * 50) / 50, c.act.id] as [1 | 2, number, number] } : null),
      ...(near === undefined ? null : { near }),
      ...(this.fence > now ? { fence: Math.ceil(this.fence - now) } : null),
      ...(this.result ? { result: this.result } : null),
    };
  }

  roundInfo(p: SimPlayer | null = null): RoundInfo {
    const { pad } = this.rig;
    const evac = this.st === 'evac';
    const label = { prep: 'Vorbereiten', rest: 'Pause', wave: `Welle ${this.wave} von ${SHIFT.waves}`, boss: `Welle ${this.wave} – Boss`, evac: 'Zum Hubschrauberdeck!', end: '' }[this.st];
    const timed = this.st === 'prep' || this.st === 'rest' || evac;
    return {
      phase: this.phase,
      timeLeft: timed ? Math.round(Math.max(0, this.stageEnd - this.sim.time) * 10) / 10 : 0,
      round: Math.max(1, this.wave),
      score: [0, 0],
      objective: { label, progress: this.wave / SHIFT.waves, timer: 0, stage: this.wave, stages: SHIFT.waves },
      bomb: evac ? { state: 5, x: pad.pos.x, y: pad.pos.y + 1.6, z: pad.pos.z, carrier: 0, timer: 0, site: '', defuser: 0, progress: 0 } : undefined,
      ...(this.st === 'prep' && this.sim.waiting > 0 ? { wait: this.sim.waiting } : null),
      canBuy: !!p && this.canBuy(p),
      sf: this.info(p),
      winner: this.result ? (this.result.win ? 1 : 2) : undefined,
      reason: undefined,
    };
  }
}
