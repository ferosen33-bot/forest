import { TICK_DT } from '../../config';
import { giveWeapon, newGunState, selectBest } from '../../gunplay';
import { anglesFromDir, dirFromAngles, hash32, q2, type Vec3 } from '../../math';
import type { Phase, RoundInfo, SoundId } from '../../protocol';
import { WEAPON_BY_ID } from '../../weapons';
import type { CurfewDef, SpawnPoint } from '../../world/types';
import type { Simulation } from '../Simulation';
import { BOXES, CF_BASE, CF_TRAIN, CURFEW, seatPos, SQUADS, trainDoors, trainX, type BagSnap, type CurfewInfo, type CurfewResult, type CurfewStage } from '../curfew';
import { Horde, zombieLeap, ZOMBIE_TYPES, type Npc } from '../horde';
import { openPoints } from '../openPoints';
import type { GameMode, SimPlayer } from '../types';

interface Purse {
  /** Beute im Rucksack, im Zug gesicherte Beute, Kopfgeld */
  bag: number;
  saved: number;
  gold: number;
  kit: string[];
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
type Reach = { door: true } | { door?: undefined; i: number; locked: boolean };
type BotGoal = { pos: Vec3 | null; use?: boolean; walk: boolean; direct?: boolean; look?: { yaw: number; pitch: number }; board?: boolean };

/** Geräusche: höchstens so viele gleichzeitig; Wegkosten, bis zu denen die Horde etwas hören kann */
const MAX_NOISES = 24,
  EARSHOT = 60;
/** Waffen der Bots je Platz im Trupp */
const KITS = [
  ['p9', 'ak'],
  ['p9', 'mako'],
  ['vector45', 'breacher'],
];

/**
 * SPERRSTUNDE: Vier Dreiertrupps steigen in dieselbe gesperrte Stadt ein und holen Beute. Dann fällt der Strom aus,
 * Infizierte kommen und laufen dem Lärm nach. Wer stirbt, verliert seine Beute und spielt als Infizierter weiter.
 * Im letzten Zug sind sechs Plätze für zwölf Leute.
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
  bags: { id: number; at: Vec3; n: number }[] = [];
  /** Spieler im Zug */
  seats: number[] = [];
  train: [0 | 1 | 2, number] | undefined;
  result: CurfewResult | null = null;
  private stageTick = 0;
  private stageEnd: number = CURFEW.prep;
  private nextBag = 1;
  private readonly purses = new Map<number, Purse>();
  private readonly using = new Map<number, { door: boolean; i: number; t: number }>();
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
  }

  start() {
    const { sim } = this;
    // Behälter stehen von Beginn an da, deshalb kennt sie auch das Wegenetz
    sim.world.setPart(CF_BASE, true);
    const { train } = this.def;
    this.lane = sim.nav.nodesOverlapping({ x: train.portal, y: 0, z: train.z - train.half - 0.2 }, { x: train.stop + train.length / 2, y: 2, z: train.z + train.half + 0.2 });
    this.points = openPoints(sim).filter((s) => !this.onTrack(s.pos, 1.5));
    this.horde.install();
    sim.infectOrDamage = (z, v, dmg) => sim.applyDamage(v, CURFEW.claw[dmg >= 65 ? 1 : 0] * (v.armor > 0 ? 0.75 : 1), v.armor > 0 ? 12 : 0, z, 'claws', 'chest', false);
    sim.botGoal = (p) => (p.team === 2 ? this.huntGoal(p) : this.crewGoal(p));
    sim.decorateSnapshot = (snap) => {
      const npc = this.horde.snapshot();
      if (npc) snap.npc = npc;
      snap.cf = {
        s: this.stage,
        t: this.stageTick,
        b: this.drilled.map((d, i) => Math.min(100, Math.floor((d / this.box(i).time) * 100))),
        ...(this.bags.length ? { g: this.bags.map((b): BagSnap => [b.id, Math.round(b.at.x * 100), Math.round(b.at.y * 100), Math.round(b.at.z * 100), b.n]) } : null),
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
    this.paths = 2;
    if (this.phase === 'live') {
      this.gather();
      this.returnDead(now);
      if (this.stage >= 2) this.updateHorde(dt, now);
    }
    this.rideAlong();
    if (this.stage === 3) this.runTrain(now);
    if (this.stage === 2 || this.stage === 3) {
      if (![...this.sim.players.values()].some((p) => p.team === 1 && p.alive && !p.safe)) return this.seats.length ? this.depart('Alle anderen sind infiziert') : this.finish();
    }
    if (now < this.stageEnd) return;
    if (this.stage === 0) {
      this.phase = 'live';
      this.go(1, CURFEW.heist);
      this.sim.events.push({ e: 'round', phase: 'live' });
      this.sim.msg('Sperrstunde: Holt Beute aus Kisten und Tresoren. Achtung, Bohren ist laut.', 'round');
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
    // Wer gerade auf den Wiedereinstieg wartet, kommt noch einmal als Mensch zurück
    for (const p of this.sim.players.values()) {
      if (p.team === 1 && !p.alive) this.spawnHuman(p);
      if (p.bot && p.team === 1) p.light = true;
    }
    this.sound('blackout', { x: 0, y: 6, z: 0 });
    this.sim.msg('Stromausfall! Die Haupttresore sind offen – aber jetzt kommen die Infizierten. Sie laufen dem Lärm nach.', 'warn');
  }

  private callTrain() {
    this.go(3, CURFEW.train + CURFEW.arrive);
    this.train = [0, this.sim.tick];
    for (const n of this.lane) this.sim.nav.blocked[n] = 1;
    this.sound('horn', { x: this.def.train.portal, y: 2, z: this.def.train.z });
    this.sound('train', { x: this.def.train.stop, y: 1, z: this.def.train.z });
    this.sim.msg('Der letzte Zug kommt: sechs Plätze! Einsteigen mit E an der Tür.', 'warn');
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
      if (this.seats.length >= CURFEW.seats && now < this.stageEnd - 2) this.stageEnd = now + 2;
    }
  }

  private depart(why: string) {
    this.go(4, CURFEW.out);
    if (this.train) {
      this.train = [2, this.sim.tick];
      this.sim.world.setPart(CF_TRAIN, false);
      this.sound('horn', this.platform());
      this.sound('train', this.platform());
    }
    const n = this.seats.length;
    this.sim.msg(`${n >= CURFEW.seats ? 'Alle Plätze besetzt' : why} – ${n === 1 ? 'einer fährt' : `${n} fahren`} mit. Alle anderen bleiben zurück.`, 'round');
    for (const id of this.seats) {
      const u = this.purse(id);
      u.saved += u.bag;
      u.bag = 0;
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
    for (const p of this.sim.players.values()) {
      if (p.squad === undefined) continue;
      const u = this.purse(p.id),
        in_ = this.seats.includes(p.id);
      squads[p.squad][0] += u.saved;
      squads[p.squad][1] += u.gold;
      squads[p.squad][2] += +in_;
      players.push([p.id, p.squad, u.saved, u.gold, in_ ? 1 : 0]);
    }
    const total = squads.map((s) => s[0] + s[1]);
    const best = Math.max(...total);
    const first = total.indexOf(best);
    // Gleichstand: Es zählt, wer mehr Leute im Zug hatte
    const tied = squads.map((s, i) => (total[i] === best ? s[2] : -1));
    const lead = Math.max(...tied);
    return { win: best <= 0 ? -1 : tied.filter((v) => v === lead).length > 1 ? -1 : total.filter((v) => v === best).length > 1 ? tied.indexOf(lead) : first, squads, players };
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
    if (this.seats.length >= CURFEW.seats || p.safe) return;
    this.seats.push(p.id);
    p.safe = true;
    p.light = false;
    p.gun.zoom = -1;
    p.gun.reloadEnd = 0;
    p.stats.score += 5;
    this.rideAlong();
    this.sound('door', p.move.pos);
    this.sim.msg(`${p.name} sitzt im Zug (${this.seats.length}/${CURFEW.seats})`, 'info');
  }

  // ---------------------------------------------------------------- Beute

  private purse(id: number): Purse {
    let u = this.purses.get(id);
    if (!u) this.purses.set(id, (u = { bag: 0, saved: 0, gold: 0, kit: [] }));
    return u;
  }
  /** Beute eines Spielers (Tests, Anzeige) */
  loot(id: number): Readonly<Purse> {
    return this.purse(id);
  }
  private give(p: SimPlayer, n: number) {
    const u = this.purse(p.id);
    u.bag += n;
    p.speedBonus = 1 - u.bag * CURFEW.weight;
    p.stats.score += n;
  }
  private box(i: number) {
    return BOXES[this.def.boxes[i].kind];
  }
  opened(i: number) {
    return this.drilled[i] >= this.box(i).time;
  }
  private locked(i: number) {
    return this.def.boxes[i].kind === 2 && this.stage < 2;
  }

  private drop(at: Vec3, n: number) {
    if (n <= 0) return;
    const near = this.bags.find((b) => Math.hypot(b.at.x - at.x, b.at.z - at.z) < 0.8 && Math.abs(b.at.y - at.y) < 1);
    if (near) near.n += n;
    else this.bags.push({ id: this.nextBag++, at: { ...at }, n });
  }

  /** Beutel einsammeln: hinlaufen genügt */
  private gather() {
    for (const b of this.bags) {
      let who: SimPlayer | null = null,
        wd: number = CURFEW.pickup;
      for (const p of this.sim.players.values()) {
        if (!p.alive || p.team !== 1 || p.safe || Math.abs(p.move.pos.y - b.at.y) > 1.3 || this.purse(p.id).bag >= CURFEW.bag) continue;
        const d = Math.hypot(p.move.pos.x - b.at.x, p.move.pos.z - b.at.z);
        if (d < wd) (wd = d), (who = p);
      }
      if (!who) continue;
      const n = Math.min(b.n, CURFEW.bag - this.purse(who.id).bag);
      b.n -= n;
      this.give(who, n);
      this.sound('loot', b.at, who.id);
    }
    if (this.bags.some((b) => b.n <= 0)) this.bags = this.bags.filter((b) => b.n > 0);
  }

  /** Was dieser Mensch gerade mit E bedienen kann */
  private inReach(p: SimPlayer): Reach | null {
    const { pos } = p.move;
    if (this.train?.[0] === 1 && this.stage === 3 && this.seats.length < CURFEW.seats && trainDoors(this.def).some((d) => Math.hypot(d.x - pos.x, d.z - pos.z) < CURFEW.reach - 0.1 && pos.y < 1.5)) return { door: true };
    const look = dirFromAngles(p.yaw, 0);
    let best = -1,
      bd = 9;
    this.def.boxes.forEach((c, i) => {
      if (this.opened(i)) return;
      const dx = c.pos.x - pos.x,
        dz = c.pos.z - pos.z,
        d = Math.hypot(dx, dz);
      if (d > CURFEW.reach || d >= bd || Math.abs(c.pos.y - pos.y) > 1.2 || (dx * look.x + dz * look.z) / (d || 1) < 0.3) return;
      best = i;
      bd = d;
    });
    return best < 0 ? null : { i: best, locked: this.locked(best) };
  }

  onUse(p: SimPlayer, holding: boolean) {
    if (p.team === 2) {
      if (holding && p.zclass && this.phase === 'live') zombieLeap(this.sim, p, CURFEW.leapCooldown);
      return;
    }
    const r = holding && this.phase === 'live' ? this.inReach(p) : null;
    if (!r || (!r.door && r.locked)) {
      this.using.delete(p.id);
      return;
    }
    let u = this.using.get(p.id);
    if (!u || u.door !== !!r.door || (!r.door && u.i !== r.i)) this.using.set(p.id, (u = { door: !!r.door, i: r.door ? -1 : r.i, t: 0 }));
    u.t += TICK_DT;
    if (r.door) {
      if (u.t >= CURFEW.board) {
        this.using.delete(p.id);
        this.board(p);
      }
      return;
    }
    const { i } = r,
      c = this.def.boxes[i],
      k = this.box(i);
    this.drilled[i] += TICK_DT;
    if (this.sim.time - this.drillAt[i] >= 0.5) {
      this.drillAt[i] = this.sim.time;
      this.sound('drill', { x: c.pos.x, y: c.pos.y + k.h * 0.6, z: c.pos.z }, p.id);
      this.noise(c.pos, k.noise, p);
    }
    if (this.drilled[i] < k.time) return;
    this.drilled[i] = k.time;
    this.using.delete(p.id);
    const n = Math.min(k.loot, CURFEW.bag - this.purse(p.id).bag);
    this.give(p, n);
    this.drop({ x: c.pos.x + Math.sin(c.yaw) * 1.05, y: c.pos.y, z: c.pos.z + Math.cos(c.yaw) * 1.05 }, k.loot - n);
    this.sound('vault', { x: c.pos.x, y: c.pos.y + k.h * 0.5, z: c.pos.z }, p.id);
    // Im Behälter liegt auch Munition
    for (const s of [1, 2] as const) {
      const h = p.gun.slots[s],
        def = h && WEAPON_BY_ID[h.id];
      if (h && def) h.reserve = Math.max(h.reserve, Math.min(Math.round(def.reserve * 1.5), h.reserve + def.magSize * 2));
    }
  }

  // ---------------------------------------------------------------- Einstieg, Tod, Wiederkehr

  onJoin(p: SimPlayer) {
    const count = SQUADS.map((_, s) => [...this.sim.players.values()].filter((o) => o !== p && o.squad === s).length);
    p.squad = count.findIndex((n) => n < CURFEW.squadSize);
    if (p.squad < 0) p.squad = count.indexOf(Math.min(...count));
    p.look = p.squad;
    p.team = 1;
    this.purse(p.id).kit = [...KITS[count[p.squad] % KITS.length]];
    if (this.stage <= 1) this.spawnHuman(p);
    else {
      p.team = 2;
      p.respawnAt = this.sim.time + 2;
    }
  }

  onLeave(p: SimPlayer) {
    this.using.delete(p.id);
    if (this.seats.includes(p.id) && this.stage < 4) this.seats = this.seats.filter((id) => id !== p.id);
    p.safe = false;
  }

  /** Welcher Trupp wo einsteigt, wird je Match ausgelost: Kein Ort ist gleich gut */
  entry(squad: number): SpawnPoint[] {
    const { entries } = this.def;
    return entries[(squad + (hash32(this.sim.seed, 23) % entries.length)) % entries.length].at;
  }

  private spawnHuman(p: SimPlayer) {
    const u = this.purse(p.id);
    p.team = 1;
    p.zclass = 0;
    p.maxHp = 100;
    p.light = false;
    p.safe = false;
    this.sim.spawnPlayer(p, this.sim.pickSpawn(1, this.entry(p.squad ?? 0)));
    if (!p.alive) return;
    p.speedBonus = 1 - u.bag * CURFEW.weight;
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
  }

  private spawnInfected(p: SimPlayer) {
    p.team = 2;
    p.zclass = 2;
    p.maxHp = CURFEW.hp[0] + CURFEW.hp[1] * this.prey().length;
    p.speedBonus = 1;
    p.light = false;
    this.sim.spawnPlayer(p, this.hiddenPoint(p));
    if (!p.alive) return;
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
    v.respawnAt = this.sim.time + (this.stage >= 2 ? (v.team === 2 && v.bot ? CURFEW.respawnBot + CURFEW.respawnCrowd * this.sim.teamCount(2) : CURFEW.respawnInfected) : CURFEW.respawn);
    if (v.team !== 1) return;
    u.kit = ([1, 2] as const).flatMap((s) => v.gun.slots[s]?.id ?? []);
    this.drop(v.move.pos, u.bag);
    u.bag = 0;
    if (killer?.zclass && !this.sim.allied(killer, v)) {
      this.purse(killer.id).gold += CURFEW.bounty;
      killer.stats.score += CURFEW.bounty;
    }
    if (this.stage >= 2) this.sim.msg(`${v.name} ist infiziert`, 'info');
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
    const { sight } = CURFEW;
    if (this.sim.tick - p.lastFireTick < 40) return sight.shot;
    const lit = p.light || !this.dark(p.move.pos);
    if (lit) return sight.light;
    return p.move.duck > 0.5 ? sight.crouch : sight.base;
  }

  /** Nach dem Stromausfall ist nur der Zug hell */
  dark(at: Vec3): boolean {
    if (this.stage < 2 || this.stage > 4) return false;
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
    if (sim.tick % 24 === 0 && horde.alive.length < want) {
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
      horde.step(n, forward, speed);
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
    const hot = this.sim.time - (this.feuds.get(this.pair(p, foe)) ?? -99) < (this.stage >= 2 ? 2 : 4);
    // Im Dunkeln lohnt es sich nur für volle Taschen – oder um die letzten Plätze
    const worth = this.stage < 2 || (this.stage === 2 && this.purse(foe.id).bag >= 6 && this.bold(p.squad ?? 0)) || (this.train?.[0] === 1 && CURFEW.seats - this.seats.length < this.sim.teamCount(1, true));
    return !(d < CURFEW.temper[this.stage >= 2 ? 1 : 0] * nerve && worth) && !(hot && d < 20);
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

  private chooseBox(squad: number, now: number): number {
    const plan = this.plans[squad];
    if (plan.i >= 0 && now < plan.until && !this.opened(plan.i) && !this.locked(plan.i)) return plan.i;
    const lead = this.leader(squad);
    if (!lead) return -1;
    let best = -1,
      bs = Infinity;
    this.def.boxes.forEach((c, i) => {
      if (this.opened(i) || this.locked(i)) return;
      const k = this.box(i);
      let cost = Math.hypot(c.pos.x - lead.move.pos.x, c.pos.z - lead.move.pos.z) + Math.abs(c.pos.y - lead.move.pos.y) * 4 - k.loot * 2.5;
      // Wohin schon ein anderer Trupp will, gehen nur Streitlustige
      if (this.plans.some((o, s) => s !== squad && o.i === i && now < o.until)) {
        if (!this.bold(squad)) return;
        cost += 10;
      }
      // ebenso das Viertel eines anderen Trupps
      const home = (s: number) => Math.hypot(this.entry(s)[1].pos.x - c.pos.x, this.entry(s)[1].pos.z - c.pos.z);
      if (SQUADS.some((_, s) => s !== squad && home(s) < home(squad) - 6)) cost += 18;
      // Einem Menschen läuft der Trupp nicht davon
      if (!lead.bot && cost > 26) cost += 60;
      if (i === plan.i) cost += 18; // hat zuletzt nicht geklappt
      if (cost < bs) (bs = cost), (best = i);
    });
    // Für die letzten Kisten läuft kein Trupp durch die ganze Stadt
    this.plans[squad] = { i: bs > (lead.bot ? 48 : 60) ? -1 : best, until: now + (bs > 48 ? 10 : 32) };
    return this.plans[squad].i;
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
      if (this.stageEnd - now < 34 && u.bag > 0) return this.waitGoal(p);
    }
    const bag = u.bag < CURFEW.bag ? this.bags.map((b) => ({ b, d: d2(b.at) })).filter((x) => x.d < 16).sort((a, b) => a.d - b.d)[0] : undefined;
    if (bag) return { pos: bag.b.at, walk: false };
    const i = this.chooseBox(p.squad ?? 0, now);
    const crew = [...this.sim.players.values()].filter((o) => o.squad === p.squad && o.team === 1 && o.alive && !o.safe);
    const rank = crew.filter((o) => o.bot).indexOf(p);
    if (i < 0) {
      const lead = this.leader(p.squad ?? 0);
      if (lead && lead !== p) return this.guard(p, lead.move.pos, rank);
      return this.hide(p);
    }
    const c = this.def.boxes[i],
      front = { x: c.pos.x + Math.sin(c.yaw) * 1.1, y: c.pos.y, z: c.pos.z + Math.cos(c.yaw) * 1.1 };
    // Einer bohrt (wer noch Platz hat), die anderen passen auf
    const worker = crew.filter((o) => o.bot && this.purse(o.id).bag < CURFEW.bag).sort((a, b) => this.purse(a.id).bag - this.purse(b.id).bag || a.id - b.id)[0];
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
      q = n >= 0 ? nav.pos(n) : at;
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
    if (this.train?.[0] !== 1 || this.seats.length >= CURFEW.seats) return this.flee(p, now) ?? this.waitGoal(p);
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
      bag: u ? (p!.safe && this.stage >= 4 ? u.saved : u.bag) : 0,
      gold: u?.gold ?? 0,
      free: CURFEW.seats - this.seats.length,
      humans: this.sim.teamCount(1, true),
      zombies: this.sim.teamCount(2, true) + this.horde.alive.length,
    };
    if (p?.alive && p.team === 1 && !p.safe && this.phase === 'live') {
      const r = this.inReach(p);
      if (r) {
        const on = this.using.get(p.id);
        out.use = r.door ? [3, q2(on?.door ? on.t / CURFEW.board : 0), -1] : [r.locked ? 4 : this.def.boxes[r.i].kind, q2(this.drilled[r.i] / this.box(r.i).time), r.i];
      }
    }
    if (p?.zclass && p.alive) {
      out.leap = Math.round(Math.max(0, (p.leapReady ?? 0) - now) * 10) / 10;
      const hear = this.noises.filter((n) => now - n.t < 2.5 && n.r >= 9 && n.squad !== p.squad && Math.hypot(n.at.x - p.move.pos.x, n.at.z - p.move.pos.z) < n.r * 1.6);
      if (hear.length) out.hear = hear.slice(-6).map((n) => [Math.round(n.at.x), Math.round(n.at.y), Math.round(n.at.z), Math.round(Math.min(1, n.r / 46) * 10) / 10]);
    }
    if (p && !p.alive && this.phase === 'live' && this.stage <= 3) out.back = Math.ceil(Math.max(0, p.respawnAt - now));
    if (this.result) out.res = this.result;
    return out;
  }

  roundInfo(p: SimPlayer | null = null): RoundInfo {
    const { train } = this.def;
    const open = this.stage === 3 && !!this.train;
    const label = ['Ausrüsten – gleich geht es los', 'Holt Beute, bevor der Strom ausfällt', 'Stromausfall – sie laufen dem Lärm nach', this.train?.[0] === 1 ? 'Einsteigen! Nur sechs Plätze' : 'Der letzte Zug fährt ein', 'Der Zug fährt ab', 'Abrechnung'][this.stage];
    return {
      phase: this.phase,
      timeLeft: Math.round(Math.max(0, this.stageEnd - this.sim.time) * 10) / 10,
      round: 1,
      score: [0, 0],
      objective: { label, progress: this.stage / 5, timer: 0, stage: this.stage, stages: 5 },
      bomb: open && !p?.safe ? { state: 5, x: train.stop, y: 1.6, z: train.z + (train.half + 0.5) * train.side, carrier: 0, timer: 0, site: '', defuser: 0, progress: 0 } : undefined,
      canBuy: !!p && this.canBuy(p),
      cf: this.info(p),
      winner: this.phase === 'roundend' || this.phase === 'matchend' ? 0 : undefined,
      reason: undefined,
    };
  }
}

