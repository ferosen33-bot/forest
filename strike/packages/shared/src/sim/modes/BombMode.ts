import { ECONOMY, ROUND, type RoundConfig } from '../../config';
import { giveWeapon, newGunState, selectBest } from '../../gunplay';
import { hash32, q2, type Vec3 } from '../../math';
import type { Phase, RadioId, RoundInfo, RoundMvp, Team } from '../../protocol';
import { DEFAULT_PISTOL, WEAPON_BY_ID, type GrenadeKind } from '../../weapons';
import { placeName } from '../../world/places';
import type { Zone } from '../../world/types';
import { GLASS } from '../glass';
import { ORDERS } from '../orders';
import type { Simulation } from '../Simulation';
import { planAttack, Pressure, teamBuy, type AttackPlan, type BuyPlan } from '../teamplay';
import type { GameMode, SimOptions, SimPlayer } from '../types';

const inZone = (p: Vec3, z: Zone) => p.x >= z.min.x && p.x <= z.max.x && p.z >= z.min.z && p.z <= z.max.z && p.y >= z.min.y && p.y <= z.max.y;

/** Bombenplatz, den die Bots als Angreifer in dieser Runde nehmen */
export const botSite = (seed: number, round: number, sites: number) => (hash32(seed, round, 991) >>> 9) % Math.max(1, sites);

export interface BombState {
  state: 0 | 1 | 2 | 3 | 4;
  pos: Vec3;
  carrier: number;
  timer: number;
  site: string;
  defuser: number;
  progress: number;
}

/**
 * Taktischer Bombenmodus (Ranked & Unranked 5v5): Warm-up → Kaufphase → Runde → Rundenende → Halbzeit → Matchende.
 * Team 1 = Angreifer (legen), Team 2 = Verteidiger (entschärfen). Alle Regeln laufen serverseitig.
 */
export class BombMode implements GameMode {
  readonly id;
  readonly rules: RoundConfig;
  phase: Phase = 'warmup';
  phaseEnd = 0;
  round = 0;
  /** Punktestand je Team-ID (bleibt beim Seitenwechsel beim Team). */
  score: Record<1 | 2, number> = { 1: 0, 2: 0 };
  lossStreak: Record<1 | 2, number> = { 1: 0, 2: 0 };
  bomb: BombState = { state: 0, pos: { x: 0, y: 0, z: 0 }, carrier: 0, timer: 0, site: '', defuser: 0, progress: 0 };
  roundStart = 0;
  /** Zeitpunkt, zu dem die Bombe gelegt wurde */
  plantedAt = 0;
  lastWinner: Team = 0;
  lastReason = '';
  mvp: RoundMvp | null = null;
  /** Letzter Überlebender je Team und wie viele Gegner da noch lebten (ab zwei) */
  clutch: Record<1 | 2, { p: number; n: number } | null> = { 1: null, 2: null };
  finished = false;
  /** Seiten aktuell getauscht (nach Halbzeit; in der Verlängerung erneut umgeschaltet). */
  sidesSwapped = false;
  /** Ranked: verbleibende taktische Auszeiten je Team (wandern beim Seitenwechsel mit) */
  timeouts: Record<1 | 2, number>;
  /** Team, dessen Auszeit gerade läuft; `pauseNext` = beginnt mit der nächsten Kaufphase */
  pause: Team = 0;
  private pauseNext: Team = 0;
  /** 0 = reguläre Spielzeit, sonst Nummer der laufenden Verlängerung */
  overtime = 0;
  private overtimePending = false;
  private beepAt = 0;
  private plantedBy = 0;

  constructor(
    private sim: Simulation,
    opts: SimOptions,
  ) {
    this.id = opts.mode;
    const casual = opts.mode === 'casual';
    this.rules = {
      ...ROUND,
      ...(casual ? { roundsPerHalf: 7, roundsToWin: 8, roundTime: 105, freezeTime: 8 } : {}),
      ...(opts.mode === 'practice' ? { roundsPerHalf: 7, roundsToWin: 8, freezeTime: 6, warmupTime: 0 } : {}),
      // Ranked (competitive): Verlängerung MR3 bei 12:12 wie im kompetitiven Spiel üblich
      ...(opts.mode === 'competitive' ? { overtime: true } : {}),
      ...opts.round,
    } as RoundConfig;
    const n = opts.mode === 'competitive' ? this.rules.timeouts : 0;
    this.timeouts = { 1: n, 2: n };
  }

  start() {
    if (this.sim.opts.skipWarmup || this.rules.warmupTime <= 0) this.startMatch();
    else {
      this.phase = 'warmup';
      this.phaseEnd = this.sim.time + this.rules.warmupTime;
    }
  }

  private setPhase(p: Phase, duration: number) {
    this.phase = p;
    this.phaseEnd = this.sim.time + duration;
    this.sim.events.push({ e: 'round', phase: p, winner: p === 'roundend' || p === 'matchend' ? this.lastWinner : undefined, reason: p === 'roundend' ? this.lastReason : undefined, ...((p === 'roundend' || p === 'matchend') && this.mvp ? { mvp: this.mvp } : null) });
  }

