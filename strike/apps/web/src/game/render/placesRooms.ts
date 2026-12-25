import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CAFE_STOOLS } from '@strike/shared';
import type { Col, PlaceKit, PlaceMat } from './placeKit';
import { IRON, STEEL, V, bottle, pick, rnd, type Draw } from './placeBits';

/**
 * Einrichtung der Innenräume auf Terrarium (Empfang, Café, Ausstellung, Leitstand, Labor): helle Eiche, schwarzer Stahl,
 * graugrüner Stoff. Kollision der Möbel: maps/coverGarden.ts. Was an der Wand oder Decke hängt, hat keine Kollision und ist
 * dort, wo Spieler stehen können, höchstens 6 cm tief. Decken, Sockel und Wandverkleidung zeichnet gardenRooms.ts.
 */
const OAK = 0xf0e6d8,
  FABRIC = 0x71836f,
  WHITE = 0xeef2ee,
  SAGE = 0xa9bba8,
  LEAVES: Col[] = [0x3f6f33, 0x5a8a3a, 0x2f5a35, 0x7f9a44, 0x496b3a];

/** Weicher Körper (Polster, Kissen): gerundete Kanten, Webmuster in Metern */
function soft(k: PlaceKit, mat: PlaceMat, x: number, y: number, z: number, w: number, h: number, d: number, r: number, color: Col, shade = 1, rot?: [number, number, number]) {
  const g = new RoundedBoxGeometry(w, h, d, 3, r);
  const p = g.getAttribute('position'),
    n = g.getAttribute('normal'),
    uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const nx = Math.abs(n.getX(i)),
      ny = Math.abs(n.getY(i)),
      nz = Math.abs(n.getZ(i));
    const u = nx > ny && nx > nz ? p.getZ(i) : p.getX(i),
      v = ny > nx && ny > nz ? p.getZ(i) : p.getY(i);
    uv.setXY(i, (u + x) / 0.6, (v + y + z) / 0.6);
  }
  if (rot) g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
  k.add(mat, g.translate(x, y + h / 2, z), color, shade);
}
/** Vierkantrohr zwischen zwei Punkten */
function bar(k: PlaceKit, a: THREE.Vector3, b: THREE.Vector3, w: number, color: Col = IRON) {
  const g = new THREE.BoxGeometry(w, w, a.distanceTo(b));
  g.applyMatrix4(new THREE.Matrix4().lookAt(b, a, Math.abs(b.y - a.y) > 0.9 * a.distanceTo(b) ? V(0, 0, 1) : V(0, 1, 0)));
  k.add('blech', g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), color);
}
/** Trinkbecher mit Henkel */
function mug(k: PlaceKit, x: number, y: number, z: number, color: Col, turn = 0) {
  k.lathe('gloss', x, y, z, [[0, 0], [0.034, 0], [0.038, 0.09], [0.033, 0.09], [0.031, 0.075], [0, 0.075]], color, 1, 14);
  k.add('gloss', new THREE.TorusGeometry(0.024, 0.006, 6, 12).rotateY(turn).translate(x + Math.cos(turn) * 0.044, y + 0.047, z - Math.sin(turn) * 0.044), color);
}
/** Buchreihe ab x0 nach rechts */
function books(k: PlaceKit, x0: number, x1: number, y: number, z: number, seed: number) {
  let x = x0;
  for (let i = 0; x < x1; i++) {
    const w = 0.018 + 0.026 * rnd(seed, i, 1),
      h = 0.19 + 0.08 * rnd(seed, i, 2);
    k.box('plain', x + w / 2, y, z, w - 0.002, h, 0.15, pick<Col>([0x2f5a4a, 0xd9d2bf, 0x8a3f2a, 0x33475c, 0xb7924a, 0x6d7a6a, 0xefeae0], rnd(seed, i, 3)));
    x += w;
  }
}
/** Topfpflanze aus einzelnen Blättern, Höhe h über dem Topfrand */
function sprout(k: PlaceKit, x: number, y: number, z: number, r: number, h: number, seed: number, pot: Col = 0xd8d2c4) {
  k.lathe('plain', x, y, z, [[0, 0], [r * 0.74, 0], [r, r * 1.5], [r * 0.9, r * 1.5], [r * 0.86, r * 1.3], [0, r * 1.3]], pot, 1, 16);
  const n = k.detail >= 0.5 ? 13 : 7,
    top = y + r * 1.3;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + rnd(seed, i, 1),
      lean = 0.25 + 0.75 * rnd(seed, i, 2),
      len = h * (0.62 + 0.38 * rnd(seed, i, 3)),
      w = len * 0.17;
    // Blatt als gebogener Streifen, in der Mitte am breitesten
    const g = new THREE.PlaneGeometry(1, 1, 2, 5);
    const p = g.getAttribute('position');
    for (let j = 0; j < p.count; j++) {
      const t = p.getY(j) + 0.5,
        s = p.getX(j) * 2;
      const wide = w * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * t)) * (1 - 0.15 * t);
      p.setXYZ(j, s * wide, len * Math.sin(t * 1.35 * (0.7 + 0.5 * (1 - lean))) * (1.05 - 0.35 * lean * t), len * lean * t * t * 0.95 + Math.abs(s) * w * 0.22);
    }
    g.computeVertexNormals();
    k.add('leaf', g.rotateY(a).translate(x + Math.sin(a) * r * 0.25, top, z + Math.cos(a) * r * 0.25), pick(LEAVES, rnd(seed, i, 4)));
  }
}
/** Kreuzförmiger Glaskolben, Becher oder Flasche mit Probe */
function sample(k: PlaceKit, x: number, y: number, z: number, seed: number) {
  const c = pick<Col>([0x6fae3a, 0xb8d86a, 0xc87a2a, 0x3a8a8a, 0xd8e4dc, 0x9a4a6a], rnd(seed, 1)),
    h = 0.12 + 0.1 * rnd(seed, 2),
    r = 0.032 + 0.02 * rnd(seed, 3);
  k.cyl('gloss', x, y, z, r * 0.92, r * 0.92, h * (0.35 + 0.4 * rnd(seed, 4)), c, 1, 12);
  k.cyl('glass', x, y, z, r, r, h, 0xeaf6f2, 1, 12);
  k.cyl('plain', x, y + h, z, r * 0.9, r * 0.9, 0.022, pick<Col>([0x26302c, 0xe8e4da, 0x2f6b4a], rnd(seed, 5)), 1, 12);
}

