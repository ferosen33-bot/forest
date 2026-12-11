import { MOVEMENT, type MovementParams } from './config';
import type { Vec3 } from './math';
import type { CollisionWorld } from './world/collision';

export interface MoveState {
  pos: Vec3;
  vel: Vec3;
  onGround: boolean;
  /** 0 = stehend, 1 = vollständig geduckt */
  duck: number;
  /** Sprungtaste im letzten Tick gehalten (Sprung nur bei neuem Tastendruck). */
  jumpHeld: boolean;
}

export interface MoveInput {
  forward: number;
  side: number;
  jump: boolean;
  crouch: boolean;
  walk: boolean;
  yaw: number;
  /** Waffenabhängiger Geschwindigkeitsfaktor (0..1). */
  speedScale: number;
}

export interface MoveEvents {
  jumped: boolean;
  /** Aufprallgeschwindigkeit bei Landung (0 = keine Landung). */
  landed: number;
  stepped: boolean;
}

export const newMoveState = (pos: Vec3): MoveState => ({
  pos: { ...pos },
  vel: { x: 0, y: 0, z: 0 },
  onGround: false,
  duck: 0,
  jumpHeld: false,
});

export const cloneMoveState = (s: MoveState): MoveState => ({
  pos: { ...s.pos },
  vel: { ...s.vel },
  onGround: s.onGround,
  duck: s.duck,
  jumpHeld: s.jumpHeld,
});

export const hullHeight = (duck: number, P: MovementParams = MOVEMENT) => P.standHeight + (P.crouchHeight - P.standHeight) * duck;
export const eyeHeight = (duck: number, P: MovementParams = MOVEMENT) => P.standEye + (P.crouchEye - P.standEye) * duck;
export const horizontalSpeed = (s: MoveState) => Math.hypot(s.vel.x, s.vel.z);

/** Maximale Bodengeschwindigkeit für die aktuelle Haltung. */
export function maxGroundSpeed(input: Pick<MoveInput, 'walk' | 'speedScale'>, duck: number, P: MovementParams = MOVEMENT) {
  let s = P.runSpeed * input.speedScale;
  if (input.walk) s *= P.walkFactor;
  return s * (1 + (P.crouchFactor - 1) * duck);
}

function accelerate(vel: Vec3, wx: number, wz: number, wishSpeed: number, accel: number, dt: number, capForAdd = Infinity) {
  const cur = vel.x * wx + vel.z * wz;
  const add = Math.min(wishSpeed, capForAdd) - cur;
  if (add <= 0) return;
  const acc = Math.min(accel * wishSpeed * dt, add);
  vel.x += acc * wx;
  vel.z += acc * wz;
}

/**
 * Ein fester Simulationsschritt der Spielerbewegung. Deterministisch: gleicher Zustand + gleiche Eingabe
 * ⇒ gleiches Ergebnis (Grundlage für Client Prediction / Server Reconciliation).
 */
