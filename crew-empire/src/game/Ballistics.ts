// Kugelbahn gegen Figuren: Körper als stehender Zylinder, Kopf als Kugel darüber.
// Reine Rechnung (ohne Szene) – testbar und für alle Figuren gleich.

export interface V3 { x: number; y: number; z: number }

/** Maße einer stehenden Figur (Füße bei y = 0) */
export const BODY_R = 0.28;
export const BODY_Y0 = 0.08;
export const BODY_Y1 = 1.47;
export const HEAD_Y = 1.62;
export const HEAD_R = 0.15;

/** Abstand entlang des Strahls zur Kugel (oder −1) */
export function raySphere(o: V3, d: V3, c: V3, r: number): number {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  const t = -b - s;
  if (t >= 0) return t;
  return -b + s >= 0 ? 0 : -1;
}

/** Abstand zum stehenden Zylinder (Achse senkrecht durch cx, cz; Höhe y0..y1) oder −1 */
export function rayCylinder(o: V3, d: V3, cx: number, cz: number, r: number, y0: number, y1: number): number {
  const ox = o.x - cx, oz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) {
    // senkrecht: trifft den Deckel, wenn innerhalb des Kreises
    if (ox * ox + oz * oz > r * r) return -1;
    const t = d.y < 0 ? (y1 - o.y) / d.y : (y0 - o.y) / d.y;
    return t >= 0 ? t : -1;
  }
  const b = ox * d.x + oz * d.z;
  const c = ox * ox + oz * oz - r * r;
  const disc = b * b - a * c;
  if (disc < 0) return -1;
  const s = Math.sqrt(disc);
  for (const t of [(-b - s) / a, (-b + s) / a]) {
    if (t < 0) continue;
    const y = o.y + d.y * t;
    if (y >= y0 && y <= y1) return t;
  }
  return -1;
}

/**
 * Trifft der Strahl (d normiert) die Figur mit den Füßen bei `feet`?
 * @returns Abstand und ob es der Kopf war – oder null
 */
export function rayCharacter(o: V3, d: V3, feet: V3, scale = 1): { t: number; head: boolean } | null {
  const head = raySphere(o, d, { x: feet.x, y: feet.y + HEAD_Y * scale, z: feet.z }, HEAD_R * scale);
  const body = rayCylinder(o, d, feet.x, feet.z, BODY_R * scale, feet.y + BODY_Y0 * scale, feet.y + BODY_Y1 * scale);
  if (head < 0 && body < 0) return null;
  if (body < 0 || (head >= 0 && head <= body + 0.05)) return { t: head, head: true };
  return { t: body, head: false };
}
