import * as THREE from 'three';
import { hash32, type Decor } from '@strike/shared';
import type { Col, PlaceKit } from './placeKit';

/**
 * Unverwechselbare Orte (prozedural): Läden, Garküchen, Metro-Vorhalle auf Neon; Tankstelle, Färberhof, Brennofen und
 * Stadttor auf Dustfront. Jede Funktion zeichnet um den Ursprung (unten mittig, Vorderseite +Z) genau in den Körpern,
 * die COVER_PARTS für die Kollision festlegt. Kleinteile, die keine Kugel aufhalten (Laternen, Seile, Stoff), hängen
 * über Kopfhöhe.
 */
type Draw = (k: PlaceKit, d: Decor, seed: number) => void;
const rnd = (a: number, b = 0, c = 0) => (hash32(a, b, c) % 10000) / 10000;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const pick = <T>(list: readonly T[], r: number) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

const IRON = 0x1b1e22,
  CREAM = 0xe9dfc8,
  DARKWOOD = 0x5a3a26,
  BRASS = 0xb58a3c,
  STEEL = 0xc4c8cc;

// ---------------------------------------------------------------------------------------------------------------------
// gemeinsame Kleinteile

/** Flasche aus farbigem Glas mit Etikett */
function bottle(k: PlaceKit, x: number, y: number, z: number, h: number, seed: number) {
  const r = h * (0.13 + 0.05 * rnd(seed, 1));
  const col = pick<Col>([0x2c6b2f, 0x7a3a12, 0xc9d8dc, 0x1d3f7a, 0xb8641c, 0x7a1424, 0xd8c26a, 0x2a8a80], rnd(seed, 2));
  const sh = 0.52 + 0.14 * rnd(seed, 3);
  k.lathe('gloss', x, y, z, [[0, 0], [r, 0], [r, h * sh], [r * 0.36, h * (sh + 0.16)], [r * 0.32, h * 0.96], [0, h * 0.96]], col, 1, 9);
  k.cyl('plain', x, y + h * 0.93, z, r * 0.4, r * 0.4, h * 0.07, pick<Col>([0x111111, 0xa8241c, 0xc8a24a], rnd(seed, 4)), 1, 8);
  k.cyl('plain', x, y + h * 0.14, z, r * 1.02, r * 1.02, h * 0.24, pick<Col>([0xefe6d0, 0x1a1a1a, 0xd8b25a, 0xf4f4f4], rnd(seed, 5)), 1, 9);
}
/** Reihe Flaschen auf einem Bord */
function bottles(k: PlaceKit, x0: number, x1: number, y: number, z: number, hMax: number, seed: number) {
  let x = x0;
  for (let i = 0; x < x1; i++) {
    const h = hMax * (0.74 + 0.26 * rnd(seed, i, 6));
    bottle(k, x, y, z + (rnd(seed, i, 7) - 0.5) * 0.06, h, seed * 131 + i);
    x += 0.085 + 0.07 * rnd(seed, i, 8) + (rnd(seed, i, 9) > 0.9 ? 0.12 : 0);
  }
}
/** Schale mit Suppe, Nudeln, Ei und Lauch */
function bowl(k: PlaceKit, x: number, y: number, z: number, seed: number) {
  const outer = pick<Col>([0x15233a, 0x8c1f1a, 0x1c1c1e], rnd(seed, 1));
  k.lathe('gloss', x, y, z, [[0.045, 0], [0.05, 0.015], [0.09, 0.045], [0.115, 0.09], [0.108, 0.09], [0.1, 0.07]], outer, 1, 16);
  k.cyl('gloss', x, y + 0.066, z, 0.103, 0.103, 0.008, pick<Col>([0xb2561c, 0x8a4a18, 0xc98a36, 0xa8321a], rnd(seed, 2)), 1, 16);
  for (let i = 0; i < 3; i++) k.add('plain', new THREE.TorusGeometry(0.03 + i * 0.013, 0.005, 4, 14).rotateX(Math.PI / 2).translate(x - 0.02, y + 0.077 + i * 0.002, z + 0.015), 0xf0d48c);
  k.sphere('plain', x + 0.045, y + 0.076, z - 0.03, 0.022, 0xfff6e6, 1, 1, 0.5);
  k.sphere('plain', x + 0.045, y + 0.083, z - 0.03, 0.011, 0xf2a41e, 1, 1, 0.6);
  for (let i = 0; i < 5; i++) k.box('plain', x - 0.06 + rnd(seed, i, 3) * 0.06, y + 0.077, z - 0.055 + rnd(seed, i, 4) * 0.05, 0.012, 0.006, 0.012, 0x4c9a3c);
  // Stäbchen quer über dem Rand
  k.box('plain', x + 0.02, y + 0.092, z + 0.05, 0.23, 0.005, 0.005, 0x6a3a1e, 1, [0, 0.3, 0]);
  k.box('plain', x + 0.02, y + 0.092, z + 0.066, 0.23, 0.005, 0.005, 0x6a3a1e, 1, [0, 0.22, 0]);
}
/** Kochtopf aus Edelstahl mit Deckelrand */
function pot(k: PlaceKit, x: number, y: number, z: number, r: number, h: number, lid = true) {
  k.lathe('chrome', x, y, z, [[0, 0], [r, 0], [r, h], [r * 1.04, h], [r * 0.95, h], [r * 0.95, h * 0.85], [0, h * 0.85]], STEEL, 0.8, 18);
  if (lid) {
    k.lathe('chrome', x, y + h, z, [[r * 1.03, 0], [r * 0.7, h * 0.14], [0, h * 0.2]], STEEL, 0.9, 18);
    k.cyl('plain', x, y + h * 1.18, z, 0.025, 0.03, 0.03, IRON, 1, 10);
  }
}
/** Barhocker mit gepolstertem Sitz, Oberkante h */
function stool(k: PlaceKit, x: number, z: number, h: number, seat: Col) {
  k.cyl('chrome', x, 0, z, 0.16, 0.15, 0.025, STEEL, 0.7, 18);
  k.cyl('chrome', x, 0.02, z, 0.028, 0.028, h - 0.1, STEEL, 0.75, 10);
  k.add('chrome', new THREE.TorusGeometry(0.12, 0.011, 6, 18).rotateX(Math.PI / 2).translate(x, h * 0.36, z), STEEL, 0.75);
  k.lathe('gloss', x, h - 0.09, z, [[0, 0], [0.15, 0], [0.17, 0.025], [0.17, 0.065], [0.14, 0.09], [0, 0.09]], seat, 1, 20);
}
/** Zimmerpflanze/Strauß: Blattbüschel mit Blüten */
function bouquet(k: PlaceKit, x: number, y: number, z: number, r: number, bloom: Col, seed: number) {
  const n = k.detail >= 0.5 ? 13 : 7;
  for (let i = 0; i < 6; i++) {
    const a = rnd(seed, i, 1) * 6.28,
      q = r * 0.7;
    k.add('plain', new THREE.ConeGeometry(r * 0.17, r * 1.25, 4).rotateX(0.55).rotateY(a).translate(x + Math.sin(a) * q * 0.5, y + r * 0.35, z + Math.cos(a) * q * 0.5), i % 2 ? 0x3a8a3a : 0x58ac4c);
  }
  for (let i = 0; i < n; i++) {
    const a = i * 2.4,
      q = r * Math.sqrt((i + 0.5) / n);
    const cx = x + Math.cos(a) * q,
      cz = z + Math.sin(a) * q * 0.8,
      cy = y + r * (1.05 - 0.45 * (q / r) ** 2) + rnd(seed, i, 2) * 0.03;
    k.sphere('plain', cx, cy, cz, r * (0.2 + 0.06 * rnd(seed, i, 3)), bloom, 1 + 0.6 * rnd(seed, i, 4), 1, 0.72);
    k.sphere('plain', cx, cy + r * 0.13, cz, r * 0.075, 0xf4d04a, 1, 0);
  }
}

