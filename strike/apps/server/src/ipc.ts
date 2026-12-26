import { EventEmitter } from 'node:events';
import { LocalDriver, type IRoomCache, type MatchMakerDriver, type Presence } from '@colyseus/core';
import type { ActiveMatch, ServerContext } from './ctx';
import type { RoomStats } from './metrics';
import type { Store } from './store';

/**
 * Nachrichten zwischen Hauptprozess (Web-Schnittstelle, Warteschlange, Gruppen, Datenbank) und Arbeitsprozessen (Matches).
 * Läuft über den eingebauten Nachrichtenkanal von Node; ein Zusatzdienst wie Redis ist nicht nötig.
 */
export type ToMain =
  | { t: 'call'; id: number; on: 'store' | 'presence' | 'driver'; fn: string; args: unknown[] }
  | { t: 'sub' | 'unsub'; topic: string }
  | { t: 'match'; userId: string; at: ActiveMatch | null; roomId: string }
  | { t: 'ready'; processId: string }
  /** Auslastung der letzten Sekunde (1 = ein Kern voll) */
  | { t: 'load'; load: number }
  | { t: 'metrics'; id: number; data: ProcessMetrics };

export type ToWorker =
  | { t: 'init'; storeKind: Store['kind']; context: Partial<ServerContext> }
  | { t: 'context'; patch: Partial<ServerContext> }
  | { t: 'reply'; id: number; ok: boolean; v: unknown }
  | { t: 'event'; topic: string; data: unknown }
  /** Eine WebSocket-Anfrage; die Verbindung selbst hängt als Handle an der Nachricht */
  | { t: 'socket'; req: { method?: string; url?: string; headers: Record<string, string | string[] | undefined> }; head: Uint8Array }
  | { t: 'metrics'; id: number; reset: boolean };

export interface ProcessMetrics {
  rooms: RoomStats[];
  cpu: number;
  rssMb: number;
  heapMb: number;
}

type Send = (m: ToMain) => void;

/** Aufrufe an den Hauptprozess, mit Antwort */
export class Caller {
  private seq = 0;
  private open = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  constructor(private send: Send) {}

  call<T = unknown>(on: 'store' | 'presence' | 'driver', fn: string, args: unknown[]): Promise<T> {
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      this.open.set(id, { resolve, reject });
      this.send({ t: 'call', id, on, fn, args });
    });
  }

  reply(m: Extract<ToWorker, { t: 'reply' }>) {
    const p = this.open.get(m.id);
    this.open.delete(m.id);
    if (m.ok) p?.resolve(m.v);
    else p?.reject(Object.assign(new Error((m.v as { message: string }).message), m.v));
  }
}

/** Speicher im Arbeitsprozess: Jeder Aufruf geht an den Hauptprozess, nur der redet mit der Datenbank. */
export function remoteStore(kind: Store['kind'], c: Caller): Store {
  return new Proxy({ kind } as Store, {
    get: (o, fn: string) => (fn === 'kind' ? o.kind : fn === 'then' ? undefined : (...args: unknown[]) => c.call('store', fn, args)),
  });
}

/** Presence (Colyseus: gemeinsame Zähler und Nachrichten zwischen Prozessen) über den Hauptprozess */
export function remotePresence(c: Caller, send: Send): Presence & { deliver(topic: string, data: unknown): void } {
  const subs = new EventEmitter().setMaxListeners(0);
  const own = {
    async subscribe(topic: string, cb: (...a: any[]) => void) {
      subs.on(topic, cb);
      if (subs.listenerCount(topic) === 1) send({ t: 'sub', topic });
      return p;
    },
    unsubscribe(topic: string, cb?: (...a: any[]) => void) {
      if (cb) subs.off(topic, cb);
      else subs.removeAllListeners(topic);
      if (!subs.listenerCount(topic)) send({ t: 'unsub', topic });
    },
    deliver: (topic: string, data: unknown) => void subs.emit(topic, data),
    setMaxListeners() {},
    shutdown() {},
  };
  const p = new Proxy(own, {
    get: (o, fn: string) => (fn in o ? o[fn as keyof typeof o] : fn === 'then' ? undefined : (...args: unknown[]) => c.call('presence', fn, args)),
  }) as unknown as Presence & typeof own;
  return p;
}

/** Raumliste (Colyseus) im Hauptprozess; der eigene Eintrag eines Raums wird hier und dort geändert */
export function remoteDriver(c: Caller): MatchMakerDriver {
  const local = new LocalDriver();
  const plain = (r: IRoomCache) => ({ ...r });
  return {
    has: (id) => c.call('driver', 'has', [id]),
    query: (cond, sort) => c.call('driver', 'query', [cond, sort]),
    findOne: (cond, sort) => c.call('driver', 'findOne', [cond, sort]),
    findByIds: (ids) => c.call('driver', 'findByIds', [ids]),
    cleanup: (pid) => c.call('driver', 'cleanup', [pid]),
    insert: (room) => c.call('driver', 'insert', [plain(room)]),
    persist: (room, create) => c.call('driver', create ? 'persist' : 'replace', [plain(room), create]),
    update(room, ops) {
      local.update(room, ops);
      return c.call('driver', 'update', [room.roomId, ops]);
    },
    remove: (id) => c.call('driver', 'remove', [id]),
    clear() {},
    shutdown() {},
  } as MatchMakerDriver;
}

/** Laufende Matches je Spieler: im Arbeitsprozess nur die eigenen, jede Änderung geht auch an den Hauptprozess */
export class ReportedMatches extends Map<string, ActiveMatch> {
  constructor(private send: Send) {
    super();
  }
  override set(userId: string, at: ActiveMatch) {
    this.send({ t: 'match', userId, at, roomId: at.roomId });
    return super.set(userId, at);
  }
  override delete(userId: string) {
    const at = this.get(userId);
    if (at) this.send({ t: 'match', userId, at: null, roomId: at.roomId });
    return super.delete(userId);
  }
}
