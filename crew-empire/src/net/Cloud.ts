// Cloud-Speicher (nur in der Claude-Artifact-Version, Plattform-Funktion „db“):
//  · eigener Spielstand unter data/users/<id>/save – privat, nur du siehst ihn
//  · Rennbilanz aller Spieler unter races/<id> – alle lesen, jeder schreibt nur seine eigene
// Ohne Anmeldung oder außerhalb von Claude ist alles null und das Spiel speichert nur lokal.
import type { GameStateData } from '../game/State';

interface Snap { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
interface QSnap { docs: Snap[]; metadata: { fromCache: boolean } }
interface DocRef {
  get(): Promise<Snap>;
  set(d: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
}
interface Query {
  orderBy(f: string, dir?: 'asc' | 'desc'): Query;
  limit(n: number): Query;
  onSnapshot(next: (s: QSnap) => void, err?: (e: { code: string }) => void): () => void;
}
interface DbApi { doc(p: string): DocRef; collection(p: string): Query }
interface UserApi { id(): Promise<string | null> }
type ClaudeGlobal = { use?: (n: string) => Promise<unknown> };

export interface RaceStats {
  name: string;
  wins: number;
  podiums: number;
  races: number;
  /** schnellster Schnitt in km/h über eine ganze Strecke */
  bestKmh: number;
}
export interface BoardRow extends RaceStats { me: boolean }

/** Fahrerbilanz nach einem Zieleinlauf fortschreiben */
export function addRace(s: RaceStats, place: number, field: number, kmh: number): RaceStats {
  const multi = field > 1;
  return {
    ...s,
    races: s.races + 1,
    wins: s.wins + (multi && place === 1 ? 1 : 0),
    podiums: s.podiums + (multi && place <= 3 ? 1 : 0),
    bestKmh: Math.max(s.bestKmh, Math.round(Math.min(400, Math.max(0, kmh)) * 10) / 10),
  };
}

/** fremde Daten aus der Bestenliste: nur saubere Zahlen und kurzer Text */
export function cleanStats(d: Record<string, unknown> | undefined): RaceStats | null {
  if (!d) return null;
  const n = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(max, v)) : 0);
  const name = typeof d.name === 'string' ? d.name.replace(/[\u0000-\u001f]/g, '').slice(0, 18).trim() : '';
  return { name: name || 'Fahrer', wins: Math.floor(n(d.wins, 1e6)), podiums: Math.floor(n(d.podiums, 1e6)), races: Math.floor(n(d.races, 1e6)), bestKmh: n(d.bestKmh, 400) };
}

/** Felder, die sich ständig ändern, zählen nicht als neuer Spielstand */
function fingerprint(s: GameStateData): string {
  const { hours: _h, savedAt: _t, ...rest } = s;
  return JSON.stringify(rest);
}

const WRITE_GAP = 20_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((res) => {
    const t = setTimeout(() => res(null), ms);
    p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(null); });
  });
}

export class Cloud {
  /** Bestenliste (Top 10 nach Siegen), live */
  board: BoardRow[] | null = null;
  /** Bestenliste noch nicht erreichbar (10-s-Grenze) */
  boardSlow = false;
  stats: RaceStats = { name: '', wins: 0, podiums: 0, races: 0, bestKmh: 0 };
  /** Speichern geht nicht (z. B. nur Leserechte) – dann still nur lokal */
  readOnly = false;
  onBoard: (() => void) | null = null;

  private lastPrint = '';
  private lastWrite = 0;
  private pending: GameStateData | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing = false;
  private unsub: (() => void) | null = null;

  private constructor(private db: DbApi, private uid: string) {}

