import * as THREE from 'three';
import { BOXES, CURFEW, NIGHTS, trainX, type BoxKind, type CurfewDef, type CurfewSnap } from '@strike/shared';
import { Blackout, BLACKOUT, MOON, blackoutLevel, type Cone } from './blackoutPass';
import { CurfewActs } from './curfewActs';
import type { DarkSpot } from './darkPass';
import { text, type Ctx } from './placeInk';
import type { PlaceKit } from './placeKit';

/**
 * SPERRSTUNDE: alles, was dieser Modus auf die Karte stellt – Lagerkisten, Tresore und Haupttresore mit beweglichen Türen, Bohrgeräte,
 * Beutel, Gleis, Tunnelportal und den letzten Zug samt Innenraum. Gleiche Teile sind Instanzen, damit die Zahl der
 * Zeichenaufrufe klein bleibt. Dazu gehört das Licht im Stromausfall (`blackout`).
 */

const STEEL = 0x8d979f,
  AMBER = 0xffa030;
/** Anzeige am Behälter: zu, verriegelt, wird gebohrt, offen */
const LED = { shut: new THREE.Color(1.6, 0.72, 0.12), locked: new THREE.Color(1.8, 0.1, 0.06), busy: new THREE.Color(0.4, 1.1, 2.0), open: new THREE.Color(0.12, 1.4, 0.4) };

type V3 = { x: number; y: number; z: number };
export interface Torch {
  p: V3;
  yaw: number;
  pitch: number;
  /** eigene Lampe: hängt an der Kamera */
  own: boolean;
  /** Abstand bis zur ersten Wand in Blickrichtung */
  wall: number;
}

function beam(out: Cone[], p: V3, x: number, y: number, z: number, r: number, k: number, inner: number, outer: number, halo: number) {
  const c = BLACKOUT.torch;
  out.push({ p: new THREE.Vector3(p.x, p.y, p.z), d: new THREE.Vector3(x, y, z).normalize(), r, c: [c[0] * k, c[1] * k, c[2] * k], inner: Math.cos((inner * Math.PI) / 180), outer: Math.cos((outer * Math.PI) / 180), halo });
}
/** Wie stark blendet eine Lampe, die nach (x, z) leuchtet? */
function glare(eye: THREE.Vector3, p: V3, x: number, z: number, sees: (p: V3) => boolean): number {
  const dx = eye.x - p.x,
    dz = eye.z - p.z,
    l = Math.hypot(dx, dz) || 1;
  const c = (dx * x + dz * z) / l / (Math.hypot(x, z) || 1);
  if (c < 0.15 || l > 60 || !sees(p)) return 0;
  return Math.pow(c, 5) * 0.9 + 0.06;
}
/** Taschenlampen als Lichtkegel: die eigene zuerst, dann die nächsten, bis kein Platz mehr ist */
export function torchCones(out: Cone[], torches: Torch[], eye: THREE.Vector3, sees: (p: V3) => boolean) {
  const near = [...torches].sort((p, q) => +q.own - +p.own || Math.hypot(p.p.x - eye.x, p.p.z - eye.z) - Math.hypot(q.p.x - eye.x, q.p.z - eye.z));
  for (const t of near.slice(0, BLACKOUT.cones - out.length)) {
    const cp = Math.cos(t.pitch),
      d = { x: -Math.sin(t.yaw) * cp, y: Math.sin(t.pitch), z: -Math.cos(t.yaw) * cp };
    beam(out, t.p, d.x, d.y, d.z, t.own ? BLACKOUT.reach : Math.min(BLACKOUT.reach, t.wall + 0.7), t.own ? 2.1 : 1.6, BLACKOUT.inner, BLACKOUT.outer, t.own ? 0 : glare(eye, t.p, d.x, d.z, sees));
  }
}

/** Beschriftungen: ein Bild für alle Tafeln dieses Modus */
const SIGNS: Record<string, [x: number, y: number, w: number, h: number]> = { ziel: [0, 0, 1024, 150], gleis: [0, 160, 1024, 190], warn: [0, 360, 512, 150], case: [520, 360, 504, 150] };
let sheet: THREE.CanvasTexture | null = null;
function signSheet() {
  if (sheet) return sheet;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 512;
  const c = cv.getContext('2d') as Ctx;
  c.fillStyle = '#07090b';
  c.fillRect(0, 0, 1024, 512);
  c.fillStyle = '#ffb648';
  text(c, 'LETZTER ZUG', 512, 78, 900, 112);
  c.fillStyle = '#f2f5f7';
  text(c, 'GLEIS 1 · LETZTER ZUG', 512, 262, 940, 86);
  c.fillStyle = '#ffb648';
  c.fillRect(0, 330, 1024, 14);
  c.fillStyle = '#ffb648';
  c.fillRect(0, 360, 512, 150);
  c.fillStyle = '#0a0c0e';
  for (let x = -160; x < 520; x += 64) {
    c.beginPath();
    c.moveTo(x, 510);
    c.lineTo(x + 32, 510);
    c.lineTo(x + 182, 360);
    c.lineTo(x + 150, 360);
    c.fill();
  }
  c.fillStyle = '#2f3940';
  c.fillRect(520, 360, 504, 150);
  c.fillStyle = '#e8edf0';
  text(c, 'SPERRGUT', 772, 420, 440, 76);
  c.fillStyle = '#ffb648';
  text(c, 'NICHT ÖFFNEN', 772, 480, 420, 34);
  sheet = new THREE.CanvasTexture(cv);
  sheet.colorSpace = THREE.SRGBColorSpace;
  sheet.anisotropy = 8;
  return sheet;
}
function signPlane(cell: string, w: number, h: number) {
  const g = new THREE.PlaneGeometry(w, h),
    [x, y, cw, ch] = SIGNS[cell],
    uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (x + cw * uv.getX(i)) / 1024, 1 - (y + ch * (1 - uv.getY(i))) / 512);
  return g;
}

// ---------------------------------------------------------------- Behälter (Vorderseite +Z, Ursprung unten mittig)

