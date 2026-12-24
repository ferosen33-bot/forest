import * as THREE from 'three';
import type { Col, PlaceKit, PlaceMat } from './placeKit';
import { BRASS, DARKWOOD, IRON, STEEL, V, bottles, pot, rnd, stool, type Draw } from './placeBits';

/** Unverwechselbare Orte auf Ironworks: Gießhalle, Frachter am Kai, Werkslok, Werkstor, Hafenbar, Stellwerk, Leitstand. */

const YELLOW = 0xd8a21e,
  RUST = 0x7a4a30,
  NAVY = 0x2a4a6e,
  HULLRED = 0x8e2c20,
  MELT = 0xff7a1c;

/** Schräge Warnstreifen in Gelb/Schwarz (Tafel aus Einzelstreifen, 1 cm dick) */
function hazardStrip(k: PlaceKit, x: number, y: number, z: number, w: number, h: number) {
  k.box('hazard', x, y, z, w, h, 0.012);
}

const furnace: Draw = (k) => {
  // Sockel mit Stahlkante
  k.box('concrete_dark', 0, 0, 0, 3, 0.82, 2.1);
  k.box('metal_dark', 0, 0.82, 0, 3.04, 0.08, 2.14);
  hazardStrip(k, -1.03, 0.62, 1.06, 0.92, 0.16);
  hazardStrip(k, 1.03, 0.62, 1.06, 0.92, 0.16);
  // Schacht: bauchig, nach oben enger; Bandagen mit Nieten
  k.lathe('metal', 0, 0, 0, [[1.13, 0.9], [1.15, 1.7], [1.04, 2.35], [0.98, 3.9], [0.8, 4.7], [0.52, 5.2]], 0xb07a5a, 1, 28);
  for (const [r, y] of [[1.16, 0.95], [1.17, 1.6], [1.05, 2.55], [1.02, 3.25], [1.0, 3.9], [0.82, 4.68]] as const) {
    k.cyl('metal', 0, y, 0, r + 0.025, r + 0.025, 0.11, 0x6e6660, 1, 28);
    if (k.detail >= 0.5) for (let i = 0; i < 20; i++) k.sphere('metal_dark', Math.sin(i * 0.31416) * (r + 0.03), y + 0.055, Math.cos(i * 0.31416) * (r + 0.03), 0.022, 0x9a8a80, 1, 0);
  }
  // Heißwindring mit Düsenstöcken
  k.add('metal', new THREE.TorusGeometry(1.32, 0.13, 10, 36).scale(1, 0.8, 1).rotateX(Math.PI / 2).translate(0, 2.2, 0), 0xb0683c);
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * 0.7854,
      s = Math.sin(a),
      c = Math.cos(a);
    k.tube('metal', [V(s * 1.32, 2.15, c * 1.06), V(s * 1.36, 1.85, c * 1.1), V(s * 1.12, 1.62, c * 0.98)], 0.055, 0xb0683c, 8, 7);
  }
  k.tube('metal', [V(-1.3, 2.25, -0.1), V(-1.75, 2.7, -0.55), V(-1.8, 4.6, -0.75), V(-1.8, 7.9, -0.75)], 0.13, 0xb0683c, 18, 10);
  // Abstichloch, Rinne, fallender Strahl
  k.box('metal_dark', 0, 0.86, 1.0, 0.78, 0.8, 0.16, 0x6a6460);
  k.cyl('glow', 0, 1.24, 1.085, 0.23, 0.23, 0.02, 0xffd070, 3.2, 20, 'z');
  k.add('metal_dark', new THREE.TorusGeometry(0.26, 0.045, 8, 22).translate(0, 1.24, 1.09), 0x6a6460);
  k.box('metal_dark', 0, 0.5, 1.32, 0.6, 0.3, 0.56, 0x6a6460);
  for (const s of [-1, 1]) k.box('metal_dark', s * 0.26, 0.8, 1.32, 0.08, 0.15, 0.56, 0x6a6460);
  k.add('glow', new THREE.PlaneGeometry(0.4, 0.62).rotateX(-Math.PI / 2 + 0.16).translate(0, 0.89, 1.3), 0xffa030, 2.8);
  k.tube('glow', [V(0, 1.2, 1.09), V(0, 1.08, 1.17), V(0, 0.93, 1.22)], 0.07, 0xffd070, 6, 8);
  k.tube('glow', [V(0, 0.84, 1.6), V(0, 0.7, 1.66), V(0, 0.35, 1.68), V(0, 0.02, 1.68)], 0.06, 0xffb040, 8, 8);
  k.cyl('glow', 0, 0.002, 1.68, 0.3, 0.3, 0.012, MELT, 2.2, 18);
  // Schauluken: glühende Ringe um den Schacht
  for (const a of [-0.75, 0.75]) {
    const x = Math.sin(a) * 1.12,
      z = Math.cos(a) * 1.12;
    k.add('metal_dark', new THREE.TorusGeometry(0.12, 0.035, 6, 18).rotateY(a).translate(x, 1.4, z), 0x8a7a72);
    k.add('glow', new THREE.CircleGeometry(0.1, 16).rotateY(a).translate(x * 1.012, 1.4, z * 1.012), 0xff9a3a, 2.4);
  }
  // Haube und Kamin durch das Dach
  k.lathe('metal', 0, 5.15, 0, [[0.62, 0], [0.62, 0.14], [0.47, 0.5], [0.46, 2.9]], 0xa88a74, 1, 22);
  for (const y of [5.9, 7]) k.cyl('metal_dark', 0, y, 0, 0.5, 0.5, 0.09, IRON, 1, 22);
  // Schild und Steigleiter
  k.box('metal_dark', 0, 3.02, 1.0, 1.72, 0.56, 0.05, 0x3a3a3c);
  k.sign('print', 'furnaceName', 0, 3.3, 1.031, 1.64, 0.51);
  for (const s of [-1, 1]) k.cyl('metal', -1.12, 0.9, 0.35 + s * 0.18, 0.02, 0.02, 4.1, YELLOW, 1, 7);
  for (let i = 0; i < 13; i++) k.cyl('metal', -1.12, 1.1 + i * 0.3, 0.35, 0.014, 0.014, 0.36, YELLOW, 1, 6, 'z');
  // Schaltschrank mit Leuchten, Zeigern und Warntafel
  k.box('blech', 2.05, 0.08, -0.75, 0.84, 1.8, 0.6, 0x5a6e68);
  k.box('plain', 2.05, 0, -0.75, 0.8, 0.08, 0.56, IRON);
  k.box('plain', 2.05, 0.12, -0.447, 0.008, 1.7, 0.004, 0x20282a);
  for (let i = 0; i < 4; i++) k.sphere('glow', 1.76 + i * 0.09, 1.66, -0.445, 0.02, [0x5aff8a, 0x5aff8a, 0xff4a2a, 0xffc24a][i], 2, 0);
  for (const x of [2.18, 2.34]) {
    k.cyl('plain', x, 1.62, -0.446, 0.065, 0.065, 0.012, 0xf2efe4, 1, 16, 'z');
    k.box('plain', x + 0.012, 1.62, -0.437, 0.006, 0.05, 0.003, 0xb0281a, 1, [0, 0, -0.6]);
  }
  k.sign('print', 'warnHot', 1.84, 1.2, -0.444, 0.3, 0.3);
  k.box('chrome', 2.12, 0.9, -0.435, 0.03, 0.22, 0.03, STEEL);
  k.tube('metal', [V(2.05, 1.88, -0.8), V(2.05, 4.6, -0.85), V(1.7, 5.2, -0.85), V(0.5, 5.4, -0.4)], 0.05, 0x8a8e90, 16, 7);
};

