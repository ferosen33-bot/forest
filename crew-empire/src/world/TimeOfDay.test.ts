import { describe, expect, it } from 'vitest';
import { TimeOfDay } from './TimeOfDay';

describe('TimeOfDay', () => {
  it('Mittags hell, nachts dunkel', () => {
    const noon = new TimeOfDay(12);
    const midnight = new TimeOfDay(0);
    expect(noon.night).toBe(0);
    expect(midnight.night).toBe(1);
    expect(noon.lightIntensity).toBeGreaterThan(midnight.lightIntensity);
  });

  it('Sonne geht im Osten auf und im Westen unter', () => {
    expect(new TimeOfDay(7).sunDir.x).toBeGreaterThan(0);
    expect(new TimeOfDay(17).sunDir.x).toBeLessThan(0);
  });

  it('Uhr läuft und springt nach 24 Uhr zurück', () => {
    const t = new TimeOfDay(23.9);
    t.speed = 1;
    t.update(0.2);
    expect(t.hours).toBeCloseTo(0.1);
    expect(t.clock).toBe('00:06');
  });
});
