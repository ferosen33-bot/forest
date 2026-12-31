import { isNight, islandHour, type Vec3 } from '@strike/shared';
import { islandClock } from '../islandClock';
import { getBuffer } from '../render/download';
import { PIECES, type Piece, type PieceId } from './musicManifest.gen';

/**
 * Musik: Titelbild, Radio der Insel (Tag- und Nachtprogramm), Musikbox der Harbor Bar und kurze Stücke für Szenen.
 * Im Match läuft keine Musik unter den Runden, damit man Schritte hört.
 *
 * Kein Stück wird im Ganzen ausgepackt (vier Minuten wären 90 MB): Ein `Reel` reiht Abschnitte von knapp 8 s aneinander.
 * Alle Dateien haben gleich große MP3-Rahmen ohne Bit-Reservoir (tools/assets/prepare_music.py), deshalb lässt sich an
 * jedem Rahmen ansetzen.
 */
export const FRAME_BYTES = 384;
export const FRAME_S = 0.024;
const CHUNK = 320;
/** Rahmen, die der Dekoder zum Einschwingen braucht */
const WARM = 4;
/** Verzug des MP3-Verfahrens (Kodierer 576 + Dekoder 529 Proben) */
const DELAY = 1105 / 48000;
/** Pause zwischen zwei Stücken im Radio */
export const GAP = 2.5;

const has = (id: PieceId) => !import.meta.env.VITE_OFFLINE_ONLY || 'tester' in PIECES[id];
const program = (...l: PieceId[]) => l.filter(has);
export const PROGRAMS = {
  day: program('backtothesea', 'blueskies', 'maalhos', 'rooftops'),
  night: program('longday', 'citylights', 'oceanmemory', 'lostcity'),
  bar: program('bustedjazz', 'ghostsurf', 'jazz3', 'makefunk', 'electricdreams', 'unwind'),
} as const satisfies Record<string, readonly PieceId[]>;
export type ProgramId = keyof typeof PROGRAMS;

/** Reihenfolge eines Durchlaufs: gemischt, für alle gleich, nie zweimal dasselbe Stück hintereinander */
export function order(list: readonly PieceId[], round: number): PieceId[] {
  const mix = (r: number) => {
    const l = [...list];
    let s = (r * 2654435761 + 12345) >>> 0;
    for (let i = l.length - 1; i > 0; i--) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      const j = s % (i + 1);
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };
  if (list.length < 3) return [...list];
  const l = mix(round);
  // Das letzte Stück des Vorgängers darf nicht vorn stehen; der tauscht selbst nur vorn und in der Mitte, nie am Ende
  if (mix(round - 1)[l.length - 1] === l[0]) [l[0], l[1]] = [l[1], l[0]];
  return l;
}

/** Welches Stück eines Programms gerade läuft und an welcher Stelle; bei allen gleich, weil nur die Uhr zählt */
export function onAir(list: readonly PieceId[], ms: number): { id: PieceId; at: number } {
  const len = list.reduce((s, id) => s + PIECES[id].s + GAP, 0),
    t = ms / 1000,
    round = Math.floor(t / len);
  let at = t - round * len;
  for (const id of order(list, round)) {
    if (at < PIECES[id].s + GAP) return { id, at };
    at -= PIECES[id].s + GAP;
  }
  return { id: list[0], at: 0 };
}

