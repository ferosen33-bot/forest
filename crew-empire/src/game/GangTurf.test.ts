import { describe, expect, it } from 'vitest';
import { decodeBill, encodeBill, MAX_BILL } from './Bills';
import { cleanClaims, TurfLedger, type TurfClaim } from './GangTurf';

describe('Gang-Reviere', () => {
  it('neuere Übernahme gewinnt, unabhängig von der Reihenfolge', () => {
    const a: TurfClaim = [3, 100, 'Ocean Kings', '#7cff6b'];
    const b: TurfClaim = [3, 200, 'Night Owls', '#ff3d8b'];
    const l1 = new TurfLedger([a]);
    expect(l1.merge([b])).toEqual([3]);
    const l2 = new TurfLedger([b]);
    expect(l2.merge([a])).toEqual([]);
    expect(l1.get(3)).toEqual(l2.get(3));
    expect(l1.get(3)![2]).toBe('Night Owls');
  });

  it('Gleichstand wird überall gleich entschieden', () => {
    const a: TurfClaim = [1, 50, 'Beta', '#7cff6b'];
    const b: TurfClaim = [1, 50, 'Alpha', '#ff3d8b'];
    const l1 = new TurfLedger([a, b]);
    const l2 = new TurfLedger([b, a]);
    expect(l1.get(1)![2]).toBe('Alpha');
    expect(l2.get(1)![2]).toBe('Alpha');
  });

  it('eigene Übernahme schlägt die vorige, zählt pro Gang', () => {
    const l = new TurfLedger([[2, 2e9 - 10, 'Night Owls', '#ff3d8b']]);
    const c = l.claim(2, 'Ocean Kings', '#7cff6b');
    expect(c[1]).toBeGreaterThan(2e9 - 10);
    l.claim(4, 'Ocean Kings', '#7cff6b');
    expect(l.countOf('ocean kings')).toBe(2);
    expect(l.countOf('Night Owls')).toBe(0);
  });

  it('säubert fremde Listen', () => {
    const raw = [[1, 10, 'Ok Gang', '#00ff00'], [1, 11, 'Doppelt', '#00ff00'], [99, 10, 'Zu weit', '#fff'], [2, -1, 'Alt', '#fff'], [3, 5, '<b>', '#fff'], 'x', [4, 7, 'Farbe', 'rot']];
    const c = cleanClaims(raw);
    expect(c.map((x) => x[0])).toEqual([1, 4]);
    expect(c[1][3]).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('Rechnungen', () => {
  it('kodiert Betrag und Grund', () => {
    expect(decodeBill(encodeBill(250, 1))).toEqual({ amount: 250, reason: 'Behandlung' });
    expect(decodeBill(encodeBill(MAX_BILL + 1, 0))).toBeNull();
    expect(decodeBill(encodeBill(10, 12))).toBeNull();
    expect(decodeBill(5)).toBeNull();
  });
});
