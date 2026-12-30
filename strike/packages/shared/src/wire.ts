import type { FireSnap, GrenadeSnap, NpcSnap, PlayerSnap, RosterEntry, RoundInfo, SelfState, SimEvent, SmokeSnap, Snapshot, SoundId } from './protocol';
import type { HitRegion } from './weapons';

/**
 * Kompaktes Leitungsformat für Snapshots zwischen Server und Browser (32×/s je Client).
 *
 * Eine Nachricht ist `[Bytes, Rest?]`. In den Bytes steht, was sich ständig ändert: Positionen als
 * Zentimeter-Ganzzahlen, Winkel in 16 Bit, eigener Bewegungszustand als Gleitkommazahl. Der Rest (Rundeninfo,
 * eigene Ausrüstung, Waffen am Boden, Türen, Trainingsziele) wird nur übertragen, wenn er sich gegenüber dem
 * zuletzt gesendeten Stand geändert hat. Das setzt eine zuverlässige, geordnete Verbindung voraus (WebSocket);
 * nach Verbindungsabbruch beginnt `SnapWriter.reset()` mit einem vollständigen Stand, und eine Lücke in der
 * Zählung erkennt der `SnapReader` selbst.
 */
export type WireSnap = [Uint8Array, Rest?];

interface Rest {
  /** Rundeninfo, Selbstzustand und Waffen: Änderungen (siehe `diff`) */
  r?: Patch;
  m?: Patch;
  g?: Patch;
  /** Ganze Felder, null = nicht mehr vorhanden */
  x?: Partial<Record<Whole, unknown>>;
}
type Patch = Record<string, unknown>;
type Whole = 'dw' | 'doors' | 'tg' | 'gl' | 'ct' | 'fx' | 'cf' | 'sf';
const WHOLE: Whole[] = ['dw', 'doors', 'tg', 'gl', 'ct', 'fx', 'cf', 'sf'];
/** Schlüssel eines Patches mit der Liste entfernter Felder */
const GONE = '';

const F_KEY = 1,
  F_ME = 2,
  F_NPC = 4,
  F_UTIL = 8,
  F_GROUND = 16;
/** oberstes Bit der Spieler-Flags: es folgen zwei Bytes zum Nachladen */
const HAS_RELOAD = 0x8000;
/** oberstes Bit der Restzeit einer Rauchwolke: Nebel der Bewässerung */
const MIST = 0x8000;
const TAU = Math.PI * 2;
const YAW = 65536 / TAU;
const YAW8 = 256 / TAU;
const PITCH = 20000;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false;
    return true;
  }
  const ka = Object.keys(a),
    kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => same((a as Obj)[k], (b as Obj)[k]));
}
/** Kopie, die spätere Änderungen am Original nicht mitmacht (der Server reicht teils seine eigenen Arrays weiter) */
function copy<T>(v: T): T {
  if (Array.isArray(v)) return v.map(copy) as T;
  if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) as T;
  return v;
}

/** Änderungen von `prev` nach `next`; trägt sie zugleich in `prev` ein. undefined = keine */
function diff(prev: Obj, next: Obj, skip?: ReadonlySet<string>): Patch | undefined {
  let out: Patch | undefined;
  for (const k of Object.keys(next)) {
    if (skip?.has(k)) continue;
    const a = prev[k],
      b = next[k];
    if (b === undefined || same(a, b)) continue;
    if (isObj(a) && isObj(b)) {
      const d = diff(a, b);
      if (d) (out ??= {})[k] = d;
    } else {
      (out ??= {})[k] = b;
      prev[k] = copy(b);
    }
  }
  for (const k of Object.keys(prev))
    if (next[k] === undefined && !skip?.has(k)) {
      delete prev[k];
      (((out ??= {})[GONE] ??= []) as string[]).push(k);
    }
  return out;
}
/** Wendet einen Patch an, ohne frühere Stände zu verändern (die Killcam hebt alte Snapshots auf) */
function patched(prev: Obj, p: Patch | undefined): Obj {
  if (!p) return prev;
  const out = { ...prev };
  for (const [k, v] of Object.entries(p)) {
    if (k === GONE) for (const g of v as string[]) delete out[g];
    else out[k] = isObj(v) && isObj(out[k]) ? patched(out[k] as Obj, v) : v;
  }
  return out;
}

