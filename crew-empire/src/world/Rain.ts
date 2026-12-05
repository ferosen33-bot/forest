// Regen als feine Linien, die mit der Kamera mitwandern (nur sichtbarer Bereich wird simuliert).
import * as THREE from 'three';

export class Rain {
  readonly mesh: THREE.LineSegments;
  private positions: Float32Array;
  private speeds: Float32Array;
  private count: number;
  private area = 46;
  private top = 26;

  constructor(count: number) {
    this.count = count;
    this.positions = new Float32Array(count * 6);
    this.speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) this.respawn(i, true, 0, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.LineBasicMaterial({ color: new THREE.Color(0.55, 0.6, 0.75), transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.LineSegments(g, m);
    this.mesh.frustumCulled = false;
  }

  private respawn(i: number, randomY: boolean, cx: number, cz: number): void {
    const p = this.positions;
    const x = cx + (Math.random() - 0.5) * this.area;
    const z = cz + (Math.random() - 0.5) * this.area;
    const y = randomY ? Math.random() * this.top : this.top;
    const len = 0.5 + Math.random() * 0.5;
    p[i * 6] = x; p[i * 6 + 1] = y; p[i * 6 + 2] = z;
    p[i * 6 + 3] = x + 0.06; p[i * 6 + 4] = y + len; p[i * 6 + 5] = z;
    this.speeds[i] = 20 + Math.random() * 8;
  }

  update(dt: number, center: THREE.Vector3): void {
    const p = this.positions;
    const half = this.area / 2;
    for (let i = 0; i < this.count; i++) {
      const dy = this.speeds[i] * dt;
      p[i * 6 + 1] -= dy;
      p[i * 6 + 4] -= dy;
      p[i * 6] -= dy * 0.06;
      p[i * 6 + 3] -= dy * 0.06;
      if (p[i * 6 + 4] < 0 || Math.abs(p[i * 6] - center.x) > half || Math.abs(p[i * 6 + 2] - center.z) > half) {
        this.respawn(i, false, center.x, center.z);
      }
    }
    (this.mesh.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
