import { describe, expect, it } from 'vitest';
import { cloneMoveState, horizontalSpeed, hullHeight, MOVEMENT, TICK_DT } from '../src';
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

  it('kein Bunnyhop-Geschwindigkeitsgewinn durch Dauersprung + Strafen', () => {
    const s = grounded(world, -50, -50);
    run(world, s, input({ forward: 1, yaw: -Math.PI * 0.75 }), 64);
    const base = horizontalSpeed(s);
    let peak = 0;
    for (let i = 0; i < 64 * 6; i++) {
      run(world, s, input({ forward: 1, side: i % 40 < 20 ? 1 : -1, jump: i % 2 === 0, yaw: -Math.PI * 0.75 + Math.sin(i / 6) * 0.4 }), 1);
      peak = Math.max(peak, horizontalSpeed(s));
    }
    expect(peak).toBeLessThanOrEqual(base + 0.05);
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