const ME_BIN = new Set(['pos', 'vel', 'onGround', 'yaw', 'pitch', 'gun']);
const GUN_BIN = new Set(['time']);
const ROUND_BIN = new Set(['timeLeft']);

class Bytes {
  buf = new Uint8Array(2048);
  view = new DataView(this.buf.buffer);
  n = 0;
  private need(k: number) {
    if (this.n + k <= this.buf.length) return;
    const b = new Uint8Array(this.buf.length * 2);
    b.set(this.buf);
    this.buf = b;
    this.view = new DataView(b.buffer);
  }
  u8(v: number) {
    this.need(1);
    this.view.setUint8(this.n, v);
    this.n += 1;
  }
  i8(v: number) {
    this.need(1);
    this.view.setInt8(this.n, Math.max(-128, Math.min(127, v)));
    this.n += 1;
  }
  u16(v: number) {
    this.need(2);
    this.view.setUint16(this.n, v);
    this.n += 2;
  }
  i16(v: number) {
    this.need(2);
    this.view.setInt16(this.n, Math.max(-32768, Math.min(32767, v)));
    this.n += 2;
  }
  u32(v: number) {
    this.need(4);
    this.view.setUint32(this.n, v);
    this.n += 4;
  }
  i32(v: number) {
    this.need(4);
    this.view.setInt32(this.n, v);
    this.n += 4;
  }
  f32(v: number) {
    this.need(4);
    this.view.setFloat32(this.n, v);
    this.n += 4;
  }
  f64(v: number) {
    this.need(8);
    this.view.setFloat64(this.n, v);
    this.n += 8;
  }
  /** Position in cm (±327 m) */
  pos(x: number, y: number, z: number, scale = 100) {
    this.i16(Math.round(x * scale));
    this.i16(Math.round(y * scale));
    this.i16(Math.round(z * scale));
  }
  angle(a: number) {
    this.u16(Math.round(a * YAW) & 0xffff);
  }
}

class Cursor {
  private v: DataView;
  n = 0;
  constructor(b: Uint8Array) {
    this.v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  }
  u8() {
    return this.v.getUint8(this.n++);
  }
  i8() {
    return this.v.getInt8(this.n++);
  }
  u16() {
    return this.v.getUint16((this.n += 2) - 2);
  }
  i16() {
    return this.v.getInt16((this.n += 2) - 2);
  }
  u32() {
    return this.v.getUint32((this.n += 4) - 4);
  }
  i32() {
    return this.v.getInt32((this.n += 4) - 4);
  }
  f32() {
    return this.v.getFloat32((this.n += 4) - 4);
  }
  f64() {
    return this.v.getFloat64((this.n += 8) - 8);
  }
  cm() {
    return this.i16() / 100;
  }
  angle() {
    const a = this.u16() / YAW;
    return a > Math.PI ? a - TAU : a;
  }
}

const cs = (v: number) => Math.max(0, Math.min(65535, Math.round(v * 100)));

/** Serverseite: einer je Client */
export class SnapWriter {
  private seq = 0;
  private key = true;
  private r: Obj = {};
  private m: Obj = {};
  private g: Obj = {};
  private x: Partial<Record<Whole, unknown>> = {};
  private readonly out = new Bytes();

  /** Nächste Nachricht enthält wieder den vollständigen Stand (neue oder wiederhergestellte Verbindung) */
  reset() {
    this.key = true;
  }

