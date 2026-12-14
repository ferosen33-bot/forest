import { describe, expect, it } from 'vitest';
import { affordable, burn, FUEL_RANGE, fillCost, FULL_TANK_PRICE } from './Fuel';

describe('Tank', () => {
  it('verbraucht nach Strecke, nie unter 0', () => {
    expect(burn(1, FUEL_RANGE / 2)).toBeCloseTo(0.5);
    expect(burn(0.1, FUEL_RANGE)).toBe(0);
    expect(burn(0.5, -FUEL_RANGE / 10)).toBeCloseTo(0.4);
  });
  it('Preis: voller Tank kostet den Festpreis, voller Tank nichts', () => {
    expect(fillCost(0)).toBe(FULL_TANK_PRICE);
    expect(fillCost(1)).toBe(0);
    expect(fillCost(0.99)).toBe(1);
  });
  it('mit wenig Geld nur teilweise', () => {
    expect(affordable(0, FULL_TANK_PRICE / 2)).toBeCloseTo(0.5);
    expect(affordable(0.8, 1000)).toBe(1);
    expect(affordable(0.3, 0)).toBeCloseTo(0.3);
  });
});
