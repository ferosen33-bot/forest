import { describe, expect, it } from 'vitest';
import { FIRST_WIN, levelOf, newShiftBook, readShiftBook, settleShift, SHIFT, SHIFT_FAME, TIERS, tierOpen, UPGRADES, type ShiftResult } from '../src';

const run = (o: Partial<ShiftResult> = {}): ShiftResult => ({
  win: false,
  wave: 4,
  tier: 0,
  time: 400,
  crew: [
    [1, 'Du', 0, 57, 9000, 1, 2, o.win ? 1 : 0],
    [2, 'Kollege', 1, 40, 7000, 0, 1, o.win ? 1 : 0],
  ],
  bosses: 0,
  storms: 0,
  tasks: 0,
  ...o,
});
const sum = (f: [string, number][]) => f.reduce((s, r) => s + r[1], 0);

describe('Schichtbuch', () => {
  it('eine verlorene Welle zählt nicht als überstanden, die Bestmarke steigt nur', () => {
    const a = settleShift(newShiftBook(), 0, run({ wave: 4 }), 1, []);
    expect([a.report.waves, a.report.best, a.report.record, a.book.best[0], a.book.runs, a.book.kills]).toEqual([3, 0, true, 3, 1, 57]);
    const b = settleShift(a.book, 0, run({ wave: 2 }), 1, []);
    expect([b.report.waves, b.report.record, b.book.best[0], b.book.runs]).toEqual([1, false, 3, 2]);
    const c = settleShift(b.book, 0, run({ wave: 1 }), 1, []);
    expect([c.report.waves, sum(c.report.fame)]).toEqual([0, SHIFT_FAME.play]);
  });

  it('die erste gewonnene Schicht öffnet die nächste Stufe und gibt Kistenmarken, die zweite nicht mehr', () => {
    expect(tierOpen(newShiftBook(), 1)).toBe(false);
    const a = settleShift(newShiftBook(), 0, run({ win: true, wave: SHIFT.waves, time: 900, bosses: 2 }), 1, []);
    expect([a.report.waves, a.report.unlocked, a.book.tier, a.book.fast[0]]).toEqual([SHIFT.waves, 1, 1, 900]);
    expect(a.report.tokens).toBe(FIRST_WIN[0] + a.report.after.level - a.report.before.level);
    expect([tierOpen(a.book, 1), tierOpen(a.book, 2)]).toEqual([true, false]);
    const b = settleShift(a.book, 0, run({ win: true, wave: SHIFT.waves, time: 800, bosses: 2 }), 1, []);
    expect([b.report.unlocked, b.report.faster, b.book.fast[0], b.book.wins[0]]).toEqual([undefined, 900, 800, 2]);
    const last = settleShift({ ...newShiftBook(), wins: TIERS.map(() => 1).fill(0, TIERS.length - 1), tier: TIERS.length - 1 }, 0, run({ win: true, wave: SHIFT.waves, tier: TIERS.length - 1 }), 1, []);
    expect([last.report.unlocked, last.book.tier]).toEqual([undefined, TIERS.length - 1]);
  });

  it('höhere Stufen und gewählte Stürme bringen mehr Ruf; wer nicht im Hubschrauber sitzt, bekommt nichts für die Rettung', () => {
    const at = (o: Partial<ShiftResult>) => sum(settleShift({ ...newShiftBook(), best: TIERS.map(() => SHIFT.waves) }, 0, run(o), 1, []).report.fame);
    expect(at({ tier: 2 })).toBeGreaterThan(at({ tier: 0 }));
    expect(at({ storms: 2 }) - at({})).toBe(2 * SHIFT_FAME.storm);
    const left = run({ win: true, wave: SHIFT.waves });
    left.crew[0][7] = 0;
    expect(at({ win: true, wave: SHIFT.waves }) - at({ ...left })).toBe(SHIFT_FAME.win);
  });

  it('neue Verbesserungen kommen einmal in die Sammlung', () => {
    const a = settleShift(newShiftBook(), 0, run(), 1, [[0, 2], [5, 1]]);
    expect(a.report.fresh).toEqual([UPGRADES[0].id, UPGRADES[5].id]);
    const b = settleShift(a.book, 0, run(), 1, [[0, 1], [6, 1]]);
    expect(b.report.fresh).toEqual([UPGRADES[6].id]);
    expect(b.book.seen).toHaveLength(3);
  });

  it('Stufenaufstieg beim Ruf gibt Marken', () => {
    const near = levelOf(0).of - 1;
    const r = settleShift(newShiftBook(), near, run(), 1, []).report;
    expect(r.after.level).toBeGreaterThan(r.before.level);
    expect(r.tokens).toBe(r.after.level - r.before.level);
  });

  it('kaputte oder fremde Speicherstände werden ersetzt', () => {
    const fresh = newShiftBook();
    for (const bad of [null, 'x', { v: 2 }, []]) expect(readShiftBook(bad)).toEqual(fresh);
    const r = readShiftBook({ v: 1, tier: 4, best: [99, -3, 'a'], wins: [1], fast: [NaN], runs: 3.7, kills: Infinity, seen: ['gibtsnicht', UPGRADES[3].id, 7] });
    expect(r).toEqual({ ...fresh, best: [SHIFT.waves, 0, 0, 0, 0], wins: [1, 0, 0, 0, 0], runs: 3, seen: [UPGRADES[3].id], tier: 0 });
    expect(readShiftBook(JSON.parse(JSON.stringify(r)))).toEqual(r);
  });
});
