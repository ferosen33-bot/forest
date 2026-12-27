import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { installOneArm, oneArm } from '../src/game/render/armMap';

describe('Ein Bild für Verschattung, Rauheit und Metall', () => {
  it('kennzeichnet nur Materialien, bei denen es dasselbe Bild ist', () => {
    const a = new THREE.Texture(),
      b = new THREE.Texture();
    const has = (p: THREE.MeshStandardMaterialParameters) => 'ARM_ONE' in (oneArm(new THREE.MeshStandardMaterial(p)).defines ?? {});
    expect(has({ roughnessMap: a, metalnessMap: a, aoMap: a })).toBe(true);
    expect(has({ roughnessMap: a, aoMap: a })).toBe(true);
    expect(has({ roughnessMap: a, metalnessMap: b, aoMap: a })).toBe(false);
    expect(has({ roughnessMap: a, aoMap: b })).toBe(false);
    expect(has({ metalnessMap: a, aoMap: a })).toBe(false);
    expect(has({})).toBe(false);
  });
  it('die Shaderstücke von three.js passen noch zu den Ersetzungen', () => {
    installOneArm();
    installOneArm();
    const { metalnessmap_fragment: m, aomap_fragment: ao, roughnessmap_fragment: r } = THREE.ShaderChunk;
    expect(r).toContain('vec4 texelRoughness');
    expect(m.match(/ARM_ONE/g)).toHaveLength(1);
    expect(m).toContain('vec4 texelMetalness = texelRoughness;');
    expect(ao).toContain('float armShade = texelRoughness.r;');
    expect(ao).toContain('( armShade - 1.0 ) * aoMapIntensity');
    // so greift auch die Ersetzung in textures.ts (Stahlkanten)
    expect(ao).toMatch(/float ambientOcclusion = .*;/);
  });
});
