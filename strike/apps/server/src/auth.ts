import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Store, User } from './store';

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
  return null;
}

export function validatePassword(pw: unknown): string | null {
  if (typeof pw !== 'string') return 'Passwort fehlt';
  if (pw.length < 8) return 'Passwort: mindestens 8 Zeichen';
  if (pw.length > 128) return 'Passwort zu lang';
  return null;
}

export interface PublicUser {
  id: string;
  name: string;
  guest: boolean;
}

export const publicUser = (u: User): PublicUser => ({ id: u.id, name: u.name, guest: u.guest });

export class Auth {
  constructor(private store: Store) {}

  async register(name: unknown, pw: unknown) {
    const ne = validateName(name);
    if (ne) throw new HttpError(400, ne);
    const pe = validatePassword(pw);
    if (pe) throw new HttpError(400, pe);
    const n = (name as string).trim();
    if (await this.store.userByName(n)) throw new HttpError(409, 'Name bereits vergeben');
    const u = await this.store.createUser(n, await hashPassword(pw as string), false);
    return this.issue(u, SESSION_TTL);
  }

  async login(name: unknown, pw: unknown) {
    if (typeof name !== 'string' || typeof pw !== 'string') throw new HttpError(400, 'Name und Passwort erforderlich');
    const u = await this.store.userByName(name.trim());
    // gleiche Fehlermeldung für unbekannten Namen und falsches Passwort
    if (!u || !u.passHash || !(await verifyPassword(pw, u.passHash))) throw new HttpError(401, 'Name oder Passwort falsch');
    return this.issue(u, SESSION_TTL);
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
    if (this.buckets.size > 50000) this.prune(now);
    return true;
  }
  private prune(now: number) {
    for (const [k, b] of this.buckets) if (now - b.at > 600_000) this.buckets.delete(k);
  }
}
