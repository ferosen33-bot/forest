import { describe, expect, it } from 'vitest';
import { CoverPace } from '../src/game/render/coverPace';

/** Spielt `ms` Ladezeit durch: gezeichnete Bilder dauern `cost`, ausgelassene `idle`. Liefert Bilder und Zeichenzeit */
function run(cost: number, idle: number, ms: number) {
  const p = new CoverPace();
  let now = 1000,
    last = idle,
    drawn = 0,
    busy = 0,
    gap = 0,
    longest = 0;
  while (now < 1000 + ms) {
    const draw = p.next(now, last);
    last = draw ? cost : idle;
    if (draw) (drawn++, (busy += cost), (gap = 0));
    else longest = Math.max(longest, (gap += idle));
    now += last;
  }
  return { drawn, share: busy / ms, longest };
}

describe('Zeichentakt hinter dem Ladebild', () => {
  it('langsame Bilder lassen dem Laden rund drei Viertel der Zeit', () => {
    for (const cost of [40, 300, 1200]) {
      const r = run(cost, 7, 60_000);
      expect(r.share, `${cost} ms`).toBeLessThan(0.3);
      expect(r.drawn, `${cost} ms`).toBeGreaterThan(5);
    }
  });
  it('es wird weiter gezeichnet, damit Shader schon beim Laden entstehen – nie länger als 4 s Pause', () => {
    expect(run(9000, 7, 120_000).longest).toBeLessThan(4100);
    expect(run(7, 7, 10_000).drawn).toBeGreaterThan(200);
  });
  it('das erste Bild nach einem neuen Ladebeginn kommt sofort', () => {
    const p = new CoverPace();
    expect(p.next(100, 16)).toBe(true);
    expect(p.next(1100, 1000)).toBe(false);
    p.reset();
    expect(p.next(1110, 10)).toBe(true);
  });
});