  startMatch() {
    this.round = 0;
    this.score = { 1: 0, 2: 0 };
    this.lossStreak = { 1: 0, 2: 0 };
    for (const p of this.sim.players.values()) {
      p.money = ECONOMY.startMoney;
      p.armor = 0;
      p.helmet = false;
      p.defuser = false;
      p.gun = newGunState();
      Object.assign(p.stats, { kills: 0, deaths: 0, assists: 0, hs: 0, shots: 0, hits: 0, damage: 0, mvps: 0, score: 0, roundKills: 0, teamKills: 0, teamDamage: 0 });
    }
    this.sim.msg('Match beginnt – viel Erfolg!', 'round');
    this.startRound();
  }

  /** Laufende Ansage je Team (Funkmenü), nach der sich die Bots richten */
  orders: Record<1 | 2, { id: RadioId; by: number; at: number; pos: Vec3 } | null> = { 1: null, 2: null };
  /** Angesagter Bombenplatz je Team (Index) und Zeitpunkt der Ansage */
  called: Record<1 | 2, { site: number; at: number } | null> = { 1: null, 2: null };

  /** Platz, den die Angreifer in dieser Runde ansteuern: Ansage eines Spielers, sonst je Runde ausgelost */
  attackSite() {
    return this.called[1]?.site ?? botSite(this.sim.seed, this.round, this.sim.map.bombsites.length);
  }

  /** Gemeinsame Kaufentscheidung je Team, gilt für die Bots (teamplay.ts) */
  buyPlan: Record<1 | 2, BuyPlan> = { 1: 'pistol', 2: 'pistol' };
  /** Angriffsplan der Bots, steht ab Rundenbeginn */
  plan: AttackPlan | null = null;
  /** Granaten der Angreifer an den Plätzen: danach richten sich Verteidiger-Bots und der Ablauf des Angriffs */
  readonly pressure = new Pressure();

  /** Ist das die letzte Runde, für die Geld noch etwas nützt (Seitenwechsel, Matchende oder Matchball des Gegners)? */
  lastBuy(team: 1 | 2) {
    const lim = this.limits();
    return this.score[1] + this.score[2] + 1 >= lim.swapAt || this.score[team === 1 ? 2 : 1] + 1 >= lim.winAt || this.score[1] + this.score[2] + 1 >= lim.maxTotal;
  }

  /** Prämie, die das Team bekäme, wenn auch diese Runde verloren geht */
  lossBonus(team: 1 | 2) {
    return ECONOMY.lossStreak[Math.min(this.lossStreak[team], ECONOMY.lossStreak.length - 1)];
  }

  private planBuys() {
    const total = this.score[1] + this.score[2];
    const pistol = this.overtime === 0 && (total === 0 || total === this.rules.roundsPerHalf);
    for (const t of [1, 2] as const) {
      const members = [...this.sim.players.values()].filter((p) => p.team === t).map((p) => ({ money: p.money, armed: !!p.gun.slots[1] && WEAPON_BY_ID[p.gun.slots[1].id].price >= 1700 }));
      const buy = teamBuy(members, { need: WEAPON_BY_ID[t === 1 ? 'ak' : 'm4'].price + 650, loss: this.lossBonus(t), pistol, last: this.lastBuy(t) });
      this.buyPlan[t] = buy;
      if (buy === 'save' || buy === 'force') this.sim.radio.team(t, buy, 0.8);
    }
  }

  onNade(kind: GrenadeKind, pos: Vec3, owner: SimPlayer | null) {
    if (this.phase !== 'live' || owner?.team !== 1) return;
    let site = -1,
      near = 24;
    this.sim.map.bombsites.forEach(({ zone: z }, i) => {
      const d = Math.hypot(pos.x - (z.min.x + z.max.x) / 2, pos.z - (z.min.z + z.max.z) / 2);
      if (d < near) (near = d), (site = i);
    });
    if (site >= 0) this.pressure.note(site, this.sim.time, kind);
  }

  onOrder(p: SimPlayer, id: RadioId): boolean {
    const team = p.team as 1 | 2;
    if (!ORDERS[id]?.bots || this.phase === 'roundend' || this.phase === 'matchend') return false;
    if (![...this.sim.players.values()].some((o) => o.bot && o.alive && o.team === team)) return false;
    if (id === 'goA' || id === 'goB') {
      const site = this.sim.map.bombsites.findIndex((s) => s.name === (id === 'goA' ? 'A' : 'B'));
      if (site < 0) return false;
      this.called[team] = { site, at: this.sim.time };
      // Die Ansage eines Spielers geht vor: abgesprochene Finte abblasen
      if (team === 1 && this.plan) this.plan = { ...this.plan, kind: 'default', site, fakeSite: -1, fakers: [] };
      this.orders[team] = null;
    } else this.orders[team] = { id, by: p.id, at: this.sim.time, pos: { ...p.move.pos } };
    return true;
  }

