// Prozeduraler Sound mit der Web Audio API – keine Dateien nötig:
// Motor (Drehzahl folgt der Geschwindigkeit), Sirene, Meeresrauschen, Stadt-Grundrauschen,
// Schläge, Crashs, Hupe, UI-Klicks und ein kleines Synthwave-Autoradio.
// Später kannst du hier echte Sounddateien (z. B. mit AudioBuffer) einhängen.

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private engine: { osc1: OscillatorNode; osc2: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private siren: { osc: OscillatorNode; lfo: OscillatorNode; gain: GainNode } | null = null;
  private ocean: GainNode | null = null;
  private city: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private whiteBuf: AudioBuffer | null = null;
  private radioGain: GainNode | null = null;
  private radioOn = false;
  private nextNote = 0;
  private step = 0;
  muted = false;

  /** Muss aus einem Klick heraus aufgerufen werden (Browser-Regel). */
  start(): void {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AC();
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = 0.8;
    this.master.connect(c.destination);
    this.sfx = c.createGain();
    this.sfx.gain.value = 0.9;
    this.sfx.connect(this.master);

    // Rauschen als Grundlage für Wind, Meer, Schläge
    const len = c.sampleRate * 2;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02; // braunes Rauschen
      d[i] = last * 3.5;
    }
    this.whiteBuf = c.createBuffer(1, len, c.sampleRate);
    const wd = this.whiteBuf.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;

    this.city = this.loopNoise(260, 0.0);
    this.ocean = this.loopNoise(700, 0.0, true);

    // Motor
    const osc1 = c.createOscillator();
    osc1.type = 'sawtooth';
    const osc2 = c.createOscillator();
    osc2.type = 'square';
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 400;
    const gain = c.createGain();
    gain.gain.value = 0;
    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc1.start();
    osc2.start();
    this.engine = { osc1, osc2, filter, gain };

    // Sirene (zwei Töne im Wechsel per LFO)
    const sOsc = c.createOscillator();
    sOsc.type = 'triangle';
    sOsc.frequency.value = 760;
    const lfo = c.createOscillator();
    lfo.type = 'square';
    lfo.frequency.value = 1.6;
    const lfoGain = c.createGain();
    lfoGain.gain.value = 160;
    lfo.connect(lfoGain);
    lfoGain.connect(sOsc.frequency);
    const sGain = c.createGain();
    sGain.gain.value = 0;
    sOsc.connect(sGain);
    sGain.connect(this.master);
    sOsc.start();
    lfo.start();
    this.siren = { osc: sOsc, lfo, gain: sGain };

    this.radioGain = c.createGain();
    this.radioGain.gain.value = 0;
    this.radioGain.connect(this.master);
  }

  private loopNoise(freq: number, vol: number, swell = false): GainNode {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    if (swell) {
      // Brandung: langsames An- und Abschwellen
      const lfo = c.createOscillator();
      lfo.frequency.value = 0.12;
      const lg = c.createGain();
      lg.gain.value = 0.5;
      const mid = c.createGain();
      mid.gain.value = 1;
      lfo.connect(lg);
      lg.connect(mid.gain);
      g.connect(mid);
      mid.connect(this.master);
      lfo.start();
    } else g.connect(this.master);
    src.start();
    return g;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  /** Pro Frame: Motor, Sirene, Umgebung */
  update(p: { driving: boolean; speed: number; throttle: number; sirenDist: number; beachDist: number; night: number }): void {
    const c = this.ctx;
    if (!c || !this.engine) return;
    const t = c.currentTime;
    const e = this.engine;
    if (p.driving) {
      const gear = Math.min(5, Math.floor(p.speed / 9));
      const inGear = (p.speed - gear * 9) / 9;
      const rpm = 0.25 + inGear * 0.7 + Math.abs(p.throttle) * 0.1;
      const f = 38 + rpm * 70 + gear * 6;
      e.osc1.frequency.setTargetAtTime(f, t, 0.05);
      e.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      e.filter.frequency.setTargetAtTime(300 + rpm * 900 + Math.abs(p.throttle) * 500, t, 0.05);
      e.gain.gain.setTargetAtTime(0.06 + Math.abs(p.throttle) * 0.05, t, 0.1);
    } else e.gain.gain.setTargetAtTime(0, t, 0.15);
    if (this.siren) this.siren.gain.gain.setTargetAtTime(p.sirenDist < 120 ? 0.05 * (1 - p.sirenDist / 120) : 0, t, 0.1);
    this.ocean?.gain.setTargetAtTime(Math.max(0, 1 - p.beachDist / 70) * 0.35, t, 0.5);
    this.city?.gain.setTargetAtTime(0.06 + (1 - p.night) * 0.04, t, 0.5);
    if (this.radioOn) this.scheduleRadio();
  }

  private burst(dur: number, freq: number, vol: number, type: BiquadFilterType = 'lowpass'): void {
    const c = this.ctx;
    if (!c || !this.whiteBuf) return;
    const src = c.createBufferSource();
    src.buffer = this.whiteBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    const t = c.currentTime;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    src.start(t, Math.random());
    src.stop(t + dur);
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', at = 0, slideTo?: number): void {
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator();
    o.type = type;
    const g = c.createGain();
    const t = c.currentTime + at;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(this.sfx);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  punch(): void {
    this.burst(0.12, 900, 0.5);
    this.tone(120, 0.12, 0.4, 'sine', 0, 50);
  }

  whoosh(): void {
    this.burst(0.15, 2500, 0.12, 'bandpass');
  }

  crash(strength: number): void {
    const v = Math.min(1, strength / 20);
    this.burst(0.5, 1500, 0.6 * v + 0.1);
    this.burst(0.25, 5000, 0.2 * v, 'highpass');
    this.tone(70, 0.3, 0.4 * v, 'sine', 0, 35);
  }

  horn(): void {
    this.tone(392, 0.4, 0.08, 'square');
    this.tone(494, 0.4, 0.06, 'square');
  }

  door(): void {
    this.burst(0.08, 600, 0.4);
    this.tone(90, 0.08, 0.3, 'sine');
  }

  click(): void {
    this.tone(1200, 0.05, 0.08, 'sine');
  }

  cash(): void {
    this.tone(1318, 0.08, 0.12, 'triangle');
    this.tone(1760, 0.18, 0.12, 'triangle', 0.08);
  }

  levelUp(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 0.12, 'triangle', i * 0.09));
  }

  bad(): void {
    this.tone(220, 0.3, 0.12, 'sawtooth', 0, 110);
  }

  // ---------------------------------------------------------------- Radio (Synthwave, 100 BPM)

  get radio(): boolean {
    return this.radioOn;
  }

  toggleRadio(on?: boolean): boolean {
    if (!this.ctx || !this.radioGain) return false;
    this.radioOn = on ?? !this.radioOn;
    this.radioGain.gain.setTargetAtTime(this.radioOn ? 0.5 : 0, this.ctx.currentTime, 0.2);
    if (this.radioOn) this.nextNote = this.ctx.currentTime + 0.05;
    return this.radioOn;
  }

  private scheduleRadio(): void {
    const c = this.ctx!;
    const spb = 60 / 100 / 4; // Sechzehntel
    // a-Moll – F – C – G
    const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    while (this.nextNote < c.currentTime + 0.2) {
      const t = this.nextNote;
      const s = this.step % 16;
      const bar = Math.floor(this.step / 16) % 4;
      const ch = chords[bar];
      const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
      // Kick auf 1 und 3, Snare auf 2 und 4, Hi-Hats
      if (s % 8 === 0) this.radioTone(150, 0.25, 0.9, 'sine', t, 45);
      if (s % 8 === 4) this.radioNoise(t, 0.18, 1800, 0.35);
      if (s % 2 === 1) this.radioNoise(t, 0.04, 8000, 0.08, 'highpass');
      // Bass in Achteln
      if (s % 2 === 0) this.radioTone(midi(ch[0] - 24), spb * 1.8, 0.3, 'sawtooth', t);
      // Arpeggio
      this.radioTone(midi(ch[s % 3] + 12 + (s % 6 === 5 ? 12 : 0)), spb * 0.9, 0.07, 'square', t);
      // Flächen am Taktanfang
      if (s === 0) for (const n of ch) this.radioTone(midi(n), spb * 15, 0.05, 'sawtooth', t);
      this.nextNote += spb;
      this.step++;
    }
  }

  private radioTone(freq: number, dur: number, vol: number, type: OscillatorType, t: number, slideTo?: number): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = type === 'sine' ? 800 : 2200;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f);
    f.connect(g);
    g.connect(this.radioGain!);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private radioNoise(t: number, dur: number, freq: number, vol: number, type: BiquadFilterType = 'bandpass'): void {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.whiteBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.radioGain!);
    src.start(t, Math.random());
    src.stop(t + dur);
  }
}
