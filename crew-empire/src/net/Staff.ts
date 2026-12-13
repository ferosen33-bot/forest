// Personal: Polizei und Sanitäter werden nur vom Admin vergeben. Spieler bewerben sich mit ein paar Fragen
// am Empfang im Revier bzw. Krankenhaus, der Admin nimmt an oder lehnt ab.
//  · Claude-Version: Daten im Plattform-Speicher (db). Admin = Besitzer des Artefakts.
//      apps/<id>   Bewerbung (der Bewerber schreibt seine eigene, nur er und der Admin lesen sie)
//      roles/<id>  vergebene Rolle (alle lesen, nur der Admin schreibt); roles/_admin nennt den Admin
//  · eigener Server: Server speichert in einer Datei, Admin meldet sich mit ADMIN_KEY an
//  · Einzelspieler: du bist dein eigener Admin (lokal gespeichert)

export type StaffJob = 'police' | 'medic';
export const STAFF_JOBS: readonly StaffJob[] = ['police', 'medic'];
export type AppStatus = 'open' | 'accepted' | 'rejected';

export interface Application { uid: string; name: string; job: StaffJob; answers: string[]; status: AppStatus; at: number }
export interface StaffRole { uid: string; name: string; job: StaffJob; at: number }

export const QUESTIONS: Record<StaffJob, string[]> = {
  police: [
    'Warum möchtest du zur Polizei von Solara Bay?',
    'Ein Spieler fährt dich absichtlich an und flieht. Wie gehst du vor?',
    'Wann darfst du jemandem Handschellen anlegen?',
    'Wie viel Zeit kannst du pro Woche im Dienst sein?',
  ],
  medic: [
    'Warum möchtest du Sanitäter werden?',
    'Zwei Bewusstlose, einer davon ist ein Gesuchter. Wen behandelst du zuerst – und warum?',
    'Ein Patient beleidigt dich während der Behandlung. Was tust du?',
    'Wie viel Zeit kannst du pro Woche im Dienst sein?',
  ],
};
export const JOB_TITLE: Record<StaffJob, string> = { police: 'Polizei', medic: 'Sanitäter' };
export const MAX_ANSWER = 300;

/** Antworten aus fremder Hand: Text ohne Steuerzeichen, begrenzte Länge, genau so viele wie Fragen */
export function cleanAnswers(job: StaffJob, raw: unknown): string[] {
  const arr = Array.isArray(raw) ? raw : [];
  return QUESTIONS[job].map((_, i) => (typeof arr[i] === 'string' ? (arr[i] as string).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, MAX_ANSWER) : ''));
}

const cleanName = (v: unknown) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20) : '') || 'Unbekannt';
const isJob = (v: unknown): v is StaffJob => v === 'police' || v === 'medic';

export function cleanApp(uid: string, d: Record<string, unknown> | undefined): Application | null {
  if (!d || !isJob(d.job)) return null;
  const status: AppStatus = d.status === 'accepted' || d.status === 'rejected' ? d.status : 'open';
  return { uid, name: cleanName(d.name), job: d.job, answers: cleanAnswers(d.job, d.answers), status, at: typeof d.at === 'number' ? d.at : 0 };
}

export function cleanRole(uid: string, d: Record<string, unknown> | undefined): StaffRole | null {
  if (!d || !isJob(d.job)) return null;
  return { uid, name: cleanName(d.name), job: d.job, at: typeof d.at === 'number' ? d.at : 0 };
}

/** Alle Antworten ausgefüllt (mindestens ein paar Wörter)? */
export function answersComplete(a: string[]): boolean {
  return a.length > 0 && a.every((s) => s.trim().length >= 3);
}

export interface Staff {
  readonly kind: 'cloud' | 'server' | 'local';
  /** eigene Kennung (für roles/apps; wird auch im Netz-Zustand als `u` mitgeschickt) */
  readonly uid: string;
  readonly admin: boolean;
  /** Kennung des Admins (für das Admin-Abzeichen bei anderen) */
  adminUid(): string | null;
  myRole(): StaffJob | null;
  myApp(): Application | null;
  /** vergebene Rollen aller Spieler (uid → Rolle) */
  roleOf(uid: string): StaffJob | null;
  staff(): StaffRole[];
  /** nur für den Admin */
  apps(): Application[];
  apply(job: StaffJob, name: string, answers: string[]): Promise<string | null>;
  decide(app: Application, ok: boolean): Promise<string | null>;
  /** Rolle ohne Bewerbung vergeben (Admin) */
  grant(uid: string, name: string, job: StaffJob): Promise<string | null>;
  revoke(uid: string): Promise<string | null>;
  /** eigene Raum-Kennung hinterlegen (damit andere prüfen können, dass `u` wirklich zu mir gehört) */
  bindPeer(peer: string): void;
  /** gehört die Konto-Kennung `uid` wirklich zum Spieler `peer`? null = wird noch geprüft */
  verify(uid: string, peer: string): boolean | null;
  onChange: (() => void) | null;
  /** Benachrichtigung an diesen Spieler (angenommen / abgelehnt / neue Bewerbung) */
  onNotice: ((text: string, kind: 'good' | 'bad' | 'info') => void) | null;
}

