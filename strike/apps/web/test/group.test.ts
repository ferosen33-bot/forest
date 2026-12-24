/** Gruppen-Code/Einladungslink und die Ranked-Suche, die Bildschirmwechsel und Gruppen überlebt. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnlineConnection, QueueEvents, RankedQueue } from '../src/net/connection';
import { cleanCode, codeFromHash, inviteLink, validCode } from '../src/net/group';
import { RankedSearch } from '../src/net/ranked';

describe('Gruppencode', () => {
  it('Schreibweise ist egal, verwechselbare Zeichen gibt es nicht', () => {
    expect(cleanCode(' k7m-2qx ')).toBe('K7M2QX');
    expect(validCode('K7M2QX')).toBe(true);
    for (const bad of ['K7M2Q', 'K7M2QXX', 'O7M2QX', 'K1M2QX', 'k7m2qx', '']) expect(validCode(bad), bad).toBe(false);
  });
  it('Einladungslink und zurück; fremde Anker werden ignoriert', () => {
    const link = inviteLink('K7M2QX', 'https://spiel.example/pfad?x=1#admin');
    expect(link).toBe('https://spiel.example/pfad?x=1#gruppe=K7M2QX');
    expect(codeFromHash(new URL(link).hash)).toBe('K7M2QX');
    for (const h of ['', '#admin', '#gruppe=', '#gruppe=<b>']) expect(codeFromHash(h)).toBeNull();
  });
});

describe('Ranked-Suche', () => {
  let ev: QueueEvents, rq: { join: ReturnType<typeof vi.fn>; leave: ReturnType<typeof vi.fn>; accept: ReturnType<typeof vi.fn>; decline: ReturnType<typeof vi.fn> }, s: RankedSearch;
  beforeEach(() => {
    vi.stubGlobal('document', { hidden: true, title: '' });
    rq = { join: vi.fn(async () => {}), leave: vi.fn(async () => {}), accept: vi.fn(), decline: vi.fn() };
    s = new RankedSearch((e) => ((ev = e), rq as unknown as RankedQueue));
  });
  const ready = () => ev.onReadyCheck({ timeout: 15, total: 10, mapId: 'neon' });

  it('Suche → Match gefunden → annehmen → Match; Schein der Gruppe wird mitgegeben', async () => {
    const matches: unknown[] = [];
    s.onMatch = (c) => matches.push(c);
    s.onReady = vi.fn();
    await s.start('g123');
    await s.start(); // läuft schon: kein zweiter Beitritt
    expect(rq.join.mock.calls).toEqual([['g123']]);
    ev.onStatus({ waiting: 3, need: 10, waited: 4, window: 130 });
    expect(s.get().q).toMatchObject({ s: 'queued', waiting: 3 });
    ready();
    expect(s.onReady).toHaveBeenCalledOnce();
    expect(document.title).toMatch(/Match gefunden/);
    ev.onStatus({ waiting: 3, need: 10, waited: 5, window: 130 }); // verspäteter Status verdeckt den Ready-Check nicht
    s.accept();
    expect(rq.accept).toHaveBeenCalledOnce();
    ev.onReadyStatus({ accepted: 4, total: 10 });
    expect(s.get().q).toMatchObject({ s: 'ready', mine: true, accepted: 4 });
    ev.onMatch('verbindung' as unknown as OnlineConnection, 'neon');
    expect(matches).toEqual(['verbindung']);
    expect(s.get().q.s).toBe('idle');
  });

  it('nicht angenommen: selbst schuld → Sperre; anderer schuld → weiter; Gruppe raus → Ende mit Grund', async () => {
    s.onPenalty = vi.fn();
    await s.start();
    ready();
    ev.onReadyFailed({ you: false });
    expect(s.get().q.s).toBe('queued');
    ready();
    ev.onReadyFailed({ you: false, out: true, error: 'Berta hat das Match nicht angenommen' });
    expect(s.get()).toMatchObject({ q: { s: 'idle' }, msg: 'Berta hat das Match nicht angenommen' });
    expect(s.onPenalty).not.toHaveBeenCalled();
    await s.start();
    ready();
    ev.onReadyFailed({ you: true, penaltySec: 65 });
    expect(s.get().msg).toMatch(/1:05/);
    expect(s.onPenalty).toHaveBeenCalledOnce();
  });

  it('Beitritt abgelehnt oder Verbindung weg: Suche endet mit Meldung', async () => {
    rq.join.mockRejectedValueOnce(new Error('Ranked-Sperre bis 12:00'));
    await expect(s.start()).rejects.toThrow();
    expect(s.get()).toMatchObject({ q: { s: 'idle' }, msg: 'Ranked-Sperre bis 12:00' });
    await s.start();
    ev.onLost!();
    expect(s.get().msg).toMatch(/abgebrochen/);
    await s.start();
    await s.stop();
    ev.onLost!(); // nach eigenem Abbruch keine Meldung mehr
    expect(s.get()).toMatchObject({ q: { s: 'idle' }, msg: '' });
  });
});
