import type { WeaponDef } from '@strike/shared';

/** Letzte Salve auf dem Übungsplatz: wo die Schüsse gegenüber dem ersten lagen und wie gut man das Muster gehalten hat */
export interface SprayState {
  id: string;
  /** Lage jedes Schusses gegenüber dem ersten (Grad): rechts, hoch */
  pts: [number, number][];
  /** Dasselbe, wenn man die Maus nicht bewegt hätte */
  free: [number, number][];
  /** So viel des Rückstoßes hat man ausgeglichen (0…100) */
  held: number;
  best: number;
  /** genug Schüsse für eine Wertung */
  rated: boolean;
}

const KEY = 'strike.muster.v1';
const DEG = Math.PI / 180;
/** Pause (s), nach der eine neue Salve beginnt, zusätzlich zum Schussabstand */
const GAP = 0.3;

const turn = (a: number) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;
/** Ab so vielen Schuss zählt eine Salve */
export const enough = (def: WeaponDef) => Math.min(10, Math.max(4, Math.ceil(def.magSize * 0.4)));

/** Anteil des Rückstoßes, den die Maus ausgeglichen hat: 100 = alle Treffer auf einem Punkt, 0 = Maus nicht bewegt */
export function heldOf(pts: readonly (readonly [number, number])[], free: readonly (readonly [number, number])[]): number {
  const sum = (l: readonly (readonly [number, number])[]) => l.reduce((a, [x, y]) => a + Math.hypot(x, y), 0);
  const f = sum(free);
  return f > 0 ? Math.round(100 * Math.max(0, 1 - sum(pts) / f)) : 0;
}

export class SprayBook {
  state: SprayState | null = null;
  private best: Record<string, number>;
  private from: [number, number] = [0, 0];
  private last = -9;

  constructor(private store: Pick<Storage, 'getItem' | 'setItem'> | null = null) {
    this.best = {};
    try {
      const v = JSON.parse(store?.getItem(KEY) ?? '{}') as Record<string, unknown>;
      for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && n >= 0 && n <= 100) this.best[k] = n;
    } catch {
      /* beschädigt: von vorn */
    }
  }

  /** `yaw`, `pitch` = Richtung des Schusses mit Rückstoß, ohne Streuung (rad); `now` in Sekunden */
  shot(def: WeaponDef, yaw: number, pitch: number, now: number): SprayState | null {
    if (def.pattern.length < 2) return (this.state = null);
    const S = this.state,
      fresh = !S || S.id !== def.id || now - this.last > def.fireInterval + GAP || S.pts.length >= def.pattern.length;
    this.last = now;
    if (fresh) {
      this.from = [yaw, pitch];
      return (this.state = { id: def.id, pts: [[0, 0]], free: [[0, 0]], held: 0, best: this.best[def.id] ?? 0, rated: false });
    }
    const n = S.pts.length,
      [a, b] = def.pattern[n - 1],
      f = S.free[n - 1];
    const pts: SprayState['pts'] = [...S.pts, [-turn(yaw - this.from[0]) / DEG, (pitch - this.from[1]) / DEG]],
      free: SprayState['free'] = [...S.free, [f[0] + a, f[1] + b]];
    const held = heldOf(pts, free),
      rated = pts.length >= enough(def);
    if (rated && held > (this.best[def.id] ?? 0)) {
      this.best[def.id] = held;
      try {
        this.store?.setItem(KEY, JSON.stringify(this.best));
      } catch {
        /* Speicher voll oder gesperrt */
      }
    }
    return (this.state = { id: def.id, pts, free, held, best: this.best[def.id] ?? 0, rated });
  }
}