// ---------------------------------------------------------------- Einzelspieler

const LOCAL_KEY = 'crew-empire-staff';
const UID_KEY = 'crew-empire-uid';

export function localUid(): string {
  try {
    let id = localStorage.getItem(UID_KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,40}$/.test(id)) {
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      id = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(UID_KEY, id);
    }
    return id;
  } catch {
    return 'local-' + Math.floor(Math.random() * 1e9).toString(36);
  }
}

export class LocalStaff implements Staff {
  readonly kind = 'local';
  readonly admin = true;
  readonly uid = localUid();
  onChange: (() => void) | null = null;
  onNotice: ((text: string, kind: 'good' | 'bad' | 'info') => void) | null = null;
  private data: { apps: Record<string, Application>; roles: Record<string, StaffRole> } = { apps: {}, roles: {} };

  constructor() {
    try {
      const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '{}') as { apps?: Record<string, Record<string, unknown>>; roles?: Record<string, Record<string, unknown>> };
      for (const [k, v] of Object.entries(raw.apps ?? {})) { const a = cleanApp(k, v); if (a) this.data.apps[k] = a; }
      for (const [k, v] of Object.entries(raw.roles ?? {})) { const r = cleanRole(k, v); if (r) this.data.roles[k] = r; }
    } catch { /* neu anfangen */ }
  }

  private save(): void {
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(this.data)); } catch { /* egal */ }
    this.onChange?.();
  }

  adminUid(): string { return this.uid; }
  bindPeer(): void { /* allein */ }
  verify(): boolean { return true; }
  myRole(): StaffJob | null { return this.data.roles[this.uid]?.job ?? null; }
  myApp(): Application | null { return this.data.apps[this.uid] ?? null; }
  roleOf(uid: string): StaffJob | null { return this.data.roles[uid]?.job ?? null; }
  staff(): StaffRole[] { return Object.values(this.data.roles); }
  apps(): Application[] { return Object.values(this.data.apps).sort((a, b) => b.at - a.at); }

  async apply(job: StaffJob, name: string, answers: string[]): Promise<string | null> {
    this.data.apps[this.uid] = { uid: this.uid, name: cleanName(name), job, answers: cleanAnswers(job, answers), status: 'open', at: Date.now() };
    this.save();
    return null;
  }
  async decide(app: Application, ok: boolean): Promise<string | null> {
    this.data.apps[app.uid] = { ...app, status: ok ? 'accepted' : 'rejected' };
    if (ok) this.data.roles[app.uid] = { uid: app.uid, name: app.name, job: app.job, at: Date.now() };
    this.save();
    return null;
  }
  async grant(uid: string, name: string, job: StaffJob): Promise<string | null> {
    this.data.roles[uid] = { uid, name: cleanName(name), job, at: Date.now() };
    this.save();
    return null;
  }
  async revoke(uid: string): Promise<string | null> {
    delete this.data.roles[uid];
    this.save();
    return null;
  }
}

// ---------------------------------------------------------------- ohne Verwaltung

/** Raum ohne Zugriff auf den Speicher: niemand hat eine Rolle, Bewerben geht nicht */
export class NoStaff implements Staff {
  readonly kind = 'local';
  readonly admin = false;
  readonly uid = '';
  onChange: (() => void) | null = null;
  onNotice: ((text: string, kind: 'good' | 'bad' | 'info') => void) | null = null;
  adminUid(): null { return null; }
  bindPeer(): void { /* nichts */ }
  verify(): boolean { return false; }
  myRole(): null { return null; }
  myApp(): null { return null; }
  roleOf(): null { return null; }
  staff(): StaffRole[] { return []; }
  apps(): Application[] { return []; }
  async apply(): Promise<string> { return 'Bewerbungen sind gerade nicht erreichbar'; }
  async decide(): Promise<string> { return 'Nur der Admin'; }
  async grant(): Promise<string> { return 'Nur der Admin'; }
  async revoke(): Promise<string> { return 'Nur der Admin'; }
}

