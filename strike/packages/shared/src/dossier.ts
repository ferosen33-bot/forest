import { CAST, GOAL_MODES, PERSON, type Chapter, type Goal } from './cast';
import type { MatchResult, ModeId } from './protocol';
import { matchWon } from './protocol';
import { currentWeapon, WEAPON_BY_ID } from './weapons';

/**
 * Die Akte: Fortschritt eines Spielers über alle Modi. Stufe, Waffenstufen und die Geschichten der Leute von SIGNAL BAY.
 * Reine Rechenregeln: online führt der Server die Akte je Konto, gegen Bots und „Mit Freunden“ das Gerät. Nichts davon ist
 * käuflich, nichts verfällt und nichts macht im Spiel stärker.
 */
export interface Dossier {
  v: 1;
  /** Sendezeit: gesammelte Erfahrung */
  xp: number;
  /** gezählte Abschüsse je Waffe */
  guns: Record<string, number>;
  /** erledigte Kapitel je Person */
  bonds: Record<string, number>;
  /** angenommene Aufträge und ihr Stand */
  jobs: Record<string, number>;
  /** gewählter Titel und Kartenbild; leer = der neueste */
  title: string;
  card: string;
}
export const JOB_MAX = 3;
export const emptyDossier = (): Dossier => ({ v: 1, xp: 0, guns: {}, bonds: {}, jobs: {}, title: '', card: '' });

// ------------------------------------------------------------------ Stufen

/** Erfahrung von Stufe n zu n + 1: die erste nach einem Match, dann langsam mehr, ab Stufe 35 gleichmäßig */
export const xpStep = (level: number) => Math.min(3000, 450 + 75 * (level - 1));
export interface Rung {
  level: number;
  at: number;
  of: number;
}
export function rungOf(xp: number): Rung {
  let level = 1,
    at = Math.max(0, Math.floor(xp));
  while (at >= xpStep(level)) at -= xpStep(level++);
  return { level, at, of: xpStep(level) };
}
export const xpAt = (level: number) => {
  let n = 0;
  for (let i = 1; i < level; i++) n += xpStep(i);
  return n;
};

export interface TitleDef {
  id: string;
  name: string;
  level?: number;
  person?: string;
}
export const LEVEL_TITLES: readonly TitleDef[] = (
  [
    [1, 'Frischling am Mikro'],
    [3, 'Störgeräusch'],
    [5, 'Testton'],
    [8, 'Kurzwelle'],
    [12, 'Stammhörer'],
    [16, 'Nachtsendung'],
    [20, 'Mittelwelle'],
    [25, 'Funkturm'],
    [30, 'Trägerwelle'],
    [40, 'Dauersendung'],
    [50, 'Stimme der Bucht'],
    [75, 'Sendegewalt'],
    [100, 'Das Signal'],
  ] as const
).map(([level, name]) => ({ id: `t${level}`, name, level }));
export const TITLES_ALL: readonly TitleDef[] = [...LEVEL_TITLES, ...CAST.map((p) => ({ id: `t_${p.id}`, name: p.title, person: p.id }))];

export interface CardDef {
  id: string;
  name: string;
  level?: number;
  person?: string;
  /** Grundfarbe, Akzent und Muster (gezeichnet in ui/PlayerCard.tsx) */
  look: readonly [string, string, CardArt];
}
export type CardArt = 'wave' | 'grid' | 'rings' | 'rays' | 'topo' | 'hex' | 'bars' | 'stars' | 'noise' | 'bolt';
export const CARDS: readonly CardDef[] = [
  { id: 'c1', name: 'Ruhesignal', level: 1, look: ['#1b2733', '#7fb4cc', 'wave'] },
  { id: 'c4', name: 'Raster', level: 4, look: ['#1a2330', '#4fb7ff', 'grid'] },
  { id: 'c7', name: 'Echolot', level: 7, look: ['#0f2a2c', '#3fe0c5', 'rings'] },
  { id: 'c10', name: 'Morgenröte', level: 10, look: ['#38203a', '#ff8d6b', 'rays'] },
  { id: 'c14', name: 'Seekarte', level: 14, look: ['#10283c', '#8fd3ff', 'topo'] },
  { id: 'c18', name: 'Bienenstock', level: 18, look: ['#2f2410', '#ffc23c', 'hex'] },
  { id: 'c22', name: 'Vollausschlag', level: 22, look: ['#1d2a18', '#a5f24a', 'bars'] },
  { id: 'c28', name: 'Klare Nacht', level: 28, look: ['#141833', '#b3b9ff', 'stars'] },
  { id: 'c35', name: 'Bildstörung', level: 35, look: ['#2a1a2e', '#ff5fd0', 'noise'] },
  { id: 'c45', name: 'Gewitterfront', level: 45, look: ['#17213c', '#ffe14d', 'bolt'] },
  { id: 'c60', name: 'Goldwelle', level: 60, look: ['#32260c', '#ffd873', 'wave'] },
  { id: 'c100', name: 'Achtundachtzig Komma acht', level: 100, look: ['#3a0f14', '#ff4b3e', 'rays'] },
  ...CAST.map((p, i) => ({ id: `c_${p.id}`, name: `Von ${p.name}`, person: p.id, look: ['#1c2026', p.color, (['rays', 'wave', 'bolt', 'grid', 'rings', 'hex', 'bars', 'topo', 'wave', 'bars', 'stars', 'noise'] as const)[i]] as const })),
];
type Need = { level?: number; person?: string };
/** Hat man, was Titel oder Karte verlangen? */
export const earned = (d: Dossier, x: Need) => (x.person ? (d.bonds[x.person] ?? 0) >= PERSON[x.person].chapters.length : rungOf(d.xp).level >= (x.level ?? 1));
/** Gewählter Titel, sonst der höchste nach Stufe */
export const titleFor = (d: Dossier): TitleDef => TITLES_ALL.find((t) => t.id === d.title && earned(d, t)) ?? LEVEL_TITLES.filter((t) => earned(d, t)).at(-1)!;
export const cardFor = (d: Dossier): CardDef => CARDS.find((c) => c.id === d.card && earned(d, c)) ?? CARDS.filter((c) => c.level && earned(d, c)).at(-1)!;
export const TITLE_BY_ID: Record<string, TitleDef> = Object.fromEntries(TITLES_ALL.map((t) => [t.id, t]));
export const CARD_BY_ID: Record<string, CardDef> = Object.fromEntries(CARDS.map((c) => [c.id, c]));