/** Ziegeldach (Pultdach nach vorn geneigt): Bretter mit Rundstäben */
function tiledRoof(k: PlaceKit, w: number, y: number, z0: number, z1: number, drop: number, color: Col) {
  const len = Math.hypot(z1 - z0, drop),
    tilt = Math.atan2(drop, z1 - z0);
  k.box('plain', 0, y - 0.03, (z0 + z1) / 2, w, 0.05, len, color, 0.75, [tilt, 0, 0]);
  const n = Math.round(w / 0.16);
  for (let i = 0; i <= n; i++) k.add('plain', new THREE.CylinderGeometry(0.035, 0.035, len, 7).rotateX(Math.PI / 2 + tilt).translate(-w / 2 + (i * w) / n, y + 0.025, (z0 + z1) / 2), color, i % 2 ? 1 : 0.88);
}

// ---------------------------------------------------------------------------------------------------------------------
// Neon

const NOREN = ['norenRed', 'norenBlue'] as const;
/** Noren (Stoffbahnen mit Schriftzeichen) an der Stange, beidseitig bedruckt */
function noren(k: PlaceKit, cell: string, x: number, top: number, z: number, w: number, h: number) {
  k.cyl('plain', x, top, z, 0.014, 0.014, w + 0.1, 0x3a2414, 1, 8, 'x');
  k.sign('print', cell, x, top - h / 2, z + 0.004, w, h);
  k.sign('print', cell, x, top - h / 2, z - 0.004, w, h, 0.8, Math.PI);
}

const yatai: Draw = (k, _d, seed) => {
  const blue = seed % 2 === 0;
  const wood: Col = 0xb08058;
  // Wagenkasten mit Brettern, Rädern und Tresenplatte
  k.box('wood', 0, 0.16, -0.02, 2.5, 0.78, 0.76, wood, 0.8);
  k.box('wood', 0, 0.94, -0.02, 2.6, 0.06, 0.85, 0xd8a878);
  for (const x of [-1.24, -0.42, 0.42, 1.24]) k.box('wood', x, 0.14, 0.365, 0.07, 0.8, 0.03, DARKWOOD);
  k.box('wood', 0, 0.86, 0.37, 2.5, 0.06, 0.03, DARKWOOD);
  for (const s of [-1, 1]) {
    k.add('plain', new THREE.TorusGeometry(0.2, 0.03, 6, 20).translate(s * 0.86, 0.23, 0.38), 0x141414);
    for (let i = 0; i < 4; i++) k.box('plain', s * 0.86, 0.22, 0.38, 0.38, 0.016, 0.016, DARKWOOD, 1, [0, 0, (i * Math.PI) / 4]);
    k.sphere('plain', s * 0.86, 0.23, 0.39, 0.035, BRASS);
  }
  k.sign('print', 'yataiMenu', 0, 0.55, 0.384, 0.78, 0.25);
  // Pfosten, Querträger, Dach
  for (const x of [-1.22, 1.22]) for (const z of [-0.38, 0.34]) k.box('wood', x, 1, z, 0.06, 1.36, 0.06, DARKWOOD);
  for (const z of [-0.38, 0.34]) k.box('wood', 0, 2.26, z, 2.6, 0.07, 0.06, DARKWOOD);
  tiledRoof(k, 3.06, 2.45, -0.72, 0.92, 0.24, blue ? 0x24405c : 0x6e2a20);
  k.box('wood', 0, 2.31, 0.9, 3.06, 0.05, 0.05, DARKWOOD);
  // Rückwand aus Latten, Regalbrett mit Flaschen
  for (let i = 0; i < 9; i++) k.box('wood', 0, 1.06 + i * 0.13, -0.4, 2.44, 0.1, 0.02, wood, 0.55 + 0.12 * (i % 3));
  k.box('wood', 0, 1.62, -0.3, 2.3, 0.025, 0.17, DARKWOOD);
  bottles(k, -1.08, 1.05, 1.645, -0.3, 0.27, seed + 3);
  noren(k, NOREN[blue ? 1 : 0], 0, 2.29, 0.62, 2.3, 0.36);
  // Lichtleiste unter dem Dach und Lampions an den Ecken
  k.box('glow', 0, 2.235, 0.05, 2.1, 0.022, 0.05, 0xffc678, 2.2);
  for (const s of [-1, 1]) k.chochin(s * 1.42, 2.12, 0.72, 0.14, blue ? 0xff9a3a : 0xff3a22, 1.7);
  // Garküche: Grill mit Spießen, Dampfkörbe, Topf, Schalen
  k.box('chrome', -0.62, 1, -0.06, 0.82, 0.13, 0.36, 0x3a3c40);
  k.box('glow', -0.62, 1.128, -0.06, 0.74, 0.008, 0.28, 0xff4a10, 1.5);
  for (let i = 0; i < 9; i++) k.box('chrome', -0.98 + i * 0.09, 1.145, -0.06, 0.008, 0.008, 0.36, IRON);
  for (let i = 0; i < 8; i++) {
    const x = -0.94 + i * 0.092;
    k.box('plain', x, 1.165, 0.02, 0.008, 0.008, 0.36, 0xd8b06a);
    for (let j = 0; j < 4; j++) k.box('gloss', x, 1.155, -0.12 + j * 0.055, 0.04, 0.032, 0.046, j % 2 ? 0x8a4418 : 0x6e3010, 1 + 0.3 * rnd(seed, i, j));
  }
  for (let j = 0; j < 3; j++) k.cyl('plain', 0.18, 1 + j * 0.1, -0.08, 0.165, 0.165, 0.09, j % 2 ? 0xc89a5a : 0xb88848, 1, 20), k.cyl('plain', 0.18, 1.088 + j * 0.1, -0.08, 0.172, 0.172, 0.012, 0x8a5c2a, 1, 20);
  for (let i = 0; i < 5; i++) k.sphere('plain', 0.18 + Math.cos(i * 1.257) * 0.09, 1.31, -0.08 + Math.sin(i * 1.257) * 0.09, 0.045, 0xfff3e0, 1, 1, 0.75);
  pot(k, 0.66, 1, -0.12, 0.18, 0.26);
  bowl(k, 0.98, 1, 0.12, seed + 1);
  bowl(k, 0.62, 1, 0.24, seed + 2);
};

