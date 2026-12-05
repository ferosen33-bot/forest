// Nachthimmel (Shader mit Sternen, Mond und Lichtglocke der Stadt) und die daraus
// erzeugte Umgebungs-Map (IBL) für realistische Spiegelungen auf Autos, Pfützen und Glas.
import * as THREE from 'three';

export const SKY = {
  zenith: new THREE.Color('#03040b'),
  horizon: new THREE.Color('#2a1838'),
  cityGlow: new THREE.Color('#b0503a'),
  fog: new THREE.Color('#0d0b18'),
  moonDir: new THREE.Vector3(-0.45, 0.55, -0.7).normalize(),
};

const vert = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // immer ganz hinten
  }
`;

const frag = /* glsl */ `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uMoonDir;
  uniform float uTime;
  uniform float uStars;
  varying vec3 vDir;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, -0.2, 1.0);
    vec3 col = mix(uHorizon, uZenith, pow(max(h, 0.0), 0.45));
    // Lichtglocke der Stadt am Horizont
    col += uGlow * pow(1.0 - abs(h), 7.0) * 0.55;
    // Sterne (nur oben, flackern leicht)
    vec3 sp = floor(d * 420.0);
    float s = hash(sp);
    float star = step(0.9965, s) * smoothstep(0.05, 0.4, h);
    star *= 0.6 + 0.4 * sin(uTime * 2.0 + s * 100.0);
    col += vec3(star) * uStars;
    // Mond mit Halo
    float m = max(dot(d, normalize(uMoonDir)), 0.0);
    col += vec3(1.0, 0.97, 0.9) * smoothstep(0.9994, 0.9997, m) * 6.0;
    col += vec3(0.45, 0.5, 0.7) * pow(m, 220.0) * 0.8;
    col += vec3(0.25, 0.28, 0.4) * pow(m, 18.0) * 0.12;
    // Unter dem Horizont: dunkel
    col = mix(col, uHorizon * 0.35, smoothstep(0.0, -0.15, d.y));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;

  constructor(radius: number) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: {
        uZenith: { value: SKY.zenith },
        uHorizon: { value: SKY.horizon },
        uGlow: { value: SKY.cityGlow },
        uMoonDir: { value: SKY.moonDir },
        uTime: { value: 0 },
        uStars: { value: 1 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  update(dt: number, cameraPos: THREE.Vector3): void {
    this.material.uniforms.uTime.value += dt;
    this.mesh.position.copy(cameraPos);
  }

  /**
   * Baut eine kleine "Stadt-Umgebung" (Himmel + farbige Leuchtflächen) und rendert sie
   * in eine vorgefilterte Environment Map. Dadurch spiegeln Lack und Pfützen Neonlicht.
   */
  static createEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
    const envScene = new THREE.Scene();
    const sky = new Sky(50);
    (sky.mesh.material as THREE.ShaderMaterial).uniforms.uStars.value = 0;
    envScene.add(sky.mesh);

    const panel = (color: string, intensity: number, pos: [number, number, number], size: [number, number]) => {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), m);
      p.position.set(...pos);
      p.lookAt(0, pos[1], 0);
      envScene.add(p);
    };
    // Warmes Straßenlicht, Neon in Magenta/Cyan, kalte Bürofenster
    panel('#ffb070', 2.5, [18, 2, 0], [10, 3]);
    panel('#ffb070', 2.0, [-16, 2, 8], [8, 2]);
    panel('#ff3fb4', 3.0, [0, 4, 20], [6, 2]);
    panel('#38e8ff', 3.0, [-12, 5, -16], [6, 2]);
    panel('#9cc4ff', 0.8, [10, 10, -18], [14, 10]);
    panel('#ffd28a', 0.6, [-20, 12, -4], [12, 14]);
    // Dunkler Boden
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: '#07070a' }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1;
    envScene.add(ground);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose();
    envScene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    return rt.texture;
  }
}
