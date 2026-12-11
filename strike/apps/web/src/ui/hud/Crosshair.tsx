import type { CrosshairSettings } from '../../settings';

/** SVG-Fadenkreuz. `spread` = zusätzlicher Abstand in Pixeln (aus der realen Waffenstreuung berechnet). */
export function Crosshair({ c, spread }: { c: CrosshairSettings; spread: number }) {
  const gap = c.gap + (c.dynamic ? spread : 0);
  const L = c.size,
    T = c.thickness;
  const S = Math.ceil(2 * (gap + L) + 8);
  const m = S / 2;
  const stroke = c.outline ? { stroke: '#000', strokeWidth: 1, paintOrder: 'stroke' as const } : {};
  const lines =
    c.style === 'cross' || c.style === 'cross_dot'
      ? [
          [m - T / 2, m - gap - L, T, L],
          [m - T / 2, m + gap, T, L],
          [m - gap - L, m - T / 2, L, T],
          [m + gap, m - T / 2, L, T],
        ]
      : [];
  return (
    <svg className="crosshair" width={S} height={S} style={{ opacity: c.opacity, marginLeft: -m, marginTop: -m }} aria-hidden>
      {lines.map(([x, y, w, h], i) => (
        <rect key={i} x={x} y={y} width={w} height={h} fill={c.color} {...stroke} />
      ))}
      {(c.style === 'dot' || c.style === 'cross_dot') && <rect x={m - T / 2} y={m - T / 2} width={T} height={T} fill={c.color} {...stroke} />}
      {c.style === 'circle' && <circle cx={m} cy={m} r={Math.max(2, gap + L / 2)} fill="none" stroke={c.color} strokeWidth={T} />}
    </svg>
  );
}