/** Lackierungen, die es für Stufen gibt (skins.ts, rewards.ts) */
export const LEVEL_PAINTS: readonly (readonly [number, string])[] = [
  [10, 'l_carrier'],
  [25, 'l_tower'],
  [50, 'l_voice'],
  [100, 'l_signal'],
];
export interface Gift {
  tokens: number;
  shards: number;
  title?: TitleDef;
  card?: CardDef;
  paint?: string;
  /** Leute, die einem ab jetzt Aufträge geben */
  people: string[];
}
/** Was das Erreichen einer Stufe bringt: immer eine Kistenmarke, alle fünf Stufen zwei und Splitter */
export function giftAt(level: number): Gift {
  const five = level % 5 === 0;
  return {
    tokens: level < 2 ? 0 : five ? 2 : 1,
    shards: level >= 2 && five ? 10 : 0,
    title: LEVEL_TITLES.find((t) => t.level === level && level > 1),
    card: CARDS.find((c) => c.level === level && level > 1),
    paint: LEVEL_PAINTS.find((p) => p[0] === level)?.[1],
    people: level > 1 ? CAST.filter((p) => p.from === level).map((p) => p.id) : [],
  };
}

// ------------------------------------------------------------------ Waffenstufen

export const GUN_STAGES: readonly { need: number; name: string }[] = [
  { need: 25, name: 'Bekannt' },
  { need: 75, name: 'Vertraut' },
  { need: 175, name: 'Geübt' },
  { need: 350, name: 'Verwachsen' },
  { need: 700, name: 'Meister' },
];
export const gunStage = (kills: number) => GUN_STAGES.filter((s) => kills >= s.need).length;
/** „Meisterschliff“ gibt es je Waffe einzeln */
export const MASTER_PAINT = 'master';
export const mastered = (guns: Record<string, number> | undefined, weapon: string) => gunStage(guns?.[weapon] ?? 0) >= GUN_STAGES.length;

// ------------------------------------------------------------------ Abrechnung

/** Ein Spieler in einem beendeten Match, wie ihn die Akte zählt */
export interface FileTally {
  mode: ModeId;
  map: string;
  won: boolean;
  secs: number;
  kills: number;
  hs: number;
  assists: number;
  damage: number;
  mvps: number;
  guns: Record<string, number>;
  /** überstandene Wellen, gerettete Beute, Platz im Zug */
  waves: number;
  value: number;
  seat: boolean;
}
/** Modi, in denen Horden fallen: dort zählt ein Abschuss weniger */
const horde = (m: ModeId) => m === 'zombie' || m === 'shift';

export function fileTally(r: MatchResult, id: number): FileTally | null {
  const p = r.players.find((x) => x.id === id);
  if (!p || p.bot || p.abandoned || r.mode === 'practice' || r.mode === 'hub') return null;
  const c = r.curfew?.players.find((x) => x[0] === id);
  return {
    mode: r.mode,
    map: r.mapId,
    won: matchWon(r, p),
    secs: r.durationSec,
    // In den Zombie-Modi stehen gefallene Horden nur in der Zählung je Waffe
    kills: horde(r.mode) ? Math.max(p.kills, Object.values(p.guns ?? {}).reduce((n, k) => n + k, 0)) : p.kills,
    hs: p.hs,
    assists: p.assists,
    damage: Math.round(p.damage),
    mvps: p.mvps,
    guns: p.guns ?? {},
    waves: r.shift ? Math.max(0, r.shift.win ? r.shift.wave : r.shift.wave - 1) : 0,
    value: c?.[4] ? c[2] : 0,
    seat: !!c?.[4],
  };
}