  startRound() {
    this.round++;
    this.sim.clearUtility();
    this.orders = { 1: null, 2: null };
    this.called = { 1: null, 2: null };
    this.plan = null;
    this.pressure.clear();
    this.sim.drops?.clear();
    this.bomb = { state: 0, pos: { x: 0, y: 0, z: 0 }, carrier: 0, timer: 0, site: '', defuser: 0, progress: 0 };
    this.plantedBy = 0;
    this.clutch = { 1: null, 2: null };
    this.mvp = null;
    this.sim.radio.clear();
    for (const p of this.sim.players.values()) {
      p.roundDamage.clear();
      p.dealt.clear();
      p.bought = [];
      p.stats.roundKills = 0;
      p.hasBomb = false;
      if (p.team === 0) continue;
      const survived = p.alive;
      if (!survived || this.round === 1) {
        // Tote verlieren Ausrüstung, Überlebende behalten sie
        p.gun = newGunState();
        p.armor = 0;
        p.helmet = false;
        p.defuser = false;
      }
      this.sim.spawnPlayer(p, undefined, true);
      if (!p.gun.slots[2]) giveWeapon(p.gun, DEFAULT_PISTOL[p.team as 1 | 2]);
      if (!p.gun.slots[3]) giveWeapon(p.gun, 'knife');
      // Magazine bleiben, Reserve auffüllen
      for (const s of [1, 2] as const) {
        const h = p.gun.slots[s];
        if (h) h.reserve = Math.max(h.reserve, 0);
      }
      p.gun.active = 3;
      selectBest(p.gun);
    }
    // Bombe an zufälligen Angreifer
    const atk = [...this.sim.players.values()].filter((p) => p.team === 1 && p.alive);
    if (atk.length) {
      const c = atk[Math.floor(this.sim.rng() * atk.length)];
      c.hasBomb = true;
      this.bomb.carrier = c.id;
    }
    this.pause = 0;
    this.planBuys();
    this.setPhase('freeze', this.rules.freezeTime);
    if (this.pauseNext) this.beginTimeout(this.pauseNext as 1 | 2);
  }

  inPlay() {
    return this.phase === 'live' || this.phase === 'planted';
  }

  /**
   * Taktische Auszeit: verlängert die laufende bzw. nächste Kaufphase. Liefert den Grund, wenn es gerade nicht geht.
   */
  timeoutBlocked(team: Team): string | null {
    if (team !== 1 && team !== 2) return 'Nur Teams können eine Auszeit nehmen';
    if (this.phase === 'warmup' || this.phase === 'matchend') return 'Gerade läuft keine Runde';
    if (this.pause || this.pauseNext) return 'Es ist schon eine Auszeit angesagt';
    if (!this.timeouts[team]) return 'Dein Team hat keine Auszeit mehr';
    return null;
  }
  requestTimeout(team: 1 | 2): boolean {
    if (this.timeoutBlocked(team)) return false;
    this.timeouts[team]--;
    if (this.phase === 'freeze') this.beginTimeout(team);
    else {
      this.pauseNext = team;
      this.sim.msg(`Auszeit für ${team === 1 ? 'die Angreifer' : 'die Verteidiger'} vor der nächsten Runde`, 'round');
    }
    return true;
  }
  private beginTimeout(team: 1 | 2) {
    this.pauseNext = 0;
    this.pause = team;
    this.phaseEnd += this.rules.timeoutTime;
    this.sim.msg(`Taktische Auszeit: ${team === 1 ? 'Angreifer' : 'Verteidiger'} (${this.rules.timeoutTime} s)`, 'round');
  }

