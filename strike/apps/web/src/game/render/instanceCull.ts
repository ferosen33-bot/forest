import * as THREE from 'three';

/**
 * Sichtprüfung je Exemplar für InstancedMesh.
 *
 * three.js prüft nur das ganze Netz: Steht ein einziges Regal im Bild, werden alle Regale der Map gezeichnet, auch die
 * hinter der Kamera. Hier rücken die sichtbaren Exemplare im Puffer nach vorn und nur diese werden gezeichnet.
 *
 * - Geprüft wird nur links und rechts vom Bild. Oben und unten nicht, sonst fehlten Gegenstände in Pfützenspiegelungen
 *   (die Spiegelkamera schaut in dieselbe Richtung, aber von unten).
 * - Für den Schatten zählen alle Exemplare: Auch was hinter der Kamera steht, wirft einen Schatten ins Bild.
 */
export class InstanceCull {
  private readonly all: Float32Array;
  private readonly spheres: THREE.Sphere[] = [];
  private readonly seen: Uint8Array;
  private readonly total: number;

  constructor(
    readonly mesh: THREE.InstancedMesh,
    private margin = 1.5,
  ) {
    this.total = mesh.count;
    this.all = new Float32Array(mesh.instanceMatrix.array);
    this.seen = new Uint8Array(this.total).fill(1);
    mesh.geometry.computeBoundingSphere();
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.total; i++) {
      mesh.getMatrixAt(i, m);
      this.spheres.push(mesh.geometry.boundingSphere!.clone().applyMatrix4(m));
    }
    let shown = this.total;
    mesh.onBeforeShadow = () => {
      shown = mesh.count;
      mesh.count = this.total;
    };
    mesh.onAfterShadow = () => {
      mesh.count = shown;
    };
  }

  /** Alle Exemplare zeichnen, gleich wohin geschaut wird (Spiegelaufnahmen); die nächste Prüfung sortiert wieder aus */
  showAll() {
    this.seen.fill(1);
    (this.mesh.instanceMatrix.array as Float32Array).set(this.all);
    this.mesh.count = this.total;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** `frustum` der aktuellen Kamera; der Puffer wird nur neu geschrieben, wenn sich die Auswahl ändert */
  update(frustum: THREE.Frustum) {
    const [a, b] = frustum.planes; // rechts, links
    let changed = false,
      n = 0;
    for (let i = 0; i < this.total; i++) {
      const s = this.spheres[i],
        r = -(s.radius + this.margin);
      const v = a.distanceToPoint(s.center) >= r && b.distanceToPoint(s.center) >= r ? 1 : 0;
      if (v !== this.seen[i]) {
        this.seen[i] = v;
        changed = true;
      }
      n += v;
    }
    if (!changed) return;
    const out = this.mesh.instanceMatrix.array as Float32Array;
    let front = 0,
      back = n;
    for (let i = 0; i < this.total; i++) out.set(this.all.subarray(i * 16, i * 16 + 16), (this.seen[i] ? front++ : back++) * 16);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
