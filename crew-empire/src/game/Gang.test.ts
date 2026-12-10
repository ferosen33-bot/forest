import { describe, expect, it } from 'vitest';
import { cleanGang, GANG_COLORS, gangColor, gangName, sameGang } from './Gang';

describe('Gangs', () => {
  it('prüft Namen', () => {
    expect(gangName('  Ocean   Kings ')).toBe('Ocean Kings');
    expect(gangName('Los Lobos & Co.')).toBe('Los Lobos & Co.');
    expect(gangName('Ölhafen-Crew')).toBe('Ölhafen-Crew');
    expect(gangName('ab')).toBeNull();
    expect(gangName('x'.repeat(21))).toBeNull();
    expect(gangName('<script>')).toBeNull();
  });

  it('Farben und gespeicherte Daten', () => {
    expect(gangColor('#ABCDEF')).toBe('#abcdef');
    expect(gangColor('red')).toBe(GANG_COLORS[0]);
    expect(cleanGang({ name: 'Ocean Kings', color: '#38e8ff', leader: true })).toEqual({ name: 'Ocean Kings', color: '#38e8ff', leader: true });
    expect(cleanGang({ name: 'x' })).toBeNull();
    expect(cleanGang(null)).toBeNull();
    expect(cleanGang({ name: 'Bay Boys', leader: 'ja' })).toEqual({ name: 'Bay Boys', color: GANG_COLORS[0], leader: false });
  });

  it('vergleicht ohne Groß-/Kleinschreibung', () => {
    expect(sameGang('Bay Boys', 'bay boys')).toBe(true);
    expect(sameGang('', '')).toBe(false);
    expect(sameGang('Bay Boys', 'Bay Girls')).toBe(false);
  });
});
