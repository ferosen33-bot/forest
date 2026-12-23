import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { patientTimeout } from '../src/net/patience';

describe('Zeitüberschreitung ohne Stillstand der Seite', () => {
  beforeEach(() => void vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] }));
  afterEach(() => void vi.useRealTimers());

  it('löst nach der eingestellten Zeit genau einmal aus', () => {
    const f = vi.fn();
    patientTimeout(3000, f);
    vi.advanceTimersByTime(2800);
    expect(f).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(f).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10000);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('zählt eine blockierte Seite nicht als Wartezeit auf den Server', () => {
    const f = vi.fn();
    let now = 0;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => now);
    patientTimeout(3000, f);
    const tick = (ms: number) => {
      now += ms;
      vi.advanceTimersByTime(200);
    };
    tick(200);
    tick(9000); // 9 s Stillstand
    expect(f).not.toHaveBeenCalled();
    for (let i = 0; i < 20 && !f.mock.calls.length; i++) tick(200);
    expect(f).toHaveBeenCalledTimes(1);
    expect(now).toBeGreaterThan(11500);
    spy.mockRestore();
  });

  it('Aufräumen verhindert das Auslösen', () => {
    const f = vi.fn();
    patientTimeout(1000, f)();
    vi.advanceTimersByTime(5000);
    expect(f).not.toHaveBeenCalled();
  });
});
