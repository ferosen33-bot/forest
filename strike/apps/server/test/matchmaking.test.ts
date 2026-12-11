import { describe, expect, it } from 'vitest';
import { DEFAULT_MM, DodgeTracker, abandonPenaltySeconds, findMatches, makeTeams, windowFor, type QueueEntry } from '../src/matchmaking';
import { RateLimiter, hashPassword, validateName, verifyPassword } from '../src/auth';

const e = (id: string, mmr: number, joinedAt = 0, userId = id): QueueEntry => ({ id, userId, name: id, mmr, matches: 10, joinedAt });

describe('Matchmaking', () => {
  it('Fenster wächst mit der Wartezeit und ist gedeckelt', () => {
    const x = e('a', 1000, 0);
    expect(windowFor(x, 0, DEFAULT_MM)).toBe(DEFAULT_MM.baseWindow);
    expect(windowFor(x, 10_000, DEFAULT_MM)).toBe(DEFAULT_MM.baseWindow + 10 * DEFAULT_MM.widenPerSec);
    expect(windowFor(x, 10_000_000, DEFAULT_MM)).toBe(DEFAULT_MM.maxWindow);
  });

  it('matcht 10 Spieler mit ähnlichem MMR, aber nicht weit auseinanderliegende sofort', () => {
    const q = Array.from({ length: 10 }, (_, i) => e(`p${i}`, 1000 + i * 10));
    expect(findMatches(q, 0)).toHaveLength(1);
    const far = [...q.slice(0, 9), e('x', 2000)];
    expect(findMatches(far, 0)).toHaveLength(0);
    // nach langer Wartezeit wird das Fenster weit genug
    expect(findMatches(far, 200_000)).toHaveLength(0); // maxWindow 800 < 1000 Differenz: bleibt fair
    const mid = [...q.slice(0, 9), e('y', 1500)];
    expect(findMatches(mid, 0)).toHaveLength(0);
    expect(findMatches(mid, 60_000)).toHaveLength(1);
  });

  it('nimmt denselben Benutzer nie doppelt in ein Match', () => {
    const q = Array.from({ length: 10 }, (_, i) => e(`s${i}`, 1000, 0, i < 2 ? 'same' : `u${i}`));
    expect(findMatches(q, 0)).toHaveLength(0);
  });

  it('Teams sind nach MMR ausbalanciert', () => {
    const g = [2000, 1800, 1500, 1400, 1300, 1200, 1100, 1000, 900, 800].map((m, i) => e(`p${i}`, m));
    const p = makeTeams(g);
    expect(Object.values(p.teams).filter((t) => t === 1)).toHaveLength(5);
    expect(Math.abs(p.avg[0] - p.avg[1])).toBeLessThanOrEqual(20);
  });

  it('zwei getrennte Matches aus 20 Spielern unterschiedlicher Stärke', () => {
    const q = [...Array.from({ length: 10 }, (_, i) => e(`lo${i}`, 800 + i)), ...Array.from({ length: 10 }, (_, i) => e(`hi${i}`, 1800 + i))];
    const ms = findMatches(q, 0);
    expect(ms).toHaveLength(2);
    for (const m of ms) {
      const mmrs = m.entries.map((x) => x.mmr);
      expect(Math.max(...mmrs) - Math.min(...mmrs)).toBeLessThan(20);
    }
  });

  it('Dodge-Sperren eskalieren, Abbruchstrafen eskalieren', () => {
    const d = new DodgeTracker();
    expect(d.dodge('u', 0)).toBe(60);
    expect(d.dodge('u', 1000)).toBe(300);
    expect(d.until('u')).toBe(1000 + 300_000);
    expect(d.dodge('u', 200_000_000)).toBe(60); // nach 24 h zurückgesetzt
    expect(abandonPenaltySeconds(1)).toBeLessThan(abandonPenaltySeconds(2));
    expect(abandonPenaltySeconds(99)).toBe(7 * 86400);
  });
});

describe('Auth-Hilfen', () => {
  it('Passwort-Hash (scrypt) verifiziert nur das richtige Passwort', async () => {
    const h = await hashPassword('geheim123');
    expect(h.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('geheim123', h)).toBe(true);
    expect(await verifyPassword('falsch123', h)).toBe(false);
  });
  it('Namen: Länge, Zeichen, kein BOT-Präfix', () => {
    expect(validateName('Ab')).not.toBeNull();
    expect(validateName('BOT Hans')).not.toBeNull();
    expect(validateName('bot_x')).not.toBeNull();
    expect(validateName('<script>')).not.toBeNull();
    expect(validateName('Spieler_1')).toBeNull();
  });
  it('Rate-Limiter', () => {
    const r = new RateLimiter(3, 1);
    expect([r.take('a', 1, 0), r.take('a', 1, 0), r.take('a', 1, 0), r.take('a', 1, 0)]).toEqual([true, true, true, false]);
    expect(r.take('a', 1, 1500)).toBe(true);
  });
});