function crateBody(k: PlaceKit) {
  const { w, d, h } = BOXES[0],
    top = h * 0.74;
  k.place(0, 0, 0);
  // Wanne aus fünf Platten, innen leer
  k.box('blech', 0, 0.05, 0, w - 0.04, 0.05, d - 0.04, 0x39434b);
  for (const s of [-1, 1]) {
    k.box('blech', 0, 0.05, s * (d / 2 - 0.03), w - 0.04, top - 0.05, 0.04, 0x44515a);
    k.box('blech', s * (w / 2 - 0.03), 0.05, 0, 0.04, top - 0.05, d - 0.08, 0x44515a);
    // Rippen, Griffe, Füße
    for (const x of [-0.36, -0.12, 0.12, 0.36]) k.box('blech', x * w, 0.09, s * (d / 2 - 0.004), 0.05, top - 0.13, 0.03, 0x323c43);
    k.box('metal_dark', s * (w / 2 + 0.004), top * 0.55, 0, 0.03, 0.05, 0.3, 0x99a2a8);
    for (const z of [-1, 1]) {
      k.box('plain', s * (w / 2 - 0.09), 0, z * (d / 2 - 0.09), 0.12, 0.05, 0.12, 0x101214);
      k.box('chrome', s * (w / 2 - 0.035), 0.05, z * (d / 2 - 0.035), 0.075, top - 0.05, 0.075, STEEL, 0.8);
    }
  }
  k.box('plain', 0, 0.1, 0, w - 0.13, 0.02, d - 0.13, 0x15181b);
  k.box('chrome', 0, top - 0.03, 0, w + 0.01, 0.03, d + 0.01, STEEL, 0.7);
}
function crateLid(k: PlaceKit) {
  // Drehpunkt: hintere Oberkante der Wanne
  const { w, d, h } = BOXES[0],
    lid = h * 0.26;
  k.place(0, 0, d / 2);
  k.box('blech', 0, 0, 0, w, lid * 0.85, d, 0x44515a);
  k.box('blech', 0, lid * 0.85, 0, w - 0.12, lid * 0.15, d - 0.12, 0x39434b);
  k.box('blech', 0, lid * 0.18, d / 2 + 0.002, w - 0.02, 0.035, 0.012, AMBER, 0.8);
  for (const s of [-1, 1]) {
    k.box('chrome', s * w * 0.3, -0.09, d / 2 + 0.014, 0.09, 0.16, 0.028, STEEL);
    k.box('chrome', s * (w / 2 - 0.03), -0.002, 0, 0.075, lid * 0.86, d + 0.012, STEEL, 0.8);
  }
}

