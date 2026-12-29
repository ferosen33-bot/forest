import type { CSSProperties } from 'react';
import { RARITIES, TREASURE, lootColor } from '@strike/shared';
import { assetUrl } from '../game/render/assets';

/** Bild eines Fundstücks (gemeinsamer Bildbogen, Reihenfolge = TREASURE; erzeugt von tools/assets/loot_icons.cjs) */
export function LootPic({ i, className = '' }: { i: number; className?: string }) {
  return (
    <span
      className={`loot-pic ${className}`}
      role="img"
      aria-label={TREASURE[i].name}
      style={{ backgroundImage: `url(${assetUrl('paint/loot.webp')})`, backgroundPosition: `${(i % 5) * 25}% ${Math.floor(i / 5) * 25}%` }}
    />
  );
}

/** Karte: Bild, Name, Seltenheit, Wert */
export function LootTile({ i, n = 0, note, className = '' }: { i: number; n?: number; note?: string; className?: string }) {
  const l = TREASURE[i];
  return (
    <div className={`loot-tile r${l.tier} ${className}`} style={{ ['--r' as string]: lootColor(i), ['--n' as string]: n } as CSSProperties} data-loot={l.id}>
      <LootPic i={i} />
      <b>{l.name}</b>
      <span>
        {note ?? RARITIES[l.tier].name} <em>{l.value}</em>
      </span>
    </div>
  );
}

/** Zeichen der Werkzeuge (Reihenfolge = TOOLS) und des Schreis (4) */
const TOOL_ART = [
  // Spieluhr: Kasten mit Kurbel und Note
  <path key="0" d="M3 12h13v8H3zM18 14h2.5v-3H22v4.6h-4zM6 3l7-1.4V8a2 2 0 1 1-1.5-1.9V4.2L7.5 5v4a2 2 0 1 1-1.5-1.9zM5 14v4h9v-4z" />,
  // Adrenalin: Spritze
  <path key="1" d="m15.5 2 6.5 6.5-1.4 1.4-1.6-1.6-2 2 1.4 1.4-1.3 1.3-1-1L8 20H4.8L2.4 22.4 1.6 21.600 4 19.200V16l8-8-1-1 1.300-1.300 1.400 1.400 2-2-1.600-1.600zM6 16.800V18h1.200l6.900-6.900-1.200-1.200-1.900 1.900 1 1-1 1-1-1-1 1 1 1-1 1-1-1z" />,
  // Sonar: Bögen
  <path key="2" d="M12 14.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5ZM12 9.500a7.500 7.500 0 0 0-6.300 3.400l1.700 1.200a5.500 5.500 0 0 1 9.200 0l1.700-1.200A7.500 7.500 0 0 0 12 9.500ZM12 4.500A12.500 12.500 0 0 0 1.500 10.200l1.700 1.200a10.500 10.500 0 0 1 17.600 0l1.700-1.200A12.500 12.500 0 0 0 12 4.500Z" />,
  // Thermit: Flamme
  <path key="3" d="M13 1.500c.6 4-4.800 6.200-4.800 11 0 1 .3 1.900.8 2.700-1.300-.4-2.300-1.700-2.400-3.200C5.200 13.300 4.500 15 4.500 16.500a7.500 6 0 0 0 15 0c0-3.300-2-5-3-7.200-.4 1-1 1.700-1.800 2.200C15 7.500 15 4 13 1.500ZM12 21c-1.700 0-3-1.100-3-2.700 0-1.800 1.800-2.500 2.300-4.300 1.800 1 3.700 2.600 3.700 4.500 0 1.500-1.300 2.500-3 2.500Z" />,
  // Schrei: offener Mund mit Wellen
  <path key="4" d="M2 8.500 7 6v12l-5-2.500zM9 5.500l8-3.500v20l-8-3.500zM19 7.500c1.600 1.200 2.500 2.800 2.500 4.500s-.9 3.300-2.500 4.500l-.9-1.400c1-.8 1.700-1.900 1.700-3.100s-.7-2.300-1.700-3.100z" />,
];
export const ToolIcon = ({ i, size = 26 }: { i: number; size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden>
    {TOOL_ART[i]}
  </svg>
);
