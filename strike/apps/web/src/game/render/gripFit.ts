import aegis from './gripFit.aegis.json';
import aegis2 from './gripFit.aegis2.json';
import raven from './gripFit.raven.json';
import raven2 from './gripFit.raven2.json';
import raven3 from './gripFit.raven3.json';
import survivor from './gripFit.survivor.json';

/**
 * Hände der Figuren an der Waffe: je Figur, Waffe und Hand der Versatz der Hand (m, im Raum des Waffenhalters) und die
 * Fingerbeugungen (Grad, Reihenfolge wie Grasp.c). Ausgerechnet von test/gripfit.test.ts, nicht von Hand ändern.
 * Figuren mit denselben Handschuhen auf demselben Skelett teilen sich die Werte.
 */
export const GRIP_FIT: Record<string, Record<string, { r: number[][]; l?: number[][] }>> = {
  aegis,
  aegis2,
  aegis3: aegis2,
  aegis4: aegis2,
  raven,
  raven2,
  raven3,
  raven4: raven2,
  survivor,
  survivor2: aegis2,
  survivor3: aegis2,
  survivor4: aegis2,
};
