import type { Vec3 } from '../math';
import type { ModeId } from '../protocol';
import type { CurfewDef, MapDef, SpawnPoint } from '../world/types';
import { getMap } from '../maps';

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
  end: 12,
  /** Wiedereinstieg: vor dem Stromausfall als Mensch, danach als Infizierter */
  respawn: 10,
  respawnInfected: 5,
  respawnBot: 9,
  /** … und je Infiziertem dazu: Je weniger Menschen übrig sind, desto seltener kommen Bots wieder */
  respawnCrowd: 1.1,
  protect: 2,
  /** Rucksack: Plätze und Tempoverlust je Beutestück */
  bag: 12,
  weight: 0.012,
  pickup: 1.15,
  /** Kopfgeld eines Infizierten je Mensch, der nicht zum eigenen Trupp gehört */
  bounty: 3,
  /** Lebenspunkte der Infizierten (Grundwert, je lebendem Menschen) und ihre Hiebe (leicht, schwer) */
  hp: [120, 13],
  claw: [26, 46],
  leapCooldown: 6,
  /** Reichweite der Hand: Behälter, Zugtür */
  reach: 1.9,
  board: 1.6,
  /** Zug: Einfahrt, Ausfahrt */
  arrive: 8,
  leave: 6,
  /** So weit sieht ein Infizierter der Horde jemanden im Dunkeln: schleichend, stehend/gehend, mit Taschenlampe, nach einem Schuss */
  sight: { crouch: 3.5, base: 8, light: 15, shot: 26 },
  /** Bots greifen andere Trupps von sich aus erst auf diese Nähe an: mit Strom, im Dunkeln */
  temper: [12, 5],
  /** So lange zieht ein Geräusch an (s) */
  memory: 6,
  /** Reichweite der Taschenlampe, die andere sehen (nur Anzeige) */
  beam: 26,
} as const;

export const SQUADS = [
  { name: 'Rot', color: '#ff5d5d' },
  { name: 'Blau', color: '#4fb4ff' },
  { name: 'Gelb', color: '#ffc93c' },
  { name: 'Grün', color: '#5fe08a' },
] as const;

/** Behälter: Lagerkiste, Tresor, Haupttresor (elektronisch verriegelt, bis der Strom ausfällt) */
export const BOXES = [
  { name: 'Lagerkiste', loot: 2, time: 5, noise: 17, w: 1.1, d: 0.72, h: 0.8 },
  { name: 'Tresor', loot: 4, time: 10, noise: 32, w: 0.92, d: 0.8, h: 1.3 },
  { name: 'Haupttresor', loot: 8, time: 14, noise: 42, w: 1.5, d: 0.92, h: 1.95 },
] as const;
export type BoxKind = 0 | 1 | 2;

/** Abschnitte: Ausrüsten, Einstieg, Stromausfall, letzter Zug, Abfahrt, Ergebnis */
export type CurfewStage = 0 | 1 | 2 | 3 | 4 | 5;
export const STAGE_NAMES = ['Ausrüsten', 'Einstieg', 'Stromausfall', 'Letzter Zug', 'Abfahrt', 'Ergebnis'] as const;

/** Teile der Kollisionswelt: Behälter und geräumtes Gleis (von Beginn an), stehender Zug */
export const CF_BASE = 'cf';
export const CF_TRAIN = 'cf:train';

/** Beutel am Boden: [id, x cm, y cm, z cm, Stück] */
export type BagSnap = [number, number, number, number, number];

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
}

/** Eigener Stand in der Rundeninfo */
export interface CurfewInfo {
  st: CurfewStage;
  /** Beute im Rucksack, Kopfgeld */
  bag: number;
  gold: number;
  /** freie Plätze im Zug */
  free: number;
  /** Menschen, die noch leben; Infizierte (Spieler und Horde) */
  humans: number;
  zombies: number;
  /** Womit E gerade etwas tut: 0–2 Behälter der Art, 3 Zugtür, 4 gesperrter Haupttresor; Fortschritt 0…1 */
  use?: [kind: 0 | 1 | 2 | 3 | 4, progress: number, index: number];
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
  /** je Spieler: [id, Trupp, Beute im Zug, Kopfgeld, 1 = im Zug] */
  players: [number, number, number, number, 0 | 1][];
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
    train: { from: -62, stop: -1, z: -53.6, half: 1.3, side: 1, length: 19.2, height: 3.5, floor: 0.55, doors: [-5.2, 0, 5.2], seats: [[-6.8, 0.35], [-3.6, -0.3], [-1.6, 0.35], [1.6, -0.3], [3.4, 0.35], [6.8, -0.2]], portal: -36 },
  },
};
