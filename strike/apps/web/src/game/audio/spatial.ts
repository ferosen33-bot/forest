/**
 * Raumklang: Wohin ein Geräusch gehört, hängt davon ab, womit man zuhört.
 *
 * - Kopfhörer: HRTF des Browsers (Laufzeit und Klangfarbe wie am echten Kopf, auch hinten und oben).
 * - Zwei Boxen: reine Pegelunterschiede. HRTF klingt über Boxen hohl, weil jedes Ohr beide Boxen hört.
 * - 5.1 / 7.1: echter Mehrkanalton. Jede Quelle liegt zwischen den zwei Lautsprechern, die ihr am nächsten stehen
 *   (Vektorpanorama), Quellen über einem verteilen sich auf alle. WebAudio kennt dafür keinen fertigen Knoten.
 *
 * Der Browser meldet mit `destination.maxChannelCount`, wie viele Kanäle das Ausgabegerät annimmt.
 */
export type AudioOutput = 'auto' | 'headphones' | 'stereo' | 'surround';
export type OutputMode = 'headphones' | 'stereo' | '5.1' | '7.1';

type Vec = { x: number; y: number; z: number };

/** Ausgabe wählen: „Automatisch“ nimmt Surround, wenn das Gerät genug Kanäle hat, sonst Kopfhörer */
export function outputMode(want: AudioOutput, channels: number): OutputMode {
  if (want === 'stereo') return 'stereo';
  if (want !== 'headphones' && channels >= 6) return channels >= 8 ? '7.1' : '5.1';
  return want === 'surround' ? 'stereo' : 'headphones';
}
export const channelsOf = (m: OutputMode) => (m === '7.1' ? 8 : m === '5.1' ? 6 : 2);

export interface Speaker {
  /** Kanal des Ausgangs */
  ch: number;
  /** Richtung in Grad, rechts positiv, 0 = vorn */
  az: number;
  name: string;
}
const FRONT: Speaker[] = [
  { ch: 0, az: -30, name: 'Vorn links' },
  { ch: 2, az: 0, name: 'Mitte' },
  { ch: 1, az: 30, name: 'Vorn rechts' },
];
/**
 * Lautsprecher im Uhrzeigersinn. Reihenfolge der Kanäle wie bei Windows: vorn links/rechts, Mitte, Bass, hinten links/rechts,
 * seitlich links/rechts (mit einem 7.1-Ausgang nachgemessen). Manche Treiber vertauschen Seite und hinten: `swap`.
 */
export function speakersOf(mode: '5.1' | '7.1', swap = false): Speaker[] {
  if (mode === '5.1') return [{ ch: 4, az: -110, name: 'Hinten links' }, ...FRONT, { ch: 5, az: 110, name: 'Hinten rechts' }];
  const back = swap ? 6 : 4,
    side = swap ? 4 : 6;
  return [
    { ch: back, az: -145, name: 'Hinten links' },
    { ch: side, az: -90, name: 'Seite links' },
    ...FRONT,
    { ch: side + 1, az: 90, name: 'Seite rechts' },
    { ch: back + 1, az: 145, name: 'Hinten rechts' },
  ];
}
/** Kanal des Basslautsprechers */
export const LFE = 3;

const RAD = Math.PI / 180;
/**
 * Anteil je Lautsprecher (Reihenfolge wie `sp`) für eine Quelle in Richtung `az` (Bogenmaß, rechts positiv) und Höhe `el`.
 * Die Summe der Leistungen ist immer 1, eine Quelle klingt also rundherum gleich laut. `spread` 0..1: so breit steht sie im Raum.
 */
export function speakerGains(az: number, el: number, sp: readonly Speaker[], out: number[] = [], spread = 0): number[] {
  const n = sp.length;
  for (let i = 0; i < n; i++) out[i] = 0;
  const deg = ((((az / RAD + 180) % 360) + 360) % 360) - 180;
  let b = sp.findIndex((s) => s.az > deg);
  if (b < 0) b = 0;
  const a = (b + n - 1) % n;
  const from = sp[a].az,
    span = (((sp[b].az - from) % 360) + 360) % 360,
    x = (((deg - from) % 360) + 360) % 360;
  const ga = Math.sin((span - x) * RAD),
    gb = Math.sin(x * RAD);
  const len = Math.hypot(ga, gb) || 1;
  out[a] = Math.max(0, ga / len);
  out[b] = Math.max(0, gb / len);
  // Über oder unter dem Ohr gibt es keinen Lautsprecher: gleichmäßig verteilen
  const up = Math.max(spread, Math.sin(el) ** 2);
  if (up > 0.001) for (let i = 0; i < n; i++) out[i] = Math.sqrt((1 - up) * out[i] ** 2 + up / n);
  return out;
}

/** Richtung einer Quelle aus Sicht des Hörers */
export function bearing(ear: Vec, fwd: Vec, p: Vec): { az: number; el: number; dist: number } {
  const dx = p.x - ear.x,
    dy = p.y - ear.y,
    dz = p.z - ear.z;
  const flat = Math.hypot(dx, dz);
  return { az: Math.atan2(dz * fwd.x - dx * fwd.z, dx * fwd.x + dz * fwd.z), el: Math.atan2(dy, flat), dist: Math.hypot(flat, dy) };
}

/** Abfall mit der Entfernung wie `distanceModel = 'inverse'` */
export const falloff = (d: number, ref: number, roll: number) => ref / (ref + roll * Math.max(0, d - ref));

