import { describe, expect, it } from 'vitest';
import { MAX_WAIT, mayGo, type StopSituation } from './StopRules';

const base: StopSituation = { allWay: true, arrived: 10, id: 5, queue: [], occupied: false, priorityEtas: [], now: 12 };

describe('Vorfahrt am Stoppschild', () => {
  it('erst nach dem vollen Halt', () => {
    expect(mayGo({ ...base, now: 10.5 })).toBe(false);
    expect(mayGo(base)).toBe(true);
  });
  it('Allweg-Stopp: wer zuerst da war, fährt zuerst', () => {
    expect(mayGo({ ...base, queue: [{ arrived: 9, id: 9 }] })).toBe(false);
    expect(mayGo({ ...base, queue: [{ arrived: 11, id: 1 }] })).toBe(true);
    // Gleichstand: kleinere Kennung
    expect(mayGo({ ...base, queue: [{ arrived: 10, id: 2 }] })).toBe(false);
    expect(mayGo({ ...base, queue: [{ arrived: 10, id: 8 }] })).toBe(true);
  });
  it('nie auf eine besetzte Kreuzung', () => {
    expect(mayGo({ ...base, occupied: true })).toBe(false);
    expect(mayGo({ ...base, occupied: true, now: 10 + MAX_WAIT + 1 })).toBe(false);
  });
  it('Einmündung: Vorfahrtsstraße abwarten', () => {
    const t = { ...base, allWay: false };
    expect(mayGo({ ...t, priorityEtas: [2] })).toBe(false);
    expect(mayGo({ ...t, priorityEtas: [6] })).toBe(true);
    // wartende Autos an anderen Stoppschildern spielen dort keine Rolle
    expect(mayGo({ ...t, queue: [{ arrived: 1, id: 1 }] })).toBe(true);
  });
  it('gegen Verklemmen: nach langer Wartezeit trotzdem', () => {
    expect(mayGo({ ...base, queue: [{ arrived: 1, id: 1 }], now: 10 + MAX_WAIT + 1 })).toBe(true);
  });
});
