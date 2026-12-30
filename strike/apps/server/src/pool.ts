import { fork, type ChildProcess } from 'node:child_process';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import type { Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { LocalDriver, LocalPresence, matchMaker, type IRoomCache } from '@colyseus/core';
import type { ServerContext } from './ctx';
import type { ProcessMetrics, ToMain, ToWorker } from './ipc';

interface Worker {
  child: ChildProcess;
  /** Kennung bei Colyseus; steht in der Adresse jeder Match-Verbindung */
  processId: string;
  load: number;
  /** Zeitpunkte zuletzt hier eröffneter Räume, die in `load` noch nicht zu sehen sind */
  fresh: number[];
  subs: Map<string, (data: unknown) => void>;
  matches: Map<string, string>;
}

/** So viel Last wird für ein gerade erst eröffnetes Match angenommen (gemessen: rund 8 % eines Kerns je Match) */
const FRESH_LOAD = 0.08;
const FRESH_MS = 4000;

/** Alles, was ein Arbeitsprozess vom Kontext braucht und was sich übertragen lässt */
const SHARED = ['internalSecret', 'rankedTeamSize', 'reconnectRanked', 'reconnectCasual', 'unreadMax', 'stallMax', 'noShowSec', 'idleMax', 'idleMaxLoading', 'idleMaxHub'] as const;

/**
 * Arbeitsprozesse für Matches. Der Hauptprozess nimmt alle Verbindungen auf seinem einen Port an, sucht für jedes neue Match
 * den am wenigsten ausgelasteten Prozess und reicht die WebSocket-Verbindung eines Spielers dorthin weiter (die Verbindung
 * selbst, nicht ihre Daten – der Hauptprozess liest danach nichts mehr mit).
 * Stürzt ein Arbeitsprozess ab, enden nur seine Matches; er wird neu gestartet.
 */
export class WorkerPool {
  readonly presence = new LocalPresence();
  readonly driver = new LocalDriver();
  private workers = new Set<Worker>();
  private stopping = false;
  private seq = 0;
  private asks = new Map<number, (m: ProcessMetrics) => void>();

  constructor(
    private ctx: ServerContext,
    readonly size: number,
  ) {
    this.presence.setMaxListeners(0);
  }

  /** Startet alle Prozesse und wartet, bis sie bereit sind */
  async start() {
    await Promise.all(Array.from({ length: this.size }, () => this.spawn()));
  }

  private live() {
    return [...this.workers].filter((w) => w.processId && w.child.connected);
  }
  get alive() {
    return this.live().length;
  }
  /** Colyseus-Kennung → Prozessnummer */
  get pids() {
    return new Map(this.live().map((w) => [w.processId, w.child.pid!]));
  }

  /** Grenzwerte im laufenden Betrieb ändern, hier und in allen Arbeitsprozessen */
  configure(patch: Partial<Pick<ServerContext, (typeof SHARED)[number]>>) {
    Object.assign(this.ctx, patch);
    for (const w of this.live()) this.send(w, { t: 'context', patch });
  }

  private spawn(): Promise<void> {
    // Der Server läuft über tsx; unter Vitest fehlt der Lader in den Startargumenten
    const execArgv = process.execArgv.some((a) => a.includes('tsx')) ? process.execArgv : ['--import', 'tsx'];
    const child = fork(fileURLToPath(new URL('./worker.ts', import.meta.url)), [], { serialization: 'advanced', execArgv });
    const w: Worker = { child, processId: '', load: 0, fresh: [], subs: new Map(), matches: new Map() };
    this.workers.add(w);
    const context = Object.fromEntries(SHARED.map((k) => [k, this.ctx[k]]));
    this.send(w, { t: 'init', storeKind: this.ctx.store.kind, context });
    return new Promise((resolve, reject) => {
      child.on('error', (e) => console.error('[pool] Arbeitsprozess', child.pid, e));
      child.on('message', (m: ToMain) => {
        if (m.t === 'ready') resolve();
        this.receive(w, m);
      });
      child.on('exit', (code, signal) => {
        this.drop(w);
        reject(new Error(`Arbeitsprozess beendet (${signal ?? code})`));
        if (this.stopping) return;
        console.error(`[pool] Arbeitsprozess ${child.pid} beendet (${signal ?? code}) – Neustart`);
        setTimeout(() => !this.stopping && this.spawn().catch(() => {}), 1000).unref();
      });
    });
  }

  private send(w: Worker, m: ToWorker, socket?: Socket) {
    if (!w.child.connected) return socket?.destroy();
    w.child.send(m, socket, { keepOpen: false }, (e) => e && socket?.destroy());
  }

  /** Räume und Spieler eines beendeten Prozesses austragen */
  private drop(w: Worker) {
    this.workers.delete(w);
    for (const [topic, cb] of w.subs) this.presence.unsubscribe(topic, cb);
    for (const [userId, roomId] of w.matches) if (this.ctx.activeMatches.get(userId)?.roomId === roomId) this.ctx.activeMatches.delete(userId);
    if (!w.processId) return;
    void this.driver.cleanup(w.processId);
    void matchMaker.stats.excludeProcess(w.processId);
  }

  private receive(w: Worker, m: ToMain) {
    switch (m.t) {
      case 'ready':
        w.processId = m.processId;
        return;
      case 'load':
        w.load = m.load;
        return;
      case 'match': {
        const all = this.ctx.activeMatches;
        if (m.at) {
          w.matches.set(m.userId, m.roomId);
          all.set(m.userId, m.at);
        } else {
          if (w.matches.get(m.userId) === m.roomId) w.matches.delete(m.userId);
          // Der Spieler kann inzwischen in einem Match eines anderen Prozesses sein
          if (all.get(m.userId)?.roomId === m.roomId) all.delete(m.userId);
        }
        return;
      }
      case 'sub': {
        if (w.subs.has(m.topic)) return;
        const cb = (data: unknown) => this.send(w, { t: 'event', topic: m.topic, data });
        w.subs.set(m.topic, cb);
        void this.presence.subscribe(m.topic, cb);
        return;
      }
      case 'unsub': {
        const cb = w.subs.get(m.topic);
        w.subs.delete(m.topic);
        if (cb) this.presence.unsubscribe(m.topic, cb);
        return;
      }
      case 'metrics':
        this.asks.get(m.id)?.(m.data);
        this.asks.delete(m.id);
        return;
      case 'call':
        void this.answer(w, m);
    }
  }

  private async answer(w: Worker, m: Extract<ToMain, { t: 'call' }>) {
    try {
      const v = m.on === 'driver' ? await this.rooms(m.fn, m.args) : await (this[m.on === 'store' ? 'store' : 'presence'] as any)[m.fn](...m.args);
      this.send(w, { t: 'reply', id: m.id, ok: true, v: m.on === 'presence' && m.fn === 'publish' ? undefined : v });
    } catch (e) {
      const { message, code, status } = e as { message?: string; code?: unknown; status?: unknown };
      this.send(w, { t: 'reply', id: m.id, ok: false, v: { message: message ?? String(e), code, status } });
    }
  }

  private get store() {
    return this.ctx.store;
  }

  private rooms(fn: string, args: any[]): unknown {
    const row = (id: string) => this.driver.rooms.find((r) => r.roomId === id);
    if (fn === 'update') {
      const r = row(args[0]);
      return !!r && this.driver.update(r, args[1]);
    }
    if (fn === 'replace') {
      const r = row((args[0] as IRoomCache).roomId);
      return !!r && !!Object.assign(r, args[0]);
    }
    return (this.driver as any)[fn](...args);
  }

  /** Prozess für einen neuen Raum: Gruppen, Warteschlange und Freundesliste bleiben hier, Matches gehen an den freiesten Arbeitsprozess */
  pick(roomName: string): string {
    if (roomName === 'group' || roomName === 'ranked_queue' || roomName === 'social') return matchMaker.processId;
    const now = Date.now();
    let best: Worker | null = null;
    let least = Infinity;
    for (const w of this.live()) {
      w.fresh = w.fresh.filter((t) => now - t < FRESH_MS);
      // Die gemessene Last schwankt von Sekunde zu Sekunde; erst zusammen mit der Zahl der Räume verteilt sie gleichmäßig
      const rooms = this.driver.rooms.filter((r) => r.processId === w.processId).length;
      const load = (w.load + w.fresh.length * FRESH_LOAD + rooms * FRESH_LOAD) / 2;
      if (load < least) [best, least] = [w, load];
    }
    best?.fresh.push(now);
    return best?.processId ?? matchMaker.processId;
  }

  /** Verbindungen zu Matches gleich nach der Anfrage an ihren Prozess weiterreichen */
  attach(http: HttpServer) {
    const own = http.listeners('upgrade');
    http.removeAllListeners('upgrade');
    http.on('upgrade', (req: IncomingMessage, socket: Socket, head: Buffer) => {
      const pid = /^\/([\w-]+)\//.exec(req.url ?? '')?.[1];
      const w = pid && this.live().find((x) => x.processId === pid);
      if (w) this.send(w, { t: 'socket', req: { method: req.method, url: req.url, headers: req.headers }, head }, socket);
      else for (const l of own) l.call(http, req, socket, head);
    });
  }

  metrics(reset: boolean): Promise<ProcessMetrics[]> {
    return Promise.all(
      this.live().map(
        (w) =>
          new Promise<ProcessMetrics>((resolve) => {
            const id = ++this.seq;
            const empty = setTimeout(() => (this.asks.delete(id), resolve({ rooms: [], cpu: 0, rssMb: 0, heapMb: 0 })), 2000);
            this.asks.set(id, (m) => (clearTimeout(empty), resolve(m)));
            this.send(w, { t: 'metrics', id, reset });
          }),
      ),
    );
  }

  /** Geordnet beenden: Die Prozesse schließen ihre Räume und brauchen dafür noch den Hauptprozess */
  async stop() {
    this.stopping = true;
    await Promise.all(
      [...this.workers].map(
        (w) =>
          new Promise<void>((resolve) => {
            if (w.child.exitCode !== null || w.child.signalCode) return resolve();
            const kill = setTimeout(() => w.child.kill('SIGKILL'), 8000);
            w.child.once('exit', () => (clearTimeout(kill), resolve()));
            w.child.kill('SIGTERM');
          }),
      ),
    );
  }
}