const SAFE_FRONT = 0.09;
function safeBody(k: PlaceKit, kind: 1 | 2) {
  const { w, d, h } = BOXES[kind],
    t = kind === 2 ? 0.13 : 0.08,
    col = kind === 2 ? 0x59646c : 0x2f3a40,
    back = d / 2 - SAFE_FRONT;
  k.place(0, 0, 0);
  // Korpus: Rückwand, Seiten, Boden, Decke
  k.box('blech', 0, 0.06, -d / 2 + 0.03, w, h - 0.06, 0.06, col);
  for (const s of [-1, 1]) {
    k.box('blech', s * (w / 2 - t / 2), 0.06, (back - d / 2) / 2 + 0.03, t, h - 0.06, d - SAFE_FRONT - 0.06, col);
    for (const z of [-1, 1]) k.box('plain', s * (w / 2 - 0.1), 0, z * (d / 2 - 0.13), 0.14, 0.06, 0.14, 0x0e1012);
    // Eckschutz und Nietenreihe
    k.box('metal_dark', s * (w / 2 + 0.002), 0.06, back - 0.04, 0.02, h - 0.06, 0.09, 0xb4bcc2);
    if (kind === 2) for (let y = 0.25; y < h - 0.1; y += 0.24) k.cyl('chrome', s * (w / 2 + 0.012), y, back - 0.04, 0.016, 0.016, 0.02, STEEL, 0.9, 8, 'x');
  }
  k.box('blech', 0, 0.06, 0, w - 0.02, t, d - 0.06, col);
  k.box('blech', 0, h - t, 0, w - 0.02, t, d - 0.06, col);
  k.box('metal_dark', 0, h - 0.004, 0, w + 0.03, 0.03, d - 0.02, 0xa8b1b7);
  // Innenraum
  k.box('plain', 0, 0.06 + t, -d / 2 + 0.07, w - t * 2, h - t * 2 - 0.06, 0.02, 0x121518);
  for (let i = 1; i <= (kind === 2 ? 3 : 1); i++) {
    const y = 0.06 + t + ((h - t * 2) * i) / (kind === 2 ? 4 : 2);
    k.box('metal_dark', 0, y, -0.02, w - t * 2, 0.022, d - 0.26, 0x8a949b);
    // Schließfächer und Mappen, die niemand mitnimmt
    for (let x = 0; x < 3; x++) k.box(x === 1 ? 'blech' : 'plain', (x - 1) * (w - t * 2) * 0.3, y + 0.022, -0.1, (w - t * 2) * 0.24, 0.1 + ((x * 7 + i * 3) % 4) * 0.025, d * 0.42, x === 1 ? 0x6c5a34 : 0x34404a);
  }
  if (kind === 2) {
    // Rahmen der runden Tür
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + 0.02, 0.06).lineTo(w / 2 - 0.02, 0.06).lineTo(w / 2 - 0.02, h - 0.01).lineTo(-w / 2 + 0.02, h - 0.01).closePath();
    const hole = new THREE.Path();
    hole.absarc(0, h * 0.5, 0.64, 0, Math.PI * 2, true);
    s.holes.push(hole);
    k.slab('blech', s, 0, 0, back - 0.05, 0.05, 0x6a757d, 1, 40);
    k.add('chrome', new THREE.TorusGeometry(0.655, 0.022, 8, 48).translate(0, h * 0.5, back + 0.004), STEEL);
    // Steuerkasten mit Kabel
    k.box('plain', w / 2 - 0.13, h * 0.82, back + 0.02, 0.17, 0.22, 0.05, 0x14181b);
    k.box('glow', w / 2 - 0.13, h * 0.82 + 0.13, back + 0.047, 0.11, 0.05, 0.004, 0x2b6cff, 0.7);
    for (let i = 0; i < 6; i++) k.box('gloss', w / 2 - 0.175 + (i % 3) * 0.045, h * 0.82 + 0.03 + Math.floor(i / 3) * 0.045, back + 0.047, 0.03, 0.03, 0.008, 0x9aa5ab);
  }
}
/** Drehpunkt: linke Kante der Tür, Tür liegt in +X */
function safeDoor(k: PlaceKit, kind: 1 | 2) {
  const { w, h } = BOXES[kind];
  if (kind === 1) {
    k.place(0, 0, 0);
    const W = w - 0.05,
      H = h - 0.12;
    k.box('blech', W / 2, 0, 0, W, H, 0.07, 0x3b474e);
    k.box('blech', W / 2, 0.07, 0.036, W - 0.14, H - 0.14, 0.014, 0x323d44);
    for (const s of [-1, 1]) k.box('chrome', W / 2, H / 2 + s * (H / 2 - 0.035) - 0.006, 0.045, W - 0.05, 0.012, 0.006, STEEL, 0.8);
    // Zahlenrad, Griffkreuz, Tastenfeld, Scharniere, Riegel
    k.cyl('chrome', W * 0.36, H * 0.62, 0.065, 0.085, 0.075, 0.05, STEEL, 1, 28, 'z');
    k.cyl('plain', W * 0.36, H * 0.62, 0.092, 0.03, 0.03, 0.02, 0x101214, 1, 16, 'z');
    k.cyl('chrome', W * 0.7, H * 0.5, 0.075, 0.035, 0.035, 0.07, STEEL, 1, 16, 'z');
    for (const a of [0.4, 0.4 + (Math.PI * 2) / 3, 0.4 + (Math.PI * 4) / 3]) k.box('chrome', W * 0.7 + Math.cos(a) * 0.09, H * 0.5 + Math.sin(a) * 0.09 - 0.012, 0.1, 0.18, 0.024, 0.024, STEEL, 1, [0, 0, a]);
    k.box('plain', W * 0.36, H * 0.36, 0.05, 0.16, 0.13, 0.03, 0x14181b);
    for (let i = 0; i < 9; i++) k.box('gloss', W * 0.36 - 0.045 + (i % 3) * 0.045, H * 0.36 + 0.02 + Math.floor(i / 3) * 0.035, 0.067, 0.03, 0.022, 0.006, 0xaab4ba);
    for (const y of [0.16, H - 0.24]) k.cyl('chrome', 0, y, 0.03, 0.03, 0.03, 0.14, STEEL, 0.9, 14);
    for (const y of [0.22, 0.55, 0.88]) k.cyl('chrome', W + 0.012, H * y, -0.005, 0.018, 0.018, 0.05, STEEL, 1, 10, 'x');
    return;
  }
  // runde Tresortür: Drehpunkt 0,72 m links der Mitte
  const cx = 0.72,
    cy = h * 0.5;
  k.place(0, 0, 0);
  k.cyl('metal_dark', cx, cy, -0.01, 0.6, 0.63, 0.12, 0xc9d1d6, 1, 48, 'z');
  k.cyl('blech', cx, cy, 0.055, 0.55, 0.52, 0.03, 0x515c64, 1, 48, 'z');
  k.add('chrome', new THREE.TorusGeometry(0.56, 0.018, 8, 48).translate(cx, cy, 0.055), STEEL);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.cyl('chrome', cx + Math.cos(a) * 0.46, cy + Math.sin(a) * 0.46, 0.078, 0.028, 0.026, 0.03, STEEL, 0.95, 12, 'z');
  }
  // Drehkreuz
  k.cyl('chrome', cx, cy, 0.12, 0.07, 0.06, 0.12, STEEL, 1, 24, 'z');
  k.add('chrome', new THREE.TorusGeometry(0.25, 0.017, 10, 40).translate(cx, cy, 0.16), STEEL);
  for (let i = 0; i < 5; i++) {
    const a = 0.3 + (i / 5) * Math.PI * 2;
    k.box('chrome', cx + Math.cos(a) * 0.15, cy + Math.sin(a) * 0.15 - 0.011, 0.16, 0.24, 0.022, 0.022, STEEL, 1, [0, 0, a]);
  }
  for (const y of [cy - 0.3, cy + 0.3]) {
    k.box('metal_dark', 0.12, y - 0.05, 0.03, 0.3, 0.1, 0.06, 0xaab3b9);
    k.cyl('chrome', 0, y - 0.09, 0.03, 0.045, 0.045, 0.18, STEEL, 0.9, 16);
  }
}

/** Bohrgerät mit Magnetfuß, klebt an der Tür */
function drillRig(k: PlaceKit) {
  k.place(0, 0, 0);
  k.box('plain', 0, -0.13, 0.03, 0.2, 0.26, 0.05, 0x15191c);
  for (const s of [-1, 1]) k.cyl('chrome', s * 0.065, 0, 0.16, 0.012, 0.012, 0.24, STEEL, 1, 10, 'z');
  k.cyl('blech', 0, 0, 0.27, 0.062, 0.07, 0.2, AMBER, 1, 20, 'z');
  k.cyl('plain', 0, 0, 0.39, 0.055, 0.045, 0.05, 0x101214, 1, 18, 'z');
  k.cyl('chrome', 0, 0, 0.15, 0.03, 0.022, 0.08, STEEL, 1, 14, 'z');
  k.cyl('chrome', 0, 0, 0.07, 0.009, 0.012, 0.12, STEEL, 1.1, 10, 'z');
  k.box('plain', 0, -0.17, 0.27, 0.045, 0.13, 0.07, 0x1a1e21);
  k.box('glow', 0, 0.068, 0.27, 0.05, 0.01, 0.1, 0x66c8ff, 1.6);
  k.tube('plain', [new THREE.Vector3(0, -0.24, 0.27), new THREE.Vector3(0.05, -0.42, 0.26), new THREE.Vector3(0.22, -0.55, 0.2), new THREE.Vector3(0.3, -0.75, 0.16)], 0.011, 0x101214, 14, 6);
}

