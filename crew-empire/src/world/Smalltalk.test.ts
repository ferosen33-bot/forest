import { describe, expect, it } from 'vitest';
import { chatLine } from './Smalltalk';
import { hangChance, hangHash } from '../game/Hangouts';

describe('Gespräche und feste Belegung', () => {
  it('liefert je Ort und Rolle einen Satz, gleich bei gleichem Zufallswert', () => {
    const a = chatLine('cafe', 'staff', 9, 'Kim', 42);
    expect(a.length).toBeGreaterThan(5);
    expect(chatLine('cafe', 'staff', 9, 'Kim', 42)).toBe(a);
    const seen = new Set<string>();
    for (let s = 0; s < 40; s++) seen.add(chatLine('bar', 'guest', 21, '', s));
    expect(seen.size).toBeGreaterThan(5);
  });

  it('Bank- und Tischplätze: gleiche Stunde = gleiche Belegung, nachts weniger', () => {
    expect(hangHash(12, 7)).toBe(hangHash(12, 7));
    expect(hangHash(12, 7)).not.toBe(hangHash(12, 8));
    for (const k of ['bench', 'cafe', 'wait', 'chat'] as const) expect(hangChance(k, 3)).toBeLessThan(hangChance(k, 13));
  });
});
