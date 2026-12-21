import { WEAPON_BY_ID } from './weapons';

/**
 * Waffen-Skins: rein kosmetische Muster, die über die vorhandenen Waffentexturen gelegt werden (Shader im Client).
 * Alle Skins sind frei wählbar – es gibt keinen Shop, keine Kisten und keine Währung.
 */
export interface SkinDef {
  id: string;
  name: string;
  desc: string;
  /** Farben des Musters (sRGB, 0xRRGGBB): Grund, zweite, dritte Farbe */
  colors: [number, number, number];
  pattern: 'camo' | 'carbon' | 'lines' | 'stripes' | 'oxide' | 'hex';
  /** Rauheit und Metallanteil der Lackierung */
  rough: number;
  metal: number;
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
];

export const SKIN_BY_ID: Record<string, SkinDef> = Object.fromEntries(SKINS.map((s) => [s.id, s]));

/** Höchstzahl an Waffen mit eigenem Skin je Spieler (begrenzt die Größe der Spielerliste im Netz) */
export const MAX_SKINNED_WEAPONS = 8;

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