/**
 * Kanäle fest einstellen. Bei 7.1 kennt WebAudio keine Umrechnung von Mono: Der Ton käme nur links. Deshalb laufen alle
 * Sammelschienen mit fester Kanalzahl und alles ohne Ort geht vorher als Stereo hinein (`toStereo`).
 */
export function setChannels(n: AudioNode, count: number) {
  n.channelCount = count;
  n.channelCountMode = 'explicit';
  n.channelInterpretation = 'speakers';
}
export const toStereo = <T extends AudioNode>(n: T): T => (setChannels(n, 2), n);

export interface PlaceOpts {
  ref: number;
  roll: number;
  max?: number;
  /** Breite 0..1 bei Surround (Wind, Stadt: nicht aus einem Punkt) */
  spread?: number;
  /** so lange (s) der Kopfdrehung nachführen; ohne = bis `release()` */
  life?: number;
}

/**
 * Ort eines Geräuschs in der Welt. Gemessen mit Rauschen aus acht Richtungen sind alle Ausgabearten im Mittel gleich laut
 * (0,4 dB Unterschied), eigene und fremde Geräusche stehen also überall im gleichen Verhältnis.
 */
export class Place {
  /** hier hinein geht der Klang */
  readonly input: AudioNode;
  private readonly panner: PannerNode | null = null;
  private readonly merger: ChannelMergerNode | null = null;
  private readonly gains: GainNode[] = [];
  private readonly now: number[] = [];
  readonly until: number;

  constructor(
    private readonly field: SoundField,
    public pos: Vec,
    private readonly o: PlaceOpts,
  ) {
    const ctx = field.ctx;
    this.until = o.life ? ctx.currentTime + o.life : Infinity;
    if (!field.speakers) {
      const p = (this.panner = ctx.createPanner());
      p.panningModel = field.mode === 'stereo' ? 'equalpower' : 'HRTF';
      p.distanceModel = 'inverse';
      p.refDistance = o.ref;
      p.rolloffFactor = o.roll;
      if (o.max) p.maxDistance = o.max;
      if (p.positionX) {
        p.positionX.value = pos.x;
        p.positionY.value = pos.y;
        p.positionZ.value = pos.z;
      } else p.setPosition(pos.x, pos.y, pos.z);
      this.input = p;
      return;
    }
    const g = ctx.createGain();
    setChannels(g, 1);
    this.input = g;
    this.merger = ctx.createChannelMerger(channelsOf(field.mode));
    const v = this.levels();
    field.speakers.forEach((s, i) => {
      const k = ctx.createGain();
      k.gain.value = this.now[i] = v[i];
      g.connect(k).connect(this.merger!, 0, s.ch);
      this.gains.push(k);
    });
    field.live.add(this);
  }

  connect<T extends AudioNode>(dst: T): T {
    (this.panner ?? this.merger)!.connect(dst);
    return dst;
  }

  move(pos: Vec, tau = 0.05, at = this.field.ctx.currentTime) {
    this.pos = pos;
    const p = this.panner;
    if (!p) return this.follow(tau, at);
    if (!p.positionX) return p.setPosition(pos.x, pos.y, pos.z);
    for (const [q, v] of [[p.positionX, pos.x], [p.positionY, pos.y], [p.positionZ, pos.z]] as const) tau ? q.setTargetAtTime(v, at, tau) : q.setValueAtTime(v, at);
  }

  private levels(): number[] {
    const f = this.field,
      { az, el, dist } = bearing(f.ear, f.fwd, this.pos);
    const g = speakerGains(az, el, f.speakers!, SCRATCH, this.o.spread),
      k = falloff(dist, this.o.ref, this.o.roll);
    for (let i = 0; i < g.length; i++) g[i] *= k;
    return g;
  }

  /** Anteile der Lautsprecher nachführen (Kopf gedreht, Quelle gewandert) */
  follow(tau = 0.012, at = this.field.ctx.currentTime) {
    if (!this.gains.length) return;
    const v = this.levels();
    for (let i = 0; i < this.gains.length; i++) {
      if (Math.abs(v[i] - this.now[i]) < 0.003) continue;
      this.gains[i].gain.setTargetAtTime(v[i], at, tau || 0.001);
      this.now[i] = v[i];
    }
  }

  release() {
    this.field.live.delete(this);
    (this.panner ?? this.merger)!.disconnect();
  }
}
const SCRATCH: number[] = [];

/** Hörer und Ausgabeart; führt bei Surround alle Quellen der Blickrichtung nach */
export class SoundField {
  mode: OutputMode = 'headphones';
  /** nur bei Surround */
  speakers: Speaker[] | null = null;
  ear: Vec = { x: 0, y: 0, z: 0 };
  fwd: Vec = { x: 0, y: 0, z: -1 };
  readonly live = new Set<Place>();

  constructor(readonly ctx: BaseAudioContext) {}

  configure(mode: OutputMode, swap: boolean) {
    this.mode = mode;
    this.speakers = mode === '5.1' || mode === '7.1' ? speakersOf(mode, swap) : null;
    this.live.clear();
  }

  listen(ear: Vec, fwd: Vec) {
    this.ear = ear;
    this.fwd = fwd;
    const t = this.ctx.currentTime;
    for (const p of this.live)
      if (t > p.until) this.live.delete(p);
      else p.follow();
  }
}
