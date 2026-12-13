// Schmuck: Halskette aus einzelnen Gliedern (liegt um den Hals und fällt vorne auf die Brust) und Ohrringe
// (Creolen bei Frauen, Stecker bei Männern). Hals und Ohrläppchen werden am Körpermodell gesucht.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Jewelry, Outfit } from './CharacterModel';

const hash = (t: string) => { let h = 5; for (const ch of t) h = (h * 37 + ch.charCodeAt(0)) | 0; return Math.abs(h); };

export function jewelryOf(o: Outfit): Jewelry {
  if (o.jewelry) return o.jewelry;
  const h = hash(`${o.hair}|${o.jacket}|${o.accent}`) % 100;
  if ((o.body ?? 'm') === 'f') return h < 35 ? 'earrings' : h < 50 ? 'both' : h < 58 ? 'chain' : 'none';
  return h < 18 ? 'chain' : h < 24 ? 'both' : 'none';
}
export const goldJewelry = (o: Outfit) => hash(o.skin + o.pants) % 3 !== 0;

let mats: { gold: THREE.MeshStandardMaterial; silver: THREE.MeshStandardMaterial } | null = null;
export function jewelryMaterials() {
  if (!mats) mats = {
    gold: new THREE.MeshStandardMaterial({ color: '#e3b65c', metalness: 1, roughness: 0.2 }),
    silver: new THREE.MeshStandardMaterial({ color: '#d9dadf', metalness: 1, roughness: 0.18 }),
  };
  return mats;
}

const clean = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  return n;
};

/** Halskette (Figurenraum, Ruhelage). `neckY` = Halsansatz, `lift` = Abstand über Haut/Stoff */
export function chainGeometry(rest: Float32Array, neckY: number, lift: number): THREE.BufferGeometry | null {
  // Querschnitt des Halses knapp über dem Ansatz
  const y0 = neckY + 0.012;
  let n = 0;
  const c = new THREE.Vector3();
  const pts: number[] = [];
  for (let i = 0; i < rest.length; i += 3) {
    if (Math.abs(rest[i + 1] - y0) > 0.012 || Math.abs(rest[i]) > 0.09) continue;
    c.x += rest[i]; c.z += rest[i + 2]; n++;
    pts.push(i);
  }
  if (n < 8) return null;
  c.divideScalar(n);
  let rx = 0, rz = 0;
  for (const i of pts) { rx = Math.max(rx, Math.abs(rest[i] - c.x)); rz = Math.max(rz, Math.abs(rest[i + 2] - c.z)); }
  if (rx < 0.03 || rx > 0.09) return null;
  rx += 0.01; rz += 0.01;
  // Pfad: hinten am Hals, vorne bis auf die Brust; vorne auf die Körperoberfläche gelegt
  const N = 72;
  const path: THREE.Vector3[] = [];
  for (let k = 0; k < N; k++) {
    const t = (k / N) * Math.PI * 2;
    const f = Math.pow((1 + Math.cos(t)) / 2, 2.2);
    const p = new THREE.Vector3(c.x + rx * Math.sin(t) * (1 + f * 0.25), y0 - 0.004 - 0.075 * f, c.z + rz * Math.cos(t));
    if (Math.cos(t) > 0) {
      let zs = -Infinity;
      for (let i = 0; i < rest.length; i += 3) {
        if (Math.abs(rest[i] - p.x) > 0.012 || Math.abs(rest[i + 1] - p.y) > 0.012) continue;
        if (rest[i + 2] > zs) zs = rest[i + 2];
      }
      if (zs > -Infinity) p.z = Math.max(p.z, zs + lift * (1 + 0.6 * f));
    }
    path.push(p);
  }
  const curve = new THREE.CatmullRomCurve3(path, true);
  const len = curve.getLength();
  const count = Math.floor(len / 0.0062);
  const links: THREE.BufferGeometry[] = [];
  const base = new THREE.TorusGeometry(0.0034, 0.00085, 4, 10).scale(1.45, 1, 1);
  const tan = new THREE.Vector3(), up = new THREE.Vector3(), bi = new THREE.Vector3(), m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const u = i / count;
    const p = curve.getPointAt(u);
    curve.getTangentAt(u, tan);
    // Glied-Ebene: abwechselnd flach auf der Haut und senkrecht dazu
    const out = new THREE.Vector3(p.x - c.x, 0, p.z - c.z).normalize();
    bi.crossVectors(tan, out).normalize();
    up.crossVectors(bi, tan).normalize();
    if (i % 2) m.makeBasis(tan, bi, up); else m.makeBasis(tan, up, bi.clone().negate());
    m.setPosition(p);
    links.push(clean(base.clone().applyMatrix4(m)));
  }
  // kleiner Anhänger vorne (Plättchen)
  const front = curve.getPointAt(0);
  const tag = new THREE.CylinderGeometry(0.008, 0.008, 0.0016, 20).rotateX(Math.PI / 2).translate(front.x, front.y - 0.012, front.z + 0.002);
  links.push(clean(tag));
  return mergeGeometries(links);
}

/** Ohrringe an beiden Ohrläppchen (Figurenraum): Creolen oder Stecker */
export function earringGeometry(rest: Float32Array, head: THREE.Box3, eyes: THREE.Vector3, hoops: boolean): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [1, -1]) {
    // äußerste Punkte des Kopfes zwischen Augen- und Kinnhöhe = Ohr; deren tiefster Punkt = Ohrläppchen
    let maxX = 0;
    for (let i = 0; i < rest.length; i += 3) {
      const x = rest[i] * side, y = rest[i + 1];
      if (y < eyes.y - 0.08 || y > eyes.y + 0.02 || rest[i + 2] < head.min.z || rest[i + 2] > head.max.z) continue;
      if (x > maxX) maxX = x;
    }
    if (maxX < 0.04) continue;
    let lobe: THREE.Vector3 | null = null;
    for (let i = 0; i < rest.length; i += 3) {
      const x = rest[i] * side, y = rest[i + 1];
      if (x < maxX - 0.014 || y < eyes.y - 0.09 || y > eyes.y + 0.02) continue;
      if (!lobe || y < lobe.y) lobe = new THREE.Vector3(rest[i], y, rest[i + 2]);
    }
    if (!lobe) continue;
    if (hoops) {
      const r = 0.0095;
      parts.push(clean(new THREE.TorusGeometry(r, 0.0012, 6, 28).rotateY(Math.PI / 2).translate(lobe.x - side * 0.002, lobe.y - r + 0.004, lobe.z)));
    } else {
      parts.push(clean(new THREE.SphereGeometry(0.0024, 10, 8).translate(lobe.x + side * 0.001, lobe.y + 0.004, lobe.z)));
    }
  }
  return parts.length ? mergeGeometries(parts) : null;
}
