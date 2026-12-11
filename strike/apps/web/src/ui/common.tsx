import { useEffect, useState, type ReactNode } from 'react';
import { audio } from '../game/audio/audio';

export function Button(p: { children: ReactNode; onClick?: () => void; disabled?: boolean; kind?: 'primary' | 'ghost' | 'danger'; title?: string; testId?: string; type?: 'button' | 'submit' }) {
  return (
    <button
      type={p.type ?? 'button'}
      className={`btn ${p.kind ?? ''}`}
      disabled={p.disabled}
      title={p.title}
      data-testid={p.testId}
      onMouseEnter={() => !p.disabled && audio.uiClick('hover')}
      onClick={() => {
        if (p.disabled) return;
        audio.uiClick('click');
        p.onClick?.();
      }}
    >
      {p.children}
    </button>
  );
}

export function Panel(p: { title: string; children: ReactNode; onBack?: () => void; wide?: boolean; actions?: ReactNode }) {
  useEffect(() => {
    if (!p.onBack) return;
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Escape') p.onBack?.();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [p.onBack]);
  return (
    <div className={`panel ${p.wide ? 'wide' : ''}`}>
      <div className="panel-head">
        {p.onBack && (
          <button className="back" onClick={p.onBack} data-testid="back">
            ← Zurück
          </button>
        )}
        <h2>{p.title}</h2>
        <div className="panel-actions">{p.actions}</div>
      </div>
      <div className="panel-body">{p.children}</div>
    </div>
  );
}

export function Slider(p: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string; numeric?: boolean }) {
  return (
    <label className="row slider">
      <span>{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(+e.target.value)} />
      {p.numeric ? (
        <input
          type="number"
          className="num"
          min={p.min}
          max={p.max}
          step={p.step}
          value={p.value}
          onChange={(e) => {
            const v = +e.target.value;
            if (Number.isFinite(v) && v >= p.min && v <= p.max) p.onChange(v);
          }}
        />
      ) : (
        <span className="val">{p.fmt ? p.fmt(p.value) : p.value}</span>
      )}
    </label>
  );
}

export function Toggle(p: { label: string; value: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="row toggle" title={p.hint}>
      <span>{p.label}</span>
      <input type="checkbox" checked={p.value} onChange={(e) => p.onChange(e.target.checked)} />
    </label>
  );
}

export function Select<T extends string>(p: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <label className="row select">
      <span>{p.label}</span>
      <select value={p.value} onChange={(e) => p.onChange(e.target.value as T)}>
        {p.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Spinner() {
  return <span className="spinner" aria-label="lädt" />;
}

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [s, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    set((o) => ({ ...o, loading: true }));
    fn().then(
      (data) => alive && set({ data, loading: false }),
      (e: Error) => alive && set({ error: e.message, loading: false }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...s, reload: () => setN((x) => x + 1) };
}

export function fmtTime(sec: number) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
