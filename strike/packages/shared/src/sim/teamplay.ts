import { hash32 } from '../math';
import type { GrenadeKind } from '../weapons';
import type { SimPlayer } from './types';

/**
 * Teamspiel der Bots im Bombenmodus: gemeinsame Kaufentscheidung, Angriffsplan der Runde und die Regeln, nach denen
 * die Verteidiger auf Rauch und Blendgranaten reagieren. Reine Rechenregeln, ausgeführt werden sie in bots.ts.
 */

/** pistol = Pistolenrunde, full = voll kaufen, force = kaufen, was geht, save = sparen für die nächste Runde */
export type BuyPlan = 'pistol' | 'full' | 'force' | 'save';
/** default = sammeln und hinein, execute = erst Rauch, dann Blendgranate, dann alle, fake = am anderen Platz antäuschen, rush = durchlaufen */
export type AttackKind = 'default' | 'execute' | 'fake' | 'rush';

export interface AttackPlan {
  round: number;
  kind: AttackKind;
  /** Platz, der wirklich angegriffen wird */
  site: number;
  /** Finte: Platz zum Antäuschen und wer das übernimmt */
  fakeSite: number;
  fakers: number[];
  /** Wann die Finte beim Gegner angekommen ist (−1 = noch nicht) */
  fakedAt: number;
}

/** Vollkauf heißt: Gewehr und Weste. So viele Spieler (Anteil) müssen ihn sich leisten können */
const FULL_SHARE = 0.6;
/** Beim Sparen darf nächste Runde so viel an Gewehr und Weste fehlen (dann eben ein günstigeres Gewehr) */
const SAVE_SLACK = 300;
/** ab dieser Spielstärke (Durchschnitt der Bots) gibt es abgesprochene Angriffe */
const PLAN_SKILL = 0.3;

export interface BuyContext {
  /** Preis von Gewehr und Weste */
  need: number;
  /** Prämie, falls auch diese Runde verloren geht */
  loss: number;
  /** Pistolenrunde (erste Runde einer Halbzeit) */
  pistol: boolean;
  /** letzte Runde der Halbzeit oder Matchball des Gegners: Geld aufheben bringt nichts */
  last: boolean;
}

/** Kaufentscheidung für das ganze Team; `armed` = hat noch ein Gewehr aus der Vorrunde */
export function teamBuy(members: readonly { money: number; armed: boolean }[], c: BuyContext): BuyPlan {
  if (c.pistol) return 'pistol';
  if (!members.length) return 'full';
  const share = (f: (m: { money: number; armed: boolean }) => boolean) => members.filter(f).length / members.length;
  if (share((m) => m.armed || m.money >= c.need) >= FULL_SHARE) return 'full';
  if (c.last) return 'force';
  // Sparen lohnt sich, wenn es nächste Runde für die meisten reicht – sonst lieber jetzt mit dem, was da ist
  return share((m) => m.armed || m.money + c.loss >= c.need - SAVE_SLACK) >= FULL_SHARE ? 'save' : 'force';
}

/** Granaten je Platz im Team: So kommen Rauch und Blendgranaten zusammen, statt dass alle dasselbe tragen */
export const UTILITY: Record<1 | 2, readonly (readonly GrenadeKind[])[]> = {
  1: [
    ['smoke', 'flash', 'flash'],
    ['flash', 'smoke', 'fire'],
    ['smoke', 'frag', 'flash'],
    ['flash', 'fire', 'frag'],
    ['fire', 'frag', 'smoke'],
  ],
  2: [
    ['smoke', 'fire', 'flash'],
    ['flash', 'smoke', 'frag'],
    ['fire', 'flash', 'smoke'],
    ['frag', 'smoke', 'flash'],
    ['flash', 'frag', 'fire'],
  ],
};

const roll = (seed: number, round: number, salt: number) => (hash32(seed, round, salt) >>> 9) % 100;
const carries = (p: SimPlayer, k: GrenadeKind) => p.gun.grenades.includes(k);

