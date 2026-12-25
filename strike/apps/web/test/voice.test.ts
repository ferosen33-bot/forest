import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loudest, RETRY_SEC, tuneOpus, VOICE_BITRATE, VoiceChat, type VoiceSignal } from '../src/net/voice';

const SDP = ['v=0', 'm=audio 9 UDP/TLS/RTP/SAVPF 111 63 9', 'a=rtpmap:111 opus/48000/2', 'a=fmtp:111 minptime=10;useinbandfec=1', 'a=rtpmap:9 G722/8000', ''].join('\r\n');

describe('Voice: Opus-Parameter', () => {
  it('setzt Mono, FEC und Zielbitrate in der vorhandenen fmtp-Zeile', () => {
    const out = tuneOpus(SDP);
    expect(out).toContain(`a=fmtp:111 minptime=10;useinbandfec=1;stereo=0;sprop-stereo=0;maxaveragebitrate=${VOICE_BITRATE};maxplaybackrate=48000`);
    expect(out.match(/a=fmtp:111/g)).toHaveLength(1);
    expect(out).toContain('a=rtpmap:9 G722/8000');
  });
  it('ergänzt eine fehlende fmtp-Zeile, lässt SDP ohne Opus unverändert', () => {
    const noFmtp = SDP.replace('a=fmtp:111 minptime=10;useinbandfec=1\r\n', '');
    expect(tuneOpus(noFmtp)).toMatch(/a=rtpmap:111 opus\/48000\/2\r\na=fmtp:111 .*maxaveragebitrate=40000/);
    const noOpus = 'v=0\r\na=rtpmap:0 PCMU/8000\r\n';
    expect(tuneOpus(noOpus)).toBe(noOpus);
  });
});

describe('Sprechanzeige', () => {
  /** Stille mit einem 20-ms-Laut, der vor `ago` Sekunden begann */
  const heard = (ago: number) => ({
    getFloatTimeDomainData: (b: Float32Array) => {
      b.fill(0);
      const at = b.length - Math.round(ago * 48000);
      for (let i = 0; i < 960; i++) b[at + i] = 0.3 * Math.sin(i * 0.1);
    },
  });
  it('findet kurze Laute auch, wenn die Seite dazwischen 250 ms stillstand', () => {
    expect(loudest(heard(0.2), 0.25)).toBeGreaterThan(0.15);
    expect(loudest(heard(0.02), 0.05)).toBeGreaterThan(0.15);
  });
  it('wertet nur aus, was seit dem letzten Blick kam', () => {
    expect(loudest(heard(0.2), 0.05)).toBe(0);
  });
});

describe('Verbindungsaufbau mit verlorenen Nachrichten', () => {
  /** Nur die Regeln der Aushandlung: Verbunden ist, wer Angebot und Antwort derselben Runde kennt */
  class FakePc {
    signalingState = 'stable';
    connectionState = 'new';
    localDescription: { type: string; sdp: string } | null = null;
    remoteDescription: { type: string; sdp: string } | null = null;
    onconnectionstatechange: (() => void) | null = null;
    private round = 0;
    addTransceiver() {
      return { sender: { getParameters: () => ({ encodings: [{}] }), setParameters: async () => {}, replaceTrack: async () => {} } };
    }
    getTransceivers() {
      return [];
    }
    async createOffer(o: { iceRestart?: boolean }) {
      if (o.iceRestart || !this.round) this.round++;
      return { type: 'offer', sdp: `v=0 ${this.round}` };
    }
    async createAnswer() {
      return { type: 'answer', sdp: this.remoteDescription!.sdp };
    }
    async setLocalDescription(d: { type: string; sdp: string }) {
      this.localDescription = d;
      this.signalingState = d.type === 'offer' ? 'have-local-offer' : 'stable';
      if (d.type === 'answer') this.go('connected');
    }
    async setRemoteDescription(d: { type: string; sdp: string }) {
      this.remoteDescription = d;
      this.signalingState = d.type === 'offer' ? 'have-remote-offer' : 'stable';
      if (d.type === 'answer' && d.sdp === this.localDescription!.sdp) this.go('connected');
    }
    go(s: string) {
      if (this.connectionState === s) return;
      this.connectionState = s;
      this.onconnectionstatechange?.();
    }
    close() {}
  }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'performance'] });
    vi.stubGlobal('RTCPeerConnection', FakePc);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  /** Zwei Mitspieler; `lose` entscheidet, welche Nachricht unterwegs verloren geht */
  const pair = (lose: (from: number, d: VoiceSignal, n: number) => boolean) => {
    const sent: string[] = [];
    const chats: VoiceChat[] = [];
    const o = { mode: 'ptt' as const, volume: 1, micGain: 1, threshold: 0.02 };
    for (const me of [1, 2]) {
      const v = new VoiceChat(
        () => null,
        (to, d) => {
          sent.push(`${me}:${d.t}`);
          if (!lose(me, d, sent.length)) void chats[to - 1].onSignal(me, d);
        },
        o,
      );
      chats.push(v);
    }
    chats[0].setMe(1);
    chats[1].setMe(2);
    chats[1].setAllowed([1]);
    chats[0].setAllowed([2]);
    return { sent, states: () => chats.map((c) => c.status().peers[0]?.state), end: () => chats.forEach((c) => c.dispose()) };
  };
  const wait = (sec: number) => vi.advanceTimersByTimeAsync(sec * 1000);

  it('ohne Verlust: ein Angebot, eine Antwort, danach Ruhe', async () => {
    const p = pair(() => false);
    await wait(120);
    expect(p.states()).toEqual(['connected', 'connected']);
    expect(p.sent).toEqual(['1:offer', '2:answer']);
    p.end();
  });

  it('Angebot verloren: kommt nach kurzer Zeit noch einmal', async () => {
    const p = pair((_f, d, n) => d.t === 'offer' && n === 1);
    await wait(RETRY_SEC - 1);
    expect(p.states()).toEqual(['new', undefined]);
    await wait(2);
    expect(p.states()).toEqual(['connected', 'connected']);
    p.end();
  });

  it('Antwort verloren: die Gegenseite antwortet auf die Wiederholung erneut', async () => {
    const p = pair((_f, d, n) => d.t === 'answer' && n === 2);
    await wait(RETRY_SEC + 1);
    expect(p.states()).toEqual(['connected', 'connected']);
    expect(p.sent).toEqual(['1:offer', '2:answer', '1:offer', '2:answer']);
    await wait(120);
    expect(p.sent).toHaveLength(4);
    p.end();
  });

  it('Gegenseite lange weg: fragt immer seltener, gibt aber nicht auf', async () => {
    let gone = true;
    const p = pair(() => gone);
    await wait(300);
    expect(p.sent.length).toBeGreaterThanOrEqual(5);
    expect(p.sent.length).toBeLessThanOrEqual(9);
    gone = false;
    await wait(61);
    expect(p.states()).toEqual(['connected', 'connected']);
    p.end();
  });
});
