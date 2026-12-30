import { hash32, type Vec3 } from '../math';
import type { SpawnPoint } from '../world/types';

/**
 * LETZTE SCHICHT: Zahlen und gemeinsame Rechnungen des Modus (Zeiten in s, Strecken in m). Server, Bots und Darstellung
 * lesen dieselben Werte; die Regeln stehen in sim/modes/ShiftMode.ts.
 */
export const SHIFT = {
  crew: 4,
  waves: 10,
  /** Vor der ersten Welle · Pause nach einer Welle · wenn alle bereit sind · Rettung · Ergebnis ansehen */
  prep: 22,
  rest: 30,
  hurry: 3,
  evac: 55,
  /** Der Hubschrauber setzt so lange vor dem Abflug auf */
  board: 26,
  end: 4,
  /** Geld: Start, je Welle (Grundwert, je Welle dazu), Zuschlag nach einer Sturmwarnung, Einsatz */
  money: { start: 1300, wave: [700, 130], danger: 700, task: 400 },
  /** Zahl der Zombies einer Welle (Grundwert, je Welle dazu), gleichzeitig höchstens (Grundwert, je Welle dazu, Grenze) */
  count: [9, 6.4],
  alive: [8, 2.3, 32],
  /** Leben der Horde je Welle: Grundwert, je Welle dazu */
  hp: [0.78, 0.2],
  damage: 0.75,
  /** Schadensfaktor der Bots: Sie halten den Rücken frei, die Arbeit macht der Spieler */
  bot: 0.55,
  /** Aufhelfen: Dauer, Reichweite, so lange liegt man, Leben danach; wer aufhilft, nimmt nur diesen Anteil Schaden */
  revive: { time: 3, reach: 1.9, bleed: 40, hp: 60, calm: 0.5 },
  /** Vorratsschrank und Einsatzstelle: Reichweite der Hand */
  reach: 1.9,
  task: { time: 4.5, limit: 50, after: 9 },
  /** Über Bord: Schaden, danach klettert man an der nächsten Stelle zurück */
  overboard: 40,
  /** Wasser: ab dieser Tiefe wird man langsamer, höchstens um diesen Anteil; ab hier ertrinkt man */
  wade: { from: 0.2, slow: 0.4, drown: 1.35, damage: 9 },
  /** Klettern über die Reling: Dauer, so tief beginnt es unter dem Deck */
  climb: { time: 1.7, below: 3.1 },
  /** Speier: Abstand, Pause, Flug der Säure, Pfütze */
  spit: { near: 7, far: 17, every: 3.4, speed: 13, hit: 14, pool: 1.7, stay: 5, burn: 6 },
  /** Berster: Zündung vor dem Spieler, Halbmesser, Schaden an Spielern und an der Horde */
  burster: { at: 2.1, fuse: 0.55, r: 3.6, player: 44, horde: 190 },
  /** Der Vorarbeiter (Welle 5) */
  brute: { slamR: 6.2, slam: 34, slamWind: 0.95, slamEvery: 6.5, chargeWind: 0.9, charge: 13, chargeTime: 1.1, chargeHit: 42, chargeEvery: 8.5, stun: 2.4, weak: 1.7 },
  /** Die Tiefe (Welle 10): Vorrat an Leben, Leben je Arm, gleichzeitig (am Anfang, bei halbem Leben) */
  deep: { hp: 15000, arm: 2400, arms: [2, 3], rise: 1.5, sway: [1.6, 3], wind: 1.15, slam: 0.26, rest: 2.5, lift: 0.7, sink: 1.2, hit: 52, half: 1.25, weak: 2.2, slams: 3 },
  /** Blitzeinschlag: Ankündigung, Halbmesser, Schaden an Spielern und Horde */
  bolt: { warn: 1.7, r: 3, player: 38, horde: 420 },
  /** Gerechnete Zeit eines Laufs für die Anzeige (min) */
  minutes: 15,
} as const;

