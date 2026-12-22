import { beforeEach, describe, expect, it } from 'vitest';
import { anglesFromDir, BTN, clickAim, newGunState, giveWeapon, sanitizeCmd, selectBest, Simulation, stepWeapon, TICK_DT, trailPoint, WEAPON_BY_ID, type SimEvent, type SimPlayer, type UserCmd } from '../src';
import { arm, cmd, resetSeqs } from './simhelpers';

/**
 * Spieler mit perfektem Zielen: Er klickt, wenn das Fadenkreuz auf einem Punkt des gerade gezeigten Kopfs steht. Beide laufen
 * seitwärts. Bildfolge, Interpolation und Zeitpunkt der Tick-Verarbeitung wie im Client (Game.ts). Ergebnis: Anteil der Kopftreffer
 * und mittlerer Abstand (cm) zwischen der ausgewerteten Schusslinie und dem angezielten Punkt.
 */
function measure(fps: number, withClick: boolean, shots = 120) {
  resetSeqs();
  const sim = new Simulation({ mode: 'deathmatch', mapId: 'dustfront', seed: 5, skipWarmup: true });
  const a = sim.addPlayer({ name: 'A', userId: 'a', team: 1 });
  const v = sim.addPlayer({ name: 'V', userId: 'v', team: 2 });
  const spread = WEAPON_BY_ID.ak.spread;
  WEAPON_BY_ID.ak.spread = { ...spread, stand: 0, crouch: 0, move: 0, air: 0 };
  try {
    for (let i = 0; i < 64 * 20 && !sim.mode.canMove(a); i++) sim.step();
    const site = sim.map.spawns[1][0];
    for (const p of [a, v]) p.move.pos = { ...site.pos };
    // freie Bahn: Ziel 9 m vor dem Einstiegspunkt, quer zur Laufrichtung
    const f = { x: -Math.sin(site.yaw), z: -Math.cos(site.yaw) };
    v.move.pos = { x: site.pos.x + f.x * 9, y: site.pos.y, z: site.pos.z + f.z * 9 };
    const eyes = [sim.eyePos(a), sim.eyePos(a)];
    let rnd = 1;
    const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
    const side = (p: SimPlayer, i: number, len: number) => (Math.floor(i / len) % 2 ? BTN.LEFT : BTN.RIGHT) * (p.alive ? 1 : 0);
    let miss = 0,
      heads = 0,
      done = 0;
    const frame = 64 / fps;
    const base = sim.tick;
    let tick = 0; // zuletzt verarbeiteter Client-Tick
    let nextShot = 40;
    let pending: { back: number; view: number; yaw: number; pitch: number; off: number } | null = null;
    for (let k = 1; done < shots; k++) {
      const now = k * frame + (rand() - 0.5) * frame * 0.2;
      while (tick + 1 <= now) {
        tick++;
        for (const p of [a, v]) {
          p.hp = 100000;
          p.protectUntil = 0;
        }
        arm(a);
        const b = side(a, tick, 31);
        const c = cmd(sim, a, b, site.yaw, 0, base + now - 5);
        const shot = pending;
        if (shot) {
          c.buttons |= BTN.ATTACK;
          c.yaw = shot.yaw;
          c.pitch = shot.pitch;
          if (withClick) {
            c.click = [shot.back, shot.yaw, shot.pitch];
            c.viewTick = shot.view;
          }
          pending = null;
        }
        sim.queueCmd(a.id, c);
        sim.queueCmd(v.id, cmd(sim, v, side(v, tick, 43), site.yaw + Math.PI, 0));
        const hp = v.hp;
        sim.step();
        eyes.push(sim.eyePos(a));
        if (shot) {
          done++;
          if (hp - v.hp >= 100) heads++;
          const ev = sim.takeEvents().find((x) => x.e === 'shot') as Extract<SimEvent, { e: 'shot' }>;
          // Abstand quer zur Schussrichtung zwischen Linie und angezieltem Punkt am (vom Server zurückgespulten) Ziel
          const at = sim.poseAt(v.id, c.viewTick)!;
          const aim = [at.x + shot.off * f.z - ev.o[0], at.z - shot.off * f.x - ev.o[2]];
          const dir = [-Math.sin(shot.yaw), -Math.cos(shot.yaw)];
          miss += Math.abs(aim[0] * dir[1] - aim[1] * dir[0]);
        }
      }
      // Bild: eigene Position zwischen den letzten beiden Ticks, Gegner im Rückstand; danach fällt der Klick
      if (k * frame > nextShot && !pending) {
        nextShot = k * frame + 23 + rand() * 9;
        const alpha = now - tick;
        const e = trailPoint(eyes[eyes.length - 1], eyes[eyes.length - 2], eyes[eyes.length - 3], 1 - alpha);
        const t = sim.poseAt(v.id, base + now - 5)!;
        const off = (rand() * 2 - 1) * 0.12; // irgendwo im Kopf (Radius 13,5 cm)
        const d = { x: t.x + off * f.z - e.x, y: t.y + 1.66 - e.y, z: t.z - off * f.x - e.z };
        pending = { off, back: 2 - alpha, view: base + now - 5, ...anglesFromDir(d) };
      }
    }
    return { heads: heads / done, miss: (miss / done) * 100 };
  } finally {
    WEAPON_BY_ID.ak.spread = spread;
  }
}

