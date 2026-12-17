import { MATERIALS, type MaterialId, type SurfaceClass, type ThemeId, type WeaponDef } from '@strike/shared';
import { settings } from '../../settings';
import { assetUrl } from '../render/assets';
import { SOUND_MANIFEST, type SoundSprite } from './soundManifest.gen';
import { AMBIENCE_MANIFEST } from './ambienceManifest.gen';
import { AMBIENCE_PRESETS, enclosureFilter, type AmbienceEvent } from './ambience';

/**
 * Audio-Engine (WebAudio).
 * - Schüsse, Nachladen, Ziehen, Leerklicken und Schritte: echte Aufnahmen (CC0, siehe CREDITS.md),
 *   aufbereitet von tools/assets/prepare_sounds.py; Schüsse je Waffe in Nah- und Fernvariante,
 *   je Klang mehrere Varianten + leichte Tonhöhenstreuung gegen Wiederholung.
 * - Alles andere (Explosionen, UI, Zombies …) sowie der Rückfall, solange Samples nicht geladen sind:
 *   prozedurale Synthese.
 * Räumlich über HRTF-Panner, Entfernungsdämpfung, Schallverzögerung und Tiefpass bei Verdeckung.
 * - Umgebungsatmo je Map (ambience.ts): CC0-Flächen als nahtlose Schleifen (Stereo durch zwei versetzte
 *   Abspielköpfe), prozedurales Windpfeifen, zufällige räumliche Einzelgeräusche; drinnen gedämpft.
 */

type Vec = { x: number; y: number; z: number };
/** Grundpegel der Umgebungsatmo relativ zur Einstellung (gemessen: ≈ −34 dBFS RMS bei 70 %, draußen) */
const AMB_LEVEL = 1.5;

