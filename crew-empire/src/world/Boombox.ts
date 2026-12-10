// Boombox: ein tragbarer Lautsprecher, den Spieler irgendwo hinstellen. Alle in der Nähe hören
// das Radio – mit Abstand leiser. Das Modell wippt im Takt (100 BPM).
import * as THREE from 'three';

/** Hörweite in Metern */
export const BOOMBOX_RANGE = 35;

const body = new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.45, metalness: 0.3 });
const trim = new THREE.MeshStandardMaterial({ color: 0xc9ccd4, roughness: 0.25, metalness: 0.9 });
const cone = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.8 });
const eq = new THREE.MeshStandardMaterial({ color: 0x220816, emissive: 0xff3d8b, emissiveIntensity: 2.2 });

function model(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.castShadow = true;
    g.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(0.64, 0.34, 0.2), body, 0, 0.17, 0);
  for (const sx of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.105, 0.105, 0.02, 20), cone, sx * 0.18, 0.17, 0.1, Math.PI / 2);
    add(new THREE.TorusGeometry(0.108, 0.012, 6, 24), trim, sx * 0.18, 0.17, 0.112);
    add(new THREE.CylinderGeometry(0.03, 0.03, 0.025, 12), trim, sx * 0.18, 0.17, 0.115, Math.PI / 2);
  }
  add(new THREE.BoxGeometry(0.13, 0.05, 0.01), eq, 0, 0.24, 0.102);
  add(new THREE.BoxGeometry(0.13, 0.035, 0.01), trim, 0, 0.1, 0.102);
  const handle = add(new THREE.TorusGeometry(0.2, 0.018, 6, 20, Math.PI), trim, 0, 0.34, 0);
  handle.scale.set(1, 0.55, 1);
  const ant = add(new THREE.CylinderGeometry(0.005, 0.005, 0.42, 5), trim, 0.26, 0.5, -0.05);
  ant.rotation.z = -0.35;
  return g;
}

export interface BoomboxSource {
  x: number;
  y: number;
  z: number;
}

export class Boomboxes {
  private pool: THREE.Group[] = [];
  private t = 0;

  constructor(private scene: THREE.Scene) {}

  /** Modelle an die Quellen setzen und die Lautstärke (0..1) für den Hörer liefern */
  update(dt: number, sources: readonly BoomboxSource[], listener: THREE.Vector3): number {
    this.t += dt;
    while (this.pool.length < sources.length) {
      const g = model();
      this.scene.add(g);
      this.pool.push(g);
    }
    const beat = Math.pow(Math.max(0, Math.sin(this.t * Math.PI * (100 / 60))), 6);
    let vol = 0;
    this.pool.forEach((g, i) => {
      const s = sources[i];
      g.visible = !!s;
      if (!s) return;
      g.position.set(s.x, s.y, s.z);
      g.rotation.y = i * 1.3;
      g.scale.setScalar(1.25 * (1 + beat * 0.05));
      const d = Math.hypot(s.x - listener.x, s.y - listener.y, s.z - listener.z);
      vol = Math.max(vol, 1 - d / BOOMBOX_RANGE);
    });
    eq.emissiveIntensity = 1.2 + beat * 2.5;
    return Math.max(0, Math.min(1, vol));
  }
}
