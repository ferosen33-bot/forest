import { useId } from 'react';
import { RANKS, RANK_TIERS, parseRank } from '@strike/shared';

/**
 * Signal-Rang-Embleme (reines SVG, keine Fremd-Assets): je Stufe eine eigene Silhouette in der Stufenfarbe,
 * die Unterstufe (I–III) als 1–3 Winkel. Glanz-Streifen und Leuchten per CSS-Animation (theme.css → .rank-badge).
 */
const FRAMES = [
  // Recruit: schlichtes Schild
  'M50 8 L84 20 V50 C84 70 68 84 50 92 C32 84 16 70 16 50 V20 Z',
  // Operator: abgeschrägtes Sechseck-Schild
  'M30 8 H70 L86 24 V60 L50 92 L14 60 V24 Z',
  // Vanguard: Schild mit Schwingen
  'M50 6 L74 18 L96 14 L84 40 L78 66 L50 94 L22 66 L16 40 L4 14 L26 18 Z',
  // Spectre: Raute mit Kerben
  'M50 4 L80 30 L92 50 L80 70 L50 96 L20 70 L8 50 L20 30 Z',
  // Apex: Krone aus Spitzen
  'M50 2 L62 22 L86 12 L80 40 L96 50 L80 60 L78 80 L50 96 L22 80 L20 60 L4 50 L20 40 L14 12 L38 22 Z',
];

/** Zusätzliches Motiv je Stufe über den Winkeln */
function Motif({ tier }: { tier: number }) {
  switch (tier) {
    case 1:
      return <path d="M36 28 H64" stroke="#fff" strokeOpacity="0.55" strokeWidth="3" />;
    case 2:
      return <path d="M30 30 L50 22 L70 30" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="3" />;
    case 3:
      // Visier-Schlitz
      return <path d="M32 30 L50 24 L68 30 L50 34 Z" fill="#fff" fillOpacity="0.85" />;
    case 4:
      // Stern
      return <path d="M50 14 L53.5 23 L63 23.5 L55.5 29.5 L58 38.5 L50 33.5 L42 38.5 L44.5 29.5 L37 23.5 L46.5 23 Z" fill="#fff" />;
    default:
      return null;
  }
}

/** Emblem-Rahmen: gezeichnet um das Rangemblem (Mitte 50/50, Radius 56–70) */
function Frame({ id, uid }: { id: string; uid: string }) {
  const around = (n: number, f: (i: number) => React.ReactNode, from = 0) => Array.from({ length: n }, (_, i) => <g key={i} transform={`rotate(${from + (i * 360) / n} 50 50)`}>{f(i)}</g>);
  switch (id) {
    case 'f_steel':
      return (
        <g className="ef">
          <circle cx="50" cy="50" r="61" fill="none" stroke={`url(#es${uid})`} strokeWidth="8" />
          <Metal id={`es${uid}`} a="#eef3f8" b="#5d6975" />
          {around(6, () => <circle cx="50" cy="-11" r="2.6" fill="#2a323b" />, 30)}
        </g>
      );
    case 'f_blades':
      return (
        <g className="ef">
          <Metal id={`es${uid}`} a="#ffd2c4" b="#c2331b" />
          <circle cx="50" cy="50" r="57" fill="none" stroke="#c2331b" strokeWidth="2.5" />
          {around(8, () => <path d="M50 -21 L56 -6 L50 -2 L44 -6 Z" fill={`url(#es${uid})`} />)}
        </g>
      );
    case 'f_hazard':
      return (
        <g className="ef">
          <circle cx="50" cy="50" r="61" fill="none" stroke="#15140f" strokeWidth="11" />
          <circle cx="50" cy="50" r="61" fill="none" stroke="#f0c52c" strokeWidth="9" strokeDasharray="15.97 15.97" />
        </g>
      );
    case 'f_laurel':
      return (
        <g className="ef">
          <Metal id={`es${uid}`} a="#ffe9a8" b="#a8741c" />
          {[-1, 1].map((s) => (
            <g key={s} transform={`translate(50 50) scale(${s} 1)`}>
              <path d="M6 64 A64 64 0 0 0 40 -50" fill="none" stroke="#a8741c" strokeWidth="2.5" />
              {[150, 128, 106, 84, 62, 40].map((a) => (
                <g key={a} transform={`rotate(${a - 90})`}>
                  <path d="M64 6 C74 2 78 -8 74 -17 C64 -14 60 -6 64 6 Z" fill={`url(#es${uid})`} />
                  <path d="M63 6 C54 2 51 -7 54 -15 C62 -12 66 -5 63 6 Z" fill={`url(#es${uid})`} />
                </g>
              ))}
            </g>
          ))}
        </g>
      );
    case 'f_season':
      return (
        <g className="ef">
          <Metal id={`es${uid}`} a="#9ff0ff" b="#ff6a1a" />
          <circle cx="50" cy="50" r="66" fill="none" stroke={`url(#es${uid})`} strokeWidth="2.5" />
          <circle className="rb-ring" cx="50" cy="50" r="59" fill="none" stroke={`url(#es${uid})`} strokeWidth="6" strokeDasharray="24.9 6" />
        </g>
      );
    case 'f_crown':
      return (
        <g className="ef">
          <Metal id={`es${uid}`} a="#fff0b8" b="#c07a12" />
          <circle cx="50" cy="50" r="60" fill="none" stroke={`url(#es${uid})`} strokeWidth="5" />
          <path d="M22 -4 L16 -20 L34 -12 L50 -24 L66 -12 L84 -20 L78 -4 Q50 -14 22 -4 Z" fill={`url(#es${uid})`} stroke="#7a4a08" strokeWidth="1.5" strokeLinejoin="round" />
          {around(3, () => <path d="M50 104 L56 111 L50 118 L44 111 Z" fill={`url(#es${uid})`} stroke="#7a4a08" />, -40).slice(0, 3)}
        </g>
      );
    default:
      return null;
  }
}
function Metal({ id, a, b }: { id: string; a: string; b: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor={a} />
      <stop offset="0.5" stopColor={b} />
      <stop offset="0.75" stopColor={a} />
      <stop offset="1" stopColor={b} />
    </linearGradient>
  );
}