  /** null = kein Cloud-Speicher in dieser Ansicht (nicht in Claude, abgemeldet, …) */
  static async open(): Promise<Cloud | null> {
    const claude = (window as unknown as { claude?: ClaudeGlobal }).claude;
    if (!claude?.use) return null;
    const got = await withTimeout(Promise.all([claude.use('db'), claude.use('user')]), 10_000);
    if (!got) return null;
    const [db, user] = got as [DbApi | null, UserApi | null];
    if (!db || !user) return null;
    const uid = await withTimeout(user.id(), 10_000);
    if (!uid) return null;
    return new Cloud(db, uid);
  }

  private get saveRef(): DocRef { return this.db.doc(`data/users/${this.uid}/save`); }
  private get raceRef(): DocRef { return this.db.doc(`races/${this.uid}`); }

  /** gespeicherten Spielstand holen (null = keiner / nicht erreichbar) */
  async load(): Promise<GameStateData | null> {
    const [snap, mine] = await Promise.all([withTimeout(this.saveRef.get(), 8000), withTimeout(this.raceRef.get(), 8000)]);
    const own = cleanStats(mine?.exists ? mine.data() : undefined);
    if (own) this.stats = own;
    const d = snap?.exists ? snap.data() : undefined;
    if (!d || typeof d.json !== 'string') return null;
    try {
      const s = JSON.parse(d.json) as GameStateData;
      if (typeof s !== 'object' || !s || typeof s.level !== 'number') return null;
      this.lastPrint = fingerprint(s);
      return s;
    } catch {
      return null;
    }
  }

  /** nach jedem lokalen Speichern: höchstens alle 20 s eine Schreibung, nur bei echter Änderung */
  push(s: GameStateData, now = false): void {
    if (this.readOnly) return;
    this.pending = s;
    if (this.timer) {
      if (!now) return;
      clearTimeout(this.timer);
      this.timer = null;
    }
    const wait = now ? 0 : Math.max(0, WRITE_GAP - (Date.now() - this.lastWrite));
    this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, wait);
  }

  private async flush(): Promise<void> {
    const s = this.pending;
    if (!s || this.writing) return;
    const print = fingerprint(s);
    if (print === this.lastPrint) { this.pending = null; return; }
    this.pending = null;
    this.writing = true;
    this.lastWrite = Date.now();
    try {
      await this.saveRef.set({ json: JSON.stringify(s), savedAt: s.savedAt ?? Date.now(), level: s.level, cash: s.cash });
      this.lastPrint = print;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'invalid_argument' || code === 'revoked' || code === 'not_granted' || code === 'quota_exceeded') this.readOnly = true;
    } finally {
      this.writing = false;
      if (this.pending) this.push(this.pending);
    }
  }

  /** „Spielstand löschen“ gilt auch für die Cloud */
  async clear(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.lastPrint = '';
    try { await this.saveRef.delete(); } catch { /* bleibt eben liegen */ }
  }

  /** Bestenliste einmal abonnieren */
  watchBoard(): void {
    if (this.unsub) return;
    const slow = setTimeout(() => { this.boardSlow = true; this.onBoard?.(); }, 10_000);
    this.unsub = this.db.collection('races').orderBy('wins', 'desc').limit(10).onSnapshot((q) => {
      if (!q.metadata.fromCache) { clearTimeout(slow); this.boardSlow = false; }
      const rows: BoardRow[] = [];
      q.docs.forEach((d) => {
        const st = cleanStats(d.data());
        if (st) rows.push({ ...st, me: d.id === this.uid });
      });
      this.board = rows;
      this.onBoard?.();
    }, () => { clearTimeout(slow); this.boardSlow = false; this.board = this.board ?? []; this.onBoard?.(); });
  }

  /** eigenes Rennergebnis eintragen */
  async recordRace(name: string, place: number, field: number, kmh: number): Promise<void> {
    if (this.readOnly) return;
    this.stats = addRace({ ...this.stats, name: name.slice(0, 18) }, place, field, kmh);
    try {
      await this.raceRef.set({ ...this.stats, updatedAt: Date.now() });
    } catch {
      /* Bilanz bleibt lokal gezählt */
    }
  }
}