const ladle: Draw = (k, _d, seed) => {
  // Pfannenwagen
  k.box('metal_dark', 0, 0.28, -0.825, 1.96, 0.3, 2.3, 0x8a7060);
  for (const s of [-1, 1]) {
    k.box('metal_dark', s * 0.86, 0.36, -0.825, 0.24, 0.26, 2.34, RUST);
    for (const z of [-1.55, -0.1]) {
      k.cyl('metal', s * 0.84, 0.27, z, 0.27, 0.27, 0.14, 0x8a8a8c, 1, 20, 'x');
      k.cyl('metal', s * 0.93, 0.27, z, 0.31, 0.31, 0.03, 0x6a6a6c, 1, 20, 'x');
    }
  }
  for (const z of [-1.99, 0.34]) hazardStrip(k, 0, 0.32, z, 1.9, 0.2);
  // Gießpfanne: Mantel mit Ringen, Schnauze, glühende Schmelze
  const z0 = -0.8;
  k.lathe('metal', 0, 0, z0, [[0, 0.58], [0.74, 0.58], [0.9, 0.74], [1.05, 2.62], [1.11, 2.62], [1.11, 2.75], [0.95, 2.75], [0.92, 2.3]], 0x9c6a50, 1, 30);
  for (const [r, y] of [[0.97, 1.1], [1.03, 1.72], [1.07, 2.2]] as const) k.cyl('metal', 0, y, z0, r, r + 0.01, 0.12, 0x6e6660, 1, 30);
  k.add('metal', new THREE.CylinderGeometry(0.3, 0.14, 0.34, 12, 1, false).rotateX(0.5).translate(0, 2.58, z0 + 1.02), 0x9c6a50);
  k.cyl('glow', 0, 2.5, z0, 0.935, 0.935, 0.02, MELT, 2.1, 30);
  k.cyl('glow', -0.12, 2.522, z0 + 0.08, 0.62, 0.66, 0.006, 0xffb43c, 2.7, 22);
  k.cyl('glow', 0.1, 2.529, z0 - 0.05, 0.3, 0.34, 0.005, 0xffe49a, 3.2, 16);
  for (let i = 0; i < 9; i++) {
    const a = rnd(seed, i, 1) * 6.28,
      q = 0.45 + 0.4 * rnd(seed, i, 2);
    k.sphere('plain', Math.sin(a) * q, 2.525, z0 + Math.cos(a) * q, 0.05 + 0.08 * rnd(seed, i, 3), 0x3a1a10, 1, 1, 0.18);
  }
  k.add('glow', new THREE.CylinderGeometry(0.945, 0.935, 0.2, 30, 1, true).scale(-1, 1, 1).translate(0, 2.62, z0), 0xff5a14, 1.1);
  // Tragbügel am Kranhaken
  for (const s of [-1, 1]) {
    k.cyl('metal', s * 1.08, 1.86, z0, 0.12, 0.12, 0.16, 0x9a9a9c, 1, 16, 'x');
    k.box('metal_dark', s * 1.1, 1.72, z0, 0.07, 2.4, 0.17, YELLOW, 0.8);
    k.box('metal_dark', s * 1.1, 1.7, z0, 0.085, 0.36, 0.3, YELLOW, 0.8);
  }
  k.box('metal_dark', 0, 3.98, z0, 2.32, 0.24, 0.2, YELLOW, 0.8);
  k.add('metal', new THREE.TorusGeometry(0.17, 0.045, 8, 18).translate(0, 4.26, z0), 0x8a8a8c);
  // Kokillen: gegossene Blöcke, vorn schon erkaltet
  k.box('metal_dark', 0, 0, 1.275, 2, 0.16, 1.45, 0x6a6460);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 2; j++) {
      const x = -0.66 + i * 0.66,
        z = 0.93 + j * 0.7,
        hot = j === 0;
      k.box('metal', x, 0.16, z, 0.6, 0.94, 0.62, 0xb09a88, 1 + 0.2 * rnd(seed, i, j));
      for (const sx of [-1, 1]) k.box('metal_dark', x + sx * 0.265, 1.1, z, 0.07, 0.05, 0.62, 0xa8988a);
      for (const sz of [-1, 1]) k.box('metal_dark', x, 1.1, z + sz * 0.275, 0.46, 0.05, 0.07, 0xa8988a);
      if (hot) k.box('glow', x, 1.1, z, 0.47, 0.022, 0.49, i === 1 ? 0xff9a30 : 0xff5a18, i === 1 ? 2 : 1.4);
      else k.box('plain', x, 1.1, z, 0.47, 0.022, 0.49, i === 0 ? 0x5a1c10 : 0x2a2422);
    }
};

const foundrycrane: Draw = (k) => {
  // zwei Kastenträger mit Laufsteg, Kopfträger mit Rädern auf der Kranbahn
  for (const s of [-1, 1]) {
    k.box('blech', 0, 6.55, s * 0.4, 27, 0.62, 0.28, YELLOW);
    k.box('metal_dark', 0, 7.17, s * 0.4, 27, 0.03, 0.34, 0x4a4a4c);
    k.box('metal_dark', 0, 6.53, s * 0.4, 27, 0.03, 0.34, 0x4a4a4c);
    if (k.detail >= 0.5) for (let i = -13; i <= 13; i++) k.box('blech', i, 6.56, s * 0.545, 0.04, 0.6, 0.02, YELLOW, 0.8);
    k.box('blech', s * 13.35, 6.5, 0, 0.36, 0.5, 1.6, YELLOW, 0.85);
    k.box('metal_dark', s * 13.7, 6.2, 0, 0.3, 0.24, 24, 0x6a6a70);
    k.box('metal', s * 13.62, 6.44, 0, 0.08, 0.06, 24, 0xb0b0b4);
    for (let i = 0; i < 6; i++) k.add('metal_dark', new THREE.BoxGeometry(0.3, 0.5, 0.12).translate(s * 13.7, 5.95, -10 + i * 4), 0x6a6a70);
    for (const z of [-0.6, 0.6]) k.cyl('metal', s * 13.55, 6.6, z, 0.16, 0.16, 0.1, 0x9a9a9c, 1, 16, 'x');
  }
  k.sign('print', 'craneLoad', 5, 6.86, 0.56, 1.5, 0.375);
  k.sign('print', 'craneLoad', 5, 6.86, -0.56, 1.5, 0.375, 1, Math.PI);
  // Katze mit Hubwerk und Seilen zum Haken (Modell: cranehook)
  k.box('metal_dark', -4, 6.12, 0, 1.5, 0.32, 1.3, 0x5a5a5e);
  k.box('blech', -4.35, 7.2, 0, 0.55, 0.42, 0.7, 0x5a6e78);
  k.cyl('metal', -3.75, 7.42, 0, 0.2, 0.2, 0.9, 0x8a8a8c, 1, 16, 'z');
  for (const x of [-4.13, -3.87]) for (const z of [-0.06, 0.06]) k.cyl('metal', x, 5.35, z, 0.013, 0.013, 0.8, 0x3a3a3c, 1, 6);
};

