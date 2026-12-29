import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nightStats, type CurfewMode, type CurfewResult } from '@strike/shared';

describe('Sperrstunde: Buch der Nächte auf diesem Gerät', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  });
  /** wie beim Neuladen der Seite */
  const load = async () => {
    vi.resetModules();
    return { ...(await import('../src/night')), ...(await import('../src/career')), ...(await import('../src/net/connection')) };
  };
  const res: CurfewResult = { win: 0, night: 0, squads: [[300, 0, 1], [0, 0, 0], [0, 0, 0], [0, 0, 0]], players: [[7, 0, 300, 0, 1, [23, 18]]] };

  it('die ersten Aufträge bleiben nach dem Neuladen dieselben', async () => {
    const a = (await load()).nightBook.get();
    expect((await load()).nightBook.get()).toEqual(a);
  });

  it('Abrechnung bleibt gespeichert, je Stufe liegt genau eine Kistenmarke im Depot', async () => {
    const m = await load();
    const before = m.deviceCareer.bag().supply.tokens;
    const r = m.nightBook.settle(res, 7, nightStats());
    const book = m.nightBook.get();
    expect(r.tokens).toBe(r.after.level - r.before.level);
    expect(r.tokens).toBeGreaterThan(0);
    expect(m.deviceCareer.bag().supply.tokens).toBe(before + r.tokens);
    const n = await load();
    expect(n.nightBook.get()).toEqual(book);
    expect(n.nightBook.get()).toMatchObject({ nights: 1, wins: 1, best: 300 });
    expect(n.deviceCareer.bag().supply.tokens).toBe(before + r.tokens);
  });

  it('gesperrtes Werkzeug lässt sich nicht wählen', async () => {
    const { nightBook } = await load();
    nightBook.setTool(3);
    expect(nightBook.get().tool).not.toBe(3);
    nightBook.setTool(1);
    expect(nightBook.get().tool).toBe(1);
  });

  it('ein Match startet mit der angekündigten Nacht und dem gewählten Werkzeug, „Noch eine Nacht“ mit der nächsten', async () => {
    const { nightBook, LocalConnection } = await load();
    nightBook.setTool(1);
    const c = new LocalConnection({ mode: 'curfew', mapId: 'neon', bots: 0, botSkill: 0.5, team: 1, playerName: 'Du' });
    // die Module sind frisch geladen, darum über die Form statt über instanceof
    const mode = c.localSim.mode as CurfewMode & { night: number },
      you = [...c.localSim.players.values()].find((p) => !p.bot)!.id;
    expect(mode.night).toBe(0);
    expect(mode.loot(you)).toMatchObject({ tool: 1 });
    expect(c.nightTally()).toMatchObject({ crates: 0 });
    nightBook.settle(res, 7, nightStats());
    const next = c.again();
    expect((next.localSim.mode as typeof mode).night).toBe(nightBook.get().next);
    expect(nightBook.get().next).not.toBe(0);
    expect([...next.localSim.players.values()].filter((p) => p.bot)).toHaveLength(11);
  });
});
