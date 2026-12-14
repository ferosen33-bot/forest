// Leuchtende Partikel (Funken, Glassplitter, Feuerwerk): ein Punkt-Mesh mit festem Vorrat.
// Jeder Partikel fliegt mit Schwerkraft und Luftwiderstand und verglimmt; additiv gezeichnet,
// damit er im Bloom glüht.
import * as THREE from 'three';
import { radialGlow } from './Textures';

export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private base: Float32Array;
  private life: Float32Array;
  private age: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private flick: Float32Array;
  private next = 0;
  private alive = 0;

  constructor(private max: number, size: number, glow = true) {
    this.pos = new Float32Array(max * 3).fill(-9999);
    this.col = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.age = new Float32Array(max).fill(1e9);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.flick = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.PointsMaterial({
      size, map: glow ? radialGlow(64, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)') : null, vertexColors: true,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true, fog: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }

  /** einen Partikel abschießen; `color` in HDR (Werte > 1 glühen stärker) */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, r: number, g: number, b: number, life: number, gravity = 9.8, drag = 0.5, flicker = 0): void {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.base[k] = r; this.base[k + 1] = g; this.base[k + 2] = b;
    this.life[i] = life;
    this.age[i] = 0;
    this.grav[i] = gravity;
    this.drag[i] = drag;
    this.flick[i] = flicker;
    this.alive = Math.max(this.alive, 1);
  }

  /** Funkenregen an einer Stelle (Crash, Treffer auf Metall) */
  sparks(at: THREE.Vector3, dir: THREE.Vector3 | null, n: number, power = 1): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = Math.sqrt(1 - u * u);
      let vx = Math.cos(a) * s, vy = Math.abs(u) * 0.8 + 0.3, vz = Math.sin(a) * s;
      if (dir) { vx = vx * 0.6 + dir.x; vy = vy * 0.6 + dir.y + 0.3; vz = vz * 0.6 + dir.z; }
      const sp = (3 + Math.random() * 6) * power;
      const h = Math.random();
      this.emit(at.x, at.y, at.z, vx * sp, vy * sp, vz * sp, 3.5 + h, 1.6 + h * 1.2, 0.35, 0.25 + Math.random() * 0.45, 9.8, 1.2);
    }
  }

  /** Glassplitter: kleine, helle, bläuliche Stücke, die zu Boden fallen */
  glass(at: THREE.Vector3, dir: THREE.Vector3 | null, n: number): void {
    for (let i = 0; i < n; i++) {
      const vx = (Math.random() - 0.5) * 3 + (dir?.x ?? 0) * 2, vz = (Math.random() - 0.5) * 3 + (dir?.z ?? 0) * 2;
      this.emit(at.x, at.y, at.z, vx, Math.random() * 2.5, vz, 0.9, 1.0, 1.15, 0.6 + Math.random() * 0.5, 9.8, 0.3, 1);
    }
  }

  update(dt: number): void {
    if (!this.alive) return;
    let any = 0;
    for (let i = 0; i < this.max; i++) {
      const a = this.age[i];
      if (a > this.life[i]) continue;
      const k = i * 3;
      const na = a + dt;
      this.age[i] = na;
      if (na > this.life[i]) { this.pos[k + 1] = -9999; this.col[k] = this.col[k + 1] = this.col[k + 2] = 0; continue; }
      any++;
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vel[k] *= dr; this.vel[k + 1] = this.vel[k + 1] * dr - this.grav[i] * dt; this.vel[k + 2] *= dr;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      const t = na / this.life[i];
      let f = (1 - t) * (1 - t);
      if (this.flick[i] > 0) f *= 0.4 + 0.6 * (Math.sin(na * 60 + i) > 0 ? 1 : 0.15);
      this.col[k] = this.base[k] * f; this.col[k + 1] = this.base[k + 1] * f; this.col[k + 2] = this.base[k + 2] * f;
    }
    this.alive = any;
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }
}
