/**
 * Symbole der Spielanzeige: Umrisse der Waffen (aus den eigenen Modellen erzeugt, tools/assets/weapon_icons.py)
 * und kleine Zeichen für Abschuss-Umstände und Ausrüstung (selbst gezeichnet).
 */
import type { ReactNode } from 'react';
import { WEAPON_BY_ID } from '@strike/shared';

const FILES = import.meta.glob('../assets/icons/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const URLS: Record<string, string> = Object.fromEntries(Object.entries(FILES).map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1, -4), v]));

/** Waffensymbol; Höhe in px, Breite ergibt sich aus der Waffe. Ohne Symbol (Sturz, Feuer …) erscheint der Name. */
export function WeaponIcon({ id, h = 18, className = '' }: { id: string; h?: number; className?: string }) {
  const name = WEAPON_BY_ID[id]?.name ?? id;
  const url = URLS[id];
  return url ? <img className={`wico ${className}`} src={url} alt={name} title={name} style={{ height: h }} draggable={false} /> : <span className={`wico-text ${className}`}>{name}</span>;
}

const S: Record<string, { label: string; d: ReactNode }> = {
  hs: {
    label: 'Kopfschuss',
    d: (
      <>
        <path fillRule="evenodd" d="M13 2.5C8.3 2.5 5 5.6 5 9.9c0 2.4.9 4 2 5.4.5.6.7 1.2.7 1.9V21.5h7.3v-3h1.7c1.5 0 2.2-.8 2.2-2.2v-1.9l1.8-.6-1.9-3.7C18.5 5.6 16.4 2.5 13 2.5ZM11.5 6.4a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z" fill="currentColor" />
        <path d="M11.5 3.6v3M11.5 12.2v3M5.7 9.4h3M14.3 9.4h3" stroke="var(--ico-cut, #0b0f15)" strokeWidth="1.7" />
        <circle cx="11.5" cy="9.4" r="1.3" fill="currentColor" />
      </>
    ),
  },
  wall: {
    label: 'durch die Wand',
    d: (
      <>
        <path d="M9 2h6v7.5H9zM9 14.5h6V22H9z" fill="currentColor" opacity=".75" />
        <path d="M1 12h17M14.5 8l5 4-5 4" fill="none" stroke="currentColor" strokeWidth="2.2" />
      </>
    ),
  },
  smoke: {
    label: 'durch Rauch',
    d: <path d="M7.2 19a4.7 4.7 0 0 1-.7-9.350A5.6 5.6 0 0 1 17 8.1a4.3 4.3 0 0 1 4.5 4.3A4.4 4.4 0 0 1 19 16.4 3.6 3.6 0 0 1 15.7 19Z" fill="currentColor" />,
  },
  blind: {
    label: 'geblendet',
    d: (
      <>
        <path d="M1.5 12S5.5 5.5 12 5.5 22.5 12 22.5 12 18.5 18.5 12 18.5 1.5 12 1.5 12Z" fill="none" stroke="currentColor" strokeWidth="2" />
        <circle cx="12" cy="12" r="3.3" fill="currentColor" />
        <path d="M4 21 20 3" stroke="currentColor" strokeWidth="2.4" />
      </>
    ),
  },
  noscope: {
    label: 'ohne Zielfernrohr',
    d: (
      <>
        <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M12 4v16M4 12h16" stroke="currentColor" strokeWidth="1.2" />
        <path d="M4 21 20 3" stroke="currentColor" strokeWidth="2.6" />
      </>
    ),
  },
  air: {
    label: 'im Sprung',
    d: <path d="M12 2 5.5 9.5h4V15h5V9.5h4ZM5 18h14v2.4H5z" fill="currentColor" />,
  },
  flash: {
    label: 'Vorlage durch Blendgranate',
    d: <path d="m12 1.5 1.9 6.2 5.7-3.2-3.2 5.7 6.1 1.8-6.1 1.9 3.2 5.7-5.7-3.2L12 22.5l-1.9-6.1-5.7 3.2 3.2-5.7L1.5 12l6.1-1.8-3.2-5.7 5.7 3.2Z" fill="currentColor" />,
  },
  skull: {
    label: 'ausgeschaltet',
    d: <path fillRule="evenodd" d="M12 2.5c-5 0-8.5 3.4-8.5 8 0 2.9 1.3 4.9 3.3 6.2V20c0 .8.6 1.5 1.5 1.5h7.4c.9 0 1.5-.7 1.5-1.5v-3.3c2-1.3 3.3-3.3 3.3-6.2 0-4.6-3.5-8-8.5-8ZM8.6 9.3a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm6.8 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM12 14l1.2 2.3h-2.4Z" fill="currentColor" />,
  },
  kevlar: {
    label: 'Schutzweste',
    d: <path d="M7.5 2.5 3 5v5.5l1.8 1V20c2.3 1 4.7 1.5 7.2 1.5s4.9-.5 7.2-1.5v-8.5l1.8-1V5l-4.5-2.5C15.8 5 14.2 6.2 12 6.2S8.2 5 7.5 2.5Z" fill="currentColor" />,
  },
  bag: {
    label: 'Rucksack',
    d: <path fillRule="evenodd" d="M9 5V4a3 3 0 0 1 6 0v1c2.8.9 4.5 3.2 4.5 6.5V20a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 20v-8.5C4.5 8.2 6.2 5.9 9 5Zm1.8-.4h2.4V4a1.2 1.2 0 0 0-2.4 0ZM7.5 13v5.5h9V13Zm3.4 1.8h2.2v1.8h-2.2Z" fill="currentColor" />,
  },
  helmet: {
    label: 'Weste und Helm',
    d: <path d="M12 3C6.8 3 3 6.7 3 11.8V16h4.2l1.3 3.5H12L10.8 15H21v-3.2C21 6.7 17.2 3 12 3Z" fill="currentColor" />,
  },
  defuser: {
    label: 'Entschärfer-Set',
    d: <path d="M8.2 2.5 12 9.2l3.8-6.7 2.2 1.3-4.6 8.1c2 .3 3.6 2 3.6 4.2a4.2 4.2 0 0 1-8 1.9 4.2 4.2 0 0 1-3.3-6.1c.6-1.1 1.7-1.8 2.9-2L6 3.8Zm-1 12a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8Zm5.7-.3a1.9 1.9 0 1 0 0 3.8 1.9 1.9 0 0 0 0-3.8Z" fillRule="evenodd" fill="currentColor" />,
  },
  bomb: {
    label: 'Bombe',
    d: <path fillRule="evenodd" d="M6 6h9V3.5h2V6h1v15H6Zm2.5 2.5v4h7v-4Zm0 6.5v1.8h1.8V15Zm2.6 0v1.8h1.8V15Zm2.6 0v1.8h1.8V15Zm-5.2 3v1.5h1.8V18Zm2.6 0v1.5h1.8V18Zm2.6 0v1.5h1.8V18Z" fill="currentColor" />,
  },
  heart: {
    label: 'Gesundheit',
    d: <path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z" fill="currentColor" />,
  },
};
export type SymbolId = 'hs' | 'wall' | 'smoke' | 'blind' | 'noscope' | 'air' | 'flash' | 'skull' | 'kevlar' | 'helmet' | 'bag' | 'bag' | 'defuser' | 'bomb' | 'heart';

export function Sym({ id, size = 16, className = '' }: { id: SymbolId; size?: number; className?: string }) {
  const s = S[id];
  return (
    <svg className={`sym sym-${id} ${className}`} viewBox="0 0 24 24" width={size} height={size} role="img" aria-label={s.label}>
      <title>{s.label}</title>
      {s.d}
    </svg>
  );
}