  write(s: Snapshot): WireSnap {
    if (this.key) {
      this.r = {};
      this.m = {};
      this.g = {};
      this.x = {};
    }
    const b = this.out;
    b.n = 0;
    const me = s.me;
    const util = !!(s.gr?.length || s.sm?.length || s.fi?.length);
    b.u8((this.key ? F_KEY : 0) | (me ? F_ME : 0) | (s.npc?.length ? F_NPC : 0) | (util ? F_UTIL : 0) | (me?.onGround ? F_GROUND : 0));
    b.u16((this.seq = (this.seq + 1) & 0xffff));
    b.u32(s.t);
    b.i32(s.ack);
    b.f32(s.r.timeLeft);
    if (me) {
      for (const v of me.pos) b.f32(v);
      for (const v of me.vel) b.f32(v);
      b.angle(me.yaw);
      b.i16(Math.round(me.pitch * PITCH));
      b.f64(me.gun.time);
    }
    b.u8(s.pl.length);
    for (const p of s.pl) {
      const reload = p[11] !== undefined;
      b.u16(p[0]);
      b.pos(p[1], p[2], p[3]);
      b.angle(p[4]);
      b.i16(Math.round(p[5] * PITCH));
      b.u8(Math.round(p[6] * 100));
      b.u16(p[7] | (reload ? HAS_RELOAD : 0));
      b.u8(p[8]);
      b.u16(Math.min(65535, p[9]));
      b.u8(p[10]);
      if (reload) {
        b.u8(Math.round(p[11]! * 255));
        b.i8(p[12] ?? 0);
      }
    }
    if (s.npc?.length) {
      b.u8(s.npc.length);
      for (const n of s.npc) {
        b.u16(n[0]);
        // Art (3 Bit), Haltung (2 Bit), oberstes Bit: es folgt ein Byte Zustände
        b.u8(n[1] | (n[6] << 3) | (n[8] ? 128 : 0));
        b.pos(n[2], n[3], n[4]);
        b.u8(Math.round(n[5] * YAW8) & 0xff);
        b.u8(Math.max(0, Math.min(255, Math.round(n[7] * 100))));
        if (n[8]) b.u8(n[8]);
      }
    }
    if (util) {
      b.u8(s.gr?.length ?? 0);
      for (const g of s.gr ?? []) {
        b.u16(g[0]);
        b.u8(g[1]);
        b.pos(g[2], g[3], g[4]);
      }
      b.u8(s.sm?.length ?? 0);
      for (const g of s.sm ?? []) {
        b.u16(g[0]);
        b.pos(g[1], g[2], g[3]);
        b.u16(Math.min(MIST - 1, cs(g[4])) | (g[5] ? MIST : 0));
      }
      b.u8(s.fi?.length ?? 0);
      for (const g of s.fi ?? []) {
        b.u16(g[0]);
        b.pos(g[1], g[2], g[3], 1);
        b.u16(Math.max(0, g[4]));
        b.u32(g[5]);
      }
    }
    const rest: Rest = {};
    const r = diff(this.r, s.r as unknown as Obj, ROUND_BIN);
    if (r) rest.r = r;
    if (me) {
      const m = diff(this.m, me as unknown as Obj, ME_BIN);
      if (m) rest.m = m;
      const g = diff(this.g, me.gun as unknown as Obj, GUN_BIN);
      if (g) rest.g = g;
    } else {
      this.m = {};
      this.g = {};
    }
    for (const k of WHOLE) {
      const v = s[k];
      if (same(this.x[k], v)) continue;
      this.x[k] = copy(v);
      (rest.x ??= {})[k] = v ?? null;
    }
    this.key = false;
    const bin = b.buf.slice(0, b.n);
    return Object.keys(rest).length ? [bin, rest] : [bin];
  }
}

/** Browserseite */
export class SnapReader {
  private seq = -1;
  private r: Obj = {};
  private m: Obj = {};
  private g: Obj = {};
  private x: Partial<Record<Whole, unknown>> = {};

