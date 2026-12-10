import { describe, expect, it } from 'vitest';
import { ago, Feed, FEED_MAX, POST_COOLDOWN } from './Feed';
import { drunkStage, slur } from './Drunk';
import { decodeOffer, encodeOffer, ITEM_IDS, MAX_OFFER } from './Items';

describe('Birdy-Feed', () => {
  it('trennt öffentlich und anonym, zählt Ungelesenes ohne eigene Posts', () => {
    const f = new Feed();
    f.add('a', 'Alex', 'Hallo Solara Bay!', false, false);
    f.add('b', 'Bea', 'Verkaufe Dietriche, PN', true, false);
    f.add('me', 'Ich', 'Mein Post', false, true);
    expect(f.list(false).map((p) => p.tx)).toEqual(['Mein Post', 'Hallo Solara Bay!']);
    expect(f.list(true)).toHaveLength(1);
    expect(f.unread()).toBe(2);
    expect(f.unread(true)).toBe(1);
    f.read(false);
    expect(f.unread()).toBe(1);
  });

  it('hält höchstens FEED_MAX Posts je Kanal und ignoriert Leeres', () => {
    const f = new Feed();
    for (let i = 0; i < FEED_MAX + 10; i++) f.add('a', 'A', `p${i}`, false, false);
    f.add('b', 'B', 'dunkel', true, false);
    expect(f.add('c', 'C', '   ', false, false)).toBeNull();
    expect(f.list(false)).toHaveLength(FEED_MAX);
    expect(f.list(false)[0].tx).toBe(`p${FEED_MAX + 9}`);
    expect(f.list(true)).toHaveLength(1);
  });

  it('Spam-Bremse und Zeitangabe', () => {
    const f = new Feed();
    expect(f.wait(1000)).toBe(0);
    f.posted(1000);
    expect(f.wait(2000)).toBe(POST_COOLDOWN - 1);
    expect(f.wait(1000 + POST_COOLDOWN * 1000)).toBe(0);
    expect(ago(0, 10_000)).toBe('gerade eben');
    expect(ago(0, 5 * 60_000)).toBe('vor 5 min');
  });
});

describe('Alkohol', () => {
  it('Stufen', () => {
    expect([0, 0.3, 0.7, 1.2].map(drunkStage)).toEqual([0, 1, 2, 3]);
  });
  it('lallt erst ab „betrunken“ und bleibt kurz genug', () => {
    expect(slur('Das ist super', 0.4, () => 0)).toBe('Das ist super');
    const s = slur('Das ist super', 1.2, () => 0);
    expect(s).toContain('isch');
    expect(s).toContain('*hicks*');
    expect(slur('s'.repeat(140), 1.5, () => 0).length).toBeLessThanOrEqual(140);
    expect(slur('ich mag dich', 1.2, () => 0)).toContain('isch');
    expect(slur('ich mag dich', 1.2, () => 0)).toMatch(/di+sch/);
    // „sch“ bleibt „sch“
    expect(slur('Schule', 1.5, () => 0.99)).toBe('Schule');
  });
});

describe('Handel', () => {
  it('Angebot hin und zurück, ungültiges wird verworfen', () => {
    for (const id of ITEM_IDS) {
      const n = encodeOffer(id, 75);
      expect(decodeOffer(n)).toEqual({ id, price: 75 });
    }
    expect(decodeOffer(encodeOffer('beer', MAX_OFFER + 999))?.price).toBe(MAX_OFFER);
    expect(decodeOffer(0)).toBeNull();
    expect(decodeOffer(-5)).toBeNull();
    expect(decodeOffer(1.5)).toBeNull();
    expect(decodeOffer(15)).toBeNull(); // Preis 0
    expect(decodeOffer(16 + 15)).toBeNull(); // unbekannter Gegenstand
  });
});
