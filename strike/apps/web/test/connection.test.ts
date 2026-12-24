/**
 * Online-Verbindung des Web-Clients gegen einen nachgebildeten Raum: Lesebestätigung (MSG.ALIVE) und automatischer
 * Wiederbeitritt, wenn die Sitzung verloren ist. Das Gegenstück auf dem Server prüft apps/server/test/server.test.ts.
 */
import type { Room } from '@colyseus/sdk';
import { MSG } from '@strike/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnlineConnection, type ConnHandlers } from '../src/net/connection';

class FakeRoom {
  reconnection = { minUptime: 0, maxRetries: 0 };
  sent: [string, unknown][] = [];
  left = false;
  private on = new Map<string, (m: unknown) => void>();
  private cb: Record<string, (...a: unknown[]) => void> = {};
  constructor(readonly roomId = 'raum1') {}
  onMessage(type: string, fn: (m: unknown) => void) {
    this.on.set(type, fn);
  }
  onDrop = (f: (...a: unknown[]) => void) => void (this.cb.drop = f);
  onReconnect = (f: (...a: unknown[]) => void) => void (this.cb.reconnect = f);
  onLeave = (f: (...a: unknown[]) => void) => void (this.cb.leave = f);
  onError = (f: (...a: unknown[]) => void) => void (this.cb.error = f);
  send(type: string, msg?: unknown) {
    this.sent.push([type, msg]);
  }
  async leave() {
    this.left = true;
    return 4000;
  }
  emit(type: string, m?: unknown) {
    this.on.get(type)!(m);
  }
  fire(what: 'drop' | 'reconnect' | 'leave' | 'error', ...a: unknown[]) {
    this.cb[what](...a);
  }
  count = (type: string) => this.sent.filter(([t]) => t === type).length;
}

/** Snapshot, der auf einem unbekannten Stand aufbaut – für die Lesebestätigung zählt nur, dass er ankommt */
const unread = [new Uint8Array(3)];

const asRoom = (r: FakeRoom) => r as unknown as Room;

function listen(conn: OnlineConnection) {
  const status: string[] = [];
  const you: number[] = [];
  const h = new Proxy({} as ConnHandlers, {
    get: (_t, k) => {
      if (k === 'onStatus') return (s: string, m?: string) => status.push(m ? `${s}: ${m}` : s);
      if (k === 'onInfo') return (i: { you: number }) => you.push(i.you);
      return () => {};
    },
  });
  conn.setHandlers(h);
  return { status, you };
}

describe('Online-Verbindung', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('bestätigt gelesene Snapshots höchstens einmal je Sekunde und immer auch den letzten', () => {
    const room = new FakeRoom();
    new OnlineConnection(asRoom(room));
    vi.advanceTimersByTime(5000);
    expect(room.count(MSG.ALIVE)).toBe(0); // ohne Daten nichts zu bestätigen
    for (let i = 0; i < 96; i++) {
      room.emit(MSG.SNAP, unread); // 3 s lang 32 Snapshots/s (Inhalt ist hier egal)
      vi.advanceTimersByTime(1000 / 32);
    }
    expect(room.count(MSG.ALIVE)).toBeGreaterThanOrEqual(3);
    expect(room.count(MSG.ALIVE)).toBeLessThanOrEqual(4);
    // Ein ganzer Stoß unmittelbar nach einer Bestätigung: Ohne Nachzügler bliebe eine Sendepause des Servers für immer
    vi.advanceTimersByTime(2000);
    room.emit(MSG.SNAP, unread);
    vi.advanceTimersByTime(1);
    const n = room.count(MSG.ALIVE);
    for (let i = 0; i < 50; i++) room.emit(MSG.SNAP, unread);
    vi.advanceTimersByTime(1000);
    expect(room.count(MSG.ALIVE)).toBe(n + 1);
    vi.advanceTimersByTime(5000);
    expect(room.count(MSG.ALIVE)).toBe(n + 1);
  });

  it('tritt nach verlorener Sitzung demselben Match neu bei und spielt über den neuen Raum weiter', async () => {
    const a = new FakeRoom(),
      b = new FakeRoom();
    const asked: string[] = [];
    let fails = 2;
    const conn = new OnlineConnection(asRoom(a), async (id) => {
      asked.push(id);
      if (fails-- > 0) throw new Error('fetch failed');
      return asRoom(b);
    });
    const { status, you } = listen(conn);
    a.fire('drop');
    a.fire('error', 524, 'seat reservation expired.');
    a.fire('leave', 4003);
    conn.sendCmds([]);
    expect(a.count(MSG.CMD)).toBe(0); // Eingaben an den toten Raum verfallen
    await vi.advanceTimersByTimeAsync(4000);
    expect(asked).toEqual(['raum1', 'raum1', 'raum1']);
    expect(status[0]).toBe('connected');
    expect(status.at(-1)).toBe('connected');
    expect(status.some((s) => s.startsWith('disconnected'))).toBe(false); // kein kurzes Aufblitzen von „getrennt“
    b.emit(MSG.INFO, { you: 7 });
    expect(you).toEqual([7]);
    conn.sendCmds([]);
    expect(b.count(MSG.CMD)).toBe(1);
    expect(conn.room).toBe(b);
  });

  it('gibt auf, wenn das Match beendet ist oder der Beitritt nicht gelingt', async () => {
    for (const [msg, shown, tries] of [
      ['room "raum1" not found', 'disconnected: Das Match ist beendet', 1],
      ['room "raum1" is locked', 'disconnected: room "raum1" is locked', 6],
    ] as const) {
      const a = new FakeRoom();
      let n = 0;
      const conn = new OnlineConnection(asRoom(a), async () => {
        n++;
        throw new Error(msg);
      });
      const { status } = listen(conn);
      a.fire('leave', 4003);
      await vi.advanceTimersByTimeAsync(60000);
      expect(status.at(-1)).toBe(shown);
      expect(n).toBe(tries);
    }
  });

  it('tritt nicht neu bei, wenn der Server das Match beendet oder ein anderer Tab übernimmt oder man selbst geht', async () => {
    const join = vi.fn(async () => asRoom(new FakeRoom()));
    const a = new FakeRoom();
    const { status } = listen(new OnlineConnection(asRoom(a), join));
    a.fire('leave', 4000, 'Neue Verbindung desselben Kontos');
    const c = new FakeRoom();
    listen(new OnlineConnection(asRoom(c), join));
    c.fire('leave', 4001);
    // Verlassen, während der Wiederbeitritt schon läuft: neuer Raum wird sofort wieder freigegeben
    const d = new FakeRoom(),
      late = new FakeRoom();
    const conn = new OnlineConnection(asRoom(d), () => new Promise((r) => setTimeout(() => r(asRoom(late)), 500)));
    d.fire('leave', 1006);
    await vi.advanceTimersByTimeAsync(300);
    const bye = conn.leave();
    await vi.advanceTimersByTimeAsync(20000);
    await bye;
    expect(late.left).toBe(true);
    expect(join).not.toHaveBeenCalled();
    expect(status.at(-1)).toBe('disconnected: Neue Verbindung desselben Kontos');
  });

  it('meldet einen Abbruch auch dann, wenn er vor dem Aufbau der Spielansicht passiert ist', () => {
    const a = new FakeRoom();
    const conn = new OnlineConnection(asRoom(a));
    a.fire('leave', 4001);
    expect(listen(conn).status).toEqual(['disconnected: Verbindung getrennt (Code 4001)']);
  });
});
