import { describe, expect, it } from 'vitest';
import { affordable, burn, FUEL_RANGE, fillCost, gradesFor, mixPlus, pricePerLiter, tankOf, timeFactor } from './Fuel';

describe('Tank', () => {
  it('verbraucht nach Strecke, nie unter 0', () => {
    expect(burn(1, FUEL_RANGE / 2)).toBeCloseTo(0.5);
    expect(burn(0.1, FUEL_RANGE)).toBe(0);
    expect(burn(0.5, -FUEL_RANGE / 10)).toBeCloseTo(0.4);
  });
  it('Preis nach Litern: leerer 50-l-Tank zu 1,20 $ kostet 60 $', () => {
    expect(fillCost(0, 1, 50, 1.2)).toBe(60);
    expect(fillCost(1, 1, 50, 1.2)).toBe(0);
    expect(fillCost(0.99, 1, 50, 1.2)).toBe(1);
  });
  it('mit wenig Geld nur teilweise', () => {
    expect(affordable(0, 30, 50, 1.2)).toBeCloseTo(0.5);
    expect(affordable(0.8, 1000, 50, 1.2)).toBe(1);
    expect(affordable(0.3, 0, 50, 1.2)).toBeCloseTo(0.3);
  });
  it('Sorten je Motor', () => {
    expect(gradesFor(tankOf('van').engine)).toEqual(['diesel']);
    expect(gradesFor(tankOf('sport').engine)).toEqual(['super', 'plus']);
  });
  it('Preise: Raststätte teurer als Land, abends günstiger als morgens, Plus teurer als Super', () => {
    expect(pricePerLiter('super', 'Raststätte Route 1', 12)).toBeGreaterThan(pricePerLiter('super', 'Sierra Tankstelle', 12));
    expect(timeFactor(7)).toBeGreaterThan(timeFactor(19));
    expect(pricePerLiter('plus', 'Palmvale Tankstelle', 10)).toBeGreaterThan(pricePerLiter('super', 'Palmvale Tankstelle', 10));
  });
  it('Super-Plus-Anteil mischt sich', () => {
    expect(mixPlus(0, 0, 1, 'plus')).toBe(1);
    expect(mixPlus(0.5, 1, 1, 'super')).toBeCloseTo(0.5);
    expect(mixPlus(0.5, 0, 1, 'plus')).toBeCloseTo(0.5);
  });
});
