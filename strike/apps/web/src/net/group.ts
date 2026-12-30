import type { Room } from '@colyseus/sdk';
import type { GroupState } from '@strike/shared';
import { colyseus, online, type AnyMode, type OnlineConnection, type PlayWish } from './connection';
import { desktop } from '../desktop';
import { Store } from './store';

const KEY = 'strike.gruppe';
const PARAM = 'gruppe';

/** Buchstaben und Ziffern wie am Server (ohne I, L, O, 0, 1); kleine Schreibweise und Leerzeichen sind egal */
export function cleanCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}
export const validCode = (s: string) => /^[A-HJKMNP-Z2-9]{6}$/.test(s);
/** Einladungslink auf dieselbe Seite; der Code steht hinter # und geht damit nie an den Webserver */
export const inviteLink = (code: string, base = desktop?.server ? `${desktop.server}/` : location.href) => `${base.split('#')[0]}#${PARAM}=${code}`;
export function codeFromHash(hash: string): string | null {
  const c = cleanCode(new URLSearchParams(hash.replace(/^#/, '')).get(PARAM) ?? '');
  return validCode(c) ? c : null;
}

export interface GroupView {
  state: GroupState | null;
  /** letzte Mitteilung des Servers (z. B. warum der Start nicht geht) */
  note: string;
  busy: boolean;
  /** Einladung aus einem Link, die erst nach dem Anmelden eingelöst werden kann */
  invite: string | null;
}

/** Verbindung zur eigenen Gruppe. Läuft neben Menü und Match weiter. */
export class GroupClient extends Store<GroupView> {
  private room: Room | null = null;
  private playing = false;
  /** Einladung angenommen: gleich in das laufende Match des Leiters */
  private eager = false;
  /** Der Server hat Plätze reserviert: Match starten */
  onMatch: (c: OnlineConnection) => void = () => {};
  /** Der Leiter hat die Ranked-Suche gestartet: mit diesem Schein in die Warteschlange */
  onSearch: (ticket: string) => void = () => {};

  constructor() {
    super({ state: null, note: '', busy: false, invite: null });
  }

  /** Beim Start der Seite: Einladung aus der Adresse oder die Gruppe von vor dem Neuladen */
  boot() {
    const link = codeFromHash(location.hash);
    if (link) history.replaceState(null, '', location.pathname + location.search);
    const last = sessionStorage.getItem(KEY);
    this.set({ invite: link ?? (last && validCode(last) ? last : null) });
  }
  /** Einladung aus der Freundesliste von Steam */
  invited(raw: string) {
    const code = cleanCode(raw);
    if (validCode(code) && this.get().state?.code !== code) this.set({ invite: code });
  }
  /** Eine Einladung einlösen, sobald ein Konto da ist */
  async redeem() {
    const code = this.get().invite;
    if (!code || this.get().busy) return;
    const again = sessionStorage.getItem(KEY) === code;
    this.set({ invite: null });
    await this.join(code).catch((e: Error) => {
      sessionStorage.removeItem(KEY);
      if (!again) this.set({ note: e.message }); // eine alte, geschlossene Gruppe ist keine Meldung wert
    });
  }

  create = () => this.open(() => colyseus().create('group', {}));
  join(code: string) {
    const c = cleanCode(code);
    if (!validCode(c)) return Promise.reject(new Error('Der Code hat sechs Buchstaben oder Ziffern'));
    return this.open(() => colyseus().joinById(c, {}));
  }

  /** Einladung eines Freundes: in die Gruppe, und wenn der Leiter schon spielt, gleich hinterher */
  async accept(code: string) {
    if (this.get().state?.code !== cleanCode(code)) await this.join(code);
    this.eager = true;
    this.chase();
  }
  private chase() {
    const s = this.get().state;
    if (!this.eager || !s || this.playing) return;
    // Der Leiter lädt vielleicht noch; bis dahin bleibt die Absicht stehen
    if (s.follow && !s.members.find((m) => m.id === s.you)?.playing) {
      this.eager = false;
      this.follow();
    }
  }

  private async open(connect: () => Promise<Room>) {
    if (this.get().busy) return;
    this.set({ busy: true, note: '' });
    try {
      await this.leave();
      this.bind(await connect());
    } catch (e) {
      const m = (e as Error).message;
      throw new Error(/not found/.test(m) ? 'Diese Gruppe gibt es nicht (mehr) – stimmt der Code?' : m);
    } finally {
      this.set({ busy: false });
    }
  }

  private bind(room: Room) {
    this.room = room;
    room.reconnection.minUptime = 500;
    room.reconnection.maxRetries = 20;
    sessionStorage.setItem(KEY, room.roomId);
    let out = '';
    room.onMessage('group', (state: GroupState) => {
      this.set({ state });
      this.chase();
    });
    room.onMessage('note', (m: { text: string }) => this.set({ note: m.text }));
    room.onMessage('kicked', () => (out = 'Du wurdest aus der Gruppe entfernt'));
    room.onMessage('queue', (m: { ticket: string }) => this.onSearch(m.ticket));
    room.onMessage('match', async (m: { reservation: unknown }) => {
      try {
        this.onMatch(await online.reservation(m.reservation));
      } catch (e) {
        this.set({ note: `Beitritt fehlgeschlagen: ${(e as Error).message}` });
      }
    });
    room.onLeave((_code, reason) => {
      if (this.room !== room) return;
      this.room = null;
      sessionStorage.removeItem(KEY);
      this.set({ state: null, note: out || reason || 'Die Verbindung zur Gruppe ist abgebrochen' });
    });
    if (this.playing) room.send('busy', { b: true });
  }

  async leave() {
    const r = this.room;
    this.room = null;
    this.eager = false;
    sessionStorage.removeItem(KEY);
    this.set({ state: null, note: '' });
    await Promise.race([r?.leave(true).catch(() => {}), new Promise((ok) => setTimeout(ok, 1500))]);
  }

  /** Mehr als ein Mitglied: Matches startet der Leiter für alle */
  get together() {
    return (this.get().state?.members.length ?? 0) > 1;
  }
  get leading() {
    const s = this.get().state;
    return !!s && s.leader === s.you;
  }
  /** Läuft ein Spiel ohne Server (Training, gegen Bots)? Dann wartet die Gruppe. */
  setPlaying(b: boolean) {
    if (b === this.playing) return;
    this.playing = b;
    this.room?.send('busy', { b });
  }
  private act(type: string, msg?: unknown) {
    this.set({ note: '' });
    this.room?.send(type, msg);
  }
  searchRanked = () => this.act('ranked');
  stopSearch = () => this.act('stop');
  startOpen = (mode: AnyMode, mapId?: string, o: PlayWish = {}) => this.act('open', { mode, mapId, ...o });
  /** Zum laufenden Match des Leiters dazustoßen */
  follow = () => this.act('follow');
  /** Die Gruppe auf den Server holen, dem der Leiter gerade beigetreten ist */
  bring = () => this.together && this.leading && this.act('bring');
  kick = (id: number) => this.act('kick', { id });
  promote = (id: number) => this.act('promote', { id });
}

export const group = new GroupClient();
