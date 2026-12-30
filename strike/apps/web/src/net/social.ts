import type { Room } from '@colyseus/sdk';
import type { FriendEntry, SocialInvite, SocialState } from '@strike/shared';
import { api, type FriendEdit } from './api';
import { colyseus } from './connection';
import { Store } from './store';

/** So lange lässt sich eine Einladung annehmen (ms) */
export const INVITE_MS = 60_000;
/** Pausen zwischen den Versuchen, die Leitung wieder aufzubauen (ms) */
const RETRY = [2000, 5000, 15_000, 30_000];

/** Im Match verschwindet die Einladung nach dieser Zeit, bis die Maus frei ist (ms) */
export const LOUD_MS = 12_000;
/** Steht die Einladung gerade im Bild? `locked`: Die Maus steuert das Spiel */
export const inviteShown = (i: Invite, now: number, locked: boolean) => !locked || i.until - now > INVITE_MS - LOUD_MS;

export interface Invite extends SocialInvite {
  until: number;
}
export interface SocialView {
  /** null = noch nicht geladen */
  friends: FriendEntry[] | null;
  invites: Invite[];
}

/** Was sich gegenüber dem letzten Stand getan hat, in Worten */
export function socialNews(old: readonly FriendEntry[], now: readonly FriendEntry[]): string[] {
  const was = new Map(old.map((f) => [f.name, f]));
  return now.flatMap((f) => {
    const o = was.get(f.name);
    if (f.state === 'in' && o?.state !== 'in') return [`${f.name} möchte mit dir befreundet sein`];
    if (f.state === 'friend' && o?.state === 'out') return [`${f.name} ist jetzt dein Freund`];
    if (f.state === 'friend' && f.online && o?.state === 'friend' && !o.online) return [`${f.name} ist jetzt online`];
    return [];
  });
}

/** Freundesliste des angemeldeten Kontos. Die Leitung läuft neben Menü, Insel und Match weiter. */
export class SocialClient extends Store<SocialView> {
  private room: Room | null = null;
  private on = false;
  private fails = 0;
  private timer = 0;
  private playing = false;
  onNews: (text: string) => void = () => {};
  onInvite: (i: Invite) => void = () => {};

  constructor() {
    super({ friends: null, invites: [] });
  }

  /** Mit einem Konto (kein Gast) verbinden, sonst trennen; mehrfach aufrufen schadet nicht */
  attach(member: boolean) {
    if (member === this.on) return;
    this.on = member;
    window.clearTimeout(this.timer);
    if (member) return void this.connect();
    const r = this.room;
    this.room = null;
    this.set({ friends: null, invites: [] });
    void r?.leave(true).catch(() => {});
  }

  private async connect() {
    if (!this.on || this.room) return;
    try {
      const room = await colyseus().joinOrCreate('social', {});
      if (!this.on) return void room.leave(true);
      this.room = room;
      room.onMessage('friends', (s: SocialState) => this.apply(s));
      room.onMessage('invite', (i: SocialInvite) => this.invited(i));
      room.onLeave(() => {
        if (this.room !== room) return;
        this.room = null;
        this.again();
      });
      if (this.playing) room.send('busy', { b: true });
    } catch (e) {
      if (!this.fails) console.warn('Freundesliste nicht erreichbar', e);
      this.again();
    }
  }
  private again() {
    if (!this.on) return;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.connect(), RETRY[Math.min(this.fails++, RETRY.length - 1)]);
  }

  private apply(s: SocialState) {
    this.fails = 0;
    const old = this.get().friends;
    this.set({ friends: s.friends });
    if (old) for (const t of socialNews(old, s.friends)) this.onNews(t);
  }
  private invited(i: SocialInvite) {
    const inv = { ...i, until: Date.now() + INVITE_MS };
    this.set({ invites: [...this.get().invites.filter((x) => x.name !== i.name), inv] });
    this.onInvite(inv);
  }
  dismiss(i: Invite) {
    this.set({ invites: this.get().invites.filter((x) => x !== i) });
  }
  /** Abgelaufene Einladungen wegräumen */
  expire(now = Date.now()) {
    if (this.get().invites.some((i) => i.until < now)) this.set({ invites: this.get().invites.filter((i) => i.until >= now) });
  }

  /** Anfragen, annehmen, entfernen, blockieren, einladen; ein Hindernis kommt als Fehler mit Text */
  async edit(e: FriendEdit) {
    this.set({ friends: (await api.editFriends(e)).friends });
  }
  /** Läuft ein Spiel ohne Server (Training, gegen Bots)? */
  setPlaying(b: boolean) {
    if (b === this.playing) return;
    this.playing = b;
    this.room?.send('busy', { b });
  }
}

export const social = new SocialClient();
