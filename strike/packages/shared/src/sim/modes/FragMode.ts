import { giveWeapon, newGunState, selectBest } from '../../gunplay';
import { dirFromAngles, hash32, type Vec3 } from '../../math';
import type { Phase, RoundInfo, RoundMvp, Team } from '../../protocol';
import { WEAPON_BY_ID } from '../../weapons';
import type { SpawnPoint } from '../../world/types';
import type { Simulation } from '../Simulation';
import type { GameMode, SimPlayer } from '../types';

export const FRAG = {
  /** Deathmatch: so viele Abschüsse braucht ein Team */
  dmLimit: 75,
  /** Spielzeit (s) */
  dmTime: 8 * 60,
  armsTime: 12 * 60,
  /** Wartezeit bis zum Wiedereinstieg (s) */
  respawn: 2.2,
  respawnBot: 3.2,
  /** Unverwundbar nach dem Einstieg (s); endet mit dem ersten eigenen Schuss */
  protect: 1.5,
  /** Deathmatch: so lange nach dem Einstieg darf gekauft werden (s) */
  buyTime: 12,
  /** Countdown vor dem Start und Anzeige nach dem Ende (s) */
  start: 4,
  end: 7,
} as const;

/** Wettrüsten: Waffenfolge, jeder Abschuss eine Stufe weiter; wer mit dem Messer trifft, gewinnt */
export const ARMS_LADDER = ['mako', 'wasp', 'ak', 'm4', 'falcon', 'tempest', 'breacher', 'marksman', 'scout', 'awm', 'magnum', 'vector45', 'p9', 'knife'] as const;

const BOT_GUNS = ['ak', 'm4', 'falcon', 'mako', 'wasp', 'ak', 'm4', 'scout', 'breacher', 'marksman'];

/**
 * Deathmatch und Wettrüsten auf den Bombenmaps: zwei Teams, sofortiger Wiedereinstieg an einem Punkt abseits der
 * Gegner, keine Bombe und keine Runden. Beide laufen auf dem Server wie allein gegen Bots mit demselben Code.
 */
export class FragMode implements GameMode {
  readonly id: 'deathmatch' | 'armsrace';
  phase: Phase = 'freeze';
  phaseEnd: number;
  finished = false;
  score: [number, number] = [0, 0];
  winner: Team = 0;
  reason = '';
  mvp: RoundMvp | null = null;
  readonly limit: number;
  /** Stufe je Spieler (nur Wettrüsten) */
  readonly level = new Map<number, number>();
  private readonly loadout = new Map<number, string[]>();
  private readonly spawnedAt = new Map<number, number>();
  private readonly lastUsed = new Map<SpawnPoint, number>();
  private readonly roam = new Map<number, { pos: Vec3; until: number }>();
  private points_: SpawnPoint[] | null = null;

  constructor(
    private readonly sim: Simulation,
    id: 'deathmatch' | 'armsrace',
    limit?: number,
  ) {
    this.id = id;
    this.limit = id === 'armsrace' ? ARMS_LADDER.length : (limit ?? FRAG.dmLimit);
    this.phaseEnd = FRAG.start;
  }

  start() {
    this.sim.botGoal = (p) => this.botGoal(p);
    this.sim.events.push({ e: 'round', phase: 'freeze' });
  }

  // ---------------------------------------------------------------- Einstiegspunkte

