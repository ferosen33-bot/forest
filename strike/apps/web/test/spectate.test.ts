import { describe, expect, it } from 'vitest';
import { PF, WEAPON_BY_ID, WEAPONS, type PlayerSnap } from '@strike/shared';
import { shownWeapon } from '../src/game/hudStore';
import { pickMate, ViewGun } from '../src/game/spectate';
import { initials, mateColor, MATE_COLORS } from '../src/game/teamColors';

describe('Zuschauen: wem', () => {
  it('bleibt beim selben Spieler und schaltet in beide Richtungen im Kreis', () => {
    expect(pickMate([], 3)).toBeNull();
    expect(pickMate([7, 2, 5], null)).toBe(2);
    expect(pickMate([7, 2, 5], 5)).toBe(5);
    expect(pickMate([7, 2, 5], 5, 1)).toBe(7);
    expect(pickMate([7, 2, 5], 7, 1)).toBe(2);
    expect(pickMate([7, 2, 5], 2, -1)).toBe(7);
  });

  it('stirbt der beobachtete Spieler, geht es beim nächsten Lebenden weiter', () => {
    expect(pickMate([2, 7], 5)).toBe(7);
    expect(pickMate([2, 4], 5)).toBe(2);
    expect(pickMate([2, 7], 5, -1)).toBe(2);
    expect(pickMate([6, 7], 5, -1)).toBe(7);
  });
});

describe('Zuschauen: Waffe in der Hand', () => {
  it('Fadenkreuz richtet sich nach der Waffe, durch deren Augen man schaut', () => {
    const spec = { weapon: 'scout' } as never, killcam = { weapon: 'awm' } as never;
    expect(shownWeapon({ alive: true, weaponId: 'ak', spec: null, killcam: null })).toBe('ak');
    expect(shownWeapon({ alive: false, weaponId: 'ak', spec, killcam: null })).toBe('scout');
    expect(shownWeapon({ alive: false, weaponId: 'ak', spec, killcam })).toBe('awm');
    expect(shownWeapon({ alive: false, weaponId: 'ak', spec: null, killcam: null })).toBe('');
  });
  const idx = (id: string) => WEAPONS.indexOf(WEAPON_BY_ID[id]);
  const row = (weapon: string, flags = 0) => [4, 0, 0, 0, 0, 0, 0, flags, idx(weapon), 0, 100] as unknown as PlayerSnap;

  it('übernimmt Munition und Rückstoß des Mitspielers', () => {
    const { gun } = new ViewGun().update(4, row('ak'), null, 10, [4, 17, 60, 80, 1, -1, 0.02, 0.05]);
    expect(gun.active).toBe(1);
    expect(gun.slots[1]).toEqual({ id: 'ak', mag: 17, reserve: 60 });
    expect(gun.recoilPitch).toBe(0.05);
    expect(gun.zoom).toBe(-1);
  });

  it('beim Umschalten ist die Waffe schon oben, beim Waffenwechsel wird sie gezogen', () => {
    const v = new ViewGun();
    expect(v.update(4, row('ak'), null, 10).gun.drawEnd).toBe(0);
    expect(v.update(4, row('p9'), null, 11).gun.drawEnd).toBeCloseTo(11 + WEAPON_BY_ID.p9.drawTime);
    expect(v.update(5, row('ak'), null, 12).gun.drawEnd).toBe(0);
  });

  it('Messerstich und Wurf lösen genau einmal aus, nicht schon beim Umschalten', () => {
    const v = new ViewGun();
    expect(v.update(4, row('knife', PF.MELEE), null, 1).melee).toBe(0);
    expect(v.update(4, row('knife'), null, 2).melee).toBe(0);
    expect(v.update(4, row('knife', PF.MELEE), null, 3).melee).toBe(1);
    expect(v.update(4, row('knife', PF.MELEE), null, 4).melee).toBe(0);
    // schwerer Angriff
    expect(v.update(4, row('knife'), null, 5).melee).toBe(0);
    expect(v.update(4, row('knife', PF.MELEE | PF.ALT), null, 6).melee).toBe(2);
  });

  it('Granate in der Hand, ohne Angaben zum Magazin gilt ein volles', () => {
    const v = new ViewGun();
    const nade = WEAPONS.find((w) => w.grenade === 'smoke')!;
    expect(v.update(4, row(nade.id), null, 1).gun).toMatchObject({ active: 4, grenades: ['smoke'] });
    expect(v.update(4, row('m4'), null, 2).gun.slots[1]?.mag).toBe(WEAPON_BY_ID.m4.magSize);
  });
});

describe('Teamfarben', () => {
  const r = [
    { id: 9, team: 1 as const },
    { id: 2, team: 1 as const },
    { id: 3, team: 2 as const },
    { id: 5, team: 0 as const },
  ];
  it('jeder Mitspieler hat eine eigene, feste Farbe', () => {
    expect(mateColor(r, 2)).toBe(MATE_COLORS[0]);
    expect(mateColor(r, 9)).toBe(MATE_COLORS[1]);
    expect(mateColor(r, 3)).toBe(MATE_COLORS[0]);
    expect(mateColor(r, 5)).toBeNull();
    expect(mateColor(r, 77)).toBeNull();
    expect(new Set(MATE_COLORS).size).toBe(5);
  });
  it('Kürzel', () => {
    expect(initials('BOT Ion', true)).toBe('IO');
    expect(initials('Max Muster', false)).toBe('MM');
    expect(initials('lena', false)).toBe('LE');
    expect(initials('', false)).toBe('?');
  });
});