const ramenbar: Draw = (k, _d, seed) => {
  const L = 11;
  // Herdzeile an der Wand: Edelstahl mit Schubladen, Brennern und Töpfen
  k.box('chrome', 0, 0.08, -0.86, L, 0.8, 0.56, 0x9aa0a6, 0.7);
  k.box('chrome', 0, 0.88, -0.85, L, 0.04, 0.6, STEEL, 0.9);
  k.box('plain', 0, 0, -0.9, L, 0.08, 0.5, 0x101214);
  for (let i = 0; i < 11; i++) {
    k.box('chrome', -5 + i, 0.14, -0.572, 0.92, 0.7, 0.02, i % 3 === 1 ? 0x70767c : 0xaab0b6, 0.75);
    k.box('plain', -5 + i, 0.74, -0.555, 0.5, 0.022, 0.02, IRON);
  }
  // Wandfliesen hinter dem Herd
  k.box('kachel', 0, 0.92, -1.14, L, 1.4, 0.02, 0xfff2dc);
  for (const y of [1.42, 1.44]) k.box('plain', 0, y, -1.128, L, 0.03, 0.008, 0xa8241c);
  for (const x of [-4.4, -3.7, -1.2, -0.5, 2.9, 3.6]) {
    k.cyl('plain', x, 0.92, -0.85, 0.2, 0.17, 0.035, IRON, 1, 16);
    k.add('glow', new THREE.TorusGeometry(0.1, 0.008, 5, 18).rotateX(Math.PI / 2).translate(x, 0.962, -0.85), 0x3a8cff, 2.2);
    pot(k, x, 0.965, -0.85, 0.17 + 0.05 * rnd(seed, x * 10), 0.24 + 0.14 * rnd(seed, x * 10, 2), rnd(seed, x * 10, 3) > 0.35);
  }
  // Nudelkörbe, Schneidbrett, Schüsselstapel
  for (let i = 0; i < 4; i++) k.cyl('chrome', -2.75 + i * 0.22, 0.92, -0.82, 0.07, 0.085, 0.16, STEEL, 0.8, 12), k.box('plain', -2.75 + i * 0.22, 1.05, -0.64, 0.02, 0.02, 0.26, DARKWOOD);
  k.box('wood', 0.75, 0.92, -0.82, 0.7, 0.035, 0.4, 0xe0b888);
  for (let i = 0; i < 6; i++) k.cyl('gloss', 0.5 + i * 0.09, 0.955, -0.82, 0.025, 0.025, 0.05, 0x5aa84a, 1, 8, 'x');
  for (let s = 0; s < 3; s++) for (let i = 0; i < 6; i++) k.lathe('gloss', 1.55 + s * 0.27, 0.92 + i * 0.035, -0.86, [[0.05, 0], [0.11, 0.07], [0.105, 0.07]], s === 1 ? 0x8c1f1a : 0x15233a, 1, 14);
  bottles(k, 4.15, 5.3, 0.92, -0.95, 0.3, seed + 11);
  // Dunstabzug mit Filtern, Licht und Bord
  k.box('chrome', 0, 2.45, -0.75, L, 0.5, 0.8, 0x8c9298, 0.7);
  k.box('chrome', 0, 2.25, -0.75, L, 0.2, 0.8, 0xb6bcc2, 0.8);
  k.box('glow', 0, 2.243, -0.6, L - 0.6, 0.012, 0.12, 0xffd9a0, 2);
  for (let i = 0; i < 10; i++) k.box('plain', -4.5 + i, 2.245, -0.92, 0.9, 0.008, 0.3, 0x24282c);
  k.box('wood', 0, 1.72, -1.02, L - 0.4, 0.03, 0.22, DARKWOOD);
  for (const x of [-5, -2.5, 0, 2.5, 5]) k.box('plain', x, 1.6, -1.06, 0.03, 0.14, 0.14, IRON);
  bottles(k, -5, -2.7, 1.75, -1.02, 0.28, seed + 21);
  for (let i = 0; i < 9; i++) k.lathe('gloss', -2.2 + i * 0.27, 1.75, -1.02, [[0.05, 0], [0.11, 0.08], [0.105, 0.08]], i % 2 ? 0xe8e2d4 : 0x15233a, 1, 14), k.lathe('gloss', -2.2 + i * 0.27, 1.79, -1.02, [[0.05, 0], [0.11, 0.08], [0.105, 0.08]], i % 2 ? 0xe8e2d4 : 0x15233a, 1, 14);
  bottles(k, 0.8, 5, 1.75, -1.02, 0.28, seed + 31);
  // Tresen: dunkles Holz mit Lattenfront, helle Platte, Fußstange, Lichtkante
  k.box('wood', 0, 0.05, 0.78, L, 0.95, 0.52, DARKWOOD, 0.9);
  k.box('plain', 0, 0, 0.78, L - 0.1, 0.06, 0.46, 0x0c0c0e);
  const n = k.detail >= 0.5 ? 92 : 40;
  for (let i = 0; i < n; i++) k.box('wood', -L / 2 + ((i + 0.5) * L) / n, 0.1, 1.05, 0.055, 0.86, 0.03, 0xa86c42, 0.8 + 0.3 * rnd(seed, i, 5));
  k.box('wood', 0, 1, 0.8, L, 0.06, 0.6, 0xe8b27c);
  k.box('glow', 0, 0.975, 1.072, L - 0.05, 0.014, 0.014, 0xff7a2a, 2.2);
  for (const z of [1.09]) k.cyl('chrome', 0, 0.2, z, 0.018, 0.018, L - 0.4, BRASS, 1, 8, 'x');
  // Gedeck
  for (const [i, x] of [-4.2, -2.8, -1.4, 0, 1.4, 2.8, 4.2].entries()) {
    stool(k, x, 1.5, 0.72, i % 2 ? 0x8c1f1a : 0x7a1a16);
    if (i !== 3 && i !== 5) bowl(k, x, 1.06, 0.9, seed + i);
    if (i % 2 === 0) {
      k.cyl('gloss', x + 0.42, 1.06, 0.72, 0.03, 0.026, 0.11, 0x3a1408, 1, 10);
      k.cyl('plain', x + 0.5, 1.06, 0.74, 0.035, 0.035, 0.1, 0x7a4a28, 1, 10);
      for (let j = 0; j < 6; j++) k.box('plain', x + 0.5 + (rnd(i, j) - 0.5) * 0.04, 1.08, 0.74 + (rnd(i, j, 2) - 0.5) * 0.04, 0.005, 0.2, 0.005, 0xe0b070);
    }
  }
  // Pfosten, Träger mit Leuchttafeln, Noren und Lampions
  for (const s of [-1, 1]) k.box('wood', s * 5.42, 1.06, 0.82, 0.16, 1.3, 0.16, DARKWOOD);
  k.box('wood', 0, 2.36, 0.82, L, 0.5, 0.18, DARKWOOD, 0.8);
  for (let i = 0; i < 5; i++) {
    k.sign('lit', `menu${i}`, -4.3 + i * 2.15, 2.61, 0.918, 2, 0.4375, 1.15);
    k.sign('lit', `menu${i}`, 4.3 - i * 2.15, 2.61, 0.722, 2, 0.4375, 0.8, Math.PI);
  }
  for (let i = 0; i < 5; i++) noren(k, 'norenRed', -4.3 + i * 2.15, 2.35, 0.97, 1.9, 0.33);
  // Pendelleuchten über dem Tresen
  for (let i = 0; i < 6; i++) k.chochin(-4.6 + i * 1.84, 2.02, 0.4, 0.13, 0xff4a22, 1.8);
};

