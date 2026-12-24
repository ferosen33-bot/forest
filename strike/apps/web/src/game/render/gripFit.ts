import aegis from './gripFit.aegis.json';
import raven from './gripFit.raven.json';
import survivor from './gripFit.survivor.json';

/**
 * Hände der Figuren an der Waffe: je Figur, Waffe und Hand der Versatz der Hand (m, im Raum des Waffenhalters) und die
 * Fingerbeugungen (Grad, Reihenfolge wie Grasp.c). Ausgerechnet von test/gripfit.test.ts, nicht von Hand ändern.
 */
export const GRIP_FIT: Record<string, Record<string, { r: number[][]; l?: number[][] }>> = { aegis, raven, survivor };
