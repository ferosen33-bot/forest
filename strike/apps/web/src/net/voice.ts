/**
 * Team-Sprachchat über WebRTC. Der Gameserver vermittelt nur den Verbindungsaufbau – und nur zwischen Mitgliedern
 * desselben Teams. Die Sprache fließt direkt (Peer-to-Peer, verschlüsselt) oder über TURN, falls der Betreiber einen
 * konfiguriert. Ohne TURN kann die Verbindung hinter strengen Firewalls/NAT scheitern – das wird angezeigt.
 *
 * Klang: Browser-Echo-/Rauschunterdrückung und automatische Pegelanpassung, danach eine eigene Kette aus Hochpass
 * (Trittschall/Brummen), leichter Präsenzanhebung, Tiefpass (Rauschen), Kompressor und weichem Sprach-Gate.
 * Opus mit 40 kbit/s, In-Band-FEC gegen Paketverlust. Wiedergabe über Audio-Elemente, damit die Echounterdrückung
 * des Browsers die Stimmen der Mitspieler aus dem eigenen Mikrofon herausrechnen kann.
 */

export type VoiceMode = 'ptt' | 'open' | 'off';
export type MicState = 'none' | 'pending' | 'ok' | 'denied' | 'unsupported' | 'error';

export type VoiceSignal =
  | { t: 'offer' | 'answer'; sdp: string }
  | { t: 'ice'; c: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } }
  | { t: 'bye' };

export interface VoiceOptions {
  mode: VoiceMode;
  /** Lautstärke der Mitspieler 0..1 */
  volume: number;
  /** Mikrofonverstärkung 0..2 */
  micGain: number;
  /** Schwelle für Sprachaktivierung (RMS 0..1) */
  threshold: number;
  deviceId?: string;
}

export const VOICE_BITRATE = 40_000;
/** Nachlaufzeit nach Loslassen der Taste bzw. Sprechende (s), damit Wortenden nicht abgeschnitten werden */
const TAIL_SEC = 0.25;
const SPEAK_RMS = 0.012;
const SPEAK_HOLD = 0.6;
/**
 * Kommt so viele Sekunden keine Antwort, fragt der Anbietende erneut an (danach doppelt so lange, höchstens 60). Nach einer Antwort
 * wartet er länger: Dann läuft der Aufbau schon, und ein neuer Versuch finge von vorn an.
 */
export const RETRY_SEC = 10;
const ANSWERED_SEC = 30;
/** Länger zählt ein Blick nicht: Steht die Seite still (Laden), lief der Aufbau in der Zeit auch nicht weiter */
const MAX_TICK = 0.25;

export interface MicChain {
  stream: MediaStream;
  track: MediaStreamTrack;
  analyser: AnalyserNode;
  gain: GainNode;
  gate: GainNode;
  stop(): void;
}

/** Mikrofon öffnen und aufbereiten. Wirft bei verweigerter Berechtigung. */
export async function openMic(ctx: AudioContext, o: { deviceId?: string; micGain: number }): Promise<MicChain> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
      ...(o.deviceId ? { deviceId: { exact: o.deviceId } } : {}),
    },
  });
  const src = ctx.createMediaStreamSource(stream);
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 95;
  hp.Q.value = 0.7;
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = 3200;
  presence.Q.value = 0.9;
  presence.gain.value = 2.5;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 9500;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -28;
  comp.knee.value = 10;
  comp.ratio.value = 3.5;
  comp.attack.value = 0.004;
  comp.release.value = 0.18;
  const gain = ctx.createGain();
  gain.gain.value = o.micGain;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = HISTORY;
  const gate = ctx.createGain();
  gate.gain.value = 0;
  const dest = ctx.createMediaStreamDestination();
  src.connect(hp).connect(presence).connect(lp).connect(comp).connect(gain);
  gain.connect(analyser);
  gain.connect(gate).connect(dest);
  const track = dest.stream.getAudioTracks()[0];
  return {
    stream,
    track,
    analyser,
    gain,
    gate,
    stop() {
      for (const t of stream.getTracks()) t.stop();
      track.stop();
      src.disconnect();
      gate.disconnect();
    },
  };
}

/** So viele Abtastwerte hält ein Analysator vor (bei 48 kHz gut 0,3 s) */
const HISTORY = 16384;
const CHUNK = 512;
const history = new Float32Array(HISTORY);
/**
 * Lautester Abschnitt (11 ms) der letzten `sec` Sekunden. Ruckelt die Seite, liegen zwischen zwei Blicken viel mehr als 11 ms;
 * nur der neueste Abschnitt würde kurze Laute übersehen.
 */
