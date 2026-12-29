/**
 * SPERRSTUNDE: das Buch der Nächte. Was von Nacht zu Nacht bleibt: Ruf mit Stufen, drei Aufträge, die Vitrine mit den
 * geretteten Fundstücken und die eigenen Bestwerte. Nur Rechenregeln, kein Speicher: Wer das Buch aufbewahrt, entscheidet
 * der Aufrufer. Nichts davon läuft ab, geht verloren oder kostet Geld.
 */
import { LOOT_TIERS, TREASURE } from './sim/loot';
import { NIGHTS, TOOLS, type CurfewResult, type NightStats } from './sim/curfew';

/** Was eine Nacht gebracht hat, für Aufträge und Abrechnung */
export interface NightTally extends NightStats {
  /** Wert der geretteten Beute, Kopfgeld, gerettete Stücke, davon episch oder besser */
  haul: number;
  gold: number;
  pieces: number;
  epic: number;
  boxes: number;
}

type Grade = 1 | 2 | 3;
export interface JobDef {
  id: string;
  /** Ziel je Schwierigkeit; fehlt eines, gibt es den Auftrag dort nicht */
  goal: readonly [number, number, number];
  get: (t: NightTally) => number;
  /** muss in einer einzigen Nacht gelingen, sonst zählt jede Nacht dazu */
  once?: boolean;
  text: (n: number) => string;
}
const many = (one: string, more: string) => (n: number) => (n === 1 ? one : more.replace('#', String(n)));
const J = (id: string, goal: JobDef['goal'], get: JobDef['get'], text: JobDef['text'], once?: true): JobDef => ({ id, goal, get, text, once });
/** 0 = in dieser Schwierigkeit nicht im Angebot */
export const JOBS: readonly JobDef[] = [
  J('crates', [4, 8, 14], (t) => t.crates, many('Öffne eine Lagerkiste', 'Öffne # Lagerkisten')),
  J('safes', [2, 4, 7], (t) => t.safes, many('Öffne einen Tresor', 'Öffne # Tresore')),
  J('vaults', [0, 1, 3], (t) => t.vaults, many('Öffne einen Haupttresor', 'Öffne # Haupttresore')),
  J('boxes', [3, 5, 7], (t) => t.boxes, many('', 'Öffne in einer Nacht # Behälter'), true),
  J('perfect', [5, 12, 24], (t) => t.perfect, many('', 'Bohre # perfekte Treffer')),
  J('chain', [2, 4, 7], (t) => t.chain, many('', 'Bohre # perfekte Treffer hintereinander'), true),
  J('secrets', [1, 2, 4], (t) => t.secrets, many('Finde ein Geheimfach', 'Finde # Geheimfächer')),
  J('drops', [0, 1, 2], (t) => t.drops, many('Brich einen Abwurf auf', 'Brich # Abwürfe auf')),
  J('tips', [1, 2, 4], (t) => t.tips, many('Hole das legendäre Stück aus dem Tipp', 'Hole # legendäre Stücke aus Tipps')),
  J('guard', [0, 0, 1], (t) => t.guard, many('Schalte den Nachtwächter aus', '')),
  J('sent', [1, 2, 4], (t) => t.sent, many('Schicke ein Stück mit der Rohrpost', 'Schicke # Stücke mit der Rohrpost')),
  J('tools', [2, 4, 8], (t) => t.tools, many('', 'Setze # Werkzeuge ein')),
  J('zombies', [6, 15, 35], (t) => t.zombies, many('', 'Schalte # Infizierte aus')),
  J('humans', [1, 3, 6], (t) => t.humans, many('Schalte einen Gegner eines anderen Trupps aus', 'Schalte # Gegner anderer Trupps aus')),
  J('catches', [1, 3, 6], (t) => t.catches, many('Fange als Infizierter einen Menschen', 'Fange als Infizierter # Menschen')),
  J('reborn', [0, 1, 2], (t) => t.reborn, many('Werde vom Infizierten wieder zum Menschen', 'Werde #-mal wieder zum Menschen')),
  J('silent', [0, 1, 3], (t) => t.silent, many('Öffne im Dunkeln etwas ohne Fehlgriff', 'Öffne im Dunkeln # Behälter ohne Fehlgriff')),
  J('seat', [1, 2, 4], (t) => t.seat, many('Erreiche den letzten Zug', 'Erreiche #-mal den letzten Zug')),
  J('won', [0, 1, 3], (t) => t.won, many('Gewinne eine Nacht mit deinem Trupp', 'Gewinne # Nächte mit deinem Trupp')),
  J('haul', [150, 450, 1000], (t) => t.haul, many('', 'Rette Beute im Wert von #')),
  J('night', [120, 220, 340], (t) => t.haul, many('', 'Rette in einer Nacht Beute im Wert von #'), true),
  J('pieces', [4, 10, 18], (t) => t.pieces, many('', 'Rette # Fundstücke')),
  J('epic', [1, 3, 6], (t) => t.epic, many('Rette ein episches Stück oder besser', 'Rette # epische Stücke oder besser')),
];
export const JOB: Readonly<Record<string, JobDef>> = Object.fromEntries(JOBS.map((j) => [j.id, j]));
export const JOB_PAY = [25, 45, 80] as const;
export const JOB_SLOTS = 3;