/** Meeresspiegel je Welle (Index 0 = vor Welle 1); danach die Rettung. Das Kellerdeck liegt bei −5, das Hauptdeck bei 0 */
export const SEA_AT = [-12, -11.6, -10.8, -9.8, -8.6, -7.4, -5.9, -4.75, -3.7, -2.7, -1.8] as const;
export const SEA_EVAC = 0.55;
/** Ab diesem Wasserstand ist das Kellerdeck kein Weg mehr */
export const CELLAR_SHUT = -4.1;

// ------------------------------------------------------------------ Verbesserungen

export type UpTag = 'kugel' | 'feuer' | 'strom' | 'spreng' | 'leben' | 'geraet';
export type Rarity = 0 | 1 | 2;
export const TAG_NAMES: Record<UpTag, string> = { kugel: 'Kugel', feuer: 'Feuer', strom: 'Strom', spreng: 'Sprengung', leben: 'Leben', geraet: 'Gerät' };
export const TAG_COLOR: Record<UpTag, number> = { kugel: 0xffc24a, feuer: 0xff6a2a, strom: 0x59d8ff, spreng: 0xff4d5e, leben: 0x6fe08a, geraet: 0xb9c4cf };
export const RARITY_NAMES = ['Gewöhnlich', 'Selten', 'Legendär'] as const;
/** Ab drei Stufen einer Sorte wirkt ihr Satz */
export const SET_AT = 3;
export const SET_BONUS: Record<UpTag, string> = {
  kugel: '+20 % Kugelschaden',
  feuer: 'Brennende stecken Nachbarn an',
  strom: 'Blitze lähmen',
  spreng: 'Explosionen 35 % größer',
  leben: '2 Leben je Sekunde',
  geraet: '+8 % Tempo',
};

export interface Upgrade {
  id: string;
  name: string;
  tag: UpTag;
  rarity: Rarity;
  max: number;
  /** Text je Stufe; `text(n)` beschreibt die Wirkung auf Stufe n */
  text: (n: number) => string;
}
const pct = (v: number) => `${Math.round(v * 100)} %`;
const U = (id: string, name: string, tag: UpTag, rarity: Rarity, max: number, text: (n: number) => string): Upgrade => ({ id, name, tag, rarity, max, text });

/** Werte je Stufe n (0 = nicht vorhanden) – Regeln und Texte rechnen damit */
export const V = {
  ricochet: (n: number) => ({ jumps: n, share: 0.45 }),
  pierce: (n: number) => n,
  crit: (n: number) => 0.35 * n,
  close: (n: number) => 0.28 * n,
  far: (n: number) => 0.28 * n,
  execute: (n: number) => (n ? 0.08 + 0.09 * n : 0),
  double: 4,
  tracer: (n: number) => [0, 0.34, 0.6, 1][n],
  hotter: (n: number) => 1 + 0.6 * n,
  chain: (n: number) => ({ every: 8 - 2 * n, targets: 1 + n, dmg: 48 + 14 * n }),
  numb: (n: number) => 0.18 * n,
  storm: { every: 4.5, dmg: 420, range: 30 },
  boom: (n: number) => ({ dmg: 90 * n, r: 3 + 0.5 * n }),
  nades: (n: number) => 1 + 0.45 * n,
  shock: { below: 40, r: 7, every: 22 },
  spark: 0.3,
  leech: (n: number) => 2 + 2 * n,
  hide: (n: number) => 30 * n,
  regen: (n: number) => 3 * n,
  vest: (n: number) => 40 * n,
  reload: (n: number) => Math.pow(0.8, n),
  mag: (n: number) => 1 + 0.35 * n,
  rate: (n: number) => 1 / (1 + 0.13 * n),
  legs: (n: number) => 0.07 * n,
  money: (n: number) => 0.35 * n,
  refund: (n: number) => 2 * n,
  drone: { every: 0.42, dmg: 26, range: 20 },
  burn: { dmg: 9, tick: 0.5, time: 3.2 },
} as const;

