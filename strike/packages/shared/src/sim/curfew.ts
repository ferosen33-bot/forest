import { hash32, type Vec3 } from '../math';
import type { ModeId } from '../protocol';
import type { CurfewDef, MapDef, SpawnPoint } from '../world/types';
import { getMap } from '../maps';
import type { LootOdds } from './loot';

/** SPERRSTUNDE: Zahlen des Modus (Zeiten in s, Strecken in m). Der Client nutzt sie für Anzeige und Darstellung mit. */
export const CURFEW = {
  squads: 4,
  squadSize: 3,
  seats: 6,
  /** Ausrüsten, Einstieg, Stromausfall, letzter Zug, Abfahrt ansehen, Ergebnis ansehen */
  prep: 12,
  heist: 140,
  dark: 130,
  train: 80,
  out: 7,
  end: 3.5,
  /** Wiedereinstieg: vor dem Stromausfall als Mensch, danach als Infizierter */
  respawn: 10,
  respawnInfected: 5,
  /** … und während der letzte Zug da ist: gleich wieder mitjagen */
  respawnLate: 3,
  respawnBot: 9,
  /** … und je Infiziertem dazu: Je weniger Menschen übrig sind, desto seltener kommen Bots wieder */
  respawnCrowd: 1.1,
  protect: 2,
  /** Rucksack: Plätze und Tempoverlust je Fundstück. Ist er voll, bleibt das Wertvollste drin. */
  bag: 6,
  weight: 0.022,
  pickup: 1.15,
  /** Kopfgeld eines Infizierten je Mensch, der nicht zum eigenen Trupp gehört; dazu ein Teil von dessen Beute */
  bounty: 40,
  share: 0.25,
  /** Lebenspunkte der Infizierten (Grundwert, je lebendem Menschen) und ihre Hiebe (leicht, schwer) */
  hp: [120, 13],
  claw: [26, 46],
  leapCooldown: 6,
  /** Infizierte werden mit jedem Fang stärker (höchstens so oft): Leben, Tempo, kürzere Pause vor dem Sprung */
  levels: 3,
  grow: { hp: 25, speed: 0.04, leap: 1 },
  /** So viele Fänge, und man ist einmal je Match wieder Mensch */
  reborn: 2,
  /** Schrei der Infizierten: Reichweite, Pause, so lange sehen alle Infizierten die Menschen */
  scream: { range: 28, cooldown: 15, show: 3.5 },
  /** Reichweite der Hand: Behälter, Zugtür */
  reach: 1.9,
  board: 1.6,
  /** Zug: Einfahrt, Ausfahrt */
  arrive: 8,
  leave: 6,
  /** Sind im Dunkeln nur noch so viele Menschen übrig, kommt er sofort: Das Finale findet fast immer statt */
  hurry: 4,
  /** So weit sieht ein Infizierter der Horde jemanden im Dunkeln: schleichend, stehend/gehend, mit Taschenlampe, nach einem Schuss */
  sight: { crouch: 3.5, base: 8, light: 15, shot: 26 },
  /** Bots greifen andere Trupps von sich aus erst auf diese Nähe an: mit Strom, im Dunkeln */
  temper: [7.5, 4],
  /** So lange zieht ein Geräusch an (s) */
  memory: 6,
  /**
   * Bohren mit Timing: Nach `gap` s läuft ein Zeiger in `sweep` s einmal um. Wer im Fenster klickt (`win`, in der Mitte `sweet`,
   * Anteile des Umlaufs), kommt ein Stück der Gesamtzeit voran und bohrt `hush` s leise; daneben klemmt der Bohrer und kracht.
   */
  drill: { gap: [0.55, 1.15], sweep: 1.15, win: 0.17, sweet: 0.055, good: 0.09, perfect: 0.16, hush: 1.8, jam: 0.8, clank: 1.6 },
  /** Abwurf: Fall, Aufbrechen (s) · Alarm-Tresor offen (s) · Notstrom (s), so viel schneller wird gebohrt */
  drop: { fall: 8, open: 3 },
  alarm: 36,
  power: { time: 14, drill: 2 },
  /** Nachtwächter: Leben (Grundwert, je lebendem Menschen), Tempo */
  guard: { hp: [700, 45], speed: 1.12 },
  /** Rohrpost: Zeit und Lärm */
  tube: { time: 2, noise: 20 },
  /** Lose Fundstücke, die je Match irgendwo liegen */
  finds: 26,
  /** Das Nachtauge verrät seinen Träger alle … s */
  eyePing: 3,
  /** Reichweite der Taschenlampe, die andere sehen (nur Anzeige) */
  beam: 26,
} as const;