export interface Job {
  id: string;
  grade: Grade;
  got: number;
}
export const jobGoal = (j: Pick<Job, 'id' | 'grade'>) => JOB[j.id].goal[j.grade - 1];
export const jobText = (j: Pick<Job, 'id' | 'grade'>) => JOB[j.id].text(jobGoal(j));
/** Stand eines Auftrags, wenn diese Nacht so endet */
export const jobStep = (j: Job, t: NightTally): number => {
  const d = JOB[j.id],
    v = d.get(t);
  return Math.min(jobGoal(j), d.once ? Math.max(j.got, v) : j.got + v);
};

// ------------------------------------------------------------------ Ruf

export const FAME = { play: 15, seat: 25, win: 30, perHaul: 8, perGold: 5, best: 15 } as const;
/** Ruf von Stufe n zu n + 1: erst schnell, dann gleichmäßig */
export const fameStep = (level: number) => Math.min(260, 60 + 14 * (level - 1));
export interface Level {
  level: number;
  /** Fortschritt in dieser Stufe und ihr Umfang */
  at: number;
  of: number;
}
export function levelOf(fame: number): Level {
  let level = 1,
    at = Math.max(0, fame);
  while (at >= fameStep(level)) at -= fameStep(level++);
  return { level, at, of: fameStep(level) };
}
const TITLES: readonly (readonly [number, string])[] = [
  [1, 'Neuling'],
  [3, 'Taschendieb'],
  [6, 'Einbrecher'],
  [10, 'Nachtfalke'],
  [15, 'Tresorknacker'],
  [20, 'Schattenläufer'],
  [27, 'Meisterdieb'],
  [35, 'Phantom'],
  [45, 'Legende der Sperrstunde'],
];
export const titleOf = (level: number) => TITLES.filter((t) => level >= t[0]).at(-1)![1];
/** Was eine Stufe außer einer Kistenmarke noch bringt */
export const levelGift = (level: number): string | null => {
  const tool = TOOLS.find((t) => t.level === level),
    title = TITLES.find((t) => t[0] === level);
  return tool ? `Werkzeug: ${tool.name}` : title ? `Titel: ${title[1]}` : null;
};
export const toolsAt = (level: number): number[] => TOOLS.flatMap((t, i) => (t.level <= level ? [i] : []));

// ------------------------------------------------------------------ Vitrine

/** Kistenmarken für ein volles Regal, je Seltenheit */
export const SHELF_PAY = [2, 3, 4, 6, 10] as const;
export const shelfFull = (found: readonly number[], tier: number) => LOOT_TIERS[tier].every((i) => found[i] > 0);

// ------------------------------------------------------------------ Das Buch

export interface NightBook {
  v: 1;
  fame: number;
  jobs: Job[];
  /** zuletzt erledigte oder getauschte Aufträge: kommen nicht gleich wieder */
  past: string[];
  /** Vitrine: wie oft jedes Fundstück gerettet wurde */
  found: number[];
  shelves: number;
  /** Bestwert einer Nacht, Nächte, Siege, Fahrten */
  best: number;
  nights: number;
  wins: number;
  seats: number;
  /** Lage der nächsten Nacht (NIGHTS) */
  next: number;
  /** gewähltes Werkzeug (TOOLS) */
  tool: number;
  /** ein Auftrag darf je Nacht getauscht werden */
  swap: boolean;
}
export type Dice = (n: number) => number;

