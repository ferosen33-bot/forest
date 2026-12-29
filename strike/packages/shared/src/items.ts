/**
 * Kisten und Gegenstände: Lackierungen, Handschuhe und Kleidung. Rein kosmetisch und nur durch Spielen zu bekommen –
 * es gibt keinen Kauf mit echtem Geld. Die Chancen stehen offen in der Kiste, gezogen wird auf dem Server.
 *
 * Ein beendetes Match füllt den Nachschub; ein voller Balken ist eine Kistenmarke. Mit ihr öffnet man eine Kiste
 * eigener Wahl. Was man noch nicht hat, kommt zuerst; Doppeltes wird zu Splittern, aus denen man Fehlendes baut.
 */
export type ItemKind = 'skin' | 'glove' | 'outfit';
export type RarityId = 'standard' | 'selten' | 'episch' | 'legendaer' | 'ikone';
export type CaseId = 'harbor' | 'night' | 'quarantine' | 'gallery' | 'storm';

export const RARITIES: { id: RarityId; name: string; color: string; /** Chance in Zehntausendsteln */ odds: number; /** Splitter für Doppeltes */ shards: number; /** Splitter zum Bauen */ craft: number }[] = [
  { id: 'standard', name: 'Standard', color: '#8fa3b5', odds: 6000, shards: 10, craft: 40 },
  { id: 'selten', name: 'Selten', color: '#3fa2ff', odds: 2500, shards: 25, craft: 100 },
  { id: 'episch', name: 'Episch', color: '#b06cff', odds: 1000, shards: 60, craft: 240 },
  { id: 'legendaer', name: 'Legendär', color: '#ffb02e', odds: 400, shards: 150, craft: 600 },
  { id: 'ikone', name: 'Ikone', color: '#ff3d6e', odds: 100, shards: 300, craft: 1200 },
];
export const RARITY_BY_ID = Object.fromEntries(RARITIES.map((r) => [r.id, r])) as Record<RarityId, (typeof RARITIES)[number]>;

export const CASES: { id: CaseId; name: string; desc: string; color: string }[] = [
  { id: 'harbor', name: 'Hafenkiste', desc: 'Meer, Holz und altes Handwerk', color: '#ff8a3c' },
  { id: 'night', name: 'Nachtkiste', desc: 'Neon, Sterne und Straßenkunst', color: '#8d6bff' },
  { id: 'quarantine', name: 'Quarantänekiste', desc: 'Frost, Glut und Verbotenes', color: '#7ddc4a' },
  { id: 'gallery', name: 'Galeriekiste', desc: 'Kunst aus sechs Jahrhunderten', color: '#e9c46a' },
  { id: 'storm', name: 'Sturmkiste', desc: 'Strom, Lack und Licht in Bewegung', color: '#2fc9ff' },
];

export interface Item {
  id: string;
  kind: ItemKind;
  name: string;
  desc: string;
  rarity: RarityId;
  case: CaseId;
  /** Lackbild (apps/web/public/assets/paint/<paint>.webp, gemalt von tools/skins) oder Farbvariante aus PAINT_VARIANTS */
  paint: string;
}

/** Farbton drehen (Grad), Sättigung, Verstärkung von Rot, Grün und Blau */
export type PaintTint = [deg: number, sat: number, r: number, g: number, b: number];
/** Farbvarianten: dasselbe Lackbild in anderen Farben, ohne eigene Datei */
export const PAINT_VARIANTS: Record<string, { of: string; tint: PaintTint }> = {
  bluesteel: { of: 'damascus', tint: [0, 1, 0.42, 0.72, 1.35] },
  emerald: { of: 'nebula', tint: [215, 1.15, 0.8, 1.15, 0.95] },
  coral: { of: 'serpent', tint: [215, 1.3, 1.5, 0.9, 0.9] },
  bluefire: { of: 'magma', tint: [185, 1.2, 0.8, 1.05, 1.4] },
  redstorm: { of: 'lightning', tint: [135, 1.3, 1.25, 0.9, 0.9] },
  coldflame: { of: 'flames', tint: [180, 1.1, 0.8, 1.05, 1.5] },
  roseaurora: { of: 'aurora', tint: [165, 1.1, 1.15, 0.9, 1.1] },
};
/** Bilddatei eines Lacks */
export const paintFileOf = (paint: string) => PAINT_VARIANTS[paint]?.of ?? paint;

