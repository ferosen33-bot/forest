import { TICK_DT } from '../../config';
import { giveWeapon, newGunState, selectBest } from '../../gunplay';
import { BTN } from '../../input';
import { anglesFromDir, dirFromAngles, hash32, q2, type Vec3 } from '../../math';
import { launchGrenade, stepGrenade, type Grenade } from '../../projectiles';
import type { Phase, RoundInfo, SoundId } from '../../protocol';
import { tallyOf, type NightTally } from '../../night';
import { WEAPON_BY_ID } from '../../weapons';
import type { CurfewDef, SpawnPoint } from '../../world/types';
import type { Simulation } from '../Simulation';
import {
  BOXES,
  CF_BASE,
  CF_TRAIN,
  cfPod,
  CURFEW,
  drillCheck,
  drillHit,
  DROP_LOOT,
  FIND_ODDS,
  GUARD_LOOT,
  NIGHT,
  NIGHTS,
  nightStats,
  POD,
  seatPos,
  SQUADS,
  TOOL,
  TOOLS,
  trainDoors,
  trainX,
  type ActId,
  type BagSnap,
  type CurfewInfo,
  type CurfewResult,
  type CurfewStage,
  type NightStats,
  type UseKind,
} from '../curfew';
import { Horde, zombieLeap, ZOMBIE_TYPES, type Npc } from '../horde';
import { bestTier, byWorth, drawLoot, TREASURE, LOOT_TIERS, NIGHT_EYE, worth, type LootOdds } from '../loot';
import { openPoints } from '../openPoints';
import type { GameMode, SimPlayer } from '../types';

interface Purse {
  /** Rucksack (Wertvollstes zuerst), gerettete Fundstücke, Kopfgeld */
  items: number[];
  saved: number[];
  gold: number;
  kit: string[];
  /** Rohrpost benutzt */
  sent: boolean;
  /** Werkzeug (TOOLS), Vorrat, wieder bereit ab; Adrenalin und Sonar wirken bis */
  tool: number;
  tools: number[];
  left: number;
  toolAt: number;
  boost: number;
  sonar: number;
  /** Infiziert: Stufe, Fänge, war schon einmal wieder Mensch, Schrei bereit ab */
  lvl: number;
  catches: number;
  back: boolean;
  cryAt: number;
  chain: number;
  stats: NightStats;
}
/** Umlauf des Zeigers beim Bohren */
interface Check {
  n: number;
  /** Tick, ab dem der Zeiger läuft; Lage des Fensters */
  at: number;
  pos: number;
  done: boolean;
  /** was ein Bot in diesem Umlauf tut (2 perfekt, 1 trifft, 0 nichts, -1 daneben) */
  bot: -1 | 0 | 1 | 2;
  last: -1 | 0 | 1 | 2;
  lastTick: number;
  jam: number;
  hush: number;
  missed: boolean;
}
interface Using {
  k: UseKind;
  i: number;
  t: number;
  chk?: Check;
}
interface Bag {
  id: number;
  at: Vec3;
  items: number[];
  /** lag schon zu Beginn da */
  find?: boolean;
}
interface Pod {
  k: number;
  s: 0 | 1 | 2;
  t: number;
  items: number[];
}
interface Noise {
  at: Vec3;
  /** Reichweite (m), Zeitpunkt */
  r: number;
  t: number;
  /** Trupp des Verursachers (-1 = niemand): Infizierte jagen nicht den eigenen */
  squad: number;
}
interface Mind {
  prey: SimPlayer | null;
  lookAt: number;
  path: number[];
  i: number;
  until: number;
}
type Reach = { k: UseKind; i: number };
type BotGoal = { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number }; board?: boolean };

/** Geräusche: höchstens so viele gleichzeitig; Wegkosten, bis zu denen die Horde etwas hören kann */
const MAX_NOISES = 24,
  EARSHOT = 60;
const sinceTick = (now: number, then: number) => (now - then) / 64;
/** Waffen der Bots je Platz im Trupp */
const KITS = [
  ['p9', 'ak'],
  ['p9', 'mako'],
  ['vector45', 'breacher'],
];

/** Ab hier zählt ein Bot-Ziel als Abwurf (100 + Ort) statt als Behälter */
const POD_GOAL = 100;

/**
 * SPERRSTUNDE: Vier Dreiertrupps steigen in dieselbe gesperrte Stadt ein und holen Beute. Dann fällt der Strom aus,
 * Infizierte kommen und laufen dem Lärm nach. Wer stirbt, verliert seine Beute und spielt als Infizierter weiter.
 * Im letzten Zug sind sechs Plätze für zwölf Leute. Damit keine Nacht der anderen gleicht, werden Beute, Fundorte, Ereignisse
 * und die Lage der Nacht je Match ausgelost.
 */
export class CurfewMode implements GameMode {
  readonly id = 'curfew' as const;
  readonly torch = true;
  phase: Phase = 'freeze';
  stage: CurfewStage = 0;
  finished = false;
  readonly def: CurfewDef;
  readonly horde: Horde;
  /** Bohrzeit je Behälter (s) */
  readonly drilled: number[];
  /** Was in den Behältern liegt; perfekte Treffer beim Bohren je Behälter */
  readonly goods: number[][];
  private readonly hits: number[];
  private readonly tries: number[];
  bags: Bag[] = [];
  /** Lage der Nacht (NIGHTS) */
  readonly night: number;
  // ---- Ereignisse
  plan: { stage: 1 | 2; at: number; k: ActId; done?: boolean }[] = [];
  pods: Pod[] = [];
  alarm: { i: number; until: number } | null = null;
  power: [number, number] | null = null;
  boss = 0;
  private readonly tips: number[] = SQUADS.map(() => -1);
  private toys: { g: Grenade; by: SimPlayer; until: number; beat: number }[] = [];
  private burns: { i: number; t: number; at: number; by: number }[] = [];
  private readonly marks = new Map<number, number>();
  private rebirth: { id: number; t: number }[] = [];
  /** Wo das Nachtauge zuletzt gesehen wurde und wer es trägt */
  eye: { at: Vec3; id: number; t: number } | null = null;
  /** Spieler im Zug */
  seats: number[] = [];
  train: [0 | 1 | 2, number] | undefined;
  result: CurfewResult | null = null;
  private stageTick = 0;
  private stageEnd: number = CURFEW.prep;
  private nextBag = 1;
  private readonly purses = new Map<number, Purse>();
  private readonly using = new Map<number, Using>();
  private readonly drillAt: number[];
  private noises: Noise[] = [];
  private hear: Float32Array | null = null;
  private chase: Float32Array | null = null;
  private fieldAt = -9;
  private readonly minds = new Map<number, Mind>();
  private points: SpawnPoint[] = [];
  private lane: number[] = [];
  private paths = 0;