/** Bordwand des Frachters: Bug links, nach oben ausfallend; Ordinate y, Abszisse u = 0 (Steven) … 1 (Heck) */
const stem = (y: number) => -14.6 - y * 0.35;
function hullZ(x: number, y: number) {
  const s = Math.min(1, Math.max(0, (x - stem(y)) / 5.6));
  const beam = y < 2.4 ? 1.04 : 1.04 + 0.36 * THREE.MathUtils.smoothstep(y, 2.4, 4.6);
  return beam * Math.pow(s, 0.62);
}
function hullBand(k: PlaceKit, mat: PlaceMat, y0: number, y1: number, rows: number, color: Col, shade = 1) {
  const nx = 44,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  for (let j = 0; j <= rows; j++) {
    const y = y0 + ((y1 - y0) * j) / rows,
      a = stem(y);
    for (let i = 0; i <= nx; i++) {
      const x = a + (18.4 - a) * Math.pow(i / nx, 1.9);
      pos.push(x, y, hullZ(x, y));
      uv.push(x / 2, y / 2);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < nx; i++) {
    const q = j * (nx + 1) + i;
    idx.push(q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  k.add(mat, g, color, shade);
}

const freighter: Draw = (k, _d, seed) => {
  const mid = k.detail >= 0.5;
  // Kaikante aus Beton, vor dem Bug ein Gitter über dem Wasser
  k.box('concrete', 3.75, 0, 1.18, 29.5, 0.26, 0.54);
  k.box('metal_dark', 3.75, 0.262, 1.41, 29.5, 0.02, 0.1, YELLOW);
  k.box('gloss', -14.75, 0.05, 0.6, 7.5, 0.02, 1.2, 0x0c1a20);
  k.box('metal_grate', -14.75, 0.23, 0.7, 7.5, 0.03, 1.4);
  k.box('concrete', -14.75, 0, 1.38, 7.5, 0.25, 0.14);
  // Rumpf: Unterwasserschiff, Wasserpass, Bordwand, Schanzkleid
  hullBand(k, 'blech', 0, 1.0, 3, HULLRED);
  hullBand(k, 'blech', 1.0, 1.14, 1, 0xe8e6dc);
  hullBand(k, 'blech', 1.14, 6.3, 12, NAVY);
  hullBand(k, 'blech', 6.3, 7.1, 2, 0xe8e6dc);
  // Plattenstöße und Scheuerleisten
  if (mid) for (let i = 0; i < 13; i++) k.box('blech', -7.6 + i * 2.05, 1.2, hullZ(-7.6 + i * 2.05, 1.2) - 0.004, 0.035, 1.3, 0.02, NAVY, 0.78);
  for (const y of [2.62, 4.72]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 26; i++) {
      const x = stem(y) + 0.25 + (18.4 - stem(y) - 0.25) * (i / 26) ** 1.6;
      pts.push(V(x, y, hullZ(x, y) + 0.01));
    }
    k.tube('blech', pts, 0.055, 0x1c2c3e, 60, 6);
  }
  // Bullaugen, teils beleuchtet; Rostfahnen darunter
  for (let i = 0; i < 9; i++) {
    const x = -1.2 + i * 2.15,
      z = hullZ(x, 5.55);
    k.add('chrome', new THREE.TorusGeometry(0.2, 0.038, 8, 22).translate(x, 5.55, z + 0.012), 0xb8b0a0);
    k.add(i % 3 === 1 ? 'glow' : 'gloss', new THREE.CircleGeometry(0.185, 20).translate(x, 5.55, z + 0.014), i % 3 === 1 ? 0xffc87a : 0x10181e, i % 3 === 1 ? 1.5 : 1);
    if (mid && i % 2) k.box('plain', x + 0.02, 4.85, hullZ(x, 5) + 0.012, 0.07, 0.48, 0.006, 0x4a3426);
  }
  k.box('blech', -6.6, 5.1, 1.42, 6.76, 1.04, 0.03, 0x1c2c3e);
  k.sign('print', 'shipName', -6.6, 5.62, 1.437, 6.6, 0.93);
  k.sign('print', 'draft', -8.9, 0.9, 1.065, 0.3, 1.07);
  // Ankerklüse mit Rostfahne (Modell: anchor)
  k.add('blech', new THREE.TorusGeometry(0.27, 0.09, 8, 20).rotateY(-0.35).translate(-12.5, 5.55, hullZ(-12.5, 5.55) + 0.02), 0x1c2c3e);
  k.add('plain', new THREE.CircleGeometry(0.24, 18).rotateY(-0.35).translate(-12.5, 5.55, hullZ(-12.5, 5.55) + 0.05), 0x0c0e10);
  // Reifen als Fender an Ketten
  for (const x of [-8.2, -4.7, -1.2, 2.3, 5.8, 9.3, 12.8, 16.4]) {
    k.add('rubber', new THREE.TorusGeometry(0.33, 0.12, 8, 20).translate(x, 1.35, 1.12), 0x9a9a9a);
    for (const s of [-1, 1]) k.tube('metal', [V(x + s * 0.2, 1.6, 1.15), V(x + s * 0.24, 2.4, 1.1), V(x + s * 0.26, 3.4, 1.26)], 0.014, 0x5a5048, 6, 4);
  }
  // Poller auf der Kaikante, Festmacher durch die Klüsen
  for (const x of [-9.5, 4.5, 14.5]) {
    k.lathe('metal_dark', x, 0, 1.85, [[0.24, 0], [0.24, 0.05], [0.13, 0.08], [0.12, 0.38], [0.2, 0.44], [0.2, 0.54], [0, 0.56]], 0xb07a2a, 1, 18);
    const s = x < 0 ? 1 : -1;
    const hx = x + s * 3.4;
    k.cyl('blech', hx, 6.62, hullZ(hx, 6.6) - 0.02, 0.13, 0.13, 0.06, 0x20262c, 1, 14, 'z');
    k.tube('plain', [V(hx, 6.6, 1.42), V(x + s * 2.4, 4.6, 1.56), V(x + s * 1.1, 2.2, 1.74), V(x + s * 0.1, 0.34, 1.86)], 0.035, 0xc8b48a, 18, 6);
    k.add('plain', new THREE.TorusGeometry(0.16, 0.035, 6, 16).rotateX(Math.PI / 2).translate(x, 0.3, 1.85), 0xc8b48a);
  }
  // Deck, Back und abgewandte Seite (hinter der Kaimauer)
  k.box('metal_dark', 4, 6.5, -3.7, 29, 0.12, 9.6, 0x6a4a3a);
  k.box('blech', 4, 6.5, -8.6, 29, 0.7, 0.1, 0xe8e6dc, 0.8);
  k.box('blech', 18.35, 0, -3.6, 0.12, 7.1, 9.9, NAVY);
  k.box('blech', 18.42, 5, -3.6, 0.02, 0.6, 5, 0xe8e6dc);
  const fore = new THREE.Shape();
  fore.moveTo(-17.1, -0.05);
  for (let i = 1; i <= 8; i++) fore.lineTo(-17.1 + i * 0.95, hullZ(-17.1 + i * 0.95, 7));
  fore.lineTo(-9.5, -8.6).lineTo(-12.5, -6.2).lineTo(-15.5, -2.8).closePath();
  k.slab('blech', fore, 0, 7.1, 0, 0.9, 0xe8e6dc, 1, 1, Math.PI / 2);
  k.tube('chrome', [V(-9.6, 8.0, 1.3), V(-13, 8.05, 1.1), V(-16.6, 8.1, 0.1)], 0.03, 0xe8e6dc, 14, 6);
  for (let i = 0; i < 6; i++) k.cyl('chrome', -9.8 - i * 1.25, 7.1, Math.max(0.25, hullZ(-9.8 - i * 1.25, 7) - 0.12), 0.02, 0.02, 0.92, 0xe8e6dc, 1, 6);
  // Reling mittschiffs
  for (const y of [7.45, 7.8, 8.1]) k.cyl('chrome', -0.9, y, 1.28, 0.018, 0.018, 16.8, 0xe8e6dc, 1, 6, 'x');
  for (let i = 0; i < 12; i++) k.cyl('chrome', -9.2 + i * 1.5, 7.08, 1.28, 0.02, 0.02, 1.02, 0xe8e6dc, 1, 6);
  // Ladung: Container in zwei Lagen
  const cont: PlaceMat[] = ['container_red', 'container_blue', 'container_green', 'container_yellow'];
  for (let i = 0; i < 2; i++)
    for (let row = 0; row < 3; row++)
      for (let l = 0; l < 2; l++) {
        if (l && (i + row) % 3 === 2) continue;
        k.box(cont[(seed + i * 2 + row * 3 + l) % 4], -4.4 + i * 6.3, 6.62 + l * 2.6, -0.55 - row * 2.55, 6.06, 2.58, 2.44);
      }
  // Ladebaum
  k.cyl('blech', -8.4, 6.6, -3.6, 0.3, 0.2, 8.6, 0xe0b04a, 1, 14);
  k.add('blech', new THREE.CylinderGeometry(0.09, 0.14, 10.5, 10).rotateZ(-1.02).translate(-4, 11.6, -3.4), 0xe0b04a);
  for (const y of [15, 13.6]) k.tube('metal', [V(-8.4, y, -3.6), V(0.4, 14.3, -3.4)], 0.02, 0x3a3a3c, 1, 4);
  // Deckshaus in Stufen, Brücke mit Fensterband
  const white = 0xf0eee6;
  k.box('blech', 12.7, 6.6, -3.6, 10.4, 2.6, 9, white);
  k.box('blech', 12.9, 9.2, -3.9, 9.2, 2.3, 7.6, white);
  k.box('blech', 12.3, 11.5, -3.6, 6.8, 2.2, 8.6, white);
  for (const [y, z, w, x0] of [[9.18, 0.98, 10.6, 12.7], [11.48, 0.0, 9.5, 12.9], [13.7, 0.8, 7.2, 12.3]] as const) k.box('blech', x0, y, z - 4.6, w, 0.1, 9.4, 0xc86a2a);
  for (let i = 0; i < 5; i++) {
    const lit = i === 1 || i === 4;
    k.box(lit ? 'glow' : 'gloss', 8.7 + i * 2, 7.65, 0.905, 0.62, 0.72, 0.02, lit ? 0xffd08a : 0x141c22, lit ? 1.4 : 1);
    k.box('blech', 8.7 + i * 2, 7.57, 0.9, 0.74, 0.06, 0.04, 0xd0cec6);
  }
  for (let i = 0; i < 4; i++) k.box('gloss', 9.6 + i * 2, 10.05, -0.095, 0.7, 0.7, 0.02, 0x141c22);
  k.box('gloss', 12.3, 12.25, 0.705, 6.5, 0.86, 0.02, 0x101a22);
  for (let i = 0; i <= 7; i++) k.box('blech', 9.05 + i * 0.93, 12.2, 0.72, 0.08, 0.96, 0.03, white);
  k.box('gloss', 8.895, 12.25, -3.6, 0.02, 0.86, 8.2, 0x101a22);
  for (const y of [9.7, 10.05]) k.cyl('chrome', 12.7, y, 0.86, 0.018, 0.018, 10.4, white, 1, 6, 'x');
  for (let i = 0; i < 8; i++) k.cyl('chrome', 7.6 + i * 1.45, 9.2, 0.86, 0.02, 0.02, 0.88, white, 1, 6);
  // Rettungsring und Boot
  k.add('plain', new THREE.TorusGeometry(0.28, 0.075, 8, 22).translate(16.9, 10.2, -0.04), 0xe0522a);
  k.sphere('gloss', 16.1, 10.35, 0.35, 0.62, 0xe0642a, 1, 2, 0.75);
  // Schornstein mit Reederei-Streifen, Mast mit Radar und Positionslichtern
  k.lathe('blech', 15.6, 11.5, -4.4, [[1.0, 0], [0.9, 3.4]], NAVY, 1, 22);
  k.cyl('blech', 15.6, 14.9, -4.4, 0.9, 0.88, 0.7, 0xe08a2a, 1, 22);
  k.cyl('blech', 15.6, 15.6, -4.4, 0.88, 0.84, 0.6, IRON, 1, 22);
  k.cyl('blech', 11, 13.7, -3.6, 0.12, 0.07, 4.6, white, 1, 10);
  k.box('blech', 11, 16.1, -3.6, 0.08, 0.08, 2.6, white);
  k.box('blech', 11, 15.2, -3.2, 0.12, 0.14, 1.9, white);
  k.sphere('glow', 11, 18.35, -3.6, 0.1, 0xff4a2a, 3, 1);
  k.box('glow', 12.3, 11.32, 0.55, 5.6, 0.04, 0.06, 0xffe0a8, 1.6);
};

const shunter: Draw = (k) => {
  const RED: Col = 0xb23a24;
  // Fahrwerk: drei Achsen mit Kuppelstange
  for (const s of [-1, 1]) {
    for (const z of [-2.7, 0, 2.7]) {
      k.cyl('metal', s * 0.78, 0.5, z, 0.49, 0.49, 0.12, 0x6a5a50, 1, 26, 'x');
      k.cyl('metal', s * 0.88, 0.5, z, 0.42, 0.42, 0.05, 0x9a9490, 1, 26, 'x');
      k.cyl('metal_dark', s * 0.92, 0.5, z, 0.12, 0.12, 0.1, 0x8a2a1c, 1, 14, 'x');
      k.box('metal_dark', s * 1.12, 0.45, z, 0.1, 0.5, 0.42, IRON);
    }
    k.box('metal', s * 0.97, 0.36, 0, 0.05, 0.1, 5.7, 0xb0aca4);
    // Rahmen, Trittstufen, Griffstangen
    k.box('metal_dark', s * 1.2, 0.8, 0, 0.16, 0.42, 8.6, 0x4a4a4e);
    for (const z of [-3.95, 3.95]) {
      k.box('metal_grate', s * 1.2, 0.42, z, 0.28, 0.04, 0.5);
      k.box('metal_dark', s * 1.31, 0.42, z - 0.26, 0.03, 0.5, 0.03, IRON);
      k.box('metal_dark', s * 1.31, 0.42, z + 0.26, 0.03, 0.5, 0.03, IRON);
      k.cyl('chrome', s * 1.3, 1.25, z, 0.02, 0.02, 1.0, YELLOW, 1, 8);
    }
    k.cyl('chrome', s * 1.24, 2.05, 2.1, 0.018, 0.018, 3.5, YELLOW, 1, 8, 'z');
    for (const z of [0.6, 2.2, 3.7]) k.cyl('chrome', s * 1.24, 1.3, z, 0.018, 0.018, 0.75, YELLOW, 1, 6);
  }
  k.box('metal_dark', 0, 0.8, 0, 2.3, 0.4, 8.6, 0x3a3a3e);
  k.box('metal_grate', 0, 1.2, 0, 2.66, 0.08, 8.9);
  // Pufferbohlen mit Warnstreifen, Puffer, Kupplung
  for (const s of [-1, 1]) {
    k.box('metal_dark', 0, 0.76, s * 4.3, 2.66, 0.5, 0.12, RED);
    hazardStrip(k, 0, 0.79, s * 4.367, 2.6, 0.44);
    for (const x of [-0.86, 0.86]) {
      k.cyl('metal_dark', x, 1.02, s * 4.42, 0.1, 0.1, 0.2, IRON, 1, 14, 'z');
      k.cyl('metal', x, 1.02, s * 4.55, 0.23, 0.23, 0.06, 0x8a8a8c, 1, 20, 'z');
    }
    k.add('metal_dark', new THREE.TorusGeometry(0.1, 0.035, 6, 12).rotateY(Math.PI / 2).translate(0, 0.98, s * 4.46), IRON);
    for (const x of [-0.95, 0.95]) {
      k.cyl('metal_dark', x, 1.42, s * 4.2, 0.12, 0.12, 0.12, IRON, 1, 16, 'z');
      k.cyl('glow', x, 1.42, s * 4.265, 0.095, 0.095, 0.02, s > 0 ? 0xfff0c8 : 0xff3a24, s > 0 ? 2.4 : 1.6, 16, 'z');
    }
  }
  // Vorbauten mit gerundeter Haube, Lüfterlamellen, Klappen
  const hood = (w: number, h: number) => {
    const q = new THREE.Shape();
    q.moveTo(-w, 0).lineTo(-w, h - 0.28).quadraticCurveTo(-w, h, -w + 0.32, h).lineTo(w - 0.32, h).quadraticCurveTo(w, h, w, h - 0.28).lineTo(w, 0).closePath();
    return q;
  };
  k.slab('blech', hood(0.85, 1.47), 0, 1.28, 0.35, 3.75, RED, 1, 6);
  k.slab('blech', hood(0.85, 1.02), 0, 1.28, -4.1, 2.1, RED, 1, 6);
  for (const s of [-1, 1]) {
    k.box('blech', s * 0.855, 1.62, 2.2, 0.012, 0.16, 3.7, 0xf0e4c4);
    k.box('blech', s * 0.855, 1.62, -3.05, 0.012, 0.16, 2.05, 0xf0e4c4);
    for (let i = 0; i < 3; i++) {
      k.box('plain', s * 0.854, 1.88, 1.0 + i * 1.15, 0.01, 0.58, 0.9, 0x2a1a16);
      if (k.detail >= 0.5) for (let j = 0; j < 6; j++) k.box('blech', s * 0.865, 1.9 + j * 0.095, 1.0 + i * 1.15, 0.02, 0.035, 0.88, RED, 0.85);
    }
  }
  k.box('plain', 0, 1.5, 4.104, 1.3, 1.02, 0.01, 0x1a1614);
  for (let i = 0; i < 11; i++) k.box('metal', 0, 1.53 + i * 0.09, 4.112, 1.3, 0.03, 0.02, 0x7a7672);
  k.cyl('metal_dark', 0.3, 2.72, 3.2, 0.13, 0.13, 0.5, IRON, 1, 14);
  k.cyl('metal_dark', 0.3, 3.2, 3.2, 0.17, 0.17, 0.06, IRON, 1, 14);
  k.cyl('metal', -0.35, 2.78, 3.2, 0.07, 0.03, 0.24, BRASS, 1, 12);
  // Führerhaus: Fenster rundum, Türen, Dach, Lampen
  k.box('blech', 0, 1.28, -0.825, 2.66, 1.12, 2.33, RED);
  k.box('blech', 0, 1.62, -0.825, 2.675, 0.16, 2.345, 0xf0e4c4);
  for (const x of [-1.27, 1.27]) for (const z of [-1.93, -0.83, 0.28]) k.box('blech', x, 2.38, z, 0.11, 1.1, 0.11, RED);
  for (const z of [-1.93, 0.28]) k.box('blech', 0, 2.38, z, 0.11, 1.1, 0.11, RED);
  k.box('blech', 0, 3.34, -0.825, 2.66, 0.16, 2.33, RED);
  k.box('gloss', 0, 2.4, -0.825, 2.56, 0.96, 2.22, 0x16242a);
  k.box('glow', 0, 3.3, -0.825, 1.6, 0.03, 0.12, 0xffdfa0, 1.6);
  const roof = new THREE.Shape();
  roof.moveTo(-1.42, 0).quadraticCurveTo(-1.3, 0.26, 0, 0.28).quadraticCurveTo(1.3, 0.26, 1.42, 0).closePath();
  k.slab('metal_dark', roof, 0, 3.48, -2.12, 2.6, 0x6a6a6e, 1, 12);
  for (const s of [-1, 1]) k.sign('print', 'locoNumber', s * 1.345, 1.98, -0.825, 1.3, 0.325, 1, (s * Math.PI) / 2);
};

const bufferstop: Draw = (k) => {
  for (const x of [-0.75, 0.75]) {
    k.box('metal_dark', x, 0, 0, 0.12, 1.1, 0.14, RUST);
    k.box('metal_dark', x, 0.0, -0.18, 0.1, 1.2, 0.1, RUST, 1, [-0.5, 0, 0]);
  }
  k.box('wood', 0, 0.72, 0.13, 2.2, 0.42, 0.2, 0xa8845c);
  hazardStrip(k, 0, 0.78, 0.237, 1.9, 0.3);
  for (const x of [-1.02, 1.02]) k.cyl('glow', x, 0.94, 0.24, 0.07, 0.07, 0.02, 0xff3a24, 1.8, 14, 'z');
};

const workgate: Draw = (k) => {
  for (const s of [-1, 1]) {
    k.box('brick', s * 5.72, 0, 0, 0.56, 1.2, 0.56);
    k.box('concrete', s * 5.72, 1.2, 0, 0.62, 0.1, 0.62);
    for (const z of [-0.2, 0.2]) k.box('metal_dark', s * 5.72, 1.3, z, 0.44, 5.3, 0.07, 0x4a5a5e);
    k.box('metal_dark', s * 5.72, 1.3, 0, 0.1, 5.3, 0.36, 0x4a5a5e);
    for (const z of [-0.24, 0.24]) {
      k.tube('metal_dark', [V(s * 5.44, 3.9, z * 0.7), V(s * 5.2, 4.7, z * 0.7), V(s * 4.3, 5.2, z * 0.7)], 0.05, 0x4a5a5e, 10, 6);
      hazardStrip(k, s * 5.72, 1.4, z + Math.sign(z) * 0.002, 0.42, 0.8);
    }
    // Laterne auf dem Pfosten
    k.cyl('metal_dark', s * 5.72, 6.6, 0, 0.05, 0.05, 0.25, IRON, 1, 8);
    k.sphere('glow', s * 5.72, 7.0, 0, 0.2, 0xffd8a0, 1.9, 2);
  }
  // Träger mit Schriftzug, darüber ein Bogen mit der Werksuhr
  for (const y of [5.2, 6.5]) k.box('metal_dark', 0, y, 0, 10.9, 0.1, 0.42, 0x4a5a5e);
  k.box('metal_dark', 0, 5.3, 0, 10.7, 1.2, 0.3, 0x2a3438);
  k.sign('lit', 'gateName', 0, 5.9, 0.156, 9.4, 1.175, 1.25);
  k.sign('print', 'gateBack', 0, 5.9, -0.156, 9.4, 1.175, 1, Math.PI);
  const arc = (r: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 20; i++) pts.push(V(-5.4 + i * 0.54, 6.6 + r * Math.sin((i / 20) * Math.PI), 0));
    return pts;
  };
  k.tube('metal_dark', arc(1.7), 0.075, 0x4a5a5e, 40, 8);
  for (let i = 1; i < 12; i++) {
    const x = -5.4 + i * 0.9,
      h = 1.7 * Math.sin((i / 12) * Math.PI);
    if (Math.abs(x) > 1) k.cyl('metal_dark', x, 6.6, 0, 0.025, 0.025, h, 0x4a5a5e, 1, 6);
  }
  k.cyl('metal_dark', 0, 7.55, 0, 0.78, 0.78, 0.36, 0x2a3438, 1, 34, 'z');
  for (const s of [-1, 1]) {
    const g = new THREE.TorusGeometry(0.74, 0.05, 8, 34).translate(0, 7.55, s * 0.18);
    k.add('chrome', g, BRASS);
  }
  k.sign('lit', 'clock', 0, 7.55, 0.186, 1.4, 1.4, 1.05);
  k.sign('lit', 'clock', 0, 7.55, -0.186, 1.4, 1.4, 1.05, Math.PI);
  // Schwanenhalsleuchten vor dem Schriftzug
  for (const x of [-3.6, -1.2, 1.2, 3.6])
    for (const s of [-1, 1]) {
      k.tube('metal_dark', [V(x, 6.6, s * 0.2), V(x, 6.95, s * 0.45), V(x, 6.85, s * 0.72)], 0.022, IRON, 10, 5);
      k.lathe('metal_dark', x, 6.66, s * 0.74, [[0.16, 0], [0.12, 0.1], [0.03, 0.18]], 0x2a5a4a, 1, 14);
      k.cyl('glow', x, 6.655, s * 0.74, 0.12, 0.12, 0.015, 0xffe2b0, 2.4, 14);
    }
};

const gatebooth: Draw = (k) => {
  const G: Col = 0x3e6a5c;
  k.box('concrete', 0, 0, 0, 1.7, 0.1, 1.7);
  k.box('blech', 0, 0.1, 0, 1.62, 0.95, 1.62, G);
  for (const x of [-0.77, 0.77]) for (const z of [-0.77, 0.77]) k.box('blech', x, 1.05, z, 0.09, 1.3, 0.09, 0xe8e2d0);
  k.box('gloss', 0, 1.1, 0, 1.52, 1.16, 1.52, 0x22343a);
  k.box('glow', 0, 1.9, 0.765, 1.1, 0.04, 0.01, 0xffe0a8, 1.8);
  k.box('blech', 0, 1.02, 0, 1.68, 0.07, 1.68, 0xe8e2d0);
  k.box('blech', 0, 2.26, 0, 1.68, 0.12, 1.68, G);
  k.box('metal_dark', 0, 2.38, 0, 2.1, 0.09, 2.1, 0x4a4e52);
  k.sign('print', 'gatePass', 0, 0.6, 0.813, 1.0, 0.45);
  // Schranke, geöffnet
  k.box('blech', -1.25, 0, 0, 0.28, 1.1, 0.28, YELLOW);
  const arm = new THREE.Group();
  arm.position.set(-1.25, 1.02, 0.19);
  arm.rotation.z = 0.12;
  arm.updateMatrix();
  for (let i = 0; i < 10; i++) k.add('blech', new THREE.BoxGeometry(0.1, 0.44, 0.05).translate(0, 0.1 + i * 0.44, 0).applyMatrix4(arm.matrix), i % 2 ? 0xc8301e : 0xf2f0e8);
  k.add('metal_dark', new THREE.BoxGeometry(0.24, 0.36, 0.1).translate(0, -0.3, 0).applyMatrix4(arm.matrix), IRON);
};

const containerbar: Draw = (k, _d, seed) => {
  const T: PlaceMat = 'container_yellow';
  // Schale des 20-Fuß-Containers, Vorderseite über dem Tresen aufgeklappt
  k.box(T, 0, 0, -1.19, 6.06, 2.55, 0.06);
  k.box(T, -3.0, 0.16, -0.8, 0.06, 2.35, 0.8);
  k.box(T, 3.0, 0, 0, 0.06, 2.55, 2.42);
  k.box(T, 2.2, 0, 1.19, 1.58, 2.55, 0.06);
  k.box(T, 0, 2.53, 0, 6.06, 0.06, 2.44);
  k.box('metal_dark', 0, 2.45, 0, 5.96, 0.08, 2.36, 0x5a4a30);
  for (const x of [-2.96, 1.42, 2.96]) k.box('metal_dark', x, 0, 1.16, 0.12, 2.5, 0.1, 0xb08a30);
  k.box('metal_dark', -0.8, 2.36, 1.17, 4.4, 0.16, 0.1, 0xb08a30);
  k.box('wood', -0.02, 0.08, 0.2, 5.9, 0.08, 2.0, 0x9a7a5a);
  k.box('metal_dark', 0, 0, 0.1, 5.9, 0.08, 2.1, IRON);
  // Rückwand: Bretter, beleuchtete Borde mit Flaschen und Gläsern
  k.box('wood', -0.8, 0.16, -0.78, 4.5, 2.28, 0.05, 0x7a5434);
  for (let i = 0; i < 3; i++) {
    const y = 1.12 + i * 0.4;
    k.box('wood', -0.8, y, -0.6, 4.3, 0.035, 0.34, DARKWOOD);
    k.box('glow', -0.8, y + 0.002, -0.735, 4.2, 0.02, 0.02, 0xffb45a, 2.2);
    bottles(k, -2.8, 1.2, y + 0.035, -0.6, 0.3, seed + i * 17);
  }
  k.box('wood', -0.8, 0.16, -0.58, 4.4, 0.8, 0.36, 0x6a4630);
  for (let i = 0; i < 4; i++) k.box('chrome', -2.35 + i * 1.05, 0.25, -0.395, 0.9, 0.62, 0.01, 0x8a8e92);
  k.box('wood', -0.8, 0.95, -0.56, 4.5, 0.05, 0.4, DARKWOOD);
  // Tresen aus Bohlen mit Kupferplatte und Zapfhahn
  for (let i = 0; i < 6; i++) k.box('wood', -0.175, 0.02 + i * 0.165, 0.98, 3.12, 0.15, 0.44, 0xb0845a, 0.85 + 0.15 * rnd(seed, i, 5));
  k.box('metal', -0.175, 1.03, 0.96, 3.15, 0.05, 0.52, 0xc8784a);
  k.box('glow', -0.175, 0.985, 1.215, 3.0, 0.02, 0.012, 0xffa040, 2);
  k.box('chrome', 0.6, 1.08, 0.86, 0.42, 0.34, 0.1, STEEL);
  for (let i = 0; i < 3; i++) k.cyl('gloss', 0.47 + i * 0.13, 1.42, 0.86, 0.016, 0.022, 0.15, [0xe0a020, 0xa8241c, 0x1d5fa8][i], 1, 10);
  for (let i = 0; i < 5; i++) k.cyl('gloss', -0.4 + i * 0.12, 1.08, 0.86, 0.032, 0.038, 0.12, 0xb8d0d8, 0.9, 10);
  pot(k, -1.35, 1.08, 0.86, 0.13, 0.17);
  for (const x of [-0.95, 1.1]) k.cyl('glow', x, 1.082, 1.08, 0.035, 0.03, 0.08, 0xff9a3a, 1.8, 10);
  // Vordach (hochgeklappte Wand) mit Stützstreben, Lampen und Leuchtschild
  k.box(T, -0.8, 2.47, 1.76, 4.4, 0.06, 1.08);
  for (const x of [-2.95, 1.35]) k.tube('metal_dark', [V(x, 2.48, 2.25), V(x, 2.62, 1.8), V(x, 3.05, 1.18)], 0.018, IRON, 4, 5);
  for (let i = 0; i < 4; i++) {
    k.cyl('metal_dark', -2.4 + i * 1.05, 2.3, 1.55, 0.008, 0.008, 0.17, IRON, 1, 5);
    k.lathe('metal_dark', -2.4 + i * 1.05, 2.18, 1.55, [[0.15, 0], [0.12, 0.08], [0.02, 0.14]], 0xa8462a, 1, 14);
    k.sphere('glow', -2.4 + i * 1.05, 2.2, 1.55, 0.05, 0xffd890, 2.4, 1);
  }
  k.box('metal_dark', -0.8, 2.59, 1.15, 4.7, 0.72, 0.1, 0x1a2226);
  k.sign('lit', 'barName', -0.8, 2.95, 1.205, 4.5, 0.633, 1.3);
  k.sign('print', 'barMenu', 2.2, 1.45, 1.226, 0.85, 1.19);
  k.box('wood', 2.2, 0.83, 1.224, 0.93, 0.03, 0.03, DARKWOOD);
  // Masten für die Lichterkette
  for (const x of [-2.9, 2.9]) k.cyl('metal_dark', x, 2.59, 1.1, 0.035, 0.03, 1.5, IRON, 1, 8);
  for (const x of [-1.3, -0.3, 0.7]) stool(k, x, 1.67, 0.72, [0x8c2a1c, 0x24505c, 0x8c2a1c][Math.round(x + 1.3)]);
};

const leverframe: Draw = (k) => {
  k.box('blech', 0, 0, 0, 3.4, 0.62, 0.7, 0x3e5a50);
  for (let i = 0; i < 4; i++) k.box('blech', -1.27 + i * 0.85, 0.08, 0.352, 0.76, 0.46, 0.01, 0x4a6a5e);
  k.box('metal_dark', 0, 0.62, 0, 3.4, 0.05, 0.7, IRON);
  k.sign('print', 'leverPlates', 0, 0.55, 0.36, 3.3, 0.31);
  for (let i = 0; i < 12; i++) {
    const x = -1.52 + i * 0.277,
      up = [1, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1][i],
      a = up ? -0.16 : 0.34;
    k.add('chrome', new THREE.CylinderGeometry(0.014, 0.02, 0.62, 8).translate(0, 0.31, 0).rotateX(a).translate(x, 0.66, 0), STEEL, 0.9);
    k.add('gloss', new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8).translate(0, 0.68, 0).rotateX(a).translate(x, 0.66, 0), i % 4 ? 0x20242a : 0xb0281a);
    k.box('metal_dark', x, 0.66, 0, 0.05, 0.06, 0.5, 0x5a5a5e);
  }
};