// ---------------------------------------------------------------- Claude-Version (db)

const UID_OK = /^[A-Za-z0-9_.:-]{1,64}$/;

interface Snap { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
interface QSnap { docs: Snap[]; metadata: { fromCache: boolean } }
interface DocRef { get(): Promise<Snap>; set(d: Record<string, unknown>): Promise<void>; delete(): Promise<void>; onSnapshot(next: (s: Snap) => void, err?: (e: unknown) => void): () => void }
interface Coll { onSnapshot(next: (s: QSnap) => void, err?: (e: unknown) => void): () => void }
interface DbApi { doc(p: string): DocRef; collection(p: string): Coll }
interface UserApi { id(): Promise<string | null>; isOwner(): Promise<boolean | null> }
type ClaudeGlobal = { use?: (n: string) => Promise<unknown> };

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((res) => {
    const t = setTimeout(() => res(null), ms);
    p.then((v) => { clearTimeout(t); res(v); }, () => { clearTimeout(t); res(null); });
  });
}

const errText = (e: unknown) => {
  const c = (e as { code?: string })?.code;
  return c === 'permission_denied' || c === 'not_granted' ? 'Keine Berechtigung (bist du angemeldet?)' : 'Speichern fehlgeschlagen – später nochmal versuchen';
};

export class CloudStaff implements Staff {
  readonly kind = 'cloud';
  onChange: (() => void) | null = null;
  onNotice: ((text: string, kind: 'good' | 'bad' | 'info') => void) | null = null;
  private roles = new Map<string, StaffRole>();
  private appList: Application[] = [];
  private mine: Application | null = null;
  private admUid: string | null = null;
  private firstApps = true;

  private constructor(private db: DbApi, readonly uid: string, readonly admin: boolean) {
    db.collection('roles').onSnapshot((q) => {
      const before = this.roles.get(uid)?.job ?? null;
      this.roles.clear();
      for (const d of q.docs) {
        if (d.id === '_admin') { const a = d.data()?.uid; this.admUid = typeof a === 'string' ? a : null; continue; }
        const r = cleanRole(d.id, d.data());
        if (r) this.roles.set(d.id, r);
      }
      const after = this.roles.get(uid)?.job ?? null;
      if (!q.metadata.fromCache && before !== after && !admin) {
        if (after) this.onNotice?.(`Du bist jetzt bei: ${JOB_TITLE[after]}. Dienst antreten über Handy → Dienst.`, 'good');
        else if (before) this.onNotice?.(`Deine Rolle (${JOB_TITLE[before]}) wurde vom Admin entzogen.`, 'bad');
      }
      this.onChange?.();
    }, () => { /* ohne Leserechte: keine Rollen */ });
    db.doc(`apps/${uid}`).onSnapshot((s) => {
      const prev = this.mine?.status;
      this.mine = s.exists ? cleanApp(uid, s.data()) : null;
      if (prev === 'open' && this.mine?.status === 'rejected') this.onNotice?.(`Deine Bewerbung (${JOB_TITLE[this.mine.job]}) wurde abgelehnt.`, 'bad');
      this.onChange?.();
    }, () => { /* egal */ });
    if (admin) {
      void db.doc('roles/_admin').set({ uid, at: Date.now() }).catch(() => { /* schon gesetzt / keine Rechte */ });
      db.collection('apps').onSnapshot((q) => {
        const list: Application[] = [];
        for (const d of q.docs) { const a = cleanApp(d.id, d.data()); if (a) list.push(a); }
        list.sort((a, b) => b.at - a.at);
        const openBefore = new Set(this.appList.filter((a) => a.status === 'open').map((a) => a.uid + a.at));
        const fresh = list.filter((a) => a.status === 'open' && !openBefore.has(a.uid + a.at));
        if (!this.firstApps && fresh.length) this.onNotice?.(`📝 Neue Bewerbung von ${fresh[0].name} (${JOB_TITLE[fresh[0].job]}) – Handy → Admin`, 'info');
        if (!q.metadata.fromCache) this.firstApps = false;
        this.appList = list;
        this.onChange?.();
      }, () => { /* egal */ });
    }
  }