/** Erfahrung für einen Abschuss und eine Vorlage (auch für die Einblendung am Fadenkreuz) */
export const killXp = (m: ModeId, hs: boolean) => (horde(m) ? 2 + +hs : 12 + (hs ? 5 : 0));
export const ASSIST_XP = 7;

export type XpLine = readonly [label: string, xp: number];
/** Erfahrung eines Matches, Posten für Posten */
export function xpLines(t: FileTally): XpLine[] {
  if (t.secs < 45) return [];
  const cap = (n: number, max: number) => Math.min(max, Math.round(n));
  const lines: XpLine[] = [
    ['Sendezeit', cap((t.secs / 60) * 14, 420)],
    [t.won ? 'Sieg' : 'Bis zum Ende dabei', t.won ? 160 : 60],
    ['Abschüsse', cap(t.kills * killXp(t.mode, false), 480)],
    ['Kopfschüsse', cap(t.hs * (killXp(t.mode, true) - killXp(t.mode, false)), 150)],
    ['Vorlagen', cap(t.assists * ASSIST_XP, 120)],
    ['Bester der Runde', cap(t.mvps * 25, 200)],
    ['Wellen', cap(t.waves * 22, 260)],
    ['Beute', cap(t.value / 40, 220)],
  ];
  return lines.filter((l) => l[1] > 0);
}

const countOf = (g: Goal, t: FileTally): number => {
  if (g.map && g.map[0] !== t.map) return 0;
  if (g.mode && !GOAL_MODES[g.mode].modes.includes(t.mode)) return 0;
  switch (g.what) {
    case 'kills':
      return g.gun ? Object.entries(t.guns).reduce((n, [w, k]) => n + (w === g.gun || WEAPON_BY_ID[w]?.category === g.gun ? k : 0), 0) : t.kills;
    case 'wins':
      return +t.won;
    case 'matches':
      return 1;
    case 'seats':
      return +t.seat;
    default:
      return t[g.what];
  }
};
/** Stand eines Auftrags nach diesem Match */
export const goalStep = (g: Goal, had: number, t: FileTally) => Math.min(g.n, g.once ? Math.max(had, countOf(g, t)) : had + countOf(g, t));

export const chapterOf = (d: Dossier, person: string): Chapter | null => PERSON[person]?.chapters[d.bonds[person] ?? 0] ?? null;
export const CHAPTER_XP = [250, 450, 700, 1200] as const;
/** Kistenmarken je Kapitel */
export const CHAPTER_TOKENS = [1, 1, 2, 3] as const;

export const knows = (d: Dossier, person: string) => !!PERSON[person] && rungOf(d.xp).level >= PERSON[person].from;
/** Auftrag annehmen; unmöglich = unverändert */
export function takeJob(d: Dossier, person: string): Dossier {
  if (!Object.hasOwn(PERSON, person) || person in d.jobs || Object.keys(d.jobs).length >= JOB_MAX || !knows(d, person) || !chapterOf(d, person)) return d;
  return { ...d, jobs: { ...d.jobs, [person]: 0 } };
}
/** Auftrag zurückgeben; der Stand ist dann weg */
export function dropJob(d: Dossier, person: string): Dossier {
  if (!(person in d.jobs)) return d;
  const jobs = { ...d.jobs };
  delete jobs[person];
  return { ...d, jobs };
}
export const wearTitle = (d: Dossier, id: string): Dossier => (id === '' || TITLES_ALL.some((t) => t.id === id && earned(d, t)) ? { ...d, title: id } : d);
export const wearCard = (d: Dossier, id: string): Dossier => (id === '' || CARDS.some((c) => c.id === id && earned(d, c)) ? { ...d, card: id } : d);

export interface DossierReport {
  before: number;
  after: number;
  lines: XpLine[];
  /** erreichte Stufen */
  ups: number[];
  /** Fortschritt der Aufträge: Person, Kapitel, vorher, nachher, erledigt */
  jobs: { who: string; ch: number; from: number; to: number; done: boolean }[];
  /** Waffen, die in diesem Match gezählt haben: vorher, nachher */
  guns: { id: string; from: number; to: number }[];
  tokens: number;
  shards: number;
}