const controldesk: Draw = (k, _d, seed) => {
  k.box('blech', 0, 0, -0.05, 3, 0.7, 0.66, 0x8a949a);
  for (const x of [-1, 0, 1]) k.box('blech', x, 0.08, 0.283, 0.94, 0.56, 0.01, 0x9aa4aa);
  k.box('blech', 0, 0.7, 0.03, 3, 0.05, 0.84, 0x4a5258);
  k.box('blech', 0, 0.75, -0.24, 3, 0.36, 0.3, 0x6a747a);
  // drei Bildschirme, schräges Feld mit Tastern, Reglern und Melder
  (['process', 'trend', 'process'] as const).forEach((s, i) => {
    k.box('plain', -0.98 + i * 0.98, 0.78, -0.07, 0.62, 0.36, 0.05, IRON, 1, [-0.2, 0, 0]);
    k.sign('lit', s, -0.98 + i * 0.98, 0.965, -0.038, 0.56, 0.3, 1.2, 0, -0.2);
  });
  for (let i = 0; i < 26; i++) {
    const x = -1.4 + (i % 13) * 0.232,
      z = 0.17 + Math.floor(i / 13) * 0.12;
    const lit = rnd(seed, i, 3) > 0.55;
    k.cyl(lit ? 'glow' : 'gloss', x, 0.75, z, 0.022, 0.022, 0.018, [0xff4a2a, 0x5aff8a, 0xffc24a, 0xeaf2f4][Math.floor(rnd(seed, i, 4) * 4)], lit ? 1.5 : 0.7, 10);
  }
  k.cyl('gloss', 1.36, 0.75, 0.38, 0.045, 0.045, 0.05, 0xc8281a, 1, 14);
};

