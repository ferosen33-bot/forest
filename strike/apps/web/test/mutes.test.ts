import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('stummgeschaltete Spieler', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  });
  const load = async () => (vi.resetModules(), (await import('../src/net/mutes')).mutes);

  it('gelten unabhängig von Groß- und Kleinschreibung und bleiben nach dem Neuladen', async () => {
    const m = await load();
    m.toggle('Laut_1', true);
    expect(m.has('LAUT_1')).toBe(true);
    expect(m.has('Leise_1')).toBe(false);
    const again = await load();
    expect(again.has('laut_1')).toBe(true);
    again.toggle('LAUT_1', false);
    expect((await load()).has('laut_1')).toBe(false);
  });
  it('höchstens 300, die ältesten fallen weg; kaputte Daten stören nicht', async () => {
    const m = await load();
    for (let i = 0; i < 305; i++) m.toggle(`Name${i}`, true);
    expect(m.has('Name0')).toBe(false);
    expect(m.has('Name304')).toBe(true);
    for (const v of ['{', '5', '{"a":1}', '[1,null]']) {
      store.set('strike.stumm.v1', v);
      expect((await load()).has('x')).toBe(false);
    }
  });
});
