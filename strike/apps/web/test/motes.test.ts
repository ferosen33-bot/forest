import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getMap } from '@strike/shared';
import { HALF, MOTE_FADE, MOTE_MIN_PX, Motes } from '../src/game/render/motes';

/** Setzt den Shader so zusammen wie three.js */
function shader(m: Motes) {
  const sh = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: THREE.ShaderLib.points.vertexShader, fragmentShader: THREE.ShaderLib.points.fragmentShader };
  m.points.material.onBeforeCompile(sh as never, null as never);
  return sh;
}

describe('Schwebender Staub und Pulverschnee', () => {
  it('blendet aus, bevor sich der Kasten um die Kamera wiederholt', () => {
    expect(MOTE_FADE.to).toBeLessThan(HALF - 1);
    expect(MOTE_MIN_PX).toBeGreaterThanOrEqual(2); // schmaler als zwei Bildpunkte flackert beim Umsehen
  });

  it.each([['dustfront', false], ['frostline', true]] as const)('%s: runde, weiche Teilchen mit Mindestbreite; Bewegung nur über die Uhr', (id, snow) => {
    const m = new Motes(getMap(id), snow, 50);
    const sh = shader(m);
    expect(sh.vertexShader).toContain('gl_PointSize = max(px');
    expect(sh.vertexShader).toContain('mod(at - uCam + low');
    expect(sh.vertexShader).not.toContain('#include <begin_vertex>');
    expect(sh.fragmentShader).toContain('gl_PointCoord');
    expect('uH' in sh.uniforms).toBe(snow); // Schnee endet an Dächern
    const version = (m.points.geometry.getAttribute('position') as THREE.BufferAttribute).version;
    m.update(5, { x: 1, y: 2, z: 3 });
    expect(sh.uniforms.uTime.value).toBe(5);
    expect((m.points.geometry.getAttribute('position') as THREE.BufferAttribute).version).toBe(version); // nichts neu hochladen
    m.dispose();
  });
});