  static async open(): Promise<CloudStaff | null> {
    const claude = (window as unknown as { claude?: ClaudeGlobal }).claude;
    if (!claude?.use) return null;
    const got = await withTimeout(Promise.all([claude.use('db'), claude.use('user')]), 10_000);
    if (!got) return null;
    const [db, user] = got as [DbApi | null, UserApi | null];
    if (!db || !user) return null;
    const uid = await withTimeout(user.id(), 10_000);
    if (!uid || !UID_OK.test(uid)) return null;
    const owner = (await withTimeout(user.isOwner(), 8000)) ?? false;
    return new CloudStaff(db, uid, owner === true);
  }

  adminUid(): string | null { return this.admUid; }

  // Im Raum ist der Zustand der anderen keine Autorität: jeder könnte sich eine fremde Kennung geben.
  // Darum schreibt jeder Spieler seine Raum-Kennung nach peers/<eigene uid> (nur er selbst darf das),
  // und wer eine Rolle beansprucht, wird dort gegengeprüft.
  private bound: string | null = null;
  private peerCache = new Map<string, { peer: string | null; at: number; loading: boolean }>();
  bindPeer(peer: string): void {
    if (peer === this.bound) return;
    this.bound = peer;
    void this.db.doc(`peers/${this.uid}`).set({ peer, at: Date.now() }).catch(() => { this.bound = null; });
  }
  verify(uid: string, peer: string): boolean | null {
    if (uid === this.uid) return peer === this.bound;
    if (!UID_OK.test(uid)) return false;
    const c = this.peerCache.get(uid);
    const now = Date.now();
    if (!c || (!c.loading && c.peer !== peer && now - c.at > 4000)) {
      const e = { peer: c?.peer ?? null, at: now, loading: true };
      this.peerCache.set(uid, e);
      void this.db.doc(`peers/${uid}`).get().then((snap) => {
        const d = snap.exists ? snap.data() : undefined;
        e.peer = typeof d?.peer === 'string' ? d.peer : null;
      }, () => { e.peer = null; }).finally(() => { e.at = Date.now(); e.loading = false; this.onChange?.(); });
    }
    const cur = this.peerCache.get(uid)!;
    if (cur.peer === peer) return true;
    return cur.loading ? null : false;
  }

  myRole(): StaffJob | null { return this.roles.get(this.uid)?.job ?? null; }
  myApp(): Application | null { return this.mine; }
  roleOf(uid: string): StaffJob | null { return this.roles.get(uid)?.job ?? null; }
  staff(): StaffRole[] { return [...this.roles.values()]; }
  apps(): Application[] { return this.appList; }

  async apply(job: StaffJob, name: string, answers: string[]): Promise<string | null> {
    try {
      await this.db.doc(`apps/${this.uid}`).set({ name: cleanName(name), job, answers: cleanAnswers(job, answers), status: 'open', at: Date.now() });
      return null;
    } catch (e) { return errText(e); }
  }
  async decide(app: Application, ok: boolean): Promise<string | null> {
    if (!this.admin) return 'Nur der Admin';
    try {
      if (ok) await this.db.doc(`roles/${app.uid}`).set({ name: app.name, job: app.job, at: Date.now() });
      await this.db.doc(`apps/${app.uid}`).set({ name: app.name, job: app.job, answers: app.answers, status: ok ? 'accepted' : 'rejected', at: app.at });
      return null;
    } catch (e) { return errText(e); }
  }
  async grant(uid: string, name: string, job: StaffJob): Promise<string | null> {
    if (!this.admin) return 'Nur der Admin';
    try { await this.db.doc(`roles/${uid}`).set({ name: cleanName(name), job, at: Date.now() }); return null; } catch (e) { return errText(e); }
  }
  async revoke(uid: string): Promise<string | null> {
    if (!this.admin) return 'Nur der Admin';
    try { await this.db.doc(`roles/${uid}`).delete(); return null; } catch (e) { return errText(e); }
  }
}

// ---------------------------------------------------------------- eigener Server

export interface ControlLink {
  send(msg: Record<string, unknown>): void;
  onControl: ((m: Record<string, unknown>) => void) | null;
  onOpen: (() => void) | null;
}

const ADMIN_KEY_STORE = 'crew-empire-admin-key';
export function adminKey(): string {
  const q = new URLSearchParams(location.search).get('admin');
  try {
    if (q) localStorage.setItem(ADMIN_KEY_STORE, q);
    return q ?? localStorage.getItem(ADMIN_KEY_STORE) ?? '';
  } catch { return q ?? ''; }
}
export function saveAdminKey(k: string): void {
  try { if (k) localStorage.setItem(ADMIN_KEY_STORE, k); else localStorage.removeItem(ADMIN_KEY_STORE); } catch { /* egal */ }
}

