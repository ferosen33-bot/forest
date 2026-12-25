import { anglesFromDir, type Vec3 } from '../math';
import { flightPath, launchGrenade } from '../projectiles';
import type { GrenadeKind } from '../weapons';
import type { CollisionWorld } from '../world/collision';

export interface ThrowPlan {
  kind: GrenadeKind;
  yaw: number;
  pitch: number;
  lob: boolean;
  /** Wo die Granate laut Simulation zündet */
  land: Vec3;
  err: number;
}

/** Zündpunkt einer Granate bei gegebenem Wurf – exakt dieselbe Physik wie im Spiel. */
export function simulateThrow(world: CollisionWorld, eye: Vec3, kind: GrenadeKind, yaw: number, pitch: number, lob: boolean, inherit: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  return flightPath(world, launchGrenade(world, 0, kind, 0, 0, eye, yaw, pitch, inherit, lob)).end;
}

/**
 * Sucht einen Wurf (Steigung, Wurfart), der die Granate möglichst nah am Ziel zünden lässt.
 * Grob über Steigungen abtasten, dann um den besten Wert verfeinern. null, wenn nichts nah genug landet.
 */
export function planThrow(world: CollisionWorld, eye: Vec3, target: Vec3, kind: GrenadeKind, maxErr: number): ThrowPlan | null {
  const yaw = anglesFromDir({ x: target.x - eye.x, y: 0, z: target.z - eye.z }).yaw;
  let best: ThrowPlan | null = null;
  const consider = (pitch: number, lob: boolean) => {
    const land = simulateThrow(world, eye, kind, yaw, pitch, lob);
    // Höhe zählt weniger (Rauch/Blendung wirken auch knapp darüber), aber Landung auf falschem Stockwerk vermeiden
    const err = Math.hypot(land.x - target.x, (land.y - target.y) * 0.6, land.z - target.z);
    if (!best || err < best.err) best = { kind, yaw, pitch, lob, land, err };
  };
  for (const lob of [false, true]) for (let pitch = -0.5; pitch <= 1.21; pitch += 0.1) consider(pitch, lob);
  const b0 = best as ThrowPlan | null;
  if (b0) for (const dp of [-0.06, -0.03, 0.03, 0.06]) consider(b0.pitch + dp, b0.lob);
  const b = best as ThrowPlan | null;
  return b && b.err <= maxErr ? b : null;
}