/** Reisetasche mit Beute, liegt auf dem Boden (Länge entlang X) */
function lootBag(k: PlaceKit) {
  k.place(0, 0, 0);
  const body = new THREE.CapsuleGeometry(0.16, 0.34, 8, 18).rotateZ(Math.PI / 2);
  const p = body.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i),
      x = p.getX(i);
    // unten platt, in der Mitte durchgesackt, Falten
    p.setY(i, Math.max(-0.13, y * (0.92 - 0.12 * Math.cos(x * 5)) + 0.008 * Math.sin(x * 40)));
    p.setZ(i, p.getZ(i) * (1.12 + 0.02 * Math.sin(x * 31 + y * 20)));
  }
  body.computeVertexNormals();
  k.add('stoff', body.translate(0, 0.135, 0), 0x3a4650);
  for (const s of [-1, 1]) {
    k.box('cloth', s * 0.13, 0.0, 0, 0.035, 0.285, 0.375, 0x11161a);
    k.tube('cloth', [new THREE.Vector3(-0.13, 0.2, s * 0.13), new THREE.Vector3(-0.07, 0.33, s * 0.07), new THREE.Vector3(0.07, 0.34, s * 0.06), new THREE.Vector3(0.13, 0.2, s * 0.13)], 0.013, 0x11161a, 14, 6);
    k.cyl('cloth', s * 0.31, 0.13, 0, 0.1, 0.1, 0.02, 0x1a2126, 1, 18, 'x');
  }
  k.box('chrome', 0, 0.276, 0, 0.46, 0.008, 0.014, STEEL);
  // Knicklicht: So findet man ihn auch im Dunkeln
  k.cyl('glow', 0.02, 0.16, 0.185, 0.011, 0.011, 0.16, 0x8dff5a, 1.7, 8, 'x');
}

// ---------------------------------------------------------------- Gleis, Portal, Zug

function track(k: PlaceKit, def: CurfewDef) {
  const { train } = def,
    x0 = train.portal,
    x1 = train.stop + train.length / 2 + 1.4,
    L = x1 - x0,
    side = train.side;
  k.place((x0 + x1) / 2, 0, train.z);
  for (const s of [-1, 1]) {
    // Rillenschiene, bündig in der Straße
    k.box('plain', 0, 0.002, s * 0.72, L, 0.006, 0.26, 0x1b1e20);
    k.box('chrome', 0, 0.004, s * 0.72 - 0.035, L, 0.016, 0.07, STEEL, 0.85);
    k.box('metal_dark', 0, 0.004, s * 0.72 + 0.06, L, 0.012, 0.03, 0x6d767c);
  }
  for (let x = -L / 2 + 1; x < L / 2; x += 2.4) k.box('metal_dark', x, 0.003, 0, 0.12, 0.008, 1.2, 0x5a6268);
  // Prellbock am Gleisende (niedrig, liegt in der Kante des Zuges)
  k.box('blech', L / 2 - 0.1, 0.002, 0, 0.5, 0.012, 1.9, AMBER, 0.9);
  // Bahnsteigkante: Leitstreifen und Einstiegsfelder vor den Türen
  const edge = side * (train.half + 0.36);
  k.box('plain', (train.stop - (x0 + x1) / 2), 0.002, edge, train.length, 0.007, 0.1, 0xe8b23a);
  for (let x = -train.length / 2 + 0.2; x < train.length / 2; x += 0.3) k.box('plain', train.stop - (x0 + x1) / 2 + x, 0.002, edge + side * 0.16, 0.16, 0.012, 0.08, 0xd9dee0);
  for (const d of train.doors) {
    const x = train.stop + d - (x0 + x1) / 2;
    for (const s of [-1, 1]) k.box('plain', x + s * 0.8, 0.002, edge + side * 0.65, 0.09, 0.007, 0.8, 0xe8b23a);
    k.box('glow', x, 0.002, edge + side * 0.3, 1.4, 0.007, 0.035, 0x6affb0, 0.8);
  }
}

function portal(k: PlaceKit, def: CurfewDef) {
  const { train } = def,
    w = train.half * 2 + 0.7,
    h = train.height + 0.55;
  // zeigt nach +X
  k.place(train.portal + 0.005, 0, train.z, Math.PI / 2);
  k.box('plain', 0, 0, 0.012, w, h, 0.02, 0x030405);
  for (const s of [-1, 1]) {
    k.box('concrete', s * (w / 2 + 0.22), 0, 0.17, 0.44, h + 0.4, 0.34, 0xaab2b6);
    k.box('blech', s * (w / 2 + 0.02), 0, 0.2, 0.07, h, 0.4, 0x39434b);
    k.box('plain', s * (w / 2 + 0.22), 0.35, 0.345, 0.3, 1.1, 0.012, 0xe8b23a);
    for (let i = 0; i < 4; i++) k.box('plain', s * (w / 2 + 0.22), 0.42 + i * 0.27, 0.352, 0.3, 0.09, 0.006, 0x14171a);
  }
  k.box('concrete', 0, h, 0.17, w + 0.88, 0.62, 0.34, 0xaab2b6);
  k.box('metal_dark', 0, h + 0.62, 0.19, w + 1.0, 0.07, 0.42, 0x79838a);
  k.box('blech', 0, h + 0.06, 0.36, w + 0.1, 0.5, 0.05, 0x14181b);
}
/** Rolltor im Portal, Ursprung unten */
function shutter(k: PlaceKit, def: CurfewDef) {
  const w = def.train.half * 2 + 0.62,
    h = def.train.height + 0.5;
  k.place(0, 0, 0, Math.PI / 2);
  for (let y = 0; y < h - 0.05; y += 0.14) k.box('blech', 0, y, 0.05 + (Math.round(y / 0.14) % 2) * 0.004, w, 0.132, 0.045, 0x5b666d);
  k.box('plain', 0, 0, 0.09, w, 0.1, 0.05, 0x15191c);
}

