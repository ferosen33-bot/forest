import * as THREE from 'three';
import { hash32, type Brush, type MaterialId, type ThemeId } from '@strike/shared';
import type { SolidIndex } from './bevel';
import { isWall, roomPaint, type RoomLook, type WallPlan } from './walls';

/**
 * Innenputz: Räume liegen zwischen Gebäudeblöcken aus verschiedenem Material (Ziegel, Sichtbeton, Putz). Ohne
 * Verkleidung wechselt die Wand eines Zimmers mitten in der Fläche. Hier bekommt jede Raumseite eine dünne Putzfläche
 * von Boden bis Decke. Jeder Raum hat eine eigene Farbe mit Sockelband (walls.ts, ROOM_LOOKS); Raumteile, die offen
 * ineinander übergehen (unter und vor einer Empore), gehören zusammen. Nur Optik, 3 mm vor der Wand.
 */
export const LINING: Partial<Record<ThemeId, MaterialId>> = { neon: 'plaster', garden: 'plaster_white', desert: 'plaster', arctic: 'concrete', outbreak: 'plaster' };
const STEP = 0.25;
/** höchste Räume mit Innenputz (Halle über zwei Geschosse) */
export const TALL = 9;
const OUT = 0.003;

export interface Lining {
  /** Ecken gegen den Uhrzeigersinn um n */
  quad: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  n: THREE.Vector3;
  floor: number;
  top: number;
  plan: WallPlan;
  /** Nummer des Raums und sein Anstrich (null: neutrale Wand ohne Band) */
  room: number;
  look: RoomLook | null;
  /** Deckenplatte über diesem Stück */
  ceiling: Brush;
}

export function planLinings(brushes: readonly Brush[], index: SolidIndex, theme: ThemeId, tidy: (x: number, y: number, z: number) => boolean = () => false): Lining[] {
  const out: Lining[] = [];
  if (!LINING[theme]) return out;
  const plans = new Map<string, WallPlan>();
  const roomOf = joinRooms(brushes, index);
  /** Räume in der Reihenfolge ihres Auftretens: Nachbarn bekommen so verschiedene Farben */
  const numbers = new Map<Brush, number>();
  for (const b of brushes) {
    if (!isWall(b) || b.shootThrough) continue;
    // Holz- und Stahlstützen bleiben, wie sie sind
    if (/^(wood|metal|oak|larch)/.test(b.mat) && Math.max(b.max.x - b.min.x, b.max.z - b.min.z) <= 1.2) continue;
    for (const [ax, s] of [
      [0, 1],
      [0, -1],
      [2, 1],
      [2, -1],
    ] as const) {
      const a0 = ax === 0 ? b.min.z : b.min.x,
        a1 = ax === 0 ? b.max.z : b.max.x;
      const at = ax === 0 ? (s > 0 ? b.max.x : b.min.x) : s > 0 ? b.max.z : b.min.z;
      const n = new THREE.Vector3(ax === 0 ? s : 0, 0, ax === 2 ? s : 0);
      /** laufende Stücke: gleicher Boden, gleiche Decke */
      type Run = { y0: number; y1: number; from: number; room: Brush };
      let open: Run[] = [];
      const runs: { o: Run; to: number }[] = [];
      const close = (o: Run, to: number) => runs.push({ o, to });
      const emit = (o: Run, to: number, ground: number) => {
        const y0 = Math.max(o.y0, b.min.y),
          y1 = Math.min(o.y1, b.max.y);
        if (to - o.from < 0.2 || y1 - y0 < 0.2) return;
        const p = (u: number, y: number) => (ax === 0 ? new THREE.Vector3(at + s * OUT, y, u) : new THREE.Vector3(u, y, at + s * OUT));
        const flip = ax === 0 ? s > 0 : s < 0;
        const [u0, u1] = flip ? [to, o.from] : [o.from, to];
        const c = roomOf(o.room);
        let room = numbers.get(c);
        if (room === undefined) numbers.set(c, (room = numbers.size));
        const key = hash32(Math.round(c.min.x * 4), Math.round(c.min.z * 4), Math.round(c.min.y * 4)) % 997;
        const { color, bandColor, look } = roomPaint(theme, room);
        const id = `${room}/${Math.round(ground * 4)}`;
        let plan = plans.get(id);
        if (!plan) {
          const clean = ax === 0 ? tidy(at + s * 0.1, y0 + 0.5, (u0 + u1) / 2) : tidy((u0 + u1) / 2, y0 + 0.5, at + s * 0.1);
          const face = { seed: 0.1 + (key % 80) / 100, damage: clean ? -1 : 0.1, tidy: clean, band: clean ? 0 : (look?.high ?? 0), floor: ground, inside: true, open: [false, false, false] as [boolean, boolean, boolean] };
          plans.set(id, (plan = { base: color, color, indoor: color, bandColor, faces: [face, face, face, face] }));
        }
        out.push({ quad: [p(u0, y0), p(u1, y0), p(u1, y1), p(u0, y1)], n, floor: ground, top: o.y1, plan, room, look, ceiling: o.room });
      };
      const count = Math.max(1, Math.round((a1 - a0) / STEP));
      for (let i = 0; i <= count; i++) {
        const u = a0 + (i * (a1 - a0)) / count;
        const next: typeof open = [];
        if (i < count) {
          const m = u + (a1 - a0) / count / 2;
          const gaps = ax === 0 ? index.gaps(at + s * 0.16, m) : index.gaps(m, at + s * 0.16);
          for (const g of gaps) {
            if (g.y1 <= b.min.y + 0.1 || g.y0 >= b.max.y - 0.1) continue;
            const h = g.y1 - g.y0;
            // Räume: 2,2–9 m hoch und auch einen Schritt vor der Wand noch überdacht (keine Vordächer)
            if (h < 2.2 || h > (theme === 'garden' ? 5 : TALL)) continue;
            // unter Stegen und Brücken aus Blech oder Gitter ist man draußen
            if (g.ceiling.mat.startsWith('metal')) continue;
            const fx = ax === 0 ? at + s * 1.6 : m,
              fz = ax === 0 ? m : at + s * 1.6;
            const far = index.gaps(fx, fz);
            // schmale Gänge und Nischen: gegenüber steht schon die nächste Wand
            if (!index.inside(fx, g.y0 + 1.5, fz, b) && !far.some((f) => Math.abs(f.y1 - g.y1) < 0.6 && f.y0 < g.y0 + 1.2)) continue;
            next.push({ y0: g.y0, y1: g.y1, from: u, room: g.ceiling });
          }
        }
        const cont: typeof open = [];
        for (const o of open) {
          const k = next.findIndex((q) => Math.abs(q.y0 - o.y0) < 0.01 && Math.abs(q.y1 - o.y1) < 0.01 && q.room === o.room);
          if (k >= 0) {
            cont.push(o);
            next.splice(k, 1);
          } else close(o, u);
        }
        open = [...cont, ...next];
      }
      // Kisten und Podeste an der Wand: Das Farbband läuft dahinter in der Höhe der Nachbarn weiter. Treppen steigen
      // in kleineren Stufen, dort bleibt es bei der Stufe.
      const beside = (r: (typeof runs)[number], at: (q: (typeof runs)[number]) => number) => runs.find((q) => q !== r && q.o.room === r.o.room && Math.abs(q.o.y1 - r.o.y1) < 0.01 && at(q) < 0.01)?.o.y0;
      for (const r of runs) {
        const left = beside(r, (q) => Math.abs(q.to - r.o.from)),
          right = beside(r, (q) => Math.abs(q.o.from - r.to));
        const low = Math.min(left ?? Infinity, right ?? Infinity);
        const block = r.o.y0 - low > 0.55 && r.to - r.o.from < 4 && (left === undefined || right === undefined || Math.abs(left - right) < 0.05);
        emit(r.o, r.to, block ? low : r.o.y0);
      }
    }
  }
  return out;
}

