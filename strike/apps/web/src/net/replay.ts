import {
  GAME,
  mapFor,
  mapSignature,
  replayHead,
  ReplayFile,
  ReplayRecorder,
  type MatchResult,
  type ReplayFrame,
  type ReplayHead,
  type Simulation,
} from '@strike/shared';
import type { ConnHandlers, GameConnection } from './connection';

async function through(b: Uint8Array, t: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const s = new Blob([b as Uint8Array<ArrayBuffer>]).stream().pipeThrough(t as unknown as ReadableWritablePair<Uint8Array, Uint8Array<ArrayBuffer>>);
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export const pack = (b: Uint8Array) => through(b, new CompressionStream('deflate-raw'));
export const unpack = (b: Uint8Array) => through(b, new DecompressionStream('deflate-raw'));

// ------------------------------------------------------------------ Speicher auf diesem Gerät

export interface SavedReplay {
  id: string;
  head: ReplayHead;
  size: number;
}
/** So viele Aufzeichnungen bleiben auf dem Gerät; ältere fallen weg */
export const KEEP = 8;
const DB = 'strike-replays',
  STORE = 'files';
/** Ohne Datenbank (privater Modus, abgeschotteter Rahmen) gibt es Aufzeichnungen nur bis zum Schließen der Seite */
const memory = new Map<string, Uint8Array>();
let db: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  return (db ??= new Promise((done) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => done(r.result);
      r.onerror = r.onblocked = () => done(null);
    } catch {
      done(null);
    }
  }));
}
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const d = await open();
  if (!d) return null;
  return new Promise((done, fail) => {
    const t = d.transaction(STORE, mode);
    const r = f(t.objectStore(STORE));
    t.oncomplete = () => done(r.result);
    t.onerror = t.onabort = () => fail(t.error ?? new Error('Speicher voll'));
  });
}

const listeners = new Set<() => void>();
/** Laufendes Speichern, damit die Liste nach dem Matchende nicht zu früh gelesen wird */
let saving: Promise<unknown> = Promise.resolve();

