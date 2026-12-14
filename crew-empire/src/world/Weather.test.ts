import { describe, expect, it } from 'vitest';
import { BLOCK, forced, kindOf, lightningIn, weatherAt } from './Weather';
import { fireworksOn } from './Fireworks';

describe('Wetter', () => {
  it('ist für dieselbe Zeit immer gleich (alle Spieler sehen dasselbe)', () => {
    for (const t of [3.2, 100.7, 5000.1, 123456.9]) expect(weatherAt(t)).toEqual(weatherAt(t));
  });

  it('Nebel gibt es nur am frühen Morgen', () => {
    for (let b = 0; b < 4000; b++) {
      if (kindOf(b) !== 'fog') continue;
      const hour = (b * BLOCK) % 24;
      expect(hour >= 2 && hour < 9).toBe(true);
    }
  });

  it('meist schönes Wetter, aber alle Arten kommen vor', () => {
    const n: Record<string, number> = {};
    for (let b = 0; b < 6000; b++) n[kindOf(b)] = (n[kindOf(b)] ?? 0) + 1;
    expect(n.clear / 6000).toBeGreaterThan(0.35);
    for (const k of ['cloudy', 'rain', 'storm', 'fog']) expect(n[k]).toBeGreaterThan(0);
  });

  it('Werte bleiben in 0..1 und die Straße bleibt nach Regen eine Weile nass', () => {
    let rainBlock = -1;
    for (let b = 10; b < 2000 && rainBlock < 0; b++) if (kindOf(b) === 'rain' && kindOf(b + 1) === 'clear') rainBlock = b;
    expect(rainBlock).toBeGreaterThan(0);
    const after = weatherAt((rainBlock + 1) * BLOCK + 1);
    expect(after.rain).toBe(0);
    expect(after.wet).toBeGreaterThan(0.2);
    for (let t = 0; t < 300; t += 0.37) {
      const w = weatherAt(t);
      for (const v of [w.cloud, w.rain, w.storm, w.fog, w.wet]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    }
  });

  it('Blitze nur bei Gewitter', () => {
    for (let s = 0; s < 500; s++) expect(lightningIn(s, 0)).toBe(-1);
    let hits = 0;
    for (let s = 0; s < 500; s++) if (lightningIn(s, 1) >= 0) hits++;
    expect(hits).toBeGreaterThan(80);
    expect(forced('storm').storm).toBe(1);
  });

  it('Feuerwerk um 21 Uhr und um Mitternacht, nicht im Regen', () => {
    expect(fireworksOn(21.5, 0)).toBe(true);
    expect(fireworksOn(0.2, 0)).toBe(true);
    expect(fireworksOn(21.5, 0.6)).toBe(false);
    expect(fireworksOn(14, 0)).toBe(false);
  });
});
