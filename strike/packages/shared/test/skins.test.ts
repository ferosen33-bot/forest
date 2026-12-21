import { describe, expect, it } from 'vitest';
import { MAX_SKINNED_WEAPONS, SKINS, SKIN_BY_ID, WEAPONS, sanitizeSkins } from '../src';

describe('Waffen-Skins', () => {
  it('eindeutige IDs, drei Farben, gültige Materialwerte', () => {
    expect(new Set(SKINS.map((s) => s.id)).size).toBe(SKINS.length);
    for (const s of SKINS) {
      expect(s.colors).toHaveLength(3);
      expect(s.rough).toBeGreaterThanOrEqual(0);
      expect(s.rough).toBeLessThanOrEqual(1);
      expect(s.metal).toBeGreaterThanOrEqual(0);
      expect(s.metal).toBeLessThanOrEqual(1);
      expect(SKIN_BY_ID[s.id]).toBe(s);
    }
  });

  it('sanitizeSkins verwirft Unsinn und begrenzt die Anzahl', () => {
    expect(sanitizeSkins(null)).toEqual({});
    expect(sanitizeSkins('ak')).toEqual({});
    expect(sanitizeSkins(['ak'])).toEqual({});
    expect(sanitizeSkins({ ak: 'tiger', frag: 'urban', claws: 'urban', xx: 'urban', m4: 5, awm: 'nope' })).toEqual({ ak: 'tiger' });
    const all = Object.fromEntries(WEAPONS.filter((w) => w.category !== 'grenade' && w.id !== 'claws').map((w) => [w.id, 'carbon']));
    expect(Object.keys(all).length).toBeGreaterThan(MAX_SKINNED_WEAPONS);
    expect(Object.keys(sanitizeSkins(all))).toHaveLength(MAX_SKINNED_WEAPONS);
  });
});
