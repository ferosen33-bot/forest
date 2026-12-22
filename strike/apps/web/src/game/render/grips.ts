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
