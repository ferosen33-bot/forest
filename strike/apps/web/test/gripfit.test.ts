import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WEAPONS } from '@strike/shared';
import { figure, loadFigures, type TestKind } from './figure';
import { loadWeapon } from './weaponFile';
import { NAMES, Hand, distance, layFinger, layThumb, handSkin, thickness, trianglesOf, type Tri } from './gripSolver';
import { GRIP_FIT } from '../src/game/render/gripFit';

/**
 * Liegen die Hände der Figuren an der Waffe an? Mit `BAKE` werden gripFit.*.json neu gerechnet
 * (nötig nach Änderungen an Waffenmodellen, Figurenskelett oder Ego-Bewegungen):
 *   for k in aegis aegis2 raven raven2 raven3 survivor; do BAKE=$k npx vitest run apps/web/test/gripfit.test.ts & done; wait
 */
const models = new Map<string, THREE.Group>();
vi.mock('../src/game/render/weaponModels', async (real) => ({
  ...(await real<object>()),
  buildWeaponModel: (def: { id: string }) => {
    const src = models.get(def.id)!, g = src.clone(true);
    g.userData = { ...src.userData };
    return g;
  },
}));
const BAKE = !!process.env.BAKE;
const LIST = WEAPONS.filter((w) => w.id !== 'claws' && (!process.env.ONLY || process.env.ONLY.split(',').includes(w.id)));

beforeAll(async () => {
  await loadFigures();
  await Promise.all(LIST.map(async (w) => models.set(w.id, await loadWeapon(w.id))));
}, 60000);

type Grip = { p: THREE.Vector3; q: THREE.Quaternion; c: number[] };

/** Abstand Haut–Waffe (mm) der beiden äußeren Glieder je Finger; negativ = steckt in der Waffe */
function gaps(h: Hand, tris: Tri[], fingers: readonly string[]) {
  return fingers.map((f) => (Math.abs(h.gap(f, 2, tris)) < Math.abs(h.gap(f, 3, tris)) ? h.gap(f, 2, tris) : h.gap(f, 3, tris)) * 1000);
}

type Thick = Record<'l' | 'r', ReturnType<typeof thickness>>;
function bake(w: (typeof WEAPONS)[number], kind: 'aegis', T: Thick) {
  const f = figure(w.id, {}, kind);
  const holder = f.rig.weaponHolder;
  holder.updateMatrixWorld(true);
  const raw = (f.c as unknown as { gun: { raw: { right: Grip; left: Grip | null } } }).gun.raw;
  const inv = holder.matrixWorld.clone().invert(), hq = holder.getWorldQuaternion(new THREE.Quaternion());
  const log: string[] = [];
  const own = w.category === 'knife' || w.category === 'grenade', pistol = w.category === 'pistol';
  const fit = (side: 'r' | 'l', g: Grip, more: (near: THREE.Vector3) => Tri[]) => {
    const h = new Hand(f, side, T[side].pads, T[side].palm);
    h.put(holder.localToWorld(g.p.clone()), hq.clone().multiply(g.q));
    const near = h.at('middle_01'), c = [...g.c];
    h.set(c);
    const tris = [...trianglesOf(holder, near, 0.2), ...more(near)];
    const free = (side === 'l' || own ? NAMES.slice(0, 4) : NAMES.slice(1, 4)) as (typeof NAMES)[number][];
    const was = gaps(h, tris, [...free, 'thumb']);
    // Handfläche anlegen
    const n = h.palm(), limit = side === 'l' ? (pistol ? 0.01 : 0.025) : own ? 0.01 : 0.002, from = h.bone.getWorldPosition(new THREE.Vector3());
    let move = 0;
    const palmGap = () => {
      let d = 1;
      for (const [a, b, x] of [['hand', 'index_01', 0.75], ['hand', 'middle_01', 0.75], ['hand', 'ring_01', 0.75], ['index_01', 'middle_01', 0.5], ['ring_01', 'middle_01', 0.5]] as const) d = Math.min(d, distance(h.at(a).lerp(h.at(b), x), tris));
      return d;
    };
    for (let k = 0; k < 40; k++) {
      const e = palmGap() - h.palmPad;
      if (Math.abs(e) < 0.0005) break;
      move = Math.max(-limit, Math.min(limit, move + Math.max(-0.003, Math.min(0.003, e)) * 0.7));
      h.put(from.clone().addScaledVector(n, move));
    }
    if (side === 'l' && !pistol) {
      // Handschutz: Finger nebeneinander und ähnlich gekrümmt, der Zeigefinger spreizt sich nicht mehr ab
      c[16] = Math.max(-4, Math.min(6, c[16]));
      const N = { middle: 3, ring: 6, pinky: 9, index: 0 };
      let last = [3, 4, 5].map((i) => (c[i] + c[i + 3]) / 2);
      for (const x of ['middle', 'ring', 'pinky', 'index'] as const) {
        if (x === 'index') last = [3, 4, 5].map((i) => c[i]);
        for (let k = 0; k < 3; k++) c[N[x] + k] = last[k];
        layFinger(h, x, c, tris);
        last = [0, 1, 2].map((k) => c[N[x] + k]);
      }
    } else for (const x of free) layFinger(h, x, c, tris);
    layThumb(h, c, tris);
    log.push(`${side}: Hand ${(move * 1000).toFixed(0)} mm, vorher ${was.map((x) => x.toFixed(0)).join(' ')} → ${gaps(h, tris, [...free, 'thumb']).map((x) => x.toFixed(0)).join(' ')} mm`);
    const d = n.clone().transformDirection(inv).multiplyScalar(move);
    return [d.toArray().map((x) => +x.toFixed(4)), c.map((x) => Math.round(x))];
  };
  const r = fit('r', raw.right, () => []);
  // Bei Pistolen umfasst die linke Hand die rechte
  const l = raw.left ? fit('l', raw.left, (near) => (pistol ? handSkin(f, 'r', near) : [])) : undefined;
  return { r, l, log };
}