// ---------------------------------------------------------------------------------------------------------------------
// Möbel

const loungesofa: Draw = (k, _d, seed) => {
  const f = pick<Col>([FABRIC, 0x8a7f6e], rnd(seed, 9));
  for (const x of [-0.98, 0.98]) for (const z of [-0.34, 0.34]) k.cyl('oak', x, 0, z, 0.018, 0.026, 0.15, OAK, 0.8, 10);
  k.box('oak', 0, 0.14, 0, 2.1, 0.05, 0.82, OAK, 0.92);
  soft(k, 'stoff', 0, 0.18, 0, 2.12, 0.13, 0.84, 0.03, f, 0.88);
  for (const s of [-1, 1]) {
    soft(k, 'stoff', s * 0.445, 0.3, 0.1, 0.885, 0.16, 0.66, 0.055, f, 1.04);
    soft(k, 'stoff', s * 0.445, 0.42, -0.24, 0.87, 0.38, 0.19, 0.07, f, 1, [-0.17, 0, 0]);
    soft(k, 'stoff', s * 0.99, 0.18, 0, 0.17, 0.42, 0.84, 0.05, f, 0.95);
  }
  soft(k, 'stoff', 0, 0.18, -0.38, 1.9, 0.56, 0.12, 0.04, f, 0.9);
  // Zierkissen
  soft(k, 'stoff', -0.68, 0.45, -0.02, 0.4, 0.38, 0.13, 0.06, 0xd8c49a, 1, [-0.42, 0.22, 0.08]);
  soft(k, 'stoff', 0.72, 0.45, -0.04, 0.38, 0.36, 0.12, 0.055, 0x3d5a48, 1, [-0.4, -0.25, -0.1]);
};

const slatbench: Draw = (k) => {
  for (let i = 0; i < 6; i++) k.box('oak', 0, 0.42, -0.185 + i * 0.074, 1.9, 0.036, 0.056, OAK, 0.92 + 0.12 * rnd(i, 3));
  for (const s of [-1, 1]) {
    k.box('blech', s * 0.72, 0.4, 0, 0.05, 0.02, 0.4, IRON);
    for (const z of [-0.17, 0.17]) k.box('blech', s * 0.72, 0, z, 0.05, 0.41, 0.03, IRON);
    k.box('blech', s * 0.72, 0, 0, 0.05, 0.02, 0.36, IRON);
  }
};

