import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WEAPON_BY_ID } from '@strike/shared';
import { halton, jitterAt, TAA, TaaPass } from '../src/game/render/taa';
import { moving, MOVING, STEADY_GLOW } from '../src/game/render/blending';

describe('Zeitliche Kantenglättung', () => {
  it('verteilt die Versätze gleichmäßig im Bildpunkt, im Mittel ohne Verschiebung', () => {
    const p = Array.from({ length: TAA.phases }, (_, i) => jitterAt(i));
    for (const k of [0, 1]) {
      expect(Math.abs(p.reduce((s, q) => s + q[k], 0))).toBeLessThan(1e-9);
      for (const q of p) expect(Math.abs(q[k])).toBeLessThanOrEqual(0.55);
      // jedes Viertel des Bildpunkts wird getroffen, sonst verschwinden dünne Linien
      expect(new Set(p.map((q) => Math.min(3, Math.max(0, Math.floor((q[k] + 0.5) * 4))))).size).toBe(4);
    }
    expect(jitterAt(TAA.phases)).toEqual(jitterAt(0));
    expect([1, 2, 3].map((i) => halton(i, 2))).toEqual([0.5, 0.25, 0.75]);
  });

  it('versetzt die Kamera nur während des Bildes und lässt sie danach unverändert', () => {
    const cam = new THREE.PerspectiveCamera(74, 1.7781, 0.05, 400);
    const before = cam.projectionMatrix.clone();
    const pass = new TaaPass(new THREE.Texture());
    pass.setSize(1000, 500);
    pass.begin(cam);
    const a = new THREE.Vector3(1, 0.5, -5).applyMatrix4(before),
      b = new THREE.Vector3(1, 0.5, -5).applyMatrix4(cam.projectionMatrix);
    const [jx, jy] = jitterAt(0);
    // Inhalt wandert gegen den Versatz, in Bildpunkten gemessen
    expect(((b.x - a.x) / 2) * 1000).toBeCloseTo(-jx, 4);
    expect(((b.y - a.y) / 2) * 500).toBeCloseTo(-jy, 4);
    expect(cam.projectionMatrix.clone().multiply(cam.projectionMatrixInverse).elements[0]).toBeCloseTo(1, 6);
    pass.end(cam);
    expect(cam.projectionMatrix.elements).toEqual(before.elements);
    expect(cam.aspect).toBe(1.7781);
    pass.dispose();
  });

  it('kennzeichnet Bewegtes im Alphakanal, auch nach dem Kopieren', () => {
    const m = moving(new THREE.MeshStandardMaterial());
    expect(m.defines).toMatchObject({ STANDARD: '', MOVING: '' });
    expect(moving(m.clone()).defines).toHaveProperty('MOVING');
    expect(THREE.ShaderChunk.opaque_fragment.match(/defined\( MOVING \)/g)).toHaveLength(1);
    // bewegte Teilchen erhöhen den Alphawert, feststehendes Leuchten nicht
    expect([MOVING.blendSrcAlpha, MOVING.blendDstAlpha]).toEqual([THREE.OneFactor, THREE.OneFactor]);
    expect([STEADY_GLOW.blendSrcAlpha, STEADY_GLOW.blendDstAlpha]).toEqual([THREE.ZeroFactor, THREE.OneFactor]);
  });
});

describe('Einstellung Kantenglättung', () => {
  afterEach(() => vi.unstubAllGlobals());
  const load = async (stored: object) => {
    vi.resetModules();
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(stored), setItem: () => undefined, removeItem: () => undefined });
    const m = await import('../src/settings');
    return m.loadSettings();
  };
  it('richtet sich bei älteren Einstellungen nach dem Profil', async () => {
    expect((await load({ profile: 'competitive' })).aa).toBe('smaa');
    expect((await load({ profile: 'ultra' })).aa).toBe('taa');
    expect((await load({ profile: 'ultra', aa: 'smaa' })).aa).toBe('smaa');
  });
  it('Ausrüstung mit einer Waffe, die es nicht mehr gibt, bekommt eine passende', async () => {
    const l = (await load({ loadout: { primary: { 1: 'laser', 2: 'p9' }, pistol: { 1: 'magnum', 2: 'ak' } } })).loadout;
    expect(l.pistol[1]).toBe('harrier');
    expect(l.pistol[2]).toBe('p9');
    expect([l.primary[1], l.primary[2]].every((id) => WEAPON_BY_ID[id]?.slot === 1)).toBe(true);
  });
});