const metrohall: Draw = (k, _d, seed) => {
  // Fliesenwand mit Zierband bis unter das Vordach (liegt an der Hauswand)
  const back = -1.575;
  k.box('kachel', 0, 0, back, 16.2, 3.4, 0.05, 0xffffff);
  k.box('gloss', 0, 1.36, back + 0.03, 16.2, 0.16, 0.012, 0xd4147c);
  k.box('gloss', 0, 1.55, back + 0.03, 16.2, 0.04, 0.012, 0x178aa8);
  k.box('gloss', 0, 0, back + 0.035, 16.2, 0.14, 0.02, 0x20262c);
  // Rollgitter vor dem geschlossenen Abgang
  k.box('plain', 0, 0, back + 0.03, 4.72, 2.72, 0.02, 0x05070a);
  const slats = k.detail >= 0.5 ? 34 : 16;
  for (let i = 0; i < slats; i++) k.box('chrome', 0, 0.02 + (i * 2.66) / slats, back + 0.055, 4.6, 0.05, 0.02, 0x9aa2aa, i % 2 ? 0.75 : 0.9);
  for (const x of [-2.36, -0.78, 0.78, 2.36]) k.box('chrome', x, 0, back + 0.065, 0.09, 2.72, 0.04, 0x5a626a);
  k.box('blech', 0, 2.7, back + 0.08, 4.9, 0.32, 0.14, 0x1a2230);
  k.sign('lit', 'closed', 0, 2.86, back + 0.155, 1.7, 0.28, 1.4);
  // Stationsname, Linienplan, Werbung in Leuchtkästen
  const box = (cell: string, x: number, y: number, w: number, h: number, i = 1) => {
    k.box('blech', x, y - h / 2 - 0.05, back + 0.05, w + 0.1, h + 0.1, 0.05, IRON);
    k.sign('lit', cell, x, y, back + 0.08, w, h, i);
  };
  box('map', -4.6, 1.9, 1.75, 1.2, 0.95);
  box('ad1', -6.35, 1.85, 1.0, 1.375, 1.1);
  box('ad2', 7.62, 1.85, 0.84, 1.155, 1.1);
  box('stationName', -5.2, 2.98, 2.3, 0.5, 0.95);
  box('stationName', 5.3, 2.98, 2.3, 0.5, 0.95);
  // Fahrkartenautomaten
  for (const [i, x] of [4.3, 5.35, 6.4].entries()) {
    k.box('blech', x, 0, -1.31, 0.84, 1.9, 0.56, i === 1 ? 0x178aa8 : 0xd8dde0);
    k.box('plain', x, 0, -1.31, 0.86, 0.1, 0.58, 0x14181c);
    k.box('blech', x, 1.68, -1.025, 0.84, 0.22, 0.03, 0xd4147c);
    k.sign('lit', 'ticket', x - 0.06, 1.28, -1.02, 0.56, 0.4375, 1.1, 0, -0.12);
    k.box('plain', x - 0.06, 1.0, -1.024, 0.6, 0.02, 0.012, 0x14181c);
    k.box('plain', x + 0.31, 1.18, -1.026, 0.12, 0.26, 0.014, 0x23282e);
    for (let j = 0; j < 9; j++) k.box('chrome', x + 0.275 + (j % 3) * 0.035, 1.34 - Math.floor(j / 3) * 0.045, -1.018, 0.026, 0.03, 0.01, STEEL);
    k.box('glow', x + 0.31, 1.215, -1.018, 0.08, 0.012, 0.008, i === 0 ? 0xff3a20 : 0x38ff80, 2);
    k.box('plain', x, 0.52, -1.026, 0.42, 0.2, 0.014, 0x0c0e10);
    k.box('glow', x, 0.73, -1.02, 0.42, 0.01, 0.01, 0x29e6ff, 1.6);
  }
  // Säulen: rund, gefliest, mit Leuchtring
  for (const x of [-7.4, -2.6, 2.6, 7.4]) {
    k.cyl('kachel', x, 0, 1.27, 0.17, 0.17, 3.4, 0xffffff, 1, 20);
    k.cyl('chrome', x, 0, 1.27, 0.185, 0.185, 0.18, 0x7a828a, 1, 20);
    k.cyl('chrome', x, 3.28, 1.27, 0.24, 0.26, 0.12, 0x7a828a, 1, 20);
    k.add('glow', new THREE.TorusGeometry(0.178, 0.012, 6, 24).rotateX(Math.PI / 2).translate(x, 2.55, 1.27), 0xff2fa0, 2.4);
  }
  // Vordach: Blech mit leuchtender Untersicht und Schriftband
  k.box('blech', 0, 3.4, 0, 16.4, 0.35, 3.2, 0x222a36);
  for (let i = 0; i < 7; i++) k.box('glow', -6.9 + i * 2.3, 3.386, -0.1, 1.7, 0.016, 0.32, 0xf2f8ff, 1.6);
  for (const z of [-1, 1]) for (let i = 0; i < 28; i++) if (k.detail >= 0.5) k.box('plain', -8 + i * 0.592, 3.375, z * 0.85, 0.05, 0.03, 0.9, 0x39424e);
  k.box('glow', 0, 3.41, 1.605, 16.4, 0.03, 0.012, 0xff2fa0, 2.4);
  k.box('glow', 0, 3.7, 1.605, 16.4, 0.02, 0.012, 0x29e6ff, 2);
  k.box('blech', 0, 3.75, 1.35, 6.2, 0.62, 0.14, 0x141a24);
  k.sign('lit', 'metro', 0, 4.06, 1.425, 5.5, 0.6, 1.3);
  for (const x of [-2.4, 2.4]) k.box('chrome', x, 3.75, 1.2, 0.06, 0.4, 0.2, IRON);
  // Blindenleitstreifen vor den Sperren
  for (let i = 0; i < 40; i++) if (i % 2 === (seed & 1)) k.box('plain', -7.8 + i * 0.4, 0, -0.55, 0.36, 0.008, 0.3, 0xd8b030);
};

/**
 * Ladenfront: Schaufenster (Mitte bei x = −0,74, 4,64 m breit) und Eingangstür rechts daneben, Leuchtkasten und
 * Vordach darüber. Die Auslage zeichnet `inside` um die Fenstermitte, zwischen z −0,28 und 0,2.
 */
const shop =
  (sign: string, frame: Col, wall: Col, glow: number, inside: Draw): Draw =>
  (k, d, seed) => {
    const W = 6.2;
    k.box('plain', -0.74, 0.3, -0.29, 4.7, 2.3, 0.02, wall, glow);
    // Sockel mit Fliesen, Stützen, Leuchtkasten, Vordach
    k.box('kachel', -0.76, 0.05, 0.005, 4.68, 0.29, 0.59, frame, 1.5);
    k.box('plain', 0, 0, 0, W, 0.06, 0.6, 0x101214);
    k.box('blech', 0, 2.6, -0.02, W, 0.6, 0.6, frame, 0.8);
    k.box('blech', 0, 3.16, 0.02, W, 0.04, 0.64, 0x20242a);
    for (const x of [-3.06, 1.62, 3.06]) k.box('blech', x, 0.06, 0, 0.09, 2.54, 0.6, frame);
    for (const x of [-1.5, 0.02]) k.box('chrome', x, 0.34, 0.265, 0.035, 2.26, 0.05, 0x40464c);
    k.box('chrome', -0.74, 0.34, 0.27, 4.6, 0.04, 0.055, 0x40464c);
    k.box('blech', 0, 2.58, 0.5, W, 0.09, 0.46, 0x20242a);
    k.box('glow', 0, 2.6, 0.733, W - 0.04, 0.045, 0.006, frame === 0x2a1440 ? 0xb46bff : 0xfff4e4, 1.6);
    for (let i = 0; i < 5; i++) k.box('glow', -2.5 + i * 1.25, 2.572, 0.5, 0.5, 0.01, 0.12, 0xfff0da, 1.8);
    k.sign('lit', sign, 0, 2.93, 0.285, 4.5, 0.5, 1.15);
    k.box('glow', -0.74, 2.585, 0.0, 4.5, 0.014, 0.1, 0xfff0da, 1.9);
    k.add('glass', new THREE.PlaneGeometry(4.6, 2.24).translate(-0.74, 1.46, 0.285), 0xdfeeff);
    // Tür: heller Raum hinter Milchglas, Rahmen, Griff, Schild
    k.box('glow', 2.34, 0.08, 0.13, 1.34, 2.5, 0.01, frame === 0x2a1440 ? 0x9a6ad0 : wall, 0.42);
    for (const x of [1.72, 2.96]) k.box('chrome', x, 0.06, 0.17, 0.1, 2.52, 0.08, 0x5a6268);
    for (const [y, h] of [[0.06, 0.24], [2.44, 0.14]]) k.box('chrome', 2.34, y, 0.17, 1.24, h, 0.08, 0x5a6268);
    k.box('chrome', 1.9, 0.9, 0.235, 0.03, 0.6, 0.03, STEEL);
    k.box('plain', 2.34, 1.42, 0.142, 1.14, 0.05, 0.006, 0xffffff, 0.8);
    k.sign('lit', 'open', 2.42, 1.84, 0.146, 0.6, 0.2, 1.2);
    k.box('plain', 2.34, 0.06, 0.23, 1.3, 0.012, 0.16, 0x2a2c2e);
    k.shift(-0.74, 0, 0);
    inside(k, d, seed);
  };

const laundry = shop('laundry', 0x2f7fa6, 0xcfe6ec, 0.9, (k, _d, seed) => {
  const cloth: Col[] = [0xc23a3a, 0x2f5fae, 0xe8e4da, 0xe0a83a, 0x3f8a5a, 0x6a4a9a, 0xd87a9a];
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 6; i++) {
      const x = -1.95 + i * 0.78,
        y = 0.36 + j * 1.0,
        s = seed + i * 7 + j * 31;
      k.box('blech', x, y, -0.06, 0.74, 0.94, 0.42, 0xf2f4f4);
      k.box('plain', x, y + 0.78, 0.153, 0.72, 0.13, 0.012, j ? 0x26323a : 0x1c5a78);
      k.cyl('chrome', x + 0.24, y + 0.845, 0.165, 0.035, 0.035, 0.02, STEEL, 1, 14, 'z');
      k.box('glow', x - 0.18, y + 0.82, 0.162, 0.2, 0.05, 0.006, rnd(s, 1) > 0.4 ? 0x30ffb0 : 0xff9a30, 1.5);
      // Trommel: Chromring, Glas, Wäsche dahinter
      k.add('chrome', new THREE.TorusGeometry(0.235, 0.032, 8, 26).translate(x, y + 0.42, 0.165), STEEL, 0.95);
      k.add('plain', new THREE.CircleGeometry(0.225, 24).translate(x, y + 0.42, 0.156), 0x1a2228);
      if (rnd(s, 2) > 0.2)
        for (let c = 0; c < 5; c++) k.sphere('plain', x + (rnd(s, c, 3) - 0.5) * 0.24, y + 0.33 + rnd(s, c, 4) * 0.12, 0.158, 0.085, pick(cloth, rnd(s, c, 5)), 1, 1, 0.8);
    }
  k.box('blech', 0, 2.36, -0.06, 4.6, 0.18, 0.4, 0xb8ccd4);
  k.sign('lit', 'notice', 1.55, 2.44, 0.29, 0.34, 0.17, 1);
});