export function loudest(a: Pick<AnalyserNode, 'getFloatTimeDomainData'>, sec: number, rate = 48000): number {
  a.getFloatTimeDomainData(history);
  const chunks = Math.max(1, Math.min(HISTORY / CHUNK, Math.ceil((sec * rate) / CHUNK)));
  let top = 0;
  for (let c = 1; c <= chunks; c++) {
    let s = 0;
    for (let i = HISTORY - c * CHUNK, e = i + CHUNK; i < e; i++) s += history[i] * history[i];
    if (s > top) top = s;
  }
  return Math.sqrt(top / CHUNK);
}

/** Opus-Parameter in der SDP setzen: Mono, In-Band-FEC, Zielbitrate. */
export function tuneOpus(sdp: string, bitrate = VOICE_BITRATE): string {
  const m = /a=rtpmap:(\d+) opus\/48000[^\r\n]*/i.exec(sdp);
  if (!m) return sdp;
  const pt = m[1];
  const params = `minptime=10;useinbandfec=1;stereo=0;sprop-stereo=0;maxaveragebitrate=${bitrate};maxplaybackrate=48000`;
  const fmtp = new RegExp(`a=fmtp:${pt} [^\\r\\n]*`);
  if (fmtp.test(sdp)) return sdp.replace(fmtp, `a=fmtp:${pt} ${params}`);
  return sdp.replace(m[0], `${m[0]}\r\na=fmtp:${pt} ${params}`);
}

interface Peer {
  pid: number;
  pc: RTCPeerConnection;
  initiator: boolean;
  sender: RTCRtpSender | null;
  el: HTMLAudioElement | null;
  analyser: AnalyserNode | null;
  src: MediaStreamAudioSourceNode | null;
  pendingIce: RTCIceCandidateInit[];
  speakingUntil: number;
  /** Neuer Versuch, falls so lange nicht verbunden (s, nur Anbietender) */
  retryIn: number;
  tries: number;
}

export interface VoicePeerInfo {
  pid: number;
  state: RTCPeerConnectionState | 'new';
  speaking: boolean;
  muted: boolean;
}

export interface VoiceStatus {
  mode: VoiceMode;
  mic: MicState;
  transmitting: boolean;
  /** eigener Pegel 0..1 (für Anzeige) */
  level: number;
  peers: VoicePeerInfo[];
}

export class VoiceChat {
  private peers = new Map<number, Peer>();
  private queue = new Map<number, Promise<void>>();
  private allowed: number[] = [];
  private me = 0;
  private ice: RTCIceServer[] = [];
  private mic: MicChain | null = null;
  private micState: MicState = 'none';
  private micPromise: Promise<boolean> | null = null;
  private ptt = false;
  private vadUntil = 0;
  private txUntil = 0;
  private transmitting = false;
  private level = 0;
  private muted = new Set<number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private lastKey = '';
  private disposed = false;
  onChange: (s: VoiceStatus) => void = () => {};

  constructor(
    private getCtx: () => AudioContext | null,
    private send: (to: number, d: VoiceSignal) => void,
    private o: VoiceOptions,
  ) {
    this.timer = setInterval(() => this.tick(), 50);
  }

  static supported() {
    return typeof RTCPeerConnection !== 'undefined';
  }

  setOptions(o: VoiceOptions) {
    const prevMode = this.o.mode;
    this.o = o;
    if (this.mic) this.mic.gain.gain.value = o.micGain;
    for (const p of this.peers.values()) this.applyVolume(p);
    if (o.mode === 'open' && prevMode !== 'open') void this.ensureMic();
    if (o.mode === 'off') this.ptt = false;
    this.emit(true);
  }

  setIce(ice: RTCIceServer[]) {
    this.ice = ice;
  }

  setMe(pid: number) {
    if (pid === this.me) return;
    this.me = pid;
    this.reconcile();
  }

  setAllowed(pids: number[]) {
    this.allowed = pids.filter((p) => p !== this.me);
    this.reconcile();
  }

  setPtt(down: boolean) {
    if (this.o.mode !== 'ptt') return;
    if (down && !this.mic) void this.ensureMic();
    this.ptt = down;
  }

  mute(pid: number, m: boolean) {
    if (m) this.muted.add(pid);
    else this.muted.delete(pid);
    const p = this.peers.get(pid);
    if (p) this.applyVolume(p);
    this.emit(true);
  }

