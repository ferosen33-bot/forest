import type { MatchResult, ModeId, RosterEntry, SelfState, SimEvent, Snapshot, SoundId, Team } from './protocol';
import type { MapDef } from './world/types';
import { GAME } from './config';
import { hashString } from './math';
import type { Simulation } from './sim/Simulation';
import { packEvents, RosterReader, RosterWriter, SnapReader, SnapWriter, unpackEvents, type WireEvent, type WireRoster, type WireSnap } from './wire';

/**
 * Aufzeichnung ganzer Matches. Gespeichert wird, was auch über die Leitung geht (wire.ts): Spielerstände, Ereignisse und
 * Spielerliste, aus der Sicht eines Zuschauers, der alle sieht. Die Datei besteht aus Abschnitten von 10 s, jeder beginnt
 * mit einem vollständigen Stand und ist für sich gepackt. So kann man an jede Stelle springen, ohne alles davor zu lesen.
 *
 * Datei: "PSR1" · Länge + Kopf (JSON) · je Abschnitt Länge + gepackte Bytes
 * Abschnitt: Folge aus Art (1 Byte) · Tick (4) · Länge (4) · Inhalt
 */
export const REPLAY_VERSION = 1;
/** Ticks zwischen zwei Spielerständen (16 je Sekunde; dazwischen wird beim Abspielen geglättet wie im Online-Spiel) */
export const REPLAY_EVERY = 4;
export const REPLAY_BLOCK = 10 * GAME.tickRate;
/** Längere Aufzeichnungen werden abgebrochen (Schutz vor endlosen Räumen) */
const MAX_TICKS = 100 * 60 * GAME.tickRate;
const MAGIC = 0x50535231;
const SNAP = 1,
  EVENTS = 2,
  ROSTER = 3;

export interface ReplayMark {
  /** Tick */
  t: number;
  k: 'round' | 'end' | 'kill' | 'plant' | 'boom' | 'defuse';
  /** Runde bzw. beteiligter Spieler */
  n?: number;
  /** Sieger der Runde */
  w?: Team;
}
export interface ReplayHead {
  v: number;
  map: string;
  /** Prüfsumme der Map: Wurde sie seitdem umgebaut, passt die Aufzeichnung nicht mehr */
  sig: number;
  mode: ModeId;
  ranked: boolean;
  matchId: string;
  title: string;
  /** Beginn (ISO-Zeit) */
  at: string;
  from: number;
  to: number;
  /** Ticks zwischen zwei Ständen */
  every: number;
  marks: ReplayMark[];
  /** Anfang jedes Abschnitts (Tick) */
  blocks: number[];
  result?: MatchResult;
}
type Pack = (raw: Uint8Array) => Promise<Uint8Array> | Uint8Array;
export type ReplayFrame = { t: number; snap: Snapshot } | { t: number; events: SimEvent[] } | { t: number; roster: RosterEntry[] };

const BOMB_MARK: Partial<Record<SoundId, ReplayMark['k']>> = { planted: 'plant', explode: 'boom', defused: 'defuse' };
const enc = new TextEncoder(),
  dec = new TextDecoder();

export function mapSignature(m: MapDef): number {
  return hashString([m.id, ...m.brushes.map((b) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].map((v) => Math.round(v * 100)).join()), m.ramps.length, m.panes?.length ?? 0].join('|'));
}

class Sink {
  private buf = new Uint8Array(1 << 16);
  private view = new DataView(this.buf.buffer);
  len = 0;
  private room(n: number) {
    if (this.len + n <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.len + n));
    b.set(this.buf.subarray(0, this.len));
    this.buf = b;
    this.view = new DataView(b.buffer);
  }
  record(kind: number, tick: number, ...parts: Uint8Array[]) {
    const n = parts.reduce((s, p) => s + p.length, 0);
    this.room(9 + n);
    this.view.setUint8(this.len, kind);
    this.view.setUint32(this.len + 1, tick);
    this.view.setUint32(this.len + 5, n);
    this.len += 9;
    for (const p of parts) {
      this.buf.set(p, this.len);
      this.len += p.length;
    }
  }
  take(): Uint8Array {
    const out = this.buf.slice(0, this.len);
    this.len = 0;
    return out;
  }
}
const u32 = (v: number) => {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v);
  return b;
};

