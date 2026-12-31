import { MATERIALS, type MaterialId, type RadioId, type SurfaceClass, type ThemeId, type WeaponDef } from '@strike/shared';
import { settings } from '../../settings';
import { getBuffer } from '../render/download';
import { SOUND_MANIFEST, type SoundSprite } from './soundManifest.gen';
import { MUSIC, RADIO_TEXT, RADIO_VOICES } from './radioManifest.gen';
import { AMBIENCE_MANIFEST } from './ambienceManifest.gen';
import { AMBIENCE_PRESETS, enclosureFilter, type AmbienceEvent } from './ambience';
import { HELI_BLADE_HZ, activeEmitters, type Emitter } from './emitters';
import { acousticsDiffer, type Occlusion, type RoomAcoustics } from './acoustics';
import { EchoField, type Echo } from './echoes';
import { impulseResponse } from './reverb';
import { LFE, Place, SoundField, channelsOf, outputMode, setChannels, toStereo, type OutputMode } from './spatial';
import type { OpenCue } from '../render/itemStage';
import { cycleTime, reloadPlan } from '../render/fpanim';

/** Eine gerade klingende Klangquelle an einem Map-Objekt */
interface LiveEmitter {
  place: Place;
  lp: BiquadFilterNode;
  stop: () => void;
  occAt: number;
  next: number;
  /** Neon: Pegel des Knisterns (wird in updateEmitters() fortlaufend gepulst) */
  crackle?: GainNode;
  /** bewegliche Quellen: Pegel und Tempo */
  out?: GainNode;
  rate?: AudioParam;
}

/**
 * Audio-Engine (WebAudio).
 * - Alle Spielklänge sind fertig gemischte Aufnahmen in 48 kHz (Quellen: CREDITS.md), aufbereitet von
 *   tools/assets/prepare_sounds.py; Schüsse je Waffe in Nah- (Stereo) und Fernvariante, je Klang mehrere
 *   Varianten + leichte Tonhöhenstreuung gegen Wiederholung. play() spielt einen Klang nach Namen.
 * - Synthese nur noch für Klangquellen der Map (Brummen, Knistern) und bis die Aufnahmen geladen sind.
 * Räumlich je nach Ausgabe über HRTF (Kopfhörer), Pegel (zwei Boxen) oder echten Mehrkanalton (5.1/7.1, spatial.ts),
 * dazu Entfernungsdämpfung, Schallverzögerung und Tiefpass bei Verdeckung.
 * - Echos: Schüsse und Explosionen kommen von den echten Wänden der Map zurück (echoes.ts).
 * - Umgebungsatmo je Map (ambience.ts): CC0-Flächen als nahtlose Schleifen, vier versetzte Abspielköpfe stehen fest in
 *   den vier Himmelsrichtungen (dreht man sich, bleibt die Welt stehen), prozedurales Windpfeifen, zufällige räumliche Einzelgeräusche; drinnen gedämpft.
 * - Klangquellen an Map-Objekten (emitters.ts): Klimageräte, Neonschilder, Radar, Dampf aus Rohren, Hubschrauber.
 * - Hall: Außenhall je Map und kurzer, heller Innenraumhall, überblendet nach der Raumerkennung.
 */

type Vec = { x: number; y: number; z: number };
/** Grundpegel der Umgebungsatmo relativ zur Einstellung (gemessen: ≈ −34 dBFS RMS bei 70 %, draußen) */
const AMB_LEVEL = 1.5;
/** Klangpakete, die nur manche Maps laden: Terrarium (Regenwald, Wasserfall) und schaltbare Anlagen (Tore, Vorhänge) */
const CONTROL_PACK = SOUND_MANIFEST.clips.gate_move.file;
const CASE_PACK = SOUND_MANIFEST.clips.case_drop.file;
const CURFEW_PACK = SOUND_MANIFEST.clips.cf_drill.file;
const SHIFT_PACK = SOUND_MANIFEST.clips.storm_loop.file;
/** Fluchtrouten im Zombie-Modus: Brücke, Karussell, Eis, Tore */
const EVENT_PACK = SOUND_MANIFEST.clips.bridge_fall.file;
const LAZY_PACKS = new Set([CASE_PACK, CURFEW_PACK, SHIFT_PACK, EVENT_PACK, SOUND_MANIFEST.clips.mist.file, SOUND_MANIFEST.clips.splash.file, CONTROL_PACK]);
/** Anlagen: Klang, Pegel, Bezugsentfernung, hörbar bis (m) */
const CONTROL_CLIP = {
  switch: ['switch', 1.15, 1.8, 24],
  gate: ['gate_move', 1.1, 4, 60],
  gateshut: ['gate_shut', 1.2, 5, 75],
  roll: ['roll_move', 1.1, 4, 65],
  rollshut: ['roll_shut', 1.2, 5, 75],
  gatehit: ['roll_shut', 0.85, 4, 55],
  gatebreak: ['gate_burst', 1.3, 12, 160],
  veil: ['veil', 1.3, 2.4, 30],
  airlock: ['airlock', 0.95, 3.2, 45],
  lightsoff: ['breaker_off', 1.1, 6, 80],
  lightson: ['breaker_on', 1.1, 6, 80],
  mist: ['mist', 0.75, 3.2, 45],
} as const;
/** SPERRSTUNDE: Klang, Pegel, Abstand voller Lautstärke, Hörweite (m), Anteil im Raumecho */
const CURFEW_CLIP = {
  drill: ['cf_drill', 0.95, 3, 55, 0.2],
  vault: ['cf_vault', 1.1, 4, 70, 0.3],
  loot: ['cf_loot', 0.9, 1.6, 16, 0],
  blackout: ['cf_power', 1.25, 60, 400, 0.4],
  horn: ['cf_horn', 1.1, 16, 280, 0.5],
  train: ['cf_arrive', 1, 11, 140, 0.2],
  leave: ['cf_leave', 1, 11, 140, 0.2],
  light: ['cf_light', 0.8, 1.2, 12, 0],
  clank: ['cf_clank', 1, 3, 60, 0.3],
  perfect: ['cf_perfect', 0.7, 2.4, 24, 0],
  secret: ['cf_secret', 1, 3, 30, 0.1],
  thud: ['cf_thud', 1.2, 14, 180, 0.5],
  siren: ['cf_siren', 0.85, 7, 120, 0.4],
  power: ['cf_restore', 1.15, 60, 400, 0.4],
  tube: ['cf_tube', 1, 2.6, 32, 0.1],
  lure: ['cf_box', 1.25, 4.5, 75, 0.35],
  stim: ['cf_stim', 0.9, 1.6, 14, 0],
  sonar: ['cf_sonar', 0.8, 3, 40, 0.3],
  thermite: ['cf_thermite', 1.1, 5, 90, 0.4],
  scream: ['cf_scream', 1.25, 9, 130, 0.6],
} as const;
export type CurfewSound = keyof typeof CURFEW_CLIP;
/** LETZTE SCHICHT: Klang, Pegel, Abstand voller Lautstärke, größter Hörabstand, Echo, nie dem Stimmenlimit opfern */
const SHIFT_CLIP = {
  zap: ['zap', 0.85, 3, 60, 0.2, false],
  blast: ['explosion', 0.8, 7, 170, 0.4, false],
  ring: ['wave_ring', 1, 5, 90, 0.3, true],
  bolt: ['thunder_near', 1.35, 18, 400, 0.5, true],
  spit: ['spit', 1, 3.2, 50, 0.1, false],
  splat: ['splat', 0.9, 2.6, 40, 0.1, false],
  slam: ['arm_hit', 1.25, 10, 200, 0.5, true],
  roar: ['boss_roar', 1.3, 12, 260, 0.6, true],
  ric: ['ricochet', 0.5, 2.4, 45, 0.1, false],
  sever: ['arm_cut', 1.3, 11, 220, 0.5, true],
  splash: ['splash', 0.8, 4, 70, 0.1, false],
  climb: ['climb', 0.75, 3, 36, 0.1, false],
  buddy: ['drone_shot', 0.7, 2, 45, 0.1, false],
  flare: ['fire_ring', 1, 5, 90, 0.3, true],
  rise: ['arm_rise', 1.35, 13, 240, 0.4, true],
  warn: ['bolt_warn', 0.95, 5, 60, 0.1, true],
} as const;
export type ShiftSound = keyof typeof SHIFT_CLIP;
export type ShiftCue = 'cards' | 'pick' | 'horn' | 'clear' | 'boss' | 'task' | 'raise';
const SHIFT_CUE: Record<ShiftCue, readonly [string, number]> = { cards: ['cards', 0.75], pick: ['pick', 0.85], horn: ['shift_horn', 0.6], clear: ['shift_clear', 0.75], boss: ['boss_cue', 0.95], task: ['task_cue', 0.7], raise: ['raise', 0.8] };
/** Klangquellen, die eine Schleife aus einem Klangpaket spielen */
const C = SOUND_MANIFEST.clips;
const OWN_LOOP: Partial<Record<Emitter['kind'], SoundSprite>> = { musicbox: C.carousel_loop, rail: C.rail_loop, maglev: C.maglev_loop, water: C.water_loop, jungle: C.jungle_loop, sea: C.sea_loop, swell: C.storm_loop, flare: C.flare_loop, rotor: C.heli_loop };

/** Vorlauf der Mechanik-Klänge: das Hauptereignis (Einrasten, Klick) sitzt so viele Sekunden nach dem Anfang */
const PRE = 0.03;
/** Tiefpass „offenes Ohr“ (Hz) */
const OPEN_EAR = 22000;

export interface PlayOpts {
  gain?: number;
  rate?: number;
  variant?: number;
  /** Zeitpunkt (Audio-Uhr); ohne = sofort */
  at?: number;
  /** Abstand voller Lautstärke und größter Hörabstand (m) */
  ref?: number;
  max?: number;
  /** nicht dem Stimmenlimit opfern */
  prio?: boolean;
  /** wie stark Wände dämpfen: 1 = wie gerechnet, 0 = gar nicht */
  occ?: number;
  /** Anteil in den Raumhall */
  send?: number;
  /** Anteil in die Echos von den Wänden */
  echo?: number;
  /** Anteil auf den Basslautsprecher (nur Surround) */
  low?: number;
  /** `amb`: folgt der Umgebungslautstärke */
  bus?: 'sfx' | 'ui' | 'amb';
}

/** Um so viel stärker klingt der Raumhall in geschlossenen Räumen nach (Faktor 1 + Wert) */
const INDOOR_WET = 3;
/** Schüsse: draußen trägt die Aufnahme ihren eigenen Nachklang, drinnen muss der Raum ihn übertönen */
const SHOT_WET = { own: 0.1, ownIndoor: 9, other: 0.22, otherIndoor: 6 } as const;
/** Hallanteil der Schritte: eigene leiser, sonst überdecken sie fremde */
const STEP_WET = { own: 0.08, other: 0.14 } as const;

/** Echos gegenüber dem direkten Schall */
const ECHO_LEVEL = 0.85;
/** Der Hall (reverb.ts) ist bei gleicher Dichte 2,8 dB lauter als sein Vorgänger; so bleiben alle Hallanteile, wie sie eingemessen sind */
const WET = 0.73;
/** Umgebung: Abstand der vier festen Richtungen zum Ohr (m) */
const RING_R = 10;
const RING_DIRS = [[0.7, -0.7], [0.7, 0.7], [-0.7, 0.7], [-0.7, -0.7]] as const;

/** Klangbilder: Bass / Mitten / Höhen (dB), Umgebung, Echo und Hall als Faktor, Schüsse als Faktor, Kompressor [dB, Verhältnis] */
const STYLES = {
  natural: { eq: [0, 0, 0], amb: 1, echo: 1, wet: 1, gun: 1, comp: [-14, 4] },
  tactical: { eq: [-3, 3.5, 1], amb: 0.65, echo: 0.6, wet: 0.7, gun: 0.85, comp: [-18, 4] },
  cinema: { eq: [3.5, 0, 2], amb: 1.15, echo: 1.35, wet: 1.3, gun: 1, comp: [-12, 3] },
  night: { eq: [-4, 1.5, 0], amb: 0.9, echo: 0.6, wet: 0.8, gun: 0.5, comp: [-34, 9] },
} as const;
export type AudioStyle = keyof typeof STYLES;
const style = () => STYLES[settings.get().audioStyle] ?? STYLES.natural;

