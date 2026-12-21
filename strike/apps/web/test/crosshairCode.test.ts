import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, codeToCrosshair, crosshairToCode } from '../src/settings';

describe('Fadenkreuz-Code', () => {
  it('Hin- und Rückweg ergibt dasselbe Fadenkreuz', () => {
    const c = { ...DEFAULT_SETTINGS.crosshair, style: 'cross_dot' as const, color: '#FF00AA', size: 7.5, gap: -1, thickness: 1.5, opacity: 0.85, outline: false, dynamic: true };
    const code = crosshairToCode(c);
    expect(code).toBe('XH1_2_ff00aa_7.5_-1_1.5_85_0_1');
    expect(codeToCrosshair(code)).toEqual({ ...c, color: '#ff00aa' });
    expect(codeToCrosshair(crosshairToCode(DEFAULT_SETTINGS.crosshair))).toEqual(DEFAULT_SETTINGS.crosshair);
  });

  it('ungültige Codes werden abgelehnt, Werte begrenzt', () => {
    for (const bad of ['', 'XH2_0_4dff88_6_4_2_100_1_1', 'XH1_9_4dff88_6_4_2_100_1_1', 'XH1_0_zzzzzz_6_4_2_100_1_1', 'XH1_0_4dff88_x_4_2_100_1_1', 'XH1_0_4dff88_6_4_2_100_2_1', 'XH1_0_4dff88_6_4_2_100_1'])
      expect(codeToCrosshair(bad)).toBeNull();
    expect(codeToCrosshair('xh1_0_4DFF88_99_50_9_5_1_0')).toMatchObject({ size: 20, gap: 12, thickness: 5, opacity: 0.2, color: '#4dff88' });
  });
});
