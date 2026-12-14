// Reifenrauch beim Driften und Vollbremsen: ein einziges Punkt-Partikelsystem (1 Draw Call).
// Jedes Teilchen steigt langsam auf, wird größer und blasser.
import * as THREE from 'three';

const MAX = 120;

const vert = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  varying float vAlpha;
  uniform float uScale;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / -mv.z;
    gl_Position = projectionMatrix * mv;
    vAlpha = aAlpha;
  }
`;
const frag = /* glsl */ `
  varying float vAlpha;
  uniform vec3 uColor;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float d = dot(p, p);
    if (d > 1.0) discard;
    float a = (1.0 - d) * (1.0 - d) * vAlpha;
    gl_FragColor = vec4(uColor, a);
  }
`;

export class Smoke {
  readonly points: THREE.Points;
  private pos = new Float32Array(MAX * 3);
  private size = new Float32Array(MAX);
  private alpha = new Float32Array(MAX);
  private vel = new Float32Array(MAX * 3);
  private age = new Float32Array(MAX).fill(99);
  private life = new Float32Array(MAX).fill(1);
  private next = 0;
  private mat: THREE.ShaderMaterial;

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
      uniforms: { uScale: { value: 600 }, uColor: { value: new THREE.Color(0.85, 0.84, 0.82) } },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  /** Bildschirmhöhe in Pixeln → Teilchengröße passt zur Auflösung */
  setViewport(heightPx: number): void {
    this.mat.uniforms.uScale.value = heightPx * 0.9;
  }

  /** Helligkeit nach Tageszeit (nachts grauer Rauch) */
  setLight(k: number): void {
    this.mat.uniforms.uColor.value.setRGB(0.85, 0.84, 0.82).multiplyScalar(0.25 + k * 0.75);
  }

  /** `life` < 1: kurzlebig (Gischt von nassen Reifen) */
  emit(x: number, y: number, z: number, vx: number, vz: number, strength: number, life = 1): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX;
    this.pos[i * 3] = x + (Math.random() - 0.5) * 0.3;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.3;
    this.vel[i * 3] = vx * 0.25 + (Math.random() - 0.5) * 0.8;
    this.vel[i * 3 + 1] = 0.4 + Math.random() * 0.5;
    this.vel[i * 3 + 2] = vz * 0.25 + (Math.random() - 0.5) * 0.8;
    this.age[i] = 0;
    this.life[i] = (1.2 + Math.random() * 1.2) * life;
    this.size[i] = 0.6;
    this.alpha[i] = 0.32 * Math.min(1, strength);
  }

  update(dt: number): void {
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (this.age[i] >= this.life[i]) {
        if (this.alpha[i] !== 0) { this.alpha[i] = 0; any = true; }
        continue;
      }
      any = true;
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      const damp = Math.exp(-dt * 1.4);
      this.vel[i * 3] *= damp;
      this.vel[i * 3 + 2] *= damp;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = 0.6 + t * 3.4;
      this.alpha[i] *= t > 0.6 ? Math.exp(-dt * 3) : 1;
    }
    if (any) {
      const g = this.points.geometry;
      g.attributes.position.needsUpdate = true;
      g.attributes.aSize.needsUpdate = true;
      g.attributes.aAlpha.needsUpdate = true;
    }
  }
}