const cafebar: Draw = (k, _d, seed) => {
  // Korpus mit Lamellenfront, Steinplatte, Lichtfuge
  k.box('blech', 0, 0, -0.02, 4.44, 0.1, 0.56, 0x1c211e);
  k.box('oak', 0, 0.1, -0.02, 4.5, 0.92, 0.6, OAK, 0.8);
  for (let i = 0; i < 62; i++) k.box('oak', -2.22 + i * 0.0728, 0.12, 0.297, 0.04, 0.88, 0.03, OAK, 0.9 + 0.2 * rnd(i, 5));
  for (const s of [-1, 1]) for (let i = 0; i < 8; i++) k.box('oak', s * 2.262, 0.12, -0.27 + i * 0.0728, 0.03, 0.88, 0.04, OAK, 0.9 + 0.2 * rnd(i, 7));
  k.box('glow', 0, 1.008, 0.312, 4.44, 0.012, 0.012, 0xffdca8, 1.8);
  k.box('terrazzo', 0, 1.04, 0, 4.6, 0.06, 0.72, 0xffffff);
  for (const x of [-2, -0.68, 0.68, 2]) bar(k, V(x, 0.2, 0.3), V(x, 0.2, 0.42), 0.02, 0xb58a3c);
  k.cyl('chrome', 0, 0.2, 0.42, 0.02, 0.02, 4.3, 0xc9a35a, 1, 10, 'x');
  // Kuchenvitrine
  k.box('blech', 1.45, 1.1, -0.04, 1.4, 0.05, 0.56, IRON);
  k.box('glass', 1.45, 1.15, -0.04, 1.38, 0.34, 0.54, 0xe8f6f0);
  k.box('blech', 1.45, 1.48, -0.04, 1.4, 0.02, 0.56, IRON);
  k.box('glass', 1.45, 1.31, -0.04, 1.34, 0.008, 0.4, 0xe8f6f0);
  k.box('glow', 1.45, 1.47, 0.2, 1.3, 0.01, 0.016, 0xffe6c0, 1.6);
  for (let i = 0; i < 4; i++) {
    const x = 0.94 + i * 0.34,
      c = pick<Col>([0x6a3a1e, 0xe8d49a, 0x9ab86a, 0xc87a4a], (i + rnd(seed, 2)) % 1);
    k.cyl('gloss', x, 1.15, -0.04, 0.13, 0.13, 0.012, WHITE, 1, 20);
    k.add('plain', new THREE.CylinderGeometry(0.105, 0.105, 0.07, 20, 1, false, 0.5, 5.2).translate(x, 1.198, -0.04), c);
    k.cyl('plain', x, 1.233, -0.04, 0.107, 0.107, 0.012, pick<Col>([0xf6efe0, 0x3a2014, 0xf2b8c0, 0xf0e6c8], rnd(seed, i, 3)), 1, 20);
  }
  for (let i = 0; i < 9; i++) soft(k, 'plain', 0.88 + i * 0.142, 1.32, -0.05 + 0.05 * (i % 2), 0.11, 0.05, 0.08, 0.022, 0xb87a3a, 0.85 + 0.25 * rnd(seed, i, 4), [0, rnd(seed, i, 6), 0]);
  // Kaffeemaschine, Rückseite zu den Gästen
  k.box('chrome', -1.55, 1.12, -0.09, 0.84, 0.1, 0.44, 0x8a9290);
  k.box('blech', -1.55, 1.22, 0.04, 0.84, 0.28, 0.18, 0x24302a);
  k.box('chrome', -1.55, 1.36, -0.1, 0.84, 0.14, 0.4, STEEL, 0.9);
  k.box('oak', -1.55, 1.34, 0.134, 0.6, 0.08, 0.01, OAK);
  for (const x of [-0.24, 0.02, 0.28]) {
    k.cyl('chrome', -1.55 + x, 1.28, -0.2, 0.035, 0.035, 0.08, STEEL, 1, 12);
    k.cyl('plain', -1.55 + x, 1.3, -0.3, 0.013, 0.013, 0.14, IRON, 1, 8, 'z');
  }
  for (let i = 0; i < 12; i++) k.lathe('gloss', -1.88 + (i % 6) * 0.13, 1.5, -0.18 + Math.floor(i / 6) * 0.12, [[0, 0], [0.026, 0], [0.036, 0.034], [0.031, 0.034], [0, 0.008]], WHITE, 1, 12);
  // Kasse, Karten, Becher
  k.box('blech', -0.35, 1.1, -0.16, 0.16, 0.02, 0.14, IRON);
  k.box('blech', -0.35, 1.12, -0.17, 0.02, 0.1, 0.02, IRON);
  k.box('plain', -0.35, 1.2, -0.17, 0.26, 0.18, 0.012, 0x141816, 1, [0.3, 0, 0]);
  k.box('plain', 0.2, 1.1, 0.14, 0.15, 0.2, 0.012, 0x24302a, 1, [-0.12, 0.1, 0]);
  mug(k, 0.42, 1.1, 0.2, 0xe8e2d4, 0.6);
  mug(k, -0.72, 1.1, 0.18, 0x3f5a4a, 2.2);
  sprout(k, -2.1, 1.1, 0.12, 0.055, 0.2, seed);
  CAFE_STOOLS.forEach((x, i) => {
    k.lathe('oak', x, 0.72, 0.77, [[0, 0], [0.15, 0], [0.17, 0.02], [0.165, 0.042], [0, 0.034]], OAK, 1, 22);
    for (let q = 0; q < 4; q++) {
      const a = q * 1.571 + 0.785,
        c = Math.cos(a),
        s = Math.sin(a);
      bar(k, V(x + c * 0.1, 0.72, 0.77 + s * 0.1), V(x + c * 0.165, 0, 0.77 + s * 0.165), 0.018);
    }
    k.add('blech', new THREE.TorusGeometry(0.145, 0.008, 6, 22).rotateX(Math.PI / 2).translate(x, 0.27, 0.77), IRON, 1 + i * 0);
  });
};