/** Ein laufendes Stück */
class Reel {
  private next: number;
  private when: number;
  private data: ArrayBuffer | null = null;
  private busy = false;
  private live = new Set<AudioBufferSourceNode>();
  private timer: ReturnType<typeof setInterval>;
  readonly gain: GainNode;
  done = false;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    readonly id: PieceId,
    at: number,
    fade: number,
    private loop: boolean,
    private onEnd: () => void,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.gain.setTargetAtTime(1, ctx.currentTime, Math.max(0.005, fade / 3));
    this.gain.connect(out);
    this.next = Math.max(0, Math.floor(at / FRAME_S));
    this.when = 0;
    const from = ctx.currentTime;
    void getBuffer(`music/${id}.mp3`, { later: true })
      .then((b) => {
        // Ladezeit überspringen, damit das Radio bei allen an derselben Stelle ist
        if (!loop && at > 0) this.next += Math.round((ctx.currentTime - from) / FRAME_S);
        this.data = b;
        void this.fill();
      })
      .catch((e: unknown) => {
        console.warn('Musik nicht geladen:', e);
        this.stop(0.01);
      });
    this.timer = setInterval(() => void this.fill(), 1000);
  }

  private async fill() {
    const { ctx, data } = this;
    if (!data || this.busy || this.done || (this.when && this.when - ctx.currentTime > CHUNK * FRAME_S)) return;
    const frames = Math.floor(data.byteLength / FRAME_BYTES);
    if (this.next >= frames) {
      if (this.loop) this.next = 0;
      else {
        if (ctx.currentTime > this.when) this.stop(0.01);
        return;
      }
    }
    this.busy = true;
    const a = this.next,
      b = Math.min(frames, a + CHUNK),
      first = Math.max(0, a - WARM);
    try {
      const buf = await ctx.decodeAudioData(data.slice(first * FRAME_BYTES, Math.min(frames, b + 3) * FRAME_BYTES));
      if (this.done) return;
      // Ein Rahmen Überlappung: beide Seiten sind dieselbe Aufnahme, die Rampen ergeben zusammen immer 1
      const t = this.when > ctx.currentTime ? this.when : ctx.currentTime + 0.03,
        cold = this.when === 0 || this.when <= ctx.currentTime,
        len = (b - a) * FRAME_S;
      const src = ctx.createBufferSource(),
        g = ctx.createGain();
      src.buffer = buf;
      g.gain.setValueAtTime(cold ? 1 : 0, t);
      if (!cold) g.gain.linearRampToValueAtTime(1, t + FRAME_S);
      if (b < frames) {
        g.gain.setValueAtTime(1, t + len);
        g.gain.linearRampToValueAtTime(0, t + len + FRAME_S);
      }
      src.connect(g).connect(this.gain);
      src.start(t, (a - first) * FRAME_S + DELAY, len + FRAME_S);
      this.live.add(src);
      src.onended = () => {
        this.live.delete(src);
        g.disconnect();
      };
      this.when = t + len;
      this.next = b;
    } finally {
      this.busy = false;
    }
    void this.fill();
  }

  stop(fade: number) {
    if (this.done) return;
    this.done = true;
    clearInterval(this.timer);
    const t = this.ctx.currentTime;
    this.gain.gain.cancelScheduledValues(t);
    this.gain.gain.setTargetAtTime(0, t, Math.max(0.005, fade / 4));
    for (const s of this.live) s.stop(t + fade);
    setTimeout(() => this.gain.disconnect(), fade * 1000 + 200);
    this.data = null;
    this.onEnd();
  }
}

export type SceneId = 'entrance' | 'win' | 'lose' | 'boss';
const SCENES: Record<SceneId, { id: PieceId; gain: number; loop?: boolean }> = {
  entrance: { id: 'simulacra', gain: 1 },
  win: { id: 'victorlux', gain: 1 },
  lose: { id: 'undertow', gain: 1 },
  boss: { id: 'juggernaut', gain: 0.8, loop: true },
};
export type MusicPlace = 'off' | 'title' | 'island';
/** Was gerade läuft, für die Einblendung */
export interface OnAirNow {
  id: PieceId;
  piece: Piece;
  from: 'title' | 'radio' | 'bar';
}

/** Hier spielt die Musikbox; hörbar bis `far` */
export interface MusicSpot {
  pos: Vec3;
  near: number;
  far: number;
}

export class MusicDesk {
  private ctx: AudioContext | null = null;
  private bus!: AudioNode;
  private place: MusicPlace = 'off';
  private enabled = true;
  private scene: { id: SceneId; reel: Reel } | null = null;
  private title: Reel | null = null;
  private radio: { prog: ProgramId; reel: Reel } | null = null;
  private bar: Reel | null = null;
  private radioGain!: GainNode;
  private barGain!: GainNode;
  private barTone!: BiquadFilterNode;
  private barPan!: StereoPannerNode;
  private spot: MusicSpot | null = null;
  private near = 0;
  private last: OnAirNow | null = null;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;

  attach(ctx: AudioContext, bus: AudioNode) {
    this.ctx = ctx;
    this.bus = bus;
    this.radioGain = ctx.createGain();
    this.radioGain.gain.value = 0.62;
    this.radioGain.connect(bus);
    this.barGain = ctx.createGain();
    this.barGain.gain.value = 0;
    this.barTone = ctx.createBiquadFilter();
    this.barTone.type = 'lowpass';
    this.barTone.frequency.value = 900;
    this.barPan = ctx.createStereoPanner();
    this.barTone.connect(this.barPan).connect(this.barGain).connect(bus);
    this.refresh();
  }

  /** Musik in den Einstellungen an oder aus */
  enable(on: boolean) {
    if (on === this.enabled) return;
    this.enabled = on;
    this.refresh();
  }
  go(place: MusicPlace, spot: MusicSpot | null = null) {
    this.spot = spot;
    if (place === this.place) return;
    this.place = place;
    if (place !== 'island') this.near = 0;
    this.refresh();
  }
  get playing() {
    return !!(this.title ?? this.radio ?? this.bar ?? this.scene);
  }