  /** Über die ganze Map verteilte Punkte auf freier Fläche, Blick in die längste freie Richtung */
  get points(): SpawnPoint[] {
    if (this.points_) return this.points_;
    const { nav, map, world } = this.sim;
    const reach = nav.reachable(nav.nearest(map.spawns[1][0].pos));
    const back = nav.reachable(nav.nearest(map.spawns[2][0].pos));
    const open: number[] = [];
    // auf dem Boden: kein Einstieg auf Kisten oder Dächern
    for (let n = 0; n < nav.xs.length; n++) if (reach[n] && back[n] && nav.adj[n].length >= 8 && nav.adj[n].every((m) => Math.abs(nav.ys[m] - nav.ys[n]) < 0.2)) open.push(n);
    const out: SpawnPoint[] = [];
    let min = 16;
    while (out.length < 28 && min >= 7) {
      for (let k = 0; k < open.length && out.length < 48; k++) {
        const pos = nav.pos(open[hash32(k, 77) % open.length]);
        if (out.some((o) => Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) < min)) continue;
        let yaw = 0,
          far = -1;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2 - Math.PI;
          const d = dirFromAngles(a, 0);
          const t = world.raycast({ x: pos.x, y: pos.y + 1.5, z: pos.z }, d, 45)?.t ?? 45;
          if (t > far) (far = t), (yaw = a);
        }
        if (far > 7) out.push({ pos, yaw });
      }
      min -= 3;
    }
    return (this.points_ = out.length ? out : [...map.spawns[1], ...map.spawns[2]]);
  }

  /** Möglichst nah bei Mitspielern, aber nie im Blick oder in der Nähe eines Gegners */
  pickPoint(p: SimPlayer): SpawnPoint {
    const now = this.sim.time;
    const others = [...this.sim.players.values()].filter((o) => o !== p && o.alive && o.team !== 0);
    let best = this.points[0],
      bestS = -Infinity;
    for (const s of this.points) {
      const eye = { x: s.pos.x, y: s.pos.y + 1.5, z: s.pos.z };
      let score = this.sim.rng() * 10;
      let mate = 60;
      for (const o of others) {
        const d = Math.hypot(o.move.pos.x - s.pos.x, o.move.pos.z - s.pos.z);
        if (o.team === p.team) {
          mate = Math.min(mate, d);
          if (d < 1.5) score -= 200;
          continue;
        }
        if (d < 22) score -= (22 - d) * 4;
        if (d < 70 && this.sim.world.lineOfSight(eye, this.sim.eyePos(o))) score -= 60;
      }
      score -= mate * 0.25;
      if (now - (this.lastUsed.get(s) ?? -99) < 5) score -= 40;
      if (score > bestS) (bestS = score), (best = s);
    }
    this.lastUsed.set(best, now);
    return best;
  }

  private spawn(p: SimPlayer) {
    this.sim.spawnPlayer(p, this.pickPoint(p));
    if (!p.alive) return;
    p.protectUntil = this.sim.time + FRAG.protect;
    this.spawnedAt.set(p.id, this.sim.time);
    this.roam.delete(p.id);
    p.armor = 100;
    p.helmet = true;
    p.money = 16000;
    this.equip(p);
  }

  private equip(p: SimPlayer) {
    p.gun = newGunState();
    giveWeapon(p.gun, 'knife');
    if (this.id === 'armsrace') {
      const w = ARMS_LADDER[this.level.get(p.id) ?? 0];
      if (w !== 'knife') giveWeapon(p.gun, w);
    } else {
      const own = this.loadout.get(p.id);
      if (p.bot || !own) {
        giveWeapon(p.gun, 'p9');
        giveWeapon(p.gun, p.bot ? BOT_GUNS[Math.floor(this.sim.rng() * BOT_GUNS.length)] : p.team === 1 ? 'ak' : 'm4');
      } else for (const w of own) giveWeapon(p.gun, w);
    }
    selectBest(p.gun);
  }

  // ---------------------------------------------------------------- Ablauf

  update() {
    const now = this.sim.time;
    if (this.phase === 'matchend') return;
    if (this.id === 'armsrace') for (const p of this.sim.players.values()) p.stats.score = p.team ? (this.level.get(p.id) ?? 0) + 1 : 0;
    if (this.phase !== 'roundend')
      for (const p of this.sim.players.values()) if (p.team !== 0 && !p.alive && now >= p.respawnAt) this.spawn(p);
    if (now < this.phaseEnd) return;
    if (this.phase === 'freeze') {
      this.phase = 'live';
      this.phaseEnd = now + (this.id === 'armsrace' ? FRAG.armsTime : FRAG.dmTime);
      this.sim.events.push({ e: 'round', phase: 'live' });
    } else if (this.phase === 'live') this.end(this.score[0] === this.score[1] ? 0 : this.score[0] > this.score[1] ? 1 : 2, 'Zeit abgelaufen');
    else {
      this.phase = 'matchend';
      this.finished = true;
      this.sim.events.push({ e: 'round', phase: 'matchend', winner: this.winner, reason: this.reason });
      this.sim.onMatchEnd?.(this.winner);
    }
  }

  private end(winner: Team, reason: string, hero?: SimPlayer) {
    if (this.phase !== 'live') return;
    this.phase = 'roundend';
    this.phaseEnd = this.sim.time + FRAG.end;
    this.winner = winner;
    this.reason = reason;
    const best =
      hero ??
      [...this.sim.players.values()].filter((p) => p.team !== 0 && (winner === 0 || p.team === winner)).sort((a, b) => b.stats.kills - a.stats.kills || b.stats.damage - a.stats.damage)[0];
    if (best && best.stats.kills > 0) {
      this.mvp = { p: best.id, why: 'kills', k: best.stats.kills, d: best.stats.damage };
      best.stats.mvps++;
    }
    this.sim.events.push({ e: 'round', phase: 'roundend', winner, reason, mvp: this.mvp ?? undefined });
    if (winner !== 0) {
      this.sim.radio.team(winner, 'win', 1.8);
      this.sim.radio.team(winner === 1 ? 2 : 1, 'lose', 1.8);
    }
  }

  private setLevel(p: SimPlayer, level: number) {
    this.level.set(p.id, level);
    if (p.alive) this.equip(p);
  }

  private rescore() {
    this.score = [0, 0];
    for (const p of this.sim.players.values()) if (p.team !== 0) this.score[p.team - 1] = Math.max(this.score[p.team - 1], (this.level.get(p.id) ?? 0) + 1);
  }

  onKill(killer: SimPlayer | null, victim: SimPlayer, weapon: string) {
    victim.respawnAt = this.sim.time + (victim.bot ? FRAG.respawnBot : FRAG.respawn);
    this.remember(victim);
    if (this.phase !== 'live' || !killer || killer === victim || killer.team === victim.team) return;
    this.sim.radio.say(killer, 'kill', 0.4);
    if (this.id === 'deathmatch') {
      const s = ++this.score[killer.team === 2 ? 1 : 0];
      if (s >= this.limit) this.end(killer.team, `${this.limit} Abschüsse erreicht`);
      return;
    }
    const lv = this.level.get(killer.id) ?? 0;
    const knife = WEAPON_BY_ID[weapon]?.category === 'knife';
    if (knife && lv === ARMS_LADDER.length - 1) return this.end(killer.team, `${killer.name} hat alle Waffen durch`, killer);
    if (knife) {
      // Messer-Abschuss: das Opfer verliert eine Stufe
      const v = this.level.get(victim.id) ?? 0;
      if (v > 0) this.level.set(victim.id, v - 1);
    } else if (weapon !== ARMS_LADDER[lv]) return this.rescore();
    this.setLevel(killer, Math.min(ARMS_LADDER.length - 1, lv + 1));
    this.rescore();
    if (lv + 1 === ARMS_LADDER.length - 1) this.sim.msg(`${killer.name} ist beim Messer – letzte Stufe!`, 'round');
  }

  /** Deathmatch: mit den zuletzt getragenen Waffen wieder einsteigen */
  private remember(p: SimPlayer) {
    if (this.id !== 'deathmatch' || p.bot) return;
    this.loadout.set(
      p.id,
      ([1, 2] as const).flatMap((s) => p.gun.slots[s]?.id ?? []),
    );
  }

  // ---------------------------------------------------------------- Regeln

  onJoin(p: SimPlayer) {
    p.respawnAt = this.sim.time;
    // Späteinsteiger beginnen auf der niedrigsten Stufe des eigenen Teams statt ganz von vorn
    const lv = [...this.sim.players.values()].filter((o) => o !== p && o.team === p.team).map((o) => this.level.get(o.id) ?? 0);
    this.level.set(p.id, this.phase === 'live' && lv.length ? Math.min(...lv) : 0);
  }
  onLeave(p: SimPlayer) {
    this.level.delete(p.id);
    this.loadout.delete(p.id);
    if (this.id === 'armsrace') this.rescore();
  }
  inPlay() {
    return this.phase === 'live';
  }
  canMove() {
    return this.phase === 'live' || this.phase === 'roundend';
  }
  canFire() {
    return this.phase === 'live';
  }
  canBuy(p: SimPlayer) {
    return this.id === 'deathmatch' && this.buyLeft(p) > 0;
  }
  private buyLeft(p: SimPlayer) {
    if (this.phase === 'freeze') return FRAG.buyTime;
    return this.phase === 'live' ? Math.max(0, (this.spawnedAt.get(p.id) ?? -99) + FRAG.buyTime - this.sim.time) : 0;
  }
  buyFree() {
    return true;
  }
  allowDamage(a: SimPlayer, v: SimPlayer) {
    return a.team === v.team || this.phase !== 'live' ? 0 : 1;
  }
  onUse() {}

  /** Bots ziehen dorthin, wo gerade Gegner sind (grobe Gegend, kein genauer Ort) */
  private botGoal(p: SimPlayer) {
    const now = this.sim.time;
    let r = this.roam.get(p.id);
    if (!r || now > r.until || Math.hypot(r.pos.x - p.move.pos.x, r.pos.z - p.move.pos.z) < 2.5) {
      const foes = [...this.sim.players.values()].filter((o) => o.alive && o.team !== 0 && o.team !== p.team);
      const f = foes[Math.floor(this.sim.rng() * foes.length)];
      const near = f ? this.points.filter((s) => Math.hypot(s.pos.x - f.move.pos.x, s.pos.z - f.move.pos.z) < 25) : [];
      const pool = near.length ? near : this.points;
      r = { pos: pool[Math.floor(this.sim.rng() * pool.length)].pos, until: now + 14 };
      this.roam.set(p.id, r);
    }
    return { pos: r.pos, walk: false };
  }

  roundInfo(p: SimPlayer | null): RoundInfo {
    const info: RoundInfo = {
      phase: this.phase,
      timeLeft: Math.round(Math.max(0, this.phaseEnd - this.sim.time) * 10) / 10,
      round: 0,
      score: this.score,
      canBuy: p ? this.canBuy(p) : false,
      frag: { limit: this.limit },
    };
    if (p && info.canBuy) info.buyTimeLeft = Math.ceil(this.buyLeft(p));
    if (this.id === 'armsrace') {
      const lead = [...this.sim.players.values()].filter((o) => o.team !== 0).sort((a, b) => (this.level.get(b.id) ?? 0) - (this.level.get(a.id) ?? 0))[0];
      if (lead) (info.frag!.lead = lead.id), (info.frag!.leadLevel = (this.level.get(lead.id) ?? 0) + 1);
      if (p && p.team !== 0) info.frag!.level = (this.level.get(p.id) ?? 0) + 1;
    }
    if (this.phase === 'roundend' || this.phase === 'matchend') {
      info.winner = this.winner;
      info.reason = this.reason;
      info.mvp = this.mvp?.p;
    }
    return info;
  }
}