  update() {
    const now = this.sim.time;
    const left = this.phaseEnd - now;
    switch (this.phase) {
      case 'warmup': {
        // Respawn im Warm-up
        for (const p of this.sim.players.values()) {
          if (p.team === 0) continue;
          if (!p.alive && now >= p.respawnAt) {
            this.sim.spawnPlayer(p);
            giveWeapon(p.gun, DEFAULT_PISTOL[p.team as 1 | 2]);
            giveWeapon(p.gun, 'knife');
            selectBest(p.gun);
            p.money = 16000;
          }
        }
        const expected = this.sim.opts.expectedPlayers ?? 0;
        const humans = [...this.sim.players.values()].filter((p) => !p.bot && p.connected).length;
        if (expected > 0 && humans >= expected && left > 5) this.phaseEnd = now + 5;
        if (left <= 0) {
          if (this.sim.teamCount(1) > 0 && this.sim.teamCount(2) > 0) this.startMatch();
          else this.phaseEnd = now + 5;
        }
        break;
      }
      case 'freeze':
        if (left <= 0) {
          // Niemand trägt die Bombe (z. B. Angreifer erst während der Kaufphase beigetreten) → zufälliger Angreifer
          if (this.bomb.state === 0 && !this.bomb.carrier) {
            const atk = [...this.sim.players.values()].filter((p) => p.team === 1 && p.alive);
            if (atk.length) {
              const c = atk[Math.floor(this.sim.rng() * atk.length)];
              c.hasBomb = true;
              this.bomb.carrier = c.id;
            }
          }
          this.roundStart = now;
          this.pause = 0;
          this.callPlan();
          this.setPhase('live', this.rules.roundTime);
        }
        break;
      case 'live':
        this.updateBombCarrier();
        this.checkClutch();
        if (left <= 0) this.endRound(2, 'Zeit abgelaufen');
        else this.checkElimination();
        break;
      case 'planted': {
        this.checkClutch();
        this.bomb.timer = Math.max(0, this.phaseEnd - now);
        if (now >= this.beepAt) {
          const frac = this.bomb.timer / this.rules.bombTimer;
          this.beepAt = now + Math.max(0.12, 1.0 * frac);
          this.sim.events.push({ e: 'snd', s: 'beep', x: q2(this.bomb.pos.x), y: q2(this.bomb.pos.y), z: q2(this.bomb.pos.z) });
        }
        if (left <= 0) {
          this.explode();
          break;
        }
        // Verteidiger alle tot → Angreifer gewinnen erst bei Explosion; Angreifer alle tot → weiter entschärfen
        break;
      }
      case 'roundend':
        if (left <= 0) this.afterRound();
        break;
      case 'halftime':
        if (left <= 0) this.startRound();
        break;
      case 'matchend':
        break;
    }
    // Aktionen (Legen/Entschärfen) abbrechen, wenn Taste losgelassen – geschieht in onUse
  }

