import * as THREE from 'three';
import { BOW, type HousePart } from './gardenFace';
import type { Col, PlaceKit } from './placeKit';
import { rnd } from './placeBits';

/** Zeichnet die runden Teile der Häuser auf Terrarium: Bogenblenden, Bullaugen, bepflanzte Wände, runde Ecken, Glastonnen. */
const WHITE = 0xe9efec,
  PLASTER = 0xf1f2ea,
  STEEL: Col = 0x46524c;

/** Querschnitt einer Glastonne: halbe Ellipse von Traufe zu Traufe, z = Spannweite, y = Stich */
export const vaultPoint = (a: number, span: number, rise: number, off = 0): [number, number] => [(span / 2 + off) * Math.cos(a), (rise + off) * Math.sin(a)];

/** Gebogenes Band entlang des Tonnenquerschnitts: x0…x1 breit, von `off` bis `off + deep` über der Haut */
function rib(span: number, rise: number, x0: number, x1: number, off: number, deep: number, seg: number, from = 0, to = Math.PI): THREE.BufferGeometry {
  const pos: number[] = [];
  const at = (i: number, o: number, x: number) => {
    const [z, y] = vaultPoint(from + ((to - from) * i) / seg, span, rise, o);
    return [x, y, z];
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < seg; i++) {
    const [o0, o1] = [off, off + deep];
    quad(at(i, o1, x0), at(i + 1, o1, x0), at(i + 1, o1, x1), at(i, o1, x1));
    quad(at(i, o0, x1), at(i + 1, o0, x1), at(i + 1, o0, x0), at(i, o0, x0));
    quad(at(i, o0, x0), at(i + 1, o0, x0), at(i + 1, o1, x0), at(i, o1, x0));
    quad(at(i, o1, x1), at(i + 1, o1, x1), at(i + 1, o0, x1), at(i, o0, x1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Glashaut der Tonne; `inside` dreht die Vorderseite nach innen */
function skin(span: number, rise: number, len: number, seg: number, inside: boolean): THREE.BufferGeometry {
  const pos: number[] = [],
    nor: number[] = [],
    idx: number[] = [],
    off = inside ? -0.02 : 0.02;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI,
      [z, y] = vaultPoint(a, span, rise, off);
    let nz = Math.cos(a) / (span / 2),
      ny = Math.sin(a) / rise;
    const l = Math.hypot(nz, ny) * (inside ? -1 : 1);
    (nz /= l), (ny /= l);
    for (const x of [-len / 2, len / 2]) pos.push(x, y, z), nor.push(0, ny, nz);
    if (i) {
      const b = i * 2;
      idx.push(...(inside ? [b - 2, b - 1, b, b - 1, b + 1, b] : [b - 2, b, b - 1, b - 1, b, b + 1]));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

const halfEllipse = (span: number, rise: number) => {
  const s = new THREE.Shape();
  s.moveTo(span / 2, 0);
  s.absellipse(0, 0, span / 2, rise, 0, Math.PI, false, 0);
  s.closePath();
  return s;
};

/**
 * Tonnendach aus Glas entlang x, Ursprung = Mitte auf Traufhöhe: Bogenrippen aus weißem Stahl, Pfetten, verglaste
 * Giebel mit Sprossen. `gable` = welche Enden einen Giebel bekommen.
 */
export function glassVault(k: PlaceKit, len: number, span: number, rise: number, o: { gable?: readonly number[]; every?: number; seed?: number } = {}) {
  const fine = k.detail >= 0.5,
    seg = fine ? 20 : 12,
    n = Math.max(2, Math.round(len / (o.every ?? 2)));
  for (let i = 0; i <= n; i++) {
    const x = -len / 2 + (len * i) / n,
      end = i === 0 || i === n,
      w = end ? 0.09 : 0.045;
    k.add('blech', rib(span, rise, x - w, x + w, -0.1, end ? 0.24 : 0.18, seg), WHITE);
  }
  // Pfetten, First mit Lüftungsklappen, Traufrinne
  const m = Math.max(5, Math.round((span + rise) / 1.5)) | 1;
  for (let i = 1; i < m; i++) {
    const a = (i / m) * Math.PI,
      [z, y] = vaultPoint(a, span, rise, -0.03);
    k.box('blech', 0, y - 0.025, z, len, 0.05, 0.05, WHITE, 0.96);
  }
  k.box('blech', 0, rise + 0.03, 0, len, 0.1, 0.34, WHITE);
  for (let i = 0; i < n; i++) if (rnd(o.seed ?? 7, i, 3) < 0.4) k.box('blech', -len / 2 + (len * (i + 0.5)) / n, rise + 0.16, 0.36, len / n - 0.2, 0.03, 0.62, 0xd4e4e0, 1, [-0.32, 0, 0]);
  for (const s of [-1, 1]) {
    k.box('blech', 0, -0.12, s * (span / 2 + 0.04), len + 0.1, 0.16, 0.2, WHITE);
    k.box('metal_dark', 0, -0.16, s * (span / 2 + 0.04), len + 0.12, 0.05, 0.22, STEEL);
  }
  k.add('dome', skin(span, rise, len, seg, true), 0xdff2ea);
  k.add('dome', skin(span, rise, len, seg, false), 0xdff2ea);
  for (const s of o.gable ?? [-1, 1]) {
    const x = s * (len / 2);
    const face = new THREE.ShapeGeometry(halfEllipse(span - 0.1, rise - 0.05), seg).rotateY(s * (Math.PI / 2)).translate(x, 0, 0);
    k.add('dome', face, 0xdff2ea);
    const back = new THREE.ShapeGeometry(halfEllipse(span - 0.1, rise - 0.05), seg).rotateY(-s * (Math.PI / 2)).translate(x - s * 0.03, 0, 0);
    k.add('dome', back, 0xdff2ea);
    const c = Math.max(3, Math.round(span / 1.25));
    for (let i = 1; i < c; i++) {
      const z = -span / 2 + (span * i) / c,
        h = rise * Math.sqrt(Math.max(0, 1 - (z / (span / 2)) ** 2)) - 0.08;
      if (h > 0.2) k.box('blech', x, 0, z, 0.1, h, 0.05, WHITE);
    }
    const y = rise * 0.5,
      half = (span / 2) * Math.sqrt(1 - 0.25);
    k.box('blech', x, y - 0.03, 0, 0.1, 0.06, half * 2 - 0.1, WHITE);
    k.box('blech', x, -0.04, 0, 0.16, 0.12, span, WHITE);
    // Sonnenrad im Giebelfeld
    if (span > 5) k.add('blech', new THREE.TorusGeometry(rise * 0.2, 0.035, 6, 28).rotateY(Math.PI / 2).translate(x, rise * 0.72, 0), WHITE);
  }
}

/** Blende mit Öffnung, liegt auf der Wand; w × h = Öffnung */
function surround(k: PlaceKit, p: HousePart) {
  const m = 0.17,
    r = p.w / 2,
    disc = p.kind === 'round',
    fine = k.detail >= 0.5;
  const s = new THREE.Shape(),
    c = 0.07;
  const [x0, x1, y0, y1] = [-r - m, r + m, disc ? -m : 0, p.h + m];
  s.moveTo(x0 + c, y0).lineTo(x1 - c, y0).lineTo(x1, y0 + c).lineTo(x1, y1 - c).lineTo(x1 - c, y1).lineTo(x0 + c, y1).lineTo(x0, y1 - c).lineTo(x0, y0 + c).closePath();
  const hole = new THREE.Path();
  if (disc) hole.absarc(0, r, r, 0, Math.PI * 2, false);
  else {
    hole.moveTo(r, 0.0001);
    hole.lineTo(r, p.h - r);
    hole.absarc(0, p.h - r, r, 0, Math.PI, false);
    hole.lineTo(-r, 0.0001);
    hole.closePath();
  }
  s.holes.push(hole);
  const tone = p.seed % 100 < 30 ? 0xdfe6dc : PLASTER;
  k.slab('plain', s, 0, 0, 0.002, 0.075, tone, 1, fine ? 14 : 8);
  // Profil um den Bogen, außen heller Wulst, innen dunkler Stahlrahmen
  const arc = disc ? Math.PI * 2 : Math.PI,
    cy = disc ? r : p.h - r,
    seg = disc ? (fine ? 40 : 24) : fine ? 22 : 12;
  k.add('plain', new THREE.TorusGeometry(r + 0.05, 0.045, 6, seg, arc).scale(1, 1, 0.9).translate(0, cy, 0.075), PLASTER, 1.04);
  k.add('blech', new THREE.TorusGeometry(r - 0.02, 0.028, 5, seg, arc).translate(0, cy, 0.045), STEEL);
  if (!disc) {
    const leg = p.h - r;
    for (const q of [-1, 1]) {
      if (leg > 0.05) {
        k.box('plain', q * (r + 0.05), 0, 0.078, 0.09, leg, 0.075, PLASTER, 1.04);
        k.box('blech', q * (r - 0.02), 0, 0.045, 0.05, leg, 0.056, STEEL);
      }
    }
    if (p.w > 1.2) k.box('plain', 0, p.h - 0.02, 0.1, 0.17, 0.24, 0.13, PLASTER, 1.02); // Schlussstein
  }
}

/** Bepflanzte Wand: Rahmen, Tuch mit dichtem Laub, Bewässerungsrohr oben. Die Pflanzen davor setzt flora.ts. */
function greenPanel(k: PlaceKit, p: HousePart) {
  k.box('hedge', 0, 0.06, 0.05, p.w - 0.1, p.h - 0.12, 0.09, 0xb8c8a0);
  for (const s of [-1, 1]) k.box('blech', s * (p.w / 2 - 0.025), 0, 0.07, 0.07, p.h, 0.14, WHITE);
  k.box('blech', 0, p.h - 0.04, 0.08, p.w + 0.02, 0.09, 0.16, WHITE);
  k.box('oak', 0, -0.02, 0.09, p.w + 0.02, 0.24, 0.18, 0xf0e6d8, 0.92);
  k.cyl('chrome', 0, p.h - 0.09, 0.13, 0.018, 0.018, p.w - 0.1, 0xc4c8cc, 0.9, 6, 'x');
  if (p.h > 3.4) k.box('blech', 0, p.h * 0.5, 0.07, p.w - 0.1, 0.05, 0.12, WHITE);
}

/** Runde Hausecke: weißer Pfeiler über alle Geschosse, oben Glaskappe */
function bow(k: PlaceKit, p: HousePart) {
  const seg = k.detail >= 0.5 ? 28 : 16,
    r = BOW.r;
  k.cyl('concrete', 0, 0, 0, r + 0.012, r + 0.012, 0.42, 0xf0f0ea, 0.92, seg);
  k.cyl('plain', 0, 0.42, 0, r, r, p.h - 0.72, 0xe6e8df, 0.96, seg);
  for (let y = 3.05; y < p.h - 1.2; y += 3.2) k.cyl('blech', 0, y, 0, r + 0.014, r + 0.014, 0.07, STEEL, 1, seg);
  k.lathe('blech', 0, p.h - 0.42, 0, [[r, 0], [r + 0.03, 0.02], [r + 0.03, 0.34], [r + 0.08, 0.42], [r + 0.08, 0.5], [r - 0.06, 0.56], [0, 0.56]], WHITE, 1, seg);
  if (p.seed % 3 === 0) return;
  // Laterne mit Glashaube auf der Ecke
  k.cyl('dome', 0, p.h + 0.14, 0, r - 0.14, r - 0.14, 0.7, 0xdff2ea, 1, seg);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    k.box('blech', Math.sin(a) * (r - 0.14), p.h + 0.14, Math.cos(a) * (r - 0.14), 0.05, 0.7, 0.05, WHITE, 1, [0, a, 0]);
  }
  k.lathe('blech', 0, p.h + 0.84, 0, [[r - 0.08, 0], [r - 0.08, 0.06], [r * 0.62, 0.3], [r * 0.24, 0.42], [0, 0.45]], WHITE, 1, seg);
  k.cyl('blech', 0, p.h + 1.26, 0, 0.02, 0.012, 0.5, STEEL, 1, 6);
}

export function drawHouses(k: PlaceKit, houses: readonly HousePart[]) {
  for (const p of houses) {
    k.place(p.at[0], p.at[1], p.at[2], p.kind === 'vault' ? (p.n[0] ? 0 : Math.PI / 2) : Math.atan2(p.n[0], p.n[2]));
    if (p.kind === 'arch' || p.kind === 'round') surround(k, p);
    else if (p.kind === 'green') greenPanel(k, p);
    else if (p.kind === 'bow') bow(k, p);
    else {
      glassVault(k, p.l!, p.w, p.h, { seed: p.seed });
      // Beete unter dem Glas, von der Straße als grüner Saum zu sehen
      for (const s of [-1, 1]) k.box('hedge', 0, -0.05, s * (p.w / 2 - 0.55), p.l! - 0.6, 0.5 + 0.3 * rnd(p.seed, s + 2), 0.6, 0xc0d0a8);
    }
  }
}
