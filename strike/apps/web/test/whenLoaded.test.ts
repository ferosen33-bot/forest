import { describe, expect, it } from 'vitest';
import { track, whenLoaded } from '../src/game/render/assets';

describe('Ladeverfolgung (Ladebildschirm)', () => {
  it('meldet Fehler und nach Ablauf der Wartezeit noch offene Ladevorgänge', async () => {
    void track(Promise.resolve(1), 'ok.json');
    void track(Promise.reject(new Error('HTTP 404')), 'fehlt.json').catch(() => undefined);
    void track(new Promise(() => undefined), 'haengt.json');
    const failed = await whenLoaded(300);
    expect(failed).toContain('fehlt.json: HTTP 404');
    expect(failed).toContain('haengt.json: Zeitüberschreitung');
    expect(failed.some((f) => f.startsWith('ok.json'))).toBe(false);
  });

  it('gibt bei langsamer Leitung nicht auf, solange noch etwas ankommt', async () => {
    const late = (ms: number) => new Promise((r) => setTimeout(r, ms));
    // der Reihe nach fertig, zusammen länger als die Wartezeit ohne Fortschritt
    for (const ms of [250, 500, 750, 1000]) void track(late(ms), `langsam${ms}.json`);
    const failed = await whenLoaded(400);
    expect(failed.filter((f) => f.startsWith('langsam'))).toEqual([]);
  });
});