export const UPGRADES: readonly Upgrade[] = [
  U('ricochet', 'Querschläger', 'kugel', 0, 3, (n) => `Kugeln springen auf ${n === 1 ? 'einen weiteren Gegner' : `${n} weitere Gegner`} über (45 % Schaden)`),
  U('pierce', 'Durchschlag', 'kugel', 0, 2, (n) => `Kugeln gehen durch ${n === 1 ? 'einen Gegner' : `${n} Gegner`} hindurch`),
  U('crit', 'Ruhige Hand', 'kugel', 0, 3, (n) => `Kopftreffer machen ${pct(V.crit(n))} mehr Schaden`),
  U('close', 'Rohr an Rohr', 'kugel', 0, 3, (n) => `${pct(V.close(n))} mehr Schaden unter 7 m`),
  U('far', 'Ausguck', 'kugel', 0, 3, (n) => `${pct(V.far(n))} mehr Schaden über 14 m`),
  U('execute', 'Gnadenschuss', 'kugel', 1, 2, (n) => `Gegner unter ${pct(V.execute(n))} Leben fallen sofort`),
  U('double', 'Vierter Schlag', 'kugel', 2, 1, () => 'Jeder vierte Treffer zählt vierfach'),
  U('tracer', 'Leuchtspur', 'feuer', 0, 3, (n) => (n >= 3 ? 'Jede Kugel setzt in Brand' : `Das letzte ${n === 1 ? 'Drittel' : 'Stück (60 %)'} des Magazins setzt in Brand`)),
  U('hotter', 'Weißglut', 'feuer', 0, 3, (n) => `Feuer brennt ${pct(V.hotter(n) - 1)} stärker`),
  U('oil', 'Ölfilm', 'feuer', 1, 1, () => 'Wer brennend stirbt, geht in Flammen auf und verbrennt alles ringsum'),
  U('phoenix', 'Fackelturm', 'feuer', 2, 1, () => 'Nachladen stößt einen Feuerring aus'),
  U('chain', 'Kettenblitz', 'strom', 1, 3, (n) => `Jeder ${V.chain(n).every}. Treffer schleudert einen Blitz auf ${V.chain(n).targets} Gegner`),
  U('numb', 'Kriechstrom', 'strom', 0, 3, (n) => `Treffer bremsen Gegner um ${pct(V.numb(n))}`),
  U('fence', 'Weidezaun', 'strom', 1, 1, () => 'Wer dich schlägt, bekommt einen Stromschlag'),
  U('storm', 'Sturmrufer', 'strom', 2, 1, () => 'Alle paar Sekunden trifft ein Blitz den stärksten Gegner in der Nähe'),
  U('boom', 'Sprengkopf', 'spreng', 1, 2, (n) => `Kopftreffer, die töten, explodieren${n > 1 ? ' doppelt so stark' : ''}`),
  U('nades', 'Volle Taschen', 'spreng', 0, 2, (n) => `Granaten ${pct(V.nades(n) - 1)} stärker, dazu ${n === 1 ? 'eine' : 'zwei'} nach jeder Welle`),
  U('shock', 'Druckwelle', 'spreng', 1, 1, () => 'Unter 40 Leben schleudert ein Knall alles um dich weg'),
  U('spark', 'Kettenreaktion', 'spreng', 2, 1, () => 'Jeder dritte getötete Gegner explodiert'),
  U('leech', 'Blutzoll', 'leben', 1, 2, (n) => `Jeder Abschuss heilt ${V.leech(n)} Leben`),
  U('hide', 'Dickes Fell', 'leben', 0, 3, (n) => `${V.hide(n)} mehr Leben`),
  U('regen', 'Zähigkeit', 'leben', 0, 3, (n) => `Nach 4 s ohne Treffer ${V.regen(n)} Leben je Sekunde`),
  U('vest', 'Schwimmweste', 'leben', 0, 2, (n) => `${V.vest(n)} Rüstung zu jeder Welle`),
  U('again', 'Zweite Luft', 'leben', 2, 1, () => 'Einmal stehst du von selbst wieder auf'),
  U('reload', 'Schnelle Hände', 'geraet', 0, 3, (n) => `Nachladen dauert ${pct(1 - V.reload(n))} weniger`),
  U('mag', 'Großes Magazin', 'geraet', 0, 3, (n) => `${pct(V.mag(n) - 1)} mehr Patronen im Magazin`),
  U('rate', 'Heißlauf', 'geraet', 1, 2, (n) => `${pct(0.13 * n)} höhere Feuerrate`),
  U('legs', 'Seebeine', 'geraet', 0, 3, (n) => `${pct(V.legs(n))} schneller, auch im Wasser`),
  U('money', 'Gefahrenzulage', 'geraet', 0, 2, (n) => `${pct(V.money(n))} mehr Geld`),
  U('refund', 'Nachschub', 'geraet', 1, 2, (n) => `Jeder Abschuss steckt ${V.refund(n)} Patronen ins Magazin`),
  U('drone', 'Drohne', 'geraet', 2, 1, () => 'Eine Drohne fliegt mit und schießt auf alles in der Nähe'),
];
export const UPGRADE_BY_ID: Record<string, Upgrade> = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));
export const UPGRADE_INDEX: Record<string, number> = Object.fromEntries(UPGRADES.map((u, i) => [u.id, i]));

