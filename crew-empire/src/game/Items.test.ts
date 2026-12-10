import { describe, expect, it } from 'vitest';
import { ITEM_IDS, MAX_STACK, addItem, bailFor, cleanBag, count, itemByIndex, jailTime, takeItem, type Bag } from './Items';

describe('Rucksack', () => {
  it('stapelt bis zum Maximum und nimmt heraus', () => {
    const bag: Bag = {};
    expect(addItem(bag, 'drink', 3)).toBe(3);
    expect(addItem(bag, 'drink', 20)).toBe(MAX_STACK - 3);
    expect(count(bag, 'drink')).toBe(MAX_STACK);
    expect(takeItem(bag, 'burger')).toBe(false);
    addItem(bag, 'burger');
    expect(takeItem(bag, 'burger')).toBe(true);
    expect('burger' in bag).toBe(false);
  });

  it('prüft Netz-Nummern und gespeicherte Daten', () => {
    expect(itemByIndex(0)).toBe(ITEM_IDS[0]);
    expect(itemByIndex(ITEM_IDS.length)).toBeNull();
    expect(itemByIndex(-1)).toBeNull();
    expect(itemByIndex(1.5)).toBeNull();
    expect(cleanBag({ drink: 3.7, gold: 5, medkit: -2, flowers: 99, lockpick: 'x' })).toEqual({ drink: 3, flowers: MAX_STACK });
    expect(cleanBag(null)).toEqual({});
  });

  it('Haftzeit und Kaution', () => {
    expect(jailTime(0)).toBe(45);
    expect(jailTime(2)).toBe(105);
    expect(jailTime(9)).toBe(180);
    expect(bailFor(100, 2)).toBeGreaterThan(bailFor(20, 2));
    expect(bailFor(60, 1) % 10).toBe(0);
  });
});
