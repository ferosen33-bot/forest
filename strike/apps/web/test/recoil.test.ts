import { describe, expect, it } from 'vitest';
import { VIEW_RECOIL, WEAPONS } from '@strike/shared';
import { kickOf, Shock, ViewRecoil } from '../src/game/recoil';
import { codeToCrosshair, crosshairToCode, DEFAULT_SETTINGS } from '../src/settings';

const guns = WEAPONS.filter((w) => w.category !== 'knife' && w.category !== 'grenade');

describe('Rückstoß im Bild', () => {
  it('folgt der Waffe zum Teil und ohne Sprünge', () => {
    const v = new ViewRecoil();
    let last = 0,
      jump = 0;
    // Dauerfeuer: alle 100 ms ein Grad mehr, 144 Bilder je Sekunde
    for (let i = 0; i < 144; i++) {
      v.update(1 / 144, 0, 1 + Math.floor(i / 14.4));
      jump = Math.max(jump, v.pitch - last);
      last = v.pitch;
    }
    expect(jump).toBeLessThan(0.2);
    expect(v.pitch).toBeCloseTo(10 * VIEW_RECOIL, 1);
    for (let i = 0; i < 22; i++) v.update(1 / 144, 0, 0);
    expect(v.pitch).toBeLessThan(0.02);
  });

  it('sieht bei 60 und 240 Bildern gleich aus', () => {
    const run = (fps: number) => {
      const v = new ViewRecoil();
      for (let i = 0; i < fps / 10; i++) v.update(1 / fps, 2, 5);
      return v.pitch;
    };
    expect(Math.abs(run(60) - run(240))).toBeLessThan(0.02);
  });
});

describe('Ruck der Waffe', () => {
  const trace = (w: number, amp: number, fps = 144) => {
    const s = new Shock(w, 0.6);
    s.hit(amp);
    const out: number[] = [];
    for (let i = 0; i < fps; i++) {
      s.step(1 / fps);
      out.push(s.v);
    }
    return out;
  };

  it('steht beim nächsten Bild schon zum größten Teil und klingt vor dem nächsten Schuss ab', () => {
    for (const w of guns) {
      const k = kickOf(w);
      const t = trace(k.w, k.back);
      const peak = Math.max(...t);
      expect(t[0] / peak, w.id).toBeGreaterThan(0.7);
      const next = Math.min(t.length - 1, Math.round(w.fireInterval * 144));
      expect(Math.abs(t[next]) / peak, w.id).toBeLessThan(0.35);
    }
  });

  it('ist zu sehen: mindestens 1,3 cm, schwere Waffen am stärksten', () => {
    const peak = (id: string) => {
      const k = kickOf(guns.find((g) => g.id === id)!);
      return Math.max(...trace(k.w, k.back));
    };
    for (const w of guns) expect(peak(w.id), w.id).toBeGreaterThan(0.013);
    expect(peak('awm')).toBeGreaterThan(peak('ak'));
    expect(peak('ak')).toBeGreaterThan(peak('m4'));
    expect(peak('m4')).toBeGreaterThan(peak('wasp'));
  });

  it('hängt nicht von der Bildrate ab', () => {
    expect(Math.max(...trace(48, 0.03, 60))).toBeCloseTo(Math.max(...trace(48, 0.03, 240)), 2);
  });
});

describe('Fadenkreuz folgt dem Rückstoß', () => {
  it('steht im Code zum Teilen, alte Codes bleiben gültig', () => {
    const c = DEFAULT_SETTINGS.crosshair;
    expect(codeToCrosshair(crosshairToCode(c))).toEqual(c);
    expect(codeToCrosshair(crosshairToCode({ ...c, follow: true }))).toEqual({ ...c, follow: true });
    expect(codeToCrosshair('XH1_0_4dff88_6_4_2_100_1_1')?.follow).toBeUndefined();
    expect(codeToCrosshair('XH1_0_4dff88_6_4_2_100_1_1_7')).toBeNull();
  });
});