const PREFIX: Record<ItemKind, string> = { skin: 'p', glove: 'g', outfit: 'o' };
const row = (c: CaseId, rarity: RarityId, kind: ItemKind, paint: string, name: string, desc: string): Item => ({ id: `${PREFIX[kind]}_${paint}`, kind, name, desc, rarity, case: c, paint });

export const ITEMS: Item[] = [
  row('harbor', 'standard', 'skin', 'digital', 'Pixeltarn', 'Blaugraue Blöcke wie ein gestörtes Bild'),
  row('harbor', 'standard', 'skin', 'walnut', 'Nussholz', 'Gewelltes Holz mit feinen Poren'),
  row('harbor', 'standard', 'glove', 'leather', 'Fahrer', 'Genarbtes Leder, von Hand gesteppt'),
  row('harbor', 'standard', 'outfit', 'dune', 'Sandsturm', 'Vom Wind geriffelter Sand'),
  row('harbor', 'selten', 'skin', 'temper', 'Anlassfarben', 'Stahl, im Feuer blau, purpur und golden geworden'),
  row('harbor', 'selten', 'skin', 'seigaiha', 'Wellenschlag', 'Emaillierte Wellenbögen mit Goldrand'),
  row('harbor', 'selten', 'glove', 'twill', 'Karbonfaust', 'Kohlefaser, von Kupferfäden durchzogen'),
  row('harbor', 'selten', 'outfit', 'leaves', 'Herbstlaub', 'Ein Waldboden im Oktober'),
  row('harbor', 'episch', 'skin', 'damascus', 'Damast', 'Hunderte gefaltete Lagen Stahl'),
  row('harbor', 'episch', 'glove', 'serpent', 'Natter', 'Schillernde Schuppen'),
  row('harbor', 'episch', 'skin', 'bluesteel', 'Blaustahl', 'Damast, im Ölbad tiefblau gehärtet'),
  row('harbor', 'legendaer', 'glove', 'koi', 'Glücksfisch', 'Koi ziehen über den Handrücken'),
  row('harbor', 'legendaer', 'outfit', 'sakura', 'Blütenregen', 'Kirschzweige und Goldwolken auf Nachtblau'),
  row('harbor', 'legendaer', 'skin', 'sakura', 'Kirschblüte', 'Blütenzweige vor Goldmond und Nachtblau'),
  row('harbor', 'legendaer', 'skin', 'baroque', 'Hofgravur', 'Goldene Ranken auf geschwärztem Grund'),
  row('harbor', 'ikone', 'skin', 'koi', 'Koi', 'Fische ziehen durch dunkles Wasser, jeder von Hand gezeichnet'),

  row('night', 'standard', 'skin', 'knurl', 'Rändel', 'Orange eloxiertes Aluminium mit gefrästen Waben'),
  row('night', 'standard', 'skin', 'dune', 'Düne', 'Matter Sandlack in Wellen'),
  row('night', 'standard', 'glove', 'nylon', 'Rippstopp', 'Reißfestes Gewebe in Schiefergrau'),
  row('night', 'standard', 'outfit', 'digital', 'Nachtpixel', 'Blockmuster für die Stadt nach Mitternacht'),
  row('night', 'selten', 'skin', 'circuit', 'Platine', 'Leiterbahnen, Lötaugen, und einige davon führen Strom'),
  row('night', 'selten', 'skin', 'halftone', 'Druckwerk', 'Rasterpunkte und Tusche aus der Druckerei'),
  row('night', 'selten', 'outfit', 'seigaiha', 'Brandung', 'Wellenbögen auf Stoff gestickt'),
  row('night', 'episch', 'skin', 'graffiti', 'Sprühnebel', 'Eine ganze Hauswand auf einer Waffe'),
  row('night', 'episch', 'glove', 'weave', 'Leuchtspur', 'Leuchtende Nähte im Dunkeln'),
  row('night', 'episch', 'outfit', 'weave', 'Neonfaden', 'Schwarzer Stoff, durchzogen von Licht'),
  row('night', 'legendaer', 'skin', 'nebula', 'Sternennebel', 'Glühendes Gas zwischen tausend Sternen'),
  row('night', 'legendaer', 'skin', 'emerald', 'Smaragdnebel', 'Eine grüne Wolke, in der Sterne geboren werden'),
  row('night', 'legendaer', 'glove', 'nebula', 'Sterngriff', 'Der Nachthimmel zum Zupacken'),
  row('night', 'ikone', 'skin', 'prisma', 'Prisma', 'Geschliffene Spiegelflächen, die mit jedem Schritt die Farbe wechseln'),

  row('quarantine', 'standard', 'skin', 'leaves', 'Unterholz', 'Laub in Rost, Oliv und Gold'),
  row('quarantine', 'standard', 'skin', 'nylon', 'Einsatzwicklung', 'Mit Gewebe umwickelt, griffig und matt'),
  row('quarantine', 'standard', 'glove', 'hazard', 'Sperrzone', 'Warnstreifen auf abgeriebenem Gummi'),
  row('quarantine', 'standard', 'outfit', 'nylon', 'Schichtdienst', 'Schiefergraues Arbeitszeug'),
  row('quarantine', 'selten', 'skin', 'twill', 'Kupferkarbon', 'Kohlefaser mit Metallfäden'),
  row('quarantine', 'selten', 'skin', 'serpent', 'Schuppe', 'Smaragdgrüne Schlangenhaut'),
  row('quarantine', 'selten', 'skin', 'coral', 'Korallennatter', 'Rote Schuppen als letzte Warnung'),
  row('quarantine', 'selten', 'outfit', 'hazard', 'Absperrband', 'Wer das trägt, wird gesehen'),
  row('quarantine', 'episch', 'skin', 'frost', 'Eisblume', 'Kristalle wachsen über tiefblaues Eis'),
  row('quarantine', 'episch', 'skin', 'kintsugi', 'Goldbruch', 'Zerbrochenes Porzellan, mit Gold gefügt'),
  row('quarantine', 'episch', 'glove', 'magma', 'Glutfaust', 'Erstarrte Lava, darunter glüht es'),
  row('quarantine', 'legendaer', 'skin', 'magma', 'Magmakern', 'Risse im Gestein, aus denen Feuer leuchtet'),
  row('quarantine', 'legendaer', 'skin', 'bluefire', 'Blaue Glut', 'So heiß, dass die Lava blau brennt'),
  row('quarantine', 'legendaer', 'skin', 'redstorm', 'Roter Sturm', 'Entladungen, die nach unten schlagen'),
  row('quarantine', 'legendaer', 'skin', 'opal', 'Opal', 'Farbsplitter, die mit dem Blick wandern'),
  row('quarantine', 'legendaer', 'glove', 'baroque', 'Midas', 'Was sie berühren, wird zu Gold – fast'),
  row('quarantine', 'ikone', 'skin', 'prototype', 'SIGNAL 07', 'Keramikplatten eines Prototyps, der nie in Serie ging'),

  // Nach gemeinfreien Werken aus dem Metropolitan Museum of Art und dem Cleveland Museum of Art (CREDITS.md)
  row('gallery', 'standard', 'skin', 'thief', 'Erdbeerdieb', 'Drosseln im Garten, nach William Morris'),
  row('gallery', 'standard', 'skin', 'fuji', 'Roter Fuji', 'Ein Berg aus gehämmertem Kupfer, nach Hokusai'),
  row('gallery', 'standard', 'glove', 'honey', 'Geißblatt', 'Bedrucktes Leinen, nach William Morris'),
  row('gallery', 'standard', 'outfit', 'thief', 'Singdrossel', 'Vögel, Beeren und Blüten auf Indigo, nach William Morris'),
  row('gallery', 'selten', 'skin', 'lilies', 'Seerosen', 'Ein Teich aus Licht, nach Claude Monet'),
  row('gallery', 'selten', 'skin', 'dragon', 'Tuschedrache', 'Goldstaub auf schwarzem Lack, nach Sesson Shūkei'),
  row('gallery', 'selten', 'glove', 'lion', 'Löwenpranke', 'Fell und Päonien auf Goldgrund, nach Yamaguchi Sekkei'),
  row('gallery', 'selten', 'outfit', 'unicorn', 'Einhornwald', 'Tausend Blüten, nach einem Wandteppich um 1500'),
  row('gallery', 'episch', 'skin', 'lion', 'Löwentanz', 'Wandschirm in Blattgold, nach Yamaguchi Sekkei'),
  row('gallery', 'episch', 'skin', 'vanitas', 'Vanitas', 'Alles vergeht, nach Pieter Claesz'),
  row('gallery', 'episch', 'glove', 'irises', 'Irisgriff', 'Lapislazuli auf Blattgold, nach Watanabe Shikō'),
  row('gallery', 'episch', 'outfit', 'wave', 'Gischt', 'Die Welle zum Anziehen, nach Hokusai'),
  row('gallery', 'legendaer', 'skin', 'durer', 'Ritter, Tod und Teufel', 'In Stahl gestochen, nach Albrecht Dürer'),
  row('gallery', 'legendaer', 'skin', 'cypress', 'Zypressen', 'Dicke Farbe, jeder Strich ein Grat, nach Vincent van Gogh'),
  row('gallery', 'legendaer', 'skin', 'irises', 'Goldene Iris', 'Blüten aus Lapislazuli auf Blattgold, nach Watanabe Shikō'),
  row('gallery', 'ikone', 'skin', 'wave', 'Die große Welle', 'Email, Perlmutt und Blattgold, nach Hokusai'),

  row('storm', 'standard', 'skin', 'splinter', 'Splitter', 'Scharfkantige Scherben mit Signalorange'),
  row('storm', 'standard', 'skin', 'forged', 'Schmiedecarbon', 'Gepresste Kohlefaser mit Kupferspänen'),
  row('storm', 'standard', 'glove', 'racer', 'Boxengasse', 'Gelochtes Leder mit Rennstreifen'),
  row('storm', 'standard', 'outfit', 'tartan', 'Karo', 'Schwerer Wollstoff, Faden für Faden gewebt'),
  row('storm', 'selten', 'skin', 'contour', 'Höhenlinie', 'Ein Gebirge aus Roségold auf schwarzem Samt'),
  row('storm', 'selten', 'skin', 'pour', 'Acrylguss', 'Türkis und Nacht ineinander gegossen, mit Goldadern'),
  row('storm', 'selten', 'glove', 'forged', 'Presscarbon', 'Kohlefaser, die sich der Hand anpasst'),
  row('storm', 'selten', 'outfit', 'splinter', 'Splittertarn', 'Zerlegt den Umriss in Scherben'),
  row('storm', 'episch', 'skin', 'clockwork', 'Uhrwerk', 'Zahnräder, blaue Schrauben und Rubine'),
  row('storm', 'episch', 'skin', 'flames', 'Heißer Lack', 'Flammen mit Zierlinie auf Flockenlack'),
  row('storm', 'episch', 'skin', 'coldflame', 'Kalte Flamme', 'Dasselbe Feuer, nur aus Eis'),
  row('storm', 'episch', 'glove', 'lightning', 'Funkenschlag', 'Nichts anfassen, was dir lieb ist'),
  row('storm', 'episch', 'outfit', 'neontiger', 'Nachtjäger', 'Leuchtende Streifen auf schwarzem Fell'),
  row('storm', 'legendaer', 'skin', 'neontiger', 'Neontiger', 'Die Streifen glühen von Türkis bis Pink'),
  row('storm', 'legendaer', 'skin', 'lightning', 'Hochspannung', 'Blitze kriechen über gebläuten Stahl'),
  row('storm', 'legendaer', 'skin', 'aurora', 'Nordlicht', 'Vorhänge aus Licht über einem stillen See'),
  row('storm', 'legendaer', 'skin', 'raden', 'Perlmutt', 'Seeohrschalen in schwarzem Lack, mit Gold gefasst'),
  row('storm', 'legendaer', 'skin', 'synth', 'Rasterküste', 'Eine Sonne, die nie untergeht'),
  row('storm', 'legendaer', 'outfit', 'roseaurora', 'Polarnacht', 'Rosa Himmel über schwarzem Wasser'),
  row('storm', 'ikone', 'skin', 'jelly', 'Tiefseelicht', 'Quallen treiben über die Waffe und leuchten von innen'),
];
export const ITEM_BY_ID: Record<string, Item> = Object.fromEntries(ITEMS.map((i) => [i.id, i]));
export const itemOf = (id: unknown): Item | undefined => (typeof id === 'string' && Object.hasOwn(ITEM_BY_ID, id) ? ITEM_BY_ID[id] : undefined);