export type Owned = Record<string, number>;
export function tagLevel(own: Owned, tag: UpTag): number {
  let n = 0;
  for (const u of UPGRADES) if (u.tag === tag) n += own[u.id] ?? 0;
  return n;
}
/** Wahrscheinlichkeit je Seltenheit: normal, nach einer Sturmwarnung, nach einem Boss */
export const DRAW: Record<'calm' | 'danger' | 'boss', readonly [number, number, number]> = { calm: [70, 26, 4], danger: [36, 48, 16], boss: [0, 62, 38] };

/** Karten zur Auswahl: keine doppelt, keine ausgereizten; was zu den eigenen passt, kommt etwas öfter */
export function drawCards(rnd: () => number, own: Owned, kind: keyof typeof DRAW, n: number): string[] {
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const odds = DRAW[kind];
    let r = rnd() * (odds[0] + odds[1] + odds[2]),
      rarity = 0;
    while (rarity < 2 && r >= odds[rarity]) r -= odds[rarity++];
    let pool: Upgrade[] = [];
    // gibt es in dieser Seltenheit nichts mehr, tut es die nächste
    for (const q of [rarity, 1, 0, 2]) {
      pool = UPGRADES.filter((u) => u.rarity === q && !out.includes(u.id) && (own[u.id] ?? 0) < u.max);
      if (pool.length) break;
    }
    if (!pool.length) break;
    const w = pool.map((u) => 1 + Math.min(3, tagLevel(own, u.tag)) * 0.35);
    let x = rnd() * w.reduce((a, b) => a + b, 0),
      i = 0;
    while (i < pool.length - 1 && x >= w[i]) x -= w[i++];
    out.push(pool[i].id);
  }
  return out;
}

// ------------------------------------------------------------------ Sturmwarnungen

export type StormId = 'rush' | 'dark' | 'giants' | 'powder' | 'bolts' | 'acid' | 'double';
export const STORMS: Record<StormId, { name: string; text: string; from: number }> = {
  rush: { name: 'Blutrausch', text: 'Nur Sprinter, und sie sind schneller', from: 1 },
  dark: { name: 'Stromausfall', text: 'Alle Lichter fallen aus, nur Lampen und Blitze', from: 2 },
  giants: { name: 'Kolosse', text: 'Wenige, aber riesige Gegner', from: 3 },
  powder: { name: 'Pulverfass', text: 'Jeder zweite Gegner explodiert', from: 3 },
  bolts: { name: 'Blitzschlag', text: 'Blitze schlagen auf dem Deck ein – auch in die Horde', from: 2 },
  acid: { name: 'Säureregen', text: 'Speier überall', from: 4 },
  double: { name: 'Doppelschicht', text: 'Doppelt so viele Gegner, dafür schwächer', from: 2 },
};
export const STORM_IDS = Object.keys(STORMS) as StormId[];