const DOOR_W = 1.5;
function trainShell(k: PlaceKit, def: CurfewDef) {
  const { train } = def,
    L = train.length,
    hw = train.half,
    F = train.floor,
    END = L / 2 - 0.62,
    WALL = 0x2c353c;
  k.place(0, 0, 0);
  // Fahrwerk
  k.box('metal_dark', 0, 0.24, 0, L - 1.6, F - 0.32, hw * 2 - 0.5, 0x59636a);
  for (const x of [-6.6, 6.6]) {
    k.box('metal_dark', x, 0.16, 0, 2.5, 0.26, 1.9, 0x454e54);
    for (const a of [-0.8, 0.8]) for (const s of [-1, 1]) k.cyl('chrome', x + a, 0.33, s * 0.72, 0.32, 0.32, 0.1, STEEL, 0.75, 22, 'z');
  }
  k.box('blech', 0, F - 0.08, 0, L - 1.2, 0.07, hw * 2 - 0.02, 0x1d2327);
  k.box('plain', 0, F - 0.008, 0, L - 1.24, 0.008, hw * 2 - 0.14, 0x3b4247);
  k.box('plain', 0, F, 0, L - 1.6, 0.004, 0.5, 0x4a5359);
  const holes = [...train.doors].sort((a, b) => a - b);
  const spans: [number, number][] = [];
  let from = -END;
  for (const d of holes) {
    spans.push([from, d - DOOR_W / 2]);
    from = d + DOOR_W / 2;
  }
  spans.push([from, END]);
  for (const s of [-1, 1]) {
    const z = s * (hw - 0.035);
    for (const [a, b] of spans) {
      const x = (a + b) / 2,
        w = b - a;
      k.box('blech', x, F - 0.12, z, w, 0.96, 0.07, WALL);
      k.box('blech', x, 2.52, z, w, 0.5, 0.07, WALL);
      for (const e of [a + 0.06, b - 0.06]) k.box('blech', e, F + 0.84, z, 0.12, 1.13, 0.07, WALL);
      const panes = Math.max(1, Math.round(w / 1.7));
      for (let i = 1; i < panes; i++) k.box('blech', a + (w * i) / panes, F + 0.84, z, 0.07, 1.13, 0.065, 0x1a2024);
      k.box('glass', x, F + 0.84, z, w - 0.2, 1.13, 0.012, 0x9fc4d8);
      // Zierstreifen außen, Lüftungsleiste
      k.box('glow', x, 1.31, s * (hw + 0.002), w, 0.035, 0.008, AMBER, 1.1);
      k.box('gloss', x, 1.17, s * (hw + 0.002), w, 0.1, 0.006, 0x0d1114);
      // Innenverkleidung, Bank, Lehne
      k.box('plain', x, F, s * (hw - 0.085), w - 0.02, 0.84, 0.03, 0xc3cbcf);
      if (w > 1.6) {
        k.box('blech', x, F + 0.2, s * (hw - 0.3), w - 0.35, 0.09, 0.42, 0x59646b);
        k.box('stoff', x, F + 0.29, s * (hw - 0.3), w - 0.38, 0.09, 0.4, 0x1f5f68);
        k.box('stoff', x, F + 0.4, s * (hw - 0.13), w - 0.38, 0.46, 0.07, 0x1f5f68);
        for (const e of [a + 0.16, b - 0.16]) k.cyl('chrome', e, F, s * (hw - 0.52), 0.018, 0.018, 2.35, STEEL, 1, 12);
      }
      k.cyl('chrome', x, F + 1.86, s * (hw - 0.45), 0.016, 0.016, w - 0.3, STEEL, 1, 10, 'x');
    }
    for (const d of holes) {
      // Sturz, Schwelle, Türrahmen
      k.box('blech', d, 2.6, z, DOOR_W, 0.42, 0.07, 0x1a2024);
      k.box('chrome', d, F - 0.03, s * (hw - 0.03), DOOR_W, 0.03, 0.12, STEEL, 0.8);
      k.box('glow', d, 2.66, s * (hw + 0.004), 0.7, 0.05, 0.008, 0x6affb0, 1.5);
      for (const e of [-1, 1]) k.box('blech', d + e * (DOOR_W / 2 + 0.02), F - 0.1, s * (hw + 0.004), 0.05, 2.2, 0.02, 0xc8a24a);
    }
  }
  // Decke und gewölbtes Dach
  k.box('plain', 0, 2.93, 0, L - 1.3, 0.03, hw * 2 - 0.12, 0xd7dde0);
  for (const s of [-1, 1]) k.box('glow', 0, 2.905, s * 0.52, L - 2, 0.025, 0.13, 0xfff0d6, 1.35);
  k.box('metal_dark', 0, 2.88, 0, L - 2, 0.05, 0.24, 0x9aa4aa);
  const roof = new THREE.Shape();
  roof.moveTo(-hw - 0.02, 0);
  roof.lineTo(hw + 0.02, 0);
  roof.quadraticCurveTo(hw - 0.04, 0.3, hw - 0.6, 0.46);
  roof.lineTo(-hw + 0.6, 0.46);
  roof.quadraticCurveTo(-hw + 0.04, 0.3, -hw - 0.02, 0);
  k.add('blech', new THREE.ExtrudeGeometry(roof, { depth: END * 2, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -END).rotateY(Math.PI / 2).translate(0, 3.0, 0), 0x343e45);
  for (const x of [-5.4, 0, 5.4]) k.box('metal_dark', x, 3.44, 0, 2.2, 0.1, 1.2, 0x6f797f);
  // Fahrerkabinen: schräge Nase
  for (const e of [-1, 1]) {
    const nose = new THREE.Shape();
    nose.moveTo(0, F - 0.32).lineTo(0.5, F - 0.26).lineTo(0.62, 0.72).lineTo(0.56, 1.35).lineTo(0.2, 2.95).lineTo(0, 3.42).closePath();
    const g = new THREE.ExtrudeGeometry(nose, { depth: hw * 2 - 0.02, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }).translate(0, 0, -hw + 0.01);
    if (e < 0) g.rotateY(Math.PI);
    k.add('blech', g.translate(e * END, 0, 0), WALL);
    // Frontscheibe und Zielanzeige
    const tilt = Math.atan2(0.36, 1.6);
    k.box('gloss', e * (END + 0.42), 1.5, 0, 0.05, 1.28, hw * 2 - 0.34, 0x07090b, 1, [0, 0, e * tilt]);
    k.box('gloss', e * (END + 0.615), 0.62, 0, 0.05, 0.4, hw * 2 - 0.2, 0x0d1114);
    for (const s of [-1, 1]) {
      k.box('glow', e * (END + 0.645), 0.74, s * 0.86, 0.02, 0.12, 0.34, e > 0 ? 0xfff4de : 0xff2a18, e > 0 ? 3 : 1.6);
      k.box('glow', e * (END + 0.6), 1.36, s * 0.98, 0.02, 0.02, 0.4, AMBER, 1.2);
    }
    // Trennwand zum Fahrgastraum
    k.box('plain', e * (END - 0.03), F, 0, 0.05, 2.38, hw * 2 - 0.14, 0xb9c2c6);
    // Linienplan mit Haltestellen: die letzte leuchtet
    const wall = (y: number, z: number, w: number, h: number, c: number, glow = 0, out = 0) => k.box(glow ? 'glow' : 'plain', e * (END - 0.06 - out), F + y, z, 0.012, h, w, c, glow || 1);
    wall(1.02, 0, 1.24, 0.62, 0x0d1317);
    wall(1.56, 0, 1.24, 0.08, 0xb87a1c, 0, 0.004);
    wall(1.29, 0, 0.98, 0.022, 0x8b969c, 0, 0.004);
    for (let i = 0; i < 6; i++) wall(1.266, (i / 5 - 0.5) * 0.98, 0.07, 0.07, i === 5 ? AMBER : 0xdfe6e9, i === 5 ? 1.5 : 0, 0.008);
    for (let i = 0; i < 6; i++) wall(1.12 + (i % 2) * 0.27, (i / 5 - 0.5) * 0.98, 0.13, 0.022, 0x6d7a81, 0, 0.004);
  }
}
/** Ein Türflügel, Ursprung unten mittig */
function trainLeaf(k: PlaceKit, def: CurfewDef) {
  const h = 2.62 - def.train.floor;
  k.place(0, 0, 0);
  const w = DOOR_W / 2 - 0.01;
  // lackiertes Blech ohne Maserung, unten Trittblech, um die Scheibe eine dunkle Dichtung
  const LACK = 0xb87a1c;
  k.box('gloss', 0, 0, 0, w, 0.72, 0.05, LACK);
  k.box('gloss', 0, h - 0.18, 0, w, 0.18, 0.05, LACK);
  for (const s of [-1, 1]) k.box('gloss', s * (w / 2 - 0.05), 0.72, 0, 0.1, h - 0.9, 0.05, LACK);
  k.box('chrome', 0, 0.02, 0, w - 0.04, 0.2, 0.056, STEEL, 0.6);
  k.box('plain', 0, 0.705, 0, w - 0.18, 0.02, 0.056, 0x101214);
  k.box('plain', 0, h - 0.19, 0, w - 0.18, 0.02, 0.056, 0x101214);
  for (const s of [-1, 1]) k.box('plain', s * (w / 2 - 0.1), 0.72, 0, 0.02, h - 0.9, 0.056, 0x101214);
  k.box('glass', 0, 0.72, 0, w - 0.2, h - 0.9, 0.012, 0x9fc4d8);
  k.box('plain', w / 2 + 0.002, 0, 0, 0.014, h, 0.056, 0x101214);
}

// ---------------------------------------------------------------- Szene

const M = new THREE.Matrix4(),
  M2 = new THREE.Matrix4(),
  Q = new THREE.Quaternion(),
  UP = new THREE.Vector3(0, 1, 0),
  ONE = new THREE.Vector3(1, 1, 1),
  P = new THREE.Vector3();
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0);
const MAX_BAGS = 32;

