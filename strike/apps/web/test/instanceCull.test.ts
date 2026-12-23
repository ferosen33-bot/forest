import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { InstanceCull } from '../src/game/render/instanceCull';

const ring = (n: number, r = 20) => {
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), n);
  for (let i = 0; i < n; i++) im.setMatrixAt(i, new THREE.Matrix4().makeTranslation(Math.sin((i / n) * Math.PI * 2) * r, 0, -Math.cos((i / n) * Math.PI * 2) * r));
  return im;
};
const frustum = (yaw: number, pitch = 0) => {
  const c = new THREE.PerspectiveCamera(74, 16 / 9, 0.05, 500);
  c.rotation.set(pitch, yaw, 0, 'YXZ');
  c.updateMatrixWorld();
  return new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
};
const positions = (im: THREE.InstancedMesh, from: number, to: number) => {
  const m = new THREE.Matrix4(),
    out: THREE.Vector3[] = [];
  for (let i = from; i < to; i++) {
    im.getMatrixAt(i, m);
    out.push(new THREE.Vector3().setFromMatrixPosition(m));
  }
  return out;
};

describe('Sichtprüfung je Exemplar', () => {
  it('zeichnet nur, was im Bild sein kann, und verliert kein Exemplar', () => {
    const im = ring(36);
    const cull = new InstanceCull(im);
    for (const yaw of [0, 1.3, Math.PI, -2]) {
      const f = frustum(yaw);
      cull.update(f);
      expect(im.count).toBeGreaterThan(5);
      expect(im.count).toBeLessThan(18);
      // alles, was wirklich im Bild ist, steht vorn im Puffer
      const hidden = positions(im, im.count, 36);
      for (const p of hidden) expect(f.intersectsSphere(new THREE.Sphere(p, 0.87))).toBe(false);
      expect(new Set(positions(im, 0, 36).map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`)).size).toBe(36);
    }
  });

  it('nach oben oder unten geschaut bleibt alles in Blickrichtung (Pfützenspiegelung)', () => {
    const im = ring(36);
    const cull = new InstanceCull(im);
    cull.update(frustum(0, 1.2));
    expect(positions(im, 0, im.count).some((p) => p.z < -19)).toBe(true);
  });

  it('Schatten werfen immer alle Exemplare', () => {
    const im = ring(36);
    const cull = new InstanceCull(im);
    cull.update(frustum(0));
    const n = im.count;
    const call = (f: unknown) => (f as () => void).call(im);
    call(im.onBeforeShadow);
    expect(im.count).toBe(36);
    call(im.onAfterShadow);
    expect(im.count).toBe(n);
  });

  it('schreibt den Puffer nur bei geänderter Auswahl', () => {
    const im = ring(36);
    const cull = new InstanceCull(im);
    cull.update(frustum(0.05));
    const v = im.instanceMatrix.version;
    cull.update(frustum(0.051));
    expect(im.instanceMatrix.version).toBe(v);
    cull.update(frustum(2));
    expect(im.instanceMatrix.version).toBeGreaterThan(v);
  });
});
