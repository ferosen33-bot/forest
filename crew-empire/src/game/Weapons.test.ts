import { describe, expect, it } from 'vitest';
import {
  addAmmo, cleanArsenal, falloff, hitChance, newArsenal, nextWeapon, pelletHits, pickTarget,
  SHOP_WEAPONS, WEAPON_IDS, WEAPONS, weaponByIndex, weaponLocked,
} from './Weapons';

describe('Waffen', () => {
  it('schaltet Waffen nach Level frei, stärkere später', () => {
    expect(weaponLocked('bat', 1)).toBe(true);
    expect(weaponLocked('bat', 2)).toBe(false);
    expect(weaponLocked('pistol', 3)).toBe(true);
    expect(weaponLocked('rifle', 13)).toBe(true);
    expect(weaponLocked('rifle', 14)).toBe(false);
    const levels = SHOP_WEAPONS.map((id) => WEAPONS[id].level);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
    const prices = SHOP_WEAPONS.map((id) => WEAPONS[id].price);
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);
  });

  it('Netz-Nummern sind stabil und Unsinn wird zu Fäusten', () => {
    expect(WEAPON_IDS[0]).toBe('fists');
    expect(weaponByIndex(2)).toBe('pistol');
    expect(weaponByIndex(99)).toBe('fists');
    expect(weaponByIndex(1.5)).toBe('fists');
    expect(weaponByIndex('3')).toBe('fists');
  });

  it('Schaden fällt mit der Entfernung, Trefferchance auch', () => {
    expect(falloff(5, 30)).toBe(1);
    expect(falloff(30, 30)).toBe(0.5);
    expect(falloff(22.5, 30)).toBeCloseTo(0.75);
    const p = WEAPONS.pistol;
    expect(hitChance(p, 3, false)).toBeGreaterThan(hitChance(p, 25, false));
    expect(hitChance(p, 3, true)).toBeLessThan(hitChance(p, 3, false));
    expect(hitChance(p, 999, true)).toBeGreaterThanOrEqual(0.15);
  });

  it('Schrot trifft nah mit fast allen Kugeln', () => {
    const s = WEAPONS.shotgun;
    const always = () => 0;
    const never = () => 0.99;
    expect(pelletHits(s, 2, always)).toBe(s.pellets);
    expect(pelletHits(s, 2, never)).toBe(s.pellets);
    expect(pelletHits(s, 14, never)).toBe(0);
  });

  it('Zielhilfe nimmt das Ziel im Kegel, nicht das hinter dem Schützen', () => {
    const o = { x: 0, z: 0 };
    const cands = [{ x: 0, z: -5 }, { x: 1, z: 12 }, { x: 8, z: 3 }, { x: 0, z: 60 }];
    expect(pickTarget(o, { x: 0, z: 1 }, cands, 30, 0.35)).toBe(1);
    expect(pickTarget(o, { x: 1, z: 0 }, cands, 30, 0.5)).toBe(2);
    expect(pickTarget(o, { x: 0, z: 1 }, [{ x: 0, z: 60 }], 30, 0.35)).toBe(-1);
    // direkt daneben zählt immer
    expect(pickTarget(o, { x: 0, z: 1 }, [{ x: -1.2, z: 0 }], 30, 0.2)).toBe(0);
  });

  it('Arsenal: prüfen, Munition begrenzen, durchschalten', () => {
    const a = cleanArsenal({ owned: ['pistol', 'pistol', 'laser', 'fists', 'smg'], ammo: { pistol: 9999, smg: -3, rifle: 50 }, equipped: 'rifle' });
    expect(a.owned).toEqual(['pistol', 'smg']);
    expect(a.ammo).toEqual({ pistol: WEAPONS.pistol.maxAmmo });
    expect(a.equipped).toBe('fists');
    expect(cleanArsenal(null)).toEqual(newArsenal());
    expect(addAmmo(a, 'smg', 60)).toBe(60);
    expect(addAmmo(a, 'pistol', 24)).toBe(0);
    expect(nextWeapon(a)).toBe('pistol');
    a.equipped = 'pistol';
    expect(nextWeapon(a)).toBe('smg');
    a.equipped = 'smg';
    expect(nextWeapon(a)).toBe('fists');
  });
});