/** Gleiche Teile als Instanzen: ein Zeichenaufruf je Material */
class Flock {
  readonly sets: THREE.InstancedMesh[] = [];
  constructor(k: PlaceKit, n: number, parent: THREE.Object3D, keep: THREE.BufferGeometry[]) {
    const b = k.build()!;
    keep.push(...b.geometries);
    for (const m of b.group.children as THREE.Mesh[]) {
      const im = new THREE.InstancedMesh(m.geometry, m.material as THREE.Material, n);
      im.castShadow = false;
      im.receiveShadow = m.receiveShadow;
      im.userData.dynamic = true;
      im.frustumCulled = false; // über die ganze Karte verteilt
      for (let i = 0; i < n; i++) im.setMatrixAt(i, HIDE);
      this.sets.push(im);
      parent.add(im);
    }
  }
  set(i: number, m: THREE.Matrix4) {
    for (const s of this.sets) {
      s.setMatrixAt(i, m);
      s.instanceMatrix.needsUpdate = true;
    }
  }
  dispose() {
    for (const s of this.sets) s.dispose();
  }
}

/** Tempo im Tunnel (m/s): so schnell ist der Zug, wenn er das Ende seiner Strecke erreicht */
const TUNNEL_SPEED = 20;

export class CurfewFx {
  readonly group = new THREE.Group();
  readonly blackout = new Blackout();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly bodies: Flock[] = [];
  private readonly doors: Flock[] = [];
  private readonly rigs: Flock;
  private readonly bags: Flock;
  private readonly leds: THREE.InstancedMesh;
  /** Behälter: Nummer innerhalb seiner Art, Öffnung 0…1, Lage */
  private readonly boxes: { kind: BoxKind; slot: number; open: number; at: THREE.Matrix4; led: V3 }[] = [];
  private readonly train = new THREE.Group();
  private readonly leaves: THREE.Group[] = [];
  private readonly gate = new THREE.Group();
  private readonly beacon: THREE.Mesh;
  private readonly signMat: THREE.MeshBasicMaterial;
  private snap: CurfewSnap | null = null;
  readonly acts: CurfewActs;
  /** Ende des letzten Notstroms (Tick) */
  private relapse = -1e9;
  private doorOpen = 0;
  /** Ort des Zuges im letzten Bild (null = keiner da) */
  trainAt: number | null = null;
  /** Man fährt mit und der ganze Zug ist im Tunnel: Von der Stadt ist nichts mehr zu sehen */
  under = false;

