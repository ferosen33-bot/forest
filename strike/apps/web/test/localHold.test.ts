import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnHandlers, LocalConnection as Conn, LocalOptions } from '../src/net/connection';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
const { HOLD_AFTER, LocalConnection } = await import('../src/net/connection');

const nothing = () => {};
const open = (o: Partial<LocalOptions>) => {
  const c = new LocalConnection({ mode: 'casual', mapId: 'dustfront', bots: 5, botSkill: 0.5, team: 1, playerName: 'Du', ...o });
  c.setHandlers(new Proxy({}, { get: () => nothing }) as ConnHandlers);
  return c;
};
/** so viele Sekunden Bilder mit 60 Hz zeichnen */
const draw = (c: Conn, seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) c.pump(1 / 60);
};

describe('Match gegen Bots wartet, bis die Karte geladen ist', () => {
  beforeEach(() => store.clear());

  it('steht nach kurzem Anlauf still und beginnt mit voller Vorbereitungszeit', () => {
    const c = open({});
    draw(c, 60);
    expect(c.localSim.tick).toBe(HOLD_AFTER);
    const r = c.localSim.mode.roundInfo(null);
    expect(r).toMatchObject({ round: 1, phase: 'freeze' });
    expect(r.timeLeft).toBeGreaterThan(7);
    c.ready();
    draw(c, 2);
    // Nichts wird nachgeholt: zwei Sekunden Bild sind zwei Sekunden Match
    expect(c.localSim.tick - HOLD_AFTER).toBeGreaterThan(120);
    expect(c.localSim.tick - HOLD_AFTER).toBeLessThanOrEqual(129);
    c.ready();
    draw(c, 1);
    expect(c.localSim.tick - HOLD_AFTER).toBeGreaterThan(180);
  });

  it('gilt auch für Sperrstunde, Letzte Schicht und Zombie Escape, nicht für Insel und Leistungstest', () => {
    for (const o of [{ mode: 'curfew', mapId: 'neon' }, { mode: 'shift', mapId: 'blacktide' }, { mode: 'zombie', mapId: 'ze_outbreak' }] as const) {
      const c = open(o);
      draw(c, 2);
      expect(c.localSim.tick, o.mode).toBe(HOLD_AFTER);
    }
    for (const o of [{ mode: 'hub', mapId: 'hub', bots: 0 }, { benchmark: true }] as const) {
      const c = open(o);
      draw(c, 2);
      expect(c.localSim.tick).toBeGreaterThan(120);
    }
  });
});
