import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Frisch geladen, weil sich das Modul merkt, was es schon gemeldet hat */
async function load(o: { offline?: boolean; seen?: boolean } = {}) {
  vi.resetModules();
  vi.doMock('../src/offline', () => ({ OFFLINE_ONLY: !!o.offline }));
  vi.doMock('../src/legal', () => ({ noticeSeen: () => o.seen !== false }));
  vi.doMock('../src/net/api', () => ({ serverBase: () => 'https://spiel.example' }));
  const { settings } = await import('../src/settings');
  return { settings, ...(await import('../src/errors')) };
}

describe('Fehlermeldungen aus dem Browser', () => {
  const post = vi.fn((_url: string, _o: RequestInit) => Promise.resolve(new Response(null, { status: 204 })));
  const bodies = () => post.mock.calls.map(([, o]) => JSON.parse(o.body as string) as Record<string, string>);
  beforeEach(() => {
    post.mockClear();
    vi.stubGlobal('fetch', post);
    vi.stubGlobal('location', { origin: 'https://spiel.example' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.doUnmock('../src/offline');
    vi.doUnmock('../src/legal');
    vi.doUnmock('../src/net/api');
  });

  it('schickt Text, Stelle, Ort und Fassung – ohne Namen, Anmeldung und eigene Adresse', async () => {
    const { reportError, errorPlace, watchErrors } = await load();
    vi.stubGlobal('addEventListener', () => {});
    watchErrors(() => ['Max_77', undefined, '']);
    errorPlace.game = 'casual neon';
    const e = new TypeError('Spieler Max_77 fehlt');
    e.stack = 'TypeError: Spieler Max_77 fehlt\n    at a (https://spiel.example/assets/index-A.js:1:2)';
    expect(reportError('bild', e, 'ANGLE (NVIDIA, NVIDIA GeForce RTX 2070 Direct3D11)')).toBe(true);
    const [url, o] = post.mock.calls[0];
    expect(url).toBe('https://spiel.example/api/errors');
    expect(o).toMatchObject({ method: 'POST', keepalive: true, credentials: 'omit', headers: { 'Content-Type': 'application/json' } });
    expect(bodies()[0]).toMatchObject({ kind: 'bild', message: 'TypeError: Spieler [Name] fehlt', stack: 'TypeError: Spieler [Name] fehlt\n    at a (/assets/index-A.js:1:2)', place: 'casual neon', gpu: 'NVIDIA' });
    expect(o.body).not.toContain('2070');
    reportError('fehler', new Error(`${'x'.repeat(487)}Max_77`)); // der Name läge genau auf der Kürzung
    expect(post.mock.calls[1][1].body).not.toContain('Max');
  });

  it('jeden Fehler einmal, höchstens fünf verschiedene', async () => {
    const { reportError } = await load();
    for (let i = 0; i < 100; i++) expect(reportError('fehler', new Error('immer derselbe'))).toBe(true);
    expect(post).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 9; i++) reportError('fehler', new Error(`Nr. ${i}`));
    expect(post).toHaveBeenCalledTimes(5);
  });

  it('nichts, wenn abgeschaltet, in der Offline-Fassung oder vor dem Starthinweis', async () => {
    const a = await load();
    a.settings.set({ errorReports: false });
    expect(a.reportError('fehler', new Error('x'))).toBe(false);
    a.settings.set({ errorReports: true });
    expect((await load({ offline: true })).reportError('fehler', new Error('x'))).toBe(false);
    expect((await load({ seen: false })).reportError('fehler', new Error('x'))).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });

  it('übergeht Erweiterungen, Leitungsabbrüche und verweigerte Erlaubnisse', async () => {
    const { isNoise } = await load();
    expect(isNoise('TypeError', 'x', 'at chrome-extension://abc/x.js:1:1')).toBe(true);
    expect(isNoise('TypeError', 'Failed to fetch', '')).toBe(true);
    expect(isNoise('NotAllowedError', 'x', '')).toBe(true);
    expect(isNoise('TypeError', 'Failed to fetch dynamically imported module: /assets/x.js', '')).toBe(false);
    expect(isNoise('TypeError', "Cannot read properties of undefined (reading 'a')", '')).toBe(false);
  });

  it('eine abgelehnte Promise ohne Fehlerobjekt', async () => {
    const { errorBody } = await load();
    expect(errorBody('promise', 'kaputt', []).message).toBe('Error: kaputt');
    expect(errorBody('promise', undefined, []).message).toBe('Error: Unbekannter Fehler');
  });
});
