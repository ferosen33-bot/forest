import { describe, expect, it } from 'vitest';
import { JOBS, JOB_SLOTS, LOOT_TIERS, NIGHTS, TOOLS, TREASURE, fameStep, jobGoal, jobStep, jobText, levelGift, levelOf, newBook, nightStats, readBook, settleNight, shelfFull, swapJob, tallyOf, toolsAt, type CurfewResult, type NightBook } from '../src';

const dice = (seed = 1) => {
  let s = seed;
  return (n: number) => (s = (s * 48271) % 2147483647) % n;
};
const result = (items: number[], o: Partial<CurfewResult> = {}): CurfewResult => {
  const v = items.reduce((s, i) => s + TREASURE[i].value, 0);
  return { win: 0, night: 0, squads: [[v, 0, 1], [40, 0, 1], [0, 0, 0], [0, 0, 0]], players: [[7, 0, v, 0, 1, items]], ...o };
};

describe('Sperrstunde: Buch der Nächte', () => {
  it('Aufträge: jede Schwierigkeit hat genug Auswahl, jeder Text nennt sein Ziel', () => {
    for (const grade of [1, 2, 3] as const) {
      const list = JOBS.filter((j) => j.goal[grade - 1] > 0);
      expect(list.length).toBeGreaterThan(JOB_SLOTS + 4 + 3);
      for (const j of list) {
        const t = jobText({ id: j.id, grade });
        expect(t.length, `${j.id} ${grade}`).toBeGreaterThan(8);
        expect(t, j.id).not.toContain('#');
        if (jobGoal({ id: j.id, grade }) > 1) expect(t, j.id).toContain(String(jobGoal({ id: j.id, grade })));
      }
    }
  });

  it('Aufträge zählen über Nächte, „in einer Nacht“ zählt nur die beste', () => {
    const t = tallyOf({ ...nightStats(), crates: 3, chain: 3 });
    expect(jobStep({ id: 'crates', grade: 2, got: 2 }, t)).toBe(5);
    expect(jobStep({ id: 'crates', grade: 1, got: 2 }, t)).toBe(4); // nie über das Ziel
    expect(jobStep({ id: 'chain', grade: 2, got: 2 }, t)).toBe(3);
  });

  it('Stufen: Fortschritt passt, Werkzeuge kommen zu ihrer Zeit', () => {
    expect(levelOf(0)).toEqual({ level: 1, at: 0, of: fameStep(1) });
    expect(levelOf(fameStep(1))).toEqual({ level: 2, at: 0, of: fameStep(2) });
    let last = 0;
    for (let f = 0; f < 20000; f += 37) {
      const l = levelOf(f);
      expect(l.at).toBeLessThan(l.of);
      expect(l.level).toBeGreaterThanOrEqual(last);
      last = l.level;
    }
    expect(toolsAt(1)).toEqual([0, 1]);
    for (const [i, t] of TOOLS.entries()) {
      expect(toolsAt(t.level)).toContain(i);
      if (t.level > 1) {
        expect(toolsAt(t.level - 1)).not.toContain(i);
        expect(levelGift(t.level)).toContain(t.name);
      }
    }
  });

  it('rechnet eine Nacht ab: Ruf, Vitrine, Aufträge, nächste Nacht', () => {
    const b = newBook(dice());
    const stats = { ...nightStats(), crates: 5 };
    const { book, report } = settleNight(b, result([1, 15, 1]), 7, stats, dice(3));
    expect(report.items.at(-1)).toBe(15); // das Beste zuletzt
    expect(report.fresh.sort()).toEqual([1, 15]);
    expect(book.found[1]).toBe(2);
    expect(book.fame).toBe(report.fame.reduce((s, f) => s + f[1], 0));
    expect(report.fame.map((f) => f[0]).join()).toMatch(/Letzter Zug.*Sieg.*Beute.*Auftrag: Öffne 4 Lagerkisten/);
    expect(report.short).toBe(0);
    expect(report.record).toBe(true);
    expect(report.after).toEqual(levelOf(book.fame));
    expect(report.tokens).toBe(report.after.level - 1);
    expect(book).toMatchObject({ nights: 1, wins: 1, seats: 1, best: report.haul });
    expect(book.jobs).toHaveLength(JOB_SLOTS);
    expect(new Set(book.jobs.map((j) => j.id)).size).toBe(JOB_SLOTS);
    expect(book.jobs.map((j) => j.id)).not.toContain('crates');
    // das alte Buch bleibt unberührt
    expect(b.found[1]).toBe(0);
  });

  it('nennt nach einer Niederlage den echten Abstand', () => {
    const r = result([0], { win: 2, squads: [[20, 5, 1], [30, 0, 1], [90, 10, 2], [0, 0, 0]] });
    expect(settleNight(newBook(dice()), r, 7, nightStats(), dice()).report.short).toBe(75);
    // wer nicht mitgespielt hat, bekommt keinen Abstand genannt
    expect(settleNight(newBook(dice()), r, 99, nightStats(), dice()).report.short).toBe(0);
  });

  it('volle Regale zahlen genau einmal', () => {
    const b: NightBook = newBook(dice());
    const [first, ...rest] = LOOT_TIERS[3];
    for (const i of rest) b.found[i] = 1;
    expect(shelfFull(b.found, 3)).toBe(false);
    const one = settleNight(b, result([first]), 7, nightStats(), dice());
    expect(one.report.shelves).toEqual([3]);
    const two = settleNight(one.book, result([first]), 7, nightStats(), dice());
    expect(two.report.shelves).toEqual([]);
  });

  it('100 Nächte am Stück: Aufträge bleiben gültig, jede Lage kommt, keine zweimal hintereinander', () => {
    let b = newBook(dice(9));
    const d = dice(77),
      nights = new Set<number>();
    for (let n = 0; n < 100; n++) {
      const stats = { ...nightStats(), crates: 3, safes: 2, perfect: 6, chain: 2, zombies: 7, tools: 2, sent: 1, tips: 1, catches: 1, drops: 1 };
      const night = b.next;
      const r = settleNight(b, result([n % 25, (n * 7) % 24], { night, win: n % 3 ? 1 : 0 }), 7, stats, d);
      expect(r.book.next).not.toBe(night);
      b = r.book;
      nights.add(b.next);
      expect(new Set(b.jobs.map((j) => j.id)).size).toBe(JOB_SLOTS);
      for (const j of b.jobs) expect(j.got).toBeLessThan(jobGoal(j));
      expect(readBook(JSON.parse(JSON.stringify(b)), d)).toEqual(b);
    }
    expect(nights.size).toBe(NIGHTS.length - 1);
    expect(levelOf(b.fame).level).toBeGreaterThan(20);
  });

  it('Tauschen geht einmal je Nacht und bringt nicht denselben Auftrag zurück', () => {
    const b = newBook(dice(5));
    const c = swapJob(b, 1, dice(8));
    expect(c.jobs[1].id).not.toBe(b.jobs[1].id);
    expect(c.jobs[0]).toBe(b.jobs[0]);
    expect(swapJob(c, 0, dice(8))).toBe(c);
  });

  it('kaputte oder gefälschte Speicherstände ergeben immer ein gültiges Buch', () => {
    const bad: unknown[] = [null, 3, 'x', [], {}, { v: 1 }, { v: 1, fame: -5, jobs: 'a', found: { 0: 1 }, next: 99, tool: 3 }, { v: 1, fame: 1e99, jobs: [{ id: 'crates', grade: 9 }, { id: 'toString', grade: 1 }, null, { id: 'guard', grade: 1 }], past: ['x', 1], found: [NaN, '4', 2.7] }];
    for (const raw of bad) {
      const b = readBook(raw, dice());
      expect(b.jobs).toHaveLength(JOB_SLOTS);
      expect(b.found).toHaveLength(TREASURE.length);
      expect(b.found.every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
      expect(NIGHTS[b.next]).toBeDefined();
      expect(toolsAt(levelOf(b.fame).level)).toContain(b.tool);
      for (const j of b.jobs) expect(jobGoal(j)).toBeGreaterThan(0);
    }
  });
});
