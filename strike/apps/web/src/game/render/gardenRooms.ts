import * as THREE from 'three';
import type { MapDef, MapFloor } from '@strike/shared';
import type { PlaceKit } from './placeKit';
import { rnd } from './placeBits';
import type { Lining } from './roomWalls';

/**
 * Ausbau der Innenräume (MapFloor.room): eigene Decke unter der Dachplatte, Sockelleiste und halbhohe Wandverkleidung.
 * Labor und Technik: weiße Akustikdecke, graugrüner Sockel mit Aluschiene. Empfang: weiße Decke mit Lamellenfeld.
 * Café und Ausstellung: Lamellendecke und Vertäfelung aus Eiche. Nur Optik: höchstens 1,5 cm vor Wand und Decke, die
 * Lamellen 6 cm unter der Decke (weit über Kopfhöhe).
 */
const OAK = 0xf0e6d8;

/** Raum, in dem ein Punkt liegt (Boden bis Decke) */
export function roomAt(map: Pick<MapDef, 'floors'>, x: number, y: number, z: number, grow = 0.02): MapFloor | null {
  for (const f of map.floors) if (f.room && x > f.x0 - grow && x < f.x1 + grow && z > f.z0 - grow && z < f.z1 + grow && y > f.y - 0.1 && y < f.y + f.roof! + 0.1) return f;
  return null;
}

function slats(k: PlaceKit, f: { x0: number; z0: number; x1: number; z1: number }, y: number) {
  const w = f.x1 - f.x0,
    l = f.z1 - f.z0,
    along = w >= l,
    n = Math.round((along ? l : w) / 0.14),
    cx = (f.x0 + f.x1) / 2,
    cz = (f.z0 + f.z1) / 2;
  for (let i = 0; i < n; i++) {
    const t = ((i + 0.5) / n - 0.5) * (along ? l : w),
      s = 0.86 + 0.24 * rnd(i, Math.round(cx), Math.round(cz));
    if (along) k.box('oak', cx, y - 0.058, cz + t, w, 0.046, 0.07, OAK, s);
    else k.box('oak', cx + t, y - 0.058, cz, 0.07, 0.046, l, OAK, s);
  }
}

export function drawRooms(k: PlaceKit, map: MapDef, linings: readonly Lining[]) {
  k.place(0, 0, 0);
  for (const f of map.floors) {
    if (!f.room) continue;
    const y = f.y + f.roof!,
      w = f.x1 - f.x0,
      l = f.z1 - f.z0,
      cx = (f.x0 + f.x1) / 2,
      cz = (f.z0 + f.z1) / 2;
    const warm = f.room === 'cafe' || f.room === 'expo';
    if (warm) {
      k.box('plain', cx, y - 0.012, cz, w, 0.01, l, 0x3a322a);
      slats(k, f, y);
    } else k.box(f.room === 'lab' ? 'akustik' : 'plain', cx, y - 0.012, cz, w, 0.01, l, f.room === 'lab' ? 0xffffff : 0xf0f2ec);
    if (f.room === 'foyer') {
      // Lamellenfeld in der Mitte
      const m = { x0: cx - w * 0.3, x1: cx + w * 0.3, z0: cz - l * 0.34, z1: cz + l * 0.34 };
      k.box('plain', cx, y - 0.016, cz, m.x1 - m.x0, 0.005, m.z1 - m.z0, 0x3a322a);
      slats(k, m, y);
      for (const s of [-1, 1]) {
        k.box('oak', cx, y - 0.066, cz + s * l * 0.34, m.x1 - m.x0 + 0.08, 0.06, 0.04, OAK, 0.9);
        k.box('oak', cx + s * w * 0.3, y - 0.066, cz, 0.04, 0.06, m.z1 - m.z0, OAK, 0.9);
      }
    }
  }
  for (const q of linings) {
    const [a, b, c] = q.quad,
      y0 = Math.min(a.y, c.y),
      y1 = Math.max(a.y, c.y);
    if (y0 > q.floor + 0.03) continue;
    const mx = (a.x + b.x) / 2,
      mz = (a.z + b.z) / 2,
      f = roomAt(map, mx + q.n.x * 0.1, q.floor + 0.5, mz + q.n.z * 0.1);
    if (!f) continue;
    const len = Math.hypot(b.x - a.x, b.z - a.z),
      yaw = Math.atan2(q.n.x, q.n.z);
    k.place(mx, q.floor, mz, yaw);
    const warm = f.room === 'cafe' || f.room === 'expo';
    const top = Math.min(warm ? 1 : 1.1, y1 - q.floor);
    if (f.room !== 'foyer' && len > 0.35) {
      if (warm) {
        k.box('oak', 0, 0, 0.004, len, top, 0.008, OAK, 0.96);
        if (top === 1) k.box('oak', 0, top, 0.007, len, 0.022, 0.014, OAK, 0.86);
      } else {
        k.box('plain', 0, 0, 0.003, len, top, 0.006, 0x9db09e);
        if (top === 1.1) k.box('chrome', 0, top, 0.006, len, 0.024, 0.012, 0xc8ceca);
      }
    }
    k.box(warm ? 'oak' : 'blech', 0, 0, 0.0075, len, 0.09, 0.015, warm ? OAK : 0x55625c, warm ? 0.7 : 1);
  }
}

/** Ob ein Bauteil (Mitte) in einem ausgebauten Raum liegt – dort haben Fassaden- und Straßendetails nichts zu suchen */
export const insideRoom = (map: Pick<MapDef, 'floors'>, p: THREE.Vector3 | readonly number[]) => {
  const [x, y, z] = Array.isArray(p) ? (p as number[]) : (p as THREE.Vector3).toArray();
  return !!roomAt(map, x, y, z, 0);
};
