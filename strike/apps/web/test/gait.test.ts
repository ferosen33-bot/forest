import { beforeAll, describe, expect, it } from 'vitest';
import { figure, loadFigures } from './figure';

beforeAll(loadFigures, 30000);

/** Zwei Sekunden Laufen: Höhe des tieferen Fußes, Rutschen des Standfußes, Schritte je Sekunde */
function gait(speed: number) {
  const f = figure('ak', { vz: -speed });
  let low = 0,
    slide = 0,
    n = 0,
    steps = 0,
    down = '',
    lastZ: Record<string, number> = {};
  f.run(1);
  f.run(2, () => {
    const sole = (s: string) => Math.min(f.at(`ball_${s}`).y, f.at(`ball_leaf_${s}`).y, f.at(`foot_${s}`).y - 0.07);
    const h = { l: sole('l'), r: sole('r') };
    low = Math.max(low, Math.min(h.l, h.r));
    for (const s of ['l', 'r'] as const) {
      const z = f.at(`ball_${s}`).z;
      if (h[s] < 0.03) {
        if (down !== s) {
          down = s;
          steps++;
        } else if (lastZ[s] !== undefined) {
          // Körper läuft nach −z, der Standfuß bleibt dahinter zurück (+z): die Summe ist sein Tempo über dem Boden
          slide += Math.abs((z - lastZ[s]) * 60 - speed);
          n++;
        }
      }
      lastZ[s] = z;
    }
  });
  return { low, slide: slide / n, steps: steps / 2 };
}

describe('Laufen', () => {
  it.each([5.4, 4, 2.8])('mit %s m/s: Füße bodennah, kein Gleiten, keine Zeitlupe', (speed) => {
    const g = gait(speed);
    expect(g.low, 'tieferer Fuß in der Luft').toBeLessThan(0.1); // in der Aufnahme bis 0,30 m
    expect(g.slide / speed, 'Standfuß rutscht').toBeLessThan(0.25);
    expect(g.steps, 'Schritte je Sekunde').toBeGreaterThanOrEqual(2);
    expect(g.steps).toBeLessThan(3.6);
  });
});