  constructor(
    readonly def: CurfewDef,
    kit: () => PlaceKit,
  ) {
    this.group.name = 'curfew';
    const make: Record<BoxKind, [(k: PlaceKit) => void, (k: PlaceKit) => void]> = {
      0: [crateBody, crateLid],
      1: [(k) => safeBody(k, 1), (k) => safeDoor(k, 1)],
      2: [(k) => safeBody(k, 2), (k) => safeDoor(k, 2)],
    };
    const count = [0, 1, 2].map((q) => def.boxes.filter((b) => b.kind === q).length);
    for (const q of [0, 1, 2] as const) {
      const a = kit(),
        b = kit();
      make[q][0](a);
      make[q][1](b);
      this.bodies.push(new Flock(a, count[q], this.group, this.geometries));
      this.doors.push(new Flock(b, count[q], this.group, this.geometries));
    }
    const rig = kit();
    drillRig(rig);
    this.rigs = new Flock(rig, def.boxes.length, this.group, this.geometries);
    const bag = kit();
    lootBag(bag);
    this.bags = new Flock(bag, MAX_BAGS, this.group, this.geometries);

    const led = new THREE.BoxGeometry(0.09, 0.025, 0.012);
    this.geometries.push(led);
    this.leds = new THREE.InstancedMesh(led, new THREE.MeshBasicMaterial(), def.boxes.length);
    this.leds.frustumCulled = false;
    this.leds.userData.dynamic = true;
    this.group.add(this.leds);
    const seen = [0, 0, 0];
    def.boxes.forEach((c, i) => {
      const k = BOXES[c.kind];
      const at = new THREE.Matrix4().makeRotationY(c.yaw).setPosition(c.pos.x, c.pos.y, c.pos.z);
      const spot = new THREE.Vector3(c.kind === 0 ? 0 : c.kind === 1 ? k.w * 0.3 : -k.w / 2 + 0.14, c.kind === 0 ? k.h * 0.5 : k.h - 0.1, k.d / 2 + (c.kind === 0 ? 0.016 : 0.01));
      M.makeTranslation(spot.x, spot.y, spot.z).premultiply(at);
      this.leds.setMatrixAt(i, M);
      this.leds.setColorAt(i, LED.shut);
      const led = spot.clone().add(P.set(0, 0, 0.1)).applyMatrix4(at);
      const b = { kind: c.kind, slot: seen[c.kind]++, open: 0, at, led: { x: led.x, y: led.y, z: led.z } };
      this.boxes.push(b);
      this.bodies[c.kind].set(b.slot, at);
      this.pose(b);
    });

    this.signMat = new THREE.MeshBasicMaterial({ map: signSheet() });
    const sign = (cell: string, w: number, h: number) => {
      const g = signPlane(cell, w, h);
      this.geometries.push(g);
      const m = new THREE.Mesh(g, this.signMat);
      m.userData.dynamic = true;
      return m;
    };
    const { train } = def;
    const ground = kit();
    track(ground, def);
    portal(ground, def);
    this.take(ground, this.group);
    const g = kit();
    shutter(g, def);
    this.take(g, this.gate);
    this.gate.position.set(train.portal, 0, train.z);
    this.group.add(this.gate);
    const title = sign('gleis', 3.1, 0.46);
    title.position.set(train.portal + 0.4, train.height + 0.55 + 0.31, train.z);
    title.rotation.y = Math.PI / 2;
    this.group.add(title);
    const bulb = new THREE.SphereGeometry(0.09, 16, 12);
    this.geometries.push(bulb);
    this.beacon = new THREE.Mesh(bulb, new THREE.MeshBasicMaterial({ color: 0x331a06 }));
    this.beacon.position.set(train.portal + 0.42, train.height + 1.3, train.z);
    this.beacon.userData.dynamic = true;
    this.group.add(this.beacon);

    const shell = kit();
    trainShell(shell, def);
    this.take(shell, this.train);
    for (const e of [-1, 1]) {
      const s = sign('ziel', 1.7, 0.25);
      s.position.set(e * (train.length / 2 - 0.62 + 0.262), 2.86, 0);
      s.rotation.set(0, (e * Math.PI) / 2, 0);
      s.rotateX(-Math.atan2(0.36, 1.6));
      this.train.add(s);
      const o = sign('ziel', 1.9, 0.28);
      o.position.set(2.6, 2.77, e * (train.half + 0.006));
      if (e < 0) o.rotation.y = Math.PI;
      this.train.add(o);
    }
    const leafKit = kit();
    trainLeaf(leafKit, def);
    const leaf = leafKit.build()!;
    this.geometries.push(...leaf.geometries);
    for (const side of [-1, 1])
      for (const d of train.doors)
        for (const e of [-1, 1]) {
          const l = leaf.group.clone();
          l.traverse((o) => (o.userData.dynamic = true));
          l.position.set(d + e * (DOOR_W / 4), train.floor, side * (train.half - 0.02));
          if (e > 0) l.rotation.y = Math.PI;
          l.userData = { x: l.position.x, e, moves: side === train.side, dynamic: true };
          this.leaves.push(l);
          this.train.add(l);
        }
    this.train.visible = false;
    this.group.add(this.train);
    this.acts = new CurfewActs(def, kit);
    this.group.add(this.acts.group);
  }

  private take(k: PlaceKit, to: THREE.Object3D) {
    const b = k.build()!;
    this.geometries.push(...b.geometries);
    b.group.traverse((o) => {
      o.userData.dynamic = true;
      (o as THREE.Mesh).castShadow = false;
    });
    to.add(b.group);
  }

  /** Türstellung eines Behälters */
  private pose(b: (typeof this.boxes)[number]) {
    const k = BOXES[b.kind],
      e = b.open * b.open * (3 - 2 * b.open);
    if (b.kind === 0) {
      M.makeRotationX(-e * 1.9);
      M2.makeTranslation(0, k.h * 0.74, -k.d / 2);
    } else {
      M.makeRotationY(-e * (b.kind === 2 ? 1.75 : 1.95));
      M2.makeTranslation(b.kind === 2 ? -0.72 : -k.w / 2 + 0.025, b.kind === 2 ? 0 : 0.09, k.d / 2 - (b.kind === 2 ? 0.03 : 0.045));
    }
    M2.multiply(M).premultiply(b.at);
    this.doors[b.kind].set(b.slot, M2);
  }

  sync(s: CurfewSnap | undefined) {
    if (!s) return;
    const old = this.snap;
    this.snap = s;
    const dark = s.s >= 2;
    let lit = false;
    s.b.forEach((v, i) => {
      const b = this.boxes[i];
      if (!b) return;
      const was = old?.b[i];
      const alarm = s.al?.[0] === i;
      if (was === v && old && old.s >= 2 === dark && alarm === (old.al?.[0] === i)) return;
      this.leds.setColorAt(i, v >= 100 ? LED.open : b.kind === 2 && !dark && !alarm ? LED.locked : v > 0 ? LED.busy : LED.shut);
      lit = true;
      const { d, h } = BOXES[b.kind];
      if (v > 0 && v < 100) {
        M.makeTranslation(b.kind === 0 ? 0.2 : 0, h * (b.kind === 0 ? 0.42 : 0.5), d / 2 + (b.kind === 2 ? 0.17 : 0.03)).premultiply(b.at);
        this.rigs.set(i, M);
      } else this.rigs.set(i, HIDE);
      if (!old && v >= 100) {
        b.open = 1;
        this.pose(b);
      }
    });
    if (lit && this.leds.instanceColor) this.leds.instanceColor.needsUpdate = true;
    for (let i = 0; i < MAX_BAGS; i++) {
      const g = s.g?.[i],
        q = old?.g?.[i];
      if (g && q && g[0] === q[0] && g[1] === q[1] && g[2] === q[2] && g[3] === q[3] && g[4] === q[4]) continue;
      if (!g && old && !q) continue;
      if (g) {
        // mehr Beute = prallere Tasche
        const k = 0.86 + Math.min(12, g[4]) * 0.022;
        this.bags.set(i, M.compose(P.set(g[1] / 100, g[2] / 100, g[3] / 100), Q.setFromAxisAngle(UP, g[0] * 2.4), ONE).scale(new THREE.Vector3(k, k, k)));
      } else this.bags.set(i, HIDE);
    }
  }

