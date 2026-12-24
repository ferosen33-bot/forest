import * as THREE from 'three';
import { hash32, type Decor } from '@strike/shared';
import type { Col, PlaceKit } from './placeKit';

/** Gemeinsame Kleinteile der unverwechselbaren Orte (places.ts, placesIndustrial.ts, placesArctic.ts) */
export type Draw = (k: PlaceKit, d: Decor, seed: number) => void;
export const rnd = (a: number, b = 0, c = 0) => (hash32(a, b, c) % 10000) / 10000;
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
export const pick = <T>(list: readonly T[], r: number) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

export const IRON = 0x1b1e22,
  CREAM = 0xe9dfc8,
  DARKWOOD = 0x5a3a26,
  BRASS = 0xb58a3c,
  STEEL = 0xc4c8cc;

// ---------------------------------------------------------------------------------------------------------------------
// gemeinsame Kleinteile

/** Flasche aus farbigem Glas mit Etikett */
export function bottle(k: PlaceKit, x: number, y: number, z: number, h: number, seed: number) {
  const r = h * (0.13 + 0.05 * rnd(seed, 1));
  const col = pick<Col>([0x2c6b2f, 0x7a3a12, 0xc9d8dc, 0x1d3f7a, 0xb8641c, 0x7a1424, 0xd8c26a, 0x2a8a80], rnd(seed, 2));
  const sh = 0.52 + 0.14 * rnd(seed, 3);
  k.lathe('gloss', x, y, z, [[0, 0], [r, 0], [r, h * sh], [r * 0.36, h * (sh + 0.16)], [r * 0.32, h * 0.96], [0, h * 0.96]], col, 1, 9);
  k.cyl('plain', x, y + h * 0.93, z, r * 0.4, r * 0.4, h * 0.07, pick<Col>([0x111111, 0xa8241c, 0xc8a24a], rnd(seed, 4)), 1, 8);
  k.cyl('plain', x, y + h * 0.14, z, r * 1.02, r * 1.02, h * 0.24, pick<Col>([0xefe6d0, 0x1a1a1a, 0xd8b25a, 0xf4f4f4], rnd(seed, 5)), 1, 9);
}
/** Reihe Flaschen auf einem Bord */
export function bottles(k: PlaceKit, x0: number, x1: number, y: number, z: number, hMax: number, seed: number) {
  let x = x0;
  for (let i = 0; x < x1; i++) {
    const h = hMax * (0.74 + 0.26 * rnd(seed, i, 6));
    bottle(k, x, y, z + (rnd(seed, i, 7) - 0.5) * 0.06, h, seed * 131 + i);
    x += 0.085 + 0.07 * rnd(seed, i, 8) + (rnd(seed, i, 9) > 0.9 ? 0.12 : 0);
  }
}
/** Schale mit Suppe, Nudeln, Ei und Lauch */
export function bowl(k: PlaceKit, x: number, y: number, z: number, seed: number) {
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
export function pot(k: PlaceKit, x: number, y: number, z: number, r: number, h: number, lid = true) {
  k.lathe('chrome', x, y, z, [[0, 0], [r, 0], [r, h], [r * 1.04, h], [r * 0.95, h], [r * 0.95, h * 0.85], [0, h * 0.85]], STEEL, 0.8, 18);
  if (lid) {
    k.lathe('chrome', x, y + h, z, [[r * 1.03, 0], [r * 0.7, h * 0.14], [0, h * 0.2]], STEEL, 0.9, 18);
    k.cyl('plain', x, y + h * 1.18, z, 0.025, 0.03, 0.03, IRON, 1, 10);
  }
}
/** Barhocker mit gepolstertem Sitz, Oberkante h */
export function stool(k: PlaceKit, x: number, z: number, h: number, seat: Col) {
  k.cyl('chrome', x, 0, z, 0.16, 0.15, 0.025, STEEL, 0.7, 18);
  k.cyl('chrome', x, 0.02, z, 0.028, 0.028, h - 0.1, STEEL, 0.75, 10);
  k.add('chrome', new THREE.TorusGeometry(0.12, 0.011, 6, 18).rotateX(Math.PI / 2).translate(x, h * 0.36, z), STEEL, 0.75);
  k.lathe('gloss', x, h - 0.09, z, [[0, 0], [0.15, 0], [0.17, 0.025], [0.17, 0.065], [0.14, 0.09], [0, 0.09]], seat, 1, 20);
}
/** Zimmerpflanze/Strauß: Blattbüschel mit Blüten */
export function bouquet(k: PlaceKit, x: number, y: number, z: number, r: number, bloom: Col, seed: number) {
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
