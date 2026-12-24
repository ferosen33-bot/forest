import { describe, expect, it } from 'vitest';
import { loudest, tuneOpus, VOICE_BITRATE } from '../src/net/voice';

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