export class ServerStaff implements Staff {
  readonly kind = 'server';
  readonly uid = localUid();
  admin = false;
  onChange: (() => void) | null = null;
  onNotice: ((text: string, kind: 'good' | 'bad' | 'info') => void) | null = null;
  private roles = new Map<string, StaffRole>();
  private appList: Application[] = [];
  private mine: Application | null = null;
  private admUid: string | null = null;
  private waiting = new Map<number, (err: string | null) => void>();
  private seq = 1;

  constructor(private link: ControlLink) {
    link.onOpen = () => link.send({ t: 'id', uid: this.uid, key: adminKey() });
    link.onControl = (m) => this.handle(m);
    link.onOpen();
  }

  private handle(m: Record<string, unknown>): void {
    if (m.t === 'staff') {
      const before = this.roles.get(this.uid)?.job ?? null;
      const prevApp = this.mine?.status;
      this.admin = m.admin === true;
      this.admUid = typeof m.adminUid === 'string' ? m.adminUid : null;
      this.roles.clear();
      for (const [k, v] of Object.entries((m.roles ?? {}) as Record<string, Record<string, unknown>>)) { const r = cleanRole(k, v); if (r) this.roles.set(k, r); }
      this.mine = m.my && typeof m.my === 'object' ? cleanApp(this.uid, m.my as Record<string, unknown>) : null;
      const list: Application[] = [];
      for (const [k, v] of Object.entries((m.apps ?? {}) as Record<string, Record<string, unknown>>)) { const a = cleanApp(k, v); if (a) list.push(a); }
      this.appList = list.sort((a, b) => b.at - a.at);
      const after = this.roles.get(this.uid)?.job ?? null;
      if (m.initial !== true) {
        if (after && after !== before) this.onNotice?.(`Du bist jetzt bei: ${JOB_TITLE[after]}. Dienst antreten über Handy → Dienst.`, 'good');
        else if (before && !after) this.onNotice?.(`Deine Rolle (${JOB_TITLE[before]}) wurde vom Admin entzogen.`, 'bad');
        if (prevApp === 'open' && this.mine?.status === 'rejected') this.onNotice?.(`Deine Bewerbung (${JOB_TITLE[this.mine.job]}) wurde abgelehnt.`, 'bad');
      }
      this.onChange?.();
    } else if (m.t === 'staffNew' && this.admin && typeof m.name === 'string' && isJob(m.job)) {
      this.onNotice?.(`📝 Neue Bewerbung von ${cleanName(m.name)} (${JOB_TITLE[m.job]}) – Handy → Admin`, 'info');
    } else if (m.t === 'ack' && typeof m.n === 'number') {
      const cb = this.waiting.get(m.n);
      this.waiting.delete(m.n);
      cb?.(typeof m.err === 'string' ? m.err : null);
    }
  }

  private call(msg: Record<string, unknown>): Promise<string | null> {
    const n = this.seq++;
    return new Promise((res) => {
      const t = setTimeout(() => { this.waiting.delete(n); res('Server antwortet nicht'); }, 8000);
      this.waiting.set(n, (e) => { clearTimeout(t); res(e); });
      this.link.send({ ...msg, n });
    });
  }

  adminUid(): string | null { return this.admUid; }
  bindPeer(): void { /* der Server setzt `u` selbst */ }
  verify(): boolean { return true; }
  myRole(): StaffJob | null { return this.roles.get(this.uid)?.job ?? null; }
  myApp(): Application | null { return this.mine; }
  roleOf(uid: string): StaffJob | null { return this.roles.get(uid)?.job ?? null; }
  staff(): StaffRole[] { return [...this.roles.values()]; }
  apps(): Application[] { return this.appList; }
  apply(job: StaffJob, name: string, answers: string[]): Promise<string | null> { return this.call({ t: 'apply', job, name: cleanName(name), answers: cleanAnswers(job, answers) }); }
  decide(app: Application, ok: boolean): Promise<string | null> { return this.call({ t: 'decide', uid: app.uid, ok }); }
  grant(uid: string, name: string, job: StaffJob): Promise<string | null> { return this.call({ t: 'grant', uid, name: cleanName(name), job }); }
  revoke(uid: string): Promise<string | null> { return this.call({ t: 'revoke', uid }); }
}