  /** Liest eine Nachricht. null = es fehlt etwas davor; dann beim Server einen vollständigen Stand anfordern. */
  read(w: WireSnap): Snapshot | null {
    const c = new Cursor(w[0]);
    const f = c.u8();
    const seq = c.u16();
    if (f & F_KEY) {
      this.r = {};
      this.m = {};
      this.g = {};
      this.x = {};
    } else if (this.seq < 0 || seq !== ((this.seq + 1) & 0xffff)) {
      this.seq = -1;
      return null;
    }
    this.seq = seq;
    const rest = w[1] ?? {};
    const out: Snapshot = { t: c.u32(), ack: c.i32(), me: null, pl: [], r: null as unknown as RoundInfo };
    const timeLeft = Math.round(c.f32() * 100) / 100;
    this.r = patched(this.r, rest.r);
    out.r = { ...(this.r as unknown as RoundInfo), timeLeft };
    if (f & F_ME) {
      const pos: [number, number, number] = [c.f32(), c.f32(), c.f32()];
      const vel: [number, number, number] = [c.f32(), c.f32(), c.f32()];
      const yaw = c.angle(),
        pitch = c.i16() / PITCH,
        time = c.f64();
      this.m = patched(this.m, rest.m);
      this.g = patched(this.g, rest.g);
      out.me = { ...(this.m as unknown as SelfState), pos, vel, onGround: (f & F_GROUND) !== 0, yaw, pitch, gun: { ...(this.g as unknown as SelfState['gun']), time } };
    } else {
      this.m = {};
      this.g = {};
    }
    for (let i = c.u8(); i > 0; i--) {
      const id = c.u16();
      const x = c.cm(),
        y = c.cm(),
        z = c.cm(),
        yaw = c.angle(),
        pitch = c.i16() / PITCH,
        duck = c.u8() / 100,
        fl = c.u16(),
        weapon = c.u8(),
        hp = c.u16(),
        zc = c.u8();
      const row: PlayerSnap = [id, x, y, z, yaw, pitch, duck, fl & ~HAS_RELOAD, weapon, hp, zc];
      if (fl & HAS_RELOAD) row.push(c.u8() / 255, c.i8());
      out.pl.push(row);
    }
    if (f & F_NPC) {
      out.npc = [];
      for (let i = c.u8(); i > 0; i--) {
        const id = c.u16(),
          k = c.u8(),
          x = c.cm(),
          y = c.cm(),
          z = c.cm(),
          a = c.u8() / YAW8,
          hp = c.u8() / 100;
        const row: NpcSnap = [id, k & 7, x, y, z, a > Math.PI ? a - TAU : a, (k >> 3) & 3, hp];
        if (k & 128) row.push(c.u8());
        out.npc.push(row);
      }
    }
    if (f & F_UTIL) {
      const gr: GrenadeSnap[] = [],
        sm: SmokeSnap[] = [],
        fi: FireSnap[] = [];
      for (let i = c.u8(); i > 0; i--) gr.push([c.u16(), c.u8(), c.cm(), c.cm(), c.cm()]);
      for (let i = c.u8(); i > 0; i--) {
        const id = c.u16(),
          x = c.cm(),
          y = c.cm(),
          z = c.cm(),
          left = c.u16();
        sm.push(left & MIST ? [id, x, y, z, (left & (MIST - 1)) / 100, 1] : [id, x, y, z, left / 100]);
      }
      for (let i = c.u8(); i > 0; i--) fi.push([c.u16(), c.i16(), c.i16(), c.i16(), c.u16(), c.u32()]);
      if (gr.length) out.gr = gr;
      if (sm.length) out.sm = sm;
      if (fi.length) out.fi = fi;
    }
    for (const k of WHOLE) {
      if (rest.x && k in rest.x) this.x = { ...this.x, [k]: rest.x[k] ?? undefined };
      if (this.x[k] !== undefined) (out as unknown as Obj)[k] = this.x[k];
    }
    return out;
  }
}

// ------------------------------------------------------------------ Ereignisse

/**
 * Häufige Ereignisse als Zeilen aus Ganzzahlen (Zentimeter), seltene unverändert als Objekt.
 * Im Zombie-Modus sind Schüsse und Einschläge sonst fast so groß wie die Snapshots selbst.
 */
export type WireEvent = SimEvent | [string, ...unknown[]];
const cm = (v: number) => Math.round(v * 100);

