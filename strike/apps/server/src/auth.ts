import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Store, User } from './store';
import { badName, staffName } from './wordfilter';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const SESSION_TTL = 60 * 60 * 24 * 30; // 30 Tage
export const GUEST_TTL = 60 * 60 * 24 * 2;

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, 32);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [algo, s, k] = stored.split('$');
  if (algo !== 'scrypt' || !s || !k) return false;
  const expected = Buffer.from(k, 'base64');
  const key = await scrypt(pw, Buffer.from(s, 'base64'), expected.length);
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** Tokens werden nur gehasht gespeichert – ein DB-Leak gibt keine gültigen Sitzungen preis. */
export const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');

const NAME_RE = /^[A-Za-z0-9_\-.äöüÄÖÜß]{3,16}$/;

export function validateName(name: unknown): string | null {
  if (typeof name !== 'string') return 'Name fehlt';
  const n = name.trim();
  if (!NAME_RE.test(n)) return 'Name: 3–16 Zeichen (Buchstaben, Ziffern, _ - .)';
  // Bots tragen das Präfix „BOT“ – Menschen dürfen sich nicht als Bot (oder umgekehrt) ausgeben.
  if (/^bot[\s_\-.]?/i.test(n)) return 'Namen mit „BOT“-Präfix sind Bots vorbehalten';
  if (badName(n)) return 'Dieser Name ist nicht erlaubt';
  if (staffName(n)) return 'Dieser Name ist dem Betreiber vorbehalten';
  return null;
}

export function validatePassword(pw: unknown): string | null {
  if (typeof pw !== 'string') return 'Passwort fehlt';
  if (pw.length < 8) return 'Passwort: mindestens 8 Zeichen';
  if (pw.length > 128) return 'Passwort zu lang';
  return null;
}

/** Zeichen ohne Verwechslungsgefahr (kein I, L, O, U); 20 Stück ergeben 100 Bit und lassen sich nicht erraten */
const CODE_CHARS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const RECOVERY_LEN = 20;

/** Wiederherstellungscode, z. B. „7KQ2M-…“ (4 × 5 Zeichen). Er wird nur einmal angezeigt und nur als Hash gespeichert. */
export function newRecoveryCode(): string {
  const c = [...randomBytes(RECOVERY_LEN)].map((b) => CODE_CHARS[b & 31]).join('');
  return c.match(/.{5}/g)!.join('-');
}

/** Tippvarianten zulassen: Kleinbuchstaben, Leerzeichen, fehlende Striche, O statt 0, I/L statt 1 */
export function normalizeCode(code: unknown): string {
  if (typeof code !== 'string' || code.length > 100) return '';
  const c = code.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return c.length === RECOVERY_LEN ? c : '';
}
/** Der Code hat 100 Bit Zufall, ein einfacher Hash genügt (anders als bei selbst gewählten Passwörtern) */
export const recoveryHash = (code: string) => createHash('sha256').update('recovery:' + normalizeCode(code)).digest('hex');

export interface PublicUser {
  id: string;
  name: string;
  guest: boolean;
  /** Konto über Steam: hat kein Passwort */
  steam?: true;
}

export const publicUser = (u: User): PublicUser => ({ id: u.id, name: u.name, guest: u.guest, ...(u.steamId && { steam: true as const }) });

/** Steam-Namen dürfen alles enthalten: auf erlaubte Zeichen kürzen, sonst „Spieler“ */
export function steamName(raw: unknown): string {
  const n = typeof raw === 'string' ? raw.normalize('NFKC').replace(/\s+/g, '_').replace(/[^A-Za-z0-9_\-.äöüÄÖÜß]/g, '').replace(/^[_\-.]+|[_\-.]+$/g, '').slice(0, 16) : '';
  return validateName(n) ? 'Spieler' : n;
}

export class Auth {
  constructor(private store: Store) {}

  async register(name: unknown, pw: unknown) {
    const ne = validateName(name);
    if (ne) throw new HttpError(400, ne);
    const pe = validatePassword(pw);
    if (pe) throw new HttpError(400, pe);
    const n = (name as string).trim();
    if (await this.store.userByName(n)) throw new HttpError(409, 'Name bereits vergeben');
    const recovery = newRecoveryCode();
    const u = await this.store.createUser(n, await hashPassword(pw as string), false, recoveryHash(recovery));
    return { ...(await this.issue(u, SESSION_TTL)), recovery };
  }

  async login(name: unknown, pw: unknown) {
    if (typeof name !== 'string' || typeof pw !== 'string') throw new HttpError(400, 'Name und Passwort erforderlich');
    // Hat der Betreiber den Namen geändert, gilt für die Anmeldung auch noch der alte
    for (const u of [await this.store.userByName(name.trim()), await this.store.userByFormerName(name.trim())])
      if (u?.passHash && (await verifyPassword(pw, u.passHash))) return this.issue(u, SESSION_TTL);
    // gleiche Fehlermeldung für unbekannten Namen und falsches Passwort
    throw new HttpError(401, 'Name oder Passwort falsch');
  }

