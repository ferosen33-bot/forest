import { describe, expect, it } from 'vitest';
import { BTN, computeDamage, currentInaccuracy, giveWeapon, newGunState, selectBest, shotDirections, stepWeapon, TICK_DT, WEAPON_BY_ID, WEAPONS, emptyCmd } from '../src';

const still = { speed: 0, maxSpeed: 5, onGround: true, duck: 0 };

function gunWith(id: string) {
  const g = newGunState();
  giveWeapon(g, id);
  selectBest(g);
  g.drawEnd = 0;
  g.nextFire = 0;
  return g;
}

describe('Waffen', () => {
  it('mindestens 12 Feuerwaffen in allen Kategorien', () => {
    const guns = WEAPONS.filter((w) => !['knife', 'grenade'].includes(w.category));
    expect(guns.length).toBeGreaterThanOrEqual(12);
    for (const c of ['pistol', 'smg', 'rifle', 'dmr', 'shotgun', 'sniper']) expect(guns.some((w) => w.category === c)).toBe(true);
  });

  it('erzwingt die Feuerrate (Dauerfeuer über 1 s)', () => {
    const g = gunWith('ak');
    let shots = 0;
    for (let i = 0; i < 64; i++) {
      const c = emptyCmd(i);
      c.buttons = BTN.ATTACK;
      shots += stepWeapon(g, c, TICK_DT, still, 1).shots.length;
    }
    expect(shots).toBe(10); // 0.1 s Intervall
  });

  it('Halbautomatik feuert nur bei neuem Tastendruck', () => {
    const g = gunWith('p9');
    let shots = 0;
    for (let i = 0; i < 64; i++) {
      const c = emptyCmd(i);
      c.buttons = BTN.ATTACK;
      shots += stepWeapon(g, c, TICK_DT, still, 1).shots.length;
    }
    expect(shots).toBe(1);
  });

  it('Magazin leer ⇒ Nachladen füllt aus der Reserve', () => {
    const g = gunWith('p9');
    g.slots[2]!.mag = 0;
    const c = emptyCmd(1);
    c.buttons = BTN.RELOAD;
    const r = stepWeapon(g, c, TICK_DT, still, 1);
    expect(r.events).toContain('reload');
    for (let i = 0; i < 64 * 3; i++) stepWeapon(g, emptyCmd(i + 2), TICK_DT, still, 1);
    expect(g.slots[2]!.mag).toBe(15);
    expect(g.slots[2]!.reserve).toBe(30);
  });

  it('Rückstoßmuster ist deterministisch und steigt nach oben', () => {
    const a = gunWith('ak'),
      b = gunWith('ak');
    for (let i = 0; i < 128; i++) {
      const c = emptyCmd(i);
      c.buttons = BTN.ATTACK;
      stepWeapon(a, c, TICK_DT, still, 7);
      stepWeapon(b, c, TICK_DT, still, 7);
    }
    expect(a.recoilPitch).toBeGreaterThan(8);
    expect(a.recoilPitch).toBe(b.recoilPitch);
    expect(a.recoilYaw).toBe(b.recoilYaw);
  });

  it('Erster Schuss im Stand präzise, Laufen/Springen ungenau', () => {
    const def = WEAPON_BY_ID.ak;
    const g = gunWith('ak');
    expect(currentInaccuracy(g, def, still)).toBeLessThan(0.25);
    expect(currentInaccuracy(g, def, { ...still, speed: 5.3 })).toBeGreaterThan(4);
    expect(currentInaccuracy(g, def, { ...still, onGround: false })).toBeGreaterThan(8);
    // Langsames Gehen (< 34 %) gilt als stehend
    expect(currentInaccuracy(g, def, { ...still, speed: 1.5 })).toBeLessThan(0.25);
  });

  it('Kurz nach der Landung noch ungenau (Ermüdung), danach wieder präzise', () => {
    const def = WEAPON_BY_ID.ak;
    const g = gunWith('ak');
    const landed = currentInaccuracy(g, def, { ...still, fatigue: 0.2 });
    expect(landed).toBeGreaterThan(currentInaccuracy(g, def, still) + 2);
    expect(landed).toBeLessThan(currentInaccuracy(g, def, { ...still, onGround: false }));
    expect(currentInaccuracy(g, def, { ...still, fatigue: 0 })).toBeLessThan(0.25);
  });

  it('Streuung ist reproduzierbar (Seed)', () => {
    const s = { weapon: WEAPON_BY_ID.breacher, yaw: 0, pitch: 0, inaccuracy: 3, seed: 42, back: 0 };
    expect(shotDirections(s)).toEqual(shotDirections(s));
    expect(shotDirections(s)).toHaveLength(9);
  });

  it('Schaden: Kopftreffer, Rüstung, Distanz', () => {
    const ak = WEAPON_BY_ID.ak;
    expect(computeDamage(ak, 'head', 10, 100, true).health).toBeGreaterThanOrEqual(100);
    const body = computeDamage(ak, 'chest', 10, 100, true);
    expect(body.health).toBeLessThan(ak.damage);
    expect(body.armor).toBeGreaterThan(0);
    expect(computeDamage(ak, 'legs', 10, 100, true).armor).toBe(0);
    expect(computeDamage(WEAPON_BY_ID.wasp, 'chest', 60, 0, false).health).toBeLessThan(computeDamage(WEAPON_BY_ID.wasp, 'chest', 5, 0, false).health);
    expect(computeDamage(WEAPON_BY_ID.awm, 'chest', 30, 100, true).health).toBeGreaterThanOrEqual(100);
  });
});