describe('Hände der Figuren an der Waffe', () => {
  it.skipIf(BAKE)('jede Waffe ist für jede Figur ausgerechnet', () => {
    for (const kind of Object.keys(GRIP_FIT))
      for (const w of LIST) {
        const d = GRIP_FIT[kind][w.id];
        expect(d, `${kind} ${w.id}`).toBeDefined();
        for (const side of [d.r, d.l]) if (side) expect(side.map((x) => x.length), `${kind} ${w.id}`).toEqual([3, 17]);
        expect(!!d.l, `${kind} ${w.id} linke Hand`).toBe(w.category !== 'knife' && w.category !== 'grenade');
      }
  });

  it.skipIf(BAKE).each(Object.keys(GRIP_FIT) as TestKind[])('%s: Finger liegen im Stand und im Lauf an', (kind) => {
    const T = { l: thickness(figure('knife', {}, kind), 'l'), r: thickness(figure('knife', {}, kind), 'r') };
    for (const id of ['ak', 'm4', 'awm', 'p9', 'knife', 'flash'])
      for (const vz of [0, -5.4]) {
        const w = WEAPONS.find((x) => x.id === id)!, own = w.category === 'knife' || w.category === 'grenade';
        const f = figure(id, { vz }, kind);
        f.run(1);
        f.rig.weaponHolder.updateMatrixWorld(true);
        for (const side of own || w.category === 'pistol' ? (['r'] as const) : (['r', 'l'] as const)) {
          const h = new Hand(f, side, T[side].pads, T[side].palm);
          const tris = trianglesOf(f.rig.weaponHolder, h.at('middle_01'), 0.2);
          const g = gaps(h, tris, side === 'l' || own ? NAMES.slice(0, 4) : NAMES.slice(1, 4));
          const mean = g.reduce((a, x) => a + Math.abs(x), 0) / g.length;
          // Handschuhe sind weich: einzelne Finger dürfen etwas eindrücken, keiner darf abstehen
          expect(Math.max(...g), `${kind} ${id} ${side} ${vz ? 'Lauf' : 'Stand'}: ${g.map((x) => x.toFixed(0))}`).toBeLessThan(8);
          expect(mean, `${kind} ${id} ${side}: ${g.map((x) => x.toFixed(0))}`).toBeLessThan(6);
        }
      }
  }, 60000);

  it.runIf(BAKE)(
    'Finger anlegen',
    () => {
      const kind = process.env.BAKE as 'aegis';
      const out: Record<string, { r: number[][]; l?: number[][] }> = {};
      const T = { l: thickness(figure('knife', {}, kind), 'l'), r: thickness(figure('knife', {}, kind), 'r') };
      for (const w of LIST) {
        const { r, l, log } = bake(w, kind, T);
        out[w.id] = { r, ...(l && { l }) };
        console.log(kind, w.id, log.join(' | '));
      }
      const all = { ...(process.env.ONLY ? GRIP_FIT[kind] : {}), ...out };
      fs.writeFileSync(path.resolve(__dirname, `../src/game/render/gripFit.${kind}.json`), `{\n${Object.entries(all).map(([w, d]) => `  "${w}": ${JSON.stringify(d)}`).join(',\n')}\n}\n`);
    },
    600000,
  );
});
