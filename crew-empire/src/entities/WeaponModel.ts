// Waffen-Modelle und Mündungsfeuer.
// Echte Modelle aus weapons.glb (Poly Haven + Quaternius, CC0); fehlt die Datei, einfache Formen.
// Ursprung = Griff in der Hand, Lauf zeigt nach +z, Oberseite nach +y.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WeaponId } from '../game/Weapons';
import { Models } from '../world/Models';

/** Vorlage aus weapons.glb: Knoten (Griff im Ursprung) + Mündung im Waffenraum */
const assetCache = new Map<WeaponId, { node: THREE.Object3D; muzzle: THREE.Vector3 } | null>();
function asset(id: WeaponId): { node: THREE.Object3D; muzzle: THREE.Vector3 } | null {
  if (assetCache.has(id)) return assetCache.get(id)!;
  const scene = Models.weapons?.scene;
  const src = scene?.getObjectByName(id);
  if (!scene || !src) return null; // noch nicht geladen → nicht merken, später erneut versuchen
  const node = src.clone(true);
  node.position.set(0, 0, 0);
  node.quaternion.identity();
  node.scale.setScalar(1);
  node.updateMatrixWorld(true);
  const m = node.getObjectByName(id + '_muzzle');
  const muzzle = m ? node.worldToLocal(m.getWorldPosition(new THREE.Vector3())) : new THREE.Vector3(0, 0.05, 0.3);
  m?.removeFromParent();
  node.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    // Quaternius-Farben: Metallteile glänzend, Kunststoff matt
    if (!mat.map && /metal/i.test(mat.name)) { mat.metalness = 0.85; mat.roughness = 0.34; }
    else if (!mat.map && /black|grey|main/i.test(mat.name)) { mat.metalness = 0.15; mat.roughness = 0.55; }
    else if (!mat.map && /wood/i.test(mat.name)) { mat.metalness = 0; mat.roughness = 0.5; }
  });
  const a = { node, muzzle };
  assetCache.set(id, a);
  return a;
}

interface Part { g: THREE.BufferGeometry; m: 'metal' | 'poly' | 'wood' | 'bat' | 'grip' }

let mats: Record<Part['m'], THREE.MeshStandardMaterial> | null = null;
function materials(): Record<Part['m'], THREE.MeshStandardMaterial> {
  return mats ??= {
    metal: new THREE.MeshStandardMaterial({ color: '#2a2c31', roughness: 0.32, metalness: 0.85 }),
    poly: new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.62, metalness: 0.1 }),
    wood: new THREE.MeshStandardMaterial({ color: '#6b3f22', roughness: 0.5, metalness: 0 }),
    bat: new THREE.MeshStandardMaterial({ color: '#d2a46a', roughness: 0.45, metalness: 0 }),
    grip: new THREE.MeshStandardMaterial({ color: '#1c1c1c', roughness: 0.9, metalness: 0 }),
  };
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  return g.translate(x, y, z);
};
/** Zylinder entlang z */
const tube = (r0: number, r1: number, len: number, x: number, y: number, z0: number, seg = 10): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(r1, r0, len, seg).rotateX(Math.PI / 2).translate(x, y, z0 + len / 2);