const flowers = shop('flowers', 0xb85a86, 0xd8b4c4, 0.9, (k, _d, seed) => {
  const blooms: Col[] = [0xe23a5a, 0xf6b2c8, 0xffffff, 0xf2c52a, 0x8a4ac8, 0xff7a3a, 0xd82a8a, 0x5a7ae0];
  for (let row = 0; row < 3; row++) {
    const y = 0.36 + row * 0.62,
      z = 0.1 - row * 0.12;
    k.box('wood', 0, y - 0.02 + (row ? 0 : 0.02), z - 0.04, 4.6, 0.04, 0.3, 0xa87a52);
    for (let i = 0; i < 9; i++) {
      const s = seed + row * 40 + i,
        x = -2.06 + i * 0.515;
      const h = 0.2 + 0.06 * rnd(s, 1);
      k.cyl(rnd(s, 2) > 0.5 ? 'chrome' : 'plain', x, y + 0.02, z - 0.03, 0.09, 0.115, h, pick<Col>([0xb8c0c4, 0x3f6a5a, 0xc87a4a, 0xe8e4da], rnd(s, 3)), 0.85, 14);
      bouquet(k, x, y + h, z - 0.03, 0.17, pick(blooms, rnd(s, 4)), s);
    }
  }
  // Hängende Blütenranken unter dem Leuchtkasten
  for (let i = 0; i < 26; i++) k.sphere('plain', -2.2 + i * 0.176, 2.44 + 0.07 * Math.sin(i * 1.7), 0.05 + 0.1 * rnd(seed, i), 0.075, i % 3 ? 0xf0a8c4 : 0x3f8a3a, 1, 1);
});

const records = shop('records', 0x2a1440, 0x1a1024, 1, (k, _d, seed) => {
  k.sign('lit', 'covers', 0, 1.77, -0.24, 4.5, 1.5, 0.8);
  // Plattenkisten mit Hüllen, davor aufgestellte Schallplatten
  for (let i = 0; i < 6; i++) {
    const x = -1.92 + i * 0.768;
    k.box('wood', x, 0.34, 0.02, 0.72, 0.3, 0.42, DARKWOOD);
    for (let j = 0; j < 16; j++) k.box('plain', x - 0.31 + j * 0.041, 0.48, 0, 0.016, 0.31 + 0.02 * rnd(seed, i, j), 0.32, new THREE.Color().setHSL(rnd(seed, i * 20 + j, 2), 0.6, 0.35 + 0.3 * rnd(seed, j, i)).getHex(), 1, [0, 0, 0.06]);
  }
  for (const [i, x] of [-1.6, 0, 1.6].entries()) {
    k.cyl('gloss', x, 2.28, 0.05, 0.2, 0.2, 0.008, 0x0a0a0c, 1, 30, 'z');
    k.cyl('plain', x, 2.28, 0.056, 0.07, 0.07, 0.008, [0xffb02e, 0xff2fa0, 0x29e6ff][i], 1, 20, 'z');
  }
});

const pharmacy = shop('pharmacy', 0x2f8a5a, 0xe4f4ea, 0.95, (k, _d, seed) => {
  k.sign('lit', 'drugs', 0, 1.66, -0.24, 4.5, 1.5, 0.75);
  k.box('blech', 0, 0.34, 0.02, 4.4, 0.42, 0.4, 0xf4f8f5);
  k.box('glow', 0, 0.75, 0.225, 4.4, 0.012, 0.008, 0x38ff90, 1.6);
  for (let i = 0; i < 14; i++) bottle(k, -2 + i * 0.3, 0.76, 0.05, 0.2 + 0.08 * rnd(seed, i), seed + i * 3);
  // Leuchtkreuz am Leuchtkasten
  for (const [w, h] of [[0.44, 0.15], [0.15, 0.44]] as const) k.box('glow', 2.02, 2.03 - h / 2, 0.292, w, h, 0.012, 0x1dff78, 1.8);
});

const fuelshop = shop('fuelshop', 0x1d5c50, 0xe8d8b4, 0.9, (k, _d, seed) => {
  k.sign('lit', 'goods', -0.72, 1.46, -0.24, 3.1, 1.55 * 1.4, 0.55);
  // Kühlschrank mit Getränken rechts
  k.box('blech', 1.62, 0.34, -0.05, 1.3, 2.2, 0.42, 0xe8ecec);
  k.box('glow', 1.62, 0.44, 0.162, 1.16, 1.98, 0.006, 0xcfe6f4, 0.55);
  for (let j = 0; j < 5; j++) {
    k.box('chrome', 1.62, 0.48 + j * 0.39, 0.18, 1.16, 0.014, 0.03, STEEL);
    for (let i = 0; i < 12; i++) bottle(k, 1.1 + i * 0.094, 0.494 + j * 0.39, 0.2, 0.27, seed + (j * 12 + i - (i % 3)) * 5);
  }
  // Kanister und Kisten unten
  for (let i = 0; i < 6; i++) k.box('gloss', -2.05 + i * 0.46, 0.34, 0.1, 0.32, 0.3, 0.2, pick<Col>([0xa2301c, 0xd8a02a, 0x2a5a8a, 0x20242a], rnd(seed, i, 7)));
});

/** Lampionkette von pos nach to, Durchhang 0,5 m */
const garland: Draw = (k, d, seed) => {
  const a = d.pos,
    b = d.to ?? a;
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const at = (t: number) => V(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - 0.5 * (1 - (2 * t - 1) ** 2), a.z + (b.z - a.z) * t);
  k.tube('plain', Array.from({ length: 9 }, (_, i) => at(i / 8)), 0.012, 0x14110e, 24, 4);
  const n = Math.max(3, Math.round(len / 1.25));
  for (let i = 0; i < n; i++) {
    const p = at((i + 0.5) / n);
    const big = i % 2 === 0;
    const r = big ? 0.23 : 0.17;
    k.cyl('plain', p.x, p.y - 0.08, p.z, 0.005, 0.005, 0.08, 0x14110e, 1, 4);
    k.chochin(p.x, p.y - 0.09 - r * 1.25, p.z, r, d.color ?? pick<Col>([0xff3420, 0xff7a24, 0xffd2a0], rnd(seed, i)), big ? 1.7 : 1.5, 1.25);
  }
};

// ---------------------------------------------------------------------------------------------------------------------
// Dustfront

const gasroof: Draw = (k) => {
  // Zwei Säulen auf der Zapfinsel, darüber das Dach mit umlaufendem Leuchtband
  for (const z of [-3.1, 3.1]) {
    k.box('blech', 0, 0, z, 0.34, 4.2, 0.34, CREAM);
    k.box('blech', 0, 0, z, 0.36, 0.9, 0.36, 0xa2301c);
    k.box('blech', 0, 0.9, z, 0.355, 0.08, 0.355, 0x1d5c50);
    k.box('plain', 0, 0, z, 0.37, 0.1, 0.37, 0x1a1a1a);
  }
  k.box('blech', 0, 4.24, 0, 7.92, 0.5, 8.72, CREAM);
  k.box('blech', 0, 4.74, 0, 8, 0.04, 8.8, 0xb8ae98);
  for (const [yaw, w, off] of [[0, 8, 4.4], [Math.PI, 8, 4.4], [Math.PI / 2, 8.8, 4], [-Math.PI / 2, 8.8, 4]] as const) {
    k.sign('print', 'gas', Math.sin(yaw) * off, 4.47, Math.cos(yaw) * off, w, 0.54, 1, yaw);
  }
  // Untersicht: Kassetten und Leuchten
  k.box('plain', 0, 4.2, 0, 7.96, 0.045, 8.76, 0xf4eedd);
  for (const x of [-2.2, 2.2]) for (const z of [-2.9, 0, 2.9]) k.box('chrome', x, 4.17, z, 0.8, 0.03, 0.8, 0x8a8f94), k.box('glow', x, 4.164, z, 0.66, 0.01, 0.66, 0xfff6e0, 1.5);
  for (const x of [-3.96, 0, 3.96]) k.box('plain', x, 4.17, 0, 0.05, 0.035, 8.7, 0xb8ae98);
  for (const z of [-4.35, -1.45, 1.45, 4.35]) k.box('plain', 0, 4.17, z, 7.9, 0.035, 0.05, 0xb8ae98);
};

