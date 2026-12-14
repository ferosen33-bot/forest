import { describe, expect, it } from 'vitest';
import { Inbox } from './Messages';
import { phoneNumber, PROTO, sanitizeState } from '../net/Protocol';

describe('Handy-Nachrichten', () => {
  it('führt Verläufe, zählt Ungelesenes und sortiert nach Neuestem', () => {
    const box = new Inbox();
    box.received('a', 'Alex', 'hi', '10:00', false);
    box.received('b', 'Bea', 'yo', '10:01', false);
    box.received('a', 'Alex R.', 'bist du da?', '10:02', false);
    expect(box.unread).toBe(3);
    expect(box.list().map((t) => t.id)).toEqual(['a', 'b']);
    expect(box.get('a')?.name).toBe('Alex R.');
    box.read('a');
    expect(box.unread).toBe(1);
    box.sent('b', '', 'komme', '10:03');
    expect(box.list()[0].id).toBe('b');
    expect(box.get('b')?.name).toBe('Bea');
    // offenes Gespräch zählt nicht als ungelesen
    box.received('b', 'Bea', 'ok', '10:04', true);
    expect(box.get('b')?.unread).toBe(1);
  });

  it('begrenzt Länge und Anzahl', () => {
    const box = new Inbox();
    for (let i = 0; i < 80; i++) box.sent('a', 'A', `m${i}`, '');
    expect(box.get('a')?.msgs.length).toBe(60);
    expect(box.get('a')?.msgs[0].tx).toBe('m20');
    for (let i = 0; i < 40; i++) box.received(`p${i}`, 'X', 'hi', '', false);
    expect(box.list().length).toBe(30);
  });

  it('feste Telefonnummer je Spieler', () => {
    expect(phoneNumber('peer-1')).toMatch(/^555-\d{4}$/);
    expect(phoneNumber('peer-1')).toBe(phoneNumber('peer-1'));
    expect(phoneNumber('peer-1')).not.toBe(phoneNumber('peer-2'));
  });

  it('prüft fremde Nachrichten', () => {
    const base = { v: PROTO, p: [0, 0, 0, 0, 0], n: 'A' };
    const s = sanitizeState({ ...base, ev: [
      { i: 1, k: 'pm', to: 'peer-9', tx: '  hallo\u0000 ' },
      { i: 2, k: 'pm', to: 'peer-9', tx: '' },
      { i: 3, k: 'pm', to: '../x y', tx: 'hi' },
      { i: 4, k: 'pm', to: 'peer-9', tx: 'x'.repeat(500) },
    ] });
    const pms = s?.ev.filter((e) => e.k === 'pm') ?? [];
    expect(pms.length).toBe(2);
    expect(pms[0]).toMatchObject({ to: 'peer-9' });
    expect(pms[1].k === 'pm' && pms[1].tx.length).toBe(140);
  });
});