  isMuted(pid: number) {
    return this.muted.has(pid);
  }

  status(): VoiceStatus {
    const now = performance.now() / 1000;
    return {
      mode: this.o.mode,
      mic: this.micState,
      transmitting: this.transmitting,
      level: this.level,
      peers: [...this.peers.values()].map((p) => ({ pid: p.pid, state: p.pc.connectionState, speaking: p.speakingUntil > now && !this.muted.has(p.pid), muted: this.muted.has(p.pid) })),
    };
  }

  /** Eine Verbindung wird gerade aufgebaut. Nach drei vergeblichen Anläufen (z. B. Firewall) zählt sie nicht mehr. */
  get connecting(): boolean {
    for (const p of this.peers.values()) if (/^(new|connecting)$/.test(p.pc.connectionState) && p.tries < 3) return true;
    return false;
  }

  /** Mikrofon anfordern (bei erster Benutzung: Berechtigungsabfrage des Browsers). */
  ensureMic(): Promise<boolean> {
    if (this.mic) return Promise.resolve(true);
    if (this.micPromise) return this.micPromise;
    if (!navigator.mediaDevices?.getUserMedia) {
      this.micState = 'unsupported';
      this.emit(true);
      return Promise.resolve(false);
    }
    const ctx = this.getCtx();
    if (!ctx) return Promise.resolve(false);
    if (ctx.state === 'suspended') void ctx.resume();
    this.micState = 'pending';
    this.emit(true);
    this.micPromise = openMic(ctx, { deviceId: this.o.deviceId, micGain: this.o.micGain })
      .then((mic) => {
        if (this.disposed) {
          mic.stop();
          return false;
        }
        this.mic = mic;
        this.micState = 'ok';
        mic.track.enabled = false;
        for (const p of this.peers.values()) void p.sender?.replaceTrack(mic.track).catch(() => {});
        this.emit(true);
        return true;
      })
      .catch((e: Error) => {
        this.micState = e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'error';
        this.emit(true);
        return false;
      })
      .finally(() => (this.micPromise = null));
    return this.micPromise;
  }

  /** Der Reihe nach: Beim Laden dauert ein Schritt Sekunden, und ein zweites Angebot dürfte den ersten nicht überholen */
  onSignal(from: number, d: VoiceSignal): Promise<void> {
    const next = (this.queue.get(from) ?? Promise.resolve()).then(() => this.handle(from, d));
    this.queue.set(from, next);
    return next;
  }