const pricesign: Draw = (k) => {
  k.box('concrete', 0, 0, 0, 1.6, 0.3, 0.6);
  k.box('blech', 0, 0.3, 0, 1.36, 4.3, 0.3, 0x1d5c50);
  k.box('blech', 0, 4.52, 0, 1.42, 0.08, 0.34, 0xf2b13a);
  k.sign('lit', 'prices', 0, 2.5, 0.153, 1.24, 3.72, 0.85);
  k.sign('lit', 'prices', 0, 2.5, -0.153, 1.24, 3.72, 0.85, Math.PI);
};

const DYES: Col[] = [0x96281c, 0xc67c1c, 0x1f3f74, 0x2f6650, 0x6c2c56, 0xcaa03a, 0x5e2c12];
const VATS: [number, number][] = [[-1.72, -0.86], [0, -0.86], [1.72, -0.86], [-0.88, 0.84], [0.88, 0.84]];
const dyeworks: Draw = (k, _d, seed) => {
  // Lehmblock mit fünf runden Becken; Flüssigkeit eine Handbreit unter dem Rand
  const R = 0.76,
    s = new THREE.Shape();
  const x = 2.7,
    z = 1.85,
    c = 0.3;
  s.moveTo(-x + c, -z).lineTo(x - c, -z).quadraticCurveTo(x, -z, x, -z + c).lineTo(x, z - c).quadraticCurveTo(x, z, x - c, z).lineTo(-x + c, z).quadraticCurveTo(-x, z, -x, z - c).lineTo(-x, -z + c).quadraticCurveTo(-x, -z, -x + c, -z);
  for (const [vx, vz] of VATS) s.holes.push(new THREE.Path().absarc(vx, -vz, R, 0, Math.PI * 2, true));
  k.slab('plaster', s, 0, 0, 0, 0.5, 0xe6d2b4, 1, 28, -Math.PI / 2);
  for (const [i, [vx, vz]] of VATS.entries()) {
    const dye = pick(DYES, ((i + (seed % 7)) % 7) / 7 + 0.01);
    k.cyl('gloss', vx, 0.4, vz, R + 0.01, R + 0.01, 0.03, dye, 0.8, 36);
    // gemauerter Rand, vom Färben verfärbt
    k.add('plaster', new THREE.TorusGeometry(R + 0.055, 0.055, 7, 40).rotateX(Math.PI / 2).translate(vx, 0.5, vz), new THREE.Color(dye as number).lerp(new THREE.Color(0xe6d2b4), 0.62).getHex());
    // getränkte Stoffe über dem Rand
    if (i % 2 === 0) for (let j = 0; j < 3; j++) k.sphere('plain', vx + Math.cos(i + j * 0.9) * 0.4, 0.43, vz + Math.sin(i + j * 0.9) * 0.36, 0.15, dye, 1.25, 2, 0.35);
  }
};

const kiln: Draw = (k, _d, seed) => {
  k.box('brick', 0, 0, 0, 2, 1.05, 2, 0xe0b898);
  k.box('sandstone_dark', 0, 1.05, 0, 2.0, 0.1, 2.0);
  // Kuppel aus Lehm mit Schlot
  k.lathe('plaster', 0, 1.15, 0, [[0.97, 0], [0.94, 0.22], [0.82, 0.48], [0.6, 0.7], [0.3, 0.85], [0.24, 0.9]], 0xd8a878, 1, 26);
  k.cyl('brick', 0, 1.95, 0, 0.24, 0.2, 0.75, 0xc89878, 1, 14);
  k.cyl('sandstone_dark', 0, 2.68, 0, 0.25, 0.25, 0.1, 0xffffff, 1, 14);
  // Feuerung: Bogen in der Front, Glut dahinter
  const arch = (w: number, h: number) => new THREE.Shape().moveTo(-w, 0).lineTo(w, 0).lineTo(w, h).absarc(0, h, w, 0, Math.PI, false).lineTo(-w, 0);
  const ring = arch(0.5, 0.36);
  ring.holes.push(arch(0.36, 0.36) as unknown as THREE.Path);
  k.slab('sandstone_dark', ring, 0, 0.06, 1.0, 0.03, 0xe0c8a8);
  k.slab('plain', arch(0.36, 0.36), 0, 0.06, 1.0, 0.004, 0x120804);
  for (let i = 0; i < 16; i++) k.sphere('glow', (rnd(seed, i, 1) - 0.5) * 0.56, 0.12 + rnd(seed, i, 2) * 0.12, 0.99, 0.035 + 0.04 * rnd(seed, i, 3), pick<Col>([0xff5a10, 0xff8a20, 0xc02a04], rnd(seed, i, 4)), 1.5, 0);
  for (let i = 0; i < 5; i++) k.cyl('wood', -0.8 + i * 0.09, 0.05 + (i % 2) * 0.08, 0.98, 0.04, 0.04, 0.05, 0x8a5a3a, 1, 8, 'z');
  // Töpferware zum Trocknen auf dem Sims
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26,
      m = 0.94 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    if (m < 1.1) continue;
    const h = 0.16 + 0.1 * rnd(seed, i, 8);
    k.lathe('plain', Math.cos(a) * m * 0.93, 1.15, Math.sin(a) * m * 0.93, [[0.03, 0], [0.075, h * 0.4], [0.05, h * 0.8], [0.06, h], [0.045, h]], pick<Col>([0xb8683a, 0xc88a52, 0x9a4e2a], rnd(seed, i, 9)), 1, 12);
  }
};

