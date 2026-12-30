import * as THREE from 'three';
import { moving } from './blending';
import type { CharKind } from './characters';
import type { RigCharacter } from './rig';
import { sacMaterial } from './shiftArms';

/**
 * Was die besonderen Gegner der LETZTEN SCHICHT von gewöhnlichen Zombies unterscheidet, an die Knochen gehängt: der
 * Kehlsack des Speiers, die Zysten des Bersters, Helm und Warnweste des Vorarbeiters. So erkennt man sie im Dunkeln.
 * Maße im Modellraum (Blick nach +z, Füße bei 0).
 */
export interface Growth {
  /** 0 = ruhig … 1 = gleich so weit */
  set(k: number): void;
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
let ball: THREE.BufferGeometry | null = null;
const mats = new Map<string, THREE.ShaderMaterial>();
/** Ruhig oder kurz vor dem Platzen: zwei Materialien je Farbe reichen für alle Gegner */
const sac = (c: number, hot: boolean) => {
  const key = `${c}:${hot}`;
  let m = mats.get(key);
  if (!m) {
    mats.set(key, (m = sacMaterial(c)));
    m.uniforms.uFast.value = hot ? 1 : 0;
    m.uniforms.uK.value = hot ? 1.9 : 0.85;
  }
  return m;
};
const lacquer = new Map<number, THREE.MeshStandardMaterial>();
const paint = (c: number, rough = 0.45, glow = 0) => {
  let m = lacquer.get(c);
  if (!m) lacquer.set(c, (m = moving(new THREE.MeshStandardMaterial({ color: c, roughness: rough, emissive: glow ? c : 0, emissiveIntensity: glow }))));
  return m;
};

type Blob = readonly [bone: string, x: number, y: number, z: number, r: number, sy?: number];
const SPIT: Blob[] = [
  ['neck_01', 0, 1.46, 0.1, 0.105, 1.15],
  ['neck_01', 0.075, 1.43, 0.075, 0.06],
  ['neck_01', -0.08, 1.45, 0.07, 0.055],
  ['spine_03', 0.05, 1.33, 0.135, 0.05],
  ['Head', 0.06, 1.55, 0.09, 0.032],
];
const BURST: Blob[] = [
  ['spine_02', 0.02, 1.12, 0.13, 0.13, 1.1],
  ['spine_02', -0.11, 1.06, 0.1, 0.075],
  ['spine_03', 0.13, 1.28, 0.08, 0.08],
  ['spine_03', 0, 1.32, -0.14, 0.15, 1.15],
  ['spine_03', 0.13, 1.22, -0.12, 0.09],
  ['spine_03', -0.14, 1.25, -0.12, 0.1],
  ['spine_02', 0.03, 1.08, -0.13, 0.08],
  ['Head', -0.05, 1.64, -0.08, 0.055],
];

export function growthFor(kind: CharKind, rig: RigCharacter): Growth | null {
  if (kind === 'zombie_spit' || kind === 'zombie_burst') {
    ball ??= new THREE.IcosahedronGeometry(1, 3);
    const col = kind === 'zombie_spit' ? 0x6dff10 : 0xff3c04,
      list: { mesh: THREE.Mesh; r: number; sy: number }[] = [];
    for (const [bone, x, y, z, r, sy = 1] of kind === 'zombie_spit' ? SPIT : BURST) {
      const holder = new THREE.Group(),
        mesh = new THREE.Mesh(ball, sac(col, false));
      mesh.scale.set(r, r * sy, r);
      holder.add(mesh);
      if (rig.attach(holder, bone, V(x, y, z))) list.push({ mesh, r, sy });
    }
    let was = -1;
    return {
      set(k) {
        if (k === was) return;
        was = k;
        for (const b of list) {
          const s = b.r * (1 + 0.55 * k);
          b.mesh.scale.set(s, s * b.sy, s);
          b.mesh.material = sac(col, k > 0.3);
        }
      },
    };
  }
  if (kind === 'zombie_boss') {
    // Schutzhelm mit Krempe und Stirnlampe
    const hat = new THREE.Group(),
      shell = [
        [0, 0.135],
        [0.05, 0.13],
        [0.1, 0.105],
        [0.132, 0.055],
        [0.14, 0],
        [0.17, -0.008],
        [0.172, -0.018],
        [0.138, -0.012],
      ].reverse().map(([x, y]) => new THREE.Vector2(x, y));
    const dome = new THREE.Mesh(new THREE.LatheGeometry(shell, 28), paint(0xe6a013, 0.32));
    const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.012, 24, 1, false, -Math.PI / 2, Math.PI), paint(0xe6a013, 0.32));
    peak.position.set(0, -0.012, 0.085);
    const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.013, 6, 20, Math.PI), paint(0xc07f0c, 0.4));
    ridge.rotation.y = Math.PI / 2;
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.03, 16).rotateX(Math.PI / 2), paint(0xfff2d0, 0.3, 6));
    lamp.position.set(0, 0.05, 0.14);
    hat.add(dome, peak, ridge, lamp);
    const c = rig.crown,
      k = (c.w + 0.012) / 0.128;
    hat.scale.setScalar(k);
    const holder = new THREE.Group();
    holder.add(hat);
    rig.attach(holder, 'Head', V(c.x, c.y - 0.115 * k, c.z), new THREE.Euler(-0.1, 0, 0.07));
    return { set() {} };
  }
  return null;
}