export const SQUADS = [
  { name: 'Rot', color: '#ff5d5d' },
  { name: 'Blau', color: '#4fb4ff' },
  { name: 'Gelb', color: '#ffc93c' },
  { name: 'Grün', color: '#5fe08a' },
] as const;

/**
 * Behälter: Lagerkiste, Tresor, Haupttresor (elektronisch verriegelt, bis der Strom ausfällt). `odds` sind die Chancen je Stück,
 * `secret` die Zahl perfekter Treffer beim Bohren, ab der ein Geheimfach mit einem weiteren Stück aufgeht (0 = keins).
 */
export const BOXES = [
  { name: 'Lagerkiste', loot: 2, odds: [62, 30, 7, 1], secret: 0, time: 5, noise: 17, w: 1.1, d: 0.72, h: 0.8 },
  { name: 'Tresor', loot: 2, odds: [18, 50, 27, 5], secret: 2, time: 10, noise: 32, w: 0.92, d: 0.8, h: 1.3 },
  { name: 'Haupttresor', loot: 3, odds: [0, 30, 50, 20], secret: 3, time: 14, noise: 42, w: 1.5, d: 0.92, h: 1.95 },
] as const;
/** Andere Fundorte: lose am Boden, Abwurf, Nachtwächter */
export const FIND_ODDS: LootOdds = [70, 26, 4, 0];
export const DROP_LOOT = { n: 3, odds: [0, 0, 72, 28] as LootOdds };
export const GUARD_LOOT = { n: 3, odds: [0, 15, 50, 35] as LootOdds };

/** Lage der Nacht, je Match eine */
export const NIGHTS = [
  { id: 'clear', name: 'Klare Nacht', text: 'Alles wie immer.', color: '#8fd3ff' },
  { id: 'gold', name: 'Goldene Nacht', text: 'Die Beute ist öfter selten.', color: '#ffb02e' },
  { id: 'moon', name: 'Blutmond', text: 'Infizierte sind schneller, Kopfgeld zählt doppelt.', color: '#ff4d5e' },
  { id: 'fog', name: 'Nebelnacht', text: 'Man sieht nicht weit. Die Infizierten auch nicht.', color: '#a9bccb' },
  { id: 'short', name: 'Kurzer Zug', text: 'Nur vier Plätze, aber Beute im Zug zählt anderthalbfach.', color: '#ff8a3c' },
] as const;
export type NightId = (typeof NIGHTS)[number]['id'];
export const NIGHT = { lift: 0.28, moonSpeed: 1.08, moonBounty: 2, fogSight: 0.65, shortSeats: 4, shortPay: 1.5 } as const;

/** Werkzeuge: eins je Match, `n` Mal, dazwischen `cd` s Pause; `level` = Ruf-Stufe, ab der man es mitnehmen darf */
export const TOOLS = [
  { id: 'lure', name: 'Spieluhr', n: 2, cd: 4, level: 1, text: 'Werfen: Sie spielt zehn Sekunden und lockt alle Infizierten an.' },
  { id: 'stim', name: 'Adrenalin', n: 2, cd: 6, level: 1, text: 'Vier Sekunden schnell, auch mit vollem Rucksack, und 30 Leben zurück.' },
  { id: 'sonar', name: 'Sonar', n: 3, cd: 12, level: 3, text: 'Zeigt vier Sekunden lang Gegner und Behälter durch Wände.' },
  { id: 'thermite', name: 'Thermit', n: 1, cd: 0, level: 5, text: 'Brennt den Behälter vor dir in zwei Sekunden auf. Sehr laut.' },
] as const;
export type ToolId = (typeof TOOLS)[number]['id'];
export const TOOL = { lure: { time: 10, noise: 46 }, stim: { time: 4, speed: 1.24, hp: 30 }, sonar: { time: 4, range: 32 }, thermite: { time: 2, noise: 48 } } as const;