function drawJob(level: number, taken: readonly string[], dice: Dice): Job {
  const top: Grade = level < 4 ? 1 : level < 10 ? 2 : 3;
  // eine Stufe leichter kommt auch weiter vor, damit immer etwas schnell Erreichbares dabei ist
  const grade = Math.max(1, top - (dice(3) === 0 ? 1 : 0)) as Grade;
  const free = JOBS.filter((j) => j.goal[grade - 1] > 0 && !taken.includes(j.id));
  return { id: free[dice(free.length)].id, grade, got: 0 };
}
export function newBook(dice: Dice): NightBook {
  const jobs: Job[] = [];
  // Der erste Auftrag gelingt fast jedem in der ersten Nacht
  jobs.push({ id: 'crates', grade: 1, got: 0 });
  while (jobs.length < JOB_SLOTS) jobs.push(drawJob(1, jobs.map((j) => j.id), dice));
  return { v: 1, fame: 0, jobs, past: [], found: TREASURE.map(() => 0), shelves: 0, best: 0, nights: 0, wins: 0, seats: 0, next: 0, tool: 0, swap: true };
}
/** Gespeichertes prüfen: Alles Unbekannte oder Kaputte wird ersetzt, nie vertraut */
export function readBook(raw: unknown, dice: Dice): NightBook {
  const b = newBook(dice);
  if (!raw || typeof raw !== 'object' || (raw as NightBook).v !== 1) return b;
  const r = raw as Record<string, unknown>,
    num = (v: unknown, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.floor(v)) : 0);
  for (const k of ['fame', 'best', 'nights', 'wins', 'seats'] as const) b[k] = num(r[k]);
  b.shelves = num(r.shelves, 31);
  if (Array.isArray(r.found)) b.found = TREASURE.map((_, i) => num((r.found as unknown[])[i]));
  b.next = num(r.next, NIGHTS.length - 1);
  const level = levelOf(b.fame).level;
  b.tool = toolsAt(level).includes(num(r.tool)) ? num(r.tool) : 0;
  b.swap = r.swap !== false;
  if (Array.isArray(r.past)) b.past = r.past.filter((x): x is string => typeof x === 'string' && x in JOB).slice(0, 4);
  if (Array.isArray(r.jobs)) {
    const jobs = (r.jobs as Partial<Job>[]).filter((j) => j && typeof j.id === 'string' && Object.hasOwn(JOB, j.id) && (j.grade === 1 || j.grade === 2 || j.grade === 3) && JOB[j.id].goal[j.grade - 1] > 0);
    const seen = new Set<string>();
    b.jobs = jobs.filter((j) => !seen.has(j.id!) && seen.add(j.id!)).slice(0, JOB_SLOTS).map((j) => ({ id: j.id!, grade: j.grade!, got: Math.min(num(j.got), jobGoal(j as Job) - 1) }));
    while (b.jobs.length < JOB_SLOTS) b.jobs.push(drawJob(level, [...b.jobs.map((j) => j.id), ...b.past], dice));
  }
  return b;
}

export function tallyOf(stats: NightStats, mine?: CurfewResult['players'][number], won = false): NightTally {
  const items = mine?.[5] ?? [];
  return {
    ...stats,
    haul: mine?.[2] ?? 0,
    gold: mine?.[3] ?? 0,
    pieces: items.length,
    epic: items.filter((i) => TREASURE[i].tier >= 2).length,
    boxes: stats.crates + stats.safes + stats.vaults,
    seat: mine?.[4] ? 1 : 0,
    won: won ? 1 : 0,
  };
}

export interface NightReport {
  before: Level;
  after: Level;
  /** Ruf: wofür wie viel */
  fame: [string, number][];
  jobs: { job: Job; to: number; done: boolean }[];
  /** gerettete Fundstücke, neue davon, dadurch volle Regale */
  items: number[];
  fresh: number[];
  shelves: number[];
  /** Kistenmarken aus Stufen und Regalen */
  tokens: number;
  gifts: string[];
  haul: number;
  best: number;
  record: boolean;
  /** Punkte bis zum Sieg (0 = gewonnen oder gleichauf) */
  short: number;
  next: number;
}