  private async handle(from: number, d: VoiceSignal) {
    if (this.disposed || this.o.mode === 'off') return;
    try {
      if (d.t === 'bye') {
        this.close(from, false);
        // Gegenseite hat neu verbunden (z. B. Seite neu geladen) → Aufbau erneut versuchen
        setTimeout(() => this.reconcile(), 800);
        return;
      }
      if (d.t === 'offer') {
        let p = this.peers.get(from);
        if (p?.initiator) return; // nur die kleinere ID bietet an – Konflikt ausgeschlossen
        if (!p) p = this.create(from, false);
        await p.pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
        const tr = p.pc.getTransceivers().find((t) => t.receiver.track.kind === 'audio');
        if (tr) {
          tr.direction = 'sendrecv';
          p.sender = tr.sender;
          if (this.mic) await tr.sender.replaceTrack(this.mic.track);
          this.tuneSender(tr.sender);
        }
        const ans = await p.pc.createAnswer();
        await p.pc.setLocalDescription({ type: 'answer', sdp: tuneOpus(ans.sdp ?? '') });
        this.send(from, { t: 'answer', sdp: p.pc.localDescription!.sdp });
        await this.flushIce(p);
      } else if (d.t === 'answer') {
        const p = this.peers.get(from);
        if (!p || p.pc.signalingState !== 'have-local-offer') return;
        await p.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp });
        if (p.retryIn !== Infinity) p.retryIn = Math.max(p.retryIn, ANSWERED_SEC);
        await this.flushIce(p);
      } else if (d.t === 'ice') {
        const p = this.peers.get(from);
        if (!p) return;
        if (p.pc.remoteDescription) await p.pc.addIceCandidate(d.c);
        else p.pendingIce.push(d.c);
      }
    } catch (e) {
      console.warn('[voice] Signal konnte nicht verarbeitet werden', e);
    }
  }

  /** WebRTC-Messwerte je Partner (Diagnose/Tests): Codec, gesendete/empfangene Bytes, Verlust, Jitter, RTT. */
  async stats() {
    const out: { pid: number; codec: string; fmtp: string; sent: number; recv: number; lost: number; jitterMs: number; rttMs: number; local: string; remote: string }[] = [];
    for (const p of this.peers.values()) {
      const r = await p.pc.getStats();
      const e = { pid: p.pid, codec: '', fmtp: '', sent: 0, recv: 0, lost: 0, jitterMs: 0, rttMs: 0, local: '', remote: '' };
      const byId = new Map<string, Record<string, unknown>>();
      r.forEach((v: Record<string, unknown>) => byId.set(v.id as string, v));
      for (const v of byId.values()) {
        if (v.type === 'outbound-rtp' && v.kind === 'audio') {
          e.sent += (v.bytesSent as number) ?? 0;
          const c = byId.get(v.codecId as string);
          if (c) (e.codec = c.mimeType as string), (e.fmtp = (c.sdpFmtpLine as string) ?? '');
        }
        if (v.type === 'inbound-rtp' && v.kind === 'audio') {
          e.recv += (v.bytesReceived as number) ?? 0;
          e.lost += (v.packetsLost as number) ?? 0;
          e.jitterMs = Math.round(((v.jitter as number) ?? 0) * 1000);
        }
        if (v.type === 'candidate-pair' && v.nominated && v.state === 'succeeded') {
          e.rttMs = Math.round(((v.currentRoundTripTime as number) ?? 0) * 1000);
          e.local = (byId.get(v.localCandidateId as string)?.candidateType as string) ?? '';
          e.remote = (byId.get(v.remoteCandidateId as string)?.candidateType as string) ?? '';
        }
      }
      out.push(e);
    }
    return out;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) clearInterval(this.timer);
    for (const pid of [...this.peers.keys()]) this.close(pid, true);
    this.mic?.stop();
    this.mic = null;
  }

  // ------------------------------------------------------------------ intern

  private reconcile() {
    if (this.disposed) return;
    const want = this.o.mode === 'off' || !this.me ? [] : this.allowed;
    for (const pid of [...this.peers.keys()]) if (!want.includes(pid)) this.close(pid, true);
    for (const pid of want) if (!this.peers.has(pid) && this.me < pid) void this.offer(this.create(pid, true));
    this.emit(true);
  }

  private create(pid: number, initiator: boolean): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.ice, bundlePolicy: 'max-bundle' });
    const p: Peer = { pid, pc, initiator, sender: null, el: null, analyser: null, src: null, pendingIce: [], speakingUntil: 0, retryIn: Infinity, tries: 0 };
    this.peers.set(pid, p);
    pc.onicecandidate = (e) => {
      if (e.candidate) this.send(pid, { t: 'ice', c: { candidate: e.candidate.candidate, sdpMid: e.candidate.sdpMid, sdpMLineIndex: e.candidate.sdpMLineIndex } });
    };
    pc.ontrack = (e) => this.attachRemote(p, e.streams[0] ?? new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') {
        p.retryIn = Infinity;
        p.tries = 0;
      } else if (pc.connectionState === 'failed' && p.tries < 3) this.retry(p);
      else if (p.retryIn === Infinity) this.planRetry(p);
      this.emit(true);
    };
    return p;
  }

  private planRetry(p: Peer) {
    if (p.initiator) p.retryIn = Math.min(60, RETRY_SEC * 2 ** p.tries);
  }

  /**
   * Erneut anfragen. Angebot, Antwort oder Kandidaten können verloren gehen, wenn einer der beiden gerade neu mit dem Server
   * verbindet – ohne zweiten Versuch bliebe die Verbindung für immer im Aufbau.
   */
  private retry(p: Peer) {
    if (!p.initiator || this.peers.get(p.pid) !== p) return;
    p.tries++;
    if (p.pc.signalingState === 'have-local-offer') {
      // unbeantwortet: dasselbe Angebot noch einmal, jetzt mit allen inzwischen gefundenen Kandidaten
      this.send(p.pid, { t: 'offer', sdp: p.pc.localDescription!.sdp });
      this.planRetry(p);
    } else void this.offer(p, true);
  }

  private async offer(p: Peer, iceRestart = false) {
    p.retryIn = Infinity;
    try {
      if (!p.sender) {
        const tr = p.pc.addTransceiver('audio', { direction: 'sendrecv' });
        p.sender = tr.sender;
        if (this.mic) await tr.sender.replaceTrack(this.mic.track);
        this.tuneSender(tr.sender);
      }
      const off = await p.pc.createOffer({ iceRestart });
      await p.pc.setLocalDescription({ type: 'offer', sdp: tuneOpus(off.sdp ?? '') });
      this.send(p.pid, { t: 'offer', sdp: p.pc.localDescription!.sdp });
    } catch (e) {
      console.warn('[voice] Angebot fehlgeschlagen', e);
    }
    if (p.pc.connectionState !== 'connected') this.planRetry(p);
  }

  private tuneSender(s: RTCRtpSender) {
    try {
      const params = s.getParameters();
      if (!params.encodings?.length) params.encodings = [{}];
      params.encodings[0].maxBitrate = VOICE_BITRATE;
      (params.encodings[0] as RTCRtpEncodingParameters & { priority?: string; networkPriority?: string }).priority = 'high';
      (params.encodings[0] as RTCRtpEncodingParameters & { networkPriority?: string }).networkPriority = 'high';
      void s.setParameters(params).catch(() => {});
    } catch {
      /* nicht jeder Browser erlaubt das vor der Aushandlung */
    }
  }

  private async flushIce(p: Peer) {
    const list = p.pendingIce;
    p.pendingIce = [];
    for (const c of list) await p.pc.addIceCandidate(c).catch(() => {});
  }

  private attachRemote(p: Peer, stream: MediaStream) {
    if (!p.el) {
      p.el = new Audio();
      p.el.autoplay = true;
      (p.el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
    }
    p.el.srcObject = stream;
    this.applyVolume(p);
    void p.el.play().catch(() => {
      /* Autoplay erst nach Benutzergeste – beim nächsten Klick/Tastendruck erneut */
      const retry = () => void p.el?.play().catch(() => {});
      document.addEventListener('pointerdown', retry, { once: true });
      document.addEventListener('keydown', retry, { once: true });
    });
    const ctx = this.getCtx();
    if (ctx) {
      p.src?.disconnect();
      p.src = ctx.createMediaStreamSource(stream);
      p.analyser = ctx.createAnalyser();
      p.analyser.fftSize = HISTORY;
      p.src.connect(p.analyser);
    }
  }

  private applyVolume(p: Peer) {
    if (p.el) p.el.volume = this.muted.has(p.pid) ? 0 : Math.max(0, Math.min(1, this.o.volume));
  }

  private close(pid: number, notify: boolean) {
    const p = this.peers.get(pid);
    if (!p) return;
    this.peers.delete(pid);
    if (notify) this.send(pid, { t: 'bye' });
    p.pc.onicecandidate = null;
    p.pc.ontrack = null;
    p.pc.onconnectionstatechange = null;
    p.pc.close();
    p.src?.disconnect();
    if (p.el) {
      p.el.pause();
      p.el.srcObject = null;
    }
  }

  private tick() {
    const now = performance.now() / 1000;
    const since = now - this.lastTick;
    this.lastTick = now;
    let lvl = 0;
    if (this.mic) {
      lvl = loudest(this.mic.analyser, since);
      if (lvl > this.o.threshold) this.vadUntil = now + 0.35;
    }
    this.level = lvl;
    const want = this.o.mode === 'ptt' ? this.ptt : this.o.mode === 'open' ? this.vadUntil > now : false;
    if (want) this.txUntil = now + TAIL_SEC;
    const tx = !!this.mic && (want || this.txUntil > now);
    if (this.mic) {
      const g = this.mic.gate.gain;
      const ctx = this.getCtx();
      if (ctx) g.setTargetAtTime(tx ? 1 : 0, ctx.currentTime, tx ? 0.008 : 0.04);
      // Spur deaktivieren, wenn nicht gesprochen wird (spart Bandbreite); kurz nach dem Gate, damit nichts abreißt
      if (tx) this.mic.track.enabled = true;
      else if (this.txUntil + 0.2 < now) this.mic.track.enabled = false;
    }
    this.transmitting = tx;
    for (const p of this.peers.values()) if ((p.retryIn -= Math.min(since, MAX_TICK)) <= 0) this.retry(p);
    for (const p of this.peers.values()) if (p.analyser && loudest(p.analyser, since) > SPEAK_RMS) p.speakingUntil = now + SPEAK_HOLD;
    this.emit(false);
  }

  private emit(force: boolean) {
    const s = this.status();
    const key = `${s.mode}|${s.mic}|${s.transmitting}|${s.peers.map((p) => `${p.pid}:${p.state}:${p.speaking}:${p.muted}`).join(',')}`;
    if (!force && key === this.lastKey) return;
    this.lastKey = key;
    this.onChange(s);
  }
}
