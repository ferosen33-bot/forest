// Regen: feine Striche, die mit der Kamera mitwandern (nur der sichtbare Bereich wird simuliert),
// und kleine Spritzer-Ringe, wo die Tropfen auf den Boden treffen. Die Stärke regelt, wie viele
// Striche gezeichnet werden; Wind lässt sie schräg fallen.
import * as THREE from 'three';

const SPLASHES = 220;

export class Rain {
  readonly group = new THREE.Group();
  private lines: THREE.LineSegments;
  private positions: Float32Array;
  private speeds: Float32Array;
  /** wo der Tropfen aufschlägt (Boden oder Dach darüber) */
  private floor: Float32Array;
  private count: number;
  private area = 46;
  private top = 26;
  private intensity = 0;
  private wind = new THREE.Vector2(0.06, 0.02);
  // Spritzer
  private splash: THREE.InstancedMesh;
  private sx = new Float32Array(SPLASHES);
  private sy = new Float32Array(SPLASHES);
  private sz = new Float32Array(SPLASHES);
  private st = new Float32Array(SPLASHES).fill(9);
  private next = 0;
  private acc = 0;
  private m = new THREE.Matrix4();
  private c = new THREE.Color();

  constructor(count: number, private ground: (x: number, z: number) => number,
    private landing: (x: number, z: number, ground: number) => number = (_x, _z, g) => g) {
    this.count = count;
    this.positions = new Float32Array(count * 6);
    this.speeds = new Float32Array(count);
    this.floor = new Float32Array(count).fill(-1e9);
    for (let i = 0; i < count; i++) this.respawn(i, true, 0, 0, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.LineBasicMaterial({ color: new THREE.Color(0.62, 0.67, 0.8), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending });
    this.lines = new THREE.LineSegments(g, m);
    this.lines.frustumCulled = false;
    const ring = new THREE.RingGeometry(0.035, 0.06, 14).rotateX(-Math.PI / 2);
    const sm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.55, 0.65), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
    this.splash = new THREE.InstancedMesh(ring, sm, SPLASHES);
    this.splash.frustumCulled = false;
    this.splash.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < SPLASHES; i++) { this.splash.setMatrixAt(i, this.m.makeScale(0, 0, 0)); this.splash.setColorAt(i, this.c.setScalar(1)); }
    this.group.add(this.lines, this.splash);
    this.group.visible = false;
  }

  /** Stärke 0..1, Wind in m/s-Anteilen (Schräge) */
  set(intensity: number, windX = 0.06, windZ = 0.02): void {
    this.intensity = intensity;
    this.wind.set(windX, windZ);
    this.group.visible = intensity > 0.01;
    this.lines.geometry.setDrawRange(0, Math.floor(this.count * Math.min(1, intensity)) * 2);
    (this.lines.material as THREE.LineBasicMaterial).opacity = 0.18 + intensity * 0.2;
  }

  private respawn(i: number, randomY: boolean, cx: number, cy: number, cz: number): void {
    const p = this.positions;
    const x = cx + (Math.random() - 0.5) * this.area;
    const z = cz + (Math.random() - 0.5) * this.area;
    const y = cy + (randomY ? Math.random() * this.top : this.top) - 4;
    const len = 0.55 + Math.random() * 0.5;
    p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z;
    p[i * 6 + 3] = x + this.wind.x * len * 1.5; p[i * 6 + 4] = y + len; p[i * 6 + 5] = z + this.wind.y * len * 1.5;
    this.speeds[i] = 20 + Math.random() * 8;
    // Aufschlagpunkt (etwas weiter in Windrichtung): Dächer, Markisen und Vordächer halten den Regen ab
    if (!randomY || this.floor[i] < -1e8) {
      const t = (y - cy) / 24;
      const lx = x - this.wind.x * 24 * t, lz = z - this.wind.y * 24 * t;
      this.floor[i] = this.landing(lx, lz, this.ground(lx, lz));
    }
  }

  update(dt: number, center: THREE.Vector3): void {
    if (!this.group.visible) return;
    const p = this.positions;
    const half = this.area / 2;
    const n = Math.floor(this.count * Math.min(1, this.intensity));
    const wx = this.wind.x, wz = this.wind.y;
    for (let i = 0; i < n; i++) {
      const dy = this.speeds[i] * dt;
      p[i * 6 + 1] -= dy; p[i * 6 + 4] -= dy;
      p[i * 6] -= dy * wx; p[i * 6 + 3] -= dy * wx;
      p[i * 6 + 2] -= dy * wz; p[i * 6 + 5] -= dy * wz;
      if (p[i * 6 + 1] < this.floor[i] || p[i * 6 + 1] < center.y - 8 || Math.abs(p[i * 6] - center.x) > half || Math.abs(p[i * 6 + 2] - center.z) > half) {
        this.respawn(i, false, center.x, center.y, center.z);
      }
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;

    // Spritzer: neue in der Nähe der Kamera, alte wachsen und verblassen
    this.acc += dt * 520 * this.intensity;
    while (this.acc >= 1) {
      this.acc -= 1;
      const i = this.next;
      this.next = (this.next + 1) % SPLASHES;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 16;
      this.sx[i] = center.x + Math.cos(a) * r;
      this.sz[i] = center.z + Math.sin(a) * r;
      this.sy[i] = this.landing(this.sx[i], this.sz[i], this.ground(this.sx[i], this.sz[i])) + 0.02;
      this.st[i] = 0;
    }
    for (let i = 0; i < SPLASHES; i++) {
      if (this.st[i] > 0.3) continue;
      this.st[i] += dt;
      const k = this.st[i] / 0.3;
      const s = k >= 1 ? 0 : 0.6 + k * 2.4;
      this.splash.setMatrixAt(i, this.m.makeScale(s, 1, s).setPosition(this.sx[i], this.sy[i], this.sz[i]));
      this.splash.setColorAt(i, this.c.setScalar(Math.max(0, 1 - k)));
    }
    this.splash.instanceMatrix.needsUpdate = true;
    if (this.splash.instanceColor) this.splash.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
    this.splash.geometry.dispose();
    (this.splash.material as THREE.Material).dispose();
  }
}