const cafeback: Draw = (k, _d, seed) => {
  k.box('blech', 0, 0, -0.02, 4.5, 0.08, 0.42, 0x1c211e);
  k.box('oak', 0, 0.08, 0, 4.56, 0.82, 0.46, OAK, 0.85);
  k.box('terrazzo', 0, 0.9, 0, 4.6, 0.05, 0.48);
  for (let i = 0; i < 7; i++) {
    const x = -1.95 + i * 0.65;
    k.box('oak', x, 0.12, 0.234, 0.63, 0.74, 0.012, OAK, 0.98 + 0.08 * rnd(i, 2));
    k.box('blech', x, 0.82, 0.244, 0.2, 0.014, 0.012, IRON);
  }
  // Rückwand aus Fliesen, Eichenborde mit Licht darunter
  k.box('kachel', 0, 0.95, -0.225, 4.6, 1.45, 0.03, 0xb9cbb8);
  for (const s of [-1, 1]) k.box('oak', s * 2.28, 0.95, -0.09, 0.04, 1.45, 0.3, OAK, 0.9);
  k.box('oak', 0, 2.36, -0.09, 4.6, 0.04, 0.3, OAK, 0.9);
  for (const y of [1.42, 1.88]) {
    k.box('oak', 0, y, -0.1, 4.52, 0.03, 0.26, OAK);
    k.box('glow', 0, y - 0.012, -0.02, 4.4, 0.012, 0.014, 0xffd9a0, 1.6);
  }
  k.box('glow', 0, 2.348, -0.02, 4.4, 0.012, 0.014, 0xffd9a0, 1.6);
  for (let i = 0; i < 15; i++) {
    const x = -2.12 + i * 0.3;
    for (const [j, y] of [1.45, 1.91].entries()) {
      const r = rnd(seed, i, j + 10);
      if (r < 0.34) {
        // Vorratsglas mit Tee oder Bohnen
        k.cyl('plain', x, y, -0.1, 0.055, 0.055, 0.12, pick<Col>([0x4a2c18, 0x6f8a3a, 0xa86a2a, 0xd8c8a0], rnd(seed, i, j + 20)), 1, 14);
        k.cyl('glass', x, y, -0.1, 0.06, 0.06, 0.18, 0xeaf6f2, 1, 14);
        k.cyl('oak', x, y + 0.18, -0.1, 0.055, 0.055, 0.025, OAK, 1, 14);
      } else if (r < 0.56) for (let q = 0; q < 3; q++) mug(k, x - 0.08 + q * 0.09, y, -0.1, q % 2 ? 0xe8e2d4 : SAGE, 1.571);
      else if (r < 0.8) for (let q = 0; q < 3; q++) bottle(k, x - 0.09 + q * 0.09, y, -0.11, 0.24 + 0.04 * rnd(seed, i, q), seed + i * 7 + q);
      else sprout(k, x, y, -0.09, 0.055, 0.2, seed + i);
    }
  }
  // Mühle, Wasserkessel, Brettchen auf der Arbeitsplatte
  k.box('blech', -1.7, 0.95, 0.02, 0.17, 0.26, 0.2, 0x24302a);
  k.lathe('glass', -1.7, 1.21, 0.02, [[0.05, 0], [0.09, 0.16]], 0xeaf6f2, 1, 16);
  k.lathe('chrome', -1.2, 0.95, 0.04, [[0, 0], [0.09, 0], [0.1, 0.06], [0.06, 0.19], [0, 0.2]], STEEL, 0.9, 18);
  for (let i = 0; i < 3; i++) k.box('oak', 0.3 + i * 0.05, 0.95, -0.12 + i * 0.028, 0.24, 0.34 - i * 0.05, 0.018, OAK, 0.8 + i * 0.1, [-0.16, 0, 0]);
  k.box('chrome', 1.4, 0.945, 0.02, 0.5, 0.012, 0.34, STEEL, 0.7);
  k.tube('chrome', [V(1.4, 0.95, -0.14), V(1.4, 1.2, -0.14), V(1.4, 1.25, -0.06), V(1.4, 1.17, 0.02)], 0.012, STEEL);
};

