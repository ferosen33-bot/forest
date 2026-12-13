import { describe, expect, it } from 'vitest';
import { EYE_COLORS, eyeColorOf } from './Eyes';
import { sanitizeOutfit } from '../net/Protocol';
import type { Outfit } from './CharacterModel';

const base: Outfit = { skin: '#c68e5f', hair: '#2a1d14', jacket: '#2b2d42', pants: '#1d3557', shoes: '#111111', accent: '#ff3d8b', headwear: 'none' };

describe('Augenfarbe', () => {
  it('nimmt die gewählte Farbe', () => {
    expect(eyeColorOf({ ...base, eyes: 'green' })).toBe('green');
  });
  it('leitet ohne Wahl immer dieselbe gültige Farbe ab (gleich auf allen Geräten)', () => {
    const a = eyeColorOf(base), b = eyeColorOf({ ...base });
    expect(a).toBe(b);
    expect(EYE_COLORS).toContain(a);
  });
  it('übernimmt gültige Augenfarben im Netzwerk und verwirft ungültige', () => {
    expect(sanitizeOutfit({ ...base, eyes: 'blue' }).eyes).toBe('blue');
    expect(sanitizeOutfit({ ...base, eyes: 'lila<script>' }).eyes).toBe('brown');
    expect(sanitizeOutfit(base).eyes).toBeUndefined();
  });
});

import { wearsWatch } from './Watch';
describe('Armbanduhr', () => {
  it('folgt der Wahl und ist ohne Wahl fest', () => {
    expect(wearsWatch({ ...base, watch: true })).toBe(true);
    expect(wearsWatch({ ...base, watch: false })).toBe(false);
    expect(wearsWatch(base)).toBe(wearsWatch({ ...base }));
    expect(sanitizeOutfit({ ...base, watch: true }).watch).toBe(true);
    expect(sanitizeOutfit(base).watch).toBeUndefined();
  });
});

import { PRINTS, printOf } from './Prints';
import { jewelryOf } from './Jewelry';
describe('Aufdruck und Schmuck', () => {
  it('Aufdruck folgt der Wahl, ist ohne Wahl fest und bleibt im gültigen Bereich', () => {
    expect(printOf({ ...base, print: 2 })).toBe(2);
    expect(printOf({ ...base, print: 0 })).toBe(0);
    const a = printOf(base);
    expect(a).toBe(printOf({ ...base }));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(PRINTS.length);
  });
  it('Schmuck folgt der Wahl und ist ohne Wahl fest', () => {
    expect(jewelryOf({ ...base, jewelry: 'earrings' })).toBe('earrings');
    expect(jewelryOf(base)).toBe(jewelryOf({ ...base }));
    expect(['none', 'chain', 'earrings', 'both']).toContain(jewelryOf({ ...base, body: 'f' }));
  });
  it('übernimmt Aufdruck und Schmuck im Netzwerk nur gültig', () => {
    expect(sanitizeOutfit({ ...base, print: 3 }).print).toBe(3);
    expect(sanitizeOutfit({ ...base, print: 99 }).print).toBe(4);
    expect(sanitizeOutfit({ ...base, jewelry: 'both' }).jewelry).toBe('both');
    expect(sanitizeOutfit({ ...base, jewelry: 'krone' }).jewelry).not.toBe('krone');
  });
});

import { capGeometry } from './Cap';
describe('Cap', () => {
  it('hat Krone, Schirm vorne und alle Punkte gültig', () => {
    const p = capGeometry(0.09, 0.1, 0.085);
    for (const g of [p.crown, p.brim, p.button, p.strap]) {
      const a = g.getAttribute('position').array as Float32Array;
      expect(a.length).toBeGreaterThan(0);
      expect(Array.from(a).every(Number.isFinite)).toBe(true);
    }
    p.brim.computeBoundingBox(); p.crown.computeBoundingBox();
    // Schirm ragt vorne über die Krone hinaus, Krone ist so hoch wie verlangt
    expect(p.brim.boundingBox!.max.z).toBeGreaterThan(p.crown.boundingBox!.max.z + 0.04);
    expect(p.crown.boundingBox!.max.y).toBeGreaterThan(0.08);
    // das Band sitzt hinten
    p.strap.computeBoundingBox();
    expect(p.strap.boundingBox!.max.z).toBeLessThan(-0.09);
  });
});