/** Die Bombe muss über den ganzen Platz und durch Wände zu orten sein */
export const BOMB_BEEP = { gain: 1.3, ref: 20, max: 200, prio: true, occ: 0.22, send: 0.12 } as const;

/** Weiche Kennlinie: bis etwa halbe Aussteuerung unverändert, darüber sanft begrenzt */
function softClip() {
  const n = 2048;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * 1.35) / Math.tanh(1.35);
  }
  return c;
}

/** Begrenzer-Kennlinie für Eingang × 0,25 (also bis zum Vierfachen der Vollaussteuerung) */
function ceiling() {
  const n = 8193;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 4,
      a = Math.abs(x);
    c[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.28 * Math.tanh((a - 0.7) / 0.28));
  }
  return c;
}

/** Kennung der Geräusche beim Ansehen der eigenen Waffe (siehe `handle`) */
export const LOOK_SOUND = -2;

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private ui!: GainNode;
  /** Kompressor je Lautsprecherpaar (WebAudio kann nur zwei Kanäle auf einmal) */
  private comps: DynamicsCompressorNode[] = [];
  private compIn!: GainNode;
  /** Klangbild: Bass, Mitten, Höhen */
  private eq: BiquadFilterNode[] = [];
  /** Hörer, Ausgabeart und Orte */
  private field!: SoundField;
  /** Sammelschienen, die so viele Kanäle führen wie der Ausgang */
  private wide: AudioNode[] = [];
  /** hängt nur an der Ausgabeart; wird beim Umschalten neu gebaut */
  private wiring: AudioNode[] = [];
  private wired = '';
  private echoIn!: GainNode;
  private echo: EchoField | null = null;
  private echoes: readonly Echo[] = [];
  private revBus!: GainNode;
  private subIn!: GainNode;
  /** Umgebung rundherum: vier Kanäle, je Himmelsrichtung einer */
  private ringBus!: GainNode;
  private ring4: Place[] = [];
  private noise!: AudioBuffer;
  private listenerPos: Vec = { x: 0, y: 0, z: 0 };
  private ringing: { osc: OscillatorNode[]; gain: GainNode } | null = null;
  /** Gehör: Tiefpass über allem, schließt nach Blendgranaten und nahen Explosionen */
  private muffle!: BiquadFilterNode;
  private safety!: WaveShaperNode;
  /** Verdeckung zwischen Hörer und Quelle (vom Spiel gesetzt, siehe acoustics.ts) */
  occlusion: (a: Vec, b: Vec) => Occlusion | null = () => null;
  private voices = 0;
  private buffers = new Map<string, AudioBuffer>();
  /** Hall der Umgebung (Faltungshall mit prozeduraler Impulsantwort je Map) */
  private revIn!: GainNode;
  private reverb!: ConvolverNode;
  private room: [number, number] = [1.2, 0.55];
  private samplesRequested = false;
  /** Umgebungsatmo: Lautstärke (Einstellung) → Dämpfung drinnen (Tiefpass) → master */
  private amb!: GainNode;
  private ambLP!: BiquadFilterNode;
  /** Dämpfung der Außenatmo drinnen (Pegel) – Klangquellen an Objekten laufen daran vorbei */
  private ambOut!: GainNode;
  private emitBus!: GainNode;
  private emitters: Emitter[] = [];
  private emitLive = new Map<Emitter, LiveEmitter>();
  private readonly fireLive = new Map<number, LiveEmitter>();
  /** Innenraumhall und Mischung Außen/Innen */
  private reverbIn!: ConvolverNode;
  private revOutA!: GainNode;
  private revOutB!: GainNode;
  /** zweiter Innenraumhall zum Überblenden, wenn sich der Raum ändert (siehe setRoom) */
  private reverbIn2!: ConvolverNode;
  private revMixB1!: GainNode;
  private revMixB2!: GainNode;
  private roomActive: 1 | 2 = 1;
  private roomNow: RoomAcoustics | null = null;
  private encl = 0;
  private ambTheme: ThemeId | null = null;
  private ambStarted = false;
  private ambStop: (() => void)[] = [];
  private ambNext = new Map<AmbienceEvent, number>();
  private whistle: { bp: BiquadFilterNode[]; gain: GainNode; level: number; next: number } | null = null;
  private duck = 1;
  private ambRestart: ReturnType<typeof setTimeout> | undefined;

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    const gain = (v = 1) => {
      const g = ctx.createGain();
      g.gain.value = v;
      return g;
    };
    const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
      const b = ctx.createBiquadFilter();
      b.type = type;
      b.frequency.value = f;
      b.Q.value = q;
      return b;
    };
    this.field = new SoundField(ctx);
    this.master = gain();
    this.compIn = gain();
    this.sfx = gain();
    this.ui = toStereo(gain());
    this.sfx.connect(this.compIn);
    this.ui.connect(this.compIn);
    this.eq = [filter('lowshelf', 110), filter('peaking', 2800), filter('highshelf', 8000)];
    this.muffle = filter('lowpass', OPEN_EAR, 0.4);
    // Letzte Sicherung ohne Verzögerung: bis 0,7 unverändert, darüber weich gegen 1 – nie hartes Übersteuern
    const half = gain(0.25);
    this.safety = ctx.createWaveShaper();
    this.safety.curve = ceiling();
    this.master.connect(this.eq[0]).connect(this.eq[1]).connect(this.eq[2]).connect(this.muffle).connect(half).connect(this.safety).connect(ctx.destination);
    // Schüsse laufen am Kompressor vorbei: Der verzögert um 6 ms, drückt den Knall und jedes andere Geräusch weg.
    // Spitzen begrenzt stattdessen eine weiche Kennlinie ohne Verzögerung.
    this.gunBus = toStereo(gain());
    const air = toStereo(filter('highshelf', 2600));
    air.gain.value = 1.5;
    this.shotClip = ctx.createWaveShaper();
    this.shotClip.curve = softClip();
    this.gunOut = gain();
    this.gunBus.connect(air).connect(this.shotClip).connect(this.gunOut).connect(this.master);
    this.amb = gain();
    this.ambLP = filter('lowpass', 14000, 0.5);
    this.ambOut = gain();
    this.ambLP.connect(this.ambOut).connect(this.amb);
    this.emitBus = gain();
    this.emitBus.connect(this.amb);
    this.amb.connect(this.master);
    this.radioBus = toStereo(gain());
    this.radioBus.connect(this.compIn);
    this.musicBus = toStereo(gain());
    this.musicBus.connect(this.master);
    this.wide = [this.sfx, this.compIn, this.master, ...this.eq, this.muffle, half, this.safety, this.shotClip, this.gunOut, this.amb, this.ambLP, this.ambOut, this.emitBus];
    this.ringBus = gain();
    setChannels(this.ringBus, 4);
    this.ringBus.channelInterpretation = 'discrete';
    this.echoIn = gain();
    this.subIn = gain();
    setChannels(this.subIn, 1);
    this.revIn = gain();
    this.reverb = ctx.createConvolver();
    this.reverbIn = ctx.createConvolver();
    this.revOutA = gain(0.8);
    this.revOutB = gain(0);
    this.revBus = toStereo(gain());
    this.revBus.connect(this.sfx);
    this.revIn.connect(this.reverb).connect(this.revOutA).connect(this.revBus);
    this.reverbIn2 = ctx.createConvolver();
    this.revMixB1 = gain();
    this.revMixB2 = gain(0);
    this.revIn.connect(this.reverbIn).connect(this.revMixB1).connect(this.revOutB);
    this.revIn.connect(this.reverbIn2).connect(this.revMixB2).connect(this.revOutB);
    this.revOutB.connect(this.revBus);
    this.wireOutput();
    navigator.mediaDevices?.addEventListener?.('devicechange', () => setTimeout(() => this.wireOutput(), 400));
    this.buildReverb();
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    settings.subscribe(() => this.applyVolumes());
    this.loadSamples();
    this.startAmbience();
    this.wantOwn();
    document.addEventListener('visibilitychange', () => this.applyMusicGain());
    this.startMusic();
  }

  // ------------------------------------------------------------------ Ausgabe: Kopfhörer, zwei Boxen, 5.1, 7.1

  /** Was gerade läuft (Einstellungen, Tests) */
  get output(): { mode: OutputMode; channels: number; rate: number } | null {
    return this.ctx && { mode: this.field.mode, channels: this.ctx.destination.maxChannelCount, rate: this.ctx.sampleRate };
  }

  /** Verkabelung passend zur Ausgabeart; tut nichts, wenn sich nichts geändert hat */
  private wireOutput() {
    const ctx = this.ctx!,
      out = ctx.destination,
      s = settings.get();
    const mode = outputMode(s.audioOutput, out.maxChannelCount),
      key = `${mode}${s.audioSwapRear}`;
    if (key === this.wired) return;
    this.wired = key;
    const n = channelsOf(mode),
      wide = n > 2;
    try {
      out.channelCount = n;
      out.channelInterpretation = n === 8 ? 'discrete' : 'speakers';
    } catch (e) {
      console.warn('Ausgabe nicht umgestellt:', e);
    }
    this.field.configure(mode, s.audioSwapRear);
    for (const b of this.wide) setChannels(b, n);
    // alte Verkabelung lösen
    this.compIn.disconnect();
    for (const c of this.comps) c.disconnect();
    for (const w of this.wiring) w.disconnect();
    this.wiring = [];
    const keep = <T extends AudioNode>(w: T): T => (this.wiring.push(w), w);
    while (this.comps.length < n / 2) this.comps.push(ctx.createDynamicsCompressor());
    if (!wide) this.compIn.connect(this.comps[0]).connect(this.master);
    else {
      const split = keep(ctx.createChannelSplitter(n)),
        join = keep(ctx.createChannelMerger(n));
      this.compIn.connect(split);
      join.connect(this.master);
      for (let i = 0; i < n / 2; i++) {
        const a = keep(ctx.createChannelMerger(2)),
          b = keep(ctx.createChannelSplitter(2));
        for (let k = 0; k < 2; k++) {
          split.connect(a, i * 2 + k, k);
          b.connect(join, k, i * 2 + k);
        }
        a.connect(this.comps[i]).connect(b);
      }
      // Hall und Musik auch von hinten, etwas später als vorn: der Raum schließt sich um einen
      const rear = (src: AudioNode, dst: AudioNode, level: number, late: number) => {
        const split2 = keep(ctx.createChannelSplitter(2)),
          join2 = keep(ctx.createChannelMerger(n));
        const feed = keep(ctx.createGain());
        feed.gain.value = level;
        src.connect(feed).connect(split2);
        for (let c = 4; c < n; c += 2)
          for (let k = 0; k < 2; k++) {
            const d = keep(ctx.createDelay(0.1));
            d.delayTime.value = late * (c === 4 ? 1 : 0.6) + k * 0.0023;
            // über Kreuz: hinten links klingt anders als vorn links
            split2.connect(d, c === 4 ? 1 - k : k).connect(join2, 0, c + k);
          }
        join2.connect(dst);
      };
      rear(this.revBus, this.sfx, n === 8 ? 0.68 : 0.9, 0.019);
      rear(this.musicBus, this.master, n === 8 ? 0.3 : 0.4, 0.013);
      // Bass: Druck von Schüssen und Explosionen
      const lp1 = keep(ctx.createBiquadFilter()),
        lp2 = keep(ctx.createBiquadFilter()),
        low = keep(ctx.createChannelMerger(n));
      for (const f of [lp1, lp2]) {
        f.type = 'lowpass';
        f.frequency.value = 85;
      }
      this.subIn.disconnect();
      this.subIn.connect(lp1).connect(lp2).connect(low, 0, LFE);
      low.connect(this.gunOut);
    }
    this.echoIn.disconnect();
    this.echo?.release();
    this.echo = new EchoField(ctx, this.field, this.gunOut);
    this.echoIn.connect(this.echo.input);
    // Umgebung: vier Richtungen
    for (const p of this.ring4) p.release();
    this.ringBus.disconnect();
    const four = keep(ctx.createChannelSplitter(4));
    this.ringBus.connect(four);
    this.ring4 = RING_DIRS.map((_, i) => {
      const p = new Place(this.field, this.ringPos(i), { ref: RING_R, roll: 0, spread: 0.55 });
      four.connect(p.input, i);
      p.connect(this.ambLP);
      return p;
    });
    // laufende Klangquellen starten im neuen Klangbild von selbst wieder
    for (const l of [...this.emitLive.values(), ...this.fireLive.values()]) l.stop();
    this.emitLive.clear();
    this.fireLive.clear();
    this.applyVolumes();
  }

  private ringPos(i: number): Vec {
    const e = this.listenerPos;
    return { x: e.x + RING_DIRS[i][0] * RING_R, y: e.y, z: e.z + RING_DIRS[i][1] * RING_R };
  }

  /** Echos von den Wänden rund um den Hörer (echoes.ts), etwa alle 0,4 s */
  setEchoes(list: readonly Echo[]) {
    this.echoes = list;
    if (!this.ctx || !this.echo) return;
    // drinnen übernimmt der Raumhall
    this.echo.level = ECHO_LEVEL * style().echo * (1 - 0.65 * this.encl);
    this.echo.update(list);
  }
  /** Aktuelle Echo-Wege (Diagnose/Tests) */
  get echoPaths(): readonly Echo[] {
    return this.echo?.active ?? this.echoes;
  }

  private toEcho(node: AudioNode, amount: number) {
    if (amount <= 0) return;
    const g = this.ctx!.createGain();
    g.gain.value = amount;
    node.connect(g).connect(this.echoIn);
  }
  /** Druckwelle auf den Basslautsprecher; ohne Surround steckt der Bass schon im Klang selbst */
  private toSub(node: AudioNode, amount: number) {
    if (!this.field.speakers) return;
    const g = this.ctx!.createGain();
    g.gain.value = amount;
    node.connect(g).connect(this.subIn);
  }

  /**
   * Klangtest: ein Geräusch wandert einmal um den Kopf, bei Surround von Lautsprecher zu Lautsprecher.
   * `say` bekommt den Namen der Richtung, am Ende null. Liefert eine Funktion zum Abbrechen.
   */
  test(say: (name: string | null) => void): () => void {
    this.ensure();
    if (!this.ctx) return () => {};
    const ctx = this.ctx,
      sp = this.field.speakers;
    const spots: { name: string; az: number; ch?: number; up?: boolean }[] = sp
      ? [...[...sp.filter((q) => q.az >= -30), ...sp.filter((q) => q.az < -30)].map((q) => ({ name: q.name, az: q.az, ch: q.ch })), { name: 'Bass', az: 0, ch: LFE }]
      : this.field.mode === 'stereo'
        ? [{ name: 'Links', az: -90 }, { name: 'Mitte', az: 0 }, { name: 'Rechts', az: 90 }]
        : [...['Vorn', 'Vorn rechts', 'Rechts', 'Hinten rechts', 'Hinten', 'Hinten links', 'Links', 'Vorn links'].map((name, i) => ({ name, az: i * 45 })), { name: 'Oben', az: 0, up: true }];
    const nodes: AudioNode[] = [];
    let i = 0,
      timer = 0;
    const next = () => {
      const q = spots[i++];
      say(q?.name ?? null);
      if (!q) return;
      const t = ctx.currentTime + 0.03;
      let dst: AudioNode;
      if (q.ch !== undefined) {
        const m = ctx.createChannelMerger(channelsOf(this.field.mode)),
          g = ctx.createGain();
        setChannels(g, 1);
        g.gain.value = 0.9;
        g.connect(m, 0, q.ch);
        m.connect(this.master);
        nodes.push(m);
        dst = g;
      } else {
        const a = (q.az * Math.PI) / 180,
          f = this.field.fwd,
          l = Math.hypot(f.x, f.z) || 1,
          x = f.x / l,
          z = f.z / l,
          e = this.listenerPos;
        const pos = q.up ? { x: e.x + x * 0.3, y: e.y + 3, z: e.z + z * 0.3 } : { x: e.x + (x * Math.cos(a) - z * Math.sin(a)) * 3, y: e.y, z: e.z + (z * Math.cos(a) + x * Math.sin(a)) * 3 };
        const p = new Place(this.field, pos, { ref: 3, roll: 1, life: 3 });
        p.connect(this.master);
        nodes.push(p.input);
        dst = p.input;
      }
      if (q.ch === LFE) for (const k of [0, 0.32]) this.tone(dst, t + k, { type: 'sine', f0: 62, f1: 44, peak: 0.9, attack: 0.02, decay: 0.28 });
      else for (const k of [0, 0.16, 0.32]) this.clip('casing_rifle', dst, t + k, { gain: 1.5 }) || this.tone(dst, t + k, { type: 'triangle', f0: 880, peak: 0.5, decay: 0.12 });
      timer = window.setTimeout(next, 720);
    };
    next();
    return () => {
      clearTimeout(timer);
      for (const n of nodes) n.disconnect();
      say(null);
    };
  }

  // ------------------------------------------------------------------ Funk und Musik

  private radioBus!: GainNode;
  private musicBus!: GainNode;
  private radioBusy = 0;
  private menuWanted = false;
  private menu: { gain: GainNode; src: AudioBufferSourceNode } | null = null;
  private menuLoading = false;

  /**
   * Funkspruch eines Mitspielers. Jeder Spieler behält seine Stimme (Aufnahme und Tonhöhe hängen an der Nummer).
   * Liefert den gesprochenen Text für die Einblendung.
   */
  radio(id: RadioId, player: number, variant: number): string {
    const set = RADIO_VOICES[player % RADIO_VOICES.length];
    const v = variant % RADIO_TEXT[id].length;
    const buf = this.ctx && this.buffers.get(set.file);
    if (this.ctx && buf && settings.get().radioVolume > 0) {
      const rate = 0.93 + ((player * 7) % 5) * 0.035;
      const [start, len] = set.lines[id][v];
      const t = Math.max(this.ctx.currentTime + 0.02, this.radioBusy);
      // Der Server lässt Abstand; staut es sich trotzdem (schlechtes Netz), lieber nur den Text zeigen
      if (t - this.ctx.currentTime < 1.5) {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = rate;
        src.connect(this.radioBus);
        src.start(t, start, len);
        this.radioBusy = t + len / rate;
      }
    }
    return RADIO_TEXT[id][v];
  }

  private said: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private castFile: Promise<ArrayBuffer> | null = null;

  /**
   * Eine Zeile aus sounds/cast.mp3 (tools/cast/voices.py). Die ganze Datei wären ausgepackt 65 MB; deshalb werden nur die
   * MP3-Rahmen dieser Zeile ausgepackt (feste Datenrate: 192 Byte je 24 ms). Liefert die Länge, 0 = nicht zu hören.
   */
  async voice([at, len]: readonly [number, number], still: () => boolean): Promise<number> {
    this.voiceStop();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || settings.get().radioVolume <= 0) return 0;
    try {
      this.castFile ??= getBuffer('sounds/cast.mp3', { later: true });
      const all = await this.castFile;
      // vier Rahmen Vorlauf: Der Kodierer verteilt Daten auf Nachbarrahmen; 1105 Proben Verzug bringt er selbst mit
      const first = Math.max(0, Math.floor(at / 0.024) - 4),
        last = Math.ceil((at + len) / 0.024) + 3;
      const buf = await ctx.decodeAudioData(all.slice(first * 192, last * 192));
      if (!still()) return 0;
      this.voiceStop();
      const src = ctx.createBufferSource(),
        gain = ctx.createGain();
      src.buffer = buf;
      gain.gain.value = 1.25;
      src.connect(gain).connect(this.radioBus);
      src.start(0, at - first * 0.024 + 1105 / 48000, len);
      const me = (this.said = { src, gain });
      src.onended = () => void (this.said === me && ((this.said = null), this.applyMusicGain()));
      this.applyMusicGain();
      return len;
    } catch (e) {
      this.castFile = null;
      console.warn('Stimme nicht geladen:', e);
      return 0;
    }
  }
  voiceStop() {
    if (!this.said || !this.ctx) return;
    const { src, gain } = this.said;
    this.said = null;
    gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    src.stop(this.ctx.currentTime + 0.25);
    this.applyMusicGain();
  }

  /** Stufenaufstieg: die zwei Töne des Senders, weitergeführt zum vollen Akkord */
  private levelUp() {
    const ctx = this.ctx;
    if (!ctx) return;
    const t0 = ctx.currentTime + 0.02,
      out = ctx.createGain();
    out.gain.value = 0.32;
    toStereo(out).connect(this.ui);
    [311.1, 415.3, 622.3, 830.6, 932.3, 1244.5].forEach((f, i) => {
      const t = t0 + i * 0.085,
        long = i === 5 ? 2.2 : 1.5;
      for (const [m, a] of [[1, 0.5], [2, 0.16], [3.01, 0.05]] as const) {
        const o = ctx.createOscillator(),
          g = ctx.createGain();
        o.frequency.value = f * m;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(a, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0004, t + long / m);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + long + 0.05);
      }
    });
  }

  /** Menümusik an/aus; darf vor ensure() gerufen werden (Browser erlauben Ton erst nach einer Eingabe) */
  setMenuMusic(on: boolean) {
    this.menuWanted = on;
    this.startMusic();
  }

  get menuMusicPlaying() {
    return this.menu !== null;
  }

  private startMusic() {
    if (!this.ctx) return;
    const want = this.menuWanted && settings.get().musicVolume > 0;
    if (!want) {
      if (!this.menu) return;
      const { gain, src } = this.menu;
      this.menu = null;
      gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35);
      src.stop(this.ctx.currentTime + 2);
      // rund 30 MB Rohdaten nicht im Match mitschleppen
      this.buffers.delete(MUSIC.menu.file);
      return;
    }
    if (this.menu || this.menuLoading) return;
    this.menuLoading = true;
    void getBuffer(MUSIC.menu.file, { later: true })
      .then((b) => this.ctx!.decodeAudioData(b))
      .then((buf) => {
        this.menuLoading = false;
        if (!this.menuWanted || this.menu || !this.ctx) return;
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        [src.loopStart, src.loopEnd] = MUSIC.menu.loop ?? [0, buf.duration];
        const gain = this.ctx.createGain();
        gain.gain.value = 0;
        gain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.9);
        src.connect(gain).connect(this.musicBus);
        src.start(0, src.loopStart);
        this.menu = { gain, src };
      })
      .catch((e: unknown) => {
        this.menuLoading = false;
        console.warn('Musik nicht geladen:', e);
      });
  }

  private applyMusicGain() {
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(document.hidden ? 0 : settings.get().musicVolume * (this.said ? 0.35 : 1), this.ctx.currentTime, this.said ? 0.12 : 0.05);
  }

  /** Kurzes Stück am Rundenende; false = nicht geladen oder Musik aus */
  private roundMusic(kind: 'win' | 'lose'): boolean {
    const buf = this.buffers.get(MUSIC[kind].file);
    if (!this.ctx || !buf || settings.get().musicVolume <= 0) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.musicBus);
    src.start();
    return true;
  }

  /**
   * Raumklang je Map: t60 = Nachhallzeit (s), bright = 0..1 (Höhen im Hall). Offene Wüste kurz und hell,
   * Industrie lang und metallisch, Schnee trocken und dumpf.
   */
  setEnvironment(t60: number, bright: number) {
    this.room = [t60, bright];
    if (this.ctx) this.buildReverb();
  }

  private buildReverb() {
    this.reverb.buffer = this.impulse(this.room[0], this.room[1], [[11, 0.5], [23, 0.35], [37, 0.3], [61, 0.22], [89, 0.18]]);
    // Innenraum: kurz, hell, dichte frühe Reflexionen (Wände in wenigen Metern)
    if (!this.reverbIn.buffer)
      this.reverbIn.buffer = this.impulse(0.7, 0.7, [[4, 0.7], [7, 0.55], [11, 0.5], [16, 0.4], [21, 0.35], [29, 0.3], [37, 0.22], [48, 0.16]]);
  }

  private impulse(t60: number, bright: number, early: readonly (readonly [number, number])[]) {
    const ctx = this.ctx!;
    const [l, r] = impulseResponse(ctx.sampleRate, { t60, bright, early }, 1 + Math.floor(Math.random() * 1e9));
    const ir = ctx.createBuffer(2, l.length, ctx.sampleRate);
    ir.getChannelData(0).set(l);
    ir.getChannelData(1).set(r);
    return ir;
  }

  /**
   * Innenhall an den Raum anpassen (Nachhallzeit, Klangfarbe, frühe Reflexionen aus der Geometrie, siehe
   * acoustics.ts). Der neue Hall wird im zweiten Faltungshall aufgebaut und in 0,4 s übergeblendet – kein Knacken.
   */
  setRoom(r: RoomAcoustics) {
    if (!this.ctx || !acousticsDiffer(this.roomNow, r)) return;
    this.roomNow = r;
    const next = this.roomActive === 1 ? 2 : 1;
    const conv = next === 1 ? this.reverbIn : this.reverbIn2;
    // Ein ConvolverNode nimmt nicht überall einen zweiten Puffer an: bei Bedarf neu anlegen
    const ir = this.impulse(r.t60, r.bright, r.early.length ? r.early : [[8, 0.5]]);
    const fresh = this.ctx.createConvolver();
    fresh.buffer = ir;
    const mix = next === 1 ? this.revMixB1 : this.revMixB2;
    conv.disconnect();
    this.revIn.disconnect(conv);
    this.revIn.connect(fresh).connect(mix);
    if (next === 1) this.reverbIn = fresh;
    else this.reverbIn2 = fresh;
    const t = this.ctx.currentTime;
    mix.gain.setTargetAtTime(1, t, 0.13);
    (next === 1 ? this.revMixB2 : this.revMixB1).gain.setTargetAtTime(0, t, 0.13);
    this.roomActive = next;
  }

  /** Aktueller Innenraumklang (Diagnose/Tests) */
  get roomAcoustics(): RoomAcoustics | null {
    return this.roomNow;
  }

  /** Raumerkennung 0 (draußen) … 1 (drinnen): mischt Außen- und Innenhall. */
  private setEnclosure(e: number) {
    if (Math.abs(e - this.encl) < 0.01) return;
    this.encl = e;
    const t = this.ctx!.currentTime;
    this.revOutA.gain.setTargetAtTime(0.8 * (1 - 0.75 * e), t, 0.2);
    this.revOutB.gain.setTargetAtTime(0.9 * e, t, 0.2);
  }

  /** Anteil eines Klangs in den Raumhall schicken; in geschlossenen Räumen mehr als unter freiem Himmel */
  private send(node: AudioNode, amount: number, indoor = INDOOR_WET) {
    if (!this.revIn || amount <= 0) return;
    const g = this.ctx!.createGain();
    g.gain.value = amount * (1 + indoor * this.encl);
    node.connect(g);
    g.connect(this.revIn);
  }

  /** Lädt alle Sample-Sprites des Spiels (einmalig, im Hintergrund; bis dahin wird synthetisiert); Umgebung: `ambSample` */
  private loadSamples() {
    if (this.samplesRequested || !this.ctx) return;
    this.samplesRequested = true;
    const files = new Set<string>();
    for (const g of Object.values(SOUND_MANIFEST.guns)) files.add(g.near.file).add(g.far.file);
    for (const c of Object.values(SOUND_MANIFEST.clips)) if (!LAZY_PACKS.has(c.file)) files.add(c.file);
    for (const c of Object.values(SOUND_MANIFEST.steps)) files.add(c.file);
    for (const c of RADIO_VOICES) files.add(c.file);
    files.add(MUSIC.win.file).add(MUSIC.lose.file);
    files.add(AMBIENCE_MANIFEST.beds.fire.file); // Brandgranate: muss beim ersten Wurf da sein
    for (const f of files) void this.loadSample(f);
  }

  private loadSample(f: string): Promise<void> {
    return getBuffer(f, { later: true })
      .then((b) => this.ctx!.decodeAudioData(b))
      .then((buf) => void this.buffers.set(f, buf))
      .catch((e: unknown) => console.warn('Sound nicht geladen:', f, e));
  }

  private wantControls = false;
  private wantCurfew = false;
  private wantShift = false;
  private wantEvents = false;
  private ambWanted = new Set<string>();
  /** Aufnahme der Umgebung; fehlt sie noch, wird sie jetzt geladen (jede Map braucht nur einen Teil davon) */
  private ambSample(file: string | undefined): AudioBuffer | undefined {
    if (!file) return undefined;
    const have = this.buffers.get(file);
    if (have || this.ambWanted.has(file)) return have;
    this.ambWanted.add(file);
    void this.loadSample(file).then(() => {
      // Atmo neu aufbauen, sobald eine weitere Fläche da ist (Flächen starten einzeln, sobald geladen)
      if (!this.ambTheme || !AMBIENCE_PRESETS[this.ambTheme].beds.some((m) => AMBIENCE_MANIFEST.beds[m.bed]?.file === file)) return;
      clearTimeout(this.ambRestart);
      this.ambRestart = setTimeout(() => this.startAmbience(), 250);
    });
    return undefined;
  }

  /**
   * Umgebungsatmo für ein Map-Thema (null = aus). Darf vor ensure() aufgerufen werden;
   * die Wiedergabe beginnt dann mit dem Audio-Kontext.
   */
  setAmbience(theme: ThemeId | null) {
    if (theme === this.ambTheme && this.ambStarted) return;
    this.ambTheme = theme;
    this.ambNext.clear();
    this.startAmbience();
  }

  /** Aktuelles Atmo-Thema und Zahl laufender Flächen (für Tests/Diagnose). */
  get ambienceState() {
    return { theme: this.ambTheme, layers: this.ambStop.length };
  }

  private stopAmbienceNodes() {
    for (const s of this.ambStop) s();
    this.ambStop = [];
    this.whistle = null;
    this.ambStarted = false;
  }

  private startAmbience() {
    if (!this.ctx) return;
    this.stopAmbienceNodes();
    if (!this.ambTheme) return;
    const ctx = this.ctx;
    const preset = AMBIENCE_PRESETS[this.ambTheme];
    const t = ctx.currentTime;
    const fadeOut = (g: GainNode, nodes: AudioScheduledSourceNode[]) => () => {
      const now = ctx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(0, now, 0.3);
      for (const n of nodes) n.stop(now + 1.5);
    };
    for (const ev of preset.events) this.ambSample(AMBIENCE_MANIFEST.sprites[ev.sprite]?.file);
    for (const mix of preset.beds) {
      const bed = AMBIENCE_MANIFEST.beds[mix.bed];
      const buf = this.ambSample(bed?.file);
      if (!bed || !buf) continue;
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(mix.gain * 0.75, t, 0.8);
      setChannels(g, 4);
      g.channelInterpretation = 'discrete';
      let dst: AudioNode = this.ringBus;
      if (mix.lp) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = mix.lp;
        lp.connect(dst);
        dst = lp;
      }
      g.connect(dst);
      // Vier Abspielköpfe, je eine Viertelschleife versetzt, einer je Himmelsrichtung: Die Umgebung steht um einen herum
      const four = ctx.createChannelMerger(4);
      four.connect(g);
      const srcs: AudioBufferSourceNode[] = [];
      const len = bed.loopEnd - bed.loopStart;
      const off0 = Math.random() * len;
      for (let k = 0; k < 4; k++) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.loopStart = bed.loopStart;
        src.loopEnd = bed.loopEnd;
        src.connect(four, 0, k);
        src.start(t, bed.loopStart + ((off0 + (len * k) / 4) % len));
        srcs.push(src);
      }
      this.ambStop.push(fadeOut(g, srcs));
    }
    if (preset.whistle > 0) {
      // Windpfeifen: Rauschen durch zwei schmale Bandpässe, Frequenz und Pegel wandern (Böen)
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const bp = [520, 910].map((f) => {
        const b = ctx.createBiquadFilter();
        b.type = 'bandpass';
        b.frequency.value = f;
        b.Q.value = 7;
        src.connect(b).connect(gain);
        return b;
      });
      // kommt immer aus derselben Himmelsrichtung, mit etwas Breite
      const four = ctx.createChannelMerger(4);
      gain.connect(four, 0, 1);
      gain.connect(four, 0, 2);
      four.connect(this.ringBus);
      src.start(t);
      this.whistle = { bp, gain, level: preset.whistle, next: 0 };
      this.ambStop.push(fadeOut(gain, [src]));
    }
    if (preset.rain) {
      // Regen: breites Rauschen (Prasseln, hell) und eine dumpfe Schicht (Aufprall), je rundherum versetzt
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(preset.rain * 0.09, t, 1.2);
      const srcs: AudioBufferSourceNode[] = [];
      const noiseLen = this.noise.duration;
      setChannels(g, 4);
      g.channelInterpretation = 'discrete';
      const four = ctx.createChannelMerger(4);
      four.connect(g);
      for (const [dir, hp, lp, k] of [
        [0, 1400, 9000, 0.75],
        [1, 1500, 8500, 0.75],
        [2, 1350, 9500, 0.75],
        [3, 1550, 8800, 0.75],
        [0, 250, 900, 0.5],
        [2, 230, 950, 0.5],
      ] as const) {
        const src = ctx.createBufferSource();
        src.buffer = this.noise;
        src.loop = true;
        const h = ctx.createBiquadFilter();
        h.type = 'highpass';
        h.frequency.value = hp;
        const l = ctx.createBiquadFilter();
        l.type = 'lowpass';
        l.frequency.value = lp;
        const lg = ctx.createGain();
        lg.gain.value = k;
        src.connect(h).connect(l).connect(lg).connect(four, 0, dir);
        src.start(t, Math.random() * noiseLen);
        srcs.push(src);
      }
      g.connect(this.ringBus);
      this.ambStop.push(fadeOut(g, srcs));
    }
    this.ambStarted = this.ambStop.length > 0;
  }

  /**
   * Pro Frame aufrufen: Böen, zufällige Einzelgeräusche und Dämpfung drinnen.
   * enclosure 0..1 (siehe ambience.ts, enclosure()).
   */
  updateAmbience(enclosure: number) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.setEnclosure(enclosure);
    this.updateEmitters();
    if (!this.ambTheme) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f = enclosureFilter(enclosure);
    this.ambLP.frequency.setTargetAtTime(f.lp, t, 0.25);
    this.ambOut.gain.setTargetAtTime(f.gain, t, 0.3);
    const w = this.whistle;
    if (w && t >= w.next) {
      const gust = Math.random();
      const dur = 1.2 + Math.random() * 2.5;
      w.gain.gain.setTargetAtTime(w.level * 0.05 * (0.15 + gust * gust), t, dur * 0.45);
      w.bp[0].frequency.setTargetAtTime(420 + gust * 380, t, dur * 0.5);
      w.bp[1].frequency.setTargetAtTime(760 + gust * 620 + Math.random() * 120, t, dur * 0.5);
      w.next = t + dur;
    }
    for (const ev of AMBIENCE_PRESETS[this.ambTheme].events) {
      const next = this.ambNext.get(ev);
      const rnd = (r: [number, number]) => r[0] + Math.random() * (r[1] - r[0]);
      if (next === undefined) {
        this.ambNext.set(ev, t + rnd(ev.every) * 0.5);
        continue;
      }
      if (t < next) continue;
      this.ambNext.set(ev, t + rnd(ev.every));
      this.ambEvent(ev, rnd);
    }
  }

  /** Klangquellen der aktuellen Map (aus emitters.ts, mapEmitters). Leere Liste = keine. `controls`: Map mit schaltbaren Anlagen, `curfew`: SPERRSTUNDE, `events`: Fluchtroute mit Ereignissen */
  setEmitters(list: Emitter[], controls = this.wantControls, curfew = this.wantCurfew, shift = this.wantShift, events = this.wantEvents) {
    this.wantControls = controls;
    this.wantCurfew = curfew;
    this.wantShift = shift;
    this.wantEvents = events;
    for (const l of this.emitLive.values()) l.stop();
    this.emitLive.clear();
    this.emitters = list;
    if (this.ctx) this.wantOwn();
  }

  /** Klangpakete, die nur manche Maps brauchen (Schleifen ihrer Klangquellen, Anlagen) */
  private wantOwn() {
    if (this.wantControls) this.ambSample(CONTROL_PACK);
    if (this.wantCurfew) this.ambSample(CURFEW_PACK);
    if (this.wantShift) this.ambSample(SHIFT_PACK);
    if (this.wantEvents) this.ambSample(EVENT_PACK);
    for (const e of this.emitters) this.ambSample(OWN_LOOP[e.kind]?.file);
  }

  /** Zahl der gerade klingenden Objekt-Klangquellen je Art (für Tests/Diagnose). */
  get emitterState() {
    const r: Record<string, number> = {};
    for (const e of this.emitLive.keys()) r[e.kind] = (r[e.kind] ?? 0) + 1;
    return r;
  }

  /** Brandflächen der Brandgranaten. Spielgeräusch: folgt der Effektlautstärke, nicht der Umgebungslautstärke. */
  setFires(list: { id: number; pos: Vec }[]) {
    if (!this.ctx) return;
    for (const [id, l] of this.fireLive)
      if (!list.some((f) => f.id === id)) {
        l.stop();
        this.fireLive.delete(id);
      }
    for (const f of list) {
      if (this.fireLive.has(f.id)) continue;
      const l = this.startEmitter({ kind: 'fire', pos: { x: f.pos.x, y: f.pos.y + 0.3, z: f.pos.z }, radius: 45, gain: 1.5, seed: (f.id % 7) / 7 }, this.sfx);
      if (l) this.fireLive.set(f.id, l);
    }
  }

  private updateFires() {
    const t = this.ctx!.currentTime;
    for (const l of this.fireLive.values()) {
      if (t < l.occAt) continue;
      l.occAt = t + 0.4;
      const occ = this.occlusion(this.listenerPos, l.place.pos);
      l.lp.frequency.setTargetAtTime(occ && occ.kind !== 'clear' ? Math.min(16000, occ.lp) : 16000, t, 0.15);
    }
  }

  private updateEmitters() {
    if (this.fireLive.size) this.updateFires();
    if (!this.emitters.length && !this.emitLive.size) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const act = activeEmitters(this.emitters, this.listenerPos);
    const keep = new Set(act.map((a) => a.e));
    for (const [e, l] of this.emitLive) {
      if (keep.has(e)) continue;
      l.stop();
      this.emitLive.delete(e);
    }
    for (const { e, point } of act) {
      let l = this.emitLive.get(e);
      if (!l) {
        l = this.startEmitter(e) ?? undefined;
        if (!l) continue;
        this.emitLive.set(e, l);
      }
      if (e.moving) {
        l.out?.gain.setTargetAtTime(e.gain * (e.level ?? 1), t, 0.12);
        l.rate?.setTargetAtTime(e.pitch ?? 1, t, 0.08);
      }
      // Rohr: Quelle wandert mit dem nächsten Punkt mit
      if (e.to || e.moving) l.place.move({ x: point.x, y: point.y, z: point.z });
      if (t >= l.occAt) {
        l.occAt = t + 0.5;
        const occ = this.occlusion(this.listenerPos, { x: point.x, y: point.y, z: point.z });
        l.lp.frequency.setTargetAtTime(occ && occ.kind !== 'clear' ? Math.min(16000, occ.lp) : 16000, t, 0.15);
      }
      if (l.crackle && t >= l.next) {
        // Neon: ein bis drei kurze Knackser, dann Pause
        l.next = t + 0.6 + Math.random() * 3.5;
        for (let i = 0, n = 1 + Math.floor(Math.random() * 3); i < n; i++) {
          const tt = t + i * (0.03 + Math.random() * 0.08);
          l.crackle.gain.setValueAtTime(0.004 + Math.random() * 0.012, tt);
          l.crackle.gain.setTargetAtTime(0, tt + 0.008, 0.012);
        }
      }
      if (e.kind === 'jungle' && t >= l.next) {
        // Einzelne Rufe aus wechselnder Richtung im Laub, dazwischen Ruhe
        l.next = t + 6 + Math.random() * 13;
        const a = Math.random() * Math.PI * 2;
        this.play('jungle_call', { x: e.pos.x + Math.cos(a) * 13, y: e.pos.y + 3 + Math.random() * 4, z: e.pos.z + Math.sin(a) * 13 }, { gain: 0.16 + Math.random() * 0.16, rate: 0.94 + Math.random() * 0.1, ref: 8, max: 70, bus: 'amb' });
      }
      if (e.kind === 'steam' && t >= l.next) {
        // Dampfstoß: zufällige Variante, leicht versetzt auf dem Rohr
        l.next = t + 5 + Math.random() * 11;
        const sp = AMBIENCE_MANIFEST.sprites.steam;
        this.sprite(sp, l.place.input, t, { gain: 0.5 + Math.random() * 0.4, rate: 0.85 + Math.random() * 0.3 });
      }
    }
  }

  /** Baut den Klang einer Objekt-Quelle; null, solange benötigte Aufnahmen noch laden. */
  private startEmitter(e: Emitter, bus: AudioNode = this.emitBus): LiveEmitter | null {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const bed = (name: string, kinds: Emitter['kind'][]) => (kinds.includes(e.kind) ? this.ambSample(AMBIENCE_MANIFEST.beds[name]?.file) : undefined);
    const fan = bed('fan', ['ac']), motor = bed('motor', ['ac', 'radar', 'heli', 'steam']);
    const flame = e.kind === 'fire' ? this.buffers.get(AMBIENCE_MANIFEST.beds.fire?.file ?? '') : undefined;
    if (e.kind === 'steam') this.ambSample(AMBIENCE_MANIFEST.sprites.steam?.file);
    if (e.kind === 'fire' && !flame) return null;
    const own = OWN_LOOP[e.kind];
    if (own && !this.ambSample(own.file)) return null;
    if ((e.kind === 'ac' && !fan) || ((e.kind === 'radar' || e.kind === 'heli' || e.kind === 'steam') && !motor)) return null;
    const ref = e.ref ? e.ref : e.kind === 'heli' ? 6 : e.kind === 'radar' ? 3 : e.kind === 'fire' ? 2.2 : 1.5;
    const place = new Place(this.field, { x: e.pos.x, y: e.pos.y, z: e.pos.z }, { ref, roll: 1.3, max: e.radius });
    const p = place.input;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 16000;
    const out = ctx.createGain();
    out.gain.value = 0;
    // Ein- und Ausblenden am Rand der Hörweite (keine harten Einsätze)
    out.gain.setTargetAtTime(e.gain * (e.level ?? 1), t, e.moving ? 0.15 : 0.4);
    place.connect(lp).connect(out).connect(bus);
    const srcs: AudioScheduledSourceNode[] = [];
    const loop = (buf: AudioBuffer, bed: { loopStart: number; loopEnd: number }, rate: number, gain: number, dst: AudioNode = p) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.loopStart = bed.loopStart;
      s.loopEnd = bed.loopEnd;
      s.playbackRate.value = rate;
      const g = ctx.createGain();
      g.gain.value = gain;
      s.connect(g).connect(dst);
      s.start(t, bed.loopStart + (own ? 0 : Math.random()) * (bed.loopEnd - bed.loopStart));
      srcs.push(s);
      return s;
    };
    const osc = (type: OscillatorType, f: number, gain: number, filt?: { type: BiquadFilterType; f: number; q?: number }) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = gain;
      if (filt) {
        const b = ctx.createBiquadFilter();
        b.type = filt.type;
        b.frequency.value = filt.f;
        b.Q.value = filt.q ?? 0.7;
        o.connect(b).connect(g);
      } else o.connect(g);
      g.connect(p);
      o.start(t);
      srcs.push(o);
      return { o, g };
    };
    const beds = AMBIENCE_MANIFEST.beds;
    const k = 0.94 + e.seed * 0.12;
    let crackleNode: GainNode | undefined, pitch: AudioParam | undefined;
    switch (e.kind) {
      case 'ac':
        loop(fan!, beds.fan, k, 0.8);
        if (motor) loop(motor, beds.motor, 1.7 * k, 0.18); // Kompressor
        break;
      case 'fire': {
        loop(flame!, beds.fire, k, 1.6);
        // tiefes Fauchen unter dem Knistern
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        n.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 170;
        f.Q.value = 0.5;
        const g = ctx.createGain();
        g.gain.value = 0.16;
        n.connect(f).connect(g).connect(p);
        n.start(t, Math.random());
        srcs.push(n);
        break;
      }
      case 'musicbox':
      case 'rail':
      case 'maglev':
      case 'water':
      case 'jungle':
      case 'swell':
      case 'flare':
      case 'rotor':
      case 'sea': {
        // Schleife aus einem Klangpaket; das Karussell beginnt sein Lied von vorn
        const from = (own!.start ?? 0) + 0.1;
        pitch = loop(this.buffers.get(own!.file)!, { loopStart: from, loopEnd: from + own!.loop! }, e.pitch ?? 1, 1).playbackRate;
        break;
      }
      case 'radar':
        loop(motor!, beds.motor, 1.35, 0.55);
        osc('sine', 118, 0.025); // Antriebs-Grundton
        break;
      case 'steam':
        // leises Strömen im Rohr, die Dampfstöße kommen in updateEmitters()
        loop(motor!, beds.motor, 0.55, 0.12, (() => {
          const f = ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = 280;
          f.connect(p);
          return f;
        })());
        break;
      case 'neon': {
        // Netzbrummen der Vorschaltgeräte (100 Hz + Oberwellen) mit gelegentlichem Knistern
        osc('sawtooth', 100, 0.022, { type: 'bandpass', f: 1800, q: 0.6 });
        osc('square', 200, 0.006, { type: 'highpass', f: 2500 });
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        n.loop = true;
        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 3500;
        const crackle = ctx.createGain();
        crackle.gain.value = 0;
        n.connect(hp).connect(crackle).connect(p);
        n.start(t);
        srcs.push(n);
        crackleNode = crackle;
        break;
      }
      case 'heli': {
        // Rotor im Leerlauf: gefiltertes Rauschen, im Takt der sichtbaren Blattdrehung gepulst; Turbine aus der Motoraufnahme
        const n = ctx.createBufferSource();
        n.buffer = this.noise;
        n.loop = true;
        const lpf = ctx.createBiquadFilter();
        lpf.type = 'lowpass';
        lpf.frequency.value = 420;
        const amp = ctx.createGain();
        amp.gain.value = 0.15;
        const lfo = ctx.createOscillator();
        // Pulsform: Summe der ersten Harmonischen (schmale „Wumm“-Stöße statt Sinus)
        const H = 8;
        const real = new Float32Array(H + 1),
          imag = new Float32Array(H + 1);
        for (let h = 1; h <= H; h++) real[h] = 1 - h / (H + 1);
        lfo.setPeriodicWave(ctx.createPeriodicWave(real, imag, { disableNormalization: false }));
        lfo.frequency.value = HELI_BLADE_HZ;
        const depth = ctx.createGain();
        depth.gain.value = 0.55;
        lfo.connect(depth).connect(amp.gain);
        n.connect(lpf).connect(amp).connect(p);
        n.start(t);
        lfo.start(t);
        srcs.push(n, lfo);
        loop(motor!, beds.motor, 2.3, 0.35); // Turbine
        osc('sine', 3150, 0.004); // Turbinenpfeifen
        break;
      }
    }
    return {
      place,
      lp,
      occAt: 0,
      next: t + 1 + Math.random() * 4,
      crackle: crackleNode,
      out,
      rate: pitch,
      stop: () => {
        const now = ctx.currentTime;
        out.gain.cancelScheduledValues(now);
        out.gain.setTargetAtTime(0, now, 0.25);
        for (const s of srcs) s.stop(now + 1.2);
        setTimeout(() => place.release(), 1400);
      },
    };
  }

  private ambGainTarget = -1;
  private applyAmbGain() {
    const v = AMB_LEVEL * settings.get().ambienceVolume * this.duck * style().amb;
    if (Math.abs(v - this.ambGainTarget) < 0.005) return;
    this.ambGainTarget = v;
    this.amb.gain.setTargetAtTime(v, this.ctx!.currentTime, 0.3);
  }

  private ambEvent(ev: AmbienceEvent, rnd: (r: [number, number]) => number) {
    const sp = AMBIENCE_MANIFEST.sprites[ev.sprite];
    if (!sp || !this.buffers.get(sp.file) || this.voices > 40) return;
    const ctx = this.ctx!;
    const a = Math.random() * Math.PI * 2;
    const d = rnd(ev.dist);
    const L = this.listenerPos;
    // ferne, laute Quelle: Pegel steckt in ev.gain, der Ort liefert die Richtung
    const p = new Place(this.field, { x: L.x + Math.cos(a) * d, y: L.y + rnd(ev.height), z: L.z + Math.sin(a) * d }, { ref: d * 0.6, roll: 1, life: 20 });
    p.connect(this.ambLP);
    let dst: AudioNode = p.input;
    if (ev.lp) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = ev.lp;
      lp.connect(dst);
      dst = lp;
    }
    this.sprite(sp, dst, ctx.currentTime, { gain: ev.gain, rate: rnd(ev.rate) });
  }

  /** Anzahl geladener Sample-Dateien (für Tests/Diagnose). */
  get samplesLoaded() {
    return this.buffers.size;
  }

  /** Spielt eine (zufällige oder bestimmte) Variante eines Sprites ab. false = nicht geladen. */
  private sprite(sp: SoundSprite | undefined, dst: AudioNode, t: number, o: { gain?: number; rate?: number; variant?: number; filter?: number } = {}): boolean {
    if (!sp || !this.ctx) return false;
    const buf = this.buffers.get(sp.file);
    if (!buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = o.rate ?? 1;
    const g = this.ctx.createGain();
    g.gain.value = o.gain ?? 1;
    let last: AudioNode = src;
    if (o.filter) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = o.filter;
      src.connect(lp);
      last = lp;
    }
    last.connect(g).connect(dst);
    const v = o.variant ?? Math.floor(Math.random() * sp.count);
    src.start(Math.max(t, this.ctx.currentTime), (sp.start ?? 0) + (v % sp.count) * sp.slot, sp.slot);
    this.voices++;
    src.onended = () => this.voices--;
    return true;
  }

  private clip(name: string, dst: AudioNode, t: number, o: { gain?: number; rate?: number; variant?: number } = {}) {
    return this.sprite(SOUND_MANIFEST.clips[name], dst, t, o);
  }

  /** Einen Klang nach Namen abspielen, an einem Ort (pos) oder direkt am Ohr (null). false = nicht geladen oder zu weit weg. */
  play(name: string, pos: Vec | null, o: PlayOpts = {}): boolean {
    if (!this.ctx) return false;
    const n = this.out(pos, o.ref ?? 1.6, o.max ?? 30, o.gain ?? 1, o);
    if (!n) return false;
    this.send(n.node, (o.send ?? (o.bus === 'ui' ? 0 : pos ? 0.06 : 0.03)) * n.wet);
    if (o.echo) this.toEcho(n.node, o.echo * n.wet);
    if (o.low) this.toSub(n.node, o.low * n.wet);
    // Die Lautstärke steckt schon in der Ausgangskette
    return this.clip(name, n.node, Math.max(o.at ?? 0, this.ctx.currentTime) + n.delay, { ...o, gain: 1 });
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = settings.get(),
      st = style();
    this.wireOutput();
    this.master.gain.value = s.masterVolume;
    this.sfx.gain.value = s.sfxVolume;
    this.gunOut.gain.value = s.sfxVolume * 0.9 * st.gun;
    this.revBus.gain.value = WET * st.wet * (this.field.speakers ? 0.8 : 1);
    this.ui.gain.value = s.uiVolume;
    this.radioBus.gain.value = s.radioVolume * 0.55;
    this.eq.forEach((f, i) => (f.gain.value = st.eq[i]));
    for (const c of this.comps) [c.threshold.value, c.ratio.value] = st.comp;
    this.applyMusicGain();
    this.startMusic();
    this.ambGainTarget = -1;
    this.applyAmbGain();
  }

  setListener(pos: Vec, fwd: Vec, up: Vec = { x: 0, y: 1, z: 0 }) {
    if (!this.ctx) return;
    this.listenerPos = pos;
    this.ring4.forEach((p, i) => p.move(this.ringPos(i), 0.01));
    this.field.listen(pos, fwd);
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(pos.x, t, 0.01);
      l.positionY.setTargetAtTime(pos.y, t, 0.01);
      l.positionZ.setTargetAtTime(pos.z, t, 0.01);
      l.forwardX.setTargetAtTime(fwd.x, t, 0.01);
      l.forwardY.setTargetAtTime(fwd.y, t, 0.01);
      l.forwardZ.setTargetAtTime(fwd.z, t, 0.01);
      l.upX.value = up.x;
      l.upY.value = up.y;
      l.upZ.value = up.z;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(fwd.x, fwd.y, fwd.z, up.x, up.y, up.z);
    }
  }

  /** Ausgangskette für einen Klang an Position pos (null = nicht räumlich, z. B. eigene Waffe). */
  private out(pos: Vec | null, refDist = 2, maxDist = 120, gain = 1, { shot = false, prio = false, occ: wall = 1, bus = 'sfx' }: { shot?: boolean; prio?: boolean; occ?: number; bus?: 'sfx' | 'ui' | 'amb' } = {}): { node: AudioNode; delay: number; far: number; wet: number } | null {
    if (!this.ctx) return null;
    // Eigene Geräusche fallen nie weg, auch nicht im größten Gefecht
    if (pos && !prio && this.voices > 56) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    if (!pos) {
      toStereo(g);
      g.connect(shot ? this.gunBus : bus === 'amb' ? this.emitBus : this[bus]);
      return { node: g, delay: 0, far: 0, wet: 1 };
    }
    const dx = pos.x - this.listenerPos.x,
      dy = pos.y - this.listenerPos.y,
      dz = pos.z - this.listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > maxDist * 1.4) return null;
    // Schüsse tragen weiter
    const p = new Place(this.field, pos, { ref: refDist, roll: shot ? 0.65 : 1.1, max: maxDist, life: 9 });
    let last: AudioNode = g;
    // Verdeckung: durch Wände (Dicke/Material) stark, um Kanten/über Hindernisse (Beugung) leicht gedämpft
    const o = dist > 1.5 ? this.occlusion(this.listenerPos, pos) : null;
    const occ = o && o.kind !== 'clear' ? o : null;
    if (occ || dist > 30) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      const air = Math.max(1500, 9000 - dist * 90);
      // `wall` < 1: durchdringende Klänge verlieren weniger Höhen und Pegel
      lp.frequency.value = occ ? Math.min(air, occ.lp * Math.pow(9000 / Math.min(9000, occ.lp), 1 - wall)) : air;
      g.connect(lp);
      last = lp;
      if (occ) g.gain.value *= Math.pow(occ.gain, wall);
    }
    last.connect(p.input);
    p.connect(shot ? this.shotClip : bus === 'amb' ? this.emitBus : this.sfx);
    // Hall fällt langsamer ab als der direkte Schall
    const wet = Math.sqrt(refDist / (refDist + 1.1 * Math.max(0, dist - refDist)));
    return { node: g, delay: dist / 343, far: Math.min(1, dist / 80), wet };
  }

  private noiseSrc(t: number, dur: number) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    const off = Math.random() * 1.5;
    s.start(t, off, dur + 0.05);
    this.voices++;
    s.onended = () => this.voices--;
    return s;
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  /** eigene Schüsse; fremde gehen hinter der Höhenanhebung direkt in `shotClip` */
  private gunBus!: GainNode;
  private shotClip!: WaveShaperNode;
  private gunOut!: GainNode;

  private burst(dst: AudioNode, t: number, o: { type: BiquadFilterType; freq: number; q?: number; peak: number; attack?: number; decay: number }) {
    const ctx = this.ctx!;
    const src = this.noiseSrc(t, o.decay + 0.1);
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.frequency.value = o.freq;
    f.Q.value = o.q ?? 0.8;
    const g = ctx.createGain();
    this.env(g, t, o.peak, o.attack ?? 0.002, o.decay);
    src.connect(f).connect(g).connect(dst);
  }

  private tone(dst: AudioNode, t: number, o: { type: OscillatorType; f0: number; f1?: number; peak: number; attack?: number; decay: number }) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = o.type;
    osc.frequency.setValueAtTime(o.f0, t);
    if (o.f1) osc.frequency.exponentialRampToValueAtTime(o.f1, t + o.decay);
    const g = ctx.createGain();
    this.env(g, t, o.peak, o.attack ?? 0.003, o.decay);
    osc.connect(g).connect(dst);
    osc.start(t);
    osc.stop(t + (o.attack ?? 0.003) + o.decay + 0.05);
    this.voices++;
    osc.onended = () => this.voices--;
  }

  // ------------------------------------------------------------------ Waffen

  /** `left`: Schuss, die nach diesem noch im Magazin sind (nur eigene Waffe) */
  gunshot(def: WeaponDef, pos: Vec | null, own: boolean, left = 99) {
    if (def.category === 'knife') {
      this.play('knife_swing', pos, { gain: own ? 0.72 : 1, ref: 2, max: 25 });
      return;
    }
    const o = this.out(pos, own ? 1 : 6, 260, own ? 0.9 : 0.95, { shot: true });
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    const far = o.far;
    const gs = SOUND_MANIFEST.guns[def.id];
    this.send(o.node, own ? SHOT_WET.own : SHOT_WET.other * o.wet, own ? SHOT_WET.ownIndoor : SHOT_WET.otherIndoor);
    this.toEcho(o.node, own ? 1 : 0.85 * o.wet);
    this.toSub(o.node, own ? 1.6 : 0.8 * o.wet);
    const rate = 0.985 + Math.random() * 0.03;
    // Nah-/Fernaufnahme überblenden (ab ~15 m zunehmend die Fernaufnahme mit Hall der Umgebung)
    const mix = own ? 0 : Math.min(1, Math.max(0, (far * 80 - 15) / 45));
    // eigene Schüsse: nie zweimal dieselbe Aufnahme hintereinander
    const n = gs?.near.count ?? 1;
    if (own) this.lastShotVar = (this.lastShotVar + 1 + Math.floor(Math.random() * Math.max(1, n - 1))) % n;
    const nearOk = mix < 1 && this.sprite(gs?.near, o.node, t, { gain: 1 - mix * 0.7, rate, variant: own ? this.lastShotVar : undefined });
    const farOk = mix > 0 && this.sprite(gs?.far, o.node, t, { gain: 0.6 + mix * 1.3, rate, filter: 13000 - mix * 7000 });
    if (!nearOk && !farOk) this.burst(o.node, t, { type: 'lowpass', freq: 2400, q: 0.7, peak: 0.9, decay: 0.22 }); // Aufnahmen laden noch
    if (own) this.afterShot(def, t);
    if (own && left < 99) this.lastRounds(def, t, left);
  }
  /** Die letzten Patronen hört man: Der Verschluss klackt heller und lauter, beim letzten Schuss bleibt er offen stehen */
  private lastRounds(def: WeaponDef, t: number, left: number) {
    const from = Math.max(2, Math.ceil(def.magSize * 0.2));
    if (def.shells || cycleTime(def.id, def.fireInterval) !== null || left >= from) return;
    const k = 1 - left / from;
    this.play('dry', null, { gain: 0.35 + 0.5 * k, rate: 1.12 + 0.3 * k, at: t + 0.018 });
    const last = { gain: 0.42, rate: 1.22, at: t + 0.03 };
    if (left === 0) def.category === 'pistol' ? this.play('pistol_slide', null, last) : this.play('rifle_bolt', null, last);
  }
  private lastShotVar = 0;

  /** Nach dem eigenen Schuss: Repetieren (Pumpgun, Repetierer) und die Hülse, die neben einem aufschlägt */
  private afterShot(def: WeaponDef, t: number) {
    const shotgun = def.category === 'shotgun';
    const manual = cycleTime(def.id, def.fireInterval);
    let drop = t + 0.36 + Math.random() * 0.12;
    if (manual !== null) {
      const at = t + manual - PRE;
      this.play(shotgun ? 'rack' : 'bolt', null, { gain: 0.9, at });
      drop = at + 0.62;
    }
    const small = def.category === 'pistol' || def.category === 'smg';
    this.play(shotgun ? 'casing_shell' : small ? 'casing' : 'casing_rifle', null, { gain: 0.25 + Math.random() * 0.31, rate: 0.94 + Math.random() * 0.12, at: drop });
  }

  /** laufende Nachladegeräusche je Spieler (eigene: -1) */
  private reloads = new Map<number, GainNode>();
  /** Nachladen abgebrochen (Schuss, Waffenwechsel, Tod): schon geplante Geräusche verstummen */
  stopReload(who = -1) {
    const g = this.reloads.get(who);
    if (!g || !this.ctx) return;
    this.reloads.delete(who);
    g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
  }
  /** `spent`: verschossene Patronen (leergeschossen: mit Durchladen) */
  reload(def: WeaponDef, pos: Vec | null, spent = def.magSize, loaded = spent, who = -1, slow = 1) {
    this.stopReload(who);
    const o = this.out(pos, 1.6, 26, pos ? 1.1 : 0.46);
    if (!o) return;
    this.reloads.set(who, o.node as GainNode);
    const t0 = this.ctx!.currentTime + o.delay - PRE;
    const c = def.category;
    const empty = spent >= def.magSize;
    const at = (name: string, k: number, p: { rate?: number; gain?: number } = {}) => this.clip(name, o.node, t0 + k, { ...p, rate: (p.rate ?? 1) * (0.98 + Math.random() * 0.04) });
    // Zeitpunkte kommen aus der Bewegung der Waffe (fpanim.ts)
    const plan = reloadPlan(def, empty, Math.max(1, loaded));
    // `slow` < 1: schneller nachladen (Verbesserung in LETZTE SCHICHT)
    const E = slow === 1 ? plan : { ...plan, in: plan.in.map((x) => x * slow), out: plan.out && plan.out * slow, bolt: plan.bolt && plan.bolt * slow, open: plan.open && plan.open * slow, close: plan.close && plan.close * slow };
    if (c === 'lmg') {
      // Verschluss spannen – Deckel auf – leerer Kasten ab – neuer Kasten dran, Gurt einlegen – Deckel zu – Verschluss vor
      at('rifle_bolt', E.open! * 0.36, { rate: 0.86 });
      at('rack', E.open!, { rate: 0.8, gain: 0.8 });
      at('rifle_out', E.out!, { rate: 0.8, gain: 1.1 });
      at('rifle_in', E.in[0], { rate: 0.8, gain: 1.15 });
      for (let i = 0; i < 4; i++) at('casing_rifle', E.in[0] + 0.32 + i * 0.09, { rate: 0.8 + i * 0.04, gain: 0.5 });
      if (E.close) at('rifle_in', E.close, { rate: 0.68, gain: 1.2 });
      if (E.bolt) at('rifle_bolt', E.bolt, { rate: 0.84 });
    } else if (c === 'pistol') {
      at('pistol_out', E.out!);
      at('pistol_in', E.in[0]);
      if (E.bolt) at('pistol_slide', E.bolt);
    } else if (c === 'shotgun') {
      // eine Patrone je Klick, passend zur Hand
      for (const k of E.in) this.clip('shell', o.node, t0 + k, { rate: 0.95 + Math.random() * 0.1 });
      if (E.bolt) at('rack', E.bolt);
    } else {
      // Magazin raus – rein – Durchladen
      const rate = c === 'smg' ? 1.08 : c === 'sniper' ? 0.93 : def.id === 'ak' ? 0.96 : 1;
      at('rifle_out', E.out!, { rate });
      at('rifle_in', E.in[0], { rate });
      if (E.bolt) at(c === 'sniper' ? 'bolt' : 'rifle_bolt', E.bolt, { rate });
    }
  }

  /** Handgriffe beim Ansehen der eigenen Waffe; bricht mit `stopReload(LOOK_SOUND)` ab */
  handle(list: readonly (readonly [t: number, clip: string, rate: number, gain: number])[]) {
    this.stopReload(LOOK_SOUND);
    const o = this.out(null, 1, 2, 0.5);
    if (!o) return;
    this.reloads.set(LOOK_SOUND, o.node as GainNode);
    const t0 = this.ctx!.currentTime + o.delay;
    for (const [t, name, rate, gain] of list) this.clip(name, o.node, t0 + t, { rate: rate * (0.97 + Math.random() * 0.06), gain });
  }

  dry(pos: Vec | null) {
    this.play('dry', pos, { gain: 1.21, max: 12 });
  }

  /** Waffe ziehen; Messer und Granaten klingen anders als eine Schusswaffe */
  draw(pos: Vec | null, def?: WeaponDef | null) {
    const name = def?.category === 'knife' ? 'knife_draw' : def?.category === 'grenade' ? 'pin' : 'draw';
    this.play(name, pos, { gain: 0.72, rate: (def?.category === 'pistol' ? 1.1 : 1) * (0.96 + Math.random() * 0.08), max: 14 });
  }

  throwNade(pos: Vec | null) {
    this.play('throw', pos, { gain: 0.81, max: 14 });
  }

  // ------------------------------------------------------------------ Bewegung

  private stepNo = 0;
  /** Liegen dort Scherben? (setzt das Spiel) */
  shardsAt: ((pos: Vec) => boolean) | null = null;
  footstep(pos: Vec, surface: SurfaceClass, own: boolean, loudness = 1) {
    const o = this.out(own ? null : pos, 4, 45, (own ? 0.33 : 1.15) * loudness);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    const sp = SOUND_MANIFEST.steps[surface === 'glass' ? 'tile' : surface] ?? SOUND_MANIFEST.steps.stone;
    // linker und rechter Fuß leicht verschieden, nie zweimal derselbe Schritt
    this.stepNo++;
    this.send(o.node, own ? STEP_WET.own : STEP_WET.other * o.wet);
    this.sprite(sp, o.node, t, { rate: (this.stepNo % 2 ? 0.98 : 1.03) * (0.96 + Math.random() * 0.08), gain: 0.88 + Math.random() * 0.24, variant: own ? this.stepNo * 3 + (this.stepNo >> 3) : undefined });
    if (own && this.stepNo % 2) this.clip('gear', o.node, t + 0.02, { gain: 1.1, rate: 0.95 + Math.random() * 0.1 });
    if (this.shardsAt?.(pos)) this.clip('glass_step', o.node, t + 0.01, { gain: 1.6, rate: 0.92 + Math.random() * 0.16 });
  }

  surfaceOf(mat: MaterialId | null): SurfaceClass {
    return mat ? (MATERIALS[mat]?.surface ?? 'stone') : 'stone';
  }

  jump(pos: Vec, own: boolean, surface: SurfaceClass = 'stone') {
    this.play('gear', own ? null : pos, { gain: own ? 0.49 : 1.96, ref: 2, max: 25 });
    this.footstep(pos, surface, own, 0.7);
  }

  land(pos: Vec, own: boolean, hard: boolean, surface: SurfaceClass = 'stone') {
    const o = this.out(own ? null : pos, 2.4, 40, own ? 0.55 : 1.8);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    const sp = SOUND_MANIFEST.steps[surface === 'glass' ? 'tile' : surface] ?? SOUND_MANIFEST.steps.stone;
    this.send(o.node, own ? STEP_WET.own : STEP_WET.other * o.wet);
    this.sprite(sp, o.node, t, { rate: 0.82, gain: hard ? 1.2 : 0.85 });
    this.sprite(sp, o.node, t + 0.035, { rate: 0.95, gain: 0.6 });
    this.clip('gear', o.node, t, { gain: 1.2 });
    if (hard) this.clip('bodyfall', o.node, t, { gain: 0.5, rate: 1.25 });
  }

  /** Körper schlägt auf dem Boden auf */
  bodyFall(pos: Vec, delay = 0.55) {
    if (this.ctx) this.play('bodyfall', pos, { gain: 1.21, ref: 2.5, max: 35, at: this.ctx.currentTime + delay, rate: 0.95 + Math.random() * 0.1 });
  }

  // ------------------------------------------------------------------ Treffer / Feedback

  /**
   * Trefferton. Kopfschuss: heller Helmtreffer; Abschuss: tiefer Schlag plus Zweiklang, der mit jedem weiteren
   * Abschuss der Runde (`streak`) eine Stufe höher klingt.
   */
  hitmarker(headshot: boolean, kill: boolean, streak = 0) {
    this.play(headshot ? 'headshot' : 'hit', null, { gain: headshot ? 1 : 0.9, bus: 'ui' });
    if (!kill) return;
    if (streak) this.play('kill', null, { gain: 0.52, bus: 'ui', variant: Math.min(streak, 5) - 1 });
    else this.play('assist', null, { gain: 0.64, bus: 'ui' });
  }

  /** Kugel trifft einen Körper; Messer schneidet hörbar anders */
  flesh(pos: Vec, knife = false) {
    this.play(knife ? 'knife_hit' : 'flesh', pos, { gain: knife ? 1.44 : 2.25, ref: 2.5, max: 45, rate: 0.95 + Math.random() * 0.1 });
  }

  hurt(heavy: boolean) {
    this.play('hurt', null, { gain: heavy ? 0.72 : 0.3, rate: heavy ? 0.92 : 1.02 });
  }

  bulletBy(pos: Vec) {
    this.play('flyby', pos, { gain: 1, ref: 1.4, max: 8, rate: 0.95 + Math.random() * 0.12 });
  }

  private impactBudget = { t: 0, n: 0 };
  /** Geschoss-Einschlag je Material, gelegentlich mit Querschläger. Schrotladungen treffen vielfach: höchstens 4 pro 50 ms. */
  impact(pos: Vec, surface: SurfaceClass) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.impactBudget.t > 0.05) this.impactBudget = { t: now, n: 0 };
    if (++this.impactBudget.n > 4) return;
    const gain = (surface === 'metal' ? 1.56 : 0.72) / (1 + 0.35 * (this.impactBudget.n - 1)) ** 2;
    this.play(surface, pos, { gain, ref: 2, max: 50, rate: 0.93 + Math.random() * 0.16 });
    if (Math.random() < (surface === 'metal' ? 0.28 : surface === 'stone' ? 0.12 : 0)) this.play('ricochet', pos, { gain: 0.49, ref: 3, max: 50, at: now + 0.02, rate: 0.9 + Math.random() * 0.2 });
  }

  private panesAt = { t: 0, n: 0 };
  /** Fensterscheibe springt oder zerbricht */
  pane(pos: Vec, broken: boolean) {
    if (!this.ctx) return;
    if (!broken) return void this.play('glass_crack', pos, { gain: 0.9, ref: 2.5, max: 55, rate: 0.94 + Math.random() * 0.14 });
    // Druckwelle: viele Scheiben auf einmal klingen wie drei oder vier
    const now = this.ctx.currentTime;
    if (now - this.panesAt.t > 0.25) this.panesAt = { t: now, n: 0 };
    if (++this.panesAt.n > 4) return;
    this.play('glass_break', pos, { gain: 1.32 / (1 + 0.3 * (this.panesAt.n - 1)) ** 2, ref: 4, max: 85, prio: this.panesAt.n === 1, send: 0.14, echo: 0.35, rate: 0.93 + Math.random() * 0.14, at: now + 0.03 * (this.panesAt.n - 1) });
  }

  /** Basis: jemand springt ins Wasser */
  splash(pos: Vec) {
    this.play('splash', pos, { gain: 1, ref: 4, max: 70, rate: 0.94 + Math.random() * 0.12 });
  }

  // ------------------------------------------------------------------ Granaten / Ziel

  explosion(pos: Vec) {
    this.play('explosion', pos, { gain: 1.21, ref: 11, max: 300, prio: true, send: 0.22, echo: 1, low: 0.6, rate: 0.96 + Math.random() * 0.08 });
    this.deafen(1 - Math.hypot(pos.x - this.listenerPos.x, pos.y - this.listenerPos.y, pos.z - this.listenerPos.z) / 9, 1.6);
  }

  /** Die Bombe geht hoch: auf der ganzen Map zu hören, Wände schlucken nur wenig */
  bombExplosion(pos: Vec) {
    this.play('bomb_explosion', pos, { gain: 0.81, ref: 34, max: 500, prio: true, occ: 0.3, send: 0.25, echo: 1, low: 0.8 });
    this.deafen(1 - Math.hypot(pos.x - this.listenerPos.x, pos.y - this.listenerPos.y, pos.z - this.listenerPos.z) / 24, 2.6);
  }

  flashbang(pos: Vec) {
    this.play('flashbang', pos, { gain: 1.21, ref: 8, max: 140, prio: true, send: 0.2, echo: 0.8 });
  }

  /** Brandgranate zerspringt und fängt Feuer */
  ignite(pos: Vec) {
    this.play('ignite', pos, { gain: 0.9, ref: 6, max: 110, prio: true, send: 0.15, echo: 0.35 });
  }

  /** Rauch löscht das Feuer */
  fireOut(pos: Vec) {
    this.play('fire_out', pos, { gain: 1.21, ref: 3, max: 50 });
  }

  smokePop(pos: Vec) {
    this.play('smoke', pos, { gain: 1.21, ref: 4, max: 70, prio: true });
  }

  bounce(pos: Vec) {
    this.play('bounce', pos, { gain: 0.81, ref: 2.2, max: 35, rate: 0.94 + Math.random() * 0.12 });
  }

  /** Dumpfes Gehör nach einer nahen Explosion: a = 0 … 1, klingt in `sec` Sekunden ab */
  private deafen(a: number, sec: number) {
    if (!this.ctx || a <= 0) return;
    const f = this.muffle.frequency,
      t = this.ctx.currentTime + 0.09;
    f.cancelScheduledValues(t);
    f.setTargetAtTime(9000 * Math.pow(0.07, Math.min(1, a)), t, 0.03);
    f.setTargetAtTime(OPEN_EAR, t + sec * 0.35, sec * 0.3);
  }

  /** Ohrenpfeifen und dumpfes Gehör nach einer Blendgranate */
  setRinging(amount: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (amount <= 0.01) {
      if (!this.ringing) return;
      this.duck = 1;
      this.applyAmbGain();
      this.muffle.frequency.setTargetAtTime(OPEN_EAR, t, 0.35);
      this.sfx.gain.setTargetAtTime(settings.get().sfxVolume, t, 0.2);
      const r = this.ringing;
      r.gain.gain.setTargetAtTime(0, t, 0.3);
      for (const o of r.osc) o.stop(t + 1.6);
      this.ringing = null;
      return;
    }
    if (!this.ringing) {
      const gain = toStereo(this.ctx.createGain());
      gain.gain.value = 0;
      gain.connect(this.ctx.destination);
      // zwei dicht nebeneinander liegende Töne schweben: klingt nach Ohr statt nach Testton
      const osc = [4180, 4197, 6260].map((f, i) => {
        const o = this.ctx!.createOscillator(),
          g = this.ctx!.createGain();
        o.frequency.value = f;
        g.gain.value = i === 2 ? 0.25 : 0.5;
        o.connect(g).connect(gain);
        o.start();
        return o;
      });
      this.ringing = { osc, gain };
    }
    const s = settings.get();
    this.ringing.gain.gain.setTargetAtTime(0.05 * amount * s.sfxVolume * s.masterVolume, t, 0.05);
    this.muffle.frequency.setTargetAtTime(9000 * Math.pow(0.06, amount), t, 0.04);
    this.sfx.gain.setTargetAtTime(s.sfxVolume * (1 - amount * 0.55), t, 0.1);
    this.duck = 1 - amount * 0.8;
    this.applyAmbGain();
  }

  /**
   * Piepsen der gelegten Bombe. Muss man auf dem ganzen Platz und in den Zugängen hören und orten können: große
   * Reichweite, Wände dämpfen nur gering, fällt nie dem Stimmenlimit zum Opfer.
   */
  beep(pos: Vec, urgent: boolean) {
    if (this.play(urgent ? 'beep_urgent' : 'beep', pos, BOMB_BEEP)) return;
    const o = this.out(pos, BOMB_BEEP.ref, BOMB_BEEP.max, 0.5, BOMB_BEEP);
    if (o) this.tone(o.node, this.ctx!.currentTime + o.delay, { type: 'square', f0: urgent ? 2637 : 2093, peak: 0.5, decay: 0.09 }); // Aufnahmen laden noch
  }
  /** letzte Sekunde: ansteigendes Trillern */
  bombFinal(pos: Vec) {
    this.play('last_second', pos, BOMB_BEEP);
  }
  private plantOut: GainNode | null = null;
  /** Zahlencode eintippen, über die Legezeit verteilt; plantStop() bricht ab */
  plant(pos: Vec, seconds: number) {
    this.plantStop();
    const o = this.out(pos, 3, 60, 0.95, { prio: true, occ: 0.6 });
    if (!o) return;
    this.plantOut = o.node as GainNode;
    const t = this.ctx!.currentTime + o.delay;
    const n = SOUND_MANIFEST.clips.plant_key.count;
    for (let i = 0; i < n; i++) this.clip('plant_key', o.node, t + 0.35 + ((seconds - 0.75) * i) / n + Math.random() * 0.05, { variant: i });
  }
  plantStop() {
    if (!this.plantOut || !this.ctx) return;
    this.plantOut.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02);
    this.plantOut = null;
  }
  /** Bombe scharf */
  planted(pos: Vec) {
    this.plantOut = null;
    this.play('armed', pos, { ...BOMB_BEEP, gain: 1 });
  }
  defuse(pos: Vec) {
    this.play('defuse', pos, { gain: 0.64, ref: 3, max: 45, prio: true });
  }
  defused(pos: Vec) {
    this.play('defused', pos, { ...BOMB_BEEP, gain: 1 });
  }
  pickup() {
    this.play('pickup', null, { gain: 0.64 });
  }

  // ------------------------------------------------------------------ Zombies / Welt

  growl(pos: Vec, heavy = false) {
    this.play(heavy ? 'growl_heavy' : 'growl', pos, { gain: heavy ? 2.25 : 1.21, ref: 3.2, max: 55, rate: 0.88 + Math.random() * 0.26 });
  }

  zombieAttack(pos: Vec) {
    this.play('zattack', pos, { gain: 0.78, ref: 2.4, max: 32, rate: 0.94 + Math.random() * 0.14 });
  }

  zombieDie(pos: Vec) {
    this.play('zdie', pos, { gain: 1, ref: 3, max: 45, rate: 0.9 + Math.random() * 0.2 });
    this.bodyFall(pos, 0.6);
  }

  door(pos: Vec) {
    this.play('door', pos, { gain: 0.65, ref: 6, max: 120, prio: true, send: 0.15, echo: 0.4 });
  }

  /** Schalter, Schotts und Bewässerung (Terrarium) */
  control(kind: keyof typeof CONTROL_CLIP, pos: Vec, rate = 1) {
    const [clip, gain, ref, max] = CONTROL_CLIP[kind];
    this.play(clip, pos, { gain, ref, max, rate: rate * (0.97 + Math.random() * 0.06) });
  }

  /** Geräusche der SPERRSTUNDE: Bohrer, Tresor, Beute, Stromausfall, Zug, Taschenlampe */
  private drillTurn = 0;
  curfew(kind: CurfewSound, pos: Vec, own: boolean, turn = 0) {
    const [clip, gain, ref, max, echo] = CURFEW_CLIP[kind];
    const near = own && (kind === 'light' || kind === 'horn' || kind === 'leave' || kind === 'perfect' || kind === 'stim' || kind === 'sonar');
    // Stromausfall und Bahn kommen genau einmal: nie dem Stimmenlimit opfern
    const once = kind === 'blackout' || kind === 'horn' || kind === 'train' || kind === 'leave' || kind === 'power' || kind === 'lure' || kind === 'thud';
    this.play(clip, near ? null : pos, { gain: near && kind === 'horn' ? gain * 0.5 : gain, ref, max, echo, prio: once, ...(kind === 'drill' ? { variant: this.drillTurn++ } : kind === 'perfect' && { variant: turn }) });
  }
  /** Fund: je seltener, desto höher, länger und voller */
  curfewFind(tier: number) {
    this.play(`cf_find${Math.max(0, Math.min(4, tier))}`, null, { gain: 0.62 + tier * 0.07, bus: 'ui', prio: tier > 1 });
  }
  /** Ein Ereignis der Nacht beginnt · Aufstieg eines Infizierten, Rückkehr als Mensch */
  curfewCue(kind: 'act' | 'rise') {
    this.play(`cf_${kind}`, null, { gain: 0.6, bus: 'ui' });
  }

  /** Kampfgeräusche der LETZTEN SCHICHT; `own` = selbst ausgelöst */
  shift(kind: ShiftSound, pos: Vec, own = false) {
    const [clip, gain, ref, max, echo, prio] = SHIFT_CLIP[kind];
    this.play(clip, pos, { gain: own && kind === 'buddy' ? gain * 0.7 : gain, ref, max, echo, prio, rate: 0.94 + Math.random() * 0.12 });
    if (kind === 'blast' || kind === 'bolt' || kind === 'slam') {
      const d = Math.hypot(pos.x - this.listenerPos.x, pos.y - this.listenerPos.y, pos.z - this.listenerPos.z);
      if (kind !== 'blast' && d < 7) this.deafen(0.45 * (1 - d / 7), 0.9);
    }
  }
  /** Ansagen ohne Ort: Karten, Wahl, Schichtsirene, Boss … */
  shiftCue(kind: ShiftCue, variant = 0) {
    this.ensure();
    const [clip, gain] = SHIFT_CUE[kind];
    this.play(clip, null, { gain, bus: 'ui', prio: true, variant });
  }
  /** Donner: Der Schall braucht seine Zeit, ferne Blitze rollen nur noch. Der Ort liegt auf der Linie zum Einschlag */
  thunder(k: number, dist: number, at: Vec) {
    if (!this.ctx) return;
    const l = this.listenerPos,
      dx = at.x - l.x,
      dz = at.z - l.z,
      n = Math.hypot(dx, dz) || 1,
      near = dist < 420;
    this.play(near ? 'thunder_near' : 'thunder_far', { x: l.x + (dx / n) * 40, y: l.y + 14, z: l.z + (dz / n) * 40 }, { gain: (near ? 0.75 : 0.62) * (0.55 + 0.45 * k), ref: 40, max: 400, occ: 0.4, bus: 'amb', prio: near, rate: 0.9 + Math.random() * 0.2, at: this.ctx.currentTime + Math.min(3.2, dist / 340) });
  }

  alarm(pos: Vec | null) {
    this.play('alarm', pos, { gain: 0.81, ref: 10, max: 300, prio: true });
  }

  // ------------------------------------------------------------------ UI / Ansagen

  /** Herzschlag (Zombie Escape, Zombie in der Nähe): zwei dumpfe Schläge, lauter je näher */
  heartbeat(intensity: number) {
    this.ensure();
    this.play('heartbeat', null, { gain: 0.12 + 1.1 * Math.max(0, Math.min(1, intensity)) ** 1.5, bus: 'ui' });
  }

  /** Klänge der Kisten vorladen (Depot) */
  prepareCases() {
    this.ensure();
    this.ambSample(CASE_PACK);
  }
  private caseTick = 0;
  /** Öffnungsszene einer Kiste; `rarity` = Stufe der Seltenheit (0 … 4) für den Fund */
  caseCue(cue: OpenCue, rarity: number) {
    this.ensure();
    if (cue === 'drop') this.caseTick = 0;
    const o = { bus: 'ui', prio: true } as const;
    if (cue === 'tick') this.play('case_tick', null, { ...o, variant: this.caseTick++ });
    else if (cue === 'reveal') this.play('case_find', null, { ...o, variant: rarity, gain: 1.15 });
    else if (cue !== 'done') this.play(`case_${cue}`, null, o);
  }

  uiClick(kind: 'hover' | 'click' | 'error' | 'buy' | 'round' | 'win' | 'lose' | 'ready' | 'level' = 'click') {
    this.ensure();
    if (kind === 'level') return this.levelUp();
    if (kind === 'win' || kind === 'lose') {
      if (!this.roundMusic(kind)) this.play('round', null, { gain: 0.64, bus: 'ui', rate: kind === 'win' ? 1.12 : 0.84 });
      return;
    }
    this.play(kind, null, { gain: kind === 'ready' ? 1.69 : 1, bus: 'ui' });
  }
}

export const audio = new AudioEngine();
