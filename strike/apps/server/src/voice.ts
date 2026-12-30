/**
 * Team-Sprachchat: Der Server vermittelt nur den Verbindungsaufbau (WebRTC-Signalisierung). Die Sprache selbst fließt
 * direkt zwischen den Browsern der Teammitglieder (Peer-to-Peer, DTLS-SRTP-verschlüsselt) oder über einen TURN-Server,
 * falls konfiguriert. Signalnachrichten werden nur zwischen verbundenen menschlichen Spielern desselben Teams
 * weitergeleitet – Gegner können keinen Sprachkanal zu einem anderen Team aufbauen.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { RateLimiter } from './auth';

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export type VoiceSignal =
  | { t: 'offer' | 'answer'; sdp: string }
  | { t: 'ice'; c: { candidate: string; sdpMid: string | null; sdpMLineIndex: number | null } }
  | { t: 'bye' };

export const VOICE = {
  /** maximale SDP-Länge (Audio-only-SDP ist typischerweise 1–4 KB) */
  maxSdp: 12_000,
  maxCandidate: 1_024,
  /** Gültigkeit der TURN-Zugangsdaten */
  turnTtlSec: 6 * 3600,
  /** Signalnachrichten je Client: Burst 120, danach 30/s (ICE-Kandidaten kommen gebündelt beim Verbindungsaufbau) */
  burst: 120,
  perSecond: 30,
};

export const voiceLimiter = new RateLimiter(VOICE.burst, VOICE.perSecond);

const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^(stun|stuns|turn|turns):[^\s]+$/.test(s));

/**
 * ICE-Server für die Clients. STUN standardmäßig über einen öffentlichen Server (konfigurierbar, leer = keiner).
 * TURN nur mit `TURN_URLS` und `TURN_SECRET`: Der Server erzeugt zeitlich begrenzte Zugangsdaten nach dem
 * „TURN REST API“-Verfahren (HMAC-SHA1, kompatibel mit coturn `use-auth-secret`). Das Geheimnis verlässt den Server nie.
 */
export function iceServers(env: NodeJS.ProcessEnv = process.env, now = Date.now()): IceServer[] {
  const out: IceServer[] = [];
  const stun = list(env.VOICE_STUN_URLS ?? 'stun:stun.l.google.com:19302');
  if (stun.length) out.push({ urls: stun });
  const turn = list(env.TURN_URLS);
  const secret = env.TURN_SECRET ?? '';
  if (turn.length && secret.length >= 16) {
    const username = `${Math.floor(now / 1000) + VOICE.turnTtlSec}:${randomBytes(4).toString('hex')}`;
    const credential = createHmac('sha1', secret).update(username).digest('base64');
    out.push({ urls: turn, username, credential });
  }
  return out;
}

/** Prüft eine Signalnachricht vom Client streng; alles Unbekannte wird verworfen. */
export function sanitizeSignal(d: unknown): VoiceSignal | null {
  if (!d || typeof d !== 'object') return null;
  const o = d as Record<string, unknown>;
  if (o.t === 'offer' || o.t === 'answer') {
    if (typeof o.sdp !== 'string' || o.sdp.length > VOICE.maxSdp || !o.sdp.startsWith('v=0')) return null;
    return { t: o.t, sdp: o.sdp };
  }
  if (o.t === 'ice') {
    const c = o.c as Record<string, unknown> | undefined;
    if (!c || typeof c.candidate !== 'string' || c.candidate.length > VOICE.maxCandidate) return null;
    const sdpMid = typeof c.sdpMid === 'string' && c.sdpMid.length <= 32 ? c.sdpMid : null;
    const idx = typeof c.sdpMLineIndex === 'number' && Number.isInteger(c.sdpMLineIndex) && c.sdpMLineIndex >= 0 && c.sdpMLineIndex < 8 ? c.sdpMLineIndex : null;
    return { t: 'ice', c: { candidate: c.candidate, sdpMid, sdpMLineIndex: idx } };
  }
  if (o.t === 'bye') return { t: 'bye' };
  return null;
}

export interface VoiceParty {
  id: number;
  team: number;
  /** SPERRSTUNDE: nur der eigene Trupp hört mit, auch wenn einer davon infiziert ist */
  squad?: number;
  bot: boolean;
  connected: boolean;
  /** Chatsperre durch den Betreiber */
  silenced?: boolean;
}

/** Sprachverbindung erlaubt: beide menschlich, verbunden, im selben Spielteam bzw. Trupp (Zuschauer ohne Team: nein), keiner gesperrt. */
export function voiceAllowed(a: VoiceParty | undefined, b: VoiceParty | undefined): boolean {
  if (!a || !b || a.id === b.id) return false;
  if (a.bot || b.bot || !a.connected || !b.connected || a.silenced || b.silenced) return false;
  return a.team !== 0 && (a.squad === undefined ? a.team === b.team : a.squad === b.squad);
}

/** Sprachpartner eines Spielers (sortiert, für Änderungserkennung). */
export function voicePeersOf(me: VoiceParty | undefined, all: Iterable<VoiceParty>): number[] {
  const out: number[] = [];
  for (const p of all) if (voiceAllowed(me, p)) out.push(p.id);
  return out.sort((x, y) => x - y);
}