/** Zuschauer ohne eigenen Körper, der die Ausrüstung aller Lebenden kennt */
function viewer(sim: Simulation): SelfState {
  return {
    pos: [0, 0, 0],
    vel: [0, 0, 0],
    onGround: true,
    duck: 0,
    jumpHeld: false,
    hp: 0,
    armor: 0,
    helmet: false,
    defuser: false,
    money: 0,
    gun: { s1: null, s2: null, s3: null, gr: [], active: 3, sel: 0, time: 0, nextFire: 0, reloadEnd: 0, ld: [0, 0, 0], drawEnd: 0, shotsFired: 0, rY: 0, rP: 0, accum: 0, lastShot: 0, zoom: -1, aH: false, a2H: false, pin: 0, sc: 0, ret: 0, swAt: 0 },
    flash: 0,
    flashDur: 0,
    spectate: 0,
    bomb: false,
    cm: false,
    cf: false,
    bf: false,
    zs: 1,
    yaw: 0,
    pitch: 0,
    sp: 0,
    mates: sim.mateStates(() => true),
  };
}

export class ReplayRecorder {
  private snaps = new SnapWriter();
  private rosters = new RosterWriter();
  private sink = new Sink();
  private blocks: (Promise<Uint8Array> | Uint8Array)[] = [];
  private starts: number[] = [];
  private marks: ReplayMark[] = [];
  private from = -1;
  private last = -1;
  private rosterAt = -1;
  private every = 0;
  private done = false;
  /** Bytes vor dem Packen (für Messungen) */
  raw = 0;

  constructor(
    private sim: Simulation,
    private meta: { matchId: string; title: string; ranked: boolean; at?: string },
    private pack: Pack,
  ) {}

  /** Im Takt der Übertragung aufrufen, mit genau den Ereignissen und dem Stand, die auch verschickt werden */
  capture(events: readonly SimEvent[], shared: Omit<Snapshot, 'ack' | 'me' | 'r'>) {
    if (this.done) return;
    const t = shared.t;
    if (this.from < 0) this.from = t;
    if (t - this.from > MAX_TICKS) return;
    // Team-Chat bleibt unter den Spielern
    const list = events.filter((e) => !(e.e === 'msg' && e.kind === 'chat' && e.team));
    for (const e of list) this.mark(t, e);
    const due = this.last < 0 || t - this.last >= REPLAY_EVERY;
    if (due && (!this.starts.length || t - this.starts[this.starts.length - 1] >= REPLAY_BLOCK)) this.open(t);
    if (list.length) this.sink.record(EVENTS, t, enc.encode(JSON.stringify(packEvents(list))));
    if (!due) return;
    if (this.last >= 0 && !this.every) this.every = t - this.last;
    this.last = t;
    if (this.rosterAt < 0 || t - this.rosterAt >= GAME.tickRate) {
      this.rosterAt = t;
      const w = this.rosters.write(this.sim.roster());
      if (w) this.sink.record(ROSTER, t, enc.encode(JSON.stringify(w)));
    }
    const [bin, rest] = this.snaps.write({ ...shared, ack: -1, me: viewer(this.sim), r: this.sim.mode.roundInfo(null) } as Snapshot);
    this.sink.record(SNAP, t, u32(bin.length), bin, rest ? enc.encode(JSON.stringify(rest)) : new Uint8Array(0));
  }

  private open(t: number) {
    this.flush();
    this.starts.push(t);
    this.snaps.reset();
    this.rosters.reset();
    this.rosterAt = -1;
  }
  private flush() {
    if (!this.sink.len) return;
    // Ereignisse vor dem ersten Stand gehören in den ersten Abschnitt
    if (!this.starts.length) return;
    const raw = this.sink.take();
    this.raw += raw.length;
    this.blocks.push(this.pack(raw));
  }
  private mark(t: number, e: SimEvent) {
    // Ein Rundenstrich je Runde: am Beginn der Kaufphase (Zombie Escape: des Countdowns), nicht noch einmal beim Startsignal
    if (e.e === 'round') {
      if (e.winner) this.marks.push({ t, k: 'end', w: e.winner });
      else if (e.phase !== 'live' && e.phase !== 'warmup') this.marks.push({ t, k: 'round', n: this.sim.mode.roundInfo(null).round });
    }
    else if (e.e === 'kill') this.marks.push({ t, k: 'kill', n: e.a ?? 0 });
    else if (e.e === 'snd' && BOMB_MARK[e.s]) this.marks.push({ t, k: BOMB_MARK[e.s]! });
  }