export function settleDossier(d: Dossier, t: FileTally): { dossier: Dossier; report: DossierReport } {
  const lines = xpLines(t),
    before = d.xp;
  let next: Dossier = { ...d, guns: { ...d.guns }, bonds: { ...d.bonds }, jobs: { ...d.jobs } };
  let tokens = 0,
    shards = 0,
    gain = lines.reduce((n, l) => n + l[1], 0);
  const report: DossierReport = { before, after: before, lines, ups: [], jobs: [], guns: [], tokens: 0, shards: 0 };
  // Ein abgebrochener Kurzbesuch zählt nirgends
  if (!lines.length) return { dossier: d, report };
  for (const [who, had] of Object.entries(d.jobs)) {
    const ch = d.bonds[who] ?? 0,
      c = chapterOf(d, who);
    if (!c) {
      delete next.jobs[who];
      continue;
    }
    const to = goalStep(c.goal, had, t),
      done = to >= c.goal.n;
    if (to === had && !done) continue;
    report.jobs.push({ who, ch, from: had, to, done });
    if (!done) next.jobs[who] = to;
    else {
      delete next.jobs[who];
      next.bonds[who] = ch + 1;
      lines.push([`Auftrag von ${PERSON[who].name}`, CHAPTER_XP[ch]]);
      gain += CHAPTER_XP[ch];
      tokens += CHAPTER_TOKENS[ch];
    }
  }
  for (const [id, k] of Object.entries(t.guns)) {
    if (!WEAPON_BY_ID[id] || id === 'claws') continue;
    const n = horde(t.mode) ? Math.floor(k / 3) : k;
    if (n <= 0) continue;
    const from = d.guns[id] ?? 0,
      to = from + n,
      up = gunStage(to) - gunStage(from);
    next.guns[id] = to;
    report.guns.push({ id, from, to });
    tokens += up;
  }
  report.guns.sort((a, b) => b.to - b.from - (a.to - a.from));
  next = { ...next, xp: before + gain };
  for (let l = rungOf(before).level + 1; l <= rungOf(next.xp).level; l++) {
    const g = giftAt(l);
    report.ups.push(l);
    tokens += g.tokens;
    shards += g.shards;
  }
  return { dossier: next, report: { ...report, after: next.xp, tokens, shards } };
}

/** Gespeichertes prüfen; Unbekanntes und Unmögliches fällt weg */
export function readDossier(raw: unknown): Dossier {
  const d = emptyDossier(),
    o = (raw ?? {}) as Record<string, unknown>,
    int = (v: unknown, max = 1e9) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0),
    entries = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>) : []);
  if (typeof o !== 'object') return d;
  d.xp = int(o.xp);
  for (const [old, v] of entries(o.guns)) {
    // Abschüsse mit einer ausgemusterten Waffe zählen bei ihrer Nachfolgerin weiter
    const k = currentWeapon(old);
    if (Object.hasOwn(WEAPON_BY_ID, k) && int(v)) d.guns[k] = (d.guns[k] ?? 0) + int(v);
  }
  for (const [k, v] of entries(o.bonds)) if (Object.hasOwn(PERSON, k) && int(v)) d.bonds[k] = int(v, PERSON[k].chapters.length);
  for (const [k, v] of entries(o.jobs)) {
    const c = Object.hasOwn(PERSON, k) && chapterOf(d, k);
    if (c && Object.keys(d.jobs).length < JOB_MAX) d.jobs[k] = int(v, c.goal.n - 1);
  }
  if (typeof o.title === 'string' && Object.hasOwn(TITLE_BY_ID, o.title)) d.title = o.title;
  if (typeof o.card === 'string' && Object.hasOwn(CARD_BY_ID, o.card)) d.card = o.card;
  return d;
}

/** Was andere von der Akte sehen: Stufe, Titel, Kartenbild */
export interface Badge {
  lv: number;
  ti: string;
  ca: string;
}
export const badgeOf = (d: Dossier): Badge => ({ lv: rungOf(d.xp).level, ti: titleFor(d).id, ca: cardFor(d).id });
/** Vom Mitspieler gemeldete Plakette prüfen (nur „Mit Freunden“; online kommt sie aus dem Konto) */
export function readBadge(v: unknown): Badge | undefined {
  const b = v as Partial<Badge> | null;
  if (!b || typeof b !== 'object' || !Number.isInteger(b.lv) || b.lv! < 1 || b.lv! > 999) return undefined;
  const t = Object.hasOwn(TITLE_BY_ID, String(b.ti)) ? TITLE_BY_ID[b.ti!] : LEVEL_TITLES[0],
    c = Object.hasOwn(CARD_BY_ID, String(b.ca)) ? CARD_BY_ID[b.ca!] : CARDS[0];
  return { lv: b.lv!, ti: (t.level ?? 0) <= b.lv! ? t.id : 't1', ca: (c.level ?? 0) <= b.lv! ? c.id : 'c1' };
}
