// Meer: eigener, günstiger Wasser-Shader (keine zweite Szenen-Render nötig).
// Wellen über animierte Normalen, Himmelsspiegelung mit Fresnel, Sonnenglitzern,
// türkises Flachwasser am Strand, tiefblau draußen, Schaumkante an der Küste.
import * as THREE from 'three';
import type { TimeOfDay } from './TimeOfDay';

const vert = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const frag = /* glsl */ `
  uniform float uTime;
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunI;
  uniform float uNight;
  uniform float uShore;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec3 vWorld;

  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
  }
  // Höhe aus mehreren laufenden Wellen + Rauschen
  float height(vec2 p) {
    float t = uTime;
    float h = 0.0;
    h += sin(dot(p, vec2(0.12, 0.05)) + t * 1.1) * 0.35;
    h += sin(dot(p, vec2(-0.07, 0.15)) + t * 1.4) * 0.25;
    h += sin(dot(p, vec2(0.31, -0.22)) + t * 2.1) * 0.12;
    h += (noise(p * 0.6 + t * 0.3) - 0.5) * 0.25;
    h += (noise(p * 1.7 - t * 0.5) - 0.5) * 0.12;
    return h;
  }

  void main() {
    vec2 p = vWorld.xz;
    float e = 0.15;
    float hx = height(p + vec2(e, 0.0)) - height(p - vec2(e, 0.0));
    float hz = height(p + vec2(0.0, e)) - height(p - vec2(0.0, e));
    vec3 n = normalize(vec3(-hx * 0.9, 2.0 * e, -hz * 0.9));

    vec3 toCam = cameraPosition - vWorld;
    float dist = length(toCam);
    vec3 v = toCam / dist;
    // Normalen in der Ferne glätten (kein Flimmern)
    n = normalize(mix(n, vec3(0.0, 1.0, 0.0), smoothstep(80.0, 600.0, dist) * 0.7));

    vec3 r = reflect(-v, n);
    r.y = abs(r.y);
    vec3 sky = mix(uHorizon, uZenith, pow(max(r.y, 0.0), 0.5));
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);

    float shoreDist = vWorld.x - uShore;
    vec3 shallow = vec3(0.05, 0.55, 0.52);
    vec3 deep = vec3(0.01, 0.09, 0.16);
    vec3 water = mix(shallow, deep, smoothstep(2.0, 45.0, shoreDist));
    water *= 0.25 + 0.75 * (1.0 - uNight) + 0.05;
    // Licht dringt ins Wasser (Streulicht)
    water += uSunColor * 0.05 * uSunI * (1.0 - uNight);

    vec3 col = mix(water, sky, fres);
    // Sonnen-/Mondglitzern
    float spec = pow(max(dot(r, normalize(uSunDir)), 0.0), 350.0);
    col += uSunColor * spec * uSunI * 6.0;
    col += uSunColor * pow(max(dot(r, normalize(uSunDir)), 0.0), 40.0) * uSunI * 0.15;

    // Schaum an der Küste
    float wave = sin(uTime * 0.9 + p.y * 0.05) * 1.2;
    float foam = smoothstep(4.5 + wave, 0.5 + wave, shoreDist) * (0.55 + 0.45 * noise(p * 1.5 + uTime));
    foam *= smoothstep(-1.0, 1.0, shoreDist);
    col = mix(col, vec3(0.95) * (0.35 + 0.65 * (1.0 - uNight)), foam * 0.8);

    float alpha = smoothstep(-0.5, 1.5, shoreDist + foam);
    // Nebel
    float f = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
    col = mix(col, uFogColor, f);
    gl_FragColor = vec4(col, alpha);
  }
`;

export class Water {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(shoreX: number) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      transparent: true,
      uniforms: {
        uTime: { value: 0 },
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3() },
        uSunColor: { value: new THREE.Color() },
        uSunI: { value: 1 },
        uNight: { value: 0 },
        uShore: { value: shoreX },
        uFogColor: { value: new THREE.Color() },
        uFogDensity: { value: 0.003 },
      },
    });
    const size = 3000;
    const g = new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(shoreX - 20 + size / 2, -0.12, 0);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.name = 'ocean';
    this.mesh.renderOrder = 1;
  }

  update(dt: number, tod: TimeOfDay, fog: THREE.FogExp2): void {
    const u = this.mat.uniforms;
    u.uTime.value += dt;
    u.uZenith.value.copy(tod.zenith);
    u.uHorizon.value.copy(tod.horizon);
    u.uSunDir.value.copy(tod.lightDir);
    u.uSunColor.value.copy(tod.lightColor);
    u.uSunI.value = tod.lightIntensity / 3;
    u.uNight.value = tod.night;
    u.uFogColor.value.copy(fog.color);
    u.uFogDensity.value = fog.density;
  }
}