/** Was ein Spieler trägt (Gegenstand-IDs) */
export interface Wear {
  glove?: string;
  outfit?: string;
}
export function sanitizeWear(v: unknown): Wear {
  const w = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const pick = (k: 'glove' | 'outfit') => (itemOf(w[k])?.kind === k ? { [k]: w[k] as string } : {});
  return { ...pick('glove'), ...pick('outfit') };
}

// ------------------------------------------------------------------ Nachschub und Ziehung

export interface Supply {
  /** Stand des Balkens, 0 … CASE_POINTS − 1 */
  points: number;
  /** Kistenmarken */
  tokens: number;
  shards: number;
  /** Kisten seit dem letzten Fund ab Episch */
  pity: number;
  opened: number;
}
/** Zum Kennenlernen liegen zwei Marken bereit */
export const newSupply = (): Supply => ({ points: 0, tokens: 2, shards: 0, pity: 0, opened: 0 });
export const CASE_POINTS = 100;
/** Spätestens jede zehnte Kiste enthält Episch oder besser */
export const PITY = 10;
const LUCKY = RARITIES.findIndex((r) => r.id === 'episch');

/** Nachschub für ein beendetes Match: vor allem Spielzeit, dazu etwas für Sieg, Abschüsse und MVP; wer abbricht, bekommt nichts */
export function supplyGain(m: { durationSec: number; won: boolean; kills: number; mvps: number; abandoned?: boolean }): number {
  if (m.abandoned || m.durationSec < 60) return 0;
  return Math.min(60, Math.round(m.durationSec / 20)) + (m.won ? 15 : 0) + Math.min(25, m.kills) + Math.min(15, m.mvps * 3);
}
export const addSupply = (s: Supply, gain: number): Supply => ({ ...s, points: (s.points + gain) % CASE_POINTS, tokens: s.tokens + Math.floor((s.points + gain) / CASE_POINTS) });

