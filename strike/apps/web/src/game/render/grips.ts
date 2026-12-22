import type { ArmFrame } from './fparms';

/**
 * Feste Werte der Ego-Arme. Wie bei Viewmodels üblich liegen die Schultern unterhalb des Bildes und näher an der Waffe
 * als am echten Körper. Die Griffhaltungen je Waffe stehen in grips.gen.ts (berechnet mit dev/grips.ts).
 */
const SCALE = 0.8;
export const ARM = {
  scale: SCALE,
  /** Skalierung des Waffenhalters im Viewmodel */
  holder: 0.85,
  rifle: {
    scale: SCALE,
    shoulder: { r: [0.27, -0.36, 0.1], l: [-0.14, -0.38, -0.02] },
    pole: { r: [0.7, -0.7, 0.1], l: [-0.7, -0.7, 0] },
  } satisfies ArmFrame,
  pistol: {
    scale: SCALE,
    shoulder: { r: [0.27, -0.34, 0.1], l: [-0.12, -0.36, 0.06] },
    pole: { r: [0.9, -0.5, 0.2], l: [-1, -0.5, 0.2] },
  } satisfies ArmFrame,
};

/** Drehung einzelner Waffen in der Hand (Messer: Klinge schräg nach vorn oben) */
export const WEAPON_POSE: Record<string, [number, number, number]> = { knife: [0.87, 0.25, 0] };

/**
 * Zombie-Hände (Kameraraum, rechte Hand; links gespiegelt): Ruhehaltung, Ausholen und Ende des Schlags.
 * Die Finger sind schon in der Bind-Pose gekrümmt, `curl` ist die zusätzliche Beugung in Grad.
 */
export const ZOMBIE = {
  arm: {
    scale: 0.8,
    shoulder: { r: [0.27, -0.33, 0.06], l: [-0.27, -0.33, 0.06] },
    pole: { r: [0.8, -0.6, 0.1], l: [-0.8, -0.6, 0.1] },
  } satisfies ArmFrame,
  idle: { p: [0.17, -0.165, -0.31], f: [-0.2, 0.55, -0.81], t: [-0.93, 0.15, 0.33], curl: -3 },
  raise: { p: [0.27, 0.0, -0.33], f: [0.05, 0.85, -0.5], t: [-0.95, 0.1, 0.25], curl: -10 },
  strike: { p: [-0.05, -0.12, -0.46], f: [-0.75, -0.1, -0.65], t: [-0.3, 0.9, 0.25], curl: 22 },
} as const;