export function stepMove(s: MoveState, inp: MoveInput, world: CollisionWorld, dt: number, P: MovementParams = MOVEMENT): MoveEvents {
  const ev: MoveEvents = { jumped: false, landed: 0, stepped: false };
  const r = P.hullRadius;

  // --- Ducken (mit Headroom-Prüfung beim Aufstehen) ---
  const oldH = hullHeight(s.duck, P);
  const target = inp.crouch ? 1 : 0;
  const rate = dt / P.duckTime;
  let nd = s.duck < target ? Math.min(target, s.duck + rate) : Math.max(target, s.duck - rate);
  if (nd !== s.duck) {
    const newH = hullHeight(nd, P);
    if (newH > oldH) {
      // Aufstehen: am Boden nach oben wachsen, in der Luft Füße absenken (wenn frei).
      if (s.onGround) {
        if (world.hullOverlaps(s.pos.x, s.pos.y, s.pos.z, r, newH)) nd = s.duck;
      } else {
        const dy = newH - oldH;
        if (!world.hullOverlaps(s.pos.x, s.pos.y - dy, s.pos.z, r, newH)) s.pos.y -= dy;
        else if (world.hullOverlaps(s.pos.x, s.pos.y, s.pos.z, r, newH)) nd = s.duck;
      }
    } else if (!s.onGround) {
      // Ducken in der Luft zieht die Beine an (Crouch-Jump): Kopf bleibt, Füße steigen.
      const dy = oldH - newH;
      if (!world.hullOverlaps(s.pos.x, s.pos.y + dy, s.pos.z, r, newH)) s.pos.y += dy;
    }
    s.duck = nd;
  }
  const h = hullHeight(s.duck, P);

  // --- Wunschrichtung ---
  const fx = -Math.sin(inp.yaw),
    fz = -Math.cos(inp.yaw);
  const rx = Math.cos(inp.yaw),
    rz = -Math.sin(inp.yaw);
  let wx = fx * inp.forward + rx * inp.side;
  let wz = fz * inp.forward + rz * inp.side;
  const wl = Math.hypot(wx, wz);
  if (wl > 1e-6) {
    wx /= wl;
    wz /= wl;
  }
  const wishSpeed = wl > 1e-6 ? maxGroundSpeed(inp, s.duck, P) : 0;

  // --- Sprung ---
  const jumpPressed = inp.jump && !s.jumpHeld;
  s.jumpHeld = inp.jump;
  if (s.onGround && jumpPressed && !world.hullOverlaps(s.pos.x, s.pos.y + 0.05, s.pos.z, r, h)) {
    s.vel.y = P.jumpVelocity;
    s.onGround = false;
    ev.jumped = true;
  }

  if (s.onGround) {
    // Bodenreibung
    const sp = Math.hypot(s.vel.x, s.vel.z);
    if (sp > 1e-4) {
      const control = Math.max(sp, P.stopSpeed);
      const ns = Math.max(0, sp - control * P.friction * dt);
      s.vel.x *= ns / sp;
      s.vel.z *= ns / sp;
    } else {
      s.vel.x = 0;
      s.vel.z = 0;
    }
    if (wl > 1e-6) {
      // Beschleunigung skaliert mit der Laufgeschwindigkeit der Waffe (nicht mit Ducken/Gehen) → schnelles Anlaufen
      const cur = s.vel.x * wx + s.vel.z * wz;
      const add = wishSpeed - cur;
      if (add > 0) {
        const acc = Math.min(P.groundAccel * P.runSpeed * inp.speedScale * dt, add);
        s.vel.x += acc * wx;
        s.vel.z += acc * wz;
      }
    }
    s.vel.y = 0;
  } else {
    // Luftkontrolle: Richtung änderbar, aber kein Geschwindigkeitsgewinn über das Ausgangstempo hinaus.
    const before = Math.hypot(s.vel.x, s.vel.z);
    if (wl > 1e-6) accelerate(s.vel, wx, wz, wishSpeed, P.airAccel, dt, P.airWishCap);
    const after = Math.hypot(s.vel.x, s.vel.z);
    const limit = Math.max(before, P.airWishCap);
    if (after > limit) {
      s.vel.x *= limit / after;
      s.vel.z *= limit / after;
    }
    s.vel.y = Math.max(-P.maxFallSpeed, s.vel.y - P.gravity * dt);
  }

  // Harte Obergrenze (Plausibilität, greift im normalen Spiel nie)
  const hs = Math.hypot(s.vel.x, s.vel.z);
  if (hs > P.hardSpeedCap) {
    s.vel.x *= P.hardSpeedCap / hs;
    s.vel.z *= P.hardSpeedCap / hs;
  }

  // --- Bewegung mit Kollision (Teilschritte <= 0.2 m, Hüllenbreite 0.64 m ⇒ kein Tunneln) ---
  const prev = { ...s.pos };
  const wasGround = s.onGround;
  const dx = s.vel.x * dt,
    dy = s.vel.y * dt,
    dz = s.vel.z * dt;
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.2));
  let fallSpeed = 0;
  for (let i = 0; i < n; i++) {
    for (const axis of ['x', 'z'] as const) {
      const d = (axis === 'x' ? dx : dz) / n;
      if (d === 0) continue;
      const res = world.clampAxis(s.pos.x, s.pos.y, s.pos.z, r, h, axis, d);
      if (!res.blocked) {
        s.pos[axis] = res.value;
        continue;
      }
      // Stufe hochsteigen (nur mit Bodenkontakt)
      if (wasGround || s.onGround) {
        const up = s.pos.y + P.stepHeight;
        const tx = axis === 'x' ? s.pos.x + d : s.pos.x;
        const tz = axis === 'z' ? s.pos.z + d : s.pos.z;
        if (!world.hullOverlaps(s.pos.x, up, s.pos.z, r, h) && !world.hullOverlaps(tx, up, tz, r, h)) {
          const sup = world.supportHeight(tx, tz, r, s.pos.y - 0.01, up);
          if (sup > -Infinity) {
            s.pos.x = tx;
            s.pos.z = tz;
            s.pos.y = sup;
            ev.stepped = true;
            continue;
          }
        }
      }
      s.pos[axis] = res.value;
      s.vel[axis] = 0;
    }
    const vy = dy / n;
    if (vy < 0) {
      const sup = world.supportHeight(s.pos.x, s.pos.z, r, s.pos.y + vy, s.pos.y + 1e-3);
      if (sup > -Infinity) {
        fallSpeed = -s.vel.y;
        s.pos.y = sup;
        s.vel.y = 0;
        s.onGround = true;
      } else s.pos.y += vy;
    } else if (vy > 0) {
      const c = world.ceilingHeight(s.pos.x, s.pos.z, r, s.pos.y + h - 1e-3, s.pos.y + h + vy);
      if (c < Infinity) {
        s.pos.y = c - h - 2e-4;
        s.vel.y = 0;
      } else s.pos.y += vy;
    }
  }

  // --- Bodenhaftung: Treppen/Rampen abwärts folgen ---
  if (s.vel.y <= 0) {
    if (wasGround && !ev.jumped) {
      const sup = world.supportHeight(s.pos.x, s.pos.z, r, s.pos.y - P.stepHeight, s.pos.y + 1e-3);
      if (sup > -Infinity && !world.hullOverlaps(s.pos.x, sup, s.pos.z, r, h)) {
        s.pos.y = sup;
        s.onGround = true;
      } else s.onGround = false;
    } else if (!s.onGround) {
      const sup = world.supportHeight(s.pos.x, s.pos.z, r, s.pos.y - 2e-3, s.pos.y + 1e-3);
      if (sup > -Infinity) s.onGround = true;
    }
  } else s.onGround = false;

  if (!wasGround && s.onGround && !ev.jumped) {
    ev.landed = Math.max(fallSpeed, 0.01);
    s.vel.x *= P.landingSlowdown;
    s.vel.z *= P.landingSlowdown;
  }

  // --- Sicherheitsnetz: niemals in Geometrie enden ---
  if (world.hullOverlaps(s.pos.x, s.pos.y, s.pos.z, r, h)) {
    let fixed = false;
    for (let k = 1; k <= 6 && !fixed; k++) {
      const y = s.pos.y + k * (P.stepHeight / 6);
      if (!world.hullOverlaps(s.pos.x, y, s.pos.z, r, h)) {
        s.pos.y = y;
        fixed = true;
      }
    }
    if (!fixed) {
      s.pos.x = prev.x;
      s.pos.y = prev.y;
      s.pos.z = prev.z;
      s.vel.x = 0;
      s.vel.z = 0;
    }
  }
  return ev;
}