function parts(id: WeaponId): { parts: Part[]; muzzle: number[] } {
  switch (id) {
    case 'bat':
      return { muzzle: [0, 0, 0.7], parts: [
        { m: 'bat', g: tube(0.017, 0.038, 0.62, 0, 0, 0.08, 12) },
        { m: 'bat', g: new THREE.SphereGeometry(0.038, 12, 8).scale(1, 1, 0.5).translate(0, 0, 0.7) },
        { m: 'grip', g: tube(0.018, 0.018, 0.2, 0, 0, -0.12, 10) },
        { m: 'bat', g: tube(0.026, 0.026, 0.02, 0, 0, -0.14, 10) },
      ] };
    case 'pistol':
      return { muzzle: [0, 0.055, 0.17], parts: [
        { m: 'poly', g: box(0.03, 0.1, 0.05, 0, -0.025, -0.01, 0.22) },
        { m: 'metal', g: box(0.03, 0.036, 0.19, 0, 0.055, 0.07) },
        { m: 'poly', g: box(0.028, 0.022, 0.15, 0, 0.026, 0.07) },
        { m: 'poly', g: box(0.008, 0.03, 0.04, 0, 0.0, 0.05) },
      ] };
    case 'shotgun':
      return { muzzle: [0, 0.035, 0.62], parts: [
        { m: 'metal', g: tube(0.013, 0.013, 0.5, 0, 0.035, 0.11, 10) },
        { m: 'metal', g: tube(0.011, 0.011, 0.34, 0, 0.005, 0.12, 8) },
        { m: 'wood', g: box(0.042, 0.04, 0.17, 0, 0.004, 0.32) },
        { m: 'metal', g: box(0.042, 0.062, 0.2, 0, 0.025, 0.02) },
        { m: 'wood', g: box(0.038, 0.06, 0.12, 0, -0.03, -0.09, -0.35) },
        { m: 'wood', g: box(0.04, 0.085, 0.22, 0, -0.035, -0.24, -0.12) },
      ] };
    case 'smg':
      return { muzzle: [0, 0.03, 0.33], parts: [
        { m: 'poly', g: box(0.045, 0.068, 0.26, 0, 0.03, 0.06) },
        { m: 'metal', g: tube(0.011, 0.011, 0.12, 0, 0.032, 0.2, 8) },
        { m: 'metal', g: box(0.028, 0.15, 0.034, 0, -0.07, 0.1, 0.08) },
        { m: 'poly', g: box(0.032, 0.09, 0.045, 0, -0.03, -0.01, 0.25) },
        { m: 'metal', g: box(0.012, 0.012, 0.18, 0.012, 0.02, -0.15) },
        { m: 'metal', g: box(0.012, 0.012, 0.18, -0.012, 0.02, -0.15) },
        { m: 'poly', g: box(0.04, 0.06, 0.02, 0, 0.02, -0.24) },
      ] };
    case 'rifle':
      return { muzzle: [0, 0.035, 0.66], parts: [
        { m: 'poly', g: box(0.046, 0.075, 0.32, 0, 0.03, 0.05) },
        { m: 'poly', g: box(0.05, 0.06, 0.2, 0, 0.032, 0.3) },
        { m: 'metal', g: tube(0.01, 0.01, 0.24, 0, 0.034, 0.4, 8) },
        { m: 'metal', g: tube(0.014, 0.014, 0.05, 0, 0.034, 0.61, 8) },
        { m: 'metal', g: box(0.03, 0.17, 0.05, 0, -0.08, 0.13, 0.25) },
        { m: 'poly', g: box(0.032, 0.09, 0.045, 0, -0.03, -0.02, 0.25) },
        { m: 'poly', g: box(0.04, 0.09, 0.24, 0, 0.0, -0.24, -0.06) },
        { m: 'metal', g: box(0.016, 0.03, 0.1, 0, 0.083, 0.03) },
      ] };
    default:
      return { muzzle: [0, 0, 0], parts: [] };
  }
}

const geoCache = new Map<WeaponId, { geos: [Part['m'], THREE.BufferGeometry][]; muzzle: THREE.Vector3 }>();

let flashMat: THREE.SpriteMaterial | null = null;
function flashTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,235,1)');
  g.addColorStop(0.25, 'rgba(255,214,120,0.95)');
  g.addColorStop(0.6, 'rgba(255,140,40,0.35)');
  g.addColorStop(1, 'rgba(255,90,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  // Strahlen
  x.globalCompositeOperation = 'lighter';
  x.strokeStyle = 'rgba(255,220,150,0.8)';
  x.lineWidth = 3;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    x.beginPath();
    x.moveTo(32, 32);
    x.lineTo(32 + Math.cos(a) * 30, 32 + Math.sin(a) * 30);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Waffe als Gruppe; `userData.muzzle` = Mündung (lokal), `userData.flash` = Mündungsfeuer (Sprite) */
export function createWeapon(id: WeaponId): THREE.Group | null {
  if (id === 'fists') return null;
  const a = asset(id);
  if (a) {
    const grp = new THREE.Group();
    grp.name = `weapon-${id}`;
    grp.add(a.node.clone(true));
    grp.userData.muzzle = a.muzzle.clone();
    addFlash(grp, id, a.muzzle);
    return grp;
  }
  let c = geoCache.get(id);
  if (!c) {
    const { parts: ps, muzzle } = parts(id);
    const by = new Map<Part['m'], THREE.BufferGeometry[]>();
    for (const p of ps) {
      const list = by.get(p.m) ?? [];
      list.push(p.g.index ? p.g.toNonIndexed() : p.g);
      by.set(p.m, list);
    }
    const geos: [Part['m'], THREE.BufferGeometry][] = [];
    for (const [m, list] of by) {
      const g = mergeGeometries(list, false);
      if (g) geos.push([m, g]);
    }
    c = { geos, muzzle: new THREE.Vector3(...muzzle) };
    geoCache.set(id, c);
  }
  const grp = new THREE.Group();
  grp.name = `weapon-${id}`;
  const M = materials();
  for (const [m, g] of c.geos) {
    const mesh = new THREE.Mesh(g, M[m]);
    mesh.castShadow = true;
    grp.add(mesh);
  }
  grp.userData.muzzle = c.muzzle.clone();
  addFlash(grp, id, c.muzzle);
  return grp;
}

function addFlash(grp: THREE.Group, id: WeaponId, muzzle: THREE.Vector3): void {
  if (id === 'bat') return;
  flashMat ??= new THREE.SpriteMaterial({ map: flashTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const f = new THREE.Sprite(flashMat);
  f.position.copy(muzzle).add(new THREE.Vector3(0, 0, 0.05));
  f.scale.setScalar(id === 'pistol' ? 0.28 : 0.42);
  f.visible = false;
  grp.add(f);
  grp.userData.flash = f;
}
