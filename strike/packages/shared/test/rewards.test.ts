import { describe, expect, it } from 'vitest';
import { addToCareer, EMBLEM_FRAMES, emptyCareer, newUnlocks, onlineOnly, ownedFrame, ownedSkins, RANKS, REWARD_BY_ID, REWARDS, SKIN_BY_ID, SKINS, unlocked, unlockedIds } from '../src';

describe('Freischaltungen', () => {
  it('jede Belohnung gibt es wirklich, jeder Rahmen hat ein Ziel, acht Skins sind frei', () => {
    expect(new Set(REWARDS.map((r) => r.id)).size).toBe(REWARDS.length);
    for (const r of REWARDS) {
      if (r.kind === 'skin') expect(SKIN_BY_ID[r.id]).toBeDefined();
      else expect(EMBLEM_FRAMES.some((f) => f.id === r.id)).toBe(true);
      expect(r.goal.length).toBeGreaterThan(5);
      expect(unlocked(r.id, emptyCareer())).toBe(false);
    }
    for (const f of EMBLEM_FRAMES) expect(REWARD_BY_ID[f.id]).toBeDefined();
    expect(SKINS.filter((s) => unlocked(s.id, emptyCareer())).length).toBe(8);
  });

  it('Ränge schalten der Reihe nach frei; die Texte nennen den richtigen Rang', () => {
    const at = (peak: number) => unlockedIds({ ...emptyCareer(), peak });
    expect(at(2)).toEqual([]);
    expect(at(3)).toEqual(['r_operator']);
    expect(at(14)).toEqual(['r_operator', 'r_vanguard', 'r_spectre', 'r_apex']);
    for (const r of REWARDS.filter((x) => x.stat === 'peak')) expect(r.goal).toContain(RANKS[r.need].name);
  });

  it('Match verrechnen: Zähler, neue Freischaltungen genau einmal; Ränge gibt es offline nie', () => {
    let c = emptyCareer();
    const got: string[] = [];
    for (let i = 0; i < 40; i++) {
      const next = addToCareer(c, { mode: i % 2 ? 'zombie' : 'casual', won: true, kills: 15, hs: 5, mvps: 1 });
      got.push(...newUnlocks(c, next));
      c = next;
    }
    expect(c).toMatchObject({ matches: 40, wins: 40, zeWins: 20, kills: 600, hs: 200, mvps: 40, peak: -1, seasons: 0 });
    expect(new Set(got).size).toBe(got.length);
    // Stufen, Personen und Meisterschliff kommen aus der Akte (dossier.test.ts)
    expect([...got].sort()).toEqual(REWARDS.filter((r) => !onlineOnly(r) && !['level', 'bond', 'gun'].includes(r.stat)).map((r) => r.id).sort());
    expect(addToCareer(c, { mode: 'zombie', won: false, kills: 0, hs: 0, mvps: 0 }).zeWins).toBe(20);
  });

  it('Auswahl wird auf Freigeschaltetes beschränkt', () => {
    const c = { ...emptyCareer(), hs: 150 };
    expect(ownedSkins({ ak: 'gold', m4: 'r_apex', awm: 'tiger' }, c)).toEqual({ ak: 'gold', awm: 'tiger' });
    expect(ownedFrame('f_steel', c)).toBeUndefined();
    expect(ownedFrame('f_steel', { ...c, matches: 10 })).toBe('f_steel');
    for (const x of [null, 5, 'constructor', '__proto__', 'gold', {}]) expect(ownedFrame(x, c)).toBeUndefined();
  });
});
