import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { iceServers, sanitizeSignal, voiceAllowed, voicePeersOf, VOICE } from '../src/voice';

describe('Voice: ICE-Server', () => {
  it('Standard: öffentlicher STUN, kein TURN; ungültige URLs werden verworfen', () => {
    expect(iceServers({})).toEqual([{ urls: ['stun:stun.l.google.com:19302'] }]);
    expect(iceServers({ VOICE_STUN_URLS: '' })).toEqual([]);
    expect(iceServers({ VOICE_STUN_URLS: 'stun:a.example:3478, javascript:alert(1) ,http://x' })).toEqual([{ urls: ['stun:a.example:3478'] }]);
  });

  it('TURN: zeitlich begrenzte HMAC-Zugangsdaten, Geheimnis wird nicht übertragen', () => {
    const secret = 'ein-langes-turn-geheimnis-123';
    const now = 1_800_000_000_000;
    const ice = iceServers({ TURN_URLS: 'turn:turn.example:3478?transport=udp,turns:turn.example:5349', TURN_SECRET: secret }, now);
    const turn = ice.find((s) => s.urls[0].startsWith('turn'))!;
    expect(turn.urls).toHaveLength(2);
    const [exp] = turn.username!.split(':');
    expect(Number(exp)).toBe(now / 1000 + VOICE.turnTtlSec);
    expect(turn.credential).toBe(createHmac('sha1', secret).update(turn.username!).digest('base64'));
    expect(JSON.stringify(ice)).not.toContain(secret);
    // zu kurzes Geheimnis → kein TURN
    expect(iceServers({ TURN_URLS: 'turn:t.example', TURN_SECRET: 'kurz' }).some((s) => s.urls[0].startsWith('turn'))).toBe(false);
  });
});

describe('Voice: Signalprüfung', () => {
  it('lässt nur wohlgeformte Angebote/Antworten/Kandidaten durch', () => {
    expect(sanitizeSignal({ t: 'offer', sdp: 'v=0\r\n' })).toEqual({ t: 'offer', sdp: 'v=0\r\n' });
    expect(sanitizeSignal({ t: 'offer', sdp: 'x' })).toBeNull();
    expect(sanitizeSignal({ t: 'answer', sdp: 'v=0' + 'a'.repeat(VOICE.maxSdp) })).toBeNull();
    expect(sanitizeSignal({ t: 'ice', c: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0, evil: 1 } })).toEqual({ t: 'ice', c: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 } });
    expect(sanitizeSignal({ t: 'ice', c: { candidate: 'c', sdpMid: 'x'.repeat(40), sdpMLineIndex: 99 } })).toEqual({ t: 'ice', c: { candidate: 'c', sdpMid: null, sdpMLineIndex: null } });
    expect(sanitizeSignal({ t: 'ice', c: { candidate: 5 } })).toBeNull();
    expect(sanitizeSignal({ t: 'bye', junk: 1 })).toEqual({ t: 'bye' });
    expect(sanitizeSignal({ t: 'rce' })).toBeNull();
    expect(sanitizeSignal(null)).toBeNull();
  });
});

describe('Voice: Partner', () => {
  const p = (id: number, team: number, bot = false, connected = true) => ({ id, team, bot, connected });
  it('nur verbundene Menschen im selben Team, keine Zuschauer', () => {
    const all = [p(1, 1), p(2, 1), p(3, 2), p(4, 1, true), p(5, 1, false, false), p(6, 0), p(7, 0)];
    expect(voicePeersOf(all[0], all)).toEqual([2]);
    expect(voicePeersOf(all[2], all)).toEqual([]);
    expect(voicePeersOf(all[5], all)).toEqual([]);
    expect(voiceAllowed(all[0], all[0])).toBe(false);
    expect(voiceAllowed(undefined, all[0])).toBe(false);
  });
});
