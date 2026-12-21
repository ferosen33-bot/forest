import { describe, expect, it } from 'vitest';
import { Tutorial, TUTORIAL_STEPS, type TutorialSample } from '../src/game/tutorial';

const base: TutorialSample = { t: 0, yaw: 0, pitch: 0, x: 0, z: 0, onGround: true, duck: 0, speed: 0, reloading: false, buyOpen: false, weapons: ['usp'], grenades: 0, walking: false };

/** Führt einen Spieler mit kleinen Zeitschritten durch Zustände */
function drive(tu: Tutorial) {
  let s = { ...base };
  return (patch: Partial<TutorialSample>, dt = 1 / 64) => {
    s = { ...s, ...patch, t: s.t + dt };
    tu.sample(s);
    return s;
  };
}

describe('Grundkurs', () => {
  it('Schritte haben Titel und Hinweise mit den eingestellten Tasten', () => {
    const k = (a: string) => `<${a}>`;
    expect(TUTORIAL_STEPS.find((s) => s.id === 'jump')!.hint(k)).toContain('<jump>');
    expect(new Set(TUTORIAL_STEPS.map((s) => s.id)).size).toBe(TUTORIAL_STEPS.length);
  });

  it('Umsehen braucht eine volle Drehung – Hin-und-her um den Nullpunkt zählt als Strecke, Sprung über ±π nicht doppelt', () => {
    const tu = new Tutorial();
    const step = drive(tu);
    step({});
    for (let i = 1; i <= 60; i++) step({ yaw: (i * Math.PI) / 30 }); // 2π in 60 Schritten
    expect(tu.step!.id).toBe('move');
    // Winkelumbruch 2π → 0 darf nicht als Riesendrehung zählen
    const tu2 = new Tutorial();
    const s2 = drive(tu2);
    s2({ yaw: Math.PI * 2 - 0.01 });
    s2({ yaw: 0.01 });
    expect(tu2.step!.id).toBe('look');
    expect(tu2.state().progress).toBeLessThan(0.01);
  });

  it('kompletter Durchlauf mit echten Bedingungen', () => {
    const tu = new Tutorial();
    const step = drive(tu);
    step({});
    for (let i = 1; i <= 64; i++) step({ yaw: (i * Math.PI) / 30 });
    expect(tu.step!.id).toBe('move');
    for (let i = 1; i <= 40; i++) step({ x: i * 0.25, speed: 5 });
    expect(tu.step!.id).toBe('jump');
    step({ onGround: false });
    expect(tu.step!.id).toBe('crouch');
    step({ onGround: true, speed: 0 });
    for (let i = 0; i < 20; i++) step({ duck: 1 }); // 0,3 s reichen nicht
    expect(tu.step!.id).toBe('crouch');
    for (let i = 0; i < 30; i++) step({ duck: 1 });
    expect(tu.step!.id).toBe('walk');
    step({ duck: 0 });
    for (let i = 1; i <= 30; i++) step({ x: 10 + i * 0.2, speed: 2 }); // ohne Schleichtaste zählt nichts
    expect(tu.step!.id).toBe('walk');
    for (let i = 1; i <= 25; i++) step({ x: 16 + i * 0.2, speed: 2, walking: true });
    expect(tu.step!.id).toBe('shoot');

    let t = 10;
    for (let i = 0; i < 3; i++) tu.onTargetHit((t += 1), false);
    expect(tu.step!.id).toBe('stop');
    // Schuss im Laufen trifft → zählt nicht
    step({ speed: 5, walking: false }, 1);
    let now = 20;
    step({ t: now, speed: 5 } as Partial<TutorialSample>);
    tu.onShot(now, 5);
    tu.onTargetHit(now + 0.1, false);
    expect(tu.step!.id).toBe('stop');
    // Schuss ohne vorheriges Laufen → zählt nicht (es soll ums Abstoppen gehen)
    const tStill = now + 5;
    tu.onShot(tStill, 0);
    tu.onTargetHit(tStill + 0.1, false);
    expect(tu.step!.id).toBe('stop');
    // Laufen, abstoppen, im Stand treffen
    const s = step({ speed: 5 });
    tu.onShot(s.t + 0.3, 0.4);
    tu.onTargetHit(s.t + 0.4, false);
    expect(tu.step!.id).toBe('head');
    tu.onTargetHit(s.t + 1, false);
    expect(tu.step!.id).toBe('head');
    tu.onTargetHit(s.t + 2, true);
    expect(tu.step!.id).toBe('reload');
    step({ speed: 0, reloading: true });
    expect(tu.step!.id).toBe('buy');
    step({ reloading: false, weapons: ['usp', 'ak47'] }); // ohne Kaufmenü
    expect(tu.step!.id).toBe('buy');
    step({ buyOpen: true });
    step({ weapons: ['usp', 'm4'] });
    expect(tu.step!.id).toBe('nade');
    step({ buyOpen: false, grenades: 2 });
    expect(tu.done).toBe(false);
    step({ grenades: 1 });
    expect(tu.done).toBe(true);
    expect(tu.state()).toEqual({ index: TUTORIAL_STEPS.length, done: true, progress: 1 });
    // nach dem Ende passiert nichts mehr
    tu.onTargetHit(99, true);
    step({ grenades: 0 });
    expect(tu.index).toBe(TUTORIAL_STEPS.length);
  });

  it('Stoppen nutzt die Genauigkeitsgrenze der Waffe', () => {
    const tu = new Tutorial();
    tu.index = TUTORIAL_STEPS.findIndex((x) => x.id === 'stop');
    const step = drive(tu);
    const s = step({ speed: 5 });
    tu.onShot(s.t + 0.2, 1.6, 1.5); // knapp über der Grenze
    tu.onTargetHit(s.t + 0.25, false);
    expect(tu.step!.id).toBe('stop');
    tu.onShot(s.t + 0.3, 1.4, 1.5);
    tu.onTargetHit(s.t + 0.35, false);
    expect(tu.step!.id).toBe('head');
  });

  it('Treffer zählen nur im passenden Schritt', () => {
    const tu = new Tutorial();
    tu.onTargetHit(1, true);
    tu.onTargetHit(2, true);
    expect(tu.step!.id).toBe('look');
  });
});