/** Ereignisse der Nacht: Tipp, Abwurf, Alarm-Tresor · Notstrom, Nachtwächter */
export type ActId = 'tip' | 'drop' | 'alarm' | 'power' | 'guard';
/** Womit E etwas tut: 0–2 Behälter der Art, 3 Zugtür, 4 gesperrter Haupttresor, 5 Abwurf, 6 Rohrpost */
export type UseKind = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Was ein Spieler in einer Nacht getan hat: Grundlage für Aufträge und Ruf */
export interface NightStats {
  crates: number;
  safes: number;
  vaults: number;
  perfect: number;
  /** meiste perfekte Treffer in Folge */
  chain: number;
  miss: number;
  secrets: number;
  finds: number;
  drops: number;
  alarms: number;
  tips: number;
  guard: number;
  /** Fänge als Infizierter, Rückkehr als Mensch */
  catches: number;
  reborn: number;
  sent: number;
  tools: number;
  /** ausgeschaltet: Menschen anderer Trupps, Infizierte */
  humans: number;
  zombies: number;
  /** im Dunkeln geöffnete Behälter ohne einen einzigen Fehlgriff davor */
  silent: number;
  seat: number;
  eye: number;
  won: number;
}
export const nightStats = (): NightStats => ({ crates: 0, safes: 0, vaults: 0, perfect: 0, chain: 0, miss: 0, secrets: 0, finds: 0, drops: 0, alarms: 0, tips: 0, guard: 0, catches: 0, reborn: 0, sent: 0, tools: 0, humans: 0, zombies: 0, silent: 0, seat: 0, eye: 0, won: 0 });

/** Lage des Fensters im n-ten Umlauf: Anteil 0…1, dazu die Pause davor (s) */
export function drillCheck(seed: number, box: number, n: number): { gap: number; at: number } {
  const { gap } = CURFEW.drill,
    u = (salt: number) => ((hash32(seed, box, n, salt) >>> 9) % 1000) / 999;
  return { gap: gap[0] + (gap[1] - gap[0]) * u(3), at: 0.38 + 0.5 * u(7) };
}
/** Klick beim Bohren: 2 = perfekt, 1 = getroffen, -1 = daneben */
export const drillHit = (at: number, phase: number): 2 | 1 | -1 => {
  const d = Math.abs(phase - at);
  return d <= CURFEW.drill.sweet / 2 ? 2 : d <= CURFEW.drill.win / 2 ? 1 : -1;
};
export type BoxKind = 0 | 1 | 2;

/** Abschnitte: Ausrüsten, Einstieg, Stromausfall, letzter Zug, Abfahrt, Ergebnis */
export type CurfewStage = 0 | 1 | 2 | 3 | 4 | 5;
export const STAGE_NAMES = ['Ausrüsten', 'Einstieg', 'Stromausfall', 'Letzter Zug', 'Abfahrt', 'Ergebnis'] as const;

/** Teile der Kollisionswelt: Behälter und geräumtes Gleis (von Beginn an), stehender Zug */
export const CF_BASE = 'cf';
export const CF_TRAIN = 'cf:train';
/** gelandeter Abwurf k */
export const cfPod = (k: number) => `cf:pod${k}`;
export const POD = { w: 1.05, h: 0.95 } as const;

/** Beute am Boden: [id, x cm, y cm, z cm, Stück, höchste Seltenheit] */
export type BagSnap = [number, number, number, number, number, number];