/**
 * Räume: Deckenplatten, die auf Kopfhöhe offen ineinander übergehen – große Räume haben mehrere, und die Unterseite einer
 * Empore gehört zur Halle davor. Steht eine Wand dazwischen (auch mit Tür), sind es zwei Räume. Liefert je Decke die
 * erste Platte des Raums.
 */
export function joinRooms(brushes: readonly Brush[], index: SolidIndex): (b: Brush) => Brush {
  const parent = new Map<Brush, Brush>();
  const root = (b: Brush): Brush => {
    let r = b;
    while (parent.has(r)) r = parent.get(r)!;
    return r;
  };
  const none = null as unknown as Brush;
  const slabs = brushes.filter((b) => !b.noCollide && b.max.y - b.min.y <= 1.2 && Math.min(b.max.x - b.min.x, b.max.z - b.min.z) >= 1.5 && b.min.y >= 2.2 && !b.mat.startsWith('metal'));
  for (const b of slabs) {
    const y = b.min.y - 0.6;
    /** Decken, zu denen sich eine Kante dieser Platte öffnet: Länge der gemeinsamen Kante und wie viel davon offen ist */
    const met = new Map<Brush, { open: number; all: number }>();
    for (const [ax, at, s] of [
      [0, b.min.x, -1],
      [0, b.max.x, 1],
      [2, b.min.z, -1],
      [2, b.max.z, 1],
    ] as const) {
      const a0 = ax === 0 ? b.min.z : b.min.x,
        a1 = ax === 0 ? b.max.z : b.max.x;
      for (let u = a0 + 0.25; u < a1; u += 0.5) {
        const p = (d: number): [number, number] => (ax === 0 ? [at + s * d, u] : [u, at + s * d]);
        const g = index.gaps(...p(0.7)).find((q) => q.y0 <= y - 1 && q.y1 >= y - 0.2);
        if (!g || g.y1 - g.y0 > TALL || g.y1 < b.min.y - 0.05 || g.ceiling === b || g.ceiling.mat.startsWith('metal')) continue;
        let m = met.get(g.ceiling);
        if (!m) met.set(g.ceiling, (m = { open: 0, all: 0 }));
        m.all += 0.5;
        // durchgehend frei von 0,7 m unter der Platte bis 0,7 m davor
        if (![-0.7, -0.4, -0.2, 0, 0.2, 0.4, 0.7].some((d) => index.inside(p(d)[0], y, p(d)[1], none) || index.inside(p(d)[0], y - 1, p(d)[1], none))) m.open += 0.5;
      }
    }
    for (const [r, m] of met) {
      const a = root(b),
        c = root(r);
      if (m.open >= 2.5 && m.open >= m.all * 0.35 && a !== c) parent.set(a, c);
    }
  }
  return root;
}
