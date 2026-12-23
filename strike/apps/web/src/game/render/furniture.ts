import * as THREE from 'three';
import { hash32, INTERIOR_PROPS, type Decor, type InteriorKind } from '@strike/shared';
import type { PropId } from './props';

/**
 * Regale, Spinde und Werkbänke an den Innenwänden (MapBuilder.furnishInteriors) aus fertigen Modellen. Die Teile
 * bleiben in der Kollisionsbox; nur auf der Werkbank stehen Kleinteile bis 25 cm über der Platte.
 * Ursprung unten mittig, Rückseite an der Wand (−Z), wie bei allen Möbeln.
 */
export const FURNITURE_PARTS: Record<InteriorKind, readonly PropId[]> = {
  shelf: ['rack', 'carton', 'tote', 'toolbox'],
  locker: ['locker'],
  workbench: ['worktable', 'toolbox', 'vice', 'carton'],
};
/** Modellmaße in Metern (assets/props/<id>.gltf.json) */
export const PART_SIZE: Partial<Record<PropId, readonly [number, number, number]>> = {
  rack: [0.915, 1.9, 0.6],
  locker: [1.079, 2, 0.607],
  worktable: [1.327, 0.83, 0.575],
  carton: [0.385, 0.339, 0.516],
  tote: [0.457, 0.419, 0.631],
  toolbox: [0.4, 0.304, 0.269],
  vice: [0.2, 0.284, 0.395],
};
/** Oberkanten der Böden im Regalmodell (m); darunter bleibt der Fußboden als unterstes Fach */
const RACK_BOARDS = [0, 0.43, 0.92, 1.41, 1.9];

export interface FurniturePart {
  id: PropId;
  m: THREE.Matrix4;
}

export function isInterior(kind: string): kind is InteriorKind {
  return kind in INTERIOR_PROPS;
}

export function furnish(d: Decor): FurniturePart[] {
  const kind = d.kind as InteriorKind;
  const [w0, h0, d0] = INTERIOR_PROPS[kind];
  const W = d.size?.x ?? w0,
    H = d.size?.y ?? h0,
    D = d.size?.z ?? d0;
  const out: FurniturePart[] = [];
  const q = new THREE.Quaternion(),
    up = new THREE.Vector3(0, 1, 0);
  const put = (id: PropId, x: number, y: number, z: number, yaw: number, sx: number, sy = sx, sz = sx) =>
    out.push({ id, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw).clone(), new THREE.Vector3(sx, sy, sz)) });
  let n = 0;
  const key = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), Math.round(d.pos.y * 10) + 31);
  const rnd = () => (hash32(key, n++, 7) % 1000) / 1000;
  const size = (id: PropId) => PART_SIZE[id]!;

  if (kind === 'locker') {
    const s = size('locker');
    put('locker', 0, 0, 0, 0, W / s[0], H / s[1], D / s[2]);
    return out;
  }
  if (kind === 'workbench') {
    const s = size('worktable');
    put('worktable', 0, 0, 0, 0, W / s[0], H / s[1], D / s[2]);
    const side = rnd() < 0.5 ? 1 : -1;
    // Schraubstock vorn an der Kante, Werkzeugkiste oder Karton hinten
    put('vice', side * W * 0.34, H, D * 0.12, 0, 0.8);
    if (rnd() < 0.75) put('toolbox', -side * W * 0.24, H, -D * 0.12, (rnd() - 0.5) * 0.5, 0.8);
    else put('carton', -side * W * 0.26, H, -D * 0.1, Math.PI / 2 + (rnd() - 0.5) * 0.4, 0.72);
    return out;
  }
  // Regal: zwei Gestelle nebeneinander, jedes Fach einzeln gefüllt
  const s = size('rack');
  const bays = Math.max(1, Math.round(W / 0.9)),
    bw = W / bays,
    ky = H / s[1];
  for (let b = 0; b < bays; b++) {
    const cx = -W / 2 + (b + 0.5) * bw;
    put('rack', cx, 0, 0, 0, bw / s[0], ky, D / s[2]);
    for (let l = 0; l < RACK_BOARDS.length - 1; l++) {
      const y = RACK_BOARDS[l] * ky,
        room = (RACK_BOARDS[l + 1] - RACK_BOARDS[l]) * ky - 0.07;
      let x = cx - bw / 2 + 0.055;
      const end = cx + bw / 2 - 0.055;
      while (end - x > 0.2) {
        const r = rnd(),
          left = end - x;
        // quer liegend (Länge an der Wand entlang) oder mit der Schmalseite nach vorn
        const pick: [PropId, boolean, number] = left > 0.6 && r < 0.18 ? ['tote', true, 0.94] : left > 0.52 && r < 0.62 ? ['carton', true, 0.92 + rnd() * 0.12] : left > 0.42 && r < 0.72 && l > 0 ? ['toolbox', false, 0.98] : ['carton', false, left > 0.36 ? 0.8 + rnd() * 0.1 : 0.5 + rnd() * 0.12];
        const [id, across, k0] = pick;
        const p = size(id);
        const k = Math.min(k0, room / p[1], (D - 0.06) / (across ? p[0] : p[2]), left / (across ? p[2] : p[0]));
        const w = (across ? p[2] : p[0]) * k;
        // Lücken lassen; Kartons stehen nie ganz gerade, bleiben aber im Fach
        if (rnd() < 0.86) {
          const slack = (D - 0.06 - (across ? p[0] : p[2]) * k) / 2;
          put(id, x + w / 2, y, (rnd() - 0.4) * slack, (across ? Math.PI / 2 : 0) + (id === 'carton' && rnd() < 0.5 ? Math.PI : 0), k);
        }
        x += w + 0.015 + rnd() * 0.07;
      }
    }
  }
  return out;
}
