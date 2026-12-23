import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
vi.mock('../src/game/render/weaponModels', async (orig) => ({ ...(await orig<object>()), buildWeaponModel: () => new THREE.Group() }));
import { MAX_WOUNDS } from '../src/game/render/wounds';
import { BloodDecals } from '../src/game/render/bloodDecals';
import { Effects } from '../src/game/render/effects';
import { figure, loadFigures } from './figure';

beforeAll(loadFigures, 30000);
beforeEach(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => {}), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
});

/** Körper der Figur und sein Wund-Zustand */
const body = (f: ReturnType<typeof figure>) => f.c.root.getObjectByName('Body') as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial & { wounds: { uWoundN: { value: number }; uWound: { value: THREE.Vector4[] } } }>;
const N = (f: ReturnType<typeof figure>) => body(f).material.wounds.uWoundN.value;
const front = new THREE.Vector3(0, 0, 1); // Figur schaut nach −z

describe('Einschüsse auf Figuren', () => {
  it.each([['Head', 'head'], ['spine_03', 'chest'], ['pelvis', 'stomach'], ['calf_l', 'legs']])('Schuss von vorn auf %s sitzt auf der Vorderseite an der Trefferstelle', (bone) => {
    for (const kind of ['aegis', 'raven', 'zombie'] as const) {
      const f = figure(kind === 'zombie' ? 'claws' : 'ak', {}, kind);
      const at = f.at(bone).add(new THREE.Vector3(0, 0.03, -0.12));
      const w = f.c.wound(at, front, 'bullet', 0.5)!;
      expect(w, `${kind} ${bone}`).not.toBeNull();
      expect(Math.hypot(w.x - at.x, w.y - at.y)).toBeLessThan(0.09);
      expect(w.z).toBeLessThan(f.at(bone).z + 0.03);
      expect(N(f)).toBe(1);
    }
  });

  it('starke Treffer haben einen Austritt auf der anderen Seite, höchstens acht Wunden', () => {
    const f = figure('ak');
    const at = f.at('spine_03').add(new THREE.Vector3(0, 0, -0.15));
    f.c.wound(at, front, 'bullet', 1.2);
    expect(N(f)).toBe(2);
    const [a, b] = body(f).material.wounds.uWound.value;
    expect(Math.abs(a.z - b.z)).toBeGreaterThan(0.12);
    for (let i = 0; i < 12; i++) f.c.wound(at, front, 'bullet', 0.4);
    expect(N(f)).toBe(MAX_WOUNDS);
  });

  it('gehört nur zu dieser Figur, wächst und ist in der nächsten Runde weg', () => {
    const f = figure('ak'),
      g = figure('ak');
    f.c.wound(f.at('spine_03'), front, 'bullet', 0.5);
    expect(N(g)).toBe(0);
    expect(body(f).material).not.toBe(body(g).material);
    const r = body(f).material.wounds.uWound.value[0].w;
    f.run(2);
    expect(body(f).material.wounds.uWound.value[0].w).toBeGreaterThan(r * 1.4);
    f.s.alive = false;
    f.run(8);
    const rest = f.c.takeRest()!;
    expect(rest).not.toBeNull();
    expect(rest.y).toBeLessThan(0.5);
    expect(f.c.takeRest()).toBeNull();
    expect(N(f)).toBe(1);
    f.s.alive = true;
    f.run(0.1);
    expect(N(f)).toBe(0);
  });

  it('ohne Treffer (z. B. Sturz) keine Lache', () => {
    const f = figure('ak');
    f.s.alive = false;
    f.run(8);
    expect(f.c.takeRest()).toBeNull();
  });
});

describe('Blut in der Umgebung', () => {
  it('Lachen wachsen, der Puffer läuft nicht über, neue Runde räumt auf', () => {
    const b = new BloodDecals(5);
    const up = new THREE.Vector3(0, 1, 0);
    b.pool(new THREE.Vector3(1, 0, 1), up, 1, false);
    const size = () => {
      const m = new THREE.Matrix4();
      b.mesh.getMatrixAt(0, m);
      return new THREE.Vector3().setFromMatrixScale(m).x;
    };
    const s0 = size();
    for (let i = 0; i < 60 * 8; i++) b.update(1 / 60);
    expect(size()).toBeGreaterThan(s0 * 5);
    expect(size()).toBeCloseTo(1, 2);
    for (let i = 0; i < 9; i++) b.splat(new THREE.Vector3(i, 0, 0), up, 0.4, i % 2 === 0);
    expect(b.count).toBe(5);
    const fx = new Effects('low');
    fx.gore.splat(new THREE.Vector3(), up, 1, false);
    fx.clearDecals();
    expect(fx.gore.count).toBe(0);
  });
});