/** Untergestell der Drehbank (Modell steht 0,48 m darüber) */
const lathe: Draw = (k) => {
  for (const s of [-1, 1]) {
    k.box('blech', s * 0.78, 0, 0, 0.7, 0.48, 0.82, 0x8a9088);
    k.box('blech', s * 0.78, 0.06, 0.412, 0.6, 0.36, 0.01, 0x9aa098);
    k.box('chrome', s * 0.78, 0.3, 0.425, 0.16, 0.02, 0.02, STEEL);
  }
  k.box('metal_dark', 0, 0.4, 0, 2.3, 0.08, 0.86, 0x5a5e60);
  k.box('metal_dark', 0, 0.02, 0, 0.9, 0.05, 0.7, 0x5a5e60);
  for (let i = 0; i < 14; i++) k.tube('chrome', [V(-0.3 + i * 0.05, 0.08, 0.1), V(-0.28 + i * 0.05, 0.13, 0.16), V(-0.3 + i * 0.05, 0.09, 0.2)], 0.005, STEEL, 4, 3);
};

/** Pallhölzer und Stützen unter dem Kutter (Modell steht 0,5 m darüber) */
const fisher: Draw = (k, _d, seed) => {
  for (const [z, h] of [[-2.4, 0.5], [-0.7, 0.52], [1, 0.62], [2.5, 0.78]] as const)
    for (let j = 0; j * 0.17 < h - 0.03; j++) k.box('wood', 0, j * 0.17, z, j % 2 ? 0.34 : 0.68, Math.min(0.165, h - j * 0.17), j % 2 ? 0.62 : 0.32, 0xb08a60, 0.85 + 0.25 * rnd(seed, j, Math.round(z * 10)));
  for (const s of [-1, 1])
    for (const z of [-1.7, 1.7]) {
      k.tube('wood', [V(s * 1.27, 0, z), V(s * 1.14, 1.62, z)], 0.065, 0xb08a60, 1, 8);
      k.box('wood', s * 1.27, 0, z, 0.4, 0.05, 0.3, 0x8a6a48);
      k.box('wood', s * 1.12, 1.56, z, 0.16, 0.06, 0.3, 0x8a6a48);
    }
  // Farbeimer und Leiter für die Reparatur
  for (const [x, z, c] of [[0.62, -1.2, 0x9a2a20], [0.75, -0.85, 0xe8e4d8]] as const) {
    k.lathe('blech', x, 0, z, [[0.1, 0], [0.12, 0.24], [0.13, 0.24], [0.13, 0.26]], 0x9aa0a4, 1, 14);
    k.cyl('gloss', x, 0.2, z, 0.112, 0.112, 0.02, c, 1, 14);
  }
};