  constructor(private readonly sim: Simulation) {
    if (!sim.map.curfew) throw new Error(`Keine Sperrstunde auf ${sim.map.id}`);
    this.def = sim.map.curfew;
    this.horde = new Horde(sim);
    this.drilled = this.def.boxes.map(() => 0);
    this.drillAt = this.def.boxes.map(() => -9);
    this.hits = this.def.boxes.map(() => 0);
    this.tries = this.def.boxes.map(() => 0);
    const n = sim.opts.night ?? this.dice(NIGHTS.length, 71);
    this.night = Math.max(0, Math.min(NIGHTS.length - 1, n));
    this.goods = this.def.boxes.map((c, i) => this.draw(BOXES[c.kind].odds, BOXES[c.kind].loot, 100 + i));
    const vaults = this.def.boxes.flatMap((c, i) => (c.kind === 2 ? [i] : []));
    this.goods[vaults[this.dice(vaults.length, 73)]].unshift(NIGHT_EYE);
    const order = <T>(l: T[], salt: number) => l.map((v, i) => [hash32(sim.seed, salt, i) >>> 9, v] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const jitter = (i: number) => this.dice(9, 90 + i) - 4;
    order<ActId>(['tip', 'drop', 'alarm'], 81).forEach((k, i) => this.plan.push({ stage: 1, at: 18 + i * 38 + jitter(i), k }));
    order<ActId>(['power', 'guard', 'drop'], 83).forEach((k, i) => this.plan.push({ stage: 2, at: 22 + i * 34 + jitter(3 + i), k }));
  }

  /** Zufallszahl 0…n-1, für dieses Match fest */
  private dice(n: number, ...salt: number[]) {
    return (hash32(this.sim.seed, ...salt) >>> 9) % n;
  }
  private draw(odds: LootOdds, n: number, salt: number): number[] {
    const u = (k: number, m: number) => ((hash32(this.sim.seed, salt, k, m) >>> 9) % 100_000) / 100_000;
    const lift = NIGHTS[this.night].id === 'gold' ? NIGHT.lift : 0;
    const out: number[] = [];
    // nie zweimal dasselbe Stück an einem Ort
    for (let k = 0; out.length < n; k++) {
      const i = drawLoot(odds, u(k, 1), u(k, 2), u(k, 3) < lift ? 1 : 0);
      if (!out.includes(i) || k > 20) out.push(i);
    }
    return out.sort(byWorth);
  }
  is(id: (typeof NIGHTS)[number]['id']) {
    return NIGHTS[this.night].id === id;
  }
  get maxSeats(): number {
    return this.is('short') ? NIGHT.shortSeats : CURFEW.seats;
  }

  start() {
    const { sim } = this;
    // Behälter stehen von Beginn an da, deshalb kennt sie auch das Wegenetz
    sim.world.setPart(CF_BASE, true);
    const { train } = this.def;
    this.lane = sim.nav.nodesOverlapping({ x: train.portal, y: 0, z: train.z - train.half - 0.2 }, { x: train.stop + train.length / 2, y: 2, z: train.z + train.half + 0.2 });
    this.points = openPoints(sim).filter((s) => !this.onTrack(s.pos, 1.5));
    this.horde.install();
    this.horde.onDeath = (n, by) => {
      if (by) this.purse(by.id).stats.zombies++;
      if (n.id === this.boss) this.guardDown(n, by);
    };
    this.scatter();
    sim.infectOrDamage = (z, v, dmg) => sim.applyDamage(v, CURFEW.claw[dmg >= 65 ? 1 : 0] * (v.armor > 0 ? 0.75 : 1), v.armor > 0 ? 12 : 0, z, 'claws', 'chest', false);
    sim.botGoal = (p) => (p.team === 2 ? this.huntGoal(p) : this.crewGoal(p));
    sim.decorateSnapshot = (snap) => {
      const npc = this.horde.snapshot();
      if (npc) snap.npc = npc;
      snap.cf = {
        s: this.stage,
        t: this.stageTick,
        b: this.drilled.map((d, i) => Math.min(100, Math.floor((d / this.box(i).time) * 100))),
        n: this.night,
        ...(this.bags.length ? { g: this.bags.map((b): BagSnap => [b.id, Math.round(b.at.x * 100), Math.round(b.at.y * 100), Math.round(b.at.z * 100), b.items.length, bestTier(b.items)]) } : null),
        ...(this.pods.length ? { d: this.pods.map((q) => [q.k, q.s, q.t] as [number, 0 | 1 | 2, number]) } : null),
        ...(this.alarm ? { al: [this.alarm.i, Math.round(this.alarm.until * 64)] as [number, number] } : null),
        ...(this.power ? { pw: this.power } : null),
        ...(this.boss ? { bo: this.boss } : null),
        ...(this.toys.length ? { l: this.toys.map((q) => [q.g.id, Math.round(q.g.pos.x * 100), Math.round(q.g.pos.y * 100), Math.round(q.g.pos.z * 100), q.until ? 1 : 0] as [number, number, number, number, 0 | 1]) } : null),
        ...(this.burns.length ? { h: this.burns.map((q) => [q.i, q.t] as [number, number]) } : null),
        ...(this.eye?.id ? { e: this.eye.id } : null),
        ...(this.train ? { z: [this.train[0], this.train[1]] as [0 | 1 | 2, number] } : null),
        ...(this.seats.length ? { p: [...this.seats] } : null),
      };
    };
    sim.events.push({ e: 'round', phase: 'freeze' });
  }

  // ---------------------------------------------------------------- Abschnitte

  private go(stage: CurfewStage, seconds: number) {
    this.stage = stage;
    this.stageTick = this.sim.tick;
    this.stageEnd = this.sim.time + seconds;
  }

  update(dt: number) {
    const now = this.sim.time;
    if (this.stage === 0 && this.sim.waiting > 0) this.stageEnd += dt;
    this.paths = 2;
    if (this.phase === 'live') {
      this.gather();
      this.returnDead(now);
      this.acts(now);
      this.gadgets(now);
      this.watchEye(now);
      if (this.stage >= 2) this.updateHorde(dt, now);
    }
    this.rideAlong();
    if (this.stage === 3) this.runTrain(now);
    if (this.stage === 2 && this.stageEnd - now > 4) {
      const n = this.prey().length;
      if (n > 0 && n <= CURFEW.hurry) {
        this.stageEnd = now + 3;
        this.sim.msg(`Nur noch ${n === 1 ? 'ein Mensch' : `${['zwei', 'drei', 'vier'][n - 2]} Menschen`} übrig: Der letzte Zug kommt früher!`, 'warn');
      }
    }
    if (this.stage === 2 || this.stage === 3) {
      if (!this.rebirth.length && ![...this.sim.players.values()].some((p) => p.team === 1 && p.alive && !p.safe)) return this.seats.length ? this.depart('Alle anderen sind infiziert') : this.finish();
    }
    if (now < this.stageEnd) return;
    if (this.stage === 0) {
      this.phase = 'live';
      this.go(1, CURFEW.heist);
      this.sim.events.push({ e: 'round', phase: 'live' });
      this.sim.msg(`${NIGHTS[this.night].name}: ${NIGHTS[this.night].text} Holt Beute, Bohren ist laut.`, 'round');
    } else if (this.stage === 1) this.blackout();
    else if (this.stage === 2) this.callTrain();
    else if (this.stage === 3) this.depart('Der Zug wartet nicht länger');
    else if (this.stage === 4) this.finish();
    else if (!this.finished) {
      this.finished = true;
      this.phase = 'matchend';
      this.sim.events.push({ e: 'round', phase: 'matchend', winner: 0 });
      this.sim.onMatchEnd?.(0);
    }
  }

  private blackout() {
    this.go(2, CURFEW.dark);
    this.alarm = null;
    // Wer gerade auf den Wiedereinstieg wartet, kommt noch einmal als Mensch zurück
    for (const p of this.sim.players.values()) {
      if (p.team === 1 && !p.alive) this.spawnHuman(p);
      if (p.bot && p.team === 1) p.light = true;
    }
    this.sound('blackout', { x: 0, y: 6, z: 0 });
    this.sim.msg('Stromausfall! Die Haupttresore sind entriegelt, in einem liegt das Nachtauge. Die Infizierten laufen dem Lärm nach.', 'warn');
  }

  private callTrain() {
    this.go(3, CURFEW.train + CURFEW.arrive);
    this.train = [0, this.sim.tick];
    for (const n of this.lane) this.sim.nav.blocked[n] = 1;
    this.sound('horn', { x: this.def.train.portal, y: 2, z: this.def.train.z });
    this.sound('train', { x: this.def.train.stop, y: 1, z: this.def.train.z });
    this.power = null;
    this.sim.msg(`Der letzte Zug kommt: ${this.maxSeats === 4 ? 'nur vier' : 'sechs'} Plätze! Einsteigen mit E an der Tür.`, 'warn');
  }

  private runTrain(now: number) {
    if (!this.train) return;
    if (this.train[0] === 0) {
      this.sweepTrack();
      if (this.sim.tick - this.train[1] >= CURFEW.arrive * 64) {
        this.train = [1, this.sim.tick];
        this.sim.world.setPart(CF_TRAIN, true);
        this.clearTrain();
        this.noise(this.platform(), 52, null);
      }
    } else if (this.train[0] === 1) {
      // Licht und Signal des Zuges locken die Horde an
      if (this.sim.tick % 320 === 0) this.noise(this.platform(), 40, null);
      if (this.seats.length >= this.maxSeats && now < this.stageEnd - 2) this.stageEnd = now + 2;
    }
  }

  private depart(why: string) {
    this.go(4, CURFEW.out);
    if (this.train) {
      this.train = [2, this.sim.tick];
      this.sim.world.setPart(CF_TRAIN, false);
      this.sound('horn', this.platform());
      this.sound('leave', this.platform());
    }
    const n = this.seats.length;
    this.sim.msg(`${n >= this.maxSeats ? 'Alle Plätze besetzt' : why} – ${n === 1 ? 'einer fährt' : `${n} fahren`} mit. Alle anderen bleiben zurück.`, 'round');
    for (const id of this.seats) {
      const u = this.purse(id);
      u.saved.push(...u.items);
      u.items = [];
      u.stats.seat = 1;
    }
  }

  private finish() {
    this.go(5, CURFEW.end);
    this.phase = 'roundend';
    this.result = this.score();
    const { win, squads } = this.result;
    const reason = win < 0 ? 'Kein Trupp hat Beute gerettet' : `Trupp ${SQUADS[win].name} rettet ${squads[win][0] + squads[win][1]} Beute`;
    this.sim.events.push({ e: 'round', phase: 'roundend', winner: 0, reason });
    this.sim.msg(`${reason}.`, 'round');
  }

  private score(): CurfewResult {
    const squads: [number, number, number][] = SQUADS.map(() => [0, 0, 0]);
    const players: CurfewResult['players'] = [];
    const pay = this.is('short') ? NIGHT.shortPay : 1;
    for (const p of this.sim.players.values()) {
      if (p.squad === undefined) continue;
      const u = this.purse(p.id),
        in_ = this.seats.includes(p.id),
        value = Math.round(worth(u.saved) * pay);
      squads[p.squad][0] += value;
      squads[p.squad][1] += u.gold;
      squads[p.squad][2] += +in_;
      players.push([p.id, p.squad, value, u.gold, in_ ? 1 : 0, [...u.saved].sort(byWorth)]);
    }
    const total = squads.map((s) => s[0] + s[1]);
    const best = Math.max(...total);
    const first = total.indexOf(best);
    // Gleichstand: Es zählt, wer mehr Leute im Zug hatte
    const tied = squads.map((s, i) => (total[i] === best ? s[2] : -1));
    const lead = Math.max(...tied);
    const win = best <= 0 ? -1 : tied.filter((v) => v === lead).length > 1 ? -1 : total.filter((v) => v === best).length > 1 ? tied.indexOf(lead) : first;
    for (const p of this.sim.players.values()) if (p.squad === win) this.purse(p.id).stats.won = 1;
    return { win, squads, players, night: this.night };
  }

  // ---------------------------------------------------------------- Zug

  private platform(): Vec3 {
    const { train } = this.def;
    return { x: train.stop, y: 0.2, z: train.z + (train.half + 1.5) * train.side };
  }

  private onTrack(p: Vec3, margin = 0.35) {
    const { train } = this.def;
    return p.y < 2.5 && Math.abs(p.z - train.z) < train.half + margin && p.x > train.portal - 1 && p.x < train.stop + train.length / 2 + margin;
  }

  /** Einfahrt: Wer im Weg steht, wird erfasst */
  private sweepTrack() {
    const { train } = this.def,
      x = trainX(this.def, this.train, this.sim.tick)!,
      before = trainX(this.def, this.train, this.sim.tick - 1)!;
    const front = x + train.length / 2;
    const hit = (p: Vec3) => p.y < 2.5 && Math.abs(p.z - train.z) < train.half + 0.2 && p.x < front + 0.4 && p.x > x - train.length / 2;
    const fast = (x - before) * 64 > 2.5;
    for (const p of this.sim.players.values()) {
      if (!p.alive || p.safe || !hit(p.move.pos)) continue;
      if (fast) this.sim.killPlayer(p, null, 'crush', false, false);
      else this.aside(p.move.pos);
    }
    for (const n of this.horde.list) if (n.alive && hit(n.move.pos)) this.horde.hurt(n, 1e6, null, false, 'crush');
  }
  private aside(p: Vec3) {
    const { train } = this.def;
    p.z = train.z + (train.half + 0.45) * (p.z > train.z ? 1 : -1);
  }
  /** Der Zug steht und ist ab jetzt fest: niemand steckt darin */
  private clearTrain() {
    for (const p of this.sim.players.values()) if (p.alive && !p.safe && this.onTrack(p.move.pos)) this.aside(p.move.pos);
    for (const n of this.horde.list) if (n.alive && this.onTrack(n.move.pos)) this.aside(n.move.pos);
  }

  /** Eingestiegene bleiben auf ihrem Platz und fahren mit */
  private rideAlong() {
    if (!this.seats.length || !this.train) return;
    const x = trainX(this.def, this.train, this.sim.tick)!;
    this.seats.forEach((id, k) => {
      const p = this.sim.players.get(id);
      if (!p) return;
      p.move.pos = seatPos(this.def, k, x);
      p.move.vel = { x: 0, y: 0, z: 0 };
      p.move.onGround = true;
      p.move.duck = 0;
    });
  }

  private board(p: SimPlayer) {
    if (this.seats.length >= this.maxSeats || p.safe) return;
    this.seats.push(p.id);
    p.safe = true;
    p.light = false;
    p.gun.zoom = -1;
    p.gun.reloadEnd = 0;
    p.stats.score += 5;
    this.rideAlong();
    this.sound('door', p.move.pos);
    this.sim.msg(`${p.name} sitzt im Zug (${this.seats.length}/${this.maxSeats})`, 'info');
    if (this.maxSeats - this.seats.length === 1) this.sim.msg('Noch ein Platz im Zug!', 'warn');
  }

  // ---------------------------------------------------------------- Beute

  private purse(id: number): Purse {
    let u = this.purses.get(id);
    if (!u) this.purses.set(id, (u = { items: [], saved: [], gold: 0, kit: [], sent: false, tool: 0, tools: [0, 1], left: 0, toolAt: 0, boost: 0, sonar: 0, lvl: 0, catches: 0, back: false, cryAt: 0, chain: 0, stats: nightStats() }));
    return u;
  }
  /** Beute eines Spielers (Tests, Anzeige) */
  loot(id: number): Readonly<Purse> {
    return this.purse(id);
  }
  stats(id: number): Readonly<NightStats> {
    return this.purse(id).stats;
  }

  /** Tempo: volle Taschen bremsen, Adrenalin nicht; Infizierte werden mit jedem Fang schneller */
  private pace(p: SimPlayer) {
    const u = this.purse(p.id);
    p.speedBonus = p.zclass ? (1 + u.lvl * CURFEW.grow.speed) * (this.is('moon') ? NIGHT.moonSpeed : 1) : this.sim.time < u.boost ? TOOL.stim.speed : 1 - u.items.length * CURFEW.weight;
  }

  /** In den Rucksack: Das Wertvollste bleibt, der Rest kommt zurück */
  private take(p: SimPlayer, items: readonly number[]): number[] {
    const u = this.purse(p.id),
      had = u.items.includes(NIGHT_EYE),
      before = worth(u.items);
    const all = [...u.items, ...items].sort(byWorth);
    u.items = all.slice(0, CURFEW.bag);
    this.pace(p);
    p.stats.score += Math.round((worth(u.items) - before) / 10);
    if (!had && u.items.includes(NIGHT_EYE)) {
      u.stats.eye = 1;
      this.eye = { at: { ...p.move.pos }, id: p.id, t: this.sim.time };
      this.sim.msg(`Trupp ${SQUADS[p.squad ?? 0].name} hat das Nachtauge! Alle sehen, wo es ist.`, 'warn');
    }
    return all.slice(CURFEW.bag);
  }
  private box(i: number) {
    return BOXES[this.def.boxes[i].kind];
  }
  opened(i: number) {
    return this.drilled[i] >= this.box(i).time;
  }
  private locked(i: number) {
    return this.def.boxes[i].kind === 2 && this.stage < 2 && !(this.alarm?.i === i && this.sim.time < this.alarm.until);
  }

  private drop(at: Vec3, items: readonly number[]) {
    if (!items.length) return;
    const near = this.bags.find((b) => !b.find && Math.hypot(b.at.x - at.x, b.at.z - at.z) < 0.8 && Math.abs(b.at.y - at.y) < 1);
    if (near) near.items = [...near.items, ...items].sort(byWorth);
    else this.bags.push({ id: this.nextBag++, at: { ...at }, items: [...items].sort(byWorth) });
    if (items.includes(NIGHT_EYE)) {
      this.eye = { at: { ...at }, id: 0, t: this.sim.time };
      if (this.stage < 4) this.sim.msg('Das Nachtauge liegt am Boden!', 'warn');
    }
  }

  /** Lose Fundstücke: jede Nacht woanders, gleichmäßig über die Stadt verteilt */
  private scatter() {
    const { nav } = this.sim;
    // nur, wo man vom Einstieg hinkommt und wieder zum Zug zurück
    const there = nav.reachable(nav.nearest(this.entry(0)[1].pos)),
      back = nav.distanceField([nav.nearest(this.platform(), 4, true)], 400);
    const ok = (n: number) => there[n] && back[n] < 390 && nav.adj[n].length >= 6 && nav.adj[n].every((m) => Math.abs(nav.ys[m] - nav.ys[n]) < 0.2) && !this.onTrack(nav.pos(n), 1);
    const spots: Vec3[] = [];
    for (let gap = 13; spots.length < CURFEW.finds && gap > 5; gap -= 2)
      for (let k = 0; k < 260 && spots.length < CURFEW.finds; k++) {
        const n = this.dice(nav.size, 201, gap, k);
        if (!ok(n)) continue;
        const q = nav.pos(n);
        if (spots.some((o) => Math.hypot(o.x - q.x, o.z - q.z) < gap && Math.abs(o.y - q.y) < 2)) continue;
        // nicht direkt vor der Nase eines Trupps
        if (this.def.entries.some((e) => Math.hypot(e.at[1].pos.x - q.x, e.at[1].pos.z - q.z) < 6)) continue;
        spots.push(q);
      }
    spots.forEach((at, k) => this.bags.push({ id: this.nextBag++, at, items: this.draw(FIND_ODDS, 1, 400 + k), find: true }));
  }
  /** Vom Boden aufheben: hinlaufen genügt. Mit vollem Rucksack nur, was wertvoller ist als das Schlechteste darin. */
  private gather() {
    let empty = false;
    for (const b of this.bags) {
      let who: SimPlayer | null = null,
        wd: number = CURFEW.pickup;
      for (const p of this.sim.players.values()) {
        if (!p.alive || p.team !== 1 || p.safe || Math.abs(p.move.pos.y - b.at.y) > 1.3) continue;
        const d = Math.hypot(p.move.pos.x - b.at.x, p.move.pos.z - b.at.z);
        if (d >= wd) continue;
        const { items } = this.purse(p.id);
        if (items.length >= CURFEW.bag && TREASURE[b.items[0]].value <= TREASURE[items[items.length - 1]].value) continue;
        wd = d;
        who = p;
      }
      if (!who) continue;
      const rest = this.take(who, b.items),
        got = [...b.items];
      for (const i of rest) if (got.includes(i)) got.splice(got.indexOf(i), 1);
      if (b.find) this.purse(who.id).stats.finds++;
      b.items = rest;
      b.find = false;
      empty ||= !rest.length;
      if (got.length) this.sim.events.push({ e: 'loot', p: who.id, i: got, k: 7, x: q2(b.at.x), y: q2(b.at.y), z: q2(b.at.z) });
      this.sound('loot', b.at, who.id);
    }
    if (empty) this.bags = this.bags.filter((b) => b.items.length);
  }

  /** Was dieser Mensch gerade mit E bedienen kann */
  private inReach(p: SimPlayer): Reach | null {
    const { pos } = p.move;
    if (this.train?.[0] === 1 && this.stage === 3 && this.seats.length < this.maxSeats && trainDoors(this.def).some((d) => Math.hypot(d.x - pos.x, d.z - pos.z) < CURFEW.reach - 0.1 && pos.y < 1.5)) return { k: 3, i: -1 };
    const look = dirFromAngles(p.yaw, 0);
    let best: Reach | null = null,
      bd = 9;
    const test = (at: Vec3, k: UseKind, i: number, reach: number = CURFEW.reach) => {
      const dx = at.x - pos.x,
        dz = at.z - pos.z,
        d = Math.hypot(dx, dz);
      if (d > reach || d >= bd || Math.abs(at.y - pos.y) > 1.2 || (dx * look.x + dz * look.z) / (d || 1) < 0.3) return;
      best = { k, i };
      bd = d;
    };
    this.def.boxes.forEach((c, i) => {
      if (!this.opened(i)) test(c.pos, this.locked(i) ? 4 : c.kind, i);
    });
    for (const q of this.pods) if (q.s === 1) test(this.def.drops[q.k], 5, q.k);
    const u = this.purse(p.id);
    if (!u.sent && u.items.some((i) => i !== NIGHT_EYE)) this.def.tubes.forEach((c, i) => test(c.pos, 6, i, 1.5));
    return best;
  }

  onUse(p: SimPlayer, holding: boolean, pressed = 0) {
    if (pressed & BTN.GADGET) this.gadgetKey(p);
    if (p.team === 2) {
      if (holding && p.zclass && this.phase === 'live') zombieLeap(this.sim, p, CURFEW.leapCooldown - this.purse(p.id).lvl * CURFEW.grow.leap);
      return;
    }
    const r = holding && this.phase === 'live' ? this.inReach(p) : null;
    if (!r || r.k === 4) {
      this.using.delete(p.id);
      return;
    }
    let u = this.using.get(p.id);
    if (!u || u.k !== r.k || u.i !== r.i) this.using.set(p.id, (u = { ...r, t: 0 }));
    u.t += TICK_DT;
    if (r.k === 3) {
      if (u.t < CURFEW.board) return;
      this.using.delete(p.id);
      this.board(p);
    } else if (r.k === 5) this.openPod(p, u);
    else if (r.k === 6) this.sendTube(p, u);
    else this.drill(p, u, pressed);
  }

  // ---------------------------------------------------------------- Bohren mit Timing

  private nextCheck(i: number, u: Check | undefined, p: SimPlayer): Check {
    const n = this.tries[i]++,
      { gap, at } = drillCheck(this.sim.seed, i, n);
    // Bots klicken nicht wirklich: Was ihnen gelingt, hängt an ihrer Stärke
    const luck = this.sim.rng(),
      s = p.bot ? p.skill : 0;
    const bot = !p.bot ? 0 : luck < 0.08 + 0.3 * s ? 2 : luck < 0.4 + 0.45 * s ? 1 : luck > 0.985 - 0.05 * (1 - s) ? -1 : 0;
    return { last: 0, lastTick: 0, jam: 0, hush: 0, missed: false, ...u, n, at: this.sim.tick + Math.round(gap * 64), pos: at, done: false, bot };
  }

  private drill(p: SimPlayer, u: Using, pressed: number) {
    const { sim } = this,
      { i } = u,
      now = sim.time,
      c = this.def.boxes[i],
      k = this.box(i),
      me = this.purse(p.id),
      { drill } = CURFEW;
    u.chk ??= this.nextCheck(i, undefined, p);
    let q = u.chk;
    const phase = (sim.tick - q.at) / 64 / drill.sweep;
    if (phase > 1) q = u.chk = this.nextCheck(i, q, p);
    else if (phase >= 0 && !q.done && (p.bot ? q.bot !== 0 && phase >= q.pos : (pressed & BTN.ATTACK) !== 0)) {
      const hit = p.bot ? (q.bot as -1 | 1 | 2) : drillHit(q.pos, phase);
      q.done = true;
      q.last = hit;
      q.lastTick = sim.tick;
      const at = { x: c.pos.x, y: c.pos.y + k.h * 0.6, z: c.pos.z };
      if (hit < 0) {
        q.jam = now + drill.jam;
        q.hush = 0;
        q.missed = true;
        me.stats.miss++;
        me.chain = 0;
        this.sound('clank', at, p.id);
        this.noise(c.pos, k.noise * drill.clank, p);
      } else {
        this.drilled[i] += k.time * (hit === 2 ? drill.perfect : drill.good);
        q.hush = now + drill.hush;
        if (hit === 2) {
          this.hits[i]++;
          me.stats.perfect++;
          me.stats.chain = Math.max(me.stats.chain, ++me.chain);
          this.sound('perfect', at, p.id);
        }
      }
    }
    if (now >= q.jam) this.drilled[i] += TICK_DT * (this.lit ? CURFEW.power.drill : 1);
    if (now - this.drillAt[i] >= 0.5) {
      this.drillAt[i] = now;
      this.sound('drill', { x: c.pos.x, y: c.pos.y + k.h * 0.6, z: c.pos.z }, p.id);
      this.noise(c.pos, k.noise * (now < q.hush ? 0.35 : 1), p);
    }
    if (this.drilled[i] < k.time) return;
    if (this.stage >= 2 && !q.missed) me.stats.silent++;
    this.open(i, p);
  }

  /** Behälter geht auf: an den Spieler davor, sonst fällt alles heraus */
  private open(i: number, p: SimPlayer | null) {
    const c = this.def.boxes[i],
      k = this.box(i);
    this.drilled[i] = k.time;
    for (const [id, u] of this.using) if (u.k < 3 && u.i === i) this.using.delete(id);
    const items = [...this.goods[i]],
      secret = k.secret > 0 && this.hits[i] >= k.secret,
      front = { x: c.pos.x + Math.sin(c.yaw) * 1.05, y: c.pos.y, z: c.pos.z + Math.cos(c.yaw) * 1.05 },
      face = { x: c.pos.x, y: c.pos.y + k.h * 0.5, z: c.pos.z };
    if (secret) items.push(...this.draw(k.odds, 1, 300 + i));
    this.sound('vault', face, p?.id);
    if (secret) this.sound('secret', face, p?.id);
    if (!p) return this.drop(front, items);
    this.drop(front, this.take(p, items));
    this.sim.events.push({ e: 'loot', p: p.id, i: items.sort(byWorth), k: c.kind, ...(secret && { s: 1 as const }), x: q2(face.x), y: q2(face.y), z: q2(face.z) });
    const { stats } = this.purse(p.id);
    stats[(['crates', 'safes', 'vaults'] as const)[c.kind]]++;
    if (secret) stats.secrets++;
    if (this.alarm?.i === i) stats.alarms++;
    if (this.tips[p.squad ?? 0] === i) stats.tips++;
    // Im Behälter liegt auch Munition
    for (const s of [1, 2] as const) {
      const h = p.gun.slots[s],
        def = h && WEAPON_BY_ID[h.id];
      if (h && def) h.reserve = Math.max(h.reserve, Math.min(Math.round(def.reserve * 1.5), h.reserve + def.magSize * 2));
    }
  }

  private openPod(p: SimPlayer, u: Using) {
    const q = this.pods.find((o) => o.k === u.i)!,
      at = this.def.drops[q.k];
    if (Math.floor(u.t * 2) !== Math.floor((u.t - TICK_DT) * 2)) this.noise(at, 24, p);
    if (u.t < CURFEW.drop.open) return;
    this.using.delete(p.id);
    q.s = 2;
    q.t = this.sim.tick;
    const side = anglesFromDir({ x: p.move.pos.x - at.x, y: 0, z: p.move.pos.z - at.z }).yaw,
      d = dirFromAngles(side, 0);
    this.drop({ x: at.x + d.x * 1.1, y: at.y, z: at.z + d.z * 1.1 }, this.take(p, q.items));
    this.purse(p.id).stats.drops++;
    this.sound('vault', { ...at, y: at.y + 0.6 }, p.id);
    this.sim.events.push({ e: 'loot', p: p.id, i: [...q.items], k: 5, x: at.x, y: at.y + 0.6, z: at.z });
    this.sim.events.push({ e: 'act', k: 'drop', s: 2, x: at.x, y: at.y, z: at.z, p: p.id });
  }

  /** Rohrpost: das wertvollste Stück ist ab jetzt sicher, einmal je Match. Das Nachtauge passt nicht hinein. */
  private sendTube(p: SimPlayer, u: Using) {
    const c = this.def.tubes[u.i],
      me = this.purse(p.id);
    if (u.t < CURFEW.tube.time) return;
    this.using.delete(p.id);
    const k = me.items.findIndex((i) => i !== NIGHT_EYE);
    if (k < 0) return;
    const [item] = me.items.splice(k, 1);
    me.saved.push(item);
    me.sent = true;
    me.stats.sent++;
    this.pace(p);
    this.sound('tube', { x: c.pos.x, y: c.pos.y + 1.3, z: c.pos.z }, p.id);
    this.noise(c.pos, CURFEW.tube.noise, p);
    this.sim.events.push({ e: 'loot', p: p.id, i: [item], k: 6, x: q2(c.pos.x), y: q2(c.pos.y + 1.3), z: q2(c.pos.z) });
  }

  // ---------------------------------------------------------------- Werkzeuge

  /** Was der Spieler mitnehmen darf und was er mitnimmt (Nummern in TOOLS) */
  setTools(p: SimPlayer, allowed: readonly number[], pick: number) {
    const u = this.purse(p.id);
    u.tools = allowed.filter((i) => TOOLS[i]);
    if (!u.tools.length) u.tools = [0];
    this.pick(u, u.tools.includes(pick) ? pick : u.tools[0]);
  }
  private pick(u: Purse, i: number) {
    u.tool = i;
    u.left = TOOLS[i].n;
  }

  private gadgetKey(p: SimPlayer) {
    const u = this.purse(p.id);
    // vor dem Einstieg: durchschalten
    if (this.stage === 0) return this.pick(u, u.tools[(u.tools.indexOf(u.tool) + 1) % u.tools.length]);
    if (this.phase !== 'live' || !p.alive || p.safe) return;
    if (p.zclass) this.scream(p);
    else if (this.sim.time >= u.toolAt && u.left > 0 && !this.useTool(p, u)) this.sound('dry', p.move.pos, p.id);
  }

  private useTool(p: SimPlayer, u: Purse, aim?: { yaw: number; pitch: number }): boolean {
    const { sim } = this,
      now = sim.time,
      t = TOOLS[u.tool];
    if (t.id === 'lure') {
      const g = launchGrenade(sim.world, 5000 + this.nextBag++, 'smoke', p.id, p.team, sim.eyePos(p), aim?.yaw ?? p.yaw, aim?.pitch ?? p.pitch, p.move.vel, false);
      g.fuse = 1e9;
      this.toys.push({ g, by: p, until: 0, beat: now + 2.6 });
      this.sound('draw', p.move.pos, p.id);
    } else if (t.id === 'stim') {
      u.boost = now + TOOL.stim.time;
      p.hp = Math.min(p.maxHp, p.hp + TOOL.stim.hp);
      this.pace(p);
      this.sound('stim', p.move.pos, p.id);
    } else if (t.id === 'sonar') {
      u.sonar = now + TOOL.sonar.time;
      this.sound('sonar', p.move.pos, p.id);
    } else {
      const r = this.inReach(p);
      if (!r || r.k > 2 || this.burns.some((b) => b.i === r.i)) return false;
      this.burns.push({ i: r.i, t: sim.tick, at: now + TOOL.thermite.time, by: p.id });
      const c = this.def.boxes[r.i];
      this.sound('thermite', { x: c.pos.x, y: c.pos.y + this.box(r.i).h * 0.6, z: c.pos.z }, p.id);
      this.noise(c.pos, TOOL.thermite.noise, p);
    }
    u.left--;
    u.toolAt = now + t.cd;
    u.stats.tools++;
    return true;
  }

  /** Schrei: Menschen in der Nähe sind für alle Infizierten kurz durch Wände zu sehen, und die Horde kommt */
  private scream(p: SimPlayer) {
    const u = this.purse(p.id),
      now = this.sim.time,
      { range, cooldown, show } = CURFEW.scream;
    if (now < u.cryAt) return;
    u.cryAt = now + cooldown;
    this.sound('scream', this.sim.eyePos(p), p.id);
    for (const h of this.prey()) {
      if (this.sim.allied(h, p) || Math.hypot(h.move.pos.x - p.move.pos.x, h.move.pos.z - p.move.pos.z) > range) continue;
      this.marks.set(h.id, now + show);
      this.noise(h.move.pos, 26, null);
    }
  }

  /** Spieluhren, Thermit, Ende von Adrenalin, Rückkehr als Mensch, Werkzeuge der Bots */
  private gadgets(now: number) {
    const { sim } = this;
    for (const q of this.toys) {
      if (!q.until) {
        if (stepGrenade(q.g, sim.world, TICK_DT)) this.sound('bounce', q.g.pos);
        if (!q.g.resting && now < q.beat) continue;
        q.until = now + TOOL.lure.time;
        q.beat = 0;
        this.sound('lure', q.g.pos, q.g.id);
      }
      if (!q.g.resting) stepGrenade(q.g, sim.world, TICK_DT);
      if (now >= q.beat) {
        q.beat = now + 0.5;
        this.noise(q.g.pos, TOOL.lure.noise, q.by);
      }
    }
    if (this.toys.some((q) => q.until && now >= q.until)) this.toys = this.toys.filter((q) => !q.until || now < q.until);
    for (const b of this.burns) {
      if (now < b.at || this.opened(b.i)) continue;
      const p = sim.players.get(b.by),
        c = this.def.boxes[b.i];
      this.open(b.i, p?.alive && p.team === 1 && !p.safe && Math.hypot(p.move.pos.x - c.pos.x, p.move.pos.z - c.pos.z) < 5 ? p : null);
    }
    if (this.burns.some((b) => now >= b.at)) this.burns = this.burns.filter((b) => now < b.at);
    for (const p of sim.players.values()) {
      if (!p.alive) continue;
      const u = this.purse(p.id);
      if (u.boost && now >= u.boost) {
        u.boost = 0;
        this.pace(p);
      }
      if (p.bot && (sim.tick + p.id * 5) % 24 === 0) this.botTools(p, u, now);
    }
    for (const b of this.rebirth) {
      const p = sim.players.get(b.id);
      if (now < b.t || !p) continue;
      if (p.alive && p.zclass && this.stage <= 3) {
        this.spawnHuman(p, this.hiddenPoint(p));
        this.purse(p.id).stats.reborn = 1;
        sim.events.push({ e: 'reborn', v: p.id });
        sim.msg(`${p.name} ist wieder Mensch!`, 'round');
      }
    }
    if (this.rebirth.some((b) => now >= b.t)) this.rebirth = this.rebirth.filter((b) => now < b.t);
  }

  // ---------------------------------------------------------------- Ereignisse der Nacht

  private act(k: ActId, s: 0 | 1 | 2, at: Vec3, more?: { q?: number; p?: number }) {
    this.sim.events.push({ e: 'act', k, s, x: q2(at.x), y: q2(at.y), z: q2(at.z), ...more });
  }

  private acts(now: number) {
    const { sim } = this;
    if (this.stage === 1 || this.stage === 2) {
      const t = (sim.tick - this.stageTick) / 64;
      for (const a of this.plan) if (!a.done && a.stage === this.stage && t >= a.at) (a.done = true), this.begin(a.k);
    }
    for (const q of this.pods) {
      if (q.s !== 0 || sim.tick - q.t < CURFEW.drop.fall * 64) continue;
      const at = this.def.drops[q.k];
      q.s = 1;
      q.t = sim.tick;
      sim.world.setPart(cfPod(q.k), true);
      const h = POD.w / 2 + 0.36;
      // nur die Punkte darunter: Direkt davor muss man stehen können
      for (const n of sim.nav.nodesOverlapping({ x: at.x - h, y: at.y, z: at.z - h }, { x: at.x + h, y: at.y + 1, z: at.z + h })) if (Math.max(Math.abs(sim.nav.pos(n).x - at.x), Math.abs(sim.nav.pos(n).z - at.z)) < h) sim.nav.blocked[n] = 1;
      // Wer darunter steht, wird zur Seite geschoben
      const away = (v: Vec3) => {
        if (Math.abs(v.x - at.x) >= h || Math.abs(v.z - at.z) >= h || v.y > at.y + POD.h) return;
        if (Math.abs(v.x - at.x) > Math.abs(v.z - at.z)) v.x = at.x + h * (v.x < at.x ? -1 : 1);
        else v.z = at.z + h * (v.z < at.z ? -1 : 1);
      };
      for (const p of sim.players.values()) if (p.alive && !p.safe) away(p.move.pos);
      for (const n of this.horde.list) if (n.alive) away(n.move.pos);
      this.sound('thud', at);
      this.noise(at, 30, null);
      this.act('drop', 1, at);
    }
    if (this.alarm) {
      const c = this.def.boxes[this.alarm.i];
      if (now >= this.alarm.until || this.opened(this.alarm.i)) {
        this.act('alarm', 2, c.pos);
        this.alarm = null;
      } else if ((sim.tick - this.stageTick) % 128 === 0) this.sound('siren', { x: c.pos.x, y: c.pos.y + 2, z: c.pos.z });
    }
    if (this.power && sim.tick === this.power[1]) {
      this.sound('blackout', { x: 0, y: 6, z: 0 });
      this.act('power', 2, { x: 0, y: 6, z: 0 });
      this.power = null;
    }
    if (this.boss && sim.tick % 96 === 0) {
      const n = this.horde.list.find((o) => o.id === this.boss);
      if (n?.alive) this.sound('zgrowl', n.move.pos, 2);
    }
  }

  private begin(k: ActId) {
    const { sim, def } = this,
      now = sim.time;
    if (k === 'tip') {
      const taken = new Set<number>();
      SQUADS.forEach((_, s) => {
        const from = this.leader(s)?.move.pos ?? this.entry(s)[1].pos;
        const far = (i: number) => Math.hypot(def.boxes[i].pos.x - from.x, def.boxes[i].pos.z - from.z) + (def.boxes[i].kind === 1 ? 0 : 14);
        const i = def.boxes.map((_c, j) => j).filter((j) => def.boxes[j].kind < 2 && !this.opened(j) && !taken.has(j)).sort((a, b) => far(a) - far(b))[Math.min(1, this.dice(2, 95, s))];
        if (i === undefined) return;
        taken.add(i);
        this.tips[s] = i;
        this.goods[i][0] = LOOT_TIERS[3][this.dice(LOOT_TIERS[3].length, 96, s)];
        this.goods[i].sort(byWorth);
        // Den Ort erfährt nur der Trupp selbst (roundInfo)
        this.act('tip', 0, { x: 0, y: 0, z: 0 }, { q: s });
      });
    } else if (k === 'drop') {
      const free = def.drops.map((_, i) => i).filter((i) => !this.pods.some((q) => q.k === i));
      const i = free[this.dice(free.length, 97, this.pods.length)];
      this.pods.push({ k: i, s: 0, t: sim.tick, items: this.draw(DROP_LOOT.odds, DROP_LOOT.n, 340 + i) });
      this.act('drop', 0, def.drops[i]);
      sim.msg('Abwurf im Anflug! Darin liegt nur Episches und Legendäres.', 'warn');
    } else if (k === 'alarm') {
      const v = def.boxes.map((_, i) => i).filter((i) => def.boxes[i].kind === 2);
      const i = v[this.dice(v.length, 98)];
      this.alarm = { i, until: now + CURFEW.alarm };
      this.act('alarm', 0, def.boxes[i].pos);
      sim.msg(`Fehlalarm: Ein Haupttresor steht ${CURFEW.alarm} Sekunden lang offen!`, 'warn');
    } else if (k === 'power') {
      this.power = [sim.tick, sim.tick + CURFEW.power.time * 64];
      this.sound('power', { x: 0, y: 6, z: 0 });
      this.act('power', 0, { x: 0, y: 6, z: 0 });
      sim.msg(`Notstrom! ${CURFEW.power.time} Sekunden Licht: Alle sehen alles, und die Bohrer laufen doppelt so schnell.`, 'warn');
    } else {
      const at = this.hiddenPoint(null),
        n = this.horde.add(at, 2, 1, 2);
      n.hp = n.maxHp = CURFEW.guard.hp[0] + CURFEW.guard.hp[1] * this.prey().length;
      n.extra = true;
      this.boss = n.id;
      this.act('guard', 0, at.pos);
      sim.msg('Der Nachtwächter ist wach. Er trägt drei Fundstücke bei sich.', 'warn');
    }
  }

  private guardDown(n: Npc, by: SimPlayer | null) {
    this.boss = 0;
    this.drop(n.move.pos, this.draw(GUARD_LOOT.odds, GUARD_LOOT.n, 360));
    if (by) this.purse(by.id).stats.guard++;
    this.act('guard', 2, n.move.pos, by ? { p: by.id } : undefined);
    this.sim.msg('Der Nachtwächter liegt am Boden – seine Beute auch.', 'round');
  }

  /** Das Nachtauge verrät alle paar Sekunden, wo es ist */
  private watchEye(now: number) {
    const e = this.eye;
    if (!e) return;
    const p = e.id ? this.sim.players.get(e.id) : undefined;
    if (p && !p.safe && now - e.t >= CURFEW.eyePing) {
      e.at = { ...p.move.pos };
      e.t = now;
    }
  }

  // ---------------------------------------------------------------- Einstieg, Tod, Wiederkehr

  onJoin(p: SimPlayer) {
    const count = SQUADS.map((_, s) => [...this.sim.players.values()].filter((o) => o !== p && o.squad === s).length);
    p.squad = count.findIndex((n) => n < CURFEW.squadSize);
    if (p.squad < 0) p.squad = count.indexOf(Math.min(...count));
    p.look = p.squad;
    p.team = 1;
    const u = this.purse(p.id);
    u.kit = [...KITS[count[p.squad] % KITS.length]];
    this.pick(u, p.bot ? [0, 1, 3][this.dice(3, 99, p.id)] : 0);
    if (this.stage <= 1) this.spawnHuman(p);
    else {
      p.team = 2;
      p.respawnAt = this.sim.time + 2;
    }
  }

  onLeave(p: SimPlayer) {
    this.using.delete(p.id);
    if (this.seats.includes(p.id) && this.stage < 4) this.seats = this.seats.filter((id) => id !== p.id);
    this.rebirth = this.rebirth.filter((b) => b.id !== p.id);
    if (p.alive && !p.safe) this.drop(p.move.pos, this.purse(p.id).items);
    this.purse(p.id).items = [];
    p.safe = false;
  }

  /** Was die Nacht diesem Spieler bisher gebracht hat (für die laufenden Aufträge) */
  tally(p: SimPlayer): NightTally {
    const u = this.purse(p.id);
    return tallyOf(u.stats, this.result?.players.find((x) => x[0] === p.id) ?? [p.id, p.squad ?? 0, worth(u.saved), u.gold, p.safe ? 1 : 0, u.saved], !!u.stats.won);
  }

  /** Neuer Mensch auf dem Platz eines Bots: Rucksack und Stufe bleiben, die eigene Zählung beginnt neu */
  onSeat(p: SimPlayer, who: 'new' | 'back' | 'bot') {
    this.using.delete(p.id);
    if (who === 'bot') {
      if (this.stage >= 2 && p.team === 1 && p.alive && !p.safe) p.light = true;
      return;
    }
    this.minds.delete(p.id);
    if (who === 'back') return;
    this.purse(p.id).stats = nightStats();
    if (this.stage === 0) this.spawnHuman(p);
  }

  /** Welcher Trupp wo einsteigt, wird je Match ausgelost: Kein Ort ist gleich gut */
  entry(squad: number): SpawnPoint[] {
    const { entries } = this.def;
    return entries[(squad + (hash32(this.sim.seed, 23) % entries.length)) % entries.length].at;
  }

  private spawnHuman(p: SimPlayer, at?: SpawnPoint) {
    const u = this.purse(p.id);
    p.team = 1;
    p.zclass = 0;
    p.maxHp = 100;
    p.light = false;
    p.safe = false;
    this.sim.spawnPlayer(p, at ?? this.sim.pickSpawn(1, this.entry(p.squad ?? 0)));
    if (!p.alive) return;
    u.boost = u.lvl = u.catches = 0;
    this.pace(p);
    p.protectUntil = this.stage > 0 ? this.sim.time + CURFEW.protect : 0;
    p.gun = newGunState();
    giveWeapon(p.gun, 'knife');
    for (const w of u.kit) giveWeapon(p.gun, w);
    for (const s of [1, 2] as const) {
      const h = p.gun.slots[s];
      if (h) h.reserve = Math.round(h.reserve * 1.5);
    }
    p.gun.grenades.push('flash', 'frag');
    p.armor = 100;
    p.helmet = true;
    selectBest(p.gun);
    if (this.stage >= 2 && p.bot) p.light = true;
  }

  private spawnInfected(p: SimPlayer) {
    const u = this.purse(p.id);
    p.team = 2;
    p.zclass = 2;
    p.maxHp = CURFEW.hp[0] + CURFEW.hp[1] * this.prey().length + u.lvl * CURFEW.grow.hp;
    p.light = false;
    this.sim.spawnPlayer(p, this.hiddenPoint(p));
    if (!p.alive) return;
    this.pace(p);
    p.leapReady = this.sim.time + 2;
    p.protectUntil = this.sim.time + 1;
    p.gun = newGunState();
    p.gun.slots[1] = p.gun.slots[2] = null;
    p.gun.slots[3] = { id: 'claws', mag: 0, reserve: 0 };
    p.gun.active = 3;
    p.armor = 0;
    p.helmet = false;
    this.sim.events.push({ e: 'infect', v: p.id, a: 0 });
  }

  private returnDead(now: number) {
    for (const p of this.sim.players.values()) {
      if (p.alive || p.team === 0 || now < p.respawnAt || this.stage > 3) continue;
      if (this.stage === 1) this.spawnHuman(p);
      else this.spawnInfected(p);
    }
  }

  onKill(killer: SimPlayer | null, v: SimPlayer, _weapon: string) {
    const u = this.purse(v.id);
    this.using.delete(v.id);
    v.light = false;
    v.respawnAt = this.sim.time + (this.stage >= 2 ? (v.team === 2 && v.bot ? CURFEW.respawnBot + CURFEW.respawnCrowd * this.sim.teamCount(2) : this.stage === 3 ? CURFEW.respawnLate : CURFEW.respawnInfected) : CURFEW.respawn);
    if (killer && killer.team === 1 && killer !== v) this.purse(killer.id).stats[v.team === 1 ? 'humans' : 'zombies']++;
    if (v.team !== 1) return;
    if (killer?.team === 1 && killer !== v && v.squad !== undefined) {
      this.sore[v.squad] = { at: { ...v.move.pos }, until: this.sim.time + 40 };
      this.plans[v.squad].until = 0;
    }
    u.kit = ([1, 2] as const).flatMap((s) => v.gun.slots[s]?.id ?? []);
    if (killer?.zclass && !this.sim.allied(killer, v)) this.caught(killer, v, worth(u.items));
    this.drop(v.move.pos, u.items);
    u.items = [];
    if (this.stage >= 2) this.sim.msg(`${v.name} ist infiziert`, 'info');
  }

  /** Fang: Kopfgeld (mehr für volle Taschen), eine Stufe stärker, beim zweiten Mal zurück ins Leben */
  private caught(k: SimPlayer, v: SimPlayer, value: number) {
    const u = this.purse(k.id),
      n = Math.round((CURFEW.bounty + CURFEW.share * value) * (this.is('moon') ? NIGHT.moonBounty : 1));
    u.gold += n;
    u.catches++;
    u.stats.catches++;
    k.stats.score += Math.round(n / 10);
    if (u.lvl < CURFEW.levels) {
      u.lvl++;
      k.maxHp += CURFEW.grow.hp;
    }
    k.hp = Math.min(k.maxHp, k.hp + 60);
    this.pace(k);
    this.sim.events.push({ e: 'catch', a: k.id, v: v.id, n });
    if (u.catches < CURFEW.reborn || u.back || this.stage > 3) return;
    u.back = true;
    this.rebirth.push({ id: k.id, t: this.sim.time + 1.5 });
  }

  /** Einstieg der Infizierten: außer Sicht, aber nicht weit weg vom nächsten Menschen */
  private hiddenPoint(p: SimPlayer | null): SpawnPoint {
    const prey = this.prey().filter((h) => !p || !this.sim.allied(h, p));
    let best = this.points[0],
      bs = -Infinity;
    for (const s of this.points) {
      let near = 99,
        seen = false;
      const eye = { x: s.pos.x, y: s.pos.y + 1.5, z: s.pos.z };
      for (const h of this.prey()) {
        const d = Math.hypot(h.move.pos.x - s.pos.x, h.move.pos.z - s.pos.z);
        if (prey.includes(h)) near = Math.min(near, d);
        if (d < 14 || (d < 45 && this.sim.world.lineOfSight(eye, this.sim.eyePos(h)))) seen = true;
      }
      const score = -Math.abs(near - 24) - (seen ? 60 : 0) + this.sim.rng() * 14;
      if (score > bs) (bs = score), (best = s);
    }
    return best;
  }

  // ---------------------------------------------------------------- Lärm und Horde

  onNoise(at: Vec3, range: number, by: SimPlayer | null) {
    if (by?.zclass) return;
    this.noise(at, range, by);
  }
  private noise(at: Vec3, r: number, by: SimPlayer | null) {
    if (this.stage < 2 || this.stage > 3) return;
    const t = this.sim.time;
    const old = this.noises.find((n) => Math.hypot(n.at.x - at.x, n.at.z - at.z) < 3 && Math.abs(n.at.y - at.y) < 2);
    if (old) {
      // Ein leises Geräusch überdeckt kein lautes, das noch nachklingt
      if (r >= old.r - (t - old.t) * 8) Object.assign(old, { at: { ...at }, r, t, squad: by?.squad ?? -1 });
      return;
    }
    if (this.noises.length >= MAX_NOISES) this.noises.splice(this.noises.reduce((k, n, i, l) => (n.t < l[k].t ? i : k), 0), 1);
    this.noises.push({ at: { ...at }, r, t, squad: by?.squad ?? -1 });
  }

  private prey(): SimPlayer[] {
    return [...this.sim.players.values()].filter((p) => p.alive && p.team === 1 && !p.safe);
  }

  /** So weit fällt dieser Mensch einem Infizierten der Horde auf */
  private visible(p: SimPlayer): number {
    const { sight } = CURFEW,
      k = this.is('fog') ? NIGHT.fogSight : 1;
    if (this.sim.tick - p.lastFireTick < 40) return sight.shot * k;
    const lit = p.light || !this.dark(p.move.pos);
    if (lit) return sight.light * k;
    return p.move.duck > 0.5 ? sight.crouch : sight.base * k;
  }
  /** Notstrom: Das Licht ist gerade an */
  get lit() {
    return !!this.power && this.sim.tick >= this.power[0] && this.sim.tick < this.power[1];
  }

  /** Nach dem Stromausfall ist nur der Zug hell */
  dark(at: Vec3): boolean {
    if (this.stage < 2 || this.stage > 4 || this.lit) return false;
    if (!this.train) return true;
    const x = trainX(this.def, this.train, this.sim.tick)!;
    return Math.abs(at.x - x) > this.def.train.length / 2 + 6 || Math.abs(at.z - this.def.train.z) > 9 || at.y > 5;
  }

  private updateHorde(dt: number, now: number) {
    const { sim, horde } = this,
      { nav } = sim;
    const prey = this.prey();
    if (now - this.fieldAt > 0.4) {
      this.fieldAt = now;
      this.noises = this.noises.filter((n) => now - n.t < CURFEW.memory);
      this.hear = this.noises.length
        ? nav.distanceField(
            this.noises.map((n) => nav.nearest(n.at, 4, true)),
            EARSHOT,
            this.noises.map((n) => EARSHOT - n.r + (now - n.t) * 2),
          )
        : null;
      this.chase = nav.distanceField(
        prey.map((h) => nav.nearest(h.move.pos, 4, true)),
        34,
      );
    }
    // Zahl der Horde: wächst über den Stromausfall, zum Zug kommen noch mehr
    const since = (sim.tick - this.stageTick) / 64;
    const ramp = this.stage === 2 ? 0.45 + 0.55 * Math.min(1, since / (CURFEW.dark * 0.6)) : 1.2;
    const want = this.stage > 3 ? 0 : Math.round((6 + prey.length * 1.1) * ramp);
    if (sim.tick % 24 === 0 && horde.alive.filter((n) => !n.extra).length < want) {
      const roll = hash32(horde.nextId, 5, sim.seed) % 100;
      horde.add(this.hiddenPoint(null), roll < 72 ? 0 : roll < 95 ? 1 : 2, 0.85, roll);
    }
    horde.sweep();
    if (this.minds.size > horde.list.length + 8) for (const id of this.minds.keys()) if (!horde.list.some((n) => n.id === id)) this.minds.delete(id);

    const seen = prey.map((p) => this.visible(p));
    for (const n of horde.list) {
      if (!n.alive) continue;
      n.cd -= dt;
      let m = this.minds.get(n.id);
      if (!m) this.minds.set(n.id, (m = { prey: null, lookAt: 0, path: [], i: 0, until: 0 }));
      const at = n.move.pos;
      const far = (h: SimPlayer) => Math.hypot(h.move.pos.x - at.x, h.move.pos.z - at.z);
      if (now >= m.lookAt) {
        m.lookAt = now + 0.2 + (n.id % 4) * 0.02;
        // Wen er schon verfolgt, verliert er nicht so leicht aus den Augen
        const was = m.prey && m.prey.alive && !m.prey.safe && m.prey.team === 1 && far(m.prey) < 16 ? m.prey : null;
        m.prey = null;
        let bd = Infinity;
        prey.forEach((h, k) => {
          const d = far(h);
          if (d >= bd || d > (h === was ? Math.max(16, seen[k]) : seen[k])) return;
          if (Math.abs(h.move.pos.y - at.y) > 3 && d < 6) return;
          if (d > 2.5 && h !== was && !sim.world.lineOfSight({ ...at, y: at.y + 1.5 }, { ...h.move.pos, y: h.move.pos.y + 1.2 })) return;
          bd = d;
          m!.prey = h;
        });
      }
      let goal: Vec3 | null = null,
        speed = 1;
      const h = m.prey;
      const node = horde.nodeOf(n);
      const slope = (f: Float32Array) => {
        const next = nav.downhill(nav.downhill(node, f), f);
        return next === node ? null : nav.pos(next);
      };
      if (h) {
        const d = far(h);
        if (d < 5 && Math.abs(h.move.pos.y - at.y) < 1 && sim.world.lineOfSight({ ...at, y: at.y + 0.5 }, { ...h.move.pos, y: h.move.pos.y + 0.5 })) goal = h.move.pos;
        else if (node >= 0 && this.chase) goal = slope(this.chase);
      } else if (node >= 0 && this.hear && this.hear[node] < EARSHOT) {
        goal = slope(this.hear);
        speed = 0.85;
      } else {
        goal = this.roam(n, m, prey, now);
        speed = 0.5;
      }
      const stunned = now < n.stunUntil;
      let forward = 0;
      if (goal && !stunned) {
        n.yaw = anglesFromDir({ x: goal.x - at.x, y: 0, z: goal.z - at.z }).yaw;
        forward = Math.hypot(goal.x - at.x, goal.z - at.z) > 0.6 ? 1 : 0;
      }
      if (h?.alive && !h.safe && far(h) < 1.5 && Math.abs(h.move.pos.y - at.y) < 1.6 && n.cd <= 0 && !stunned) {
        horde.swing(n);
        forward = 0;
        sim.applyDamage(h, Math.round(ZOMBIE_TYPES[n.type].damage * 0.9), 0, null, 'zombie', 'chest', false);
      }
      horde.step(n, forward, speed * (n.id === this.boss ? CURFEW.guard.speed : 1) * (this.is('moon') ? NIGHT.moonSpeed : 1));
    }
  }

  /** Ohne Reiz schlurft er umher, ungefähr dorthin, wo Menschen sind */
  private roam(n: Npc, m: Mind, prey: SimPlayer[], now: number): Vec3 | null {
    const { nav } = this.sim;
    if (m.i >= m.path.length || now > m.until) {
      if (!this.paths) return null;
      this.paths--;
      const h = prey[Math.floor(this.sim.rng() * prey.length)];
      const near = h ? this.points.filter((s) => Math.hypot(s.pos.x - h.move.pos.x, s.pos.z - h.move.pos.z) < 22) : [];
      const pool = near.length ? near : this.points;
      m.path = nav.path(nav.nearest(n.move.pos), nav.nearest(pool[Math.floor(this.sim.rng() * pool.length)].pos, 4, true)) ?? [];
      m.i = 0;
      m.until = now + 14;
    }
    while (m.i < m.path.length) {
      const q = nav.pos(m.path[m.i]);
      if (Math.hypot(q.x - n.move.pos.x, q.z - n.move.pos.z) > 0.8) return q;
      m.i++;
    }
    return null;
  }

  // ---------------------------------------------------------------- Regeln

  inPlay() {
    return this.phase === 'live';
  }
  canMove() {
    return this.phase !== 'freeze' && this.phase !== 'matchend';
  }
  canFire(p: SimPlayer) {
    return this.phase === 'live' && !p.safe && !this.using.has(p.id);
  }
  canBuy(p: SimPlayer) {
    return this.stage === 0 && p.team === 1;
  }
  buyFree() {
    return this.stage === 0;
  }
  allowDamage(a: SimPlayer, v: SimPlayer) {
    if (this.phase !== 'live' || this.stage === 4 || this.sim.allied(a, v)) return 0;
    if (a.team === 1 && v.team === 1) this.feuds.set(this.pair(a, v), this.sim.time);
    return 1;
  }

  private sound(s: SoundId, at: Vec3, p?: number) {
    this.sim.events.push({ e: 'snd', s, x: q2(at.x), y: q2(at.y), z: q2(at.z), ...(p === undefined ? null : { p }) });
  }

  // ---------------------------------------------------------------- Bots: Menschen

  private readonly plans: { i: number; until: number }[] = SQUADS.map(() => ({ i: -1, until: 0 }));
  private readonly flight = new Map<number, { pos: Vec3; until: number }>();
  /** Wo ein Trupp zuletzt jemanden an andere Menschen verloren hat: Dort versucht er es nicht gleich wieder */
  private readonly sore: { at: Vec3; until: number }[] = SQUADS.map(() => ({ at: { x: 0, y: 0, z: 0 }, until: -1 }));

  /** Letzter Schusswechsel zwischen zwei Trupps */
  private readonly feuds = new Map<number, number>();
  private pair(a: SimPlayer, b: SimPlayer) {
    const x = a.squad ?? 0,
      y = b.squad ?? 0;
    return Math.min(x, y) * 4 + Math.max(x, y);
  }

  /**
   * Bots legen sich mit einem anderen Trupp nur an, wenn er nah ist oder zuletzt geschossen hat. Im Dunkeln noch seltener:
   * Jeder Schuss ruft die Infizierten.
   */
  botSpares(p: SimPlayer, foe: SimPlayer) {
    if (p.team !== 1 || foe.team !== 1) return false;
    const d = Math.hypot(foe.move.pos.x - p.move.pos.x, foe.move.pos.z - p.move.pos.z);
    const nerve = 0.7 + (hash32(p.id, 17, this.sim.seed) % 60) / 100;
    const hot = this.sim.time - (this.feuds.get(this.pair(p, foe)) ?? -99) < (this.stage >= 2 ? 1.5 : 2.2);
    // Im Dunkeln lohnt es sich nur für volle Taschen – oder um die letzten Plätze
    const pays = this.stage < 2 || (this.stage === 2 && (this.purse(foe.id).items.includes(NIGHT_EYE) || (worth(this.purse(foe.id).items) >= 380 && this.bold(p.squad ?? 0)))) || (this.train?.[0] === 1 && this.maxSeats - this.seats.length < this.sim.teamCount(1, true));
    return !(d < CURFEW.temper[this.stage >= 2 ? 1 : 0] * nerve && pays) && !(hot && d < (this.stage >= 2 ? 8 : 15));
  }

  /** Wen der Bot nicht im Stehen bekämpft: Infizierte immer, am Zug auch Menschen */
  botRuns(_p: SimPlayer, npc: boolean, foe: SimPlayer | null) {
    return this.phase === 'live' && (npc || !!foe?.zclass || this.train?.[0] === 1);
  }

  /** Wer den Trupp anführt: der Mensch, sonst der erste lebende Bot */
  private leader(squad: number): SimPlayer | null {
    let lead: SimPlayer | null = null;
    for (const p of this.sim.players.values()) if (p.squad === squad && p.team === 1 && p.alive && !p.safe && (!lead || (lead.bot && !p.bot))) lead = p;
    return lead;
  }

  /** Etwa jeder dritte Trupp sucht Streit um Behälter */
  private bold(squad: number) {
    return hash32(this.sim.seed, squad, 41) % 3 === 0;
  }

  /** Ziel eines Trupps: Behälter oder Abwurf (POD_GOAL + Ort) */
  private goalDone(i: number) {
    return i >= POD_GOAL ? !this.pods.some((q) => q.k === i - POD_GOAL && q.s < 2) : this.opened(i) || this.locked(i);
  }
  private goalAt(i: number): Vec3 {
    return i >= POD_GOAL ? this.def.drops[i - POD_GOAL] : this.def.boxes[i].pos;
  }

  private chooseBox(squad: number, now: number): number {
    const plan = this.plans[squad];
    const fresh = this.pods.some((q) => q.s < 2 && (sinceTick(this.sim.tick, q.t) < 1 || plan.until - now < 20)) || (!!this.alarm && this.alarm.until - now > CURFEW.alarm - 1);
    if (plan.i >= 0 && now < plan.until && !this.goalDone(plan.i) && !fresh) return plan.i;
    const lead = this.leader(squad);
    if (!lead) return -1;
    let best = -1,
      bs = Infinity;
    const weigh = (i: number, prize: number, race: boolean) => {
      const at = this.goalAt(i);
      let cost = Math.hypot(at.x - lead.move.pos.x, at.z - lead.move.pos.z) + Math.abs(at.y - lead.move.pos.y) * 4 - prize;
      if (!race) {
        // Wohin schon ein anderer Trupp will, gehen nur Streitlustige
        if (this.plans.some((o, s) => s !== squad && o.i === i && now < o.until)) {
          if (!this.bold(squad)) return;
          cost += 10;
        }
        // ebenso das Viertel eines anderen Trupps
        const home = (s: number) => Math.hypot(this.entry(s)[1].pos.x - at.x, this.entry(s)[1].pos.z - at.z);
        if (SQUADS.some((_, s) => s !== squad && home(s) < home(squad) - 6)) cost += 18;
      }
      // Einem Menschen läuft der Trupp nicht davon
      if (!lead.bot && cost > 26) cost += 60;
      const { sore } = this;
      if (now < sore[squad].until && Math.hypot(at.x - sore[squad].at.x, at.z - sore[squad].at.z) < 16) cost += 40;
      if (i === plan.i && now >= plan.until) cost += 18; // hat zuletzt nicht geklappt
      if (cost < bs) (bs = cost), (best = i);
    };
    this.def.boxes.forEach((c, i) => {
      if (this.opened(i) || this.locked(i)) return;
      weigh(i, [5, 10, 20][c.kind] + (this.tips[squad] === i ? 30 : 0) + (this.alarm?.i === i ? 24 : 0), this.alarm?.i === i);
    });
    // Bei Licht rennen alle zum Abwurf, im Dunkeln nur der nächste Trupp und wer Streit sucht
    for (const q of this.pods) if (q.s < 2) weigh(POD_GOAL + q.k, 34, this.stage < 2);
    // Für die letzten Kisten läuft kein Trupp durch die ganze Stadt
    this.plans[squad] = { i: bs > (lead.bot ? 48 : 60) ? -1 : best, until: now + (bs > 48 ? 10 : 32) };
    return this.plans[squad].i;
  }

  /** Rohrpost auf dem Weg: Wer etwas Gutes hat und nah ist, sichert es */
  private tubeGoal(p: SimPlayer): BotGoal | null {
    const u = this.purse(p.id),
      { pos } = p.move;
    const good = u.items.find((i) => i !== NIGHT_EYE);
    if (u.sent || good === undefined || TREASURE[good].value < 70 || (this.sim.time < 60 && TREASURE[good].value < 150)) return null;
    for (const c of this.def.tubes) {
      const d = Math.hypot(c.pos.x - pos.x, c.pos.z - pos.z);
      if (d > 17 || Math.abs(c.pos.y - pos.y) > 1.5) continue;
      const front = { x: c.pos.x + Math.sin(c.yaw) * 0.8, y: c.pos.y, z: c.pos.z + Math.cos(c.yaw) * 0.8 },
        l = Math.hypot(front.x - pos.x, front.z - pos.z);
      if (l > 0.45) return { pos: front, walk: false, direct: l < 1.6 };
      return { pos: null, use: true, walk: false, look: anglesFromDir({ x: c.pos.x - pos.x, y: 0, z: c.pos.z - pos.z }) };
    }
    return null;
  }

  /** Werkzeuge der Bots: Adrenalin auf der Flucht, Spieluhr gegen eine Gruppe, Thermit am Tresor; Infizierte schreien */
  private botTools(p: SimPlayer, u: Purse, now: number) {
    if (this.phase !== 'live' || p.safe) return;
    const { pos } = p.move;
    if (p.zclass) {
      if (now >= u.cryAt && this.prey().some((h) => !this.sim.allied(h, p) && Math.hypot(h.move.pos.x - pos.x, h.move.pos.z - pos.z) < 20) && this.sim.rng() < 0.2) this.scream(p);
      return;
    }
    if (u.left < 1 || now < u.toolAt) return;
    const { id } = TOOLS[u.tool];
    if (id === 'thermite') {
      const q = this.using.get(p.id);
      if (q && (q.k === 1 || q.k === 2) && this.drilled[q.i] < this.box(q.i).time * 0.5) this.useTool(p, u);
      return;
    }
    if (this.stage < 2) return;
    const foes = [...this.horde.list.filter((n) => n.alive).map((n) => n.move.pos), ...[...this.sim.players.values()].filter((o) => o.alive && o.zclass && !this.sim.allied(o, p)).map((o) => o.move.pos)].filter((q) => Math.hypot(q.x - pos.x, q.z - pos.z) < 13 && Math.abs(q.y - pos.y) < 3);
    if (id === 'stim' && foes.some((q) => Math.hypot(q.x - pos.x, q.z - pos.z) < 5)) this.useTool(p, u);
    if (id === 'lure' && foes.length >= 3) {
      const x = foes.reduce((s, q) => s + q.x, 0) / foes.length - pos.x,
        z = foes.reduce((s, q) => s + q.z, 0) / foes.length - pos.z;
      this.useTool(p, u, { yaw: anglesFromDir({ x, y: 0, z }).yaw, pitch: 0.35 });
    }
  }

  private crewGoal(p: SimPlayer): BotGoal | null {
    if (this.phase !== 'live') return { pos: null, walk: false };
    const now = this.sim.time,
      { pos } = p.move,
      u = this.purse(p.id);
    const d2 = (q: Vec3) => Math.hypot(q.x - pos.x, q.z - pos.z) + Math.abs(q.y - pos.y) * 2;
    if (this.stage >= 3) return this.stationGoal(p, now);
    if (this.stage === 2) {
      const away = this.flee(p, now);
      if (away) return away;
      // rechtzeitig zum Bahnsteig: Wer Beute hat, will mit
      if (this.stageEnd - now < 34 && u.items.length) return this.waitGoal(p);
    }
    const post = this.tubeGoal(p);
    if (post) return post;
    const room = (b: Bag) => u.items.length < CURFEW.bag || TREASURE[b.items[0]].value > TREASURE[u.items[u.items.length - 1]].value;
    const lying = (r: number) => this.bags.filter(room).map((b) => ({ b, d: d2(b.at) })).filter((x) => x.d < (x.b.items.includes(NIGHT_EYE) ? 40 : r)).sort((a, b) => a.d - b.d)[0];
    const bag = lying(this.using.has(p.id) ? 2.5 : 14);
    if (bag) return { pos: bag.b.at, walk: false };
    const i = this.chooseBox(p.squad ?? 0, now);
    const crew = [...this.sim.players.values()].filter((o) => o.squad === p.squad && o.team === 1 && o.alive && !o.safe);
    const rank = crew.filter((o) => o.bot).indexOf(p);
    if (i < 0) {
      const lead = this.leader(p.squad ?? 0);
      if (lead && lead !== p) return this.guard(p, lead.move.pos, rank);
      // Nichts zum Bohren: durch die Straßen streifen und Fundstücke mitnehmen
      const far = this.stage < 2 || this.stageEnd - now > 50 ? lying(45) : undefined;
      return far ? { pos: far.b.at, walk: false } : this.hide(p);
    }
    const at = this.goalAt(i),
      yaw = i >= POD_GOAL ? anglesFromDir({ x: pos.x - at.x, y: 0, z: pos.z - at.z }).yaw : this.def.boxes[i].yaw,
      c = { pos: at };
    const ahead = i >= POD_GOAL ? dirFromAngles(yaw, 0) : { x: Math.sin(yaw), z: Math.cos(yaw) },
      front = { x: at.x + ahead.x * 1.1, y: at.y, z: at.z + ahead.z * 1.1 };
    // Der Abwurf hängt noch in der Luft: mit Abstand warten
    if (i >= POD_GOAL && this.pods.some((q) => q.k === i - POD_GOAL && q.s === 0)) return this.guard(p, at, rank + 0.5);
    // Einer bohrt (wer noch Platz hat), die anderen passen auf
    const worker = crew.filter((o) => o.bot).sort((a, b) => this.purse(a.id).items.length - this.purse(b.id).items.length || a.id - b.id)[0];
    const human = crew.find((o) => !o.bot && Math.hypot(o.move.pos.x - front.x, o.move.pos.z - front.z) < 2.2);
    if (worker !== p || human) return this.guard(p, front, rank);
    const d = Math.hypot(front.x - pos.x, front.z - pos.z);
    if (d > 0.55 || Math.abs(front.y - pos.y) > 1) return { pos: front, walk: false, direct: d < 1.6 && Math.abs(front.y - pos.y) < 0.5 };
    return { pos: null, use: true, walk: false, look: anglesFromDir({ x: c.pos.x - pos.x, y: -0.5, z: c.pos.z - pos.z }) };
  }

  /** Um einen Punkt herum stehen und nach außen schauen */
  private guard(p: SimPlayer, at: Vec3, k: number): BotGoal {
    const { nav } = this.sim;
    const a = ((k * 2 + 1) / 3) * Math.PI + (p.squad ?? 0);
    const want = { x: at.x + Math.sin(a) * 3, y: at.y, z: at.z + Math.cos(a) * 3 };
    const n = nav.nearest(want, 3, true),
      near = n >= 0 ? nav.pos(n) : at,
      // nie auf dem Gleis warten
      q = this.onTrack(near, 0.5) ? at : near;
    if (Math.hypot(q.x - p.move.pos.x, q.z - p.move.pos.z) > 1.4 || Math.abs(q.y - p.move.pos.y) > 1.2) return { pos: q, walk: false };
    const sweep = Math.sin(this.sim.time * 0.7 + p.id) * 0.9;
    return { pos: null, walk: true, look: { yaw: anglesFromDir({ x: q.x - at.x, y: 0, z: q.z - at.z }).yaw + sweep, pitch: 0 } };
  }

  /** Nichts mehr zu holen: im eigenen Viertel bleiben, bis der Strom ausfällt bzw. der Zug kommt */
  private hide(p: SimPlayer): BotGoal {
    const at = this.entry(p.squad ?? 0);
    return this.guard(p, at[p.id % at.length].pos, p.id % 3);
  }

  private stands: Vec3[] = [];
  /** Auf den Zug warten: jeder Trupp an seiner Ecke rund um den Bahnsteig, nicht auf dem Gleis */
  private waitGoal(p: SimPlayer): BotGoal {
    if (!this.stands.length) {
      const f = this.platform(),
        { nav } = this.sim;
      // gleich weite Wege, damit kein Trupp einen besseren Platz hat
      const walk = nav.distanceField([nav.nearest(f, 4, true)], 60);
      const near = this.points
        .map((s) => ({ s, d: walk[nav.nearest(s.pos)] ?? 99 }))
        .filter((o) => o.d > 15 && o.d < 45 && o.s.pos.y < 1.5)
        .sort((a, b) => Math.abs(a.d - 26) - Math.abs(b.d - 26));
      for (let gap = 16; this.stands.length < CURFEW.squads && gap > 0; gap -= 4)
        for (const { s } of near) if (this.stands.length < CURFEW.squads && this.stands.every((o) => Math.hypot(o.x - s.pos.x, o.z - s.pos.z) > gap)) this.stands.push(s.pos);
      if (!this.stands.length) this.stands.push(f);
    }
    return this.guard(p, this.stands[((p.squad ?? 0) + (hash32(this.sim.seed, 29) % 4)) % this.stands.length], p.id % 3);
  }

  private stationGoal(p: SimPlayer, now: number): BotGoal {
    if (this.train?.[0] !== 1 || this.seats.length >= this.maxSeats) return this.flee(p, now) ?? this.waitGoal(p);
    const doors = trainDoors(this.def).sort((a, b) => Math.hypot(a.x - p.move.pos.x, a.z - p.move.pos.z) - Math.hypot(b.x - p.move.pos.x, b.z - p.move.pos.z));
    const d = doors[0],
      l = Math.hypot(d.x - p.move.pos.x, d.z - p.move.pos.z);
    if (l > 1.2) return { pos: d, walk: false, direct: l < 3 };
    return { pos: null, use: true, board: true, walk: false, look: anglesFromDir({ x: 0, y: 0, z: -this.def.train.side }) };
  }

  /** Infizierte zu nah: auf freie Fläche ausweichen, die von ihnen wegführt */
  private flee(p: SimPlayer, now: number): BotGoal | null {
    const run = this.flight.get(p.id);
    const { pos } = p.move;
    if (run && now < run.until && Math.hypot(run.pos.x - pos.x, run.pos.z - pos.z) > 0.9) return { pos: run.pos, walk: false };
    const foes: Vec3[] = [];
    for (const n of this.horde.list) if (n.alive && Math.hypot(n.move.pos.x - pos.x, n.move.pos.z - pos.z) < 9 && Math.abs(n.move.pos.y - pos.y) < 2) foes.push(n.move.pos);
    for (const o of this.sim.players.values()) if (o.alive && o.zclass && !this.sim.allied(o, p) && Math.hypot(o.move.pos.x - pos.x, o.move.pos.z - pos.z) < 11 && Math.abs(o.move.pos.y - pos.y) < 2) foes.push(o.move.pos);
    const near = (q: Vec3) => foes.reduce((d, f) => Math.min(d, Math.hypot(f.x - q.x, f.z - q.z)), 20);
    if (!foes.length || near(pos) > (foes.length > 1 ? 5 : 3.6)) {
      this.flight.delete(p.id);
      return null;
    }
    const { nav } = this.sim,
      me = nav.nearest(pos);
    if (me < 0) return null;
    let best = -1,
      bs = -Infinity;
    for (const n of nav.around(me, 7)) {
      if (!nav.ground[n] || nav.blocked[n] || Math.abs(nav.ys[n] - pos.y) > 1.2) continue;
      const q = nav.pos(n),
        l = Math.hypot(q.x - pos.x, q.z - pos.z);
      if (l < 3) continue;
      const s = near(q) + (nav.adj[n].length >= 8 ? 1 : 0) + near({ x: (q.x + pos.x) / 2, y: q.y, z: (q.z + pos.z) / 2 }) * 0.5;
      if (s > bs && this.sim.world.lineOfSight({ ...pos, y: pos.y + 0.6 }, { ...q, y: q.y + 0.6 })) (bs = s), (best = n);
    }
    if (best < 0) return null;
    this.flight.set(p.id, { pos: nav.pos(best), until: now + 1.2 });
    return { pos: nav.pos(best), walk: false };
  }

  // ---------------------------------------------------------------- Bots: Infizierte

  private readonly scent = new Map<number, { pos: Vec3; until: number }>();

  /** Infizierte Bots: wen sie sehen, sonst dem Lärm nach, sonst ungefähr dorthin, wo Menschen sind */
  private huntGoal(p: SimPlayer): BotGoal {
    const now = this.sim.time,
      { pos } = p.move;
    const prey = this.prey().filter((h) => !this.sim.allied(h, p));
    const far = (q: Vec3) => Math.hypot(q.x - pos.x, q.z - pos.z) + Math.abs(q.y - pos.y) * 2;
    let best: SimPlayer | null = null,
      bd = Infinity;
    for (const h of prey) if (far(h.move.pos) < bd) (bd = far(h.move.pos)), (best = h);
    // Er merkt nur, wer nah ist, Licht trägt oder Lärm macht – auch ein Bot sieht nicht durch Wände
    if (best && (bd < 5 || (bd < this.visible(best) * 1.4 && this.sim.world.lineOfSight(this.sim.eyePos(p), this.sim.eyePos(best))))) return { pos: best.move.pos, walk: false, use: bd > 4 && bd < 11 && now >= (p.leapReady ?? 0) };
    const old = this.scent.get(p.id);
    if (old && now < old.until && far(old.pos) > 2.5) return { pos: old.pos, walk: false };
    const loud = this.noises.filter((n) => n.squad !== p.squad && far(n.at) < n.r * 1.3).sort((a, b) => far(a.at) - far(b.at))[0];
    let to = loud?.at;
    // Der Träger des Nachtauges verrät sich: Ein Teil geht darauf los
    if (!to && this.eye?.id && !this.sim.allied(this.sim.players.get(this.eye.id)!, p) && hash32(p.id, Math.floor(now / 9)) % 3 === 0) to = this.eye.at;
    if (!to && best) {
      const near = this.points.filter((s) => Math.hypot(s.pos.x - best!.move.pos.x, s.pos.z - best!.move.pos.z) < 16);
      to = near[Math.floor(this.sim.rng() * near.length)]?.pos ?? best.move.pos;
    }
    if (!to) return { pos: null, walk: false };
    this.scent.set(p.id, { pos: { ...to }, until: now + (loud ? 3 : 6) });
    return { pos: to, walk: false };
  }

  // ---------------------------------------------------------------- Anzeige

  private info(p: SimPlayer | null): CurfewInfo {
    const now = this.sim.time,
      u = p ? this.purse(p.id) : null;
    const out: CurfewInfo = {
      st: this.stage,
      bag: u ? [...u.items] : [],
      safe: u ? [...u.saved] : [],
      gold: u?.gold ?? 0,
      sum: p?.squad === undefined ? 0 : [...this.sim.players.values()].reduce((s, o) => (o.squad === p.squad ? s + worth(this.purse(o.id).items) + worth(this.purse(o.id).saved) + this.purse(o.id).gold : s), 0),
      free: this.maxSeats - this.seats.length,
      seats: this.maxSeats,
      humans: this.sim.teamCount(1, true),
      zombies: this.sim.teamCount(2, true) + this.horde.alive.length,
    };
    if (p && u && p.team === 1 && this.stage < 4) {
      out.tool = [u.tool, u.left, Math.ceil(Math.max(0, u.toolAt - now))];
      if (u.sent) out.sent = 1;
      const tip = this.tips[p.squad ?? 0];
      if (tip >= 0 && !this.opened(tip)) out.tip = tip;
    }
    const spot = (q: Vec3, y: number, k: number): [number, number, number, number] => [q2(q.x), q2(q.y + y), q2(q.z), k];
    if (this.eye && p && this.eye.id !== p.id && this.stage < 4 && !this.sim.players.get(this.eye.id)?.safe) out.eye = spot(this.eye.at, this.eye.id ? 1.5 : 0.4, this.eye.id);
    if (p?.alive && u && p.team === 1 && !p.safe && this.phase === 'live') {
      const r = this.inReach(p);
      if (r) {
        const on = this.using.get(p.id),
          t = on && on.k === r.k ? on.t : 0;
        out.use = [r.k, q2(r.k === 3 ? t / CURFEW.board : r.k === 5 ? t / CURFEW.drop.open : r.k === 6 ? t / CURFEW.tube.time : this.drilled[r.i] / this.box(r.i).time), r.i];
        if (on?.chk && on.k === r.k) out.chk = [on.chk.at, on.chk.pos, on.chk.done || on.chk.last ? on.chk.last : 0, on.chk.lastTick, this.hits[r.i]];
      }
      if (now < u.sonar) {
        const { range } = TOOL.sonar,
          near = (q: Vec3) => Math.hypot(q.x - p.move.pos.x, q.z - p.move.pos.z) < range;
        out.scan = [
          ...[...this.sim.players.values()].filter((o) => o.alive && !o.safe && !this.sim.allied(o, p) && near(o.move.pos)).map((o) => spot(o.move.pos, 1.2, o.zclass ? 2 : 1)),
          ...this.horde.list.filter((n) => n.alive && near(n.move.pos)).map((n) => spot(n.move.pos, 1.2, 2)),
          ...this.def.boxes.flatMap((c, i) => (!this.opened(i) && near(c.pos) ? [spot(c.pos, 0.8, 10 + bestTier(this.goods[i]))] : [])),
        ];
      }
    }
    if (p?.zclass && p.alive && u) {
      out.leap = Math.round(Math.max(0, (p.leapReady ?? 0) - now) * 10) / 10;
      out.lvl = u.lvl;
      out.cry = Math.ceil(Math.max(0, u.cryAt - now));
      if (!u.back && this.stage <= 3) out.need = Math.max(0, CURFEW.reborn - u.catches);
      const hear = this.noises.filter((n) => now - n.t < 2.5 && n.r >= 9 && n.squad !== p.squad && Math.hypot(n.at.x - p.move.pos.x, n.at.z - p.move.pos.z) < n.r * 1.6);
      if (hear.length) out.hear = hear.slice(-6).map((n) => [Math.round(n.at.x), Math.round(n.at.y), Math.round(n.at.z), Math.round(Math.min(1, n.r / 46) * 10) / 10]);
      const seen = [...this.marks].flatMap(([id, t]) => {
        const h = this.sim.players.get(id);
        return now < t && h?.alive && h.team === 1 && !h.safe && !this.sim.allied(h, p) ? [spot(h.move.pos, 1.2, 1)] : [];
      });
      if (seen.length) out.scan = seen;
    }
    if (p && !p.alive && this.phase === 'live' && this.stage <= 3) out.back = Math.ceil(Math.max(0, p.respawnAt - now));
    if (this.result) out.res = this.result;
    return out;
  }

  roundInfo(p: SimPlayer | null = null): RoundInfo {
    const { train } = this.def;
    const open = this.stage === 3 && !!this.train;
    const label = ['Ausrüsten – gleich geht es los', 'Holt Beute, bevor der Strom ausfällt', 'Stromausfall – sie laufen dem Lärm nach', this.train?.[0] === 1 ? `Einsteigen! Nur ${this.maxSeats === 4 ? 'vier' : 'sechs'} Plätze` : 'Der letzte Zug fährt ein', 'Der Zug fährt ab', 'Abrechnung'][this.stage];
    return {
      phase: this.phase,
      timeLeft: Math.round(Math.max(0, this.stageEnd - this.sim.time) * 10) / 10,
      round: 1,
      score: [0, 0],
      objective: { label, progress: this.stage / 5, timer: 0, stage: this.stage, stages: 5 },
      bomb: open && !p?.safe ? { state: 5, x: train.stop, y: 1.6, z: train.z + (train.half + 0.5) * train.side, carrier: 0, timer: 0, site: '', defuser: 0, progress: 0 } : undefined,
      ...(this.stage === 0 && this.sim.waiting > 0 ? { wait: this.sim.waiting } : null),
      canBuy: !!p && this.canBuy(p),
      cf: this.info(p),
      winner: this.phase === 'roundend' || this.phase === 'matchend' ? 0 : undefined,
      reason: undefined,
    };
  }
}