  get seconds() {
    return this.from < 0 ? 0 : (this.last - this.from) / GAME.tickRate;
  }

  /** Abschließen und als Datei liefern; null, wenn nichts Sehenswertes dabei ist */
  async finish(result?: MatchResult, minSeconds = 20): Promise<Uint8Array | null> {
    if (this.done) return null;
    this.done = true;
    if (this.seconds < minSeconds) return null;
    this.flush();
    const blocks = await Promise.all(this.blocks);
    this.blocks = [];
    const head: ReplayHead = {
      v: REPLAY_VERSION,
      map: this.sim.map.id,
      sig: mapSignature(this.sim.map),
      mode: this.sim.modeId,
      ranked: this.meta.ranked,
      matchId: result?.matchId ?? this.meta.matchId,
      title: this.meta.title,
      at: this.meta.at ?? new Date().toISOString(),
      from: this.from,
      to: this.last,
      every: Math.max(REPLAY_EVERY, this.every),
      marks: this.marks,
      blocks: this.starts.slice(0, blocks.length),
      ...(result ? { result } : {}),
    };
    const h = enc.encode(JSON.stringify(head));
    const parts = [u32(MAGIC), u32(h.length), h, ...blocks.flatMap((b) => [u32(b.length), b])];
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let k = 0;
    for (const p of parts) {
      out.set(p, k);
      k += p.length;
    }
    return out;
  }
}

/** Nur den Kopf lesen (Übersicht, Prüfung). Wirft bei fremden oder beschädigten Dateien. */
export function replayHead(file: Uint8Array): { head: ReplayHead; body: number } {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.length < 8 || v.getUint32(0) !== MAGIC) throw new Error('Keine Aufzeichnung');
  const n = v.getUint32(4);
  if (8 + n > file.length) throw new Error('Aufzeichnung unvollständig');
  const head = JSON.parse(dec.decode(file.subarray(8, 8 + n))) as ReplayHead;
  if (head.v !== REPLAY_VERSION) throw new Error('Die Aufzeichnung stammt aus einer anderen Spielversion');
  return { head, body: 8 + n };
}

export class ReplayFile {
  readonly head: ReplayHead;
  private parts: Uint8Array[] = [];

  constructor(
    file: Uint8Array,
    private unpack: Pack,
  ) {
    const { head, body } = replayHead(file);
    this.head = head;
    const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
    for (let k = body; k < file.length; ) {
      const n = k + 4 <= file.length ? v.getUint32(k) : Infinity;
      if (k + 4 + n > file.length) throw new Error('Aufzeichnung unvollständig');
      this.parts.push(file.subarray(k + 4, k + 4 + n));
      k += 4 + n;
    }
    if (this.parts.length !== head.blocks.length) throw new Error('Aufzeichnung unvollständig');
  }

  get count() {
    return this.parts.length;
  }
  /** Abschnitt, in dem ein Tick liegt */
  blockAt(t: number): number {
    let i = 0;
    while (i + 1 < this.head.blocks.length && this.head.blocks[i + 1] <= t) i++;
    return i;
  }
  async block(i: number): Promise<ReplayFrame[]> {
    const raw = await this.unpack(this.parts[i]);
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const snaps = new SnapReader(),
      rosters = new RosterReader();
    const out: ReplayFrame[] = [];
    for (let k = 0; k + 9 <= raw.length; ) {
      const kind = v.getUint8(k),
        t = v.getUint32(k + 1),
        n = v.getUint32(k + 5);
      const d = raw.subarray(k + 9, k + 9 + n);
      k += 9 + n;
      const json = (b: Uint8Array) => JSON.parse(dec.decode(b)) as unknown;
      if (kind === EVENTS) out.push({ t, events: unpackEvents(json(d) as WireEvent[]) });
      else if (kind === ROSTER) {
        const roster = rosters.read(json(d) as WireRoster);
        if (roster) out.push({ t, roster });
      } else if (kind === SNAP) {
        const b = new DataView(d.buffer, d.byteOffset, d.byteLength).getUint32(0);
        const w = [d.slice(4, 4 + b)] as unknown as WireSnap;
        if (4 + b < d.length) (w as unknown[])[1] = json(d.subarray(4 + b));
        const snap = snaps.read(w);
        if (snap) out.push({ t, snap });
      }
    }
    return out;
  }
}