// ---------------------------------------------------------------------------------------------------------------------
// flach auf Boden/Wand oder über Kopfhöhe (keine Kollision)

/** Gießrinne im Boden mit Abdeckrosten; pos → to */
const meltchannel: Draw = (k, d) => {
  if (!d.to) return;
  const dx = d.to.x - d.pos.x,
    dz = d.to.z - d.pos.z,
    len = Math.hypot(dx, dz);
  k.place((d.pos.x + d.to.x) / 2, d.pos.y, (d.pos.z + d.to.z) / 2, Math.atan2(dx, dz));
  for (const s of [-1, 1]) k.box('metal_dark', s * 0.27, 0, 0, 0.08, 0.02, len, 0x6a6460);
  k.box('glow', 0, 0, 0, 0.46, 0.008, len, MELT, 1.9);
  k.box('glow', 0, 0, 0, 0.2, 0.011, len, 0xffc050, 2.5);
  const n = Math.max(1, Math.round(len / 2.6));
  for (let i = 0; i < n; i++) {
    const z = -len / 2 + ((i + 0.5) * len) / n;
    for (let j = -4; j <= 4; j++) k.box('metal_dark', 0, 0.012, z + j * 0.13, 0.62, 0.014, 0.06, 0x5a5654);
    for (const x of [-0.2, 0, 0.2]) k.box('metal_dark', x, 0.01, z, 0.04, 0.014, 1.12, 0x5a5654);
  }
};

