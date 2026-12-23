import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MAPS, getMap } from '@strike/shared';
import { buildSiteHolo, softPulse } from '../src/game/render/holo';

beforeEach(() => {
  const ctx = new Proxy({}, { get: (_t, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
});

describe('Hologramm am Bombenplatz', () => {
  it('leuchtet ruhig: kein Helligkeitssprung zwischen zwei Bildern', () => {
    const site = MAPS.map((m) => getMap(m.id)).find((m) => m.bombsites.length)!.bombsites[0];
    const h = buildSiteHolo(site, 0, { x: 0, z: 0 });
    const mats: THREE.Material[] = [];
    h.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) mats.push(m);
    });
    expect(mats.length).toBeGreaterThan(2);
    let last: number[] | null = null,
      jump = 0;
    for (let t = 0; t < 60; t += 1 / 60) {
      h.animate(t);
      const now = mats.map((m) => m.opacity);
      if (last) now.forEach((x, i) => (jump = Math.max(jump, Math.abs(x - last![i]))));
      last = now;
    }
    expect(jump).toBeLessThan(0.01); // vorher sprang das Schild von 0,9 auf 0,55
  });

  it('Warnlampen schwellen weich an und ab, statt hart zu blinken', () => {
    let last = softPulse(0),
      jump = 0,
      lo = 1,
      hi = 0;
    // schnellste Lampe: 7 rad/s, Bilder mit 60 Hz
    for (let t = 0; t < 20; t += 1 / 60) {
      const v = softPulse(t * 7);
      jump = Math.max(jump, Math.abs(v - last));
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      last = v;
    }
    expect(jump).toBeLessThan(0.15);
    expect(lo).toBeLessThan(0.2);
    expect(hi).toBeGreaterThan(0.9);
  });
});