  private updateBombCarrier() {
    if (this.bomb.state === 1) {
      // Bombe liegt: Angreifer heben sie durch Darüberlaufen auf
      for (const p of this.sim.players.values()) {
        if (p.team !== 1 || !p.alive) continue;
        const d = Math.hypot(p.move.pos.x - this.bomb.pos.x, p.move.pos.z - this.bomb.pos.z);
        if (d < 1.1 && Math.abs(p.move.pos.y - this.bomb.pos.y) < 1.5) {
          p.hasBomb = true;
          this.bomb.state = 0;
          this.bomb.carrier = p.id;
          this.sim.radio.say(p, 'bombUp');
          this.sim.events.push({ e: 'snd', s: 'pickup', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z) });
          break;
        }
      }
    }
  }

  private checkElimination() {
    const a = this.sim.teamCount(1, true),
      d = this.sim.teamCount(2, true);
    if (this.sim.teamCount(1) === 0 || this.sim.teamCount(2) === 0) return;
    if (a === 0 && this.phase === 'live') this.endRound(2, 'Angreifer eliminiert');
    else if (d === 0) this.endRound(1, 'Verteidiger eliminiert');
  }

  private explode() {
    this.bomb.state = 4;
    this.sim.events.push({ e: 'nade', k: 'frag', x: q2(this.bomb.pos.x), y: q2(this.bomb.pos.y), z: q2(this.bomb.pos.z) });
    this.sim.glass.blast(this.bomb.pos, GLASS.bombRange, GLASS.blastDamage * 4, false, this.sim.time);
    this.sim.events.push({ e: 'snd', s: 'explode', x: q2(this.bomb.pos.x), y: q2(this.bomb.pos.y), z: q2(this.bomb.pos.z), p: 2 });
    for (const p of this.sim.players.values()) {
      if (!p.alive) continue;
      const d = Math.hypot(p.move.pos.x - this.bomb.pos.x, p.move.pos.y - this.bomb.pos.y, p.move.pos.z - this.bomb.pos.z);
      const dmg = Math.round(500 * Math.exp(-(d * d) / (2 * 9 * 9)));
      if (dmg > 0) this.sim.applyDamage(p, p.armor > 0 ? dmg * 0.6 : dmg, 0, null, 'bomb', 'chest', false);
    }
    this.endRound(1, 'Bombe detoniert');
  }

  endRound(winner: 1 | 2, reason: string) {
    if (this.phase === 'roundend' || this.phase === 'matchend') return;
    this.lastWinner = winner;
    this.lastReason = reason;
    for (const p of this.sim.players.values()) if (!p.bot) this.sim.damageReport(p);
    this.score[winner]++;
    const loser: 1 | 2 = winner === 1 ? 2 : 1;
    // Wirtschaft
    const bombWin = reason === 'Bombe detoniert' || reason === 'Bombe entschärft';
    const loss = ECONOMY.lossStreak[Math.min(this.lossStreak[loser], ECONOMY.lossStreak.length - 1)];
    this.lossStreak[winner] = Math.max(0, this.lossStreak[winner] - 1);
    this.lossStreak[loser]++;
    for (const p of this.sim.players.values()) {
      if (p.team === winner) this.addMoney(p, bombWin ? ECONOMY.bombWinReward : ECONOMY.winReward);
      else if (p.team === loser) {
        // Angreifer, die die Zeit überleben, bekommen keine Niederlagen-Prämie
        const timeoutSurvivor = loser === 1 && reason === 'Zeit abgelaufen' && p.alive;
        if (!timeoutSurvivor) this.addMoney(p, loss + (loser === 1 && this.plantedBy ? ECONOMY.plantedLossBonus : 0));
      }
    }
    this.mvp = this.pickMvp(winner, reason);
    const best = this.mvp && this.sim.players.get(this.mvp.p);
    if (best) best.stats.mvps++;
    this.sim.radio.clear();
    this.sim.radio.team(winner, 'win', 1.8);
    this.sim.radio.team(loser, 'lose', 1.8);
    for (const p of this.sim.players.values()) p.action = null;
    const total = this.score[1] + this.score[2];
    const lim = this.limits();
    let done = this.score[1] >= lim.winAt || this.score[2] >= lim.winAt || total >= lim.maxTotal;
    if (done && this.score[1] === this.score[2] && this.rules.overtime && this.overtime < this.rules.overtimeMax) {
      done = false;
      this.overtimePending = true;
    }
    this.sim.msg(`${winner === 1 ? 'Angreifer' : 'Verteidiger'} gewinnen die Runde – ${reason}`, 'round');
    if (done) {
      const w: Team = this.score[1] > this.score[2] ? 1 : this.score[2] > this.score[1] ? 2 : 0;
      this.lastWinner = w;
      this.finished = true;
      this.setPhase('matchend', 9999);
      this.sim.onMatchEnd?.(w);
      return;
    }
    this.setPhase('roundend', this.rules.roundEndTime);
  }

  /** Bester Spieler des Siegerteams; null, wenn niemand etwas beigetragen hat (Zeit abgelaufen ohne Abschuss) */
  private pickMvp(winner: 1 | 2, reason: string): RoundMvp | null {
    const foes = [...this.sim.players.values()].filter((p) => p.team && p.team !== winner);
    const damage = (id: number) => Math.round(foes.reduce((s, f) => s + (f.roundDamage.get(id) ?? 0), 0));
    const make = (p: SimPlayer, why: RoundMvp['why'], n?: number): RoundMvp => ({ p: p.id, why, k: p.stats.roundKills, d: damage(p.id), ...(n ? { n } : null) });
    let best: SimPlayer | null = null;
    for (const p of this.sim.players.values()) {
      if (p.team !== winner) continue;
      if (!best || p.stats.roundKills > best.stats.roundKills || (p.stats.roundKills === best.stats.roundKills && damage(p.id) > damage(best.id))) best = p;
    }
    if (best && foes.length >= 3 && best.stats.roundKills >= foes.length) return make(best, 'ace', foes.length);
    const last = this.clutch[winner];
    const hero = last && this.sim.players.get(last.p);
    if (hero && hero.team === winner) return make(hero, 'clutch', last.n);
    const defuser = reason === 'Bombe entschärft' ? this.sim.players.get(this.bomb.defuser) : undefined;
    if (defuser) return make(defuser, 'defuse');
    const planter = reason === 'Bombe detoniert' ? this.sim.players.get(this.plantedBy) : undefined;
    if (planter) return make(planter, 'plant');
    return best && (best.stats.roundKills > 0 || damage(best.id) > 0) ? make(best, 'kills') : null;
  }

  /** Nur noch einer übrig? Einmal je Team und Runde melden, wenn mindestens zwei Gegner leben. */
  private checkClutch() {
    for (const t of [1, 2] as const) {
      if (this.clutch[t] || this.sim.teamCount(t) < 2 || this.sim.teamCount(t, true) !== 1) continue;
      const n = this.sim.teamCount(t === 1 ? 2 : 1, true);
      if (n < 2) continue;
      const p = [...this.sim.players.values()].find((q) => q.team === t && q.alive);
      if (!p) continue;
      this.clutch[t] = { p: p.id, n };
      this.sim.events.push({ e: 'clutch', p: p.id, n });
    }
  }

  private addMoney(p: SimPlayer, amount: number) {
    p.money = Math.max(0, Math.min(ECONOMY.maxMoney, p.money + amount));
  }

  /** Siegmarke, Rundenobergrenze und nächster Seitenwechsel für die aktuelle Spielzeit/Verlängerung. */
  limits() {
    const rph = this.rules.roundsPerHalf,
      ot = this.rules.overtimeRounds;
    const k = this.overtime;
    const winAt = k === 0 ? this.rules.roundsToWin : rph + k * ot + 1;
    const maxTotal = 2 * (rph + k * ot);
    const swapAt = k === 0 ? rph : 2 * rph + 2 * (k - 1) * ot + ot;
    return { winAt, maxTotal, swapAt };
  }

  private swapSides(money: number) {
    for (const p of this.sim.players.values()) {
      if (p.team === 1) this.sim.swapTeam(p, 2);
      else if (p.team === 2) this.sim.swapTeam(p, 1);
    }
    this.score = { 1: this.score[2], 2: this.score[1] };
    this.timeouts = { 1: this.timeouts[2], 2: this.timeouts[1] };
    if (this.pauseNext) this.pauseNext = this.pauseNext === 1 ? 2 : 1;
    this.sidesSwapped = !this.sidesSwapped;
    this.resetEconomy(money);
  }

  private resetEconomy(money: number) {
    for (const p of this.sim.players.values()) {
      if (p.team !== 1 && p.team !== 2) continue;
      p.money = money;
      p.gun = newGunState();
      p.armor = 0;
      p.helmet = false;
      p.defuser = false;
      p.alive = false;
    }
    this.lossStreak = { 1: 0, 2: 0 };
  }

  private afterRound() {
    const total = this.score[1] + this.score[2];
    if (this.overtimePending) {
      // Verlängerung: gleiche Seiten wie zuletzt, alle starten mit Verlängerungsgeld
      this.overtimePending = false;
      this.overtime++;
      this.resetEconomy(this.rules.overtimeMoney);
      this.sim.msg(`Gleichstand – Verlängerung ${this.overtime} (erste Mannschaft mit ${this.limits().winAt} Runden gewinnt)`, 'round');
      this.setPhase('halftime', this.rules.halftimeTime);
      return;
    }
    if (total === this.limits().swapAt) {
      // Seitenwechsel: Spieler wechseln die Teams, Punktestände wandern mit den Spielern
      this.swapSides(this.overtime > 0 ? this.rules.overtimeMoney : ECONOMY.startMoney);
      this.sim.msg(this.overtime > 0 ? `Verlängerung ${this.overtime} – Seitenwechsel` : 'Halbzeit – Seitenwechsel', 'round');
      this.setPhase('halftime', this.rules.halftimeTime);
      return;
    }
    this.startRound();
  }

  onJoin(p: SimPlayer) {
    p.money = this.phase === 'warmup' ? 16000 : ECONOMY.startMoney;
    if (this.phase === 'warmup') {
      p.respawnAt = this.sim.time;
    } else if (this.phase === 'freeze' && p.team !== 0) {
      this.sim.spawnPlayer(p);
      giveWeapon(p.gun, DEFAULT_PISTOL[p.team as 1 | 2]);
      selectBest(p.gun);
    }
    // Sonst: wartet bis zur nächsten Runde (Join-in-Progress im Unranked)
  }

  /** Aufgabe/Abbruch (Server): Team `loser` verliert das Match sofort, z. B. wenn alle Spieler dauerhaft getrennt sind. */
  forfeit(loser: 1 | 2, reason = 'Gegner hat das Match verlassen') {
    if (this.finished) return;
    const w: Team = loser === 1 ? 2 : 1;
    this.score[w] = Math.max(this.score[w], this.rules.roundsToWin);
    this.lastWinner = w;
    this.lastReason = reason;
    this.mvp = null;
    this.finished = true;
    this.sim.msg(`Match beendet – ${reason}`, 'round');
    this.setPhase('matchend', 9999);
    this.sim.onMatchEnd?.(w);
  }

  onLeave(p: SimPlayer) {
    if (p.hasBomb) this.dropBomb(p);
  }

  private seenTick = -1;
  private seenVal = false;
  private seenAt = -1e9;
  /** Sieht irgendein lebender Verteidiger die liegende Bombe (mit kurzer Haltezeit)? Einmal je Tick berechnet. */
  private droppedSeenByDefenders(): boolean {
    if (this.seenTick === this.sim.tick) return this.seenVal;
    this.seenTick = this.sim.tick;
    const b = { x: this.bomb.pos.x, y: this.bomb.pos.y + 0.2, z: this.bomb.pos.z };
    let seen = false;
    for (const d of this.sim.players.values()) {
      if (!d.alive || d.team !== 2) continue;
      const eye = this.sim.eyePos(d);
      if (Math.hypot(eye.x - b.x, eye.y - b.y, eye.z - b.z) < 4 || this.sim.world.lineOfSight(eye, b)) {
        seen = true;
        break;
      }
    }
    if (seen) this.seenAt = this.sim.time;
    this.seenVal = seen || this.sim.time - this.seenAt < 0.6;
    return this.seenVal;
  }

  private dropBomb(p: SimPlayer) {
    p.hasBomb = false;
    this.bomb.state = 1;
    this.bomb.carrier = 0;
    this.sim.radio.team(1, 'bombDown', 0.8, placeName(this.sim.map, p.move.pos));
    this.bomb.pos = { x: p.move.pos.x, y: p.move.pos.y, z: p.move.pos.z };
  }

  canMove() {
    return this.phase !== 'freeze' && this.phase !== 'halftime' && this.phase !== 'matchend';
  }

  canFire() {
    return this.phase !== 'freeze' && this.phase !== 'halftime' && this.phase !== 'matchend';
  }

  canBuy(p: SimPlayer) {
    if (this.phase === 'warmup') return true;
    if (this.phase !== 'freeze' && this.phase !== 'live') return false;
    if (this.phase === 'live' && this.sim.time - this.roundStart > this.rules.buyTime) return false;
    const zones = this.sim.map.buyzones[p.team as 1 | 2] ?? [];
    return zones.some((z) => inZone(p.move.pos, z));
  }

  buyFree() {
    return false;
  }

  onKill(killer: SimPlayer | null, victim: SimPlayer) {
    if (victim.hasBomb) this.dropBomb(victim);
    this.callKill(killer, victim);
    victim.respawnAt = this.sim.time + 2;
    if (this.phase === 'warmup' || !killer || killer === victim) return;
    if (killer.team === victim.team) {
      this.addMoney(killer, -ECONOMY.teamKillPenalty);
      return;
    }
    const def = killer.gun.slots[killer.gun.active as 1 | 2 | 3];
    const reward = def ? (killer.gun.active === 3 ? 1500 : this.killReward(def.id)) : 300;
    this.addMoney(killer, reward);
    if (killer.team === 2) for (const p of this.sim.players.values()) if (p.team === 2) this.addMoney(p, ECONOMY.defenderKillBonus);
  }

  /** Funk zu Rundenbeginn: Trägt ein Bot die Bombe, sagt er, wohin es geht */
  private callPlan() {
    const c = this.sim.players.get(this.bomb.carrier);
    const sites = this.sim.map.bombsites;
    const at = this.attackSite();
    const site = sites[at];
    const plan = (this.plan = planAttack(this.sim.seed, this.round, this.sim.players.values(), this.buyPlan[1], at, sites.length, !!this.called[1] || !c?.bot));
    const r = this.sim.radio;
    if (c?.bot && site) r.say(c, site.name === 'A' ? 'goA' : 'goB', 0.6);
    else r.team(1, 'go', 0.6);
    if (plan.kind === 'fake') r.team(1, sites[plan.fakeSite].name === 'A' ? 'fakeA' : 'fakeB', 3.4);
    else if (plan.kind === 'execute' || plan.kind === 'rush') r.team(1, plan.kind, 3.4);
  }

  private callKill(killer: SimPlayer | null, victim: SimPlayer) {
    if (this.phase !== 'live' && this.phase !== 'planted') return;
    const r = this.sim.radio;
    r.team(victim.team, 'manDown', 0.5);
    if (!killer || killer === victim || killer.team === victim.team) return;
    if (this.sim.teamCount(victim.team, true) === 1) r.team(killer.team, 'last', 0.7);
    else r.say(killer, 'kill', 0.4);
  }

  /** Bot hat einen Gegner entdeckt: Ort dazu, wenn der bei einem Bombenplatz steht */
  callContact(p: SimPlayer, at: Vec3) {
    if (this.phase !== 'live' && this.phase !== 'planted') return;
    const near = this.sim.map.bombsites.find(({ zone: z }) => at.x > z.min.x - 5 && at.x < z.max.x + 5 && at.z > z.min.z - 5 && at.z < z.max.z + 5);
    this.sim.radio.say(p, near ? (near.name === 'A' ? 'enemyA' : 'enemyB') : 'enemy', 0, placeName(this.sim.map, at));
  }

  private killReward(id: string) {
    const r: Record<string, number> = { wasp: 600, mako: 600, breacher: 900, tempest: 900, awm: 100, knife: 1500 };
    return r[id] ?? 300;
  }

  allowDamage(a: SimPlayer, v: SimPlayer) {
    if (this.phase === 'freeze' || this.phase === 'halftime') return 0;
    if (a.team === v.team) return this.sim.friendlyFire && this.phase !== 'warmup' ? 0.33 : 0;
    return 1;
  }

  onUse(p: SimPlayer, holding: boolean) {
    if (!holding) {
      if (p.action) p.action = null;
      return;
    }
    const dt = 1 / 64;
    if (this.phase === 'live' && p.team === 1 && p.hasBomb && p.move.onGround) {
      const site = this.sim.map.bombsites.find((s) => inZone(p.move.pos, s.zone));
      if (!site) return;
      if (!p.action) {
        p.action = { kind: 'plant', progress: 0 };
        this.sim.events.push({ e: 'snd', s: 'plant', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: p.id });
      }
      p.action.progress += dt / this.rules.plantTime;
      if (p.action.progress >= 1) {
        p.action = null;
        p.hasBomb = false;
        this.plantedBy = p.id;
        p.money = Math.min(ECONOMY.maxMoney, p.money + ECONOMY.plantReward);
        this.bomb = { state: 2, pos: { ...p.move.pos }, carrier: 0, timer: this.rules.bombTimer, site: site.name, defuser: 0, progress: 0 };
        this.beepAt = this.sim.time;
        this.sim.events.push({ e: 'snd', s: 'planted', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: 1 });
        this.sim.msg(`Bombe an Platz ${site.name} gelegt!`, 'warn');
        const call = site.name === 'A' ? 'plantedA' : 'plantedB';
        this.sim.radio.say(p, call, 0.3);
        this.sim.radio.team(2, call, 0.8);
        this.plantedAt = this.sim.time;
        this.setPhase('planted', this.rules.bombTimer);
      }
      return;
    }
    if (this.phase === 'planted' && p.team === 2 && this.bomb.state === 2) {
      const d = Math.hypot(p.move.pos.x - this.bomb.pos.x, p.move.pos.z - this.bomb.pos.z);
      if (d > 1.7 || Math.abs(p.move.pos.y - this.bomb.pos.y) > 1.5) return;
      if (this.bomb.defuser && this.bomb.defuser !== p.id) {
        const other = this.sim.players.get(this.bomb.defuser);
        if (other?.alive && other.action?.kind === 'defuse') return;
      }
      if (!p.action) {
        p.action = { kind: 'defuse', progress: 0 };
        this.bomb.defuser = p.id;
        this.sim.radio.say(p, 'defuse');
        this.sim.events.push({ e: 'snd', s: 'defuse', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z) });
      }
      p.action.progress += dt / (p.defuser ? this.rules.defuseTimeKit : this.rules.defuseTime);
      this.bomb.progress = p.action.progress;
      if (p.action.progress >= 1) {
        p.action = null;
        this.bomb.state = 3;
        p.money = Math.min(ECONOMY.maxMoney, p.money + ECONOMY.defuseReward);
        this.sim.events.push({ e: 'snd', s: 'defused', x: q2(p.move.pos.x), y: q2(p.move.pos.y), z: q2(p.move.pos.z), p: 2 });
        this.endRound(2, 'Bombe entschärft');
      }
    }
  }

  roundInfo(p: SimPlayer | null): RoundInfo {
    const left = Math.max(0, this.phaseEnd - this.sim.time);
    const total = this.score[1] + this.score[2];
    const info: RoundInfo = {
      phase: this.phase,
      timeLeft: Math.round(left * 10) / 10,
      round: this.round,
      score: [this.score[1], this.score[2]],
      bomb: {
        state: this.bomb.state,
        x: q2(this.bomb.state === 0 ? (this.sim.players.get(this.bomb.carrier)?.move.pos.x ?? 0) : this.bomb.pos.x),
        y: q2(this.bomb.state === 0 ? (this.sim.players.get(this.bomb.carrier)?.move.pos.y ?? 0) : this.bomb.pos.y),
        z: q2(this.bomb.state === 0 ? (this.sim.players.get(this.bomb.carrier)?.move.pos.z ?? 0) : this.bomb.pos.z),
        carrier: this.bomb.carrier,
        timer: Math.round(this.bomb.timer * 10) / 10,
        site: this.bomb.site,
        defuser: this.bomb.defuser,
        progress: Math.round(this.bomb.progress * 100) / 100,
      },
      canBuy: p ? this.canBuy(p) : false,
      buyTimeLeft: this.phase === 'live' ? Math.max(0, Math.round(this.rules.buyTime - (this.sim.time - this.roundStart))) : this.phase === 'freeze' ? this.rules.buyTime : 0,
      halftimeIn: Math.max(0, this.limits().swapAt - total),
    };
    if (this.overtime > 0) info.overtime = this.overtime;
    if (this.id === 'competitive') info.timeouts = [this.timeouts[1], this.timeouts[2]];
    if (this.pause) info.pause = this.pause;
    if (p && info.canBuy && p.bought.length) info.refund = this.sim.refundable(p);
    // Sichtbarkeitsfilter: Verteidiger erfahren Träger/Position der nicht gelegten Bombe nur bei Sichtkontakt
    const vis = this.sim.vis;
    if (vis && p && p.team === 2 && info.bomb && (this.bomb.state === 0 || this.bomb.state === 1)) {
      const carrier = this.bomb.state === 0 ? this.sim.players.get(this.bomb.carrier) : undefined;
      const shown = carrier ? vis.allows(p, carrier) : this.bomb.state === 1 && this.droppedSeenByDefenders();
      if (!shown) info.bomb = { ...info.bomb, x: 0, y: 0, z: 0, carrier: 0, h: 1 };
    }
    {
      const lim = this.limits();
      // Matchball: der nächste Rundensieg erreicht die Siegmarke (winAt = Hälfte der Höchstrunden + 1)
      const decides = (t: 1 | 2) => this.score[t] + 1 >= lim.winAt;
      const mp = (decides(1) ? 1 : 0) | (decides(2) ? 2 : 0);
      if (mp && this.phase !== 'matchend' && this.phase !== 'warmup') info.matchPoint = mp as 1 | 2 | 3;
    }
    if (p?.action) info.action = Math.round(p.action.progress * 100) / 100;
    if (this.phase === 'roundend' || this.phase === 'matchend') {
      info.winner = this.lastWinner;
      info.reason = this.lastReason;
      info.mvp = this.mvp?.p;
    }
    return info;
  }
}
