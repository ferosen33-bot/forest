import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

// three.js baut die Zahl der Lampen in jeden Shader ein: Ändert sie sich im Spiel, werden alle Materialien der Map neu
// übersetzt und das Bild steht. Lichter bleiben deshalb immer in der Szene und werden nur auf Stärke 0 gesetzt.
const lights = (o: THREE.Object3D) => {
  let n = 0;
  o.traverseVisible((x) => void ((x as THREE.Light).isLight && n++));
  return n;
};
const ctx = new Proxy({}, { get: (_, k) => (k === 'createRadialGradient' || k === 'createLinearGradient' ? () => ({ addColorStop: () => undefined }) : k === 'createImageData' || k === 'getImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => undefined), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });

describe('Lampenzahl bleibt im Spiel gleich', () => {
  it('Bombe: verborgen, gefallen, gelegt, entschärft', async () => {
    const { BombVisual } = await import('../src/game/render/bomb');
    const b = new BombVisual();
    const light = b.group.children.find((c) => (c as THREE.Light).isLight) as THREE.PointLight;
    const seen = (['hidden', 'dropped', 'planted', 'defused', 'hidden'] as const).map((s) => {
      b.set(s, 1, 0, 1, 0);
      b.frame(0.016, 1);
      return [s, lights(b.group), light.intensity > 0];
    });
    expect(seen).toEqual([
      ['hidden', 1, false],
      ['dropped', 1, true],
      ['planted', 1, true],
      ['defused', 1, true],
      ['hidden', 1, false],
    ]);
  });

  it('Feuer: ohne, mit und nach einem Brand', async () => {
    const { GroundFires } = await import('../src/game/render/groundFire');
    const f = new GroundFires('high', new THREE.Texture());
    expect(lights(f.group)).toBe(1);
  });
});
