import { mulberry32 } from '../math';
import type { RadioId, SimEvent, Team } from '../protocol';
import type { SimPlayer } from './types';

/**
 * Funksprüche: Mitspieler (Menschen und Bots) melden automatisch, was sie gerade tun. Der Server entscheidet,
 * wer wann spricht, damit alle im Team dasselbe hören und der Funk nie durcheinanderläuft. Gegner bekommen
 * nichts davon (`eventVisibleTo` / `visibleTo`). Eigener Zufall, damit Funk den Spielablauf nicht beeinflusst.
 */
export const RADIO = {
  /** Mindestabstand zwischen zwei Sprüchen im Team (s); Wichtiges darf nach der halben Zeit dazwischen */
  channelGap: 2.6,
  /** derselbe Spieler frühestens wieder nach (s) */
  speakerGap: 5,
  /** so lange darf eine Meldung auf einen freien Funk warten (s) */
  patience: 2.5,
} as const;

/** Wichtigkeit (2 = immer, 1 = normal, 0 = nur wenn sonst Ruhe ist), Wahrscheinlichkeit, Sperre für denselben Inhalt im Team (s) */
const RULES: Record<RadioId, [0 | 1 | 2, number, number]> = {
  reload: [0, 0.5, 9],
  frag: [1, 0.9, 5],
  flash: [1, 0.9, 5],
  smoke: [1, 0.8, 8],
  fire: [1, 0.9, 5],
  enemy: [1, 0.8, 9],
  enemyA: [1, 1, 9],
  enemyB: [1, 1, 9],
  goA: [1, 1, 20],
  goB: [1, 1, 20],
  go: [0, 0.7, 20],
  plant: [2, 1, 15],
  plantedA: [2, 1, 20],
  plantedB: [2, 1, 20],
  defuse: [2, 1, 12],
  bombDown: [2, 1, 10],
  bombUp: [1, 0.8, 12],
  kill: [0, 0.45, 6],
  manDown: [1, 0.55, 8],
  hurt: [1, 0.6, 10],
  last: [2, 1, 30],
  win: [2, 1, 5],
  lose: [2, 0.8, 5],
  zRun: [1, 0.9, 14],
  zMany: [1, 0.8, 30],
  zHold: [2, 1, 20],
  // nur über das Funkmenü (`order`) bzw. als Antwort der Bots
  help: [2, 1, 3],
  cover: [2, 1, 3],
  back: [2, 1, 3],
  hold: [2, 1, 3],
  follow: [2, 1, 3],
  clear: [1, 1, 3],
  yes: [1, 1, 1],
  no: [1, 1, 1],
  nice: [1, 1, 3],
  // Absprachen der Bots: Kauf, Angriffsplan, Waffe retten
  save: [2, 1, 20],
  force: [2, 1, 20],
  execute: [1, 1, 20],
  fakeA: [2, 1, 20],
  fakeB: [2, 1, 20],
  rush: [1, 1, 20],
  keep: [1, 1, 15],
  gift: [1, 1, 4],
};

interface Host {
  readonly players: Map<number, SimPlayer>;
  readonly time: number;
  readonly events: SimEvent[];
}

export class Radio {
  private readonly rng = mulberry32(4711);
  private readonly free: Record<1 | 2, number> = { 1: 0, 2: 0 };
  private readonly spoke = new Map<number, number>();
  private readonly said = new Map<string, number>();
  private queue: { team: 1 | 2; id: RadioId; who: number; from: number; until: number; at: string }[] = [];

  constructor(private readonly host: Host) {}

  /** Spieler `p` meldet etwas. `delay`: erst nach so vielen Sekunden, `at`: Ort, um den es geht */
  say(p: SimPlayer, id: RadioId, delay = 0, at = '') {
    if (p.team === 0 || p.zclass > 0) return;
    this.enqueue(p.team as 1 | 2, id, p.id, delay, at);
  }

  /** Irgendein lebender Mitspieler meldet etwas (nach Möglichkeit ein Bot, denn Menschen sprechen selbst) */
  team(team: Team, id: RadioId, delay = 0, at = '') {
    if (team === 1 || team === 2) this.enqueue(team, id, 0, delay, at);
  }

  /** Von Hand ausgelöst (Funkmenü): geht sofort raus und hält den Funk kurz frei */
  order(p: SimPlayer, id: RadioId, at = '') {
    const team = p.team as 1 | 2;
    const t = this.host.time;
    this.queue = this.queue.filter((q) => q.team !== team || RULES[q.id][0] === 2);
    this.said.set(`${team}${id}`, t);
    this.spoke.set(p.id, t);
    this.free[team] = t + RADIO.channelGap / 2;
    this.host.events.push({ e: 'radio', p: p.id, m: id, v: Math.floor(this.rng() * 6), o: 1, ...(at && { at }) });
  }

  private enqueue(team: 1 | 2, id: RadioId, who: number, delay: number, at: string) {
    const [prio, chance, block] = RULES[id];
    const t = this.host.time;
    const key = `${team}${id}`;
    if (t < (this.said.get(key) ?? -1e9) + block || this.rng() > chance) return;
    if (prio === 0 && !delay && (t < this.free[team] || this.queue.some((q) => q.team === team))) return;
    this.said.set(key, t);
    this.queue.push({ team, id, who, at, from: t + delay, until: t + delay + (prio === 2 ? RADIO.patience * 2 : RADIO.patience) });
  }

  /** Neue Runde: Altes verwerfen */
  clear() {
    this.queue = [];
    this.said.clear();
  }

  private speaker(team: 1 | 2): SimPlayer | null {
    const t = this.host.time;
    const pool = [...this.host.players.values()].filter((p) => p.team === team && p.alive && p.zclass === 0);
    const bots = pool.filter((p) => p.bot);
    const rested = (bots.length ? bots : pool).filter((p) => t >= (this.spoke.get(p.id) ?? -1e9) + RADIO.speakerGap);
    const from = rested.length ? rested : bots.length ? bots : pool;
    return from.length ? from[Math.floor(this.rng() * from.length)] : null;
  }

  update() {
    if (!this.queue.length) return;
    const t = this.host.time;
    this.queue = this.queue.filter((q) => {
      if (t < q.from) return true;
      if (t > q.until) return false;
      const prio = RULES[q.id][0];
      if (t < this.free[q.team] - (prio === 2 ? RADIO.channelGap / 2 : 0)) return true;
      const p = q.who ? this.host.players.get(q.who) : this.speaker(q.team);
      // Tote funken nicht (Rundenende ausgenommen)
      if (!p || p.team !== q.team || (!p.alive && q.id !== 'win' && q.id !== 'lose')) return false;
      if (q.who && prio < 2 && t < (this.spoke.get(p.id) ?? -1e9) + RADIO.speakerGap) return false;
      this.spoke.set(p.id, t);
      this.free[q.team] = t + RADIO.channelGap;
      this.host.events.push({ e: 'radio', p: p.id, m: q.id, v: Math.floor(this.rng() * 6), ...(q.at && { at: q.at }) });
      return false;
    });
  }
}
