import * as THREE from 'three';
import { MOVING } from './blending';
import type { MapDef } from '@strike/shared';
import { rainHeightField } from './rain';

/** Kasten um die Kamera, in dem sich die Teilchen wiederholen (m): halbe Breite, Tiefe unter und Höhe über dem Auge */
export const HALF = 20;
const BELOW = 6,
  TALL = 18;
/** Ab hier blenden die Teilchen aus (m); vor dem Rand des Kastens unsichtbar, damit dort nichts aufspringt */
export const MOTE_FADE = { from: 7, to: 17 };
/** Kleinste gezeichnete Breite in Bildpunkten: darunter träfe ein Teilchen mal einen Bildpunkt und mal keinen (Flackern) */
export const MOTE_MIN_PX = 2.5;

/** Schwebender Staub bzw. Pulverschnee: steht fest in der Welt, wandert langsam, Schnee endet an Dächern und Böden. */
export class Motes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly cam = { value: new THREE.Vector3() };
  private readonly time = { value: 0 };
  private heights: THREE.DataTexture | null = null;

  constructor(map: MapDef, snow: boolean, count: number) {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = Math.random() * HALF * 2;
      arr[i * 3 + 1] = Math.random() * TALL;
      arr[i * 3 + 2] = Math.random() * HALF * 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({ color: snow ? 0xffffff : 0xe6d3b0, size: snow ? 0.034 : 0.03, transparent: true, opacity: snow ? 0.75 : 0.4, depthWrite: false, ...MOVING });
    const hf = snow ? rainHeightField(map) : null;
    if (hf) {
      this.heights = new THREE.DataTexture(hf.data, hf.nx, hf.nz, THREE.RedFormat, THREE.FloatType);
      this.heights.magFilter = this.heights.minFilter = THREE.NearestFilter;
      this.heights.needsUpdate = true;
    }
    const f = (x: number) => x.toFixed(4);
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uCam = this.cam;
      sh.uniforms.uTime = this.time;
      if (hf) Object.assign(sh.uniforms, { uH: { value: this.heights }, uHMin: { value: new THREE.Vector2(...hf.min) }, uHSize: { value: new THREE.Vector2(...hf.size) } });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec3 uCam;\nuniform float uTime;\nvarying float vMote;${hf ? '\nuniform sampler2D uH;\nuniform vec2 uHMin;\nuniform vec2 uHSize;' : ''}`)
        .replace(
          '#include <begin_vertex>',
          `vec3 low = vec3(${f(HALF)}, ${f(BELOW)}, ${f(HALF)});
          vec3 at = position + vec3(sin(uTime * 0.7 + position.z * 9.0) * 0.4, -uTime * ${f(snow ? 1.2 : 0.08)}, cos(uTime * 0.5 + position.x * 7.0) * 0.3);
          vec3 transformed = mod(at - uCam + low, vec3(${f(HALF * 2)}, ${f(TALL)}, ${f(HALF * 2)})) - low;`,
        )
        .replace(
          '#include <fog_vertex>',
          `#include <fog_vertex>
          float dist = length(mvPosition.xyz);
          float px = gl_PointSize;
          gl_PointSize = max(px, ${f(MOTE_MIN_PX)});
          vMote = (1.0 - smoothstep(${f(MOTE_FADE.from)}, ${f(MOTE_FADE.to)}, dist)) * smoothstep(0.35, 1.1, dist) * pow(min(1.0, px / ${f(MOTE_MIN_PX)}), 2.0)
            * smoothstep(0.0, 1.5, transformed.y + ${f(BELOW)}) * smoothstep(0.0, 4.0, ${f(TALL - BELOW)} - transformed.y);
          ${
            hf
              ? `vec3 flake = transformed + uCam;
          vec2 huv = (flake.xz - uHMin) / uHSize;
          if (all(greaterThan(huv, vec2(0.0))) && all(lessThan(huv, vec2(1.0))) && flake.y < texture2D(uH, huv).r) vMote = 0.0;`
              : ''
          }
          if (vMote < 0.01) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vMote;')
        .replace('#include <alphatest_fragment>', 'diffuseColor.a *= vMote * smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5));\n#include <alphatest_fragment>');
    };
    mat.customProgramCacheKey = () => (hf ? 'motesSnow' : 'motesDust');
    this.points = new THREE.Points(geo, mat);
    this.points.name = 'motes';
    this.points.frustumCulled = false;
  }

  update(t: number, cam: { x: number; y: number; z: number }) {
    this.time.value = t;
    this.points.position.set(cam.x, cam.y, cam.z);
    this.cam.value.set(cam.x, cam.y, cam.z);
  }

  dispose() {
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.heights?.dispose();
  }
}