/** Gemeinsamer Stand des Modus im Snapshot */
export interface CurfewSnap {
  s: CurfewStage;
  /** Tick, seit dem der Abschnitt läuft */
  t: number;
  /** Behälter: 0…99 = aufgebohrt in Prozent, 100 = offen */
  b: number[];
  /** Beutel am Boden */
  g?: BagSnap[];
  /** Zug: [0 = fährt ein, 1 = steht, 2 = fährt ab; Tick] – fehlt, solange keiner da ist */
  z?: [0 | 1 | 2, number];
  /** Spieler im Zug, in der Reihenfolge ihrer Plätze */
  p?: number[];
  /** Lage der Nacht (NIGHTS) */
  n: number;
  /** Abwürfe: [Ort, 0 = fällt, 1 = gelandet, 2 = offen; Tick] */
  d?: [number, 0 | 1 | 2, number][];
  /** Alarm-Tresor: [Behälter, offen bis Tick] */
  al?: [number, number];
  /** Notstrom: Licht von Tick bis Tick */
  pw?: [number, number];
  /** Nachtwächter: Nummer in der Horde */
  bo?: number;
  /** Spieluhren: [id, x cm, y cm, z cm, 1 = spielt] */
  l?: [number, number, number, number, 0 | 1][];
  /** Thermit: [Behälter, Tick] */
  h?: [number, number][];
  /** Träger des Nachtauges */
  e?: number;
}

/** Eigener Stand in der Rundeninfo */
export interface CurfewInfo {
  st: CurfewStage;
  /** Rucksack (Fundstücke, Wertvollstes zuerst), schon gesichert, Kopfgeld */
  bag: number[];
  safe: number[];
  gold: number;
  /** Eigener Trupp zusammen: Beute in den Rucksäcken, gesichert und Kopfgeld */
  sum: number;
  /** freie Plätze im Zug, alle Plätze */
  free: number;
  seats: number;
  /** Werkzeug: [Nummer in TOOLS, übrig, Pause noch in s] */
  tool?: [number, number, number];
  /** Rohrpost schon benutzt */
  sent?: 1;
  /** Bohren mit Timing: Umlauf ab Tick, Lage des Fensters, letzter Klick (2 perfekt, 1 getroffen, -1 daneben) und sein Tick, perfekte Treffer hier */
  chk?: [tick: number, at: number, last: -1 | 0 | 1 | 2, lastTick: number, perfect: number];
  /** Tipp für den eigenen Trupp: Behälter */
  tip?: number;
  /** Nachtauge: letzter bekannter Ort und Träger (0 = liegt am Boden) */
  eye?: [number, number, number, number];
  /** durch Wände sichtbar (Sonar, Schrei): [x, y, z, 1 Mensch · 2 Infizierter · 10 + Seltenheit eines Behälters] */
  scan?: [number, number, number, number][];
  /** Infizierte: Stufe, Fänge bis zur Rückkehr als Mensch (fehlt, wenn schon benutzt), Schrei bereit in s */
  lvl?: number;
  need?: number;
  cry?: number;
  /** Menschen, die noch leben; Infizierte (Spieler und Horde) */
  humans: number;
  zombies: number;
  /** Womit E gerade etwas tut; Fortschritt 0…1 */
  use?: [kind: UseKind, progress: number, index: number];
  /** Infizierte: Sprung wieder bereit in s; Lärm der letzten Sekunden [x, y, z, Stärke 0…1] */
  leap?: number;
  hear?: [number, number, number, number][];
  /** Wiedereinstieg in s (nur Tote) */
  back?: number;
  /** Ergebnis je Trupp und Spieler, sobald der Zug weg ist */
  res?: CurfewResult;
}

export interface CurfewResult {
  /** Sieger-Trupp, -1 = unentschieden */
  win: number;
  /** je Trupp: [Beute im Zug, Kopfgeld, Plätze im Zug] */
  squads: [number, number, number][];
  /** je Spieler: [id, Trupp, Wert der geretteten Beute, Kopfgeld, 1 = im Zug, gerettete Fundstücke] */
  players: [number, number, number, number, 0 | 1, number[]][];
  /** Lage der Nacht */
  night: number;
}

