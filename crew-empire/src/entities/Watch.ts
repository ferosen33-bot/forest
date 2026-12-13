// Armbanduhr am linken Handgelenk: Gehäuse mit Lünette, Zifferblatt (Indizes, Zeiger) unter Glas, Krone
// und Armband (Leder oder Stahl). Das Handgelenk wird am Körpermodell ausgemessen, damit das Band anliegt.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Outfit } from './CharacterModel';

/** Uhr: gewählt, sonst für Passanten fest aus dem Aussehen (etwa jeder Dritte) */
export function wearsWatch(o: Outfit): boolean {
  if (o.watch !== undefined) return o.watch;
  let h = 7;
  for (const ch of `${o.pants}|${o.shoes}|${o.skin}`) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(h) % 3 === 0;
}

export interface WristFit { center: THREE.Vector3; axis: THREE.Vector3; ry: number; rz: number }

/** Querschnitt des linken Handgelenks (Ruhelage, Figurenraum): Mitte und Halbachsen */
export function measureWrist(rest: Float32Array, wrist: THREE.Vector3, elbow: THREE.Vector3): WristFit | null {
  const axis = wrist.clone().sub(elbow).normalize();
  const c = wrist.clone().addScaledVector(axis, -0.045);
  let n = 0;
  const sum = new THREE.Vector3();
  const pts: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i < rest.length; i += 3) {
    v.set(rest[i], rest[i + 1], rest[i + 2]);
    const d = v.clone().sub(c);
    if (Math.abs(d.dot(axis)) > 0.024) continue;
    if (d.lengthSq() > 0.06 * 0.06) continue;
    pts.push(v.clone());
    sum.add(v);
    n++;
  }
  if (n < 6) return null;
  const center = sum.divideScalar(n);
  // auf die Querschnittsebene projizieren, Mitte auf die Achse legen
  center.addScaledVector(axis, c.clone().sub(center).dot(axis));
  let ry = 0, rz = 0;
  for (const p of pts) { ry = Math.max(ry, Math.abs(p.y - center.y)); rz = Math.max(rz, Math.abs(p.z - center.z)); }
  if (ry < 0.01 || rz < 0.01) return null;
  return { center, axis, ry, rz };
}

let dialTex: THREE.CanvasTexture | null = null;
function dialTexture(): THREE.CanvasTexture {
  if (dialTex) return dialTex;
  const S = 256, c = S / 2;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const bg = g.createRadialGradient(c * 0.8, c * 0.7, 10, c, c, c);
  bg.addColorStop(0, '#20314a');
  bg.addColorStop(1, '#0b1220');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);
  // Minutenring und Indizes
  g.strokeStyle = '#e8e8ea';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2, big = i % 5 === 0;
    g.lineWidth = big ? 7 : 2;
    const r0 = big ? c * 0.68 : c * 0.84, r1 = c * 0.92;
    g.beginPath();
    g.moveTo(c + Math.sin(a) * r0, c - Math.cos(a) * r0);
    g.lineTo(c + Math.sin(a) * r1, c - Math.cos(a) * r1);
    g.stroke();
  }
  // Zeiger: 10:10
  const hand = (a: number, len: number, w: number, col: string) => {
    g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
    g.beginPath(); g.moveTo(c - Math.sin(a) * len * 0.15, c + Math.cos(a) * len * 0.15); g.lineTo(c + Math.sin(a) * len, c - Math.cos(a) * len); g.stroke();
  };
  hand((10 / 12) * Math.PI * 2 + (10 / 60) * (Math.PI / 6), c * 0.5, 9, '#f2f2f4');
  hand((10 / 60) * Math.PI * 2, c * 0.78, 6, '#f2f2f4');
  hand((38 / 60) * Math.PI * 2, c * 0.85, 2, '#e8432e');
  g.fillStyle = '#d8d8dc';
  g.beginPath(); g.arc(c, c, 7, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#c9c9cd';
  g.font = 'bold 20px sans-serif';
  g.textAlign = 'center';
  g.fillText('SOLARA', c, c * 0.62);
  dialTex = new THREE.CanvasTexture(cv);
  dialTex.colorSpace = THREE.SRGBColorSpace;
  dialTex.anisotropy = 4;
  return dialTex;
}