/** Schichtstufen: Jede gewonnene Schicht schaltet die nächste frei */
export const TIERS = [
  { name: 'Lehrling', hp: 1, count: 1, damage: 1, fame: 1 },
  { name: 'Bohrarbeiter', hp: 1.14, count: 1.05, damage: 1.1, fame: 1.4 },
  { name: 'Vormann', hp: 1.3, count: 1.1, damage: 1.2, fame: 1.9 },
  { name: 'Schichtführer', hp: 1.5, count: 1.16, damage: 1.32, fame: 2.5 },
  { name: 'Letzter Mann', hp: 1.75, count: 1.22, damage: 1.45, fame: 3.2 },
] as const;

/** Mischung der Gegner einer Welle: Anteile Wandler, Sprinter, Koloss, Speier, Berster */
export function mixFor(wave: number, storm: StormId | null): readonly [number, number, number, number, number] {
  if (storm === 'rush') return [0, 100, 0, 0, 0];
  if (storm === 'giants') return [0, 10, 90, 0, 0];
  if (storm === 'powder') return [30, 20, 0, 0, 50];
  if (storm === 'acid') return [30, 20, 5, 45, 0];
  return wave <= 1 ? [100, 0, 0, 0, 0] : wave === 2 ? [78, 22, 0, 0, 0] : wave === 3 ? [66, 22, 0, 0, 12] : wave === 4 ? [56, 22, 6, 6, 10] : wave <= 6 ? [46, 25, 8, 11, 10] : wave <= 8 ? [36, 28, 11, 13, 12] : [28, 30, 14, 14, 14];
}
export const isBoss = (wave: number) => wave === 5 || wave === 10;
/** Was ein erledigter Einsatz bringt (gleiche Reihenfolge wie `rig.tasks`); dazu Geld und eine vierte Karte zur Auswahl */
export const TASK_GAIN = [
  'Das Wasser sinkt um gut einen Meter',
  'Dampf verbrüht und lähmt die ganze Horde',
  'Der Hubschrauber wartet 8 Sekunden länger',
  'Vier Rohre fallen auf die vier stärksten Gegner',
  'Der Haken trifft den stärksten Gegner',
  'Die Reling steht 40 Sekunden unter Strom',
  'Volle Munition und eine Granate für alle',
  'Alle stehen wieder auf und werden geheilt',
] as const;
/** So viele Zombies hat die Welle (Boss-Wellen: Begleitung) */
export function waveCount(wave: number, storm: StormId | null, tier: number, crew: number): number {
  const k = (isBoss(wave) ? 0.5 : 1) * (storm === 'giants' ? 0.36 : storm === 'double' ? 1.9 : storm === 'rush' ? 1.25 : 1);
  return Math.max(4, Math.round((SHIFT.count[0] + SHIFT.count[1] * wave) * k * TIERS[tier].count * (0.55 + 0.1125 * crew)));
}

// ------------------------------------------------------------------ Meer

/** Wellengang rund um die Bohrinsel (Höhe über dem Meeresspiegel); an den Säulen flacher. Gleiche Formel im Shader (render/stormSea.ts) */
export const SWELL: readonly (readonly [dx: number, dz: number, length: number, height: number, speed: number])[] = [
  [0.86, 0.51, 62, 1.7, 9.4],
  [0.62, 0.78, 37, 0.95, 7.3],
  [0.98, -0.2, 23, 0.5, 5.9],
  [0.3, 0.95, 13, 0.24, 4.4],
];
export function swellAt(x: number, z: number, t: number): number {
  let y = 0;
  for (const [dx, dz, L, h, v] of SWELL) y += h * Math.sin(((x * dx + z * dz) / L) * Math.PI * 2 - (t * v * Math.PI * 2) / L);
  return y;
}

