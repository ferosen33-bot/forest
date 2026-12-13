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
