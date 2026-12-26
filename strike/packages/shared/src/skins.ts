import { ITEMS } from './items';
import { WEAPON_BY_ID } from './weapons';

/**
 * Waffen-Skins: rein kosmetische Lackierungen, die über die vorhandenen Waffentexturen gelegt werden (Shader im Client).
 * Acht Muster sind frei wählbar, acht schaltet man durch Ränge, Saisons und Spielziele frei (rewards.ts), die
 * gezeichneten Lacke findet man in Kisten (items.ts). Nichts davon kostet Geld.
 */
export interface SkinDef {
  id: string;
  name: string;
  desc: string;
  /** Farben des Musters (sRGB, 0xRRGGBB): Grund, zweite, dritte Farbe */
  colors: [number, number, number];
  pattern?: 'camo' | 'carbon' | 'lines' | 'stripes' | 'oxide' | 'hex' | 'topo' | 'facet';
  /** Rauheit und Metallanteil des Musters */
  rough?: number;
  metal?: number;
  /** Gezeichneter Lack statt eines Musters (Bilddatei mit eigenem Relief, Glanz und Leuchten) */
  paint?: string;
}

export const SKINS: SkinDef[] = [
  { id: 'urban', name: 'Stadttarn', desc: 'Grau-blaues Flecktarnmuster', colors: [0x5a6068, 0x3a3f46, 0x8d939b], pattern: 'camo', rough: 0.7, metal: 0.05 },
  { id: 'desert', name: 'Wüstentarn', desc: 'Sand, Ocker und Olivbraun', colors: [0xb39a72, 0x7d6a4c, 0x5b5138], pattern: 'camo', rough: 0.72, metal: 0.05 },
  { id: 'arctic', name: 'Polartarn', desc: 'Weiß mit grauen Flecken', colors: [0xd8dde2, 0x9aa3ab, 0x6d757d], pattern: 'camo', rough: 0.65, metal: 0.05 },
  { id: 'carbon', name: 'Karbon', desc: 'Kohlefaser-Gewebe mit Klarlack', colors: [0x1a1c1f, 0x2b2e33, 0x0f1012], pattern: 'carbon', rough: 0.28, metal: 0.2 },
  { id: 'signal', name: 'Signal', desc: 'Mattschwarz mit leuchtenden Leiterbahnen', colors: [0x16181c, 0x2fe0ff, 0x0f1114], pattern: 'lines', rough: 0.55, metal: 0.25 },
  { id: 'tiger', name: 'Tigerstreifen', desc: 'Orange mit schwarzen Streifen', colors: [0xc8641e, 0x17130f, 0xe08a3a], pattern: 'stripes', rough: 0.5, metal: 0.1 },
  { id: 'oxide', name: 'Patina', desc: 'Kupfer mit grünlicher Oxidschicht', colors: [0x8a4f2e, 0x3f7f6a, 0xb7794a], pattern: 'oxide', rough: 0.55, metal: 0.6 },
  { id: 'hive', name: 'Wabe', desc: 'Dunkles Wabenmuster mit roten Kanten', colors: [0x23262b, 0xd23a3a, 0x15171a], pattern: 'hex', rough: 0.45, metal: 0.35 },
  // Freischaltbar (Bedingungen in rewards.ts)
  { id: 'r_operator', name: 'Operator', desc: 'Dunkelgrün mit leuchtenden Höhenlinien', colors: [0x14251f, 0x3fd8a2, 0x1d3a30], pattern: 'topo', rough: 0.5, metal: 0.2 },
  { id: 'r_vanguard', name: 'Vanguard', desc: 'Eisblaue Facetten', colors: [0x0f4a66, 0x19c3ee, 0xc9f3ff], pattern: 'facet', rough: 0.3, metal: 0.45 },
  { id: 'r_spectre', name: 'Spectre', desc: 'Schwarz mit violetten Leiterbahnen', colors: [0x17121f, 0xb07cff, 0x0f0c14], pattern: 'lines', rough: 0.4, metal: 0.3 },
  { id: 'r_apex', name: 'Apex', desc: 'Glühende Facetten in Orange und Gold', colors: [0x24100a, 0xff5a12, 0xffc04a], pattern: 'facet', rough: 0.28, metal: 0.55 },
  { id: 'gold', name: 'Goldschliff', desc: 'Gebürstetes Gold mit dunklen Stellen', colors: [0xc9952f, 0x8a5f1a, 0xf0cc6a], pattern: 'oxide', rough: 0.24, metal: 0.9 },
  { id: 'hazard', name: 'Quarantäne', desc: 'Gelb-schwarze Warnstreifen', colors: [0xe0b21c, 0x14130f, 0xf2cc3e], pattern: 'stripes', rough: 0.6, metal: 0.1 },
  { id: 'nightwave', name: 'Nachtwelle', desc: 'Nachtblau mit pinken Linien', colors: [0x121735, 0xff3fa4, 0x27306b], pattern: 'topo', rough: 0.35, metal: 0.3 },
  { id: 'vintage', name: 'Jahrgang', desc: 'Bordeaux mit Messing, für abgeschlossene Saisons', colors: [0x4d1220, 0x2a0a12, 0xb08a48], pattern: 'camo', rough: 0.4, metal: 0.35 },
];

// Gezeichnete Lacke aus den Kisten; die Farben braucht nur die einfache Darstellung, solange das Bild lädt
for (const i of ITEMS) if (i.kind === 'skin') SKINS.push({ id: i.id, name: i.name, desc: i.desc, colors: [0x3a3f46, 0x59606a, 0x24272c], paint: i.paint });

export const SKIN_BY_ID: Record<string, SkinDef> = Object.fromEntries(SKINS.map((s) => [s.id, s]));

/** Höchstzahl an Waffen mit eigenem Skin je Spieler (begrenzt die Größe der Spielerliste im Netz) */
export const MAX_SKINNED_WEAPONS = 16;

/** Prüft eine vom Client gesendete Auswahl: nur bekannte Waffen (keine Granaten/Klauen) und bekannte Skins. */
export function sanitizeSkins(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [w, s] of Object.entries(v as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_SKINNED_WEAPONS) break;
    const def = WEAPON_BY_ID[w];
    if (!def || def.category === 'grenade' || def.id === 'claws') continue;
    if (typeof s !== 'string' || !SKIN_BY_ID[s]) continue;
    out[w] = s;
  }
  return out;
}