const citygate: Draw = (k) => {
  const R = 2.0,
    HALF = 1.72,
    SPRING = 3.3;
  // Hufeisenbogen: Kreis, dessen unterer Teil unter den Kämpfer reicht
  const horseshoe = (r: number, half: number, y0: number) => {
    const a = Math.acos(Math.min(1, half / r)),
      cy = SPRING + r * Math.sin(a);
    const p = new THREE.Shape();
    p.moveTo(-half, y0).lineTo(half, y0).lineTo(half, SPRING).absarc(0, cy, r, -a, Math.PI + a, false).lineTo(-half, y0);
    return p;
  };
  k.box('sandstone', 0, 0, -0.27, 9.2, 7.0, 0.16, 0xf0d8b0);
  const wall = new THREE.Shape().moveTo(-2.9, 0).lineTo(2.9, 0).lineTo(2.9, 7.0).lineTo(-2.9, 7.0).lineTo(-2.9, 0);
  wall.holes.push(horseshoe(R, HALF, 0) as unknown as THREE.Path);
  k.slab('sandstone', wall, 0, 0, -0.19, 0.31, 0xf0d8b0, 1, 40);
  // Mosaikfeld um den Bogen, dunkler Steinrahmen (Alfiz)
  const field = new THREE.Shape().moveTo(-2.62, 0).lineTo(2.62, 0).lineTo(2.62, 6.4).lineTo(-2.62, 6.4).lineTo(-2.62, 0);
  field.holes.push(horseshoe(R + 0.3, HALF + 0.3, 0) as unknown as THREE.Path);
  k.slab('zellige', field, 0, 0, 0.12, 0.03, 0xffffff, 1, 40);
  const ring = horseshoe(R + 0.3, HALF + 0.3, 0);
  ring.holes.push(horseshoe(R, HALF, 0) as unknown as THREE.Path);
  k.slab('sandstone_dark', ring, 0, 0, 0.12, 0.06, 0xffffff, 1, 40);
  for (const s of [-1, 1]) k.box('sandstone_dark', s * 2.7, 0, 0.13, 0.16, 6.56, 0.1);
  k.box('sandstone_dark', 0, 6.4, 0.13, 5.56, 0.16, 0.1);
  // Keilsteine
  for (let i = 0; i < 15; i++) {
    const a = (i / 14) * Math.PI,
      cy = SPRING + R * Math.sin(Math.acos(HALF / R)),
      q = R + 0.15;
    if (i % 2 === 0) k.box('sandstone', Math.cos(a) * q, cy + Math.sin(a) * q - 0.14, 0.172, 0.28, 0.28, 0.02, 0xffe6c0, 1, [0, 0, a]);
  }
  // Tor: zwei Flügel mit Bohlen, Eisenbändern und Nagelreihen
  k.slab('wood', horseshoe(R - 0.02, HALF - 0.02, 0), 0, 0, -0.19, 0.06, 0x8a5a38, 1, 40);
  k.box('plain', 0, 0, -0.128, 0.03, 6.4, 0.01, 0x120c08);
  for (let i = -5; i <= 5; i++) if (i) k.box('plain', i * 0.32, 0, -0.129, 0.012, 5.2, 0.006, 0x24160c);
  for (const y of [0.35, 1.25, 2.15, 3.05]) {
    k.box('chrome', 0, y, -0.125, 3.36, 0.1, 0.012, 0x3a332c);
    for (let i = 0; i < 16; i++) k.sphere('chrome', -1.58 + i * 0.21, y + 0.05, -0.115, 0.034, 0x6a5a40, 1, 1);
  }
  for (const s of [-1, 1]) k.add('chrome', new THREE.TorusGeometry(0.13, 0.018, 8, 22).translate(s * 0.3, 1.62, -0.105), BRASS), k.sphere('chrome', s * 0.3, 1.75, -0.105, 0.05, BRASS);
  // Türme mit Blendnischen, Mosaikband und Zinnenkranz
  for (const s of [-1, 1]) {
    k.box('sandstone', s * 3.75, 0, 0.0, 1.7, 7.0, 0.7, 0xf4dfba);
    k.box('sandstone_dark', s * 3.75, 0, 0.02, 1.74, 0.6, 0.72);
    k.box('zellige', s * 3.75, 4.9, 0.352, 1.7, 0.6, 0.02);
    for (const y of [4.82, 5.5]) k.box('sandstone_dark', s * 3.75, y, 0.02, 1.74, 0.08, 0.71);
    const niche = new THREE.Shape().moveTo(-0.4, 0).lineTo(0.4, 0).lineTo(0.4, 1.7).absarc(0, 1.7, 0.4, 0, Math.PI, false).lineTo(-0.4, 0);
    k.slab('sandstone_dark', niche, s * 3.75, 1.6, 0.35, 0.012, 0xb8a080);
  }
  k.box('sandstone_dark', 0, 6.9, 0.0, 9.2, 0.14, 0.76);
  for (let i = 0; i < 12; i++) k.box('sandstone', -4.24 + i * 0.77, 7.04, -0.08, 0.44, 0.36, 0.54, 0xf0d8b0);
};

const parasol: Draw = (k, d) => {
  const col = d.color ?? 0xb5432c;
  k.cyl('wood', 0, 0, 0, 0.026, 0.022, 2.72, 0xc89868, 1, 10);
  const R = 1.1,
    n = 8;
  const pos: number[] = [],
    cols: number[] = [],
    a = new THREE.Color(col),
    b = new THREE.Color(CREAM);
  for (let i = 0; i < n; i++) {
    const p0 = (i / n) * 6.2832,
      p1 = ((i + 1) / n) * 6.2832,
      c = i % 2 ? a : b;
    const A = [Math.cos(p0) * R, 2.3, Math.sin(p0) * R],
      B = [Math.cos(p1) * R, 2.3, Math.sin(p1) * R];
    pos.push(0, 2.68, 0, ...B, ...A);
    // kurzer Volant
    const a2 = [A[0], 2.18, A[2]],
      b2 = [B[0], 2.18, B[2]];
    pos.push(...A, ...B, ...b2, ...A, ...b2, ...a2);
    for (let v = 0; v < 9; v++) cols.push(c.r, c.g, c.b);
    k.add('plain', new THREE.CylinderGeometry(0.008, 0.008, R * 0.98, 5).rotateZ(Math.PI / 2 - 0.29).translate(R * 0.47, 2.47, 0).rotateY(-p0), 0x8a6a48);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  k.add('cloth', g);
  k.sphere('plain', 0, 2.72, 0, 0.04, BRASS);
};

/** Leine von pos nach to mit wehenden Tüchern (gefärbter Stoff) */
const clothline: Draw = (k, d, seed) => {
  const a = d.pos,
    b = d.to ?? a;
  const L = Math.hypot(b.x - a.x, b.z - a.z),
    yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
  const at = (t: number) => V(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - 0.25 * (1 - (2 * t - 1) ** 2), a.z + (b.z - a.z) * t);
  k.tube('plain', Array.from({ length: 7 }, (_, i) => at(i / 6)), 0.01, 0x6a5a44, 16, 4);
  let s = 0.4;
  for (let i = 0; s < L - 0.6; i++) {
    const w = Math.min(0.9 + 0.7 * rnd(seed, i, 1), L - 0.3 - s),
      h = 1.0 + 0.45 * rnd(seed, i, 2);
    const p = at((s + w / 2) / L);
    k.add('wind', new THREE.PlaneGeometry(w, h, 8, 8).rotateY(yaw).translate(p.x, p.y - h / 2 + 0.02, p.z), pick(DYES, rnd(seed, i, 3)), 1.15);
    s += w + 0.18 + 0.3 * rnd(seed, i, 4);
  }
};

/** Mosaikring im Pflaster (size.x = Außendurchmesser, size.z = Innendurchmesser) */
const mosaic: Draw = (k, d) => {
  const R = (d.size?.x ?? 6) / 2,
    r = (d.size?.z ?? 2) / 2;
  const ring = (a: number, b: number, mat: 'zellige' | 'sandstone_dark', y: number, col: Col = 0xffffff) => {
    const g = new THREE.RingGeometry(a, b, 64, 1).rotateX(-Math.PI / 2);
    const p = g.getAttribute('position'),
      uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 1.6, p.getZ(i) / 1.6);
    k.add(mat, g.translate(0, y, 0), col);
  };
  ring(r, R, 'zellige', 0.012);
  ring(R, R + 0.16, 'sandstone_dark', 0.014);
  ring(r - 0.12, r, 'sandstone_dark', 0.014);
};

/** Café-Fassade: Schild auf Holztafel mit zwei Messinglaternen, oberhalb der Köpfe (Rückseite an der Wand, lokal z = 0) */
const cafefront: Draw = (k) => {
  k.box('wood', 0, -0.36, 0.05, 4.7, 0.72, 0.06, DARKWOOD);
  k.sign('print', 'cafe', 0, 0, 0.084, 4.4, 0.62);
  for (const s of [-1, 1]) {
    k.box('chrome', s * 2.62, 0.1, 0.14, 0.03, 0.03, 0.28, BRASS);
    k.cyl('chrome', s * 2.62, 0.02, 0.27, 0.07, 0.02, 0.1, BRASS, 1, 8);
    k.cyl('glow', s * 2.62, -0.2, 0.27, 0.055, 0.065, 0.22, 0xffb860, 1.7, 8);
    k.cyl('chrome', s * 2.62, -0.24, 0.27, 0.075, 0.075, 0.03, BRASS, 1, 8);
  }
};

// ---------------------------------------------------------------------------------------------------------------------
// Ergänzungen zu fertigen Modellen (Wasser im Brunnen, Flaschen im Barregal, Ketten, Tafeltext)

