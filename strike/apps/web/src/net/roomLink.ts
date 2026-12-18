/**
 * Transport für das Freunde-Spiel im Claude-Artefakt.
 *
 * Im Artefakt stellt die Plattform über `window.claude.use('room')` einen Live-Kanal bereit: Jede geöffnete Seite hat
 * ein „Presence“-Objekt (max. 4 KiB, wird gebündelt ~30×/s an alle anderen verteilt, neuester Stand gewinnt). Das
 * Freunde-Spiel nutzt ausschließlich Presence – Event-Topics bräuchten Editor-Rechte der Mitspieler.
 *
 * Für Entwicklung und automatische Tests gibt es eine Nachbildung über BroadcastChannel (`?roommock` in der URL,
 * optional `?roommock=80` für 80 ms künstliche Latenz). Sie bildet das Bündeln (neuester Stand gewinnt) nach,
 * nicht aber Verhalten oder Latenz des echten Plattform-Kanals.
 */

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';

export interface RoomPeer {
  readonly peer: string;
  readonly isMe: boolean;
  readonly sameTab: boolean;
  readonly presence: Readonly<Record<string, unknown>>;
}

export interface PeersChange {
  peers: readonly RoomPeer[];
  joined: readonly RoomPeer[];
  left: readonly RoomPeer[];
  updated: readonly RoomPeer[];
}

export interface RoomChannel {
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(fn: (c: PeersChange) => void, onError?: (e: { code: string; message: string }) => void): () => void;
  connected(): boolean;
}

export interface NamedRoom extends RoomChannel {
  readonly name: string;
  leave(): Promise<void>;
}

export interface RoomLike extends RoomChannel {
  join(name: string): Promise<NamedRoom>;
}

/** Presence-Obergrenze der Plattform (gesamtes Objekt als JSON, UTF-8). */
export const PRESENCE_LIMIT = 4096;

// ------------------------------------------------------------------ Zugriff

type ClaudeGlobal = { use?: (name: string) => Promise<unknown> };

let roomPromise: Promise<RoomLike | null> | null = null;

/** Ob diese Seite überhaupt in einer Umgebung läuft, die einen Raum anbieten kann (Artefakt oder Testnachbildung). */
export function roomPossible(): boolean {
  return mockLatency() !== null || typeof (globalThis as { claude?: ClaudeGlobal }).claude?.use === 'function';
}

function mockLatency(): number | null {
  try {
    const q = new URLSearchParams(location.search);
    if (!q.has('roommock')) return null;
    return Math.max(0, Number(q.get('roommock')) || 0);
  } catch {
    return null;
  }
}

/** Liefert den Raum (einmal pro Seitenaufruf) oder null, wenn diese Ansicht keinen Live-Kanal bekommt. */
export function getRoom(): Promise<RoomLike | null> {
  if (roomPromise) return roomPromise;
  const lat = mockLatency();
  if (lat !== null) roomPromise = Promise.resolve(new MockRoom(lat));
  else {
    const c = (globalThis as { claude?: ClaudeGlobal }).claude;
    roomPromise = typeof c?.use === 'function' ? c.use('room').then((r) => (r ? (r as RoomLike) : null), () => null) : Promise.resolve(null);
  }
  return roomPromise;
}

// ------------------------------------------------------------------ Kodierung (JSON → deflate-raw → base64)

function toB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

/**
 * Synchron (fflate): CompressionStream wäre asynchron und braucht mehrere Event-Loop-Runden – bei ausgelastetem
 * Haupt-Thread (Rendern) dauerte ein Paket im Test 1,5–2,5 s statt < 1 ms.
 */
export function encodePacked(v: unknown): string {
  return toB64(deflateSync(strToU8(JSON.stringify(v)), { level: 6 }));
}

export function decodePacked<T = unknown>(s: string): T {
  return JSON.parse(strFromU8(inflateSync(fromB64(s)))) as T;
}

// ------------------------------------------------------------------ Nachbildung über BroadcastChannel

type MockMsg =
  | { t: 'pres'; room: string; peer: string; p: Record<string, unknown> }
  | { t: 'bye'; room: string; peer: string }
  | { t: 'hello'; room: string; peer: string };

class MockChannel implements RoomChannel {
  private me: Record<string, unknown> = {};
  private others = new Map<string, { presence: Record<string, unknown>; seen: number }>();
  private listeners = new Set<(c: PeersChange) => void>();
  private snapshot: readonly RoomPeer[] = [];
  private pending: PeersChange = { peers: [], joined: [], left: [], updated: [] };
  private flushQueued = false;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSend = 0;
  private alive = true;
  private hb: ReturnType<typeof setInterval>;

  constructor(
    readonly name: string,
    private bc: BroadcastChannel,
    private peerId: string,
    private latency: number,
  ) {
    this.rebuild();
    this.pending.joined = [...this.snapshot];
    this.queueFlush();
    this.post({ t: 'hello', room: name, peer: peerId });
    this.hb = setInterval(() => {
      this.post({ t: 'pres', room: name, peer: peerId, p: this.me });
      const now = Date.now();
      for (const [id, o] of this.others) if (now - o.seen > 3500) this.drop(id);
    }, 1000);
  }