// ------------------------------------------------------------------ Fangarme

/** auftauchen, lauern, ausholen, zuschlagen, liegen (verwundbar), aufrichten, abtauchen, abgetrennt */
export const ARM = { rise: 0, sway: 1, wind: 2, slam: 3, rest: 4, lift: 5, sink: 6, cut: 7 } as const;
export interface ArmPose {
  /** Zustand (ARM) und Zeit darin */
  ph: number;
  age: number;
  /** Blickrichtung an Deck und freie Länge ab der Reling */
  yaw: number;
  len: number;
}
export const ARM_POINTS = 15;
/** Abstand des Fußes von der Reling */
export const ARM_OUT = 4;
export const armRadius = (s: number) => 0.98 * Math.pow(1 - s, 0.72) + 0.13;
/** Leuchtende Schwachstelle: Stelle auf dem Arm */
export const ARM_WEAK = 0.62;

const ease = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
/**
 * Mittellinie eines Fangarms (ARM_POINTS Punkte vom Fuß zur Spitze). Reine Rechnung aus Zustand und Zeit: Treffer auf dem
 * Server und Bild im Browser sind dadurch dasselbe.
 */
export function armCurve(foot: SpawnPoint, p: ArmPose, sea: number, time: number, deck = 0): Vec3[] {
  const fx = -Math.sin(p.yaw),
    fz = -Math.cos(p.yaw),
    y0 = Math.min(sea, deck - 1) - 2.5,
    H = deck + 8.6 - y0,
    seed = foot.pos.x * 0.37 + foot.pos.z * 0.71,
    out: Vec3[] = [];
  // Anteile der Haltungen: unter Wasser, aufgerichtet, zurückgelehnt, auf dem Deck
  let up = 1,
    back = 0,
    down = 0;
  const a = p.age;
  if (p.ph === ARM.rise) up = ease(a / SHIFT.deep.rise);
  else if (p.ph === ARM.wind) back = ease(a / (SHIFT.deep.wind * 0.8));
  else if (p.ph === ARM.slam) (back = 1), (down = -1);
  else if (p.ph === ARM.rest) down = 1;
  else if (p.ph === ARM.lift) down = 1 - ease(a / SHIFT.deep.lift);
  else if (p.ph === ARM.sink || p.ph === ARM.cut) up = 1 - ease(a / SHIFT.deep.sink);
  for (let i = 0; i < ARM_POINTS; i++) {
    const s = i / (ARM_POINTS - 1);
    // aufgerichtet: hoch und mit der Spitze nach innen gebogen, sie schwingt
    const w = Math.sin(time * 1.5 + s * 3.4 + seed) * s;
    let f = 0.4 + 5.6 * Math.pow(s, 2.3) + w * 0.9,
      y = y0 + H * (1 - Math.pow(1 - s, 1.5)) - 2.2 * Math.pow(s, 5),
      side = Math.sin(time * 1.1 + s * 2.6 + seed * 1.7) * 1.3 * s;
    // ausholen: nach hinten gestreckt
    const bk = back * (1 - Math.max(0, down));
    f += (-3.4 * Math.pow(s, 1.4) - f + 0.4) * bk;
    y += (y0 + (H + 2.4) * (1 - Math.pow(1 - s, 1.35)) - y) * bk;
    side *= 1 - bk * 0.8;
    // auf dem Deck: über die Reling, dann flach bis zur freien Länge
    const S = Math.pow(s, 0.8) * (ARM_OUT + 3.4 + p.len),
      over = ARM_OUT + 0.4;
    const lf = Math.max(0, S - 3),
      ly = lf < over ? y0 + (deck + 1.55 - y0) * ease((s * 2.6 * (ARM_OUT + 7)) / (ARM_OUT + 7)) : deck + 0.18 + armRadius(s) * 0.85 + 1.1 * Math.exp(-(lf - over) * 1.3);
    // Die Spitze kommt beim Zuschlagen zuletzt an
    const e = p.ph === ARM.slam ? ease((a / SHIFT.deep.slam) * (1.45 - 0.45 * s)) : Math.max(0, down);
    f += (lf - f) * e;
    y += (ly - y) * e;
    side += (Math.sin(s * 9 + seed + time * (p.ph === ARM.rest ? 2.2 : 0)) * 0.22 * s - side) * e;
    // auf- und abtauchen
    y += (sea - 6 - y0) * (1 - up) - (1 - up) * H * 0.9 * s;
    out.push({ x: foot.pos.x + fx * f - fz * side, y, z: foot.pos.z + fz * f + fx * side });
  }
  return out;
}

