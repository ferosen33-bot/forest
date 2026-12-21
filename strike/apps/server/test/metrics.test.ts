import { describe, expect, it } from 'vitest';
import { TickMetrics } from '../src/metrics';

describe('Tick-Metriken', () => {
  it('berechnet Mittel, Perzentile, Maximum und Budget-Überschreitungen je Raum', () => {
    const m = new TickMetrics();
    for (let i = 1; i <= 100; i++) m.record('r1', 'zombie', 'ze_outbreak', i === 100 ? 20 : 1);
    m.record('r2', 'competitive', 'neon', 2);
    m.setPlayers('r1', 24, 3);
    const s = m.snapshot();
    const r1 = s.find((r) => r.roomId === 'r1')!;
    expect(r1.ticks).toBe(100);
    expect(r1.p50Ms).toBe(1);
    expect(r1.maxMs).toBe(20);
    expect(r1.overBudget).toBe(1);
    expect(r1.avgMs).toBeCloseTo(1.19, 2);
    expect(r1.humans).toBe(24);
    expect(s.find((r) => r.roomId === 'r2')!.ticks).toBe(1);
  });

  it('Reset und Entfernen', () => {
    const m = new TickMetrics();
    m.record('r1', 'zombie', 'ze_outbreak', 30);
    m.reset();
    m.record('r1', 'zombie', 'ze_outbreak', 1);
    expect(m.snapshot()[0]).toMatchObject({ ticks: 1, maxMs: 1, overBudget: 0 });
    m.drop('r1');
    expect(m.snapshot()).toEqual([]);
  });
});