const monitor = (k: PlaceKit, x: number, y: number, z: number, w: number, cell: string) => {
  const h = w * 0.62;
  k.box('blech', x, y, z, 0.24, 0.012, 0.16, IRON);
  k.box('blech', x, y, z - 0.04, 0.045, 0.16, 0.025, IRON);
  k.box('plain', x, y + 0.075, z, w, h - 0.02, 0.022, 0x121513);
  k.sign('lit', cell, x, y + 0.075 + (h - 0.02) / 2, z + 0.0115, w - 0.016, h - 0.036, 0.9);
};

const workdesk: Draw = (k, _d, seed) => {
  k.box('oak', 0, 0.72, 0, 1.6, 0.03, 0.76, OAK);
  for (const s of [-1, 1]) {
    for (const z of [-0.34, 0.34]) k.box('blech', s * 0.74, 0, z, 0.035, 0.72, 0.035, IRON);
    k.box('blech', s * 0.74, 0.69, 0, 0.035, 0.03, 0.68, IRON);
  }
  k.box('blech', 0, 0.42, -0.345, 1.45, 0.28, 0.012, 0xdfe6e0);
  // Rollcontainer
  k.box('blech', 0.5, 0.05, 0, 0.4, 0.58, 0.56, 0xdfe6e0);
  for (let i = 0; i < 3; i++) {
    k.box('blech', 0.5, 0.07 + i * 0.185, 0.284, 0.38, 0.172, 0.012, 0xeef2ee);
    k.box('blech', 0.5, 0.2 + i * 0.185, 0.294, 0.12, 0.01, 0.012, IRON);
  }
  monitor(k, 0, 0.75, -0.16, 0.62, pick(['trend', 'process', 'telemetry'], rnd(seed, 1)));
  k.box('plain', -0.02, 0.75, 0.14, 0.42, 0.016, 0.13, 0x1c211e);
  for (let r = 0; r < 4; r++) for (let i = 0; i < 13; i++) k.box('plain', -0.205 + i * 0.031, 0.766, 0.095 + r * 0.03, 0.025, 0.006, 0.024, 0xd8ddd8);
  soft(k, 'plain', 0.29, 0.75, 0.15, 0.058, 0.026, 0.1, 0.012, 0x1c211e);
  k.box('plain', -0.52, 0.75, 0.08, 0.21, 0.008, 0.297, 0xf6f4ec, 1, [0, 0.12, 0]);
  k.box('plain', -0.5, 0.758, 0.06, 0.21, 0.006, 0.297, 0xf6f4ec, 0.96, [0, -0.06, 0]);
  k.cyl('plain', -0.45, 0.768, 0.08, 0.004, 0.004, 0.14, 0x2f6b4a, 1, 6, 'x');
  mug(k, 0.56, 0.75, 0.02, pick<Col>([0x3f5a4a, 0xe8e2d4, 0xb86a3a], rnd(seed, 2)), 0.7);
  sprout(k, -0.66, 0.75, -0.24, 0.055, 0.22, seed);
};

const officechair: Draw = (k) => {
  for (let i = 0; i < 5; i++) {
    const a = i * 1.257,
      x = Math.sin(a) * 0.25,
      z = Math.cos(a) * 0.25;
    bar(k, V(0, 0.1, 0), V(x, 0.065, z), 0.032, 0xc4c8c4);
    k.cyl('plain', x, 0.03, z, 0.03, 0.03, 0.035, 0x141614, 1, 12, i % 2 ? 'x' : 'z');
  }
  k.cyl('chrome', 0, 0.09, 0, 0.026, 0.026, 0.32, STEEL, 0.9, 12);
  k.box('blech', 0, 0.4, 0, 0.2, 0.03, 0.2, IRON);
  soft(k, 'stoff', 0, 0.42, 0.01, 0.5, 0.075, 0.48, 0.034, 0x3d4a43);
  bar(k, V(0, 0.42, -0.2), V(0, 0.62, -0.26), 0.04);
  soft(k, 'stoff', 0, 0.54, -0.245, 0.44, 0.46, 0.05, 0.024, 0x3d4a43, 1.05, [-0.08, 0, 0]);
  for (const s of [-1, 1]) {
    bar(k, V(s * 0.24, 0.45, -0.02), V(s * 0.25, 0.66, -0.02), 0.028);
    soft(k, 'plain', s * 0.25, 0.655, 0.01, 0.055, 0.026, 0.24, 0.012, 0x1c211e);
  }
};

