/** Freundesliste im Browser: Meldungen, Einladungen, Leitung neu aufbauen, nach einer Einladung dem Leiter ins Match folgen. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FriendEntry } from '@strike/shared';

/** Nachgebaute Leitung zum Server */
class FakeRoom {
  static all: FakeRoom[] = [];
  static fail = 0;
  on = new Map<string, (m: unknown) => void>();
  sent: [string, unknown][] = [];
  left = false;
  reconnection = {};
  private gone: (code: number) => void = () => {};
  constructor(
    readonly kind: string,
    readonly roomId = 'K7M2QX',
  ) {
    FakeRoom.all.push(this);
  }
  onMessage(t: string, f: (m: unknown) => void) {
    this.on.set(t, f);
  }
  onLeave(f: (code: number) => void) {
    this.gone = f;
  }
  send(t: string, m: unknown) {
    this.sent.push([t, m]);
  }
  async leave() {
    this.left = true;
  }
  drop() {
    this.gone(1006);
  }
}
vi.mock('../src/net/connection', () => ({
  online: {},
  colyseus: () => ({
    joinOrCreate: async (kind: string) => {
      if (FakeRoom.fail-- > 0) throw new Error('weg');
      return new FakeRoom(kind);
    },
    joinById: async (id: string) => new FakeRoom('group', id),
  }),
}));
const store = new Map<string, string>();
vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
vi.stubGlobal('window', globalThis);
const { INVITE_MS, inviteShown, LOUD_MS, SocialClient, socialNews } = await import('../src/net/social');
const { group } = await import('../src/net/group');

const f = (name: string, state: FriendEntry['state'], online?: boolean): FriendEntry => ({ id: name, name, state, ...(online && { online }) });
const last = (kind: string) => FakeRoom.all.filter((r) => r.kind === kind).at(-1)!;

beforeEach(() => {
  vi.useFakeTimers();
  FakeRoom.all = [];
  FakeRoom.fail = 0;
});
afterEach(() => void vi.useRealTimers());
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('Meldungen', () => {
  it('neue Anfrage, angenommene Anfrage, Freund kommt online; sonst Stille', () => {
    const was = [f('Ben', 'out'), f('Cem', 'friend'), f('Dana', 'friend', true), f('Eva', 'in')];
    expect(socialNews(was, [f('Ben', 'friend', true), f('Cem', 'friend', true), f('Dana', 'friend'), f('Eva', 'in'), f('Finn', 'in')])).toEqual([
      'Ben ist jetzt dein Freund',
      'Cem ist jetzt online',
      'Finn möchte mit dir befreundet sein',
    ]);
    expect(socialNews(was, was)).toEqual([]);
    expect(socialNews(was, [])).toEqual([]);
  });
});

describe('Leitung', () => {
  it('nur mit Konto; nach einem Abriss mit wachsenden Pausen neu; abgemeldet ist Schluss', async () => {
    const s = new SocialClient();
    const news: string[] = [];
    s.onNews = (t) => news.push(t);
    s.attach(false);
    await flush();
    expect(FakeRoom.all).toHaveLength(0);
    s.attach(true);
    s.attach(true);
    await flush();
    expect(FakeRoom.all).toHaveLength(1);
    s.setPlaying(true);
    expect(last('social').sent).toEqual([['busy', { b: true }]]);
    // Der erste Stand ist keine Meldung wert
    last('social').on.get('friends')!({ friends: [f('Ben', 'friend', true)] });
    expect(news).toEqual([]);

    FakeRoom.fail = 2;
    last('social').drop();
    await vi.advanceTimersByTimeAsync(1900);
    expect(FakeRoom.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200 + 5000 + 15_000);
    expect(FakeRoom.all).toHaveLength(2);
    expect(last('social').sent).toEqual([['busy', { b: true }]]); // der Server erfährt den Stand wieder
    last('social').on.get('friends')!({ friends: [f('Ben', 'friend', true), f('Cem', 'in')] });
    expect(news).toEqual(['Cem möchte mit dir befreundet sein']);

    const room = last('social');
    s.attach(false);
    expect(room.left).toBe(true);
    expect(s.get()).toEqual({ friends: null, invites: [] });
    room.drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeRoom.all).toHaveLength(2);
  });

  it('Einladungen: je Freund nur die neueste, sie laufen ab', async () => {
    const s = new SocialClient();
    s.attach(true);
    await flush();
    const invite = last('social').on.get('invite')!;
    invite({ name: 'Ben', code: 'AAAAAA' });
    invite({ name: 'Ben', code: 'BBBBBB', mode: 'shift' });
    invite({ name: 'Cem', code: 'CCCCCC' });
    expect(s.get().invites.map((i) => i.code)).toEqual(['BBBBBB', 'CCCCCC']);
    s.dismiss(s.get().invites[1]);
    await vi.advanceTimersByTimeAsync(INVITE_MS - 1000);
    s.expire();
    expect(s.get().invites).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    s.expire();
    expect(s.get().invites).toEqual([]);
  });
});

describe('Einladung im Match', () => {
  it('steht kurz im Bild und erst wieder, wenn die Maus frei ist', () => {
    const i = { name: 'Ben', code: 'AAAAAA', until: 100_000 + INVITE_MS };
    expect(inviteShown(i, 100_500, true)).toBe(true);
    expect(inviteShown(i, 100_000 + LOUD_MS, true)).toBe(false);
    expect(inviteShown(i, 100_000 + LOUD_MS, false)).toBe(true);
  });
});

describe('Einladung annehmen', () => {
  const state = (follow: boolean, playing = false) => ({ code: 'K7M2QX', you: 2, leader: 1, queue: null, follow, members: [{ id: 1, name: 'A' }, { id: 2, name: 'B', playing }] });
  const follows = () => last('group').sent.filter(([t]) => t === 'follow').length;
  it('folgt dem Leiter genau einmal, sobald er spielt und man selbst frei ist', async () => {
    await group.accept('k7m-2qx');
    const send = last('group').on.get('group')!;
    send(state(false));
    expect(follows()).toBe(0);
    send(state(true, true)); // man steckt selbst noch in einem Match
    expect(follows()).toBe(0);
    send(state(true));
    send(state(true));
    expect(follows()).toBe(1);
    // Schon in der Gruppe: kein zweiter Beitritt, aber wieder hinterher
    await group.accept('K7M2QX');
    expect(FakeRoom.all.filter((r) => r.kind === 'group')).toHaveLength(1);
    expect(follows()).toBe(2);
    await group.leave();
  });
  it('per Code beigetreten: niemand wird ungefragt in ein Match geholt', async () => {
    await group.join('K7M2QX');
    last('group').on.get('group')!(state(true));
    expect(follows()).toBe(0);
    await group.leave();
  });
});