  private post(m: MockMsg) {
    if (!this.alive && m.t !== 'bye') return;
    this.bc.postMessage(m);
  }

  receive(m: MockMsg) {
    if (!this.alive || m.room !== this.name || m.peer === this.peerId) return;
    const apply = () => {
      if (!this.alive) return;
      if (m.t === 'hello') this.post({ t: 'pres', room: this.name, peer: this.peerId, p: this.me });
      else if (m.t === 'bye') this.drop(m.peer);
      else {
        const had = this.others.get(m.peer);
        this.others.set(m.peer, { presence: m.p, seen: Date.now() });
        if (had && JSON.stringify(had.presence) === JSON.stringify(m.p)) return;
        this.rebuild();
        const peer = this.snapshot.find((x) => x.peer === m.peer)!;
        (had ? (this.pending.updated as RoomPeer[]) : (this.pending.joined as RoomPeer[])).push(peer);
        this.queueFlush();
      }
    };
    if (this.latency > 0) setTimeout(apply, this.latency * (0.8 + Math.random() * 0.4));
    else apply();
  }

  private drop(id: string) {
    const o = this.others.get(id);
    if (!o) return;
    const before = this.snapshot.find((x) => x.peer === id);
    this.others.delete(id);
    this.rebuild();
    if (before) (this.pending.left as RoomPeer[]).push(before);
    this.queueFlush();
  }

  private rebuild() {
    const list: RoomPeer[] = [Object.freeze({ peer: this.peerId, isMe: true, sameTab: true, presence: Object.freeze({ ...this.me }) })];
    for (const [peer, o] of this.others) list.push(Object.freeze({ peer, isMe: false, sameTab: false, presence: Object.freeze({ ...o.presence }) }));
    this.snapshot = Object.freeze(list);
  }

  private queueFlush() {
    if (this.flushQueued) return;
    this.flushQueued = true;
    setTimeout(() => {
      this.flushQueued = false;
      const c: PeersChange = { ...this.pending, peers: this.snapshot };
      this.pending = { peers: [], joined: [], left: [], updated: [] };
      for (const l of this.listeners) l(c);
    }, 0);
  }

  presence(patch: Record<string, unknown>) {
    const next = { ...this.me };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k];
      else next[k] = v;
    }
    if (new TextEncoder().encode(JSON.stringify(next)).length > PRESENCE_LIMIT) return Promise.reject({ code: 'invalid_argument', message: 'presence > 4 KiB' });
    this.me = next;
    this.rebuild();
    (this.pending.updated as RoomPeer[]).push(this.snapshot[0]);
    this.queueFlush();
    // Wie die Plattform: gebündelt höchstens ~30×/s, neuester Stand gewinnt
    if (!this.sendTimer) {
      const wait = Math.max(0, 33 - (Date.now() - this.lastSend));
      this.sendTimer = setTimeout(() => {
        this.sendTimer = null;
        this.lastSend = Date.now();
        this.post({ t: 'pres', room: this.name, peer: this.peerId, p: this.me });
      }, wait);
    }
    return Promise.resolve();
  }

  peers() {
    return this.snapshot;
  }

  onPeers(fn: (c: PeersChange) => void) {
    this.listeners.add(fn);
    // Erste Zustellung mit dem Stand zum Zustellzeitpunkt (nicht zum Anmeldezeitpunkt)
    setTimeout(() => this.listeners.has(fn) && fn({ peers: this.snapshot, joined: [...this.snapshot], left: [], updated: [] }), 0);
    return () => void this.listeners.delete(fn);
  }

  connected() {
    return this.alive;
  }

  close() {
    if (!this.alive) return;
    this.post({ t: 'bye', room: this.name, peer: this.peerId });
    this.alive = false;
    clearInterval(this.hb);
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.listeners.clear();
  }
}

class MockRoom extends MockChannel implements RoomLike {
  private static bc: BroadcastChannel | null = null;
  private rooms = new Map<string, MockChannel>();

  constructor(latency: number) {
    const bc = (MockRoom.bc ??= new BroadcastChannel('strike-roommock'));
    const id = Math.random().toString(36).slice(2, 10);
    super('', bc, id, latency);
    this.id = id;
    this.lat = latency;
    bc.addEventListener('message', (e: MessageEvent<MockMsg>) => {
      if (e.data.room === '') this.receive(e.data);
      else this.rooms.get(e.data.room)?.receive(e.data);
    });
    addEventListener('pagehide', () => {
      for (const r of this.rooms.values()) r.close();
      this.close();
    });
  }

  private id: string;
  private lat: number;

  async join(name: string): Promise<NamedRoom> {
    const existing = this.rooms.get(name);
    if (existing) return existing as unknown as NamedRoom;
    const ch = new MockChannel(name, MockRoom.bc!, this.id, this.lat);
    const named = Object.assign(ch, {
      leave: async () => {
        ch.close();
        this.rooms.delete(name);
      },
    }) as unknown as NamedRoom;
    this.rooms.set(name, ch);
    return named;
  }
}
