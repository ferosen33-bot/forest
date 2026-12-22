import { describe, expect, it } from 'vitest';
import { WEAPON_BY_ID, type ActionInfo } from '@strike/shared';
import { ACTIONS, ActionTrack, HOLD } from '../src/game/render/actions';

const NONE: ActionInfo = { pin: 0, thrown: 0, melee: 0 };
const DT = 1 / 60;
/** Ablauf abspielen; liefert die Haltung nach jedem Bild */
function play(t: ActionTrack, sec: number, a: (time: number) => Partial<ActionInfo>) {
  const out: { x: number; y: number; z: number; leftW: number; open: number; dip: number }[] = [];
  for (let i = 0; i < Math.round(sec / DT); i++) {
    t.input({ ...NONE, ...a(i * DT) });
    const p = t.update(DT);
    out.push({ x: p.off.x, y: p.off.y, z: p.off.z, leftW: p.leftW, open: p.open, dip: p.dip });
  }
  return out;
}
const atRest = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - HOLD.x, p.y - HOLD.y, p.z - HOLD.z) < 1e-6;
const swing = (t: number) => t < 0.18;

describe('Wurf- und Messerbewegungen der Figuren', () => {
  it('ausholen, halten, werfen, zurück in die Grundhaltung', () => {
    const t = new ActionTrack();
    const cook = play(t, 1.5, () => ({ pin: 1 }));
    const held = cook.at(-1)!;
    expect(t.playing).toBe('cook');
    expect(held.y).toBeGreaterThan(0.2);
    expect(held.z).toBeGreaterThan(0);
    expect(held).toEqual(cook[40]); // gehalten, solange der Stift gezogen ist
    const thr = play(t, 0.45, () => ({ thrown: 1 }));
    expect(Math.min(...thr.slice(0, 12).map((p) => p.z))).toBeLessThan(-0.5);
    expect(Math.max(...thr.map((p) => p.open))).toBeGreaterThan(0.95);
    const end = play(t, 0.6, () => ({}));
    expect(Math.max(...end.map((p) => p.dip))).toBeGreaterThan(0.9); // nächste Waffe wird hochgenommen
    expect(end.at(-1)!.dip).toBe(0);
    expect(atRest(end.at(-1)!)).toBe(true);
    expect(t.playing).toBeNull();
  });

  it('Unterhandwurf holt nach unten aus', () => {
    const t = new ActionTrack();
    expect(play(t, 0.5, () => ({ pin: 2 })).at(-1)!.y).toBeLessThan(-0.3);
    expect(t.playing).toBe('cookLob');
    play(t, 0.05, () => ({ thrown: 2 }));
    expect(t.playing).toBe('lob');
  });

  it('jeder Hieb ist einzeln zu sehen, Schnitte wechseln die Seite', () => {
    const t = new ActionTrack();
    const names: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      play(t, 0.1, () => ({ melee: 1 }));
      names.push(t.playing);
      play(t, 0.35, () => ({}));
    }
    expect(names).toEqual(['slashR', 'slashL', 'slashR', 'slashL']);
    play(t, 0.3, (s) => ({ melee: swing(s) ? 2 : 0 }));
    expect(t.playing).toBe('stab');
  });

  it('Ablauf dauert nicht länger als der Abstand zum nächsten Angriff', () => {
    const len = (n: keyof typeof ACTIONS) => ACTIONS[n].at(-1)![0];
    const knife = WEAPON_BY_ID.knife.fireInterval;
    expect(len('slashR')).toBeLessThanOrEqual(knife);
    expect(len('slashL')).toBeLessThanOrEqual(knife);
    expect(len('stab')).toBeLessThanOrEqual(1);
  });

  it('keine Sprünge: auch beim Abbrechen läuft die Hand stetig weiter', () => {
    const t = new ActionTrack();
    const all = [
      ...play(t, 0.15, () => ({ pin: 1 })), // sofort losgelassen
      ...play(t, 0.45, () => ({ thrown: 1 })),
      ...play(t, 0.1, () => ({})),
      ...play(t, 0.2, () => ({ pin: 1 })),
      ...play(t, 0.3, () => ({})), // Waffe gewechselt statt geworfen
      ...play(t, 0.1, () => ({ melee: 1 })),
      ...play(t, 0.05, () => ({})),
      ...play(t, 0.9, (s) => ({ melee: swing(s) ? 2 : 0 })),
    ];
    let max = 0;
    for (let i = 1; i < all.length; i++) max = Math.max(max, Math.hypot(all[i].x - all[i - 1].x, all[i].y - all[i - 1].y, all[i].z - all[i - 1].z));
    expect(max).toBeLessThan(0.2); // 12 m/s bei 60 Bildern
    expect(atRest(all.at(-1)!)).toBe(true);
    for (const p of all) expect(p.leftW).toBeGreaterThanOrEqual(0);
  });
});
