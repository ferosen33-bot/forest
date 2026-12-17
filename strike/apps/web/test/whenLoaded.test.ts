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
});
