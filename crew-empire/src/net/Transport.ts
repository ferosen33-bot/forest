// Verbindung zu den anderen Spielern. Zwei Wege, gleiche Schnittstelle:
//  • RoomTransport: läuft das Spiel als Claude-Artefakt, teilen alle, die die Seite gerade offen
//    haben, einen Raum (Plattform-Funktion „room“, kein eigener Server nötig).
//  • WsTransport: eigener Mehrspieler-Server (Ordner server/) per WebSocket – für die
//    öffentliche Web-Version und die Handy-App.
// Beide arbeiten nur mit „Presence“: jeder Spieler hält ein Zustandsobjekt aktuell, das alle sehen.

export interface PeerInfo {
  /** Kennung dieses Spielers (pro geöffneter Seite) */
  id: string;
  /** ich selbst (dieser Tab) */
  me: boolean;
  /** von außerhalb der Organisation eingeladen (nur Artefakt-Raum) */
  guest: boolean;
  /** Rohzustand – ungeprüft! Neues Objekt bei jeder Änderung. */
  state: unknown;
}

export interface Transport {
  /** für die Anzeige: „Claude-Raum“, „server.example.com“ … */
  readonly label: string;
  connected(): boolean;
  /** eigene Kennung, sobald bekannt */
  selfId(): string | null;
  /** Felder des eigenen Zustands setzen (null entfernt ein Feld) */
  publish(patch: Record<string, unknown>): void;
  /** alle Spieler im Raum (inkl. mir) */
  peers(): readonly PeerInfo[];
  /** Verbindung dauerhaft verloren / verweigert (Text für die Anzeige) */
  failure(): string | null;
  close(): void;
}

// ---------------------------------------------------------------- Claude-Artefakt-Raum

interface RoomPeer { peer: string; sameTab: boolean; isMe: boolean; guest: boolean; kind: string; presence: Record<string, unknown> }
interface RoomApi {
  presence(patch: Record<string, unknown>): Promise<void>;
  peers(): readonly RoomPeer[];
  onPeers(fn: (c: { peers: readonly RoomPeer[] }) => void, onError?: (e: { code: string; message: string }) => void): () => void;
  connected(): boolean;
  onConnection(fn: (c: boolean) => void, onError?: (e: { code: string; message: string }) => void): () => void;
  join(name: string): Promise<RoomApi & { leave(): Promise<void> }>;
}

type ClaudeGlobal = { use?: (name: string) => Promise<unknown> };

export function claudeAvailable(): boolean {
  return typeof (window as unknown as { claude?: ClaudeGlobal }).claude?.use === 'function';
}

export class RoomTransport implements Transport {
  readonly label = 'Claude-Raum';
  private list: PeerInfo[] = [];
  private cache = new Map<RoomPeer, PeerInfo>();
  private me: string | null = null;
  private fail: string | null = null;
  private unsub: (() => void)[] = [];
  private pending: Record<string, unknown> | null = null;
  private sending = false;

  private constructor(private room: RoomApi) {
    const onError = (e: { code: string }) => {
      if (e.code === 'revoked' || e.code === 'not_granted' || e.code.startsWith('capability')) this.fail = 'Kein Zugang zum Mehrspieler-Raum';
    };
    this.unsub.push(room.onPeers((c) => this.sync(c.peers), onError));
    this.unsub.push(room.onConnection(() => { /* connected() wird direkt abgefragt */ }, onError));
  }

  /** null, wenn diese Ansicht keinen Raum hat */
  static async open(): Promise<RoomTransport | null> {
    const claude = (window as unknown as { claude?: ClaudeGlobal }).claude;
    if (!claude?.use) return null;
    try {
      const room = (await claude.use('room')) as RoomApi | null;
      return room ? new RoomTransport(room) : null;
    } catch {
      return null;
    }
  }