/** Eine Nacht abrechnen */
export function settleNight(book: NightBook, res: CurfewResult, id: number, stats: NightStats, dice: Dice): { book: NightBook; report: NightReport } {
  const mine = res.players.find((p) => p[0] === id),
    squad = mine?.[1] ?? -1,
    won = res.win >= 0 && squad === res.win,
    t = tallyOf(stats, mine, won),
    items = [...(mine?.[5] ?? [])].sort((a, b) => TREASURE[a].value - TREASURE[b].value);
  const total = (s: number) => (res.squads[s] ? res.squads[s][0] + res.squads[s][1] : 0);
  const record = t.haul > book.best;
  const fame: [string, number][] = [['Nacht gespielt', FAME.play]];
  const add = (why: string, n: number) => void (n > 0 && fame.push([why, n]));
  add('Letzter Zug erreicht', t.seat * FAME.seat);
  add('Sieg mit dem Trupp', t.won * FAME.win);
  add('Gerettete Beute', Math.round(t.haul / FAME.perHaul));
  add('Kopfgeld', Math.round(t.gold / FAME.perGold));
  // ab der zweiten Nacht: Beim ersten Mal ist alles ein Rekord
  if (record && book.nights) add('Neuer Bestwert', FAME.best);
  const jobs = book.jobs.map((job) => {
    const to = jobStep(job, t),
      done = to >= jobGoal(job);
    if (done) add(`Auftrag: ${jobText(job)}`, JOB_PAY[job.grade - 1]);
    return { job, to, done };
  });
  const before = levelOf(book.fame),
    sum = book.fame + fame.reduce((s, f) => s + f[1], 0),
    after = levelOf(sum);
  const found = [...book.found],
    fresh = [...new Set(items)].filter((i) => !found[i]);
  for (const i of items) found[i]++;
  let bits = book.shelves;
  const shelves = LOOT_TIERS.flatMap((_, k) => (!(bits & (1 << k)) && shelfFull(found, k) ? [k] : []));
  for (const k of shelves) bits |= 1 << k;
  const gifts: string[] = [];
  for (let l = before.level + 1; l <= after.level; l++) {
    const g = levelGift(l);
    if (g) gifts.push(g);
  }
  const past = [...jobs.filter((j) => j.done).map((j) => j.job.id), ...book.past].slice(0, 4);
  const open: Job[] = jobs.filter((j) => !j.done).map((j) => ({ ...j.job, got: JOB[j.job.id].once ? 0 : j.to }));
  // an derselben Stelle nachrücken, damit die Liste ruhig bleibt
  const list = jobs.map((j) => {
    if (!j.done) return open.find((o) => o.id === j.job.id)!;
    const fresh = drawJob(after.level, [...open.map((o) => o.id), ...past], dice);
    open.push(fresh);
    return fresh;
  });
  // Die nächste Nacht ist nie dieselbe wie eben
  const other = NIGHTS.map((_, i) => i).filter((i) => i !== res.night && i !== 0);
  const next = other[dice(other.length)];
  return {
    book: { ...book, fame: sum, jobs: list, past, found, shelves: bits, best: Math.max(book.best, t.haul), nights: book.nights + 1, wins: book.wins + t.won, seats: book.seats + t.seat, next, swap: true },
    report: {
      before,
      after,
      fame,
      jobs,
      items,
      fresh,
      shelves,
      tokens: after.level - before.level + shelves.reduce((s, k) => s + SHELF_PAY[k], 0),
      gifts,
      haul: t.haul,
      best: Math.max(book.best, t.haul),
      record,
      short: won || squad < 0 ? 0 : Math.max(0, Math.max(...res.squads.map((_, s) => (s === squad ? 0 : total(s)))) - total(squad)),
      next,
    },
  };
}

/** Einen Auftrag gegen einen anderen tauschen: einmal je Nacht, kostet nichts */
export function swapJob(book: NightBook, k: number, dice: Dice): NightBook {
  if (!book.swap || !book.jobs[k]) return book;
  const past = [book.jobs[k].id, ...book.past].slice(0, 4),
    jobs = book.jobs.map((j, i) => (i === k ? drawJob(levelOf(book.fame).level, [...book.jobs.map((o) => o.id), ...past], dice) : j));
  return { ...book, jobs, past, swap: false };
}