/** Angriffsplan zu Rundenbeginn. `called` = ein Mitspieler hat den Platz angesagt, dann wird nicht getäuscht */
export function planAttack(seed: number, round: number, players: Iterable<SimPlayer>, buy: BuyPlan, site: number, sites: number, called: boolean): AttackPlan {
  const bots = [...players].filter((p) => p.bot && p.team === 1 && p.alive).sort((a, b) => a.id - b.id);
  const plan: AttackPlan = { round, kind: 'default', site, fakeSite: -1, fakers: [], fakedAt: -1 };
  if (bots.length < 3 || bots.reduce((s, p) => s + p.skill, 0) / bots.length < PLAN_SKILL) return plan;
  const r = roll(seed, round, 1201);
  const smokes = bots.filter((p) => carries(p, 'smoke')),
    flashes = bots.filter((p) => carries(p, 'flash'));
  // Mit Pistolen gegen Gewehre hilft nur Überzahl aus der Nähe
  if (buy === 'save' || buy === 'pistol') {
    if (r < (buy === 'save' ? 55 : 25)) plan.kind = 'rush';
    return plan;
  }
  if (sites > 1 && !called && bots.length >= 4 && r < 28) {
    // Wer täuscht, braucht Rauch oder Blendgranate, und für den echten Angriff muss etwas übrig bleiben
    const free = bots.filter((p) => !p.hasBomb && (carries(p, 'smoke') || carries(p, 'flash')));
    const fakers = free.slice(0, bots.length >= 5 && free.length >= 3 ? 2 : 1);
    if (fakers.length && smokes.length + flashes.length > fakers.length) return { ...plan, kind: 'fake', fakeSite: (site + 1 + (roll(seed, round, 1213) % (sites - 1))) % sites, fakers: fakers.map((p) => p.id) };
  }
  if (smokes.length && flashes.length && r < 54) plan.kind = 'execute';
  else if (r >= 90) plan.kind = 'rush';
  return plan;
}

/** Granaten der Angreifer an einem Bombenplatz: das sehen und hören die Verteidiger, auch wenn niemand zu sehen ist */
export class Pressure {
  private readonly log: { site: number; at: number; kind: GrenadeKind }[] = [];
  /** So lange gilt eine Granate als Zeichen für einen Angriff (s) */
  static readonly HOLD = 12;

  note(site: number, at: number, kind: GrenadeKind) {
    this.log.push({ site, at, kind });
  }
  /** Wann zuletzt eine Granate dieser Art an diesem Platz gezündet hat, frühestens ab `from` (−1 = keine) */
  last(kind: GrenadeKind, site: number, from: number): number {
    let t = -1;
    for (const l of this.log) if (l.kind === kind && l.site === site && l.at >= from) t = Math.max(t, l.at);
    return t;
  }
  clear() {
    this.log.length = 0;
  }
  /** Platz, der nach Angriff aussieht (−1 = keiner) und wie viele Granaten dafür sprechen */
  read(now: number): { site: number; n: number } {
    const n = new Map<number, number>();
    for (const l of this.log) if (now - l.at < Pressure.HOLD) n.set(l.site, (n.get(l.site) ?? 0) + 1);
    let site = -1,
      best = 0;
    for (const [s, k] of n) if (k > best) (site = s), (best = k);
    return { site, n: best };
  }
}

/**
 * Lohnt es sich noch, die gelegte Bombe zu entschärfen? Sonst rettet der Verteidiger seine Waffe für die nächste Runde.
 * `reach` = Laufzeit zur Bombe (s), `defuse` = Dauer des Entschärfens (s), `brave` = das Team versucht es trotz Unterzahl
 */
export function shouldSave(o: { left: number; reach: number; defuse: number; mates: number; foes: number; gun: number; last: boolean; brave: boolean }): boolean {
  if (o.last || o.gun < 1500) return false;
  if (o.left < o.reach + o.defuse) return true;
  // zwei oder mehr in Unterzahl (3 gegen 5, 2 gegen 4, 1 gegen 3): kaum zu holen, außer das Team ist mutig
  return !o.brave && o.foes - o.mates >= 2;
}
