// Dynamischer Himmel: Farbverlauf nach Tageszeit, Sonne mit Glühen, Mond, Sterne und
// prozedurale Wolken, die sich im Abendlicht pink/orange färben.
// Daraus wird regelmäßig eine Umgebungs-Map (IBL) für Spiegelungen auf Lack, Glas und Wasser erzeugt.
import * as THREE from 'three';
import type { TimeOfDay } from './TimeOfDay';

const vert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;

const frag = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uMoonDir;
  uniform vec3 uSunColor;
  uniform float uNight;
  uniform float uTime;
  uniform float uStars;
  uniform float uClouds;
  varying vec3 vDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1, 0)), u.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.2, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.5));

    // Sonne: Scheibe + breites Glühen (Mie-Streuung), am Horizont stärker
    float sd = max(dot(d, normalize(uSunDir)), 0.0);
    float sunUp = smoothstep(-0.12, 0.05, uSunDir.y);
    col += uSunColor * pow(sd, 8.0) * 0.35 * sunUp;
    col += uSunColor * pow(sd, 64.0) * 0.8 * sunUp;
    col += uSunColor * smoothstep(0.9993, 0.9996, sd) * 18.0 * sunUp;
    // Horizont um die Sonne warm einfärben
    col += uSunColor * pow(1.0 - abs(h), 6.0) * pow(sd, 2.0) * 0.4 * sunUp;

    // Sterne + Mond (nachts)
    vec3 sp = floor(d * 420.0);
    float s = hash(sp);
    float star = step(0.9965, s) * smoothstep(0.05, 0.4, h);
    star *= 0.6 + 0.4 * sin(uTime * 2.0 + s * 100.0);
    col += vec3(star) * uStars * uNight;
    float m = max(dot(d, normalize(uMoonDir)), 0.0);
    col += vec3(1.0, 0.97, 0.9) * smoothstep(0.9993, 0.9996, m) * 5.0 * uNight;
    col += vec3(0.45, 0.5, 0.7) * pow(m, 60.0) * 0.4 * uNight;

    // Wolken (auf eine Ebene projiziert)
    if (d.y > 0.0 && uClouds > 0.0) {
      vec2 uv = d.xz / (d.y + 0.12) * 1.2 + vec2(uTime * 0.004, uTime * 0.0015);
      float n = fbm(uv);
      float cover = smoothstep(0.52, 0.78, n) * smoothstep(0.0, 0.25, d.y);
      float lit = pow(sd, 3.0) * sunUp;
      vec3 cloudCol = mix(uHorizon * 1.1, uZenith * 0.6 + vec3(0.9), clamp(uSunDir.y * 2.5, 0.0, 1.0));
      cloudCol += uSunColor * lit * 0.8;
      cloudCol = mix(cloudCol, uZenith * 0.5 + uHorizon * 0.15, uNight * 0.85);
      col = mix(col, cloudCol, cover * uClouds);
    }

    col = mix(col, uHorizon * 0.4, smoothstep(0.0, -0.15, d.y));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  constructor(radius: number) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color() },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uStars: { value: 1 },
        uClouds: { value: 1 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  apply(tod: TimeOfDay): void {
    const u = this.material.uniforms;
    u.uZenith.value.copy(tod.zenith);
    u.uHorizon.value.copy(tod.horizon);
    u.uSunDir.value.copy(tod.sunDir);
    u.uMoonDir.value.copy(tod.moonDir);
    u.uSunColor.value.copy(tod.lightColor);
    u.uNight.value = tod.night;
  }

  update(dt: number, cameraPos: THREE.Vector3, tod: TimeOfDay): void {
    this.material.uniforms.uTime.value += dt;
    this.apply(tod);
    this.mesh.position.copy(cameraPos);
  }

  private static envScene: THREE.Scene | null = null;
  private static envSky: Sky | null = null;
  private static envPanels: { m: THREE.MeshBasicMaterial; base: THREE.Color; nightOnly: boolean }[] = [];
  private static envGround: THREE.MeshBasicMaterial | null = null;

  /**
   * Rendert Himmel + Stadt-Leuchtflächen in eine vorgefilterte Environment Map.
   * Wird je nach Tageszeit regelmäßig neu erzeugt.
   */
  static createEnvironment(tod: TimeOfDay, pmrem: THREE.PMREMGenerator): THREE.WebGLRenderTarget {
    if (!Sky.envScene) {
      const scene = new THREE.Scene();
      const sky = new Sky(50);
      sky.material.uniforms.uStars.value = 0;
      scene.add(sky.mesh);
      const panel = (color: string, intensity: number, pos: [number, number, number], size: [number, number], nightOnly: boolean) => {
        const base = new THREE.Color(color).multiplyScalar(intensity);
        const m = new THREE.MeshBasicMaterial({ color: base.clone(), side: THREE.DoubleSide });
        const p = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), m);
        p.position.set(...pos);
        p.lookAt(0, pos[1], 0);
        scene.add(p);
        Sky.envPanels.push({ m, base, nightOnly });
      };
      panel('#ffb070', 2.5, [18, 2, 0], [10, 3], true);
      panel('#ffb070', 2.0, [-16, 2, 8], [8, 2], true);
      panel('#ff3fb4', 3.0, [0, 4, 20], [6, 2], true);
      panel('#38e8ff', 3.0, [-12, 5, -16], [6, 2], true);
      // Gebäude als dunkle/helle Flächen ringsum (Tag: helle Pastellfassaden)
      panel('#f2d8c8', 0.9, [10, 10, -18], [14, 14], false);
      panel('#c8e8e0', 0.8, [-20, 12, -4], [12, 16], false);
      panel('#ffd0dc', 0.8, [-6, 9, 20], [12, 12], false);
      const gm = new THREE.MeshBasicMaterial({ color: '#3a3836' });
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), gm);
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -1;
      scene.add(ground);
      Sky.envScene = scene;
      Sky.envSky = sky;
      Sky.envGround = gm;
    }
    Sky.envSky!.apply(tod);
    for (const p of Sky.envPanels) {
      const k = p.nightOnly ? tod.night : (1 - tod.night) * 0.9 + 0.05;
      p.m.color.copy(p.base).multiplyScalar(k * (p.nightOnly ? 1 : Math.max(0.15, tod.lightIntensity / 3)));
    }
    Sky.envGround!.color.set('#2a2826').lerp(tod.fog, 0.3).multiplyScalar(0.4 + (1 - tod.night) * 0.6);
    return pmrem.fromScene(Sky.envScene!, 0.02);
  }
}