// ------------------------------------------------------------------ Netzformat

/** Gemeinsamer Teil im Snapshot */
export interface ShiftSnap {
  /** Meeresspiegel (cm) */
  s: number;
  /** Säure im Flug [id, x, y, z] · Pfützen [id, x, y, z, Restzeit] */
  g?: [number, number, number, number][];
  p?: [number, number, number, number, number][];
  /** angekündigte Blitzeinschläge [x, y, z, Restzeit] */
  b?: [number, number, number, number][];
  /** Fangarme [Stelle, Zustand, Tick des Beginns, Blickrichtung, Länge, Leben 0..1, Höhe des Decks] */
  a?: [number, number, number, number, number, number, number][];
  /** Vorarbeiter: Ansturm [x, z, Richtung, Restzeit] bzw. Stampfer [x, z, Restzeit] */
  c?: [number, number, number, number];
  k?: [number, number, number];
  /** Hubschrauber: Sekunden bis zum Abflug */
  h?: number;
}

export type CrewState = 0 | 1 | 2;
export interface ShiftInfo {
  wave: number;
  st: 'prep' | 'wave' | 'boss' | 'rest' | 'evac' | 'end';
  /** Gegner übrig, insgesamt */
  left: number;
  total: number;
  tier: number;
  storm?: StormId;
  boss?: { n: string; hp: number };
  /** Auswahl: Karten, davon gewählt (−1 = noch keine) */
  offer?: { c: string[]; i: number };
  /** Abstimmung über die nächste Welle: Sturm, eigene Stimme (−1 = keine), Stimmen ruhig/Sturm */
  vote?: { s: StormId; mine: number; n: [number, number] };
  ready?: [number, number, 0 | 1];
  /** eigene Verbesserungen [Nummer in UPGRADES, Stufe] */
  up: [number, number][];
  /** Mannschaft: [Spieler, Zustand (0 steht, 1 liegt, 2 wartet auf die Pause), Restzeit, x, y, z] */
  crew: [number, CrewState, number, number, number, number][];
  /** Einsatz: Stelle, Restzeit, Fortschritt 0..1 */
  task?: [number, number, number];
  /** benutzte Schränke (Bitmaske) */
  used: number;
  /** laufender Handgriff: Aufhelfen 1, Einsatz 2; Fortschritt; Spieler bzw. Einsatzstelle */
  act?: [1 | 2, number, number];
  /** In Reichweite: Schrank i (0…), Einsatz (100), liegender Mitspieler (200 + Spieler) */
  near?: number;
  /** Reling unter Strom: Restzeit */
  fence?: number;
  result?: ShiftResult;
}
/** Wunsch eines Spielers in der Pause: genau eines davon */
export interface ShiftWish {
  pick?: number;
  vote?: 0 | 1;
  ready?: true;
}
export interface ShiftResult {
  win: boolean;
  wave: number;
  tier: number;
  time: number;
  /** [Spieler, Name, Bot, Abschüsse, Schaden, aufgeholfen, gefallen, gerettet] */
  crew: [number, string, 0 | 1, number, number, number, number, 0 | 1][];
  bosses: number;
  storms: number;
  tasks: number;
}

export const stormFor = (seed: number, wave: number, last: StormId | null): StormId => {
  const list = STORM_IDS.filter((s) => STORMS[s].from <= wave && s !== last);
  return list[hash32(seed, wave, 77) % list.length];
};