let mats: { steel: THREE.MeshStandardMaterial; leather: THREE.MeshStandardMaterial; dial: THREE.MeshPhysicalMaterial } | null = null;
export function watchMaterials() {
  if (!mats) {
    mats = {
      steel: new THREE.MeshStandardMaterial({ color: '#d4d5d8', metalness: 1, roughness: 0.22 }),
      leather: new THREE.MeshStandardMaterial({ color: '#3a2416', metalness: 0, roughness: 0.62 }),
      dial: new THREE.MeshPhysicalMaterial({ map: dialTexture(), roughness: 0.5, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }),
    };
  }
  return mats;
}

const plain = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g;
  if (!n.getAttribute('uv')) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.getAttribute('position').count * 2), 2));
  return n;
};

/**
 * Geometrie im Figurenraum (Ruhelage, linker Arm entlang +x, Handrücken oben).
 * Rückgabe: Metallteile, Armband, Zifferblatt.
 */
export function watchGeometry(fit: WristFit, steelBand: boolean): { metal: THREE.BufferGeometry; band: THREE.BufferGeometry | null; dial: THREE.BufferGeometry } {
  const { center, ry, rz } = fit;
  // Basis: x = Armachse, y = Handrücken, z = quer
  const ax = fit.axis.clone();
  const up = new THREE.Vector3(0, 1, 0).addScaledVector(ax, -ax.y).normalize();
  const side = new THREE.Vector3().crossVectors(ax, up);
  const basis = new THREE.Matrix4().makeBasis(ax, up, side).setPosition(center);
  const metal: THREE.BufferGeometry[] = [];
  const band: THREE.BufferGeometry[] = [];
  const R = 0.0175, top = ry + 0.0035;
  // Armband: flacher Ring um das Handgelenk (etwas weiter als der Arm)
  const ring = new THREE.TorusGeometry(1, 0.12, 8, 48).rotateY(Math.PI / 2).scale(0.0095 / 0.12, ry + 0.0012, rz + 0.0012);
  (steelBand ? metal : band).push(ring);
  if (steelBand) {
    // Glieder angedeutet: feine Querrillen als zweiter, minimal größerer Ring mit Lücken
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const seg = new THREE.BoxGeometry(0.0185, 0.0012, 0.0016)
        .rotateX(a)
        .translate(0, Math.cos(a) * (ry + 0.0038), Math.sin(a) * (rz + 0.0038));
      metal.push(seg);
    }
  }
  // Gehäuse, Lünette, Krone
  const caseG = new THREE.CylinderGeometry(R, R * 1.04, 0.0085, 32).translate(0, top + 0.004, 0);
  const bezel = new THREE.TorusGeometry(R * 0.97, 0.0016, 8, 32).rotateX(Math.PI / 2).translate(0, top + 0.0085, 0);
  const crown = new THREE.CylinderGeometry(0.0022, 0.0022, 0.004, 12).rotateZ(Math.PI / 2).translate(R + 0.0018, top + 0.004, 0);
  // Bandanstöße oben und unten
  for (const s of [1, -1]) metal.push(new THREE.BoxGeometry(0.019, 0.004, 0.006).translate(0, top + 0.001, s * (R + 0.0015)));
  metal.push(caseG, bezel, crown);
  const dial = new THREE.CircleGeometry(R * 0.9, 32).rotateX(-Math.PI / 2).translate(0, top + 0.0087, 0);
  const tr = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => plain(g).applyMatrix4(basis)))!;
  return { metal: tr(metal), band: band.length ? tr(band) : null, dial: tr([dial]) };
}
