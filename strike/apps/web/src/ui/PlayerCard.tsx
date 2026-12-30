import { useId, type CSSProperties, type ReactNode } from 'react';
import { badgeOf, CARD_BY_ID, CARDS, PERSON, personOf, rungOf, TITLE_BY_ID, type Badge, type CardArt } from '@strike/shared';
import { assetUrl } from '../game/render/assets';
import { useFile } from '../dossier';
import { useSettings } from '../settings';
import { useAccount } from './account';
import { mySide, myFace } from './side';

/** Farbe einer Stufe: alle paar Stufen ein neuer Ton, damit man sie auch aus dem Augenwinkel erkennt */
const TINTS: readonly [number, string][] = [
  [1, '#9fb2c4'],
  [10, '#5fd6a4'],
  [25, '#4fb7ff'],
  [50, '#b98cff'],
  [75, '#ffc04a'],
  [100, '#ff5a48'],
];
export const levelTint = (lv: number) => TINTS.filter((t) => lv >= t[0]).at(-1)![1];

/** Stufenplakette: abgeschrägtes Schild wie im Logo; `share` füllt den Rand bis zur nächsten Stufe */
export function LevelBadge({ lv, share, size = 22, title }: { lv: number; share?: number; size?: number; title?: string }) {
  const c = levelTint(lv),
    path = 'M10 2H30L38 10V30L30 38H10L2 30V10Z';
  return (
    <svg className="lv" width={size} height={size} viewBox="0 0 40 40" role="img" aria-label={`Stufe ${lv}`}>
      <title>{title ?? `Stufe ${lv}`}</title>
      <path d={path} fill="rgba(8,12,18,.86)" stroke={share === undefined ? c : 'rgba(255,255,255,.16)'} strokeWidth="2.4" />
      {share !== undefined && <path d={path} fill="none" stroke={c} strokeWidth="3.4" pathLength={100} strokeDasharray={`${Math.max(0.01, share * 100)} 200`} className="lv-run" />}
      <text x="20" y={lv > 99 ? 26 : 27} textAnchor="middle" fontSize={lv > 99 ? 15 : 19} fill={c}>
        {lv}
      </text>
    </svg>
  );
}

/** Porträt einer Person aus der gemeinsamen Bildtafel (tools/cast/pack.py): vier Spalten, drei Zeilen */
export function Portrait({ who, className = '', style }: { who: string; className?: string; style?: CSSProperties }) {
  const p = PERSON[who];
  if (!p) return null;
  return (
    <span
      className={`face ${className}`}
      role="img"
      aria-label={p.name}
      style={{ backgroundImage: `url(${assetUrl('cast/people.webp')})`, backgroundPosition: `${(p.look * 100) / 3}% ${(p.side - 1) * 50}%`, ['--pc' as string]: p.color, ...style }}
    />
  );
}

