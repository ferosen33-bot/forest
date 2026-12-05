// Echte Punktlichter sind teuer. Statt hunderte Laternen zu beleuchten, gibt es nur N Lichter,
// die immer zu den N Laternen springen, die der Kamera am nächsten sind.
// Die Anzahl bleibt fest → keine Shader-Neukompilierung beim Umherlaufen.
import * as THREE from 'three';

export class LightPool {
  readonly group = new THREE.Group();
  private lights: THREE.PointLight[] = [];
  private tmp: { d: number; p: THREE.Vector3 }[] = [];
  /** 0 = Tag (Lichter aus), 1 = Nacht */
  strength = 1;

  constructor(lamps: THREE.Vector3[], count: number) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffa860, 0, 16, 1.6);
      this.lights.push(l);
      this.group.add(l);
    }
    this.tmp = lamps.map((p) => ({ d: 0, p }));
  }

  update(center: THREE.Vector3): void {
    for (const t of this.tmp) t.d = t.p.distanceToSquared(center);
    // Teilsortierung reicht: nur die ersten N
    const n = this.lights.length;
    for (let i = 0; i < n && i < this.tmp.length; i++) {
      let best = i;
      for (let j = i + 1; j < this.tmp.length; j++) if (this.tmp[j].d < this.tmp[best].d) best = j;
      [this.tmp[i], this.tmp[best]] = [this.tmp[best], this.tmp[i]];
      const l = this.lights[i];
      l.position.copy(this.tmp[i].p).y -= 0.4;
      // Weich ausblenden, damit das Umspringen nicht auffällt
      const fade = THREE.MathUtils.clamp(1 - (Math.sqrt(this.tmp[i].d) - 18) / 22, 0, 1);
      l.intensity = 20 * fade * this.strength;
    }
  }
}