describe('Schüsse zwischen den Ticks', () => {
  beforeEach(resetSeqs);

  it('trifft genau das Bild, das beim Klick zu sehen war', () => {
    for (const fps of [60, 144]) {
      const before = measure(fps, false),
        after = measure(fps, true);
      if (process.env.SUBTICK_LOG) console.log(fps, 'Bilder/s: vorher', before, 'nachher', after);
      expect(after.heads, `${fps} Bilder/s`).toBeGreaterThan(0.97);
      expect(after.miss).toBeLessThan(1.5);
      expect(before.miss).toBeGreaterThan(after.miss * 2);
    }
  });

  it('hält bei Dauerfeuer die angegebene Feuerrate ein, ohne einzelne Schüsse vorzuziehen', () => {
    for (const id of ['wasp', 'mako', 'ak', 'm4', 'falcon']) {
      const def = WEAPON_BY_ID[id];
      const g = newGunState();
      giveWeapon(g, id);
      selectBest(g);
      g.time = 10;
      const at: number[] = [];
      for (let i = 1; at.length < def.magSize; i++) {
        const c: UserCmd = { seq: i, buttons: BTN.ATTACK, yaw: 0, pitch: 0, viewTick: 0, sw: 0 };
        if (stepWeapon(g, c, TICK_DT, { speed: 0, maxSpeed: 5, onGround: true, duck: 0 }, 1).shots.length) at.push(g.time);
      }
      const rate = (at[at.length - 1] - at[0]) / (at.length - 1);
      expect(Math.abs(rate - def.fireInterval), id).toBeLessThan(TICK_DT / (at.length - 1) + 1e-6);
      for (let i = 1; i < at.length; i++) expect(at[i] - at[0]).toBeGreaterThan(i * def.fireInterval - 1e-6);
    }
  });

  it('verwirft unsichtbares Zielen: Der Klick muss auf dem Weg der Maus liegen', () => {
    const c: UserCmd = { seq: 1, buttons: BTN.ATTACK, yaw: 0.1, pitch: 0, viewTick: 0, sw: 0 };
    expect(clickAim({ ...c, click: [1.5, 0.05, 0] }, 0, 0).yaw).toBe(0.05);
    // auch über den Nulldurchgang
    expect(clickAim({ ...c, click: [1.5, 6.25, 0] }, 6.2, 0).yaw).toBe(6.25);
    for (const bad of [0.5, 3, -0.4]) expect(clickAim({ ...c, click: [1.5, bad, 0] }, 0, 0).yaw).toBe(0.1);
    expect(clickAim({ ...c, click: [1.5, 0.05, 0.4] }, 0, 0).pitch).toBe(0);
  });

  it('begrenzt und prüft die Angaben aus dem Netz', () => {
    const raw = { seq: 1, buttons: BTN.ATTACK, yaw: 0, pitch: 0, viewTick: 5, sw: 0 };
    expect(sanitizeCmd({ ...raw, click: [9, -1, 7] })!.click).toEqual([2, Math.PI * 2 - 1, (89 * Math.PI) / 180]);
    for (const bad of [null, [], [1, 2], [1, NaN, 0], ['1', 0, 0], { 0: 1 }, [1, 2, 3, 4]]) expect(sanitizeCmd({ ...raw, click: bad })!.click).toBeUndefined();
    // kein Brücken über Einstieg oder Teleport
    const now = { x: 50, y: 0, z: 0 },
      old = { x: 0, y: 0, z: 0 };
    expect(trailPoint(now, old, old, 1.5)).toEqual(now);
  });
});
