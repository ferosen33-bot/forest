import * as THREE from 'three';
import { hash32, type Brush, type MaterialId, type ThemeId } from '@strike/shared';
import type { SolidIndex } from './bevel';
import { indoorColor, isWall, type WallPlan } from './walls';

/**
 * Innenputz: Räume liegen zwischen Gebäudeblöcken aus verschiedenem Material (Ziegel, Sichtbeton, Putz). Ohne
 * Verkleidung wechselt die Wand eines Zimmers mitten in der Fläche. Hier bekommt jede Raumseite eine dünne Putzfläche
 * von Boden bis Decke; alle Wände unter derselben Decke haben dieselbe Farbe. Nur Optik, 3 mm vor der Wand.
 */
export const LINING: Partial<Record<ThemeId, MaterialId>> = { neon: 'plaster', garden: 'plaster_white', desert: 'plaster', arctic: 'concrete', outbreak: 'plaster' };
const STEP = 0.25;
const OUT = 0.003;

export interface Lining {
  /** Ecken gegen den Uhrzeigersinn um n */
  quad: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  n: THREE.Vector3;
  floor: number;
  top: number;
  plan: WallPlan;
}

export function planLinings(brushes: readonly Brush[], index: SolidIndex, theme: ThemeId, tidy: (x: number, y: number, z: number) => boolean = () => false): Lining[] {
  const out: Lining[] = [];
  if (!LINING[theme]) return out;
  const plans = new Map<number, WallPlan>();
  const roomOf = joinCeilings(brushes);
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
      let open: { y0: number; y1: number; from: number; room: Brush }[] = [];
      const close = (o: (typeof open)[number], to: number) => {
        const y0 = Math.max(o.y0, b.min.y),
          y1 = Math.min(o.y1, b.max.y);
        if (to - o.from < 0.2 || y1 - y0 < 0.2) return;
        const p = (u: number, y: number) => (ax === 0 ? new THREE.Vector3(at + s * OUT, y, u) : new THREE.Vector3(u, y, at + s * OUT));
        const flip = ax === 0 ? s > 0 : s < 0;
        const [u0, u1] = flip ? [to, o.from] : [o.from, to];
        const c = roomOf(o.room);
        const key = hash32(Math.round(c.min.x * 4), Math.round(c.min.z * 4), Math.round(c.min.y * 4)) % 997;
        const id = key * 100 + Math.round(o.y0 * 4);
        let plan = plans.get(id);
        if (!plan) {
          const color = indoorColor(theme, key);
          const clean = ax === 0 ? tidy(at + s * 0.1, y0 + 0.5, (u0 + u1) / 2) : tidy((u0 + u1) / 2, y0 + 0.5, at + s * 0.1);
          const face = { seed: 0.1 + (key % 80) / 100, damage: clean ? -1 : 0.1, tidy: clean, band: 0, floor: o.y0, inside: true, open: [false, false, false] as [boolean, boolean, boolean] };
          plans.set(id, (plan = { base: color, color, indoor: color, bandColor: new THREE.Color(1, 1, 1), faces: [face, face, face, face] }));
        }
        out.push({ quad: [p(u0, y0), p(u1, y0), p(u1, y1), p(u0, y1)], n, floor: o.y0, top: o.y1, plan });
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
            // Räume: 2,2–5 m hoch und auch einen Schritt vor der Wand noch überdacht (keine Vordächer)
            if (h < 2.2 || h > 5) continue;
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
    }
  }
  return out;
}

/** Deckenplatten, die auf gleicher Höhe aneinanderstoßen, gehören zusammen (große Räume haben mehrere): erste Platte der Gruppe */
export function joinCeilings(brushes: readonly Brush[]): (b: Brush) => Brush {
  const parent = new Map<Brush, Brush>();
  const root = (b: Brush): Brush => {
    let r = b;
    while (parent.get(r) && parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  const slabs = brushes.filter((b) => !b.noCollide && b.max.y - b.min.y <= 1.2 && Math.min(b.max.x - b.min.x, b.max.z - b.min.z) >= 1.5);
  const e = 0.02;
  for (let i = 0; i < slabs.length; i++)
    for (let k = 0; k < i; k++) {
      const a = slabs[i],
        b = slabs[k];
      if (Math.abs(a.min.y - b.min.y) > e) continue;
      const ox = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x),
        oz = Math.min(a.max.z, b.max.z) - Math.max(a.min.z, b.min.z);
      // gemeinsame Kante, nicht nur eine Ecke
      if (Math.min(ox, oz) < -e || Math.max(ox, oz) < 0.5) continue;
      const ra = root(a),
        rb = root(b);
      if (ra !== rb) parent.set(ra, rb);
    }
  return root;
}