const labcabinet: Draw = (k, _d, seed) => {
  k.box('plain', 0, 0, 0, 1.16, 0.08, 0.44, 0x4a5651);
  k.box('plain', 0, 0.08, -0.22, 1.2, 1.97, 0.03, WHITE);
  for (const s of [-1, 1]) k.box('plain', s * 0.585, 0.08, 0, 0.03, 1.97, 0.46, WHITE);
  k.box('plain', 0, 2.02, 0, 1.2, 0.03, 0.47, WHITE);
  // unten zwei Türen, oben Glas mit vier Böden
  k.box('plain', 0, 0.08, 0, 1.15, 0.62, 0.44, WHITE);
  for (const s of [-1, 1]) {
    k.box('plain', s * 0.29, 0.1, 0.226, 0.565, 0.58, 0.014, SAGE);
    k.box('chrome', s * 0.05, 0.4, 0.238, 0.014, 0.2, 0.012, STEEL);
    k.box('glass', s * 0.29, 0.73, 0.226, 0.55, 1.28, 0.008, 0xdff0ea);
    for (const [y, h] of [[0.72, 0.025], [1.995, 0.025]]) k.box('plain', s * 0.29, y, 0.226, 0.565, h, 0.016, WHITE);
    for (const q of [-1, 1]) k.box('plain', s * 0.29 + q * 0.27, 0.72, 0.226, 0.022, 1.3, 0.016, WHITE);
    k.box('chrome', s * 0.045, 1.2, 0.238, 0.014, 0.24, 0.012, STEEL);
  }
  k.box('glow', 0, 2.005, 0.16, 1.1, 0.01, 0.02, 0xe8fff4, 1.5);
  for (let j = 0; j < 4; j++) {
    const y = 0.7 + j * 0.325;
    if (j) k.box('glass', 0, y, 0, 1.13, 0.012, 0.4, 0xdff0ea), k.box('chrome', 0, y, 0.2, 1.13, 0.012, 0.008, STEEL);
    let x = -0.5;
    for (let i = 0; x < 0.5; i++) {
      const r = rnd(seed, i, j + 30);
      if (r < 0.62) sample(k, x, y + 0.012, 0.04 + 0.06 * rnd(seed, i, j + 40), seed + i * 11 + j), (x += 0.105);
      else if (r < 0.82) k.box('plain', x + 0.05, y + 0.012, 0.02, 0.17, 0.13 + 0.06 * rnd(seed, i, 5), 0.24, pick<Col>([0xdfe6e0, 0x3f6b52, 0xd8c49a], rnd(seed, i, 6))), (x += 0.23);
      else x += 0.12;
    }
  }
};

const vitrine: Draw = (k) => {
  k.box('blech', 0, 0, 0, 1.7, 0.06, 0.66, 0x1c211e);
  k.box('oak', 0, 0.06, 0, 1.8, 0.74, 0.76, OAK);
  for (let i = 1; i < 6; i++) for (const s of [-1, 1]) k.box('plain', -0.9 + i * 0.3, 0.06, s * 0.3805, 0.006, 0.74, 0.002, 0x4a3c2c);
  k.box('plain', 0, 0.8, 0, 1.76, 0.015, 0.72, 0x26342e);
  k.box('glass', 0, 0.8, 0, 1.78, 0.52, 0.74, 0xe4f4ee);
  for (const x of [-0.89, 0.89]) for (const z of [-0.37, 0.37]) k.box('chrome', x, 0.8, z, 0.014, 0.52, 0.014, 0xb0b8b2);
  for (const z of [-0.37, 0.37]) k.box('chrome', 0, 1.306, z, 1.8, 0.014, 0.014, 0xb0b8b2);
  for (const x of [-0.89, 0.89]) k.box('chrome', x, 1.306, 0, 0.014, 0.014, 0.74, 0xb0b8b2);
  // drei Erdschollen für die Pflanzen (flora.ts), Schildchen davor
  for (const x of [-0.56, 0, 0.56]) {
    k.lathe('dirt', x, 0.812, 0, [[0.19, 0], [0.17, 0.04], [0.09, 0.07], [0, 0.075]], 0x9a8a74, 1, 14);
    for (const s of [-1, 1]) k.sign('print', `tag${Math.round(x / 0.56) + 1}`, x, 0.835, s * 0.29, 0.24, 0.08, 1, s > 0 ? 0 : Math.PI, 0);
  }
};