export const replays = {
  /** Meldet neue oder gelöschte Aufzeichnungen */
  watch(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  async list(): Promise<SavedReplay[]> {
    await saving;
    const files = new Map(memory);
    const d = await open();
    if (d) {
      const keys = ((await run('readonly', (s) => s.getAllKeys())) ?? []) as string[];
      const all = ((await run('readonly', (s) => s.getAll())) ?? []) as Uint8Array[];
      keys.forEach((k, i) => files.set(k, all[i]));
    }
    const out: SavedReplay[] = [];
    for (const [id, f] of files) {
      try {
        out.push({ id, head: replayHead(f).head, size: f.length });
      } catch {
        void this.remove(id); // andere Spielversion
      }
    }
    return out.sort((a, b) => (a.head.at < b.head.at ? 1 : -1));
  },
  async load(id: string): Promise<Uint8Array> {
    const f = memory.get(id) ?? ((await run('readonly', (s) => s.get(id))) as Uint8Array | null | undefined);
    if (!f) throw new Error('Aufzeichnung nicht gefunden');
    return f;
  },
  async remove(id: string) {
    memory.delete(id);
    await run('readwrite', (s) => s.delete(id));
    for (const l of listeners) l();
  },
  async save(file: Uint8Array) {
    const id = `${replayHead(file).head.at}-${Math.random().toString(36).slice(2, 7)}`;
    try {
      if ((await run('readwrite', (s) => s.put(file, id))) === null) memory.set(id, file);
    } catch {
      memory.set(id, file);
    }
    const have = await this.listNow();
    for (const old of have.slice(KEEP)) await this.remove(old);
    for (const l of listeners) l();
  },
  /** Namen aller Aufzeichnungen, neueste zuerst (sie beginnen mit der Zeit des Matches) */
  async listNow(): Promise<string[]> {
    const keys = (((await run('readonly', (s) => s.getAllKeys())) ?? []) as string[]).concat([...memory.keys()]);
    return keys.sort().reverse();
  },
};

/** Nimmt ein Match auf, das in diesem Browser läuft (gegen Bots oder als Gastgeber), und legt es auf dem Gerät ab. */
export class LocalRecording {
  private rec: ReplayRecorder;
  constructor(sim: Simulation, title: string) {
    this.rec = new ReplayRecorder(sim, { matchId: 'local', title, ranked: false }, pack);
  }
  static wanted(sim: Simulation) {
    return sim.modeId !== 'practice' && sim.modeId !== 'hub' && typeof CompressionStream !== 'undefined';
  }
  capture(...a: Parameters<ReplayRecorder['capture']>) {
    this.rec.capture(...a);
  }
  /** Ende des Matches oder vorzeitig verlassen (dann nur, wenn mindestens eine Minute gespielt wurde) */
  save(result?: MatchResult) {
    saving = this.rec
      .finish(result, result ? 20 : 60)
      .then((f) => (f ? replays.save(f) : undefined))
      .catch((e: unknown) => console.warn('[replay] nicht gespeichert:', e));
  }
}

// ------------------------------------------------------------------ Wiedergabe

export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
/** So viel vor der Sprungstelle wird mitgelesen, damit die Bewegungen dort schon fließen (Ticks) */
const LEAD = 32;

/** Spielt eine Aufzeichnung ab. Für das Spiel sieht das aus wie eine Verbindung, bei der man allen zuschaut. */
export class ReplayConnection implements GameConnection {
  readonly kind = 'replay' as const;
  readonly label = 'Aufzeichnung';
  readonly snapEvery: number;
  readonly replay = this;
  readonly head: ReplayHead;
  /** Abspielstelle (Tick) */
  tick: number;
  playing = true;
  speed = 1;
  /** Gerade wird ein Abschnitt entpackt */
  busy = true;
  private h: ConnHandlers | null = null;
  private frames: ReplayFrame[] = [];
  private i = 0;
  private block = -1;
  private ahead: { i: number; p: Promise<ReplayFrame[]> } | null = null;
  private job = 0;

  constructor(private file: ReplayFile) {
    this.head = file.head;
    this.tick = file.head.from;
    this.snapEvery = file.head.every;
  }

  /** Datei prüfen und öffnen */
  static open(bytes: Uint8Array): ReplayConnection {
    const f = new ReplayFile(bytes, unpack);
    let sig = 0;
    try {
      sig = mapSignature(mapFor(f.head.mode, f.head.map));
    } catch {
      /* Map gibt es nicht mehr */
    }
    if (sig !== f.head.sig) throw new Error('Die Map wurde seit dieser Aufzeichnung umgebaut, sie lässt sich nicht mehr abspielen');
    return new ReplayConnection(f);
  }

  /** Tempo der Bewegungen im Bild (0 = angehalten) */
  get rate() {
    return this.playing && !this.busy ? this.speed : 0;
  }
  get ended() {
    return this.tick >= this.head.to;
  }

  setHandlers(h: ConnHandlers) {
    this.h = h;
    h.onStatus('connected');
    h.onInfo({ matchId: `replay-${this.head.matchId}-${this.head.at}`, mode: this.head.mode, ranked: this.head.ranked, mapId: this.head.map, you: -1, tickRate: GAME.tickRate, serverName: this.label, rules: { roundsToWin: 0, roundsPerHalf: 0, friendlyFire: false } });
    void this.seek(this.head.from);
  }

  pump(dt: number) {
    if (!this.h || !this.rate) return;
    this.tick = Math.min(this.head.to, this.tick + dt * this.speed * GAME.tickRate);
    this.feed();
    if (this.ended) this.playing = false;
  }

  private feed() {
    const h = this.h!;
    for (;;) {
      const f = this.frames[this.i];
      if (!f) {
        if (this.block + 1 < this.file.count) void this.advance();
        return;
      }
      if (f.t > this.tick) return;
      this.i++;
      if ('snap' in f) h.onSnapshot(f.snap);
      else if ('events' in f) h.onEvents(f.events);
      else h.onRoster(f.roster);
    }
  }

  /** Nächster Abschnitt; er liegt fast immer schon entpackt bereit */
  private async advance() {
    if (this.busy) return;
    const job = ++this.job;
    this.busy = true;
    const at = this.block + 1;
    const frames = await (this.ahead?.i === at ? this.ahead.p : this.file.block(at));
    if (job !== this.job) return;
    this.use(at, frames, 0);
    this.busy = false;
  }
  private use(block: number, frames: ReplayFrame[], i: number) {
    this.block = block;
    this.frames = frames;
    this.i = i;
    this.ahead = block + 1 < this.file.count ? { i: block + 1, p: this.file.block(block + 1) } : null;
    this.ahead?.p.catch(() => undefined);
  }

  async seek(to: number) {
    const t = Math.max(this.head.from, Math.min(this.head.to, to));
    const job = ++this.job;
    this.busy = true;
    const at = this.file.blockAt(t);
    let frames: ReplayFrame[];
    try {
      frames = at === this.block ? this.frames : await this.file.block(at);
    } catch (e) {
      this.h?.onStatus('disconnected', `Aufzeichnung beschädigt: ${(e as Error).message}`);
      return;
    }
    if (job !== this.job || !this.h) return;
    this.tick = t;
    this.h.onJump?.();
    let i = 0;
    let roster: ReplayFrame | null = null;
    for (; i < frames.length && frames[i].t <= t; i++) if ('roster' in frames[i]) roster = frames[i];
    if (roster && 'roster' in roster) this.h.onRoster(roster.roster);
    const snaps = frames.slice(0, i).filter((f) => 'snap' in f);
    const near = snaps.filter((f) => f.t >= t - LEAD);
    for (const f of near.length ? near : snaps.slice(-1)) if ('snap' in f) this.h.onSnapshot(f.snap);
    this.use(at, frames, i);
    this.busy = false;
  }

  toggle() {
    if (this.ended) {
      this.playing = true;
      void this.seek(this.head.from);
    } else this.playing = !this.playing;
  }
  /** Um Sekunden vor (+) oder zurück (−) */
  skip(sec: number) {
    if (sec < 0) this.playing = true;
    void this.seek(this.tick + sec * GAME.tickRate);
  }
  faster(dir: 1 | -1) {
    const i = SPEEDS.indexOf(this.speed as (typeof SPEEDS)[number]);
    this.speed = SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, i + dir))];
  }
  /** Zum Anfang der nächsten Runde (1), bzw. der laufenden oder vorigen (-1) */
  round(dir: 1 | -1) {
    const starts = this.head.marks.filter((m) => m.k === 'round').map((m) => m.t);
    // Kurz nach einem Rundenbeginn meint „zurück“ die Runde davor
    const at = this.tick - 3 * GAME.tickRate;
    const to = dir > 0 ? starts.find((t) => t > this.tick) : ([...starts].reverse().find((t) => t < at) ?? this.head.from);
    if (to === undefined) return;
    this.playing = true;
    void this.seek(to);
  }

  sendCmds() {}
  buy() {}
  chat() {}
  order() {}
  team() {}
  ping() {}
  async leave() {
    this.job++;
    this.h = null;
  }
}
