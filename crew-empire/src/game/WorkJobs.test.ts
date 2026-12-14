import { describe, expect, it } from 'vitest';
import { BITE_WINDOW, PAY, WORK_DEFS, WORK_IDS, biteDelay, catchValue, freightPay, orderRoute, parcelPay, pickSpread, rollCatch, workLocked } from './WorkJobs';
import { ITEM_IDS, decodeOffer, encodeOffer } from './Items';

describe('Jobcenter', () => {
  it('schaltet Jobs nach Level frei', () => {
    expect(workLocked('parcel', 1)).toBeNull();
    expect(workLocked('fishing', 1)).toBeNull();
    expect(workLocked('shuttle', 1)).toBe('ab Level 2');
    expect(workLocked('shuttle', 2)).toBeNull();
    expect(workLocked('freight', 2)).toBe('ab Level 3');
    expect(workLocked('freight', 9)).toBeNull();
    for (const id of WORK_IDS) expect(WORK_DEFS[id].id).toBe(id);
  });

  it('ordnet die Route nach nächstem Nachbarn', () => {
    const pts = [{ x: 100, z: 0 }, { x: 10, z: 0 }, { x: 50, z: 0 }];
    expect(orderRoute({ x: 0, z: 0 }, pts)).toEqual([1, 2, 0]);
    expect(orderRoute({ x: 0, z: 0 }, [])).toEqual([]);
  });

  it('wählt Punkte im Umkreis mit Mindestabstand', () => {
    const pool = Array.from({ length: 40 }, (_, i) => ({ x: i * 10, z: 0 }));
    let seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const got = pickSpread(pool, { x: 0, z: 0 }, 5, 30, 300, 45, rnd);
    expect(got.length).toBeGreaterThanOrEqual(3);
    expect(got.length).toBeLessThanOrEqual(5);
    for (const p of got) expect(p.x >= 30 && p.x <= 300).toBe(true);
    for (const a of got) for (const b of got) if (a !== b) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(45);
  });

  it('bezahlt Fracht nach Strecke, Pünktlichkeit und Schaden', () => {
    const base = freightPay(400, false, 0);
    expect(base).toBe(Math.round(PAY.freightBase + 400 * PAY.freightPerM));
    expect(freightPay(400, true, 0)).toBe(Math.round(base * 1.25));
    expect(freightPay(400, false, 0.1)).toBeLessThan(base);
    // Schaden kostet höchstens 60 %
    expect(freightPay(400, false, 5)).toBe(Math.round(base * 0.4));
    // Überland: ab 600 m weniger pro Meter, aber immer mehr als in der Stadt
    const far = freightPay(1400, false, 0);
    expect(far).toBe(Math.round(PAY.freightBase + 600 * PAY.freightPerM + 800 * PAY.freightFarPerM));
    expect(far).toBeGreaterThan(freightPay(600, false, 0));
  });

  it('bezahlt Pakete mit Wegzuschlag (gedeckelt)', () => {
    expect(parcelPay(0)).toBe(PAY.parcel);
    expect(parcelPay(100)).toBe(Math.round(PAY.parcel + 100 * PAY.parcelPerM));
    expect(parcelPay(9999)).toBe(parcelPay(400));
  });

  it('Angeln: Fang, Wert, Wartezeit', () => {
    expect(rollCatch(0)).toBe('bigfish');
    expect(rollCatch(0.5)).toBe('fish');
    expect(rollCatch(0.95)).toBe('junk');
    expect(catchValue(2, 1)).toBe(2 * PAY.fish + PAY.bigfish);
    expect(biteDelay(0)).toBeGreaterThanOrEqual(3);
    expect(biteDelay(0.999)).toBeLessThan(9.01);
    expect(BITE_WINDOW).toBeGreaterThan(0.8);
  });

  it('neue Gegenstände passen ins Handelsformat', () => {
    expect(ITEM_IDS.length).toBeLessThanOrEqual(16);
    for (const id of ['rod', 'fish', 'bigfish'] as const) expect(decodeOffer(encodeOffer(id, 99))).toEqual({ id, price: 99 });
  });
});