const planttub: Draw = (k, _d, seed) => {
  k.lathe('concrete', 0, 0, 0, [[0, 0], [0.24, 0], [0.335, 0.5], [0.33, 0.52], [0.285, 0.52], [0.28, 0.46], [0, 0.46]], pick<Col>([0xf2f2ec, 0x8d9a8c], rnd(seed, 1)), 1, 28);
  k.cyl('dirt', 0, 0.44, 0, 0.28, 0.28, 0.03, 0x8a7a64, 1, 20);
};

// ---------------------------------------------------------------------------------------------------------------------
// Wände und Leuchten (ohne Kollision)

const slatwall: Draw = (k, d) => {
  const w = d.size!.x,
    h = d.size!.y,
    n = Math.max(2, Math.round(w / 0.07));
  k.box('plain', 0, 0, 0.007, w, h, 0.012, 0x2a241d);
  for (let i = 0; i < n; i++) k.box('oak', -w / 2 + ((i + 0.5) * w) / n, 0, 0.027, 0.038, h, 0.028, OAK, 0.88 + 0.22 * rnd(i, Math.round(d.pos.x * 3), 2));
};

const mosswall: Draw = (k, d, seed) => {
  const w = d.size!.x,
    h = d.size!.y,
    f = 0.06;
  for (const s of [-1, 1]) k.box('oak', s * (w / 2 - f / 2), 0, 0.03, f, h, 0.06, OAK);
  for (const y of [0, h - f]) k.box('oak', 0, y, 0.03, w - 2 * f, f, 0.06, OAK);
  // Flächen aus verschiedenen Moosen mit ausgefransten Rändern, davor kleine Polster
  const noise = (x: number, y: number, q: number) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      u = THREE.MathUtils.smoothstep(x - i, 0, 1),
      v = THREE.MathUtils.smoothstep(y - j, 0, 1),
      at = (a: number, b: number) => rnd(seed + a * 57, b, q);
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(i, j), at(i + 1, j), u), THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
  };
  const fbm = (x: number, y: number, q: number) => noise(x, y, q) * 0.52 + noise(x * 2.1, y * 2.1, q + 1) * 0.27 + noise(x * 4.3, y * 4.3, q + 2) * 0.21;
  const tone = (x: number, y: number, out: THREE.Color) => {
    const a = fbm(x * 0.8 + 9, y * 1.1 + 9, 1),
      b = fbm(x * 1.3 + 40, y * 1.6 + 40, 5);
    out.copy(MOSS[0]).lerp(MOSS[1], THREE.MathUtils.smoothstep(a, 0.38, 0.5)).lerp(MOSS[2], THREE.MathUtils.smoothstep(a, 0.56, 0.62));
    return out.lerp(MOSS[3], THREE.MathUtils.smoothstep(b, 0.58, 0.63)).multiplyScalar(0.8 + 0.45 * noise(x * 9, y * 9, 9));
  };
  const step = k.detail >= 0.5 ? 0.06 : 0.14,
    nx = Math.round((w - 2 * f) / step),
    ny = Math.round((h - 2 * f) / step);
  const g = new THREE.PlaneGeometry(w - 2 * f, h - 2 * f, nx, ny);
  const p = g.getAttribute('position'),
    uv = g.getAttribute('uv') as THREE.BufferAttribute,
    col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      edge = Math.min(w / 2 - f - Math.abs(x), h / 2 - f - Math.abs(y));
    p.setZ(i, (0.014 + 0.026 * fbm(x * 3 + 20, y * 3 + 20, 12)) * (edge < 0.01 ? 0.5 : 1));
    uv.setXY(i, x / 0.7, y / 0.7);
    tone(x, y, c);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  k.add('hedge', g.translate(0, h / 2, 0));
  const tufts = Math.round(w * h * (k.detail >= 0.5 ? 9 : 3));
  for (let i = 0; i < tufts; i++) {
    const x = (rnd(seed, i, 21) - 0.5) * (w - 0.5),
      y = (rnd(seed, i, 22) - 0.5) * (h - 0.5);
    if (fbm(x * 1.1 + 70, y * 1.1 + 70, 15) < 0.5) continue;
    const r = 0.05 + 0.08 * rnd(seed, i, 23);
    tone(x, y, c);
    k.add('hedge', new THREE.IcosahedronGeometry(r, 1).scale(1, 0.85, 0.4 * Math.min(1, 0.09 / r)).translate(x, h / 2 + y, 0.022), [c.r * 1.25, c.g * 1.25, c.b * 1.1]);
  }
};
const MOSS = [
  [0.42, 0.62, 0.3],
  [0.92, 1.16, 0.6],
  [1.65, 1.85, 0.9],
  [2.2, 2.0, 1.25],
].map(([r, g, b]) => new THREE.Color(r, g, b));