  private sync(peers: readonly RoomPeer[]): void {
    const next = new Map<RoomPeer, PeerInfo>();
    this.list = [];
    for (const p of peers) {
      if (p.kind !== 'viewer') continue;
      if (p.sameTab) this.me = p.peer;
      // Peers sind eingefroren und bleiben dasselbe Objekt, solange sie sich nicht ändern
      let info = this.cache.get(p);
      if (!info) info = { id: p.peer, me: p.sameTab, guest: p.guest, state: p.presence };
      next.set(p, info);
      this.list.push(info);
    }
    this.cache = next;
  }

  connected(): boolean {
    return !this.fail && this.room.connected();
  }

  selfId(): string | null {
    return this.me;
  }

  publish(patch: Record<string, unknown>): void {
    // Aufrufe zusammenfassen: höchstens eine Übergabe gleichzeitig, die neueste gewinnt
    this.pending = { ...(this.pending ?? {}), ...patch };
    if (this.sending || this.fail) return;
    this.sending = true;
    const p = this.pending;
    this.pending = null;
    this.room.presence(p).catch((e: { code?: string }) => {
      if (e?.code === 'revoked' || e?.code === 'not_granted') this.fail = 'Kein Zugang zum Mehrspieler-Raum';
    }).finally(() => {
      this.sending = false;
      if (this.pending) this.publish({});
    });
  }

  peers(): readonly PeerInfo[] {
    return this.list;
  }

  failure(): string | null {
    return this.fail;
  }

  close(): void {
    this.unsub.forEach((u) => u());
  }
}

// ---------------------------------------------------------------- eigener Server

/** Nachrichten Server → Client */
type ServerMsg =
  | { t: 'hi'; id: string; peers: Record<string, Record<string, unknown>> }
  | { t: 's'; id: string; d: Record<string, unknown> }
  | { t: 'x'; id: string }
  | { t: 'full' };

export class WsTransport implements Transport {
  readonly label: string;
  private ws: WebSocket | null = null;
  private me: string | null = null;
  private states = new Map<string, Record<string, unknown>>();
  private list: PeerInfo[] = [];
  private dirty = true;
  private mine: Record<string, unknown> = {};
  private fail: string | null = null;
  private retry = 0;
  private closed = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private url: string) {
    let host = url;
    try { host = new URL(url).host; } catch { /* Anzeige bleibt die URL */ }
    this.label = host;
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.fail = 'Server-Adresse ungültig';
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      setTimeout(() => this.onOpen?.(), 0);
      // beim Wiederverbinden den ganzen eigenen Zustand neu schicken
      ws.send(JSON.stringify({ t: 'p', d: this.mine }));
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string' || e.data.length > 64 * 1024) return;
      let m: ServerMsg;
      try { m = JSON.parse(e.data) as ServerMsg; } catch { return; }
      this.handle(m);
    };
    ws.onclose = () => {
      this.ws = null;
      this.me = null;
      this.states.clear();
      this.dirty = true;
      if (this.closed || this.fail) return;
      // erneut verbinden: 1 s, 2 s, 4 s … höchstens 15 s
      const wait = Math.min(15000, 1000 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), wait);
    };
  }

  private handle(m: ServerMsg): void {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hi' && typeof m.id === 'string') {
      this.me = m.id;
      this.states.clear();
      for (const [id, s] of Object.entries(m.peers ?? {})) if (s && typeof s === 'object') this.states.set(id, s);
      this.states.set(m.id, this.mine);
    } else if (m.t === 's' && typeof m.id === 'string' && m.d && typeof m.d === 'object') {
      const merged = { ...(this.states.get(m.id) ?? {}) };
      for (const [k, v] of Object.entries(m.d)) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
        if (v === null) delete merged[k];
        else merged[k] = v;
      }
      this.states.set(m.id, merged);
    } else if (m.t === 'x' && typeof m.id === 'string') {
      this.states.delete(m.id);
    } else if (m.t === 'full') {
      this.fail = 'Server ist voll';
    } else if (typeof m.t === 'string') {
      this.onControl?.(m as unknown as Record<string, unknown>);
      return;
    }
    this.dirty = true;
  }

  /** Steuer-Nachrichten (Bewerbungen, Rollen) – siehe Staff.ts */
  onControl: ((m: Record<string, unknown>) => void) | null = null;
  onOpen: (() => void) | null = null;
  send(msg: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  connected(): boolean {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN && !!this.me;
  }

  selfId(): string | null {
    return this.me;
  }

  publish(patch: Record<string, unknown>): void {
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete this.mine[k];
      else this.mine[k] = v;
    }
    if (this.me) { this.states.set(this.me, { ...this.mine }); this.dirty = true; }
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ t: 'p', d: patch }));
  }

  peers(): readonly PeerInfo[] {
    if (this.dirty) {
      this.dirty = false;
      const old = new Map(this.list.map((p) => [p.id, p]));
      this.list = [...this.states].map(([id, state]) => {
        const o = old.get(id);
        return o && o.state === state ? o : { id, me: id === this.me, guest: false, state };
      });
    }
    return this.list;
  }

  failure(): string | null {
    return this.fail;
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
  }
}