function chevron(y: number) {
  return `M30 ${y + 12} L50 ${y} L70 ${y + 12} V${y + 20} L50 ${y + 8} L30 ${y + 20} Z`;
}

export interface RankBadgeProps {
  /** Rangname vom Server („Vanguard II“, „Platzierung 2/5“ …) oder Index in RANKS (−1 = unplatziert) */
  rank: string | number | null | undefined;
  size?: number;
  /** Namen neben dem Emblem anzeigen */
  showName?: boolean;
  animated?: boolean;
  className?: string;
  /** freigeschalteter Emblem-Rahmen (rewards.ts) */
  frame?: string;
}

export function RankBadge({ rank, size = 48, showName = false, animated = true, className = '', frame: deco }: RankBadgeProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const index = typeof rank === 'number' ? rank : parseRank(rank);
  const r = index >= 0 ? RANKS[index] : null;
  const tier = r ? r.tier : -1;
  const color = r ? RANK_TIERS[tier].color : '#6b7785';
  const name = r ? r.name : typeof rank === 'string' && rank ? rank : 'Unplatziert';
  const frame = r ? FRAMES[tier] : FRAMES[1];
  const div = r ? r.division : 0;
  // Winkel mittig stapeln
  const ys = Array.from({ length: div }, (_, i) => 62 - ((div - 1) * 13) / 2 + i * 13 - 10);
  const tierId = r ? RANK_TIERS[tier].id : 'none';
  return (
    <span className={`rank-badge tier-${tierId} ${animated ? 'anim' : ''} ${className}`} title={name} data-rank={name} style={{ ['--rank-color' as string]: color }}>
      <svg width={size} height={size} viewBox={deco ? '-22 -22 144 144' : '0 0 100 100'} aria-hidden>
        <defs>
          <linearGradient id={`rg${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="1" />
            <stop offset="1" stopColor={color} stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id={`rs${uid}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <clipPath id={`rc${uid}`}>
            <path d={frame} />
          </clipPath>
        </defs>
        {deco && <Frame id={deco} uid={uid} />}
        {tier >= 3 && !deco && <circle className="rb-ring" cx="50" cy="50" r="47" fill="none" stroke={color} strokeWidth="1.5" strokeDasharray="4 6" />}
        <path d={frame} fill={r ? `url(#rg${uid})` : 'rgba(20,26,34,0.9)'} stroke={r ? '#fff' : color} strokeOpacity={r ? 0.85 : 1} strokeWidth="2.5" strokeLinejoin="round" />
        <path d={frame} transform="translate(50 50) scale(0.78) translate(-50 -50)" fill="rgba(8,12,18,0.82)" stroke={color} strokeWidth="2" strokeLinejoin="round" />
        {r ? (
          <>
            <Motif tier={tier} />
            {ys.map((y, i) => (
              <path key={i} d={chevron(y)} fill={color} stroke="#fff" strokeOpacity="0.5" strokeWidth="1" />
            ))}
          </>
        ) : (
          <text x="50" y="62" textAnchor="middle" fontSize="34" fontWeight="700" fill={color} fontFamily="var(--display)">
            {typeof rank === 'string' && rank ? '?' : '★'}
          </text>
        )}
        {r && animated && (
          <g clipPath={`url(#rc${uid})`}>
            <rect className="rb-sheen" x="-60" y="0" width="40" height="100" fill={`url(#rs${uid})`} transform="skewX(-18)" />
          </g>
        )}
      </svg>
      {showName && <span className="rb-name">{name}</span>}
    </span>
  );
}

/** Fortschrittsbalken zur nächsten Unterstufe (0..1), optional animiert von `from` nach `to`. */
export function RankProgress({ value, next, from }: { value: number; next?: string | null; from?: number }) {
  const v = Math.max(0, Math.min(1, value));
  const f = from === undefined ? v : Math.max(0, Math.min(1, from));
  return (
    <div className="rank-progress" data-testid="rank-progress">
      <div className="rp-bar">
        <i className="rp-from" style={{ width: `${Math.min(f, v) * 100}%` }} />
        <i className={`rp-to ${v >= f ? 'gain' : 'loss'}`} style={{ left: `${Math.min(f, v) * 100}%`, width: `${Math.abs(v - f) * 100}%` }} />
      </div>
      <div className="rp-label">{next ? `Fortschritt zu ${next}: ${Math.round(v * 100)} %` : 'Höchster Rang erreicht'}</div>
    </div>
  );
}

/** Alle fünf Stufen nebeneinander, die eigene hervorgehoben. */
export function RankLadder({ current }: { current: number }) {
  const curTier = current >= 0 ? RANKS[current].tier : -1;
  return (
    <div className="rank-ladder" data-testid="rank-ladder">
      {RANK_TIERS.map((t, i) => (
        <div key={t.id} className={`rl-step ${i === curTier ? 'cur' : i < curTier ? 'done' : ''}`}>
          <RankBadge rank={i * 3 + (i === curTier ? RANKS[current].division - 1 : 2)} size={i === curTier ? 54 : 38} animated={i === curTier} />
          <span>{t.name}</span>
          <small>ab {RANKS[i * 3].min === 0 ? 'Start' : RANKS[i * 3].min}</small>
        </div>
      ))}
    </div>
  );
}
