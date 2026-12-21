import * as THREE from 'three';
import { Effect } from 'postprocessing';
import type { ThemeId } from '@strike/shared';

/**
 * Lichtstrahlen (Bildschirm-Raum): Von jedem Pixel wird Richtung Sonne gegangen und gezählt,
 * wie viel freier Himmel dazwischen liegt (Tiefe = 1). Wo Häuser, Kräne oder Schlote die Sonne
 * verdecken, entstehen dunkle Streifen, durch Lücken fallen helle Strahlen. Arbeitet vor dem
 * Tone-Mapping (HDR). Die Tiefe kommt aus einer Kopie (DepthCopyPass) vor dem Waffen-Pass,
 * weil dieser den Tiefenpuffer leert.
 */
export interface RaysDef {
  color: [number, number, number];
  strength: number;
}

/** Nur sonnige Tag-Maps; Nacht und bedeckter Himmel ohne Strahlen */
export const RAYS: Partial<Record<ThemeId, RaysDef>> = {
  desert: { color: [1.0, 0.85, 0.6], strength: 0.42 },
  industrial: { color: [1.0, 0.86, 0.68], strength: 0.5 },
  outbreak: { color: [1.0, 0.58, 0.32], strength: 0.7 },
  ruins: { color: [1.0, 0.93, 0.82], strength: 0.35 },
};

const frag = /* glsl */ `
uniform sampler2D tSkyDepth;
uniform vec2 sunUv;
uniform float sunOn;
uniform vec3 rayColor;
uniform float strength;
uniform float aspect;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (sunOn <= 0.001) { outputColor = inputColor; return; }
  vec2 d = sunUv - uv;
  const int N = 48;
  vec2 stp = d * (0.92 / float(N));
  float dither = fract(sin(dot(uv * 1024.0, vec2(12.9898, 78.233))) * 43758.5453);
  vec2 p = uv + stp * dither;
  float acc = 0.0;
  float w = 1.0;
  for (int i = 0; i < N; i++) {
    float sky = step(0.99999, texture2D(tSkyDepth, clamp(p, vec2(0.001), vec2(0.999))).r);
    acc += sky * w;
    w *= 0.962;
    p += stp;
  }
  acc /= 24.0;
  float dist = length(d * vec2(aspect, 1.0));
  float fall = exp(-dist * 1.25);
  vec3 add = rayColor * acc * acc * strength * fall * sunOn;
  outputColor = vec4(inputColor.rgb + add, inputColor.a);
}`;

export class RaysEffect extends Effect {
  constructor(depth: THREE.Texture) {
    super('RaysEffect', frag, {
      uniforms: new Map<string, THREE.Uniform>([
        ['tSkyDepth', new THREE.Uniform(depth)],
        ['sunUv', new THREE.Uniform(new THREE.Vector2(0.5, 1.2))],
        ['sunOn', new THREE.Uniform(0)],
        ['rayColor', new THREE.Uniform(new THREE.Vector3(1, 0.9, 0.7))],
        ['strength', new THREE.Uniform(0)],
        ['aspect', new THREE.Uniform(16 / 9)],
      ]),
    });
  }

  private tmp = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  /** Je Bild: Sonnenposition auf dem Bildschirm, Ausblenden wenn die Sonne hinter der Kamera liegt */
  updateSun(camera: THREE.PerspectiveCamera, sunDir: THREE.Vector3 | null, def: RaysDef | null) {
    const on = this.uniforms.get('sunOn')!;
    if (!sunDir || !def) {
      on.value = 0;
      return;
    }
    camera.getWorldDirection(this.fwd);
    const facing = this.fwd.dot(sunDir);
    this.tmp.copy(camera.position).addScaledVector(sunDir, 1000).project(camera);
    (this.uniforms.get('sunUv')!.value as THREE.Vector2).set(this.tmp.x * 0.5 + 0.5, this.tmp.y * 0.5 + 0.5);
    on.value = THREE.MathUtils.smoothstep(facing, 0.05, 0.45);
    (this.uniforms.get('rayColor')!.value as THREE.Vector3).set(...def.color);
    this.uniforms.get('strength')!.value = def.strength;
    this.uniforms.get('aspect')!.value = camera.aspect;
  }
}