/** Glühlampen an einem durchhängenden Seil; pos → to */
const festoon: Draw = (k, d) => {
  if (!d.to) return;
  const a = V(d.pos.x, d.pos.y, d.pos.z),
    b = V(d.to.x, d.to.y, d.to.z);
  const len = a.distanceTo(b),
    sag = Math.min(0.9, len * 0.055);
  const at = (t: number) => a.clone().lerp(b, t).add(V(0, -4 * sag * t * (1 - t), 0));
  k.tube('plain', Array.from({ length: 13 }, (_, i) => at(i / 12)), 0.012, 0x16181a, 24, 4);
  const n = Math.max(3, Math.round(len / 0.75));
  for (let i = 0; i < n; i++) {
    const p = at((i + 0.5) / n);
    k.cyl('plain', p.x, p.y - 0.09, p.z, 0.02, 0.024, 0.08, 0x16181a, 1, 7);
    k.sphere('glow', p.x, p.y - 0.13, p.z, 0.045, 0xffc873, 2.6, 1, 1.25);
  }
};

const trackboard: Draw = (k) => {
  k.box('blech', 0, -0.56, 0.03, 3.3, 1.12, 0.06, 0x3a4a44);
  k.sign('lit', 'trackPlan', 0, 0, 0.066, 3.16, 1.02, 1.15);
};

export const INDUSTRIAL_PLACES = { furnace, ladle, foundrycrane, freighter, shunter, bufferstop, workgate, gatebooth, containerbar, leverframe, controldesk, trackboard, lathe, fisher };
export const INDUSTRIAL_SPANS = { meltchannel, festoon };
