import { describe, expect, it } from 'vitest';
import { applyTagging, cloneMoveState, horizontalSpeed, hullHeight, MOVEMENT, TICK_DT } from '../src';
import { grounded, input, run, testWorld } from './helpers';

const world = testWorld();
const YAW_EAST = -Math.PI / 2; // Blick nach +x

describe('Movement', () => {
  it('beschleunigt reproduzierbar auf Laufgeschwindigkeit', () => {
    const s = grounded(world, 0, -30);
    run(world, s, input({ forward: 1, yaw: YAW_EAST }), 64);
    expect(horizontalSpeed(s)).toBeGreaterThan(MOVEMENT.runSpeed * 0.97);
    expect(horizontalSpeed(s)).toBeLessThanOrEqual(MOVEMENT.runSpeed + 1e-6);
  });

  it('Counter-Strafing stoppt in unter 120 ms auf „präzise“ Geschwindigkeit', () => {
    const s = grounded(world, 0, -30);
    run(world, s, input({ side: 1, yaw: 0 }), 64);
    let ticks = 0;
    while (horizontalSpeed(s) > MOVEMENT.runSpeed * 0.34 && ticks < 64) {
      run(world, s, input({ side: -1, yaw: 0 }), 1);
      ticks++;
    }
    expect(ticks * TICK_DT).toBeLessThan(0.12);
  });

  it('ist deterministisch (gleiche Eingaben ⇒ identisches Ergebnis)', () => {
    const a = grounded(world, -40, 0);
    const b = cloneMoveState(a);
    const seq = (i: number) => input({ forward: i % 50 < 30 ? 1 : 0, side: i % 20 < 10 ? 1 : -1, jump: i % 70 === 5, crouch: i % 90 > 80, yaw: i * 0.01 });
    run(world, a, seq, 400);
    run(world, b, seq, 400);
    expect(a).toEqual(b);
  });

  it('läuft nicht durch Wände (auch nicht mit hoher Geschwindigkeit)', () => {
    const s = grounded(world, 5, 0);
    s.vel.x = 40;
    run(world, s, input({ forward: 1, yaw: YAW_EAST }), 64);
    expect(s.pos.x).toBeLessThanOrEqual(10 - MOVEMENT.hullRadius + 1e-3);
  });

  it('Sprunghöhe ~0.9 m, Landung erkannt', () => {
    const s = grounded(world, 0, 10);
    let maxY = 0;
    let landed = 0;
    for (let i = 0; i < 80; i++) {
      const ev = run(world, s, input({ jump: i === 0 }), 1)[0];
      maxY = Math.max(maxY, s.pos.y);
      if (ev.landed) landed++;
    }
    expect(maxY).toBeGreaterThan(0.85);
    expect(maxY).toBeLessThan(1.0);
    expect(landed).toBe(1);
    expect(s.onGround).toBe(true);
  });

  it('Bunnyhop begrenzt: Absprung nie über 1,1 × Laufgeschwindigkeit, Dauersprünge werden niedriger', () => {
    const s = grounded(world, -50, -50);
    run(world, s, input({ forward: 1, yaw: -Math.PI * 0.75 }), 64);
    const jumpSpeeds: number[] = [];
    const heights: number[] = [];
    let y0 = 0,
      peakY = 0,
      peak = 0;
    for (let i = 0; i < 64 * 6; i++) {
      // Air-Strafing-Muster: Strafen + Mausbewegung in dieselbe Richtung, Springen bei jeder Landung
      const dir = Math.floor(i / 24) % 2 ? 1 : -1;
      const ev = run(world, s, input({ side: dir, jump: i % 2 === 0, yaw: -Math.PI * 0.75 + Math.sin(i / 24 * Math.PI) * 0.6 }), 1)[0];
      if (ev.jumped) {
        jumpSpeeds.push(horizontalSpeed(s));
        if (peakY) heights.push(peakY - y0);
        y0 = s.pos.y;
        peakY = s.pos.y;
      }
      peakY = Math.max(peakY, s.pos.y);
      peak = Math.max(peak, horizontalSpeed(s));
    }
    expect(jumpSpeeds.length).toBeGreaterThan(4);
    for (const v of jumpSpeeds) expect(v).toBeLessThanOrEqual(MOVEMENT.runSpeed * MOVEMENT.bhopCap + 1e-6);
    expect(peak).toBeLessThan(MOVEMENT.runSpeed * MOVEMENT.bhopCap + 1.5);
    // zweiter Sprung (direkt nach der Landung) niedriger als der erste
    expect(heights[1]).toBeLessThan(heights[0] - 0.05);
  });

  it('Air-Strafing: Strafen + Maus lenkt in der Luft ohne Tempoverlust, Vorwärtsdrücken allein kaum', () => {
    const turnIn = (strafe: boolean) => {
      const s = grounded(world, -50, -50);
      const yaw0 = -Math.PI * 0.75;
      run(world, s, input({ forward: 1, yaw: yaw0 }), 64);
      const v0 = { x: s.vel.x, z: s.vel.z };
      const sp0 = horizontalSpeed(s);
      run(world, s, input({ jump: true, yaw: yaw0 }), 1);
      let yaw = yaw0;
      for (let i = 0; i < 30 && !s.onGround; i++) {
        yaw -= 0.03; // Maus nach rechts
        run(world, s, input(strafe ? { side: 1, yaw } : { forward: 1, yaw }), 1);
      }
      const ang = Math.acos((v0.x * s.vel.x + v0.z * s.vel.z) / (Math.hypot(v0.x, v0.z) * horizontalSpeed(s)));
      return { deg: (ang * 180) / Math.PI, keep: horizontalSpeed(s) / sp0 };
    };
    const strafe = turnIn(true);
    const fwd = turnIn(false);
    expect(strafe.deg).toBeGreaterThan(25);
    expect(strafe.keep).toBeGreaterThan(0.95);
    expect(fwd.deg).toBeLessThan(strafe.deg / 2);
  });

  it('Landung ermüdet: kurz langsamer, danach wieder volle Geschwindigkeit', () => {
    const s = grounded(world, -50, -50);
    run(world, s, input({ forward: 1, yaw: -Math.PI * 0.75 }), 64);
    let landedAt = -1;
    let min = Infinity;
    for (let i = 0; i < 64 * 2; i++) {
      const ev = run(world, s, input({ forward: 1, jump: i === 0, yaw: -Math.PI * 0.75 }), 1)[0];
      if (ev.landed) landedAt = i;
      if (landedAt >= 0 && i - landedAt < 20) min = Math.min(min, horizontalSpeed(s));
    }
    expect(landedAt).toBeGreaterThan(0);
    expect(min).toBeLessThan(MOVEMENT.runSpeed * 0.9);
    expect(horizontalSpeed(s)).toBeGreaterThan(MOVEMENT.runSpeed * 0.97);
    expect(s.fatigue).toBe(0);
  });

  it('Treffer verlangsamen („Tagging“) und erholen sich wieder', () => {
    const s = grounded(world, -50, -50);
    run(world, s, input({ forward: 1, yaw: -Math.PI * 0.75 }), 64);
    applyTagging(s, 30);
    expect(s.velMod).toBeCloseTo(1 - 30 * MOVEMENT.tagPerDamage, 6);
    run(world, s, input({ forward: 1, yaw: -Math.PI * 0.75 }), 16);
    expect(horizontalSpeed(s)).toBeLessThan(MOVEMENT.runSpeed * 0.8);
    applyTagging(s, 500);
    expect(s.velMod).toBeGreaterThanOrEqual(MOVEMENT.tagMin);
    run(world, s, input({ forward: 1, yaw: -Math.PI * 0.75 }), 64 * 2);
    expect(s.velMod).toBe(1);
    expect(horizontalSpeed(s)).toBeGreaterThan(MOVEMENT.runSpeed * 0.97);
  });

  it('Duck-Spam macht das Ducken langsamer', () => {
    const duckTicks = (s: ReturnType<typeof grounded>) => {
      let n = 0;
      while (s.duck < 1 && n < 200) {
        run(world, s, input({ crouch: true }), 1);
        n++;
      }
      return n;
    };
    const a = grounded(world, -50, -50);
    const normal = duckTicks(a);
    const b = grounded(world, -50, -50);
    for (let k = 0; k < 4; k++) {
      run(world, b, input({ crouch: true }), 2);
      run(world, b, input({ crouch: false }), 2);
    }
    run(world, b, input({}), 10);
    const spam = duckTicks(b);
    expect(normal * TICK_DT).toBeLessThan(0.2);
    expect(spam).toBeGreaterThan(normal * 2);
  });

  it('steigt Treppen hoch und folgt ihnen wieder hinunter', () => {
    const s = grounded(world, -7, 17);
    run(world, s, input({ forward: 1, yaw: Math.PI }), 160); // Blick nach +z
    expect(s.pos.y).toBeCloseTo(1.2, 3);
    expect(s.pos.z).toBeGreaterThan(26);
    run(world, s, input({ forward: 1, yaw: 0 }), 200);
    expect(s.pos.y).toBeCloseTo(0, 3);
  });

  it('läuft eine Rampe hoch', () => {
    const s = grounded(world, 23, 17);
    for (let i = 0; i < 300 && s.pos.z < 31; i++) run(world, s, input({ forward: 1, yaw: Math.PI }), 1);
    expect(s.pos.y).toBeCloseTo(1.5, 2);
    expect(s.onGround).toBe(true);
  });

  it('Headroom: unter niedriger Decke bleibt man geduckt', () => {
    const s = grounded(world, -32, -5);
    run(world, s, input({ crouch: true }), 20);
    expect(s.duck).toBe(1);
    run(world, s, input({ crouch: true, forward: 1, yaw: YAW_EAST }), 160);
    expect(s.pos.x).toBeGreaterThan(-28);
    run(world, s, input({ crouch: false }), 20);
    // Aufrichten nur so weit, wie die Decke (1.5 m) es erlaubt
    expect(hullHeight(s.duck)).toBeLessThanOrEqual(1.5 + 1e-6);
    expect(s.duck).toBeGreaterThan(0.5);
    run(world, s, input({ crouch: false, forward: 1, yaw: YAW_EAST }), 200);
    run(world, s, input({}), 30);
    expect(s.duck).toBe(0);
  });
});
