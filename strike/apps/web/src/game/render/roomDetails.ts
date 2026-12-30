import * as THREE from 'three';
import type { Brush, ThemeId } from '@strike/shared';
import type { GeoBuf } from './mapRenderer';
import type { PlaceKit } from './placeKit';
import type { Lining } from './roomWalls';
import { ROOM_LOOKS } from './walls';

/**
 * Ausstattung der gestrichenen Räume (roomWalls.ts): Fußleiste, Wandleiste über dem Farbband und eine helle Decke.
 * Nur Optik: höchstens 1,6 cm vor der Wand.
 */
const RAIL = 0.045;

export function drawTrims(k: PlaceKit, linings: readonly Lining[]) {
  for (const q of linings) {
    if (!q.look || q.plan.faces[0].tidy) continue;
    const [a, b, c] = q.quad,
      y0 = Math.min(a.y, c.y) - q.floor,
      y1 = Math.max(a.y, c.y) - q.floor;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.3) continue;
    k.place((a.x + b.x) / 2, q.floor, (a.z + b.z) / 2, Math.atan2(q.n.x, q.n.z));
    if (y0 < 0.03 && y1 > 0.2) k.box('plain', 0, 0, 0.007, len, 0.11, 0.014, q.look.trim, 0.8);
    if (y0 < q.look.high - RAIL && y1 > q.look.high + RAIL) k.box('plain', 0, q.look.high - RAIL / 2, 0.006, len, RAIL, 0.012, q.look.trim);
  }
}

/** Decke eines Raums: hell, mit einem Hauch der Wandfarbe */
const LID: Partial<Record<ThemeId, number>> = { desert: 0xe6dfd0, neon: 0x9da0ac, arctic: 0xdfe3e2, outbreak: 0xb9b5a8 };

export function drawLids(buf: GeoBuf, theme: ThemeId, linings: readonly Lining[], tint: (target: number) => THREE.Color) {
  const seen = new Set<Brush>();
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const n = V(0, -1, 0);
  const base = LID[theme];
  if (base === undefined || !ROOM_LOOKS[theme]) return 0;
  for (const l of linings) {
    if (!l.look || l.plan.faces[0].tidy || seen.has(l.ceiling)) continue;
    seen.add(l.ceiling);
    const { min, max } = l.ceiling,
      y = min.y - 0.003;
    const c = tint(new THREE.Color(base).lerp(new THREE.Color(l.look.wall), 0.3).getHex());
    buf.wallCur = null;
    buf.extCur = [y, y];
    buf.quad(V(min.x, y, min.z), V(max.x, y, min.z), V(max.x, y, max.z), V(min.x, y, max.z), n, c, [0, 2]);
  }
  return seen.size;
}
