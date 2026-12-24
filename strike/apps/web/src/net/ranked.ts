import { RankedQueue, type OnlineConnection } from './connection';
import { Store } from './store';

export type SearchState =
  | { s: 'idle' }
  | { s: 'joining' }
  | { s: 'queued'; waiting: number; need: number; waited: number; window: number }
  | { s: 'ready'; until: number; total: number; accepted: number; mapId: string; mine: boolean }
  | { s: 'starting'; mapId: string };

export interface SearchView {
  q: SearchState;
  msg: string;
}

const TITLE = 'PROJECT STRIKE';
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Ranked-Suche. Läuft weiter, während man sich im Menü umsieht. */
export class RankedSearch extends Store<SearchView> {
  private queue: RankedQueue | null = null;
  onMatch: (c: OnlineConnection) => void = () => {};
  /** Match gefunden: Bildschirm nach vorn holen, Ton spielen */
  onReady: () => void = () => {};
  /** Suche beendet, weil dieses Konto nicht angenommen hat */
  onPenalty: () => void = () => {};

  constructor(private make: (ev: ConstructorParameters<typeof RankedQueue>[0]) => RankedQueue = (ev) => new RankedQueue(ev)) {
    super({ q: { s: 'idle' }, msg: '' });
  }

  async start(ticket?: string) {
    if (this.queue) return;
    this.set({ q: { s: 'joining' }, msg: '' });
    const q = () => this.get().q;
    const end = (msg = '') => {
      document.title = TITLE;
      this.queue = null;
      this.set({ q: { s: 'idle' }, msg });
    };
    const rq = this.make({
      onQueued: () => this.set({ q: { s: 'queued', waiting: 1, need: 0, waited: 0, window: 0 } }),
      onStatus: (st) => q().s !== 'ready' && q().s !== 'starting' && this.set({ q: { s: 'queued', ...st } }),
      onReadyCheck: (c) => {
        if (document.hidden) document.title = '! Match gefunden';
        this.set({ q: { s: 'ready', until: performance.now() + c.timeout * 1000, total: c.total, accepted: 0, mapId: c.mapId, mine: false } });
        this.onReady();
      },
      onReadyStatus: (r) => {
        const o = q();
        if (o.s === 'ready') this.set({ q: { ...o, ...r } });
      },
      onReadyFailed: (f) => {
        document.title = TITLE;
        if (f.you || f.out) {
          void rq.leave();
          end(f.error ?? `Match nicht angenommen${f.penaltySec ? ` – Matchmaking-Sperre ${mmss(f.penaltySec)}` : ''}`);
          if (f.you) this.onPenalty();
        } else this.set({ q: { s: 'queued', waiting: 0, need: 0, waited: 0, window: 0 }, msg: f.error ?? 'Ein Mitspieler hat nicht angenommen – du bleibst in der Warteschlange.' });
      },
      onMatch: (conn, mapId) => {
        document.title = TITLE;
        this.queue = null;
        this.set({ q: { s: 'starting', mapId }, msg: '' });
        this.onMatch(conn);
        this.set({ q: { s: 'idle' } });
      },
      onLost: () => this.queue === rq && end('Die Verbindung zur Warteschlange ist abgebrochen'),
      onError: (m) => end(m),
    });
    this.queue = rq;
    try {
      await rq.join(ticket);
    } catch (e) {
      if (this.queue === rq) end((e as Error).message);
      throw e;
    }
  }

  async stop() {
    const rq = this.queue;
    this.queue = null;
    document.title = TITLE;
    this.set({ q: { s: 'idle' }, msg: '' });
    await rq?.leave();
  }
  accept() {
    const q = this.get().q;
    if (q.s !== 'ready') return;
    this.queue?.accept();
    this.set({ q: { ...q, mine: true } });
  }
  decline() {
    this.queue?.decline();
  }
}

export const ranked = new RankedSearch();
