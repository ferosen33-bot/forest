// Schuss-Effekte: Leuchtspur von der Mündung zum Ziel und ein kurzer Funke beim Einschlag.
// Feste Anzahl wiederverwendeter Meshes – auch Dauerfeuer erzeugt keinen Müll.
import * as THREE from 'three';

const POOL = 28;
const LIFE = 0.09;

interface Fx { mesh: THREE.Mesh; spark: THREE.Sprite; t: number; life: number }

const _d = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);

export class Tracers {
  private list: Fx[] = [];
  private next = 0;

  constructor(scene: THREE.Scene) {
    // dünner Quader entlang z, Länge 1 (wird gestreckt)
    const geo = new THREE.BoxGeometry(0.022, 0.022, 1).translate(0, 0, 0.5);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(3), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const x = c.getContext('2d')!;
    const g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,250,220,1)');
    g.addColorStop(0.4, 'rgba(255,190,90,0.7)');
    g.addColorStop(1, 'rgba(255,120,30,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    for (let i = 0; i < POOL; i++) {
      const mesh = new THREE.Mesh(geo, mat.clone());
      mesh.visible = false;
      mesh.frustumCulled = false;
      const spark = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      spark.visible = false;
      scene.add(mesh, spark);
      this.list.push({ mesh, spark, t: 0, life: 0 });
    }
  }

  /** Spur von `from` nach `to`; `impact` = Funke am Ende (Treffer oder Wand) */
  shot(from: THREE.Vector3, to: THREE.Vector3, impact = true): void {
    const fx = this.list[this.next];
    this.next = (this.next + 1) % POOL;
    const len = _d.subVectors(to, from).length();
    if (len < 0.05) return;
    fx.mesh.position.copy(from);
    fx.mesh.quaternion.setFromUnitVectors(_z, _d.divideScalar(len));
    fx.mesh.scale.set(1, 1, len);
    fx.mesh.visible = true;
    fx.spark.position.copy(to);
    fx.spark.visible = impact;
    fx.spark.scale.setScalar(0.35);
    fx.t = 0;
    fx.life = LIFE + Math.min(0.08, len * 0.002);
  }

  /** nur ein Lichtblitz (Mündungsfeuer am Autofenster) */
  flash(at: THREE.Vector3, size = 0.5): void {
    const fx = this.list[this.next];
    this.next = (this.next + 1) % POOL;
    fx.mesh.visible = false;
    fx.spark.position.copy(at);
    fx.spark.visible = true;
    fx.spark.scale.setScalar(size);
    fx.t = 0;
    fx.life = 0.06;
  }

  update(dt: number): void {
    for (const fx of this.list) {
      if (!fx.mesh.visible && !fx.spark.visible) continue;
      fx.t += dt;
      const k = 1 - fx.t / fx.life;
      if (k <= 0) { fx.mesh.visible = false; fx.spark.visible = false; continue; }
      (fx.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * k;
      (fx.spark.material as THREE.SpriteMaterial).opacity = k;
      fx.spark.scale.setScalar(0.35 + (1 - k) * 0.25);
    }
  }
}