  async guest(name: unknown) {
    let base = typeof name === 'string' && name.trim() ? name.trim() : 'Gast';
    if (validateName(base)) base = 'Gast';
    for (let i = 0; i < 20; i++) {
      const n = `${base.slice(0, 11)}#${Math.floor(1000 + Math.random() * 9000)}`;
      if (await this.store.userByName(n)) continue;
      const u = await this.store.createUser(n, null, true);
      return this.issue(u, GUEST_TTL);
    }
    throw new HttpError(503, 'Kein freier Gastname gefunden');
  }

  /** Anmeldung über Steam (die ID ist geprüft): vorhandenes Konto oder ein neues mit dem Steam-Namen */
  async steam(steamId: string, name: unknown) {
    const base = steamName(name);
    for (let i = 0; i < 20; i++) {
      const known = await this.store.userBySteam(steamId);
      if (known) return this.issue(known, SESSION_TTL);
      const n = i === 0 && base !== 'Spieler' ? base : `${base.slice(0, 11)}-${Math.floor(1000 + Math.random() * 9000)}`;
      if (await this.store.userByName(n)) continue;
      // Zwei Anmeldungen zugleich: Die zweite scheitert hier und findet beim nächsten Durchgang das Konto der ersten
      const u = await this.store.createUser(n, null, false, null, steamId).catch(() => null);
      if (u) return this.issue(u, SESSION_TTL);
    }
    throw new HttpError(503, 'Kein freier Name gefunden');
  }

  /** Passwort vergessen: neues Passwort mit dem Wiederherstellungscode. Der Code gilt nur einmal, danach gibt es einen neuen. */
  async recover(name: unknown, code: unknown, pw: unknown) {
    const pe = validatePassword(pw);
    if (pe) throw new HttpError(400, pe);
    const c = normalizeCode(code);
    const u = typeof name === 'string' ? await this.store.userByName(name.trim()) : null;
    // gleiche Fehlermeldung für unbekannten Namen und falschen Code
    if (!u?.recoveryHash || !c || !timingSafeEqual(Buffer.from(recoveryHash(c)), Buffer.from(u.recoveryHash))) throw new HttpError(401, 'Name oder Wiederherstellungscode falsch');
    const recovery = newRecoveryCode();
    await this.store.setRecovery(u.id, recoveryHash(recovery));
    await this.store.setPassword(u.id, await hashPassword(pw as string));
    await this.store.deleteSessions(u.id); // wer das alte Passwort kannte, ist damit draußen
    return { ...(await this.issue(u, SESSION_TTL)), recovery };
  }

  /** Passwort noch einmal prüfen, bevor am Konto etwas Wichtiges geändert wird */
  private async confirm(u: User, pw: unknown) {
    if (!u.passHash) throw new HttpError(400, u.steamId ? 'Dieses Konto läuft über Steam und hat kein Passwort' : 'Gastkonten haben kein Passwort');
    if (typeof pw !== 'string' || !(await verifyPassword(pw, u.passHash))) throw new HttpError(403, 'Passwort falsch');
  }

  /** Alle anderen Geräte werden abgemeldet */
  async changePassword(u: User, token: string, old: unknown, pw: unknown) {
    await this.confirm(u, old);
    const pe = validatePassword(pw);
    if (pe) throw new HttpError(400, pe);
    await this.store.setPassword(u.id, await hashPassword(pw as string));
    await this.store.deleteSessions(u.id, tokenHash(token));
  }

  /** Neuer Wiederherstellungscode, der alte gilt dann nicht mehr */
  async renewRecovery(u: User, pw: unknown) {
    await this.confirm(u, pw);
    return this.issueRecovery(u);
  }
  /** Ohne Passwortprüfung: nur für den Betreiber (Prüf-Oberfläche) */
  async issueRecovery(u: User) {
    const recovery = newRecoveryCode();
    await this.store.setRecovery(u.id, recoveryHash(recovery));
    return { recovery };
  }

  /** Konto endgültig löschen; Gäste brauchen kein Passwort (sie haben keins), bei Steam zählt ein frischer Schein (`steamId`) */
  async deleteAccount(u: User, pw: unknown, steamId?: string) {
    if (u.steamId ? steamId !== u.steamId : !u.guest) await this.confirm(u, pw);
    await this.store.deleteUser(u.id);
  }

  async logout(token: string) {
    await this.store.deleteSession(tokenHash(token));
  }

  async userFromToken(token: unknown): Promise<User | null> {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    return this.store.sessionUser(tokenHash(token));
  }

  private async issue(u: User, ttl: number) {
    const token = newToken();
    await this.store.createSession(tokenHash(token), u.id, ttl);
    return { token, user: publicUser(u) };
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Einfaches Token-Bucket-Rate-Limit pro Schlüssel (z. B. IP). */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; at: number }>();
  constructor(
    private capacity: number,
    private perSecond: number,
  ) {}
  take(key: string, cost = 1, now = Date.now()): boolean {
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, at: now };
      this.buckets.set(key, b);
    }
    b.tokens = Math.min(this.capacity, b.tokens + ((now - b.at) / 1000) * this.perSecond);
    b.at = now;
    if (b.tokens < cost) return false;
    b.tokens -= cost;
    return true;
  }
  /** Schlüssel (IP-Adressen) vergessen, die seit 10 Minuten nichts mehr angefragt haben – läuft jede Minute (app.ts) */
  prune(now = Date.now()) {
    for (const [k, b] of this.buckets) if (now - b.at > 600_000) this.buckets.delete(k);
  }
}
