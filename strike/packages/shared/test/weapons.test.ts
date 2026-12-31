import { describe, expect, it } from 'vitest';
import { BTN, canReload, computeDamage, reloadProgress, reloadSeconds, currentInaccuracy, giveWeapon, newGunState, currentWeapon, hipCrosshair, RETIRED_WEAPONS, selectBest, shotDirections, stepWeapon, TICK_DT, WEAPON_BY_ID, WEAPON_CLASSES, WEAPONS, emptyCmd } from '../src';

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
    for (const c of ['pistol', 'smg', 'rifle', 'dmr', 'shotgun', 'lmg', 'sniper']) expect(guns.some((w) => w.category === c)).toBe(true);
  });

  it('Anordnung: jede Schusswaffe steht in genau einer Spalte, höchstens vier je Spalte, nach Preis aufsteigend', () => {
    const guns = WEAPONS.filter((w) => !['knife', 'grenade'].includes(w.category));
    for (const w of guns) expect(WEAPON_CLASSES.filter((c) => c.cats.includes(w.category)), w.id).toHaveLength(1);
    for (const c of WEAPON_CLASSES) {
      const p = guns.filter((w) => c.cats.includes(w.category)).map((w) => w.price);
      expect(p.length, c.name).toBeGreaterThanOrEqual(3);
      expect(p.length, c.name).toBeLessThanOrEqual(4);
      expect(p, c.name).toEqual([...p].sort((a, b) => a - b));
    }
  });

  it('Fadenkreuz aus der Hüfte: alle außer den Gewehren mit Zielfernrohr', () => {
    expect(WEAPONS.filter((w) => !hipCrosshair(w.id)).map((w) => w.id)).toEqual(['scout', 'marksman', 'awm']);
    for (const id of ['scout', 'marksman', 'awm']) expect(WEAPON_BY_ID[id].zoom, id).toBeTruthy();
  });

  it('ausgemusterte Waffen gibt es nicht mehr, ihre Nachfolgerinnen schon', () => {
    for (const [old, now] of Object.entries(RETIRED_WEAPONS)) {
      expect(WEAPON_BY_ID[old]).toBeUndefined();
      expect(WEAPON_BY_ID[now]).toBeTruthy();
      expect(currentWeapon(old)).toBe(now);
    }
    expect(currentWeapon('ak')).toBe('ak');
  });

  it('Bastion: im Stehen streut sie deutlich, in der Hocke hält sie den Weg zu', () => {
    const at = (duck: number) => {
      const g = gunWith('bastion');
      for (let i = 0; i < 40; i++) stepWeapon(g, { ...emptyCmd(i), buttons: BTN.ATTACK }, TICK_DT, { ...still, duck }, 7);
      return currentInaccuracy(g, WEAPON_BY_ID.bastion, { ...still, duck });
    };
    expect(at(1)).toBeLessThan(at(0) * 0.75);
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

  it('Nachladen mit Patrone im Lauf ist kürzer als leergeschossen; Dauer passt zur Anzeige', () => {
    for (const w of WEAPONS.filter(canReload)) {
      const n = Math.max(1, Math.floor(w.magSize / 2));
      expect(reloadSeconds(w, true, n), w.id).toBeGreaterThanOrEqual(reloadSeconds(w, false, n));
      for (const mag of [0, w.magSize - n]) {
        const g = gunWith(w.id), h = g.slots[g.active as 1]!;
        h.mag = mag;
        stepWeapon(g, { ...emptyCmd(0), buttons: BTN.RELOAD }, TICK_DT, still, 1);
        const len = reloadSeconds(w, mag === 0, w.magSize - mag);
        let t = 0, last = 0;
        while (g.reloadEnd > 0 && t < 10) {
          stepWeapon(g, emptyCmd(1), TICK_DT, still, 1);
          t += TICK_DT;
          const r = reloadProgress(g);
          if (r >= 0) expect(r, w.id).toBeGreaterThanOrEqual(last), (last = r);
        }
        expect(Math.abs(t - len), w.id).toBeLessThan(2 * TICK_DT);
        expect(h.mag, w.id).toBe(w.magSize);
        expect(reloadProgress(g)).toBe(-1);
      }
    }
  });

  it('Schrotflinten laden Patrone für Patrone; Abdrücken bricht ab und schießt sofort', () => {
    for (const id of ['breacher', 'tempest']) {
      const g = gunWith(id), h = g.slots[1]!, def = WEAPON_BY_ID[id], total = h.reserve;
      h.mag = 0;
      stepWeapon(g, { ...emptyCmd(0), buttons: BTN.RELOAD }, TICK_DT, still, 1);
      // vor der ersten Patrone passiert beim Abdrücken nichts
      expect(stepWeapon(g, { ...emptyCmd(1), buttons: BTN.ATTACK }, TICK_DT, still, 1).shots).toHaveLength(0);
      expect(g.reloadEnd).toBeGreaterThan(0);
      const seen: number[] = [0];
      const until = def.shells!.start + 2.9 * def.shells!.each;
      for (let t = 0; t < until; t += TICK_DT) {
        stepWeapon(g, emptyCmd(2), TICK_DT, still, 1);
        if (h.mag !== seen.at(-1)) seen.push(h.mag);
      }
      expect(seen, id).toEqual([0, 1, 2, 3]);
      const r = stepWeapon(g, { ...emptyCmd(3), buttons: BTN.ATTACK }, TICK_DT, still, 1);
      expect([r.shots.length, h.mag, h.reserve, g.reloadEnd], id).toEqual([1, 2, total - 3, 0]);
      expect(r.events).toContain('reloadStop');
    }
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

  it('Rückstoß kehrt nach dem Loslassen in einer Viertelsekunde zurück, auch bei langsamen Waffen', () => {
    const rest = (id: string, hold: number) => {
      const g = gunWith(id);
      let seq = 0;
      for (let i = 0; i < hold; i++) {
        const c = emptyCmd(++seq);
        c.buttons = BTN.ATTACK;
        stepWeapon(g, c, TICK_DT, still, 3);
      }
      const top = Math.hypot(g.recoilPitch, g.recoilYaw);
      let n = 0;
      while (Math.hypot(g.recoilPitch, g.recoilYaw) > 0.2 && n < 300) {
        stepWeapon(g, emptyCmd(++seq), TICK_DT, still, 3);
        n++;
      }
      return { top, s: n * TICK_DT };
    };
    const spray = rest('ak', 128);
    expect(spray.top).toBeGreaterThan(8);
    expect(spray.s).toBeLessThan(0.45);
    // einzelne Schüsse: Bild steht nicht bis zum nächsten möglichen Schuss schief
    for (const id of ['awm', 'breacher', 'harrier', 'marksman']) expect(rest(id, 2).s, id).toBeLessThan(0.65);
    expect(rest('ak', 2).s).toBeLessThan(0.2);
  });

  it('Dauerfeuer verliert durch die frühe Erholung keinen Rückstoß', () => {
    for (const id of ['ak', 'm4', 'falcon', 'wasp', 'mako']) {
      const g = gunWith(id);
      const def = WEAPON_BY_ID[id];
      let max = 0;
      for (let i = 0; i < 64 * 2.4 && g.slots[1]!.mag > 0; i++) {
        const c = emptyCmd(i + 1);
        c.buttons = BTN.ATTACK;
        stepWeapon(g, c, TICK_DT, still, 5);
        max = Math.max(max, g.recoilPitch);
      }
      const sum = def.pattern.reduce((s, p) => s + p[1], 0);
      expect(max, id).toBeGreaterThan(sum * 0.95);
    }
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
