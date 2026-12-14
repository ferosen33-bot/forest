import { describe, expect, it } from 'vitest';
import {
  addAmmo, allowedHits, canDriveBy, cleanArsenal, decodeHits, encodeHits, falloff, hitChance, newArsenal, nextWeapon, pelletHits, pickTarget, refillShots, SHOT_BURST, shotDamage,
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

describe('Treffermeldung (Schaden rechnet der Getroffene)', () => {
  it('kodiert Treffer und Kopftreffer verlustfrei und begrenzt', () => {
    expect(decodeHits(encodeHits(3, 1))).toEqual({ hits: 3, heads: 1 });
    expect(decodeHits(encodeHits(200, 500))).toEqual({ hits: 63, heads: 63 });
    expect(decodeHits(encodeHits(2, 9))).toEqual({ hits: 2, heads: 2 });
    expect(encodeHits(63, 63)).toBe(4095);
    expect(decodeHits(-5)).toEqual({ hits: 0, heads: 0 });
  });
  it('rechnet den Schaden aus der eigenen Tabelle, Kopftreffer doppelt', () => {
    expect(shotDamage('pistol', 1, 0, 5)).toBe(18);
    expect(shotDamage('pistol', 1, 1, 5)).toBe(36);
    expect(shotDamage('pistol', 1, 0, 30)).toBe(9);
    expect(shotDamage('pistol', 1, 0, 40)).toBe(0);
    expect(shotDamage('fists', 5, 0, 1)).toBe(0);
    expect(shotDamage('shotgun', 7, 0, 3)).toBe(56);
  });
  it('glaubt nicht mehr Treffer als abgefeuert und als die Feuerrate hergibt', () => {
    expect(allowedHits('pistol', 0, 3)).toBe(0);
    expect(allowedHits('pistol', 1, 3)).toBe(1);
    expect(allowedHits('pistol', 10, 3)).toBe(3);
    expect(allowedHits('pistol', 10, 0.9)).toBe(0);
    expect(allowedHits('shotgun', 1, 1)).toBe(7);
    // Guthaben füllt sich mit der Feuerrate, höchstens SHOT_BURST
    expect(refillShots('pistol', 0, 0.35)).toBeCloseTo(1.25);
    expect(refillShots('pistol', 0, 100)).toBe(SHOT_BURST);
    expect(refillShots('fists', 3, 1)).toBe(0);
    // Schummler mit einer Meldung pro Bild (60/s): nicht schneller als die Waffe
    let tokens: number = SHOT_BURST, total = 0;
    for (let f = 0; f < 600; f++) {
      tokens = refillShots('pistol', tokens, 1 / 60);
      const ok = allowedHits('pistol', 1, tokens);
      tokens -= ok;
      total += ok;
    }
    expect(total).toBeLessThanOrEqual(Math.ceil((10 / 0.35) * 1.25) + SHOT_BURST);
  });
  it('Drive-by nur mit Pistole und MP', () => {
    expect(canDriveBy('pistol')).toBe(true);
    expect(canDriveBy('smg')).toBe(true);
    expect(canDriveBy('rifle')).toBe(false);
    expect(canDriveBy('bat')).toBe(false);
  });
});
