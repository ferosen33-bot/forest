import type { MapDef, Vec3, ZeEvent } from '@strike/shared';

/**
 * Bewegungen der Ereignisse auf der Fluchtroute als reine Funktionen der Zeit seit der Ankündigung (Sekunden; < 0 = noch
 * nicht ausgelöst). Kein Zustand: Nachzügler, Aufzeichnungen und Rundenneustarts zeigen dadurch von selbst das Richtige.
 */

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => {
  const u = clamp01(x);
  return u * u * (3 - 2 * u);
};
const G = 9.81;

/** Gleichmäßig anlaufende Drehung: steht bis `from`, nach `ramp` Sekunden volle Drehzahl `speed` (rad/s) */
export function spinAngle(t: number, speed: number, from: number, ramp: number) {
  const u = t - from;
  if (u <= 0) return 0;
  return u < ramp ? (speed * u * u) / (2 * ramp) : speed * (u - ramp / 2);
}

/** Helligkeit der Rummel-Lampen: erst dunkel, dann Flackern beim Anlaufen, danach lebhaftes Leuchten */
export function fairLight(ev: ZeEvent, t: number) {
  const idle = 0.16;
  if (t < 0) return idle;
  if (t < ev.lead) {
    const f = Math.sin(t * 41) * Math.sin(t * 17.3 + 1) + 0.55 * Math.sin(t * 9.1);
    return f > 0.35 - (t / ev.lead) * 0.7 ? 1.1 : idle;
  }
  return 1.55 + 0.3 * Math.sin(t * 7.5);
}

/** Anflugrichtung (Einheitsvektor vom Platz nach außen): von der Seite, an der der Platz am Kartenrand liegt */
export function heliFrom(ev: ZeEvent, b: MapDef['bounds']) {
  const x = ev.at.x - (b.min.x + b.max.x) / 2,
    z = (ev.at.z - (b.min.z + b.max.z) / 2) * 0.8;
  const l = Math.hypot(x, z) || 1;
  return { x: x / l, z: z / l };
}

export interface HeliPose extends Vec3 {
  /** Neigung: Nase hoch beim Abfangen, runter im Anflug */
  pitch: number;
  roll: number;
  /** 1 = Abwind trifft den Boden voll */
  wash: number;
}
/** Anflug aus Richtung (dx, dz): in Reiseflug heran, über dem Platz abfangen, senkrecht hinunter; bei `lead` aufgesetzt */
export function heliPose(ev: ZeEvent, t: number, dx: number, dz: number): HeliPose {
  const u = clamp01(t / ev.lead);
  const hover = 0.58; // Anteil des Anflugs bis über dem Platz
  const a = 1 - clamp01(u / hover);
  const far = 150 * a ** 1.7;
  const down = smooth((u - hover * 0.92) / (1 - hover * 0.92));
  const h = (27 + 22 * a) * (1 - down);
  const shake = u < 1 ? Math.min(1, h / 3) : 0;
  return {
    x: ev.at.x + dx * far + shake * 0.35 * Math.sin(t * 1.3),
    y: ev.at.y + h + shake * 0.18 * Math.sin(t * 1.9 + 1),
    z: ev.at.z + dz * far + shake * 0.35 * Math.sin(t * 1.1 + 2),
    pitch: a > 0 ? 0.2 * Math.min(1, a * 4) - 0.34 * Math.exp(-(((a - 0.09) / 0.09) ** 2)) : 0,
    roll: shake * 0.03 * Math.sin(t * 1.7),
    wash: u > 0 ? clamp01(1 - h / 16) * (u < 1 ? 1 : Math.max(0.25, 1 - (t - ev.lead) / 3)) : 0,
  };
}

/** Freier Fall um `depth` Meter ab `from`: Weg 0…depth und Anteil 0…1 (für die Drehung); danach liegen bleiben */
export function drop(t: number, from: number, depth: number) {
  const u = t - from;
  if (u <= 0) return { y: 0, k: 0, end: from + Math.sqrt((2 * depth) / G) };
  const y = Math.min(depth, 0.5 * G * u * u);
  return { y, k: Math.sqrt(y / depth), end: from + Math.sqrt((2 * depth) / G) };
}

/** Wurf mit Startgeschwindigkeit v ab Höhe 0, bis der Boden (−fall) erreicht ist */
export function toss(t: number, vy: number, fall: number) {
  const T = (vy + Math.sqrt(vy * vy + 2 * G * fall)) / G;
  const u = Math.max(0, Math.min(T, t));
  return { k: u / T, y: vy * u - 0.5 * G * u * u, u, T };
}

/** Stärke der Sturmböe 0…1 */
export function squallAt(ev: ZeEvent, t: number) {
  if (t < 0) return 0;
  const end = ev.lead + (ev.seconds ?? 10);
  return smooth(t / ev.lead) * (1 - smooth((t - end) / 4));
}

/** Zeitpunkt, zu dem ein gleichmäßig beschleunigter Körper den Bruchteil `k` seines Wegs geschafft hat */
export function timeAt(ev: ZeEvent, k: number) {
  return ev.path!.start + (ev.lead - ev.path!.start) * Math.sqrt(clamp01(k));
}