/** Ganzzahl 0 … n − 1; auf dem Server crypto.randomInt */
export type RandomInt = (n: number) => number;
export interface CaseDrop {
  item: string;
  /** hatte man schon: wird zu Splittern */
  dup: boolean;
  shards: number;
}

/** Chancen der nächsten Kiste in Zehntausendsteln (nach neun Kisten ohne Fund ab Episch gilt die Garantie) */
export function oddsOf(pity: number): number[] {
  if (pity < PITY - 1) return RARITIES.map((r) => r.odds);
  const sum = RARITIES.slice(LUCKY).reduce((a, r) => a + r.odds, 0);
  return RARITIES.map((r, i) => (i < LUCKY ? 0 : (r.odds / sum) * 10_000));
}

export function openCase(s: Supply, owned: ReadonlySet<string>, id: CaseId, rnd: RandomInt): { supply: Supply; drop: CaseDrop } | null {
  if (s.tokens < 1) return null;
  const from = s.pity >= PITY - 1 ? LUCKY : 0;
  const total = RARITIES.slice(from).reduce((a, r) => a + r.odds, 0);
  let n = rnd(total),
    k = from;
  while (n >= RARITIES[k].odds) n -= RARITIES[k++].odds;
  const pool = ITEMS.filter((i) => i.case === id && i.rarity === RARITIES[k].id);
  const fresh = pool.filter((i) => !owned.has(i.id));
  const from2 = fresh.length ? fresh : pool;
  const item = from2[rnd(from2.length)];
  const dup = !fresh.length;
  const shards = dup ? RARITIES[k].shards : 0;
  return { supply: { ...s, tokens: s.tokens - 1, shards: s.shards + shards, pity: k >= LUCKY ? 0 : s.pity + 1, opened: s.opened + 1 }, drop: { item: item.id, dup, shards } };
}

/** Fehlendes aus Splittern bauen; null, wenn es nicht geht */
export function craftItem(s: Supply, owned: ReadonlySet<string>, id: string): Supply | null {
  const item = itemOf(id);
  if (!item || owned.has(id)) return null;
  const cost = RARITY_BY_ID[item.rarity].craft;
  return s.shards < cost ? null : { ...s, shards: s.shards - cost };
}
export const isCaseId = (v: unknown): v is CaseId => CASES.some((c) => c.id === v);
