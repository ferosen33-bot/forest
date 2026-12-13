import { describe, expect, it } from 'vitest';
import { answersComplete, cleanAnswers, cleanApp, cleanRole, MAX_ANSWER, NoStaff, QUESTIONS } from './Staff';
import { PROTO, sanitizeState } from './Protocol';

describe('Personal: Bewerbungen und Rollen', () => {
  it('Antworten: genau so viele wie Fragen, ohne Steuerzeichen, gekürzt', () => {
    const a = cleanAnswers('police', ['Weil ich\nhelfen will', 42, 'x'.repeat(999)]);
    expect(a).toHaveLength(QUESTIONS.police.length);
    expect(a[0]).toBe('Weil ich helfen will');
    expect(a[1]).toBe('');
    expect(a[2]).toHaveLength(MAX_ANSWER);
    expect(a[3]).toBe('');
    expect(cleanAnswers('medic', 'kaputt')).toEqual(['', '', '', '']);
  });

  it('vollständig nur, wenn jede Frage ein paar Zeichen hat', () => {
    expect(answersComplete(['Weil', 'Ruhe bewahren', 'Bei Gefahr', '10 h'])).toBe(true);
    expect(answersComplete(['Weil', '', 'Bei Gefahr', '10 h'])).toBe(false);
    expect(answersComplete(['Weil', 'ok', 'Bei Gefahr', '10 h'])).toBe(false);
    expect(answersComplete([])).toBe(false);
  });

  it('Bewerbungen aus fremder Hand: ungültiger Job wird verworfen, Status begrenzt', () => {
    expect(cleanApp('u1', { job: 'mafia', name: 'X' })).toBeNull();
    expect(cleanApp('u1', undefined)).toBeNull();
    const a = cleanApp('u1', { job: 'medic', name: '  Lea\u0007  ', answers: ['a'], status: 'hacked', at: 5 })!;
    expect(a.name).toBe('Lea');
    expect(a.status).toBe('open');
    expect(a.answers).toHaveLength(4);
    expect(cleanApp('u1', { job: 'police', status: 'accepted' })!.status).toBe('accepted');
    expect(cleanApp('u1', { job: 'police', name: '' })!.name).toBe('Unbekannt');
  });

  it('Rollen: nur Polizei und Sanitäter', () => {
    expect(cleanRole('u', { job: 'police', name: 'Ben', at: 1 })).toEqual({ uid: 'u', name: 'Ben', job: 'police', at: 1 });
    expect(cleanRole('u', { job: 'mech' })).toBeNull();
  });

  it('ohne Verwaltung hat niemand Rechte', async () => {
    const s = new NoStaff();
    expect(s.admin).toBe(false);
    expect(s.verify()).toBe(false);
    expect(await s.apply()).toBeTruthy();
    expect(await s.grant()).toBeTruthy();
  });

  it('Konto-Kennung im Netz-Zustand: nur harmlose Zeichen', () => {
    const base = { v: PROTO, n: 'A', o: {}, job: 'civ', t: 1, p: [0, 0, 0, 0, 0], ev: [] };
    expect(sanitizeState({ ...base, u: 'abc_DEF-12:3.4' })!.u).toBe('abc_DEF-12:3.4');
    expect(sanitizeState({ ...base, u: '../roles/x' })!.u).toBe('');
    expect(sanitizeState({ ...base, u: 7 })!.u).toBe('');
    expect(sanitizeState(base)!.u).toBe('');
  });
});
