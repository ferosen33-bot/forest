import * as THREE from 'three';
import type { ThemeDef } from './mapRenderer';

/** Prozeduraler Himmel (Verlauf, Sonne/Mond, Sterne) + daraus erzeugte Umgebungs-Reflexionen (PMREM). */
export function createSky(theme: ThemeDef): THREE.Mesh {
  const sunDir = new THREE.Vector3(...theme.sunDir).normalize();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(theme.skyTop) },
      horizon: { value: new THREE.Color(theme.skyHorizon) },
      ground: { value: new THREE.Color(theme.fog).multiplyScalar(0.9) },
      sunDir: { value: sunDir },
      sunColor: { value: new THREE.Color(theme.sunColor) },
      night: { value: theme.night ? 1 : 0 },
      stars: { value: theme.stars ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform vec3 sunColor;
      uniform float night; uniform float stars;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, top, pow(clamp(h, 0.0, 1.0), 0.55)) : mix(horizon, ground, clamp(-h * 6.0, 0.0, 1.0));
        float s = max(dot(d, sunDir), 0.0);
        float disk = smoothstep(0.9993, 0.9997, s);
        col += sunColor * (pow(s, 64.0) * 0.6 + pow(s, 8.0) * 0.15) * (1.0 - night * 0.7);
        col += sunColor * disk * (night > 0.5 ? 0.8 : 6.0);
        if (stars > 0.5 && h > 0.05) {
          vec3 q = floor(d * 380.0);
          float st = step(0.9965, hash(q));
          col += vec3(st) * 0.9 * smoothstep(0.05, 0.3, h);
        }
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = 'sky';
  return sky;
}

export function createEnvironment(renderer: THREE.WebGLRenderer, theme: ThemeDef): THREE.Texture {
  const scene = new THREE.Scene();
  const sky = createSky(theme);
  sky.scale.setScalar(0.1);
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.02);
  pmrem.dispose();
  sky.geometry.dispose();
  (sky.material as THREE.Material).dispose();
  return rt.texture;
}