export function packEvents(list: readonly SimEvent[]): WireEvent[] {
  return list.map((e): WireEvent => {
    switch (e.e) {
      case 'shot':
        return ['s', e.p, e.w, ...e.o.map(cm), ...e.h.flatMap((h) => h.map(cm))];
      case 'impact':
        return ['i', cm(e.x), cm(e.y), cm(e.z), cm(e.nx), cm(e.ny), cm(e.nz), e.m];
      case 'snd':
        return e.p === undefined ? ['d', e.s, cm(e.x), cm(e.y), cm(e.z)] : ['d', e.s, cm(e.x), cm(e.y), cm(e.z), e.p];
      case 'hit':
        return ['h', e.a, e.v, e.d, e.r, (e.k ? 1 : 0) | (e.npc ? 2 : 0), cm(e.x), cm(e.y), cm(e.z), e.c ?? 0, e.n ?? 0];
      default:
        return e;
    }
  });
}

export function unpackEvents(list: readonly WireEvent[]): SimEvent[] {
  return list.map((w): SimEvent => {
    if (!Array.isArray(w)) return w;
    const n = w as unknown as number[];
    const at = (i: number): [number, number, number] => [n[i] / 100, n[i + 1] / 100, n[i + 2] / 100];
    switch (w[0]) {
      case 's': {
        const h: [number, number, number][] = [];
        for (let i = 6; i < w.length; i += 3) h.push(at(i));
        return { e: 'shot', p: n[1], w: n[2], o: at(3), h };
      }
      case 'i':
        return { e: 'impact', x: n[1] / 100, y: n[2] / 100, z: n[3] / 100, nx: n[4] / 100, ny: n[5] / 100, nz: n[6] / 100, m: w[7] as Extract<SimEvent, { e: 'impact' }>['m'] };
      case 'd':
        return { e: 'snd', s: w[1] as SoundId, x: n[2] / 100, y: n[3] / 100, z: n[4] / 100, ...(w.length > 5 ? { p: n[5] } : null) };
      default:
        return {
          e: 'hit',
          a: n[1],
          v: n[2],
          d: n[3],
          r: w[4] as HitRegion,
          k: (n[5] & 1) !== 0,
          x: n[6] / 100,
          y: n[7] / 100,
          z: n[8] / 100,
          ...(n[5] & 2 ? { npc: true } : null),
          ...(n[9] ? { c: n[9] as 1 | 2 | 3 | 4 } : null),
          ...(n[10] ? { n: n[10] } : null),
        };
    }
  });
}

// ------------------------------------------------------------------ Punktetafel

/** Geänderte Zeilen der Punktetafel; k = vollständiger Stand, o = Reihenfolge/Menge der Spieler hat sich geändert */
export interface WireRoster {
  k?: 1;
  o?: number[];
  d: [number, Patch][];
}

/** Serverseite: einer je Client. write() liefert null, wenn sich nichts geändert hat. */
export class RosterWriter {
  private rows = new Map<number, Obj>();
  private order: number[] = [];
  private key = true;
  reset() {
    this.key = true;
  }
  write(list: readonly RosterEntry[]): WireRoster | null {
    const out: WireRoster = { d: [] };
    if (this.key) {
      this.rows.clear();
      this.order = [];
      out.k = 1;
    }
    const ids = list.map((r) => r.id);
    if (!same(ids, this.order)) {
      out.o = this.order = ids;
      for (const id of [...this.rows.keys()]) if (!ids.includes(id)) this.rows.delete(id);
    }
    for (const r of list) {
      let prev = this.rows.get(r.id);
      if (!prev) this.rows.set(r.id, (prev = {}));
      const d = diff(prev, r as unknown as Obj);
      if (d) out.d.push([r.id, d]);
    }
    this.key = false;
    return out.k || out.o || out.d.length ? out : null;
  }
}

/** Browserseite; liefert immer die vollständige Liste (null, solange noch kein vollständiger Stand da ist) */
export class RosterReader {
  private rows = new Map<number, Obj>();
  private order: number[] | null = null;
  read(w: WireRoster): RosterEntry[] | null {
    if (w.k) {
      this.rows.clear();
      this.order = [];
    }
    if (!this.order) return null;
    if (w.o) this.order = w.o;
    for (const [id, p] of w.d) this.rows.set(id, patched(this.rows.get(id) ?? {}, p));
    for (const id of [...this.rows.keys()]) if (!this.order.includes(id)) this.rows.delete(id);
    return this.order.map((id) => this.rows.get(id)).filter((r) => r !== undefined) as unknown as RosterEntry[];
  }
}
