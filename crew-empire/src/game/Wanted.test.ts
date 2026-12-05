import { describe, expect, it } from 'vitest';
import { WantedLevel } from './Wanted';

describe('WantedLevel', () => {
  it('jedes Verbrechen gibt mindestens einen Stern, maximal fünf', () => {
    const w = new WantedLevel();
    w.add(0.3);
    expect(w.stars).toBe(1);
    for (let i = 0; i < 20; i++) w.add(1);
    expect(w.stars).toBe(5);
  });

  it('Sterne verfallen nur außer Sicht', () => {
    const w = new WantedLevel();
    w.add(2);
    expect(w.update(100, true)).toBe(false);
    expect(w.stars).toBe(2);
    let escaped = false;
    for (let t = 0; t < w.escapeTime + 1; t += 0.5) escaped = w.update(0.5, false) || escaped;
    expect(escaped).toBe(true);
    expect(w.stars).toBe(0);
  });
});
