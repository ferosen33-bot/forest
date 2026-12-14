// Sound: echte Aufnahmen (Freesound, CC0) für Motor, Reifen, Wind, Stadt, Meer, Möwen, Sirene,
// Hupe, Schläge, Crashs, Türen, Schritte und Kasse – plus ein leichter Hall und ein Kompressor.
// Der Motor besteht aus zwei Loops (Leerlauf + Last), die mit der Drehzahl höher gepitcht und
// überblendet werden. UI-Töne und das Synthwave-Radio „Bay FM“ bleiben synthetisch.
// Solange die Dateien laden (oder wenn eine fehlt), springt ein einfacher Synth-Ersatz ein.

type Loop = { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode };

const FILES = [
  'engine_low', 'engine_high', 'engine_diesel', 'skid', 'city_day', 'city_night', 'ocean', 'gulls', 'wind', 'siren',
  'horn', 'crash_big', 'crash_mid', 'crash_small', 'punch1', 'punch2', 'door', 'cash', 'ignition', 'step1', 'step2', 'step3', 'step4',
] as const;
type SoundName = typeof FILES[number];
const EXT: Partial<Record<SoundName, string>> = { engine_low: 'wav', engine_high: 'wav', engine_diesel: 'wav', skid: 'wav' };
/** Zündfrequenz der Motor-Aufnahmen in Hz (aus der Analyse) – damit die Tonhöhe zur Drehzahl passt */
const ENGINE_HZ = { engine_low: 29.4, engine_high: 49.2, engine_diesel: 33.3 };

export interface AudioFrame {
  driving: boolean;
  speed: number;
  throttle: number;
  /** Querrutschen des Autos (m/s) */
  slip: number;
  /** Diesel-Klang (Van, SUV, Taxi) */
  diesel: boolean;
  sirenDist: number;
  beachDist: number;
  night: number;
  indoor: boolean;
  /** Regenstärke draußen 0..1 */
  rain?: number;
  /** Sturm/Wind draußen 0..1 (Böen) */
  gust?: number;
  /** Boden nass (Schritte platschen) */
  wet?: number;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private ambBus!: GainNode;
  private ambFilter!: BiquadFilterNode;
  private reverbSend!: GainNode;
  private buffers = new Map<SoundName, AudioBuffer>();
  private loops = new Map<SoundName, Loop>();
  private whiteBuf: AudioBuffer | null = null;
  private synthEngine: { osc: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private engineBus!: GainNode;
  private engineFilter!: BiquadFilterNode;
  private rpm = 0;
  private lastStep = -1;
  private radioGain: GainNode | null = null;
  private radioOn = false;
  /** Boombox in der Nähe (0..1) */
  private partyVol = 0;
  private nextNote = 0;
  private step = 0;
  muted = false;
  /** Regenrauschen (aus weißem Rauschen gefiltert) */
  private rainLoop: { gain: GainNode; filter: BiquadFilterNode; drops: GainNode } | null = null;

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
    // Kompressor hält laute Crashs und leise Umgebung zusammen
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.25;
    comp.connect(c.destination);
    this.master = c.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(comp);

    // Hall: künstliche Impulsantwort (Stadtschlucht), wenig Anteil
    const conv = c.createConvolver();
    conv.buffer = this.impulse(1.6, 2.8);
    const wet = c.createGain();
    wet.gain.value = 0.22;
    conv.connect(wet);
    wet.connect(this.master);
    this.reverbSend = c.createGain();
    this.reverbSend.gain.value = 0.35;
    this.reverbSend.connect(conv);

    this.sfx = c.createGain();
    this.sfx.gain.value = 0.95;
    this.sfx.connect(this.master);
    this.sfx.connect(this.reverbSend);

    // Umgebung über einen gemeinsamen Filter (drinnen dumpf)
    this.ambFilter = c.createBiquadFilter();
    this.ambFilter.type = 'lowpass';
    this.ambFilter.frequency.value = 18000;
    this.ambBus = c.createGain();
    this.ambBus.gain.value = 1;
    this.ambBus.connect(this.ambFilter);
    this.ambFilter.connect(this.master);

    this.engineFilter = c.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 3000;
    this.engineFilter.Q.value = 0.8;
    this.engineBus = c.createGain();
    this.engineBus.gain.value = 0;
    this.engineFilter.connect(this.engineBus);
    this.engineBus.connect(this.master);
    this.engineBus.connect(this.reverbSend);

    const len = c.sampleRate * 2;
    this.whiteBuf = c.createBuffer(1, len, c.sampleRate);
    const wd = this.whiteBuf.getChannelData(0);
    for (let i = 0; i < len; i++) wd[i] = Math.random() * 2 - 1;

    // Ersatz-Motor, bis die Aufnahmen da sind
    const osc = c.createOscillator();
    osc.type = 'sawtooth';
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 400;
    const gain = c.createGain();
    gain.gain.value = 0;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.engineBus);
    osc.start();
    this.synthEngine = { osc, filter, gain };

