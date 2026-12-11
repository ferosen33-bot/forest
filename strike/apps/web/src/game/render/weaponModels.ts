import * as THREE from 'three';
import type { WeaponDef } from '@strike/shared';

/**
 * Prozedurale Waffenmodelle (eigene Designs, aus Grundkörpern zusammengesetzt).
 * Koordinaten: Lauf zeigt nach -Z, Ursprung am Griff; ein Objekt „muzzle“ markiert die Mündung.
 */

const cache = new Map<string, THREE.MeshStandardMaterial>();
function m(color: number, rough: number, metal: number) {
  const k = `${color}:${rough}:${metal}`;
  let x = cache.get(k);
  if (!x) cache.set(k, (x = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })));
  return x;
}

function b(g: THREE.Group, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rx;
  g.add(mesh);
  return mesh;
}
function cyl(g: THREE.Group, r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, seg = 12) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

export function buildWeaponModel(def: WeaponDef, firstPerson: boolean): THREE.Group {
  const g = new THREE.Group();
  g.name = `weapon:${def.id}`;
  const body = m(def.visual.color, 0.45, 0.6);
  const acc = m(def.visual.accent, 0.5, 0.3);
  const dark = m(0x15171a, 0.35, 0.8);
  const grip = m(0x1e1f22, 0.8, 0.1);
  const L = def.visual.length;
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  const seg = firstPerson ? 16 : 8;
  switch (def.visual.body) {
    case 'pistol': {
      b(g, 0.035, 0.035, L * 0.9, body, 0, 0.06, -L * 0.35); // Schlitten
      b(g, 0.032, 0.025, L * 0.75, dark, 0, 0.03, -L * 0.3);
      b(g, 0.03, 0.1, 0.045, grip, 0, -0.02, 0.02, 0.25); // Griff
      b(g, 0.008, 0.03, 0.04, dark, 0, 0.0, -0.05); // Abzugbügel
      b(g, 0.01, 0.012, 0.01, acc, 0, 0.083, -L * 0.75); // Korn
      if (def.id === 'magnum') cyl(g, 0.012, L * 0.25, dark, 0, 0.06, -L * 0.85, seg);
      muzzle.position.set(0, 0.06, -L * 0.82);
      break;
    }
    case 'smg': {
      b(g, 0.045, 0.06, L * 0.55, body, 0, 0.05, -L * 0.3);
      cyl(g, 0.012, L * 0.35, dark, 0, 0.055, -L * 0.72, seg);
      b(g, 0.03, 0.09, 0.04, grip, 0, -0.03, 0.0, 0.2);
      b(g, 0.025, 0.13, 0.035, dark, 0, -0.04, -0.17, -0.1); // Magazin
      b(g, 0.03, 0.03, 0.18, acc, 0, 0.06, 0.13); // Schulterstütze
      b(g, 0.012, 0.03, 0.02, dark, 0, 0.095, -0.1); // Visier
      muzzle.position.set(0, 0.055, -L * 0.9);
      break;
    }
    case 'rifle':
    case 'dmr': {
      b(g, 0.05, 0.07, L * 0.45, body, 0, 0.05, -L * 0.22); // Gehäuse
      b(g, 0.055, 0.06, L * 0.25, acc, 0, 0.045, -L * 0.55); // Handschutz
      cyl(g, 0.012, L * 0.3, dark, 0, 0.055, -L * 0.8, seg);
      b(g, 0.03, 0.1, 0.04, grip, 0, -0.03, 0.02, 0.25);
      const curved = def.id === 'ak';
      const mag = b(g, 0.028, 0.16, 0.05, curved ? acc : dark, 0, -0.06, -0.12, curved ? -0.35 : -0.1);
      mag.position.z = curved ? -0.13 : -0.12;
      b(g, 0.04, 0.07, 0.22, curved ? acc : body, 0, 0.035, 0.15); // Schaft
      b(g, 0.014, 0.025, 0.24, dark, 0, 0.1, -0.2); // Schiene
      if (def.visual.body === 'dmr' || def.zoom) {
        cyl(g, 0.022, 0.2, dark, 0, 0.13, -0.18, seg);
        cyl(g, 0.026, 0.03, dark, 0, 0.13, -0.29, seg);
      } else {
        b(g, 0.03, 0.035, 0.05, dark, 0, 0.125, -0.1); // Visier
      }
      muzzle.position.set(0, 0.055, -L * 0.95);
      break;
    }
    case 'shotgun': {
      b(g, 0.05, 0.07, L * 0.35, body, 0, 0.05, -L * 0.15);
      cyl(g, 0.017, L * 0.6, dark, 0, 0.065, -L * 0.62, seg);
      cyl(g, 0.016, L * 0.45, dark, 0, 0.032, -L * 0.55, seg); // Röhrenmagazin
      b(g, 0.05, 0.05, 0.16, acc, 0, 0.035, -L * 0.5); // Pumpe
      b(g, 0.03, 0.1, 0.04, grip, 0, -0.03, 0.02, 0.25);
      b(g, 0.045, 0.08, 0.24, acc, 0, 0.03, 0.16);
      muzzle.position.set(0, 0.065, -L * 0.93);
      break;
    }
    case 'sniper': {
      b(g, 0.05, 0.07, L * 0.4, body, 0, 0.05, -L * 0.2);
      cyl(g, 0.014, L * 0.48, dark, 0, 0.058, -L * 0.68, seg);
      cyl(g, 0.022, 0.06, dark, 0, 0.058, -L * 0.95, seg); // Mündungsbremse
      b(g, 0.03, 0.1, 0.04, grip, 0, -0.03, 0.02, 0.25);
      b(g, 0.03, 0.08, 0.06, dark, 0, -0.035, -0.12);
      b(g, 0.05, 0.09, 0.28, acc, 0, 0.03, 0.17); // Schaft
      cyl(g, 0.028, 0.32, dark, 0, 0.14, -0.14, seg); // Zielfernrohr
      cyl(g, 0.034, 0.05, dark, 0, 0.14, -0.33, seg);
      cyl(g, 0.032, 0.05, dark, 0, 0.14, 0.03, seg);
      b(g, 0.012, 0.03, 0.06, dark, 0, 0.1, -0.12);
      muzzle.position.set(0, 0.058, -L * 0.99);
      break;
    }
    case 'knife': {
      b(g, 0.025, 0.035, 0.11, grip, 0, 0, 0.0);
      b(g, 0.04, 0.012, 0.018, dark, 0, 0, -0.06); // Parierstange
      const blade = b(g, 0.006, 0.032, 0.17, m(0xc8ccd0, 0.18, 0.95), 0, 0.004, -0.15);
      blade.scale.y = 1;
      b(g, 0.004, 0.012, 0.12, acc, 0, 0.022, -0.13); // Rücken
      muzzle.position.set(0, 0, -0.24);
      break;
    }
    case 'grenade': {
      const col = def.grenade === 'frag' ? 0x3c4a2e : def.grenade === 'flash' ? 0x9aa4ae : 0x5a5e64;
      const can = def.grenade === 'frag' ? new THREE.Mesh(new THREE.SphereGeometry(0.04, seg, seg / 2), m(col, 0.6, 0.3)) : new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.11, seg), m(col, 0.5, 0.5));
      g.add(can);
      b(g, 0.02, 0.025, 0.02, dark, 0, 0.065, 0);
      b(g, 0.008, 0.06, 0.016, m(0xa0a4a8, 0.3, 0.9), 0.022, 0.04, 0); // Bügel
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.003, 6, 12), m(0xd0d0d0, 0.3, 0.9));
      ring.position.set(-0.02, 0.08, 0);
      g.add(ring);
      if (def.grenade !== 'frag') b(g, 0.065, 0.012, 0.065, acc, 0, 0.0, 0);
      muzzle.position.set(0, 0.05, 0);
      break;
    }
  }
  g.add(muzzle);
  return g;
}
