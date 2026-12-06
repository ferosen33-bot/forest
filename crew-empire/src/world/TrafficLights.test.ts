import { describe, expect, it } from 'vitest';
import { axisOf, lightAt, SIGNAL_CYCLE, walkAt } from './TrafficLights';

describe('Ampelphasen', () => {
  it('nie beide Achsen gleichzeitig grün oder gelb', () => {
    for (let t = 0; t < SIGNAL_CYCLE * 2; t += 0.25) {
      const x = lightAt(0, t), z = lightAt(1, t);
      expect(x !== 'red' && z !== 'red').toBe(false);
    }
  });
  it('jede Achse bekommt Grün, Gelb und eine Alles-Rot-Pause', () => {
    const seen = new Set<string>();
    for (let t = 0; t < SIGNAL_CYCLE; t += 0.5) seen.add(`${lightAt(0, t)}-${lightAt(1, t)}`);
    expect(seen.has('green-red')).toBe(true);
    expect(seen.has('red-green')).toBe(true);
    expect(seen.has('yellow-red')).toBe(true);
    expect(seen.has('red-red')).toBe(true);
  });
  it('Fußgänger gehen nur, wenn der parallele Verkehr grün hat', () => {
    for (let t = 0; t < SIGNAL_CYCLE; t += 0.25) {
      for (const a of [0, 1] as const) if (walkAt(a, t) === 'walk') expect(lightAt(a, t)).toBe('green');
    }
  });
  it('Achsen der Fahrtrichtungen', () => {
    expect([axisOf(0), axisOf(1), axisOf(2), axisOf(3)]).toEqual([0, 1, 0, 1]);
  });
});