    this.radioGain = c.createGain();
    this.radioGain.gain.value = 0;
    this.radioGain.connect(this.master);

    void this.loadAll();
  }

  private impulse(seconds: number, decay: number): AudioBuffer {
    const c = this.ctx!;
    const n = Math.floor(c.sampleRate * seconds);
    const b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        // frühe Reflexionen (Hauswände) + diffuser Nachhall
        const early = i < c.sampleRate * 0.08 && Math.random() < 0.004 ? (Math.random() * 2 - 1) * 0.9 : 0;
        d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, decay) + early) * (i < 40 ? i / 40 : 1);
      }
    }
    return b;
  }

  private async loadAll(): Promise<void> {
    const c = this.ctx!;
    const base = `${import.meta.env.BASE_URL}assets/sfx/`;
    // wichtige Loops zuerst
    await Promise.all(FILES.map(async (name) => {
      try {
        const res = await fetch(`${base}${name}.${EXT[name] ?? 'mp3'}`);
        if (!res.ok) return;
        const buf = await c.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(name, buf);
        this.onLoaded(name);
      } catch {
        // Datei fehlt oder kaputt → Synth-Ersatz bleibt
      }
    }));
  }

  private onLoaded(name: SoundName): void {
    const loops: Partial<Record<SoundName, AudioNode>> = {
      engine_low: this.engineFilter, engine_high: this.engineFilter, engine_diesel: this.engineFilter,
      skid: this.sfx, wind: this.master, siren: this.sfx,
      city_day: this.ambBus, city_night: this.ambBus, ocean: this.ambBus, gulls: this.ambBus,
    };
    const dest = loops[name];
    if (!dest) return;
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.buffers.get(name)!;
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = name === 'wind' ? 'bandpass' : 'lowpass';
    filter.frequency.value = name === 'wind' ? 600 : 20000;
    const gain = c.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    // Umgebungs-Loops an zufälliger Stelle starten, damit nicht alles gleichzeitig „neu anfängt“
    src.start(0, Math.random() * src.buffer.duration);
    this.loops.set(name, { src, gain, filter });
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  private setLoop(name: SoundName, gain: number, rate?: number, tc = 0.12): void {
    const l = this.loops.get(name);
    if (!l || !this.ctx) return;
    const t = this.ctx.currentTime;
    l.gain.gain.setTargetAtTime(gain, t, tc);
    if (rate !== undefined) l.src.playbackRate.setTargetAtTime(rate, t, 0.04);
  }

  /** Pro Frame: Motor, Reifen, Wind, Sirene, Umgebung */
  update(p: AudioFrame): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime;

    // --- Motor: Gänge + Drehzahl → Zündfrequenz (Leerlauf ≈ 28 Hz, Begrenzer ≈ 150 Hz)
    const gearLen = 10;
    const gear = Math.min(5, Math.floor(p.speed / gearLen));
    const inGear = Math.min(1, (p.speed - gear * gearLen) / gearLen);
    const target = p.driving ? Math.min(1, (gear === 0 ? inGear * 0.85 : 0.3 + inGear * 0.62) + p.throttle * 0.12) : 0;
    // Drehzahl folgt träge (beim Hochschalten fällt sie schnell)
    this.rpm += (target - this.rpm) * Math.min(1, (target < this.rpm ? 9 : 4) * (1 / 60));
    const hz = 28 + this.rpm * 120;
    const haveEngine = this.buffers.has('engine_high') && this.buffers.has('engine_low');
    if (this.synthEngine) {
      this.synthEngine.osc.frequency.setTargetAtTime(hz * 1.5, t, 0.05);
      this.synthEngine.filter.frequency.setTargetAtTime(300 + this.rpm * 1200, t, 0.05);
      this.synthEngine.gain.gain.setTargetAtTime(haveEngine ? 0 : 0.15, t, 0.1);
    }
    const lowName: SoundName = p.diesel && this.buffers.has('engine_diesel') ? 'engine_diesel' : 'engine_low';
    const otherLow: SoundName = lowName === 'engine_low' ? 'engine_diesel' : 'engine_low';
    const blend = Math.min(1, Math.max(0, (hz - 40) / 38));
    const load = 0.55 + p.throttle * 0.45;
    this.setLoop(lowName, (1 - blend) * 0.9, hz / ENGINE_HZ[lowName as keyof typeof ENGINE_HZ]);
    this.setLoop(otherLow, 0);
    this.setLoop('engine_high', blend * load * 0.85, Math.min(3.2, hz / ENGINE_HZ.engine_high));
    this.engineFilter.frequency.setTargetAtTime(900 + this.rpm * 2500 + p.throttle * 5000, t, 0.06);
    this.engineBus.gain.setTargetAtTime(p.driving ? (p.indoor ? 0.2 : 0.55) : 0, t, p.driving ? 0.15 : 0.35);

    // --- Reifen + Fahrtwind
    const skid = p.driving ? Math.min(1, Math.max(0, (p.slip - 2.2) / 5)) * Math.min(1, p.speed / 6) : 0;
    this.setLoop('skid', skid * 0.75, 0.9 + skid * 0.2, 0.05);
    const drive = p.driving ? Math.min(1, Math.max(0, (p.speed - 8) / 40)) : 0;
    // Sturmböen draußen: tiefes, an- und abschwellendes Rauschen
    const gust = (p.gust ?? 0) * (p.indoor ? 0.25 : 1) * (0.6 + 0.4 * Math.sin(t * 0.7) * Math.sin(t * 0.23 + 1));
    const wind = Math.max(drive, gust);
    this.setLoop('wind', wind * 0.7, 0.8 + wind * 0.6, 0.3);
    const wl = this.loops.get('wind');
    if (wl) wl.filter.frequency.setTargetAtTime(400 + wind * 2200, t, 0.3);

    // --- Sirene (näher = lauter und heller)
    const sd = p.sirenDist;
    const sg = sd < 160 ? Math.pow(1 - sd / 160, 1.6) : 0;
    this.setLoop('siren', sg * 0.6, 1, 0.2);
    const sl = this.loops.get('siren');
    if (sl) sl.filter.frequency.setTargetAtTime(1500 + sg * 15000, t, 0.2);

    // --- Regen: Rauschen + dumpferes Prasseln (drinnen gedämpft über den Umgebungsbus)
    this.updateRain(p.rain ?? 0, p.driving, t);
    this.wetGround = p.indoor ? 0 : (p.wet ?? 0);

    // --- Umgebung
    const beach = Math.max(0, 1 - p.beachDist / 90);
    const city = 1 - beach * 0.6;
    this.setLoop('city_day', city * (1 - p.night) * 0.5, undefined, 1.2);
    this.setLoop('city_night', city * (0.25 + p.night * 0.75) * 0.45, undefined, 1.2);
    this.setLoop('ocean', beach * 0.85, undefined, 1.2);
    this.setLoop('gulls', beach * (1 - p.night) * 0.35, undefined, 1.5);
    this.ambFilter.frequency.setTargetAtTime(p.indoor ? 500 : p.driving ? 5000 : 18000, t, 0.4);
    this.ambBus.gain.setTargetAtTime(p.indoor ? 0.35 : 1, t, 0.4);
    this.reverbSend.gain.setTargetAtTime(p.indoor ? 0.15 : 0.35, t, 0.4);

    if (this.radioOn || this.partyVol > 0) this.scheduleRadio();
  }

  /** Einzelgeräusch aus einer Aufnahme; false, wenn (noch) nicht geladen */
  private play(name: SoundName, vol: number, rate = 1, at = 0): boolean {
    const c = this.ctx;
    const buf = this.buffers.get(name);
    if (!c || !buf) return false;
    const src = c.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(this.sfx);
    src.start(c.currentTime + at);
    return true;
  }

  private wetGround = 0;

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

  private updateRain(r: number, driving: boolean, t: number): void {
    const c = this.ctx;
    if (!c || !this.whiteBuf) return;
    if (!this.rainLoop && r > 0.01) {
      const src = c.createBufferSource();
      src.buffer = this.whiteBuf;
      src.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 2600;
      filter.Q.value = 0.35;
      const gain = c.createGain();
      gain.gain.value = 0;
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.ambBus);
      // tiefes Prasseln (Tropfen auf Dächern/Autoblech)
      const src2 = c.createBufferSource();
      src2.buffer = this.whiteBuf;
      src2.loop = true;
      src2.playbackRate.value = 0.37;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      const drops = c.createGain();
      drops.gain.value = 0;
      src2.connect(lp);
      lp.connect(drops);
      drops.connect(this.ambBus);
      src.start();
      src2.start();
      this.rainLoop = { gain, filter, drops };
    }
    const l = this.rainLoop;
    if (!l) return;
    l.gain.gain.setTargetAtTime(r * 0.32, t, 1.2);
    l.drops.gain.setTargetAtTime(r * (driving ? 0.55 : 0.22), t, 1.2);
    l.filter.frequency.setTargetAtTime(driving ? 1500 : 2600, t, 0.5);
  }

  /** Rauschstoß (Donner, Knall): `freq` = Tiefpass, `dur` = Ausklingen */
  private boom(at: number, dur: number, vol: number, freq: number, rate = 1): void {
    const c = this.ctx;
    if (!c || !this.whiteBuf || this.muted) return;
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = this.whiteBuf;
    src.playbackRate.value = rate;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.25), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfx);
    g.connect(this.reverbSend);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  /** Donner nach einem Blitz in `dist` Metern: nah ein scharfer Knall, fern ein langes Grollen */
  thunder(dist: number, indoor: boolean): void {
    const delay = Math.min(6, dist / 340);
    const near = Math.max(0, 1 - dist / 1500);
    const k = indoor ? 0.45 : 1;
    if (near > 0.5) this.boom(delay, 0.5, 0.9 * near * k, 4000, 1);
    this.boom(delay + 0.05, 2.6 + (1 - near) * 2.5, (0.35 + near * 0.5) * k, 380 + near * 500, 0.5);
    this.boom(delay + 0.6 + Math.random() * 0.6, 2.2, 0.25 * k, 220, 0.35);
  }

  /** Feuerwerk: Abschuss-Pfeifen und Knall nach Entfernung */
  firework(dist: number, big: boolean): void {
    const delay = dist / 340;
    const v = Math.max(0.05, 1 - dist / 900);
    this.boom(delay, big ? 1.6 : 0.9, (big ? 0.8 : 0.5) * v, big ? 1800 : 2600, 0.8);
    // Knistern
    for (let i = 0; i < 6; i++) this.boom(delay + 0.25 + i * 0.09 + Math.random() * 0.05, 0.06, 0.15 * v, 9000, 1.5);
  }

  /** Abschuss: aufsteigendes Pfeifen */
  launch(dist: number): void {
    const v = Math.max(0.03, 1 - dist / 700) * 0.05;
    this.tone(700, 1.1, v, 'sine', dist / 340, 2400);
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

  private vary(): number {
    return 0.92 + Math.random() * 0.16;
  }

  punch(): void {
    if (!this.play(Math.random() < 0.5 ? 'punch1' : 'punch2', 0.9, this.vary())) {
      this.burst(0.12, 900, 0.5);
      this.tone(120, 0.12, 0.4, 'sine', 0, 50);
    }
  }

  /** Schuss: Knall (Rauschen) plus tiefer Druck; leiser je weiter weg */
  gunshot(kind: 'pistol' | 'shotgun' | 'smg' | 'rifle', vol = 1): void {
    if (vol < 0.03) return;
    const big = kind === 'shotgun' || kind === 'rifle';
    this.burst(kind === 'smg' ? 0.09 : big ? 0.28 : 0.16, big ? 1400 : 2200, (big ? 0.85 : 0.6) * vol);
    this.burst(0.05, 5200, 0.35 * vol, 'highpass');
    this.tone(big ? 70 : 105, big ? 0.22 : 0.12, (big ? 0.55 : 0.4) * vol, 'sine', 0, 38);
  }

  /** Einschlag: Glas (Klirren), Blech (Pling) oder Wand */
  impact(kind: 'glass' | 'metal' | 'wall', vol = 1): void {
    if (vol < 0.05) return;
    if (kind === 'glass') {
      this.burst(0.18, 6500, 0.35 * vol, 'highpass');
      this.tone(3100, 0.12, 0.05 * vol, 'triangle', 0.01);
      this.tone(4300, 0.09, 0.04 * vol, 'triangle', 0.03);
    } else if (kind === 'metal') {
      this.tone(1700, 0.1, 0.09 * vol, 'triangle', 0, 900);
      this.burst(0.03, 4000, 0.15 * vol, 'bandpass');
    } else this.burst(0.05, 1800, 0.18 * vol, 'bandpass');
  }

  /** leeres Magazin */
  dryFire(): void {
    this.tone(2400, 0.03, 0.06, 'square');
  }

  /** Nachladen: zwei metallische Klicks */
  reload(): void {
    this.burst(0.04, 3000, 0.18, 'bandpass');
    this.tone(900, 0.05, 0.05, 'square', 0.35);
    this.burst(0.05, 2600, 0.2, 'bandpass');
  }

  whoosh(): void {
    this.burst(0.15, 2500, 0.12, 'bandpass');
  }

  /** @param strength 0..1 */
  crash(strength: number): void {
    const v = Math.min(1, Math.max(0, strength));
    const name: SoundName = v > 0.6 ? 'crash_big' : v > 0.3 ? 'crash_mid' : 'crash_small';
    if (!this.play(name, 0.45 + v * 0.55, this.vary())) {
      this.burst(0.5, 1500, 0.6 * v + 0.1);
      this.tone(70, 0.3, 0.4 * v, 'sine', 0, 35);
    }
  }

  /** @param vol 0..1 (Entfernung) */
  horn(vol = 1): void {
    if (!this.play('horn', 0.7 * vol, 1)) {
      this.tone(392, 0.4, 0.08 * vol, 'square');
      this.tone(494, 0.4, 0.06 * vol, 'square');
    }
  }

  door(): void {
    if (!this.play('door', 0.8, this.vary())) {
      this.burst(0.08, 600, 0.4);
      this.tone(90, 0.08, 0.3, 'sine');
    }
  }

  ignition(): void {
    this.play('ignition', 0.55, 1);
  }

  /** Schritt (zu Fuß), lauter beim Rennen */
  footstep(run: boolean): void {
    let k = Math.floor(Math.random() * 4);
    if (k === this.lastStep) k = (k + 1) % 4;
    this.lastStep = k;
    this.play(`step${k + 1}` as SoundName, run ? 0.5 : 0.32, this.vary());
    // auf nassem Boden: kurzes Platschen dazu
    if (this.wetGround > 0.2) this.burst(0.07 + Math.random() * 0.04, 1800 + Math.random() * 900, (run ? 0.09 : 0.05) * this.wetGround, 'bandpass');
  }

  click(): void {
    this.tone(1200, 0.05, 0.08, 'sine');
  }

  cash(): void {
    if (!this.play('cash', 0.55, 1)) {
      this.tone(1318, 0.08, 0.12, 'triangle');
      this.tone(1760, 0.18, 0.12, 'triangle', 0.08);
    }
  }

  levelUp(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.25, 0.12, 'triangle', i * 0.09));
  }

  bad(): void {
    this.tone(220, 0.3, 0.12, 'sawtooth', 0, 110);
  }

  /** Ladenalarm: schrille Glocke (ca. 1,5 s), leiser je weiter weg */
  alarm(vol = 1): void {
    for (let k = 0; k < 12; k++) {
      this.tone(2350, 0.06, 0.05 * vol, 'square', k * 0.12);
      this.tone(1780, 0.06, 0.04 * vol, 'square', k * 0.12 + 0.06);
    }
  }

  /** Rennen: Countdown-Piep (hoch beim Start) und Kontrollpunkt */
  raceBeep(go: boolean): void {
    this.tone(go ? 1320 : 660, go ? 0.45 : 0.18, 0.1, 'square');
  }

  checkpoint(): void {
    this.tone(988, 0.09, 0.08, 'triangle');
    this.tone(1480, 0.14, 0.08, 'triangle', 0.08);
  }

  /** Türklingel: Ding-Dong */
  doorbell(): void {
    this.tone(659, 0.5, 0.09, 'sine');
    this.tone(523, 0.7, 0.09, 'sine', 0.42);
  }

  /** Handy: neue Nachricht (zwei weiche Töne) */
  sms(): void {
    this.tone(1175, 0.11, 0.07, 'sine');
    this.tone(1568, 0.16, 0.07, 'sine', 0.12);
  }

  /** Telefon klingelt: zwei kurze Doppeltöne */
  ring(): void {
    for (const at of [0, 0.5]) {
      this.tone(988, 0.14, 0.06, 'sine', at);
      this.tone(1319, 0.14, 0.06, 'sine', at + 0.16);
    }
  }

  /** Funkgerät: kurzes Doppel-Piepen */
  radioBeep(): void {
    this.tone(1650, 0.06, 0.05, 'square');
    this.tone(1250, 0.07, 0.05, 'square', 0.09);
  }

  // ---------------------------------------------------------------- Radio (Synthwave, 100 BPM)

  get radio(): boolean {
    return this.radioOn;
  }

  toggleRadio(on?: boolean): boolean {
    if (!this.ctx || !this.radioGain) return false;
    this.radioOn = on ?? !this.radioOn;
    this.radioGain.gain.setTargetAtTime(this.radioLevel(), this.ctx.currentTime, 0.2);
    if (this.radioOn && this.partyVol <= 0) this.nextNote = this.ctx.currentTime + 0.05;
    return this.radioOn;
  }

  private radioLevel(): number {
    return Math.max(this.radioOn ? 0.5 : 0, this.partyVol * 0.6);
  }

  /** Boombox-Musik in der Nähe (0 = aus) */
  setParty(v: number): void {
    if (!this.ctx || !this.radioGain) return;
    const was = this.radioOn || this.partyVol > 0;
    this.partyVol = v;
    if (!was && v > 0) this.nextNote = this.ctx.currentTime + 0.05;
    this.radioGain.gain.setTargetAtTime(this.radioLevel(), this.ctx.currentTime, 0.3);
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