const fountain: Draw = (k) => {
  k.cyl('gloss', 0, 0.68, 0, 1.2, 1.2, 0.012, 0x1c4a50, 1, 32);
  k.cyl('gloss', 0, 1.845, 0, 0.5, 0.5, 0.012, 0x24565c, 1, 24);
  // vier Strahlen aus der oberen Schale
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4,
      c = Math.cos(a),
      s = Math.sin(a);
    k.tube('glass', [V(c * 0.58, 1.9, s * 0.58), V(c * 0.72, 1.86, s * 0.72), V(c * 0.8, 1.45, s * 0.8), V(c * 0.84, 0.7, s * 0.84)], 0.022, 0xe8fbff, 12, 6);
    for (let j = 1; j < 3; j++) k.add('plain', new THREE.TorusGeometry(0.06 * j, 0.004, 4, 16).rotateX(Math.PI / 2).translate(c * 0.84, 0.694, s * 0.84), 0x9ac6c8);
  }
};
const backbar: Draw = (k, _d, seed) => {
  for (const [i, y] of [0.815, 1.155, 1.495].entries()) {
    bottles(k, -1.8, 1.82, y, -0.03, i === 2 ? 0.34 : 0.28, seed + i * 17);
    k.box('glow', 0, y + 0.004, -0.17, 3.7, 0.01, 0.012, i === 1 ? 0x29e6ff : 0xff5ab0, 2);
  }
};
const chalkboard: Draw = (k) => {
  // Aufsteller mit zwei schrägen Tafeln: Schrift dicht über der Schreibfläche
  k.sign('print', 'board', 0, 0.86, 0.142, 0.66, 0.99, 1, 0, -0.2);
};
const mlantern: Draw = (k, d, seed) => {
  // Achteckige Messinglaterne: bernsteinfarbene und bunte Scheiben, Stege, Rauten, Kuppel, Kette
  const h = d.size?.y ?? 0.6,
    n = 8;
  const rings: [number, number][] = [
    [0.055, 0.07],
    [0.165, 0.2],
    [0.165, 0.36],
    [0.085, 0.45],
  ];
  const at = (i: number, r: number, y: number) => new THREE.Vector3(Math.sin((i / n) * Math.PI * 2) * r, y, Math.cos((i / n) * Math.PI * 2) * r);
  const accent = [0xc8281c, 0x1f8a78, 0x2a58b8][seed % 3];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < 3; j++) {
      const [r0, y0] = rings[j],
        [r1, y1] = rings[j + 1];
      const a = at(i, r0, y0),
        c = at(i + 1, r1, y1);
      const g = new THREE.BufferGeometry().setFromPoints([a, at(i + 1, r0, y0), c, a, c, at(i, r1, y1)]);
      g.computeVertexNormals();
      const main = (i + j) % 2 === 1;
      k.add('glow', g, main ? 0xffa437 : accent, main ? 1.35 : 0.9);
    }
  for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) k.tube('chrome', [at(i, rings[j][0] + 0.002, rings[j][1]), at(i, rings[j + 1][0] + 0.002, rings[j + 1][1])], 0.006, BRASS, 1, 4);
  for (const [r, y] of rings) k.cyl('chrome', 0, y - 0.006, 0, r + 0.009, r + 0.009, 0.012, BRASS, 1, n);
  if (k.detail >= 0.5)
    for (let i = 0; i < n; i++) {
      // Raute vor der mittleren Scheibe
      const m = (t: number, y: number) => at(i, 0.169, y).lerp(at(i + 1, 0.169, y), t);
      const q = [m(0.5, 0.21), m(0.9, 0.28), m(0.5, 0.35), m(0.1, 0.28)];
      for (let j = 0; j < 4; j++) k.tube('chrome', [q[j], q[(j + 1) % 4]], 0.0035, BRASS, 1, 4);
    }
  const foot = [[0, 0], [0.018, 0.02], [0.01, 0.04], [0.03, 0.055], [0.06, 0.07]] as const,
    dome = [[0.105, 0], [0.112, 0.012], [0.095, 0.05], [0.05, 0.09], [0.016, 0.115], [0.022, 0.135], [0.008, 0.16]] as const;
  k.lathe('chrome', 0, 0, 0, foot, BRASS, 1, 12);
  k.lathe('chrome', 0, 0.45, 0, dome, BRASS, 1, 16);
  k.cyl('chrome', 0, 0.6, 0, 0.006, 0.006, h - 0.12, BRASS, 0.8, 5);
};
const barcounter: Draw = (k, _d, seed) => {
  // Zapfanlage, Gläser, Windlichter
  k.box('chrome', 0.1, 1.09, 0.3, 0.5, 0.3, 0.09, STEEL, 0.9);
  for (let i = 0; i < 3; i++) k.cyl('gloss', -0.06 + i * 0.16, 1.39, 0.3, 0.018, 0.024, 0.16, [0xa8241c, 0x1d5fa8, 0xe0a020][i], 1, 10);
  for (let i = 0; i < 6; i++) k.cyl('gloss', -1.55 + i * 0.13, 1.09, 0.34, 0.032, 0.04, 0.13, 0xb8d0d8, 0.8, 12);
  for (const x of [-1.3, -0.35, 1.2]) k.cyl('glow', x, 1.092, -0.05, 0.035, 0.03, 0.07, 0xff9a3a, 1.8, 12);
  bottles(k, 0.9, 1.7, 1.09, 0.4, 0.3, seed);
  k.box('glow', 0, 0.99, -0.345, 4.1, 0.014, 0.012, 0xff3fb4, 2.2);
};

const pharaoh: Draw = (k) => {
  // Sandsteinsockel (0,9 m hoch, 2 × 2 m) unter der Statue
  k.box('sandstone_dark', 0, -0.9, 0, 2, 0.16, 2);
  k.box('sandstone', 0, -0.74, 0, 1.9, 0.6, 1.9, 0xffe8c4);
  k.box('sandstone_dark', 0, -0.14, 0, 2, 0.14, 2);
  for (const yaw of [0, 1, 2, 3]) {
    const c = Math.cos((yaw * Math.PI) / 2),
      s = Math.sin((yaw * Math.PI) / 2);
    k.box('zellige', s * 0.952, -0.58, c * 0.952, yaw % 2 ? 0.006 : 1.7, 0.28, yaw % 2 ? 1.7 : 0.006);
  }
};
const maneki: Draw = (k) => {
  // Lackpodest mit Goldkante und Münzen
  k.box('gloss', 0, -0.62, 0, 2.98, 0.5, 2.58, 0x8c1210);
  k.box('gloss', 0, -0.62, 0, 3, 0.07, 2.6, 0x1a0a08);
  k.box('chrome', 0, -0.12, 0, 3.0, 0.12, 2.6, 0xe0a83a);
  for (let i = 0; i < 5; i++) {
    const g = new THREE.TorusGeometry(0.13, 0.024, 8, 26);
    k.add('chrome', g.translate(-1.1 + i * 0.55, -0.35, 1.29), 0xe0a83a);
    k.box('chrome', -1.1 + i * 0.55, -0.39, 1.29, 0.07, 0.07, 0.03, 0xe0a83a);
  }
};

const PLACES: Partial<Record<Decor['kind'], Draw>> = {
  yatai,
  ramenbar,
  metrohall,
  shop_laundry: laundry,
  shop_flowers: flowers,
  shop_records: records,
  shop_pharmacy: pharmacy,
  shop_fuel: fuelshop,
  gasroof,
  pricesign,
  dyeworks,
  kiln,
  citygate,
  parasol,
  mosaic,
  cafefront,
  fountain,
  pharaoh,
  maneki,
  backbar,
  barcounter,
  chalkboard,
  mlantern,
};
/** Zwischen zwei Punkten gespannt: Weltkoordinaten statt Ort und Drehung */
const SPANS: Partial<Record<Decor['kind'], Draw>> = { garland, clothline };

/** Arten ohne Kollision (hängen über Kopfhöhe oder liegen flach auf dem Boden) */
export const HANGING_PLACES: ReadonlySet<string> = new Set(['garland', 'clothline', 'mosaic', 'cafefront', 'mlantern']);

/** Zeichnet den prozeduralen Teil eines Gegenstands; ohne einen solchen passiert nichts. */
export function drawPlace(k: PlaceKit, d: Decor) {
  const seed = hash32(Math.round(d.pos.x * 10), Math.round(d.pos.z * 10), 61) % 100000;
  const span = SPANS[d.kind],
    draw = PLACES[d.kind];
  if (span) span(k.place(0, 0, 0), d, seed);
  else if (draw) draw(k.place(d.pos.x, d.pos.y, d.pos.z, Math.round((d.yaw ?? 0) / (Math.PI / 2)) * (Math.PI / 2)), d, seed);
}