  /**
   * Je Bild: Türen, Zug, Licht. `tick` = Zeitpunkt, zu dem auch die Figuren gezeigt werden; `eye` = Kamera, `torches` = brennende
   * Taschenlampen, `sight` = Kamera gehört einem Infizierten, `flashes` = Mündungsfeuer und Explosionen.
   */
  update(dt: number, now: number, tick: number, eye: THREE.Vector3, torches: Torch[], sight: boolean, flashes: DarkSpot[], sees: (p: V3) => boolean, ride: boolean) {
    const s = this.snap,
      { train } = this.def,
      b = this.blackout;
    this.boxes.forEach((c, i) => {
      const want = (s?.b[i] ?? 0) >= 100 ? 1 : 0;
      if (c.open === want) return;
      c.open = want > c.open ? Math.min(1, c.open + dt / 1.1) : Math.max(0, c.open - dt);
      this.pose(c);
    });
    // Zug
    const x = trainX(this.def, s?.z, tick);
    this.trainAt = x;
    this.train.visible = x !== null && (ride || x + train.length / 2 > train.portal - 0.5);
    // Fahrgäste sehen den Tunnel; am Ende der Strecke ziehen die Lampen weiter vorbei
    this.under = ride && x !== null && x + train.length / 2 < train.portal;
    b.tunnel.set(train.portal, train.z, s?.z?.[0] === 2 ? -Math.max(0, (tick - s.z[1]) / 64 - CURFEW.leave) * TUNNEL_SPEED : 0, ride ? 1 : 0);
    const up = x !== null ? 1 : 0;
    this.gate.position.y += (up * (train.height + 0.42) - this.gate.position.y) * Math.min(1, dt * (up ? 1.6 : 0.8));
    const want = s?.z?.[0] === 1 ? 1 : 0;
    this.doorOpen += Math.max(-dt / 0.8, Math.min(dt / 0.9, want - this.doorOpen));
    if (x !== null) {
      this.train.position.set(x, 0, train.z);
      const o = this.doorOpen * this.doorOpen * (3 - 2 * this.doorOpen);
      for (const l of this.leaves) if (l.userData.moves) l.position.set(l.userData.x + l.userData.e * o * 0.7, train.floor, train.side * (train.half - 0.02 + Math.min(1, o * 4) * 0.06));
    }
    // Licht
    b.level = s && s.s >= 2 ? (s.s === 2 ? blackoutLevel((tick - s.t) / 64) : 1) : 0;
    // Notstrom: Das Licht kommt flackernd zurück und fällt genauso wieder aus
    if (s?.pw) this.relapse = s.pw[1];
    if (b.level && s?.pw && tick < s.pw[1]) b.level = 0.1 + 0.9 * (1 - blackoutLevel((tick - s.pw[0]) / 64));
    else if (b.level && tick - this.relapse < 200) b.level = blackoutLevel((tick - this.relapse) / 64);
    const night = NIGHTS[s?.n ?? 0].id;
    b.moon.fromArray(night === 'moon' ? MOON.blood : MOON.plain);
    b.mist = night === 'fog' ? 0.052 : 0;
    b.sight += ((sight ? 1 : 0) - b.sight) * Math.min(1, dt * 5);
    const calling = s?.s === 3 && now % 0.9 < 0.45;
    (this.beacon.material as THREE.MeshBasicMaterial).color.setRGB(calling ? 3 : 0.16, calling ? 1.2 : 0.07, calling ? 0.2 : 0.02);
    b.spots = [];
    b.cones = [];
    b.beams = [];
    const spots = b.spots;
    this.acts.update(s, dt, now, tick, spots, b.beams);
    if (!b.level) return void (b.spots = []);
    spots.push(...flashes);
    if (x !== null && this.train.visible) {
      b.keep.min.set(Math.max(ride ? -1e3 : train.portal, x - train.length / 2 - 0.1), train.floor - 0.02, train.z - train.half - 0.06);
      b.keep.max.set(x + train.length / 2 + 0.1, 3.06, train.z + train.half + 0.06);
      for (const d of [-7.4, -2.6, 2.6, 7.4]) spots.push({ p: { x: x + d, y: 1.9, z: train.z + train.side * 1.5 }, r: 3.6, c: [0.62, 0.52, 0.38] });
      spots.push({ p: { x, y: 1.9, z: train.z - train.side * 1.5 }, r: 3.6, c: [0.4, 0.34, 0.26] });
      if (s?.z?.[0] !== 2) beam(b.cones, { x: x + train.length / 2 + 0.05, y: 0.86, z: train.z }, 1, -0.02, 0, 34, 2.4, 11, 34, glare(eye, { x: x + train.length / 2 + 0.1, y: 0.86, z: train.z }, 1, 0, sees) * 1.4);
    } else b.keep.makeEmpty();
    if (calling) spots.push({ p: this.beacon.position, r: 5, c: [1.0, 0.42, 0.1] });
    this.boxes.forEach((c, i) => {
      const v = s?.b[i] ?? 0;
      const col = v >= 100 ? LED.open : v > 0 ? LED.busy : LED.shut;
      if (Math.hypot(c.led.x - eye.x, c.led.z - eye.z) < 45) spots.push({ p: c.led, r: 0.85, c: [col.r * 0.2, col.g * 0.2, col.b * 0.2] });
    });
    torchCones(b.cones, torches, eye, sees);
  }

  dispose() {
    this.acts.dispose();
    for (const f of [...this.bodies, ...this.doors, this.rigs, this.bags]) f.dispose();
    this.leds.dispose();
    (this.leds.material as THREE.Material).dispose();
    (this.beacon.material as THREE.Material).dispose();
    this.signMat.dispose();
    for (const g of this.geometries) g.dispose();
    this.group.removeFromParent();
  }
}
