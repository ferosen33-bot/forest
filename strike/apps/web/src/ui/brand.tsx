import { GAME } from '@strike/shared';

/**
 * Markenzeichen: zwei Signal-Balken („//“) in den Teamfarben in einem abgeschrägten Rahmen – Orange für KRAWALL
 * (Angreifer), Cyan für DEAD AIR (Verteidiger). Reines SVG, keine Fremd-Assets.
 */
export function BrandMark({ size = 40, glow = true }: { size?: number; glow?: boolean }) {
  return (
    <svg className={`brand-mark ${glow ? 'glow' : ''}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <path d="M14 4 H50 L60 14 V50 L50 60 H14 L4 50 V14 Z" fill="rgba(8,12,18,0.85)" stroke="rgba(255,255,255,0.85)" strokeWidth="2.5" />
      <path d="M18 46 L32 16 H41 L27 46 Z" fill="var(--raven)" />
      <path d="M30 50 L44 20 H52 L38 50 Z" fill="var(--aegis)" />
      <path d="M10 52 H22" stroke="rgba(255,255,255,0.5)" strokeWidth="2" />
      <path d="M42 12 H54" stroke="rgba(255,255,255,0.5)" strokeWidth="2" />
    </svg>
  );
}

/** Schriftzug: erster Teil schlank, letztes Wort betont (bei „PROJECT STRIKE“ → STRIKE). */
export function Wordmark({ big = false }: { big?: boolean }) {
  const parts = GAME.name.trim().split(/\s+/);
  const last = parts.pop() ?? '';
  return (
    <span className={`wordmark ${big ? 'big' : ''}`}>
      {parts.length > 0 && <span className="wm-pre">{parts.join(' ')}</span>}
      <span className="wm-main">{last}</span>
    </span>
  );
}