// ---------------------------------------------------------------- Auswahl

const SERVER_KEY = 'crew-empire-server';

/** gespeicherte oder per ?server= übergebene Server-Adresse */
export function serverUrl(): string | null {
  const q = new URLSearchParams(location.search).get('server');
  if (q) return normalizeServer(q);
  try {
    const s = localStorage.getItem(SERVER_KEY);
    if (s) return normalizeServer(s);
  } catch { /* privat-Modus */ }
  const env = import.meta.env.VITE_MP_SERVER as string | undefined;
  return env ? normalizeServer(env) : null;
}

export function saveServerUrl(url: string | null): void {
  try {
    if (url) localStorage.setItem(SERVER_KEY, url);
    else localStorage.removeItem(SERVER_KEY);
  } catch { /* egal */ }
}

/** „example.com“ → „wss://example.com/mp“ */
export function normalizeServer(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  if (!/^[a-z]+:\/\//i.test(s)) s = (s.startsWith('localhost') || /^\d+\.\d+\.\d+\.\d+/.test(s) ? 'ws://' : 'wss://') + s;
  s = s.replace(/^http/i, 'ws');
  try {
    const u = new URL(s);
    if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return null;
    if (u.pathname === '/' || u.pathname === '') u.pathname = '/mp';
    return u.toString();
  } catch {
    return null;
  }
}

function inFrame(): boolean {
  try { return window.self !== window.top; } catch { return true; }
}

/** Läuft die Seite auf unserem eigenen Server? Dann gleich dorthin verbinden. */
async function sameOriginServer(): Promise<string | null> {
  if (!location.protocol.startsWith('http')) return null;
  try {
    const res = await fetch(new URL('mp/info', location.href), { cache: 'no-store' });
    if (!res.ok) return null;
    const j = (await res.json()) as { crewEmpire?: boolean };
    if (!j.crewEmpire) return null;
    const u = new URL('mp', location.href);
    u.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return u.toString();
  } catch {
    return null;
  }
}

/** Passende Verbindung finden: Artefakt-Raum → eigener Server → keiner (Einzelspieler). */
export async function openTransport(): Promise<Transport | null> {
  const explicit = serverUrl();
  if (explicit) return new WsTransport(explicit);
  // In Claude-Artefakten steht window.claude evtl. erst kurz nach dem Laden bereit
  for (let i = 0; i < 10 && !claudeAvailable() && inFrame(); i++) await new Promise((r) => setTimeout(r, 200));
  if (claudeAvailable()) {
    const room = await RoomTransport.open();
    if (room) return room;
  }
  const same = await sameOriginServer();
  return same ? new WsTransport(same) : null;
}
