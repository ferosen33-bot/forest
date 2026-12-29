import { MATERIALS, type MaterialId } from '@strike/shared';
import { Place, type SoundField } from './spatial';

/**
 * Echos von den echten Wänden: Schüsse und Explosionen kommen verzögert, dumpfer und aus der richtigen Richtung zurück.
 *
 * Alle 0,4 s messen Strahlen rund um das Ohr, wo in der Nähe eine Wand dem Hörer zugewandt steht. Die vier kräftigsten
 * werden zu festen Echo-Wegen (Laufzeit hin und zurück, Höhenverlust nach Weg und Material, Richtung der Wand). In einer
 * Gasse schlägt es deshalb links und rechts zurück, auf dem Platz von der Häuserzeile gegenüber, in der Ebene gar nicht.
 */
type Vec = { x: number; y: number; z: number };
export interface EchoWorld {
  raycast(o: Vec, d: Vec, maxT: number, opts?: { ignoreShootThrough?: boolean }): { t: number; nx: number; ny: number; nz: number; mat: MaterialId } | null;
}
export interface Echo {
  /** Punkt an der Wand */
  at: Vec;
  /** Laufzeit hin und zurück (s) */
  delay: number;
  gain: number;
  /** Tiefpass (Hz) */
  lp: number;
}

export const ECHOES = 4;
const RANGE = 85;
/** näher ist es kein Echo, sondern Raumklang (den macht der Hall) */
const NEAR = 5;
const RAYS = 16;
/** Rückwurf je Oberfläche: Anteil und Höhen */
const BOUNCE: Record<string, [number, number]> = { stone: [0.85, 1], tile: [0.9, 1.1], metal: [0.8, 1.2], glass: [0.8, 1.15], wood: [0.6, 0.75], dirt: [0.3, 0.5], snow: [0.15, 0.4] };

export function findEchoes(world: EchoWorld, ear: Vec): Echo[] {
  const hits: (Echo & { a: number })[] = [];
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2;
    const d = { x: Math.cos(a), y: 0.06, z: Math.sin(a) };
    const h = world.raycast(ear, d, RANGE, { ignoreShootThrough: true });
    if (!h || h.t < NEAR) continue;
    // Nur Flächen, die den Schall zurückwerfen statt ihn an einem vorbei zu lenken
    const face = -(h.nx * d.x + h.nz * d.z);
    if (face < 0.5) continue;
    const [k, b] = BOUNCE[MATERIALS[h.mat]?.surface ?? 'stone'] ?? BOUNCE.stone;
    hits.push({ a, at: { x: ear.x + d.x * h.t, y: ear.y + 1.5, z: ear.z + d.z * h.t }, delay: (2 * h.t) / 343, gain: k * face * (14 / (14 + h.t)), lp: Math.round(Math.max(900, 6200 * b * Math.exp(-h.t / 45))) });
  }
  hits.sort((p, q) => q.gain - p.gain);
  const out: typeof hits = [];
  for (const h of hits) {
    if (out.length === ECHOES) break;
    // eine lange Mauer ist ein Echo, nicht fünf
    if (out.some((o) => Math.abs(Math.atan2(Math.sin(h.a - o.a), Math.cos(h.a - o.a))) < 0.9 || Math.abs(h.delay - o.delay) < 0.006)) continue;
    out.push(h);
  }
  return out.map(({ at, delay, gain, lp }) => ({ at, delay, gain, lp }));
}

interface Tap {
  delay: DelayNode;
  lp: BiquadFilterNode;
  gain: GainNode;
  place: Place;
  now: Echo | null;
  /** bis dahin wird gerade umgeschaltet */
  busy: number;
}

/** Die Echo-Wege als Klangkette: `input` → Verzögerung → Tiefpass → Richtung → Ziel */
export class EchoField {
  readonly input: GainNode;
  private readonly taps: Tap[] = [];
  /** Gesamtstärke (Klangbild, drinnen schwächer) */
  level = 1;

  constructor(
    private readonly ctx: BaseAudioContext,
    field: SoundField,
    dst: AudioNode,
  ) {
    this.input = ctx.createGain();
    this.input.channelCount = 1;
    this.input.channelCountMode = 'explicit';
    for (let i = 0; i < ECHOES; i++) {
      const delay = ctx.createDelay(0.6),
        lp = ctx.createBiquadFilter(),
        gain = ctx.createGain(),
        place = new Place(field, { x: 0, y: 0, z: 0 }, { ref: 1, roll: 0 });
      lp.type = 'lowpass';
      lp.Q.value = 0.3;
      gain.gain.value = 0;
      this.input.connect(delay).connect(lp).connect(gain).connect(place.input);
      place.connect(dst);
      this.taps.push({ delay, lp, gain, place, now: null, busy: 0 });
    }
  }

  /** Neue Messung übernehmen: Nahe Änderungen gleiten, eine andere Wand wird aus- und wieder eingeblendet */
  update(list: readonly Echo[]) {
    const t = this.ctx.currentTime;
    const rest = [...list];
    const jobs: [Tap, Echo | null][] = [];
    // jeder Weg behält möglichst seine Wand
    for (const tap of this.taps) {
      const i = tap.now ? rest.findIndex((e) => Math.abs(e.delay - tap.now!.delay) < tap.now!.delay * 0.12 + 0.004 && dist(e.at, tap.now!.at) < 14) : -1;
      jobs.push([tap, i < 0 ? null : rest.splice(i, 1)[0]]);
    }
    for (const j of jobs) {
      const [tap, same] = j;
      if (t < tap.busy) continue;
      if (same) {
        tap.delay.delayTime.setTargetAtTime(same.delay, t, 0.3);
        tap.lp.frequency.setTargetAtTime(same.lp, t, 0.2);
        tap.gain.gain.setTargetAtTime(same.gain * this.level, t, 0.15);
        tap.place.move(same.at, 0.15);
        tap.now = same;
        continue;
      }
      const next = rest.shift() ?? null;
      if (!next && !tap.now) continue;
      tap.gain.gain.setTargetAtTime(0, t, 0.04);
      tap.now = next;
      if (!next) continue;
      const u = t + 0.22;
      tap.delay.delayTime.setValueAtTime(next.delay, u);
      tap.lp.frequency.setValueAtTime(next.lp, u);
      tap.place.move(next.at, 0, u);
      tap.gain.gain.setTargetAtTime(next.gain * this.level, u + 0.01, 0.08);
      tap.busy = u + 0.1;
    }
  }

  get active(): Echo[] {
    return this.taps.flatMap((t) => (t.now ? [t.now] : []));
  }

  release() {
    this.input.disconnect();
    for (const t of this.taps) t.place.release();
  }
}
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