export class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private ui!: GainNode;
  private comp!: DynamicsCompressorNode;
  private noise!: AudioBuffer;
  private listenerPos: Vec = { x: 0, y: 0, z: 0 };
  private ringing: { osc: OscillatorNode; gain: GainNode } | null = null;
  /** Verdeckungsprüfung (vom Spiel gesetzt) */
  occluded: (a: Vec, b: Vec) => boolean = () => false;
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
    this.comp = this.ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.ratio.value = 4;
    this.master = this.ctx.createGain();
    this.sfx = this.ctx.createGain();
    this.ui = this.ctx.createGain();
    this.sfx.connect(this.comp);
    this.ui.connect(this.comp);
    this.comp.connect(this.master);
    this.master.connect(this.ctx.destination);
    this.amb = this.ctx.createGain();
    this.ambLP = this.ctx.createBiquadFilter();
    this.ambLP.type = 'lowpass';
    this.ambLP.frequency.value = 14000;
    this.ambLP.Q.value = 0.5;
    this.ambLP.connect(this.amb);
    this.amb.connect(this.master);
    this.revIn = this.ctx.createGain();
    this.reverb = this.ctx.createConvolver();
    const revOut = this.ctx.createGain();
    revOut.gain.value = 0.8;
    this.revIn.connect(this.reverb);
    this.reverb.connect(revOut);
    revOut.connect(this.sfx);
    this.buildReverb();
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    settings.subscribe(() => this.applyVolumes());
    this.loadSamples();
    this.startAmbience();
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
    const ctx = this.ctx!;
    const [t60, bright] = this.room;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * Math.min(3, t60 + 0.1));
    const ir = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        // Höhen klingen schneller ab als Tiefen (einpoliger Tiefpass, der mit der Zeit schließt)
        const a = Math.min(0.98, (1 - bright) * 0.5 + (t / t60) * 0.6);
        lp = lp * a + (Math.random() * 2 - 1) * (1 - a);
        d[i] = lp * Math.pow(10, (-3 * t) / t60) * Math.min(1, t / 0.012);
      }
      // frühe Reflexionen
      for (const [ms, g] of [[11, 0.5], [23, 0.35], [37, 0.3], [61, 0.22], [89, 0.18]] as const) {
        const k = Math.floor(((ms + ch * 3.7) / 1000) * sr);
        if (k < len) d[k] += g * (ch ? -1 : 1);
      }
    }
    this.reverb.buffer = ir;
  }

  /** Anteil eines Klangs in den Raumhall schicken */
  private send(node: AudioNode, amount: number) {
    if (!this.revIn || amount <= 0) return;
    const g = this.ctx!.createGain();
    g.gain.value = amount;
    node.connect(g);
    g.connect(this.revIn);
  }

  /** Lädt alle Sample-Sprites (einmalig, im Hintergrund; bis dahin wird synthetisiert). */
  private loadSamples() {
    if (this.samplesRequested || !this.ctx) return;
    this.samplesRequested = true;
    const files = new Set<string>();
    for (const g of Object.values(SOUND_MANIFEST.guns)) files.add(g.near.file).add(g.far.file);
    for (const c of Object.values(SOUND_MANIFEST.clips)) files.add(c.file);
    for (const c of Object.values(SOUND_MANIFEST.steps)) files.add(c.file);
    for (const c of Object.values(AMBIENCE_MANIFEST.beds)) files.add(c.file);
    for (const c of Object.values(AMBIENCE_MANIFEST.sprites)) files.add(c.file);
    const bedFiles = new Set(Object.values(AMBIENCE_MANIFEST.beds).map((b) => b.file));
    for (const f of files) {
      void fetch(assetUrl(f))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => this.ctx!.decodeAudioData(b))
        .then((buf) => {
          this.buffers.set(f, buf);
          // Atmo neu aufbauen, sobald eine weitere Fläche da ist (Flächen starten einzeln, sobald geladen)
          if (bedFiles.has(f) && this.ambTheme) {
            clearTimeout(this.ambRestart);
            this.ambRestart = setTimeout(() => this.startAmbience(), 250);
          }
        })
        .catch((e: unknown) => console.warn('Sound nicht geladen:', f, e));
    }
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
    for (const mix of preset.beds) {
      const bed = AMBIENCE_MANIFEST.beds[mix.bed];
      const buf = bed && this.buffers.get(bed.file);
      if (!bed || !buf) continue;
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(mix.gain * 0.75, t, 0.8);
      let dst: AudioNode = this.ambLP;
      if (mix.lp) {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = mix.lp;
        lp.connect(dst);
        dst = lp;
      }
      g.connect(dst);
      // Zwei Abspielköpfe mit halber Schleifenlänge Versatz, links/rechts → breites, unkorreliertes Stereobild
      const srcs: AudioBufferSourceNode[] = [];
      const len = bed.loopEnd - bed.loopStart;
      const off0 = Math.random() * len;
      for (const [side, off] of [[-0.65, off0], [0.65, (off0 + len / 2) % len]] as const) {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.loopStart = bed.loopStart;
        src.loopEnd = bed.loopEnd;
        const pan = ctx.createStereoPanner();
        pan.pan.value = side;
        src.connect(pan).connect(g);
        src.start(t, bed.loopStart + off);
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
      const pan = ctx.createStereoPanner();
      pan.pan.value = 0.3;
      gain.connect(pan).connect(this.ambLP);
      src.start(t);
      this.whistle = { bp, gain, level: preset.whistle, next: 0 };
      this.ambStop.push(fadeOut(gain, [src]));
    }
    this.ambStarted = this.ambStop.length > 0;
  }

  /**
   * Pro Frame aufrufen: Böen, zufällige Einzelgeräusche und Dämpfung drinnen.
   * enclosure 0..1 (siehe ambience.ts, enclosure()).
   */
  updateAmbience(enclosure: number) {
    if (!this.ctx || !this.ambTheme || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const f = enclosureFilter(enclosure);
    this.ambLP.frequency.setTargetAtTime(f.lp, t, 0.25);
    this.applyAmbGain(f.gain);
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

  private ambGainTarget = -1;
  private applyAmbGain(enc = 1) {
    const v = AMB_LEVEL * settings.get().ambienceVolume * this.duck * enc;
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
    const p = ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = d * 0.6; // ferne, laute Quelle: Pegel steckt in ev.gain, Panner liefert Richtung
    p.rolloffFactor = 1;
    const x = L.x + Math.cos(a) * d,
      y = L.y + rnd(ev.height),
      z = L.z + Math.sin(a) * d;
    if (p.positionX) {
      p.positionX.value = x;
      p.positionY.value = y;
      p.positionZ.value = z;
    } else p.setPosition(x, y, z);
    let dst: AudioNode = this.ambLP;
    p.connect(dst);
    dst = p;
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
    src.start(Math.max(t, this.ctx.currentTime), (v % sp.count) * sp.slot, sp.slot);
    this.voices++;
    src.onended = () => this.voices--;
    return true;
  }

  private clip(name: string, dst: AudioNode, t: number, o: { gain?: number; rate?: number } = {}) {
    return this.sprite(SOUND_MANIFEST.clips[name], dst, t, o);
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = settings.get();
    this.master.gain.value = s.masterVolume;
    this.sfx.gain.value = s.sfxVolume;
    this.ui.gain.value = s.uiVolume;
    this.ambGainTarget = -1;
    this.applyAmbGain();
  }

  setListener(pos: Vec, fwd: Vec, up: Vec = { x: 0, y: 1, z: 0 }) {
    if (!this.ctx) return;
    this.listenerPos = pos;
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
  private out(pos: Vec | null, refDist = 2, maxDist = 120, gain = 1): { node: AudioNode; delay: number; far: number } | null {
    if (!this.ctx) return null;
    if (this.voices > 48) return null;
    const g = this.ctx.createGain();
    g.gain.value = gain;
    if (!pos) {
      g.connect(this.sfx);
      return { node: g, delay: 0, far: 0 };
    }
    const dx = pos.x - this.listenerPos.x,
      dy = pos.y - this.listenerPos.y,
      dz = pos.z - this.listenerPos.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > maxDist * 1.4) return null;
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = 1.1;
    if (p.positionX) {
      p.positionX.value = pos.x;
      p.positionY.value = pos.y;
      p.positionZ.value = pos.z;
    } else p.setPosition(pos.x, pos.y, pos.z);
    let last: AudioNode = g;
    const occ = dist > 1.5 && this.occluded(this.listenerPos, pos);
    if (occ || dist > 30) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = occ ? 700 : Math.max(1500, 9000 - dist * 90);
      g.connect(lp);
      last = lp;
      if (occ) g.gain.value *= 0.55;
    }
    last.connect(p);
    p.connect(this.sfx);
    return { node: g, delay: dist / 343, far: Math.min(1, dist / 80) };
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

  gunshot(def: WeaponDef, pos: Vec | null, own: boolean) {
    const o = this.out(pos, own ? 1 : 3, 220, own ? 0.6 : 1);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    const S = def.sound;
    const far = o.far;
    if (def.category === 'knife') {
      this.burst(o.node, t, { type: 'bandpass', freq: 2400, q: 1.2, peak: 0.4, decay: 0.12, attack: 0.02 });
      return;
    }
    const gs = SOUND_MANIFEST.guns[def.id];
    this.send(o.node, own ? 0.14 : 0.2 * (1 - far * 0.5));
    const rate = 0.97 + Math.random() * 0.06;
    // Nah-/Fernaufnahme überblenden (ab ~15 m zunehmend die Fernaufnahme mit Hall der Umgebung)
    const mix = own ? 0 : Math.min(1, Math.max(0, (far * 80 - 15) / 45));
    const nearOk = mix < 1 && this.sprite(gs?.near, o.node, t, { gain: 1 - mix * 0.7, rate });
    const farOk = mix > 0 && this.sprite(gs?.far, o.node, t, { gain: 0.35 + mix * 0.9, rate, filter: 12000 - mix * 7000 });
    if (nearOk || farOk) {
      if (own) {
        // Körperschall am eigenen Ohr: kurzer tiefer Impuls (die Aufnahmen sind von vorn mikrofoniert)
        this.tone(o.node, t, { type: 'sine', f0: 95 * S.pitch, f1: 38, peak: 0.22 * S.body, decay: 0.1 });
        this.afterShot(def, o.node, t);
      }
      return;
    }
    // Rückfall: Synthese
    // Knall (nah hell, fern dumpf)
    this.burst(o.node, t, { type: 'highpass', freq: 1800 * S.pitch * (1 - far * 0.6), peak: 0.9 * S.crack * (1 - far * 0.5), decay: 0.05 });
    // Körper
    this.burst(o.node, t, { type: 'lowpass', freq: 900 * S.pitch, q: 1.4, peak: 1.1 * S.body, decay: 0.12 + S.body * 0.08 });
    this.tone(o.node, t, { type: 'sine', f0: 140 * S.pitch, f1: 45, peak: 0.9 * S.body, decay: 0.16 });
    // Nachhall
    this.burst(o.node, t + 0.02, { type: 'bandpass', freq: 500 + 400 * S.pitch, q: 0.5, peak: 0.25 * S.tail * (0.6 + far), attack: 0.02, decay: 0.4 + S.tail * 0.6 });
    if (own) this.afterShot(def, o.node, t);
  }

  /** Repetieren nach dem Schuss (Pumpgun, Repetierer) */
  private afterShot(def: WeaponDef, dst: AudioNode, t: number) {
    if (def.category !== 'shotgun' && def.category !== 'sniper') return;
    if (def.auto || def.fireInterval < 0.6) return;
    const at = t + def.fireInterval * 0.35;
    if (!this.clip(def.category === 'shotgun' ? 'rack' : 'bolt', dst, at, { gain: 0.7 })) this.mechClick(dst, at, 2);
  }

  private mechClick(dst: AudioNode, t: number, n: number) {
    for (let i = 0; i < n; i++) this.burst(dst, t + i * 0.09, { type: 'bandpass', freq: 3200 - i * 900, q: 4, peak: 0.25, decay: 0.03 });
  }

  reload(def: WeaponDef, pos: Vec | null) {
    const o = this.out(pos, 1, 20, 0.7);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    const rt = def.reloadTime;
    const c = def.category;
    let ok: boolean;
    if (c === 'pistol') {
      ok = this.clip('pistol_out', o.node, t + rt * 0.22);
      this.clip('pistol_in', o.node, t + rt * 0.56);
    } else if (c === 'shotgun') {
      const n = Math.max(2, Math.min(6, def.magSize));
      ok = true;
      for (let i = 0; i < n; i++) ok = this.clip('shell', o.node, t + rt * (0.12 + (0.62 * i) / n), { rate: 0.95 + Math.random() * 0.1 }) && ok;
      this.clip('rack', o.node, t + rt * 0.84);
    } else {
      // Magazin raus – rein (passt zum Einrasten der Animation bei 62 %) – Durchladen
      ok = this.clip('rifle_out', o.node, t + rt * 0.25);
      this.clip('rifle_in', o.node, t + rt * 0.6);
      this.clip(c === 'sniper' ? 'bolt' : 'rifle_bolt', o.node, t + rt * 0.8);
    }
    if (ok) return;
    this.mechClick(o.node, t + 0.15, 1);
    this.burst(o.node, t + rt * 0.35, { type: 'bandpass', freq: 1400, q: 2, peak: 0.3, decay: 0.06 }); // Magazin raus
    this.burst(o.node, t + rt * 0.7, { type: 'bandpass', freq: 1800, q: 3, peak: 0.35, decay: 0.05 }); // Magazin rein
    this.mechClick(o.node, t + rt * 0.88, 2); // Durchladen
  }

  dry(pos: Vec | null) {
    const o = this.out(pos, 1, 10, 0.6);
    if (o && !this.clip('dry', o.node, this.ctx!.currentTime + o.delay)) this.burst(o.node, this.ctx!.currentTime, { type: 'bandpass', freq: 4000, q: 6, peak: 0.4, decay: 0.03 });
  }

  draw(pos: Vec | null) {
    const o = this.out(pos, 1, 12, 0.45);
    if (o && !this.clip('draw', o.node, this.ctx!.currentTime + o.delay + 0.02, { rate: 0.95 + Math.random() * 0.1 })) this.mechClick(o.node, this.ctx!.currentTime + 0.05, 2);
  }

  // ------------------------------------------------------------------ Bewegung

  footstep(pos: Vec, surface: SurfaceClass, own: boolean, loudness = 1) {
    const o = this.out(own ? null : pos, 2, 40, (own ? 0.18 : 0.7) * loudness);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    const v = 0.85 + Math.random() * 0.3;
    const map: Record<SurfaceClass, string> = { stone: 'stone', tile: 'stone', glass: 'stone', dirt: 'dirt', snow: 'snow', metal: 'metal', wood: 'wood' };
    if (this.sprite(SOUND_MANIFEST.steps[map[surface]], o.node, t, { rate: (surface === 'tile' ? 1.12 : 1) * (0.94 + Math.random() * 0.12), gain: surface === 'metal' ? 0.8 : 1 })) return;
    switch (surface) {
      case 'metal':
        this.burst(o.node, t, { type: 'bandpass', freq: 900 * v, q: 6, peak: 0.6, decay: 0.12 });
        this.burst(o.node, t, { type: 'highpass', freq: 3000, peak: 0.25, decay: 0.04 });
        break;
      case 'wood':
        this.burst(o.node, t, { type: 'lowpass', freq: 500 * v, q: 2, peak: 0.7, decay: 0.08 });
        break;
      case 'snow':
        this.burst(o.node, t, { type: 'bandpass', freq: 2200 * v, q: 0.6, peak: 0.35, attack: 0.015, decay: 0.12 });
        break;
      case 'glass':
      case 'tile':
        this.burst(o.node, t, { type: 'bandpass', freq: 1600 * v, q: 3, peak: 0.5, decay: 0.05 });
        break;
      case 'dirt':
        this.burst(o.node, t, { type: 'bandpass', freq: 1100 * v, q: 0.7, peak: 0.45, attack: 0.008, decay: 0.09 });
        break;
      default:
        this.burst(o.node, t, { type: 'bandpass', freq: 1300 * v, q: 1.2, peak: 0.55, decay: 0.06 });
        this.burst(o.node, t, { type: 'lowpass', freq: 220, q: 1, peak: 0.35, decay: 0.05 });
    }
  }

  surfaceOf(mat: MaterialId | null): SurfaceClass {
    return mat ? (MATERIALS[mat]?.surface ?? 'stone') : 'stone';
  }

  jump(pos: Vec, own: boolean) {
    const o = this.out(own ? null : pos, 2, 25, own ? 0.15 : 0.4);
    if (o) this.burst(o.node, this.ctx!.currentTime + o.delay, { type: 'bandpass', freq: 700, q: 1, peak: 0.4, decay: 0.07 });
  }
  land(pos: Vec, own: boolean, hard: boolean) {
    const o = this.out(own ? null : pos, 2, 30, own ? 0.3 : 0.7);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    this.sprite(SOUND_MANIFEST.steps.stone, o.node, t, { rate: 0.78, gain: hard ? 1 : 0.7, filter: 2500 });
    this.burst(o.node, t, { type: 'lowpass', freq: 320, q: 1.2, peak: hard ? 1 : 0.6, decay: 0.12 });
  }

  // ------------------------------------------------------------------ Treffer / Feedback

  hitmarker(headshot: boolean, kill: boolean) {
    if (!this.ctx) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.35;
    g.connect(this.ui);
    const t = this.ctx.currentTime;
    if (headshot) this.tone(g, t, { type: 'triangle', f0: 1800, f1: 1500, peak: 0.6, decay: 0.12 });
    else this.burst(g, t, { type: 'bandpass', freq: 2600, q: 3, peak: 0.6, decay: 0.03 });
    if (kill) this.tone(g, t + 0.06, { type: 'sine', f0: 880, f1: 660, peak: 0.4, decay: 0.18 });
  }

  hurt(heavy: boolean) {
    if (!this.ctx) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.5;
    g.connect(this.sfx);
    const t = this.ctx.currentTime;
    this.burst(g, t, { type: 'lowpass', freq: 380, q: 2, peak: heavy ? 1 : 0.6, decay: 0.15 });
  }

  bulletBy(pos: Vec) {
    const o = this.out(pos, 1, 6, 0.4);
    if (o) this.burst(o.node, this.ctx!.currentTime, { type: 'bandpass', freq: 3200, q: 2, peak: 0.5, attack: 0.01, decay: 0.06 });
  }

  impact(pos: Vec, surface: SurfaceClass) {
    const o = this.out(pos, 1.5, 40, 0.35);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    if (surface === 'metal') this.tone(o.node, t, { type: 'triangle', f0: 2400 + Math.random() * 1500, f1: 1800, peak: 0.25, decay: 0.15 });
    else if (surface === 'glass') this.burst(o.node, t, { type: 'highpass', freq: 4000, peak: 0.5, decay: 0.2 });
    else this.burst(o.node, t, { type: 'bandpass', freq: 1500, q: 1, peak: 0.4, decay: 0.05 });
  }

  // ------------------------------------------------------------------ Granaten / Ziel

  explosion(pos: Vec) {
    const o = this.out(pos, 8, 300, 1.4);
    if (!o) return;
    this.send(o.node, 0.35);
    const t = this.ctx!.currentTime + o.delay;
    this.burst(o.node, t, { type: 'lowpass', freq: 600, q: 0.7, peak: 1.6, decay: 1.4 });
    this.tone(o.node, t, { type: 'sine', f0: 80, f1: 28, peak: 1.4, decay: 0.9 });
    this.burst(o.node, t, { type: 'highpass', freq: 2000, peak: 0.7, decay: 0.12 });
    this.burst(o.node, t + 0.1, { type: 'bandpass', freq: 300, q: 0.4, peak: 0.4, attack: 0.1, decay: 2.2 });
  }

  flashbang(pos: Vec) {
    const o = this.out(pos, 6, 120, 1.1);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    this.burst(o.node, t, { type: 'highpass', freq: 1200, peak: 1.4, decay: 0.3 });
    this.tone(o.node, t, { type: 'square', f0: 220, f1: 60, peak: 0.6, decay: 0.2 });
  }

  smokePop(pos: Vec) {
    const o = this.out(pos, 4, 60, 0.8);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    this.burst(o.node, t, { type: 'lowpass', freq: 800, peak: 0.6, decay: 0.15 });
    this.burst(o.node, t + 0.1, { type: 'bandpass', freq: 3000, q: 0.5, peak: 0.25, attack: 0.3, decay: 2.5 });
  }

  bounce(pos: Vec) {
    const o = this.out(pos, 2, 30, 0.6);
    if (o) this.tone(o.node, this.ctx!.currentTime + o.delay, { type: 'triangle', f0: 1400, f1: 900, peak: 0.25, decay: 0.08 });
  }

  /** Ohrenpfeifen nach Blendgranate */
  setRinging(amount: number) {
    if (!this.ctx) return;
    if (amount <= 0.01) {
      this.duck = 1;
      if (this.ringing) {
        this.ringing.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
        const r = this.ringing;
        setTimeout(() => r.osc.stop(), 800);
        this.ringing = null;
      }
      return;
    }
    if (!this.ringing) {
      const osc = this.ctx.createOscillator();
      osc.frequency.value = 3600;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(this.sfx);
      osc.start();
      this.ringing = { osc, gain };
    }
    this.ringing.gain.gain.setTargetAtTime(0.08 * amount, this.ctx.currentTime, 0.05);
    this.sfx.gain.setTargetAtTime(settings.get().sfxVolume * (1 - amount * 0.8), this.ctx.currentTime, 0.1);
    this.duck = 1 - amount * 0.8;
  }

  beep(pos: Vec, urgent: boolean) {
    const o = this.out(pos, 4, 70, 0.6);
    if (o) this.tone(o.node, this.ctx!.currentTime + o.delay, { type: 'square', f0: urgent ? 1900 : 1600, peak: 0.25, decay: 0.07 });
  }
  plant(pos: Vec) {
    const o = this.out(pos, 2, 40, 0.5);
    if (!o) return;
    const t = this.ctx!.currentTime;
    for (let i = 0; i < 6; i++) this.tone(o.node, t + i * 0.18, { type: 'square', f0: 900 + (i % 3) * 200, peak: 0.15, decay: 0.05 });
  }
  defuse(pos: Vec) {
    const o = this.out(pos, 2, 30, 0.5);
    if (o) this.mechClick(o.node, this.ctx!.currentTime, 3);
  }
  pickup() {
    if (!this.ctx) return;
    const g = this.ctx.createGain();
    g.gain.value = 0.3;
    g.connect(this.ui);
    this.tone(g, this.ctx.currentTime, { type: 'sine', f0: 660, f1: 990, peak: 0.4, decay: 0.1 });
  }

  // ------------------------------------------------------------------ Zombies / Welt

  growl(pos: Vec, heavy = false) {
    const o = this.out(pos, 3, 50, heavy ? 1 : 0.7);
    if (!o) return;
    const ctx = this.ctx!;
    const t = ctx.currentTime + o.delay;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const base = (heavy ? 70 : 110) * (0.85 + Math.random() * 0.3);
    osc.frequency.setValueAtTime(base, t);
    osc.frequency.linearRampToValueAtTime(base * 0.7, t + 0.8);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7 + Math.random() * 5;
    const lfoG = ctx.createGain();
    lfoG.gain.value = base * 0.15;
    lfo.connect(lfoG).connect(osc.frequency);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = heavy ? 400 : 700;
    f.Q.value = 2;
    const g = ctx.createGain();
    this.env(g, t, 0.5, 0.08, 0.8);
    osc.connect(f).connect(g).connect(o.node);
    osc.start(t);
    lfo.start(t);
    osc.stop(t + 1);
    lfo.stop(t + 1);
    this.voices++;
    osc.onended = () => this.voices--;
    this.burst(o.node, t, { type: 'bandpass', freq: 900, q: 0.8, peak: 0.2, attack: 0.1, decay: 0.6 });
  }

  zombieAttack(pos: Vec) {
    const o = this.out(pos, 2, 30, 0.8);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    this.burst(o.node, t, { type: 'bandpass', freq: 1800, q: 1, peak: 0.6, attack: 0.02, decay: 0.12 });
    this.burst(o.node, t + 0.05, { type: 'lowpass', freq: 300, q: 1, peak: 0.6, decay: 0.15 });
  }

  door(pos: Vec) {
    const o = this.out(pos, 6, 120, 1);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    this.tone(o.node, t, { type: 'sawtooth', f0: 55, f1: 48, peak: 0.35, attack: 0.3, decay: 2.2 });
    this.burst(o.node, t, { type: 'lowpass', freq: 250, peak: 0.4, attack: 0.3, decay: 2 });
    this.burst(o.node, t + 2.3, { type: 'lowpass', freq: 400, peak: 0.8, decay: 0.3 });
  }

  alarm(pos: Vec | null) {
    const o = this.out(pos, 10, 300, 0.7);
    if (!o) return;
    const t = this.ctx!.currentTime + o.delay;
    for (let i = 0; i < 4; i++) this.tone(o.node, t + i * 0.6, { type: 'square', f0: 700, f1: 1000, peak: 0.18, attack: 0.05, decay: 0.5 });
  }

  // ------------------------------------------------------------------ UI / Ansagen

  uiClick(kind: 'hover' | 'click' | 'error' | 'buy' | 'round' | 'win' | 'lose' | 'ready' = 'click') {
    this.ensure();
    if (!this.ctx) return;
    const g = this.ctx.createGain();
    g.connect(this.ui);
    const t = this.ctx.currentTime;
    switch (kind) {
      case 'hover':
        g.gain.value = 0.08;
        this.tone(g, t, { type: 'sine', f0: 1200, peak: 0.5, decay: 0.03 });
        break;
      case 'click':
        g.gain.value = 0.2;
        this.tone(g, t, { type: 'triangle', f0: 900, f1: 700, peak: 0.6, decay: 0.05 });
        break;
      case 'error':
        g.gain.value = 0.25;
        this.tone(g, t, { type: 'square', f0: 220, peak: 0.4, decay: 0.15 });
        break;
      case 'buy':
        g.gain.value = 0.25;
        this.tone(g, t, { type: 'sine', f0: 1046, peak: 0.5, decay: 0.08 });
        this.tone(g, t + 0.06, { type: 'sine', f0: 1568, peak: 0.4, decay: 0.1 });
        break;
      case 'round':
        g.gain.value = 0.3;
        this.tone(g, t, { type: 'sawtooth', f0: 330, peak: 0.25, decay: 0.4, attack: 0.05 });
        this.tone(g, t, { type: 'sine', f0: 660, peak: 0.3, decay: 0.5, attack: 0.05 });
        break;
      case 'win':
      case 'lose': {
        g.gain.value = 0.3;
        const notes = kind === 'win' ? [523, 659, 784, 1046] : [392, 349, 311, 262];
        notes.forEach((f, i) => this.tone(g, t + i * 0.12, { type: 'triangle', f0: f, peak: 0.45, decay: 0.3 }));
        break;
      }
      case 'ready':
        g.gain.value = 0.35;
        for (let i = 0; i < 3; i++) this.tone(g, t + i * 0.25, { type: 'square', f0: 880, peak: 0.3, decay: 0.15 });
        break;
    }
  }
}

export const audio = new AudioEngine();