/** Stelle des Zuges auf dem Gleis (x der Mitte) */
export function trainX(def: CurfewDef, z: CurfewSnap['z'], tick: number): number | null {
  if (!z) return null;
  const { from, stop } = def.train;
  if (z[0] === 1) return stop;
  const t = Math.max(0, tick - z[1]) / 64;
  if (z[0] === 0) {
    const k = Math.min(1, t / CURFEW.arrive);
    return from + (stop - from) * (1 - (1 - k) * (1 - k));
  }
  const k = Math.min(1, t / CURFEW.leave);
  return stop + (from - stop) * k * k;
}

/** Punkt vor einer Zugtür auf dem Bahnsteig */
export const trainDoors = (def: CurfewDef): Vec3[] => def.train.doors.map((d) => ({ x: def.train.stop + d, y: 0, z: def.train.z + (def.train.half + 0.55) * def.train.side }));
/** Platz k im Zug */
export const seatPos = (def: CurfewDef, k: number, x: number): Vec3 => ({ x: x + def.train.seats[k][0], y: def.train.floor, z: def.train.z + def.train.seats[k][1] });

const cache = new Map<string, MapDef>();
/** Karten, auf denen SPERRSTUNDE läuft */
export const CURFEW_MAPS = ['neon'] as const;

/**
 * Karte für einen Modus. SPERRSTUNDE spielt auf einer vorhandenen Karte mit zusätzlichen Körpern (`MapDef.late`):
 * Die Grundkarte bleibt unangetastet, auch ihr berechnetes Licht.
 */
export function mapFor(mode: ModeId, id: string): MapDef {
  const base = getMap(id);
  if (mode !== 'curfew' || !CURFEW_PLANS[id]) return base;
  let m = cache.get(id);
  if (!m) cache.set(id, (m = plan(base, CURFEW_PLANS[id])));
  return m;
}

