import * as THREE from 'three';

/**
 * Blitzlicht der Sturmnacht: ein gemeinsamer Wert (Richtung zum Blitz, Stärke) für Himmel, Meer, Regen und – über das
 * Lichtvolumen (gi/volume.ts) – für alles, was unter freiem Himmel steht. Räume bleiben dunkel, ohne Schattenkarte.
 * Bewusst ein einfaches Objekt: three.js reicht es ungeklont an jedes Material weiter.
 */
export const FLASH = { x: 0, y: 1, z: 0, w: 0 };
export const FLASH_U: THREE.IUniform = { value: FLASH };

/** Zeitlicher Verlauf eines Blitzes: heller Schlag, zwei, drei Nachzucker, dann Abklingen (s seit Beginn → 0…1) */
export function flashCurve(t: number, seed: number): number {
  if (t < 0 || t > 1.1) return 0;
  const p = (at: number, k: number, d: number) => (t < at ? 0 : k * Math.exp(-(t - at) / d));
  const a = 0.07 + 0.05 * ((seed * 7.13) % 1),
    b = a + 0.09 + 0.1 * ((seed * 3.71) % 1);
  return Math.min(1, p(0, 1, 0.035) + p(a, 0.65, 0.045) + p(b, 0.85, 0.16));
}