const wave = (y: number, a: number, f: number, p: number) => `M0 ${y}${Array.from({ length: 41 }, (_, i) => `L${i * 10} ${(y + Math.sin(i * f + p) * a * Math.sin((i / 40) * Math.PI)).toFixed(1)}`).join('')}`;
/** Gleiche Zufallszahlen bei jedem Zeichnen */
const dots = (n: number, seed: number) => Array.from({ length: n }, (_, i) => [((Math.sin((i + 1) * 12.9898 + seed) * 43758.5453) % 1 + 1) % 1, ((Math.sin((i + 1) * 78.233 + seed) * 12543.123) % 1 + 1) % 1, ((Math.sin((i + 1) * 39.425 + seed) * 9631.77) % 1 + 1) % 1]);
const ART: Record<CardArt, () => ReactNode> = {
  wave: () => Array.from({ length: 9 }, (_, i) => <path key={i} d={wave(80, 14 + i * 6, 0.42, i * 0.5)} opacity={0.75 - i * 0.07} strokeWidth={i ? 1.2 : 2.4} />),
  grid: () => (
    <>
      {Array.from({ length: 21 }, (_, i) => <path key={i} d={`M200 60L${-400 + i * 60} 165`} opacity={0.5} />)}
      {[64, 70, 79, 92, 110, 135].map((y) => <path key={y} d={`M0 ${y}H400`} opacity={(y - 50) / 110} />)}
      <circle cx="296" cy="52" r="27" fill="currentColor" stroke="none" opacity=".5" />
    </>
  ),
  rings: () => (
    <>
      {Array.from({ length: 9 }, (_, i) => <circle key={i} cx="292" cy="84" r={10 + i * i * 2.4 + i * 10} opacity={0.85 - i * 0.08} />)}
      <path d="M292 84L460 20V130Z" fill="currentColor" stroke="none" opacity=".16" />
      <circle cx="352" cy="66" r="4" fill="currentColor" />
    </>
  ),
  rays: () => Array.from({ length: 15 }, (_, i) => {
    const a = Math.PI + (i * Math.PI) / 14,
      b = a + 0.1;
    return <path key={i} d={`M300 150L${300 + Math.cos(a) * 520} ${150 + Math.sin(a) * 520}L${300 + Math.cos(b) * 520} ${150 + Math.sin(b) * 520}Z`} fill="currentColor" stroke="none" opacity={0.14 + (i % 3) * 0.1} />;
  }),
  topo: () => Array.from({ length: 9 }, (_, i) => {
    const r = 14 + i * 17;
    return <path key={i} d={`M${Array.from({ length: 49 }, (_, k) => { const t = (k / 48) * Math.PI * 2, q = r * (1 + 0.16 * Math.sin(t * 3 + i * 0.35) + 0.09 * Math.sin(t * 5 - i * 0.5)); return `${(280 + Math.cos(t) * q * 1.5).toFixed(1)} ${(76 + Math.sin(t) * q).toFixed(1)}`; }).join('L')}Z`} opacity={0.8 - i * 0.07} />;
  }),
  hex: () => Array.from({ length: 77 }, (_, i) => {
    const x = (i % 11) * 38 + (Math.floor(i / 11) % 2) * 19,
      y = Math.floor(i / 11) * 33 - 8,
      s = Math.sin(i * 7.3) * 0.5 + 0.5;
    return <path key={i} d={`M${x} ${y - 20}L${x + 17} ${y - 10}V${y + 10}L${x} ${y + 20}L${x - 17} ${y + 10}V${y - 10}Z`} fill="currentColor" fillOpacity={s > 0.72 ? 0.3 : 0.03} opacity={0.35 + s * 0.4} />;
  }),
  bars: () => Array.from({ length: 34 }, (_, i) => {
    const h = 14 + Math.abs(Math.sin(i * 0.61) * Math.cos(i * 0.23 + 1)) * 128;
    return <rect key={i} x={i * 12} y={160 - h} width="8" height={h} fill="currentColor" stroke="none" opacity={0.18 + (h / 142) * 0.45} />;
  }),
  stars: () => {
    const d = dots(60, 3);
    return (
      <>
        {d.map(([x, y, s], i) => <circle key={i} cx={x * 400} cy={y * 160} r={0.6 + s * s * 2.2} fill="currentColor" stroke="none" opacity={0.35 + s * 0.6} />)}
        <path d={`M${[4, 9, 17, 23, 31].map((i) => `${(d[i][0] * 400).toFixed(0)} ${(d[i][1] * 160).toFixed(0)}`).join('L')}`} opacity=".45" />
      </>
    );
  },
  noise: () => dots(60, 8).map(([x, y, s], i) => <rect key={i} x={x * 440 - 60} y={Math.round(y * 40) * 4} width={20 + s * 130} height={s > 0.7 ? 6 : 2} fill={i % 7 === 0 ? '#5fe4ff' : 'currentColor'} stroke="none" opacity={0.15 + s * 0.45} />),
  bolt: () => (
    <>
      {[[250, 1], [330, 0.55], [150, 0.4]].map(([x, o]) => <path key={x} d={`M${x} -5L${x - 22} 46L${x + 6} 52L${x - 30} 104L${x} 108L${x - 38} 168`} opacity={o} strokeWidth={o * 5} strokeLinejoin="bevel" />)}
      <path d="M212 100L170 128L176 136L128 168M256 50L300 82L292 90L330 126" opacity=".5" />
    </>
  ),
};

/** Hintergrundmuster einer Spielerkarte */
export function CardBack({ id }: { id: string }) {
  const [base, tint, art] = (CARD_BY_ID[id] ?? CARDS[0]).look,
    g = useId();
  return (
    <svg className="card-back" viewBox="0 0 400 160" preserveAspectRatio="xMidYMid slice" aria-hidden>
      <defs>
        <linearGradient id={g} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={base} />
          <stop offset="1" stopColor="#090d13" />
        </linearGradient>
      </defs>
      <rect width="400" height="160" fill={`url(#${g})`} />
      <g fill="none" stroke="currentColor" color={tint} strokeWidth="1.2">
        {ART[art]()}
      </g>
    </svg>
  );
}

/** Spielerkarte: Muster, Porträt der eigenen Figur, Stufe, Name und Titel; `extra` steht rechts (z. B. Rang) */
export function PlayerCard({ name, badge, who, share, extra, small, testId }: { name: string; badge: Badge; who: string; share?: number; extra?: ReactNode; small?: boolean; testId?: string }) {
  return (
    <div className={`pcard ${small ? 'small' : ''}`} data-testid={testId} style={{ ['--lt' as string]: levelTint(badge.lv) }}>
      <CardBack id={badge.ca} />
      <Portrait who={who} />
      <div className="pcard-text">
        <b>{name}</b>
        <span>{TITLE_BY_ID[badge.ti]?.name}</span>
      </div>
      <LevelBadge lv={badge.lv} share={share} size={small ? 34 : 54} />
      {extra && <div className="pcard-extra">{extra}</div>}
    </div>
  );
}

/** Wer man gerade ist: Name, gewählte Person und Akte */
export function useMe() {
  const s = useSettings(),
    acc = useAccount(),
    f = useFile(),
    side = mySide(),
    look = s.looks[side];
  const r = rungOf(f.file.xp);
  return { name: acc.me?.user.name ?? (s.playerName || 'Spieler'), who: personOf(side, look < 0 ? myFace : look).id, badge: badgeOf(f.file), rung: r, share: r.at / r.of, file: f };
}
export function MyCard(p: { small?: boolean; extra?: ReactNode; testId?: string }) {
  const m = useMe();
  return <PlayerCard name={m.name} badge={m.badge} who={m.who} share={m.share} {...p} />;
}
