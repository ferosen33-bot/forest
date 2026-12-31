import { describe, expect, it } from 'vitest';
import { CLUES, ITEMS, LORE, loreOf, SKINS, teller } from '../src/index';

describe('Geschichten der Lackierungen', () => {
  const ids = new Set([...SKINS.map((s) => s.id), ...ITEMS.map((i) => i.id)]);
  it('jede Lackierung, jeder Handschuh und jede Kleidung hat genau eine, und keine erzählt von etwas, das es nicht gibt', () => {
    expect([...ids].filter((id) => !loreOf(id))).toEqual([]);
    expect(Object.keys(LORE).filter((id) => !ids.has(id))).toEqual([]);
    expect(new Set(Object.values(LORE).map((l) => l.text)).size).toBe(ids.size);
  });
  it('erzählt wird sie von jemandem, den man auf der Insel trifft, kurz genug zum Lesen beim Ansehen', () => {
    for (const [id, l] of Object.entries(LORE)) {
      expect(teller(l.who)?.name, id).toBeTruthy();
      expect(l.text.length, id).toBeGreaterThan(25);
      expect(l.text.length, id).toBeLessThan(200);
      expect(l.text, id).not.toMatch(/[„“"]/);
    }
    // alle zwölf und die Sendeautomatik kommen zu Wort
    expect(new Set(Object.values(LORE).map((l) => l.who)).size).toBe(13);
    expect(CLUES.length).toBeGreaterThan(9);
  });
  it('Unbekanntes hat keine Geschichte', () => {
    expect(loreOf(undefined)).toBeUndefined();
    expect(loreOf('toString')).toBeUndefined();
  });
});
