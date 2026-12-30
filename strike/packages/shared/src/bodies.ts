import { MOVEMENT } from './config';
import type { Vec3 } from './math';
import type { ModeId } from './protocol';

/**
 * Körper anderer Spieler als Hindernis. Läuft im selben Bewegungsschritt wie die Wände (`stepMove`), also identisch
 * auf Server und in der Vorhersage des Clients.
 *
 * fest  – blockiert: man läuft daran entlang, kann darauf stehen (Räuberleiter)
 * weich – nur auseinanderschieben, niemand versperrt den Weg (Zombie Escape: enge Tore, viele Spieler)
 */
export interface Body {
  x: number;
  y: number;
  z: number;
  /** Höhe der Hülle */
  h: number;
  /** entscheidet bei exakt gleicher Position, wer wohin ausweicht */
  id: number;
  soft?: boolean;
}

export const BODY = {
  /** kleinster Abstand zweier Körpermitten (m) */
  gap: 0.64,
  /** seitlicher Halt auf einem Kopf (m, Mitte zu Mitte) */
  stand: 0.52,
  /** Füße dürfen so weit unter dem Scheitel sein und stehen trotzdem darauf (Hochheben beim Springen des Unteren) */
  lift: 0.3,
  /** Tempo, mit dem überlappende Körper auseinandergehen: m/s je Meter Überlappung, Obergrenze fest/weich */
  pushRate: 12,
  pushMax: 3,
  softMax: 1.6,
  /** Körper weiter weg spielen für einen Schritt keine Rolle */
  range: 1.6,
} as const;

/** Zombie Escape, SPERRSTUNDE, LETZTE SCHICHT und die Basis schieben nur, alle anderen Modi blockieren */
export const softBodies = (mode: ModeId) => mode === 'zombie' || mode === 'curfew' || mode === 'shift' || mode === 'hub';

/** Zombies drängen Menschen nicht weg (sonst trüge die Horde sie vor sich her); umgekehrt weicht der Zombie aus. */
export const bodyMatters = (soft: boolean, meZombie: boolean, otherZombie: boolean) => !soft || meZombie || !otherZombie;

/** Liegt der Körper so nah, dass er in diesem Schritt eine Rolle spielt? */
export const bodyNear = (p: Vec3, x: number, y: number, z: number) => Math.abs(x - p.x) < BODY.range && Math.abs(z - p.z) < BODY.range && Math.abs(y - p.y) < 3;

const beside = (py: number, h: number, b: Body) => py < b.y + b.h - BODY.lift && py + h > b.y + 0.05;

/**
 * Geschwindigkeit so begrenzen, dass man nicht in feste Körper läuft. Rückgabe: Versatz (m), der überlappende Körper
 * auseinanderschiebt – bewusst kein Tempo, damit er weder die Zielgenauigkeit noch das Laufgefühl verändert.
 */
export function blockBodies(pos: Vec3, vel: Vec3, h: number, dt: number, bodies: readonly Body[], self = 0): { x: number; z: number } {
  const push = { x: 0, z: 0 };
  // zweimal: Ausweichen vor dem einen darf nicht in den nächsten führen
  for (let k = 0; k < 2; k++)
    for (const b of bodies) {
      if (!beside(pos.y, h, b)) continue;
      let nx = pos.x - b.x,
        nz = pos.z - b.z;
      const d = Math.hypot(nx, nz);
      if (d > 1e-3) {
        nx /= d;
        nz /= d;
      } else {
        nx = self > b.id ? 1 : -1;
        nz = 0;
      }
      const free = d - BODY.gap;
      if (k === 0 && free < -0.005) {
        const v = Math.min(b.soft ? BODY.softMax : BODY.pushMax, -free * BODY.pushRate) * dt;
        push.x += nx * v;
        push.z += nz * v;
      }
      if (b.soft) continue;
      const over = vel.x * nx + vel.z * nz + Math.max(0, free) / dt;
      if (over >= 0) continue;
      vel.x -= over * nx;
      vel.z -= over * nz;
    }
  return push;
}

/** Kopf unter den Füßen: höchste Standfläche im Bereich [yLow, yHigh + lift] oder -Infinity */
export function bodySupport(x: number, z: number, yLow: number, yHigh: number, bodies: readonly Body[]) {
  let best = -Infinity;
  for (const b of bodies) {
    if (b.soft) continue;
    const top = b.y + b.h;
    if (top < yLow || top > yHigh + BODY.lift || top <= best) continue;
    if (Math.hypot(x - b.x, z - b.z) < BODY.stand) best = top;
  }
  return best;
}

export const bodyHeight = (duck: number) => MOVEMENT.standHeight + (MOVEMENT.crouchHeight - MOVEMENT.standHeight) * duck;