  private refresh() {
    clearInterval(this.timer);
    if (!this.ctx) return;
    const on = this.enabled && this.place !== 'off';
    if (this.place !== 'title' || !on) this.title = (this.title?.stop(2), null);
    if (this.place !== 'island' || !on) {
      this.radio = (this.radio?.reel.stop(1.6), null);
      this.bar = (this.bar?.stop(1), null);
    }
    if (!this.enabled) this.sceneStop(0.3);
    if (on) {
      this.tick();
      this.timer = setInterval(() => this.tick(), 500);
    }
    this.tell();
  }

  private tick() {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') return;
    if (this.place === 'title') {
      this.title ??= new Reel(ctx, this.bus, 'neon', 0, 1.5, true, () => {});
      return this.tell();
    }
    const now = islandClock.now(),
      prog: ProgramId = isNight(islandHour(now)) ? 'night' : 'day';
    if (this.radio && this.radio.prog !== prog) this.radio = (this.radio.reel.stop(5), null);
    this.radio = this.follow(this.radio?.reel ?? null, prog, now, this.radioGain, (reel) => ({ prog, reel }));
    if (this.near > 0.01 || this.bar) {
      if (this.near <= 0.01) this.bar = (this.bar?.stop(1), null);
      else this.bar = this.follow(this.bar, 'bar', now, this.barTone, (r) => r);
    }
    this.tell();
  }
  /** Hält ein Programm am Laufen: gleiches Stück weiter, sonst das nächste */
  private follow<T>(reel: Reel | null, prog: ProgramId, now: number, out: AudioNode, wrap: (r: Reel) => T): T | null {
    const { id, at } = onAir(PROGRAMS[prog], now);
    if (reel && !reel.done && reel.id === id) return wrap(reel);
    if (at > PIECES[id].s - 3) return reel && !reel.done ? wrap(reel) : null;
    reel?.stop(1.5);
    return wrap(new Reel(this.ctx!, out, id, at, at < 1 ? 0.05 : 1.2, false, () => {}));
  }

  /** Standort und Blickrichtung des Spielers auf der Insel */
  listen(p: Vec3, fwd: Vec3) {
    if (!this.ctx || !this.spot || this.place !== 'island') return;
    const { pos, near, far } = this.spot,
      dx = pos.x - p.x,
      dz = pos.z - p.z,
      d = Math.hypot(dx, dz, (pos.y - p.y) * 2),
      k = Math.min(1, Math.max(0, (far - d) / (far - near)));
    this.near = k * k;
    const t = this.ctx.currentTime,
      side = d < 0.1 ? 0 : (dz * fwd.x - dx * fwd.z) / (d * (Math.hypot(fwd.x, fwd.z) || 1));
    this.barGain.gain.setTargetAtTime(this.near * 0.95, t, 0.2);
    this.barTone.frequency.setTargetAtTime(700 * 24 ** (k * k), t, 0.2);
    this.barPan.pan.setTargetAtTime(side * 0.7 * (1 - k * k), t, 0.1);
    this.radioGain.gain.setTargetAtTime(0.62 * (1 - 0.92 * Math.min(1, this.near * 1.6)), t, 0.35);
  }

  /** Kurzes Stück für eine Szene; ersetzt ein laufendes. false = Musik aus oder Ton noch gesperrt */
  sceneStart(id: SceneId): boolean {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return false;
    if (this.scene?.id === id && !this.scene.reel.done) return true;
    this.sceneStop(0.8);
    const s = SCENES[id],
      g = this.ctx.createGain();
    g.gain.value = s.gain;
    g.connect(this.bus);
    this.scene = { id, reel: new Reel(this.ctx, g, s.id, 0, 0.05, !!s.loop, () => setTimeout(() => g.disconnect(), 3000)) };
    return true;
  }
  sceneStop(fade = 1.6, only?: SceneId) {
    if (!this.scene || (only && this.scene.id !== only)) return;
    this.scene.reel.stop(fade);
    this.scene = null;
  }

  private tell() {
    const pick = this.title ? ([this.title, 'title'] as const) : this.bar && this.near > 0.3 ? ([this.bar, 'bar'] as const) : this.radio ? ([this.radio.reel, 'radio'] as const) : null;
    const next = pick && !pick[0].done ? { id: pick[0].id, piece: PIECES[pick[0].id] as Piece, from: pick[1] } : null;
    if (next?.id === this.last?.id && next?.from === this.last?.from) return;
    this.last = next;
    for (const l of this.listeners) l();
  }
  readonly now = () => this.last;
  readonly subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
}
