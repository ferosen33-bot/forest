import { MASTER_PAINT } from './dossier';
import { ITEMS } from './items';
import { currentWeapon, WEAPON_BY_ID } from './weapons';

/**
 * Waffen-Skins: rein kosmetische Lackierungen, die über die vorhandenen Waffentexturen gelegt werden (Shader im Client).
 * Acht Muster sind frei wählbar, die übrigen schaltet man durch Ränge, Saisons, Spielziele, Stufen und die Geschichten der
 * Leute von SIGNAL BAY frei (rewards.ts), die gezeichneten Lacke findet man in Kisten (items.ts). Nichts davon kostet Geld.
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
  // Stufen (dossier.ts)
  { id: 'l_carrier', name: 'Trägerwelle', desc: 'Petrol mit hellen Wellenlinien', colors: [0x0c2a30, 0x4fe3d0, 0x123f48], pattern: 'topo', rough: 0.34, metal: 0.35 },
  { id: 'l_tower', name: 'Funkturm', desc: 'Rot-weiß wie ein Sendemast', colors: [0xc9281e, 0xe9e6df, 0x8f1a14], pattern: 'stripes', rough: 0.38, metal: 0.15 },
  { id: 'l_voice', name: 'Stimme der Bucht', desc: 'Tiefblau mit goldenen Facetten', colors: [0x0d1a3c, 0xe0aa3e, 0x28468c], pattern: 'facet', rough: 0.24, metal: 0.65 },
  { id: 'l_signal', name: 'Das Signal', desc: 'Schwarz mit glühend roten Leiterbahnen', colors: [0x120708, 0xff3b2e, 0x2a0c0c], pattern: 'lines', rough: 0.26, metal: 0.5 },
  { id: MASTER_PAINT, name: 'Meisterschliff', desc: 'Dunkler Stahl mit Messingwaben, nur für gemeisterte Waffen', colors: [0x1c1e22, 0xc79a4b, 0x2d3036], pattern: 'hex', rough: 0.22, metal: 0.85 },
  // Farben der Leute von SIGNAL BAY (cast.ts): Lohn für ihre ganze Geschichte
  { id: 's_kamin', name: 'Kamins Ruß', desc: 'Ruß, darunter noch Glut', colors: [0x1b1614, 0xe0561c, 0x3a2a22], pattern: 'oxide', rough: 0.72, metal: 0.15 },
  { id: 's_antenne', name: 'Sendeschluss', desc: 'Nachtlila mit pinken Leiterbahnen', colors: [0x24143a, 0xff5fb0, 0x3b2259], pattern: 'lines', rough: 0.36, metal: 0.25 },
  { id: 's_wespe', name: 'Stachel', desc: 'Wespengelb und Schwarz', colors: [0xf2b705, 0x15120c, 0xffd84a], pattern: 'stripes', rough: 0.3, metal: 0.2 },
  { id: 's_elster', name: 'Diebesgut', desc: 'Schwarz und Weiß mit türkisem Schimmer', colors: [0x0d1114, 0x2fc9bb, 0xe8ecee], pattern: 'facet', rough: 0.2, metal: 0.55 },
  { id: 's_uhu', name: 'Nachtsicht', desc: 'Phosphorgrün wie im Nachtsichtgerät', colors: [0x07170c, 0x6dff8f, 0x103a1e], pattern: 'topo', rough: 0.44, metal: 0.2 },
  { id: 's_amboss', name: 'Blauer Stahl', desc: 'Angelassener Stahl, blau bis strohgelb', colors: [0x27476b, 0xb98a45, 0x5b86ad], pattern: 'oxide', rough: 0.2, metal: 0.92 },
  { id: 's_prisma', name: 'Spektrum', desc: 'Violette und cyanfarbene Facetten', colors: [0x3b2a86, 0x39d8f2, 0xe06bff], pattern: 'facet', rough: 0.2, metal: 0.4 },
  { id: 's_bollwerk', name: 'Moos', desc: 'Weiches Grün aus dem Terrarium', colors: [0x4c6b3a, 0x263a22, 0x8fae6a], pattern: 'camo', rough: 0.85, metal: 0.02 },
  { id: 's_kutter', name: 'Tidenhub', desc: 'Marineblau mit Schaumkronen', colors: [0x10304c, 0xd9eef6, 0x1f5578], pattern: 'topo', rough: 0.32, metal: 0.3 },
  { id: 's_hydrant', name: 'Reflexstreifen', desc: 'Einsatzschwarz mit gelben Leuchtstreifen', colors: [0x1a1d20, 0xe4f23c, 0xc9ced2], pattern: 'stripes', rough: 0.4, metal: 0.1 },
  { id: 's_polar', name: 'Nordlicht', desc: 'Eisnacht mit grünem Schleier', colors: [0x101d3d, 0x58f2a5, 0x7a4fd0], pattern: 'oxide', rough: 0.28, metal: 0.4 },
  { id: 's_rune', name: 'Kriegsbemalung', desc: 'Kohle, Ocker und Blutrot', colors: [0xb98e6a, 0x1a1f2c, 0xa8281f], pattern: 'camo', rough: 0.66, metal: 0.05 },
];

// Gezeichnete Lacke aus den Kisten; die Farben braucht nur die einfache Darstellung, solange das Bild lädt
for (const i of ITEMS) if (i.kind === 'skin') SKINS.push({ id: i.id, name: i.name, desc: i.desc, colors: [0x3a3f46, 0x59606a, 0x24272c], paint: i.paint });

export const SKIN_BY_ID: Record<string, SkinDef> = Object.fromEntries(SKINS.map((s) => [s.id, s]));

/** Höchstzahl an Waffen mit eigenem Skin je Spieler (begrenzt die Größe der Spielerliste im Netz) */
export const MAX_SKINNED_WEAPONS = 24;

/** Prüft eine vom Client gesendete Auswahl: nur bekannte Waffen (keine Granaten/Klauen) und bekannte Skins. */
export function sanitizeSkins(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [w, s] of Object.entries(v as Record<string, unknown>)) {
    if (Object.keys(out).length >= MAX_SKINNED_WEAPONS) break;
    // Lack einer ausgemusterten Waffe geht an ihre Nachfolgerin, außer die hat schon einen eigenen
    const to = currentWeapon(w),
      def = WEAPON_BY_ID[to];
    if (to !== w && Object.hasOwn(v, to)) continue;
    if (!def || def.category === 'grenade' || def.id === 'claws') continue;
    if (typeof s !== 'string' || !SKIN_BY_ID[s]) continue;
    out[to] = s;
  }
  return out;
}