const wallart: Draw = (k, d) => {
  const w = d.size!.x,
    h = d.size!.y,
    lit = d.text!.startsWith('lit:'),
    cell = d.text!.replace('lit:', '');
  if (lit) {
    k.box('plain', 0, -h / 2, 0.02, w, h, 0.034, 0x121513);
    k.sign('lit', cell, 0, 0, 0.0385, w - 0.03, h - 0.03, 0.85);
    return;
  }
  const f = cell === 'white' ? 0.018 : 0.028;
  k.box('plain', 0, -h / 2 + 0.01, 0.012, w - 0.02, h - 0.02, 0.016, 0xf2f0ea);
  k.sign('print', cell, 0, 0, 0.022, w - 2 * f, h - 2 * f);
  const frame: PlaceMat = cell === 'white' ? 'blech' : 'oak',
    tint = cell === 'white' ? 0xc4cac6 : OAK;
  for (const s of [-1, 1]) {
    k.box(frame, s * (w / 2 - f / 2), -h / 2, 0.018, f, h, 0.034, tint);
    k.box(frame, 0, s * (h / 2 - f / 2) - f / 2, 0.018, w - 2 * f, f, 0.034, tint);
  }
  if (cell === 'white') {
    k.box('blech', 0, -h / 2 - 0.012, 0.03, w * 0.5, 0.012, 0.05, tint);
    for (const [i, c] of ([0x1c4fa0, 0xb03028, 0x2f7a48] as const).entries()) k.cyl('plain', -0.15 + i * 0.16, -h / 2 + 0.01, 0.036, 0.008, 0.008, 0.12, c, 1, 8, 'x');
  }
};

const wallshelf: Draw = (k, d, seed) => {
  const w = d.size!.x;
  for (const y of [0, 0.42]) {
    k.box('oak', 0, y, 0.115, w, 0.03, 0.22, OAK);
    for (const s of [-1, 1]) k.box('blech', s * (w / 2 - 0.25), y - 0.07, 0.08, 0.02, 0.07, 0.15, IRON);
    let x = -w / 2 + 0.08;
    for (let i = 0; x < w / 2 - 0.12; i++) {
      const r = rnd(seed, i, y * 10 + 1);
      if (r < 0.3) books(k, x, x + 0.2, y + 0.03, 0.1, seed + i), (x += 0.27);
      else if (r < 0.58) sprout(k, x + 0.05, y + 0.03, 0.11, 0.05, 0.19, seed + i * 3), (x += 0.19);
      else if (r < 0.9) sample(k, x + 0.02, y + 0.03, 0.11, seed + i * 5), (x += 0.12);
      else x += 0.14;
    }
  }
};

const pendant: Draw = (k, d) => {
  const r = d.size!.x,
    drop = d.size!.y,
    h = r * 0.72;
  k.lathe('blech', 0, 0, 0, [[r, 0], [r * 0.96, h * 0.12], [r * 0.32, h * 0.86], [r * 0.2, h], [0, h]], 0x24302a, 1, 26);
  k.lathe('glow', 0, 0.004, 0, [[0, h * 0.2], [r * 0.9, h * 0.1]], 0xffcf96, 0.85, 24);
  k.sphere('glow', 0, h * 0.22, 0, r * 0.26, 0xffe2b8, 2.2, 2);
  k.cyl('chrome', 0, h, 0, r * 0.1, r * 0.1, 0.05, 0xb58a3c, 1, 12);
  k.cyl('plain', 0, h, 0, 0.004, 0.004, drop - h, 0x141614, 1, 5);
  k.cyl('blech', 0, drop - 0.03, 0, 0.05, 0.05, 0.03, 0x24302a, 1, 16);
};

const ringlamp: Draw = (k, d) => {
  const r = d.size!.x;
  k.add('blech', new THREE.TorusGeometry(r, 0.05, 4, 72).rotateX(Math.PI / 2).scale(1, 1.1, 1), 0xd8d2c4);
  k.add('glow', new THREE.RingGeometry(r - 0.034, r + 0.034, 72).rotateX(Math.PI / 2).translate(0, -0.056, 0), 0xffe8c8, 1.9);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094 + 0.4;
    k.cyl('plain', Math.sin(a) * r, 0.04, Math.cos(a) * r, 0.004, 0.004, d.size!.y - 0.04, 0x2a2e2a, 1, 5);
  }
};

export const ROOM_PLACES = { loungesofa, slatbench, cafebar, cafeback, workdesk, officechair, labcabinet, vitrine, planttub, slatwall, mosswall, wallart, wallshelf, pendant, ringlamp };
export const ROOM_HANGING = ['slatwall', 'mosswall', 'wallart', 'wallshelf', 'pendant', 'ringlamp'] as const;