function plan(base: MapDef, def: CurfewDef): MapDef {
  const { train } = def;
  const lane = { x0: train.from, x1: train.stop + train.length / 2 + 0.6, z0: train.z - train.half - 0.35, z1: train.z + train.half + 0.35 };
  const inLane = (x: number, z: number, r: number) => x > lane.x0 - r && x < lane.x1 + r && z > lane.z0 - r && z < lane.z1 + r;
  // Kleinkram auf dem Gleis (Hydrant, Container) steht in diesem Modus nicht da: Sein Körper verschwindet mit dem Teil CF_BASE
  const gone = base.decor.filter((d) => ['hydrant', 'dumpster', 'trashcan', 'planter', 'utility_box'].includes(d.kind) && inLane(d.pos.x, d.pos.z, 0.3));
  const near = (x: number, z: number) => gone.some((d) => Math.hypot(d.pos.x - x, d.pos.z - z) < 0.9);
  return {
    ...base,
    curfew: def,
    // keine Bombe, also auch keine Bombenplätze
    bombsites: [],
    decor: base.decor.filter((d) => !gone.includes(d) && d.kind !== 'site_marker'),
    brushes: base.brushes.map((b) => (b.max.x - b.min.x < 2.4 && b.max.z - b.min.z < 2.4 && b.max.y < 2 && near((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2) ? { ...b, part: CF_BASE } : b)),
    late: [
      ...def.boxes.map((c) => {
        const k = BOXES[c.kind],
          turned = Math.abs(Math.sin(c.yaw)) > 0.7,
          hx = (turned ? k.d : k.w) / 2,
          hz = (turned ? k.w : k.d) / 2;
        return { min: { x: c.pos.x - hx, y: c.pos.y, z: c.pos.z - hz }, max: { x: c.pos.x + hx, y: c.pos.y + k.h, z: c.pos.z + hz }, mat: 'metal_dark' as const, part: CF_BASE };
      }),
      ...def.drops.map((q, k) => ({ min: { x: q.x - POD.w / 2, y: q.y, z: q.z - POD.w / 2 }, max: { x: q.x + POD.w / 2, y: q.y + POD.h, z: q.z + POD.w / 2 }, mat: 'metal_dark' as const, part: cfPod(k) })),
      {
        min: { x: train.stop - train.length / 2, y: 0, z: train.z - train.half },
        max: { x: train.stop + train.length / 2, y: train.height, z: train.z + train.half },
        mat: 'metal_dark' as const,
        part: CF_TRAIN,
      },
    ],
  };
}

const spawns = (x: number, y: number, z: number, yaw: number, dx: number, dz: number): SpawnPoint[] => [-1, 0, 1].map((k) => ({ pos: { x: x + dx * k, y, z: z + dz * k }, yaw }));
/** Behälter mit dem Rücken an einer Wand: Punkt 0,48 m vor der Wand, Blickrichtung der Front */
const box = (kind: BoxKind, x: number, y: number, z: number, yaw: number) => {
  const o = BOXES[kind].d / 2 + 0.03 - 0.48;
  return { kind, pos: { x: x + Math.sin(yaw) * o, y, z: z + Math.cos(yaw) * o }, yaw };
};
/** Rohrpost an einer Wand, gleiche Angaben */
const tube = (x: number, y: number, z: number, yaw: number) => ({ pos: { x: x - Math.sin(yaw) * 0.32, y, z: z - Math.cos(yaw) * 0.32 }, yaw });
const E = Math.PI / 2,
  W = -Math.PI / 2,
  S = Math.PI,
  N = 0;

const CURFEW_PLANS: Record<string, CurfewDef> = {
  neon: {
    entries: [
      { name: 'Nachtmarkt', at: spawns(0, 0.12, 56, 0, 2.2, 0) },
      { name: 'Hinterhof', at: spawns(-37, 0.12, 33, -Math.PI / 2, 0, 2.2) },
      { name: 'Arkade', at: spawns(42, 0, 27, Math.PI / 2, 0, 2.2) },
      { name: 'Metro-Platz', at: spawns(0, 0.12, -49, Math.PI, 2.2, 0) },
    ],
    boxes: [
      box(0, -21.5, 0.12, 51.5, S),
      box(0, 24.5, 0.12, 40.5, N),
      box(0, -43.5, 0.12, 11.5, E),
      box(0, 47.5, 0, 2.5, W),
      box(0, 25.5, 0.12, -55.5, N),
      box(0, -22.5, 0.12, -44.5, S),
      box(0, -55.5, 0, -33.5, E),
      box(0, 5.5, 0.12, 6.5, W),
      box(0, 46.5, 0, -15.5, N),
      box(1, -12.5, 0, 12.5, N),
      box(1, 29.5, 4, 17.5, W),
      box(1, -17.5, 4, -23.5, N),
      box(1, -55.5, 4, -28.5, E),
      box(1, 55.5, 4, -31.5, W),
      box(1, 47.5, 0, 31.5, W),
      box(1, -13.5, 0.12, 58.5, E),
      box(1, -43.5, 0.12, 47.5, E),
      box(0, 35.5, 0.12, -55.5, N),
      box(0, -35.5, 0.12, -48.5, E),
      box(0, 13.5, 0.12, 58.5, W),
      box(0, -39.5, 0, -43.5, N),
      box(2, 33.5, 4, -10.5, W),
      box(2, -23.5, 4, 12.5, N),
      box(2, -17.5, 0, -18.5, S),
      box(2, 24.5, 4, 0.5, E),
    ],
    // Abwurf: freier Himmel, Wege von allen Einstiegen möglichst ähnlich weit
    drops: [
      { x: 2.5, y: 0, z: 3.5 },
      { x: -0.5, y: 0, z: 23.5 },
      { x: 3.5, y: 0, z: -13.5 },
      { x: 26.5, y: 0, z: 41.5 },
      { x: 29.5, y: 0, z: -48.5 },
      { x: -34.5, y: 0, z: -13.5 },
    ],
    tubes: [tube(5.5, 0.12, 9.5, W), tube(-5.5, 0.12, -24.5, E), tube(47.5, 0, 12.5, W), tube(-28.5, 0, -18.5, S)],
    train: { from: -62, stop: -1, z: -53.6, half: 1.3, side: 1, length: 19.2, height: 3.5, floor: 0.55, doors: [-5.2, 0, 5.2], seats: [[-6.8, 0.35], [-3.6, -0.3], [-1.6, 0.35], [1.6, -0.3], [3.4, 0.35], [6.8, -0.2]], portal: -36 },
  },
};
