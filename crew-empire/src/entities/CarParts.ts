import * as THREE from 'three';
import { cleanNormals } from './Subdivide';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Detail-Teile für Autos: Räder (Reifen mit Profil, Alufelgen, Bremsscheiben), Innenraum und
 * ein weicher Bodenschatten. Alles einmal je Größe gebaut und zwischengespeichert.
 * Die Räder zeigen mit der Außenseite nach +x.
 */

export type RimStyle = 'sport' | 'five' | 'six' | 'steel' | 'mesh';

export interface WheelGeo {
  tire: THREE.BufferGeometry;
  /** Felgenstern (Tuning-Farbe) */
  rim: THREE.BufferGeometry;
  /** Felgenbett innen, Nabe, Radmuttern */
  barrel: THREE.BufferGeometry;
  disc: THREE.BufferGeometry;
  caliper: THREE.BufferGeometry;
}

const wheelCache = new Map<string, WheelGeo>();

export function wheelGeometry(style: RimStyle, R: number, width: number): WheelGeo {
  const key = `${style}|${R.toFixed(3)}|${width.toFixed(3)}`;
  let g = wheelCache.get(key);
  if (g) return g;
  const w = width / 2;
  const rr = R * (style === 'steel' ? 0.62 : 0.7); // Felgenradius

  // Reifen: Profil im Halbschnitt (Radius, Querposition) → Drehkörper um die x-Achse
  const prof: THREE.Vector2[] = [];
  const side = (s: number, inward: boolean) => {
    // Flanke von der Felge zur Schulter, leicht ausgebeult
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const t = inward ? 1 - i / n : i / n;
      const r = rr * 0.98 + (R * 0.94 - rr * 0.98) * t;
      const bulge = Math.sin(t * Math.PI) * w * 0.12;
      prof.push(new THREE.Vector2(r, s * (w * 0.86 + bulge)));
    }
  };
  side(-1, false);
  // Schulter und Lauffläche mit drei Längsrillen
  const tread: [number, number][] = [[-0.97, 0.965], [-0.9, 0.995], [-0.6, 1], [-0.55, 0.985], [-0.45, 0.985], [-0.4, 1],
    [-0.08, 1], [-0.04, 0.985], [0.04, 0.985], [0.08, 1], [0.4, 1], [0.45, 0.985], [0.55, 0.985], [0.6, 1], [0.9, 0.995], [0.97, 0.965]];
  for (const [x, r] of tread) prof.push(new THREE.Vector2(R * r, x * w));
  side(1, true);
  const tire = new THREE.LatheGeometry(prof, 64).rotateZ(-Math.PI / 2);
  tire.deleteAttribute('uv');
  {
    // Lage auf der Flanke (0 = Felge, 1 = Schulter) für Rillen und Ringe im Shader
    const p = tire.attributes.position;
    const tsw = new Float32Array(p.count);
    const r0 = rr * 0.98, r1 = R * 0.94;
    // Querlage auf der Lauffläche (-1 … 1) für das gescannte Profil
    const tlat = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      tsw[i] = (Math.hypot(p.getY(i), p.getZ(i)) - r0) / (r1 - r0);
      tlat[i] = p.getX(i) / (w * 0.97);
    }
    tire.setAttribute('tsw', new THREE.BufferAttribute(tsw, 1));
    tire.setAttribute('tlat', new THREE.BufferAttribute(tlat, 1));
  }

  // Felgenbett (dunkel, innen) + Lippe
  const bedProf = [new THREE.Vector2(rr * 1.0, -w * 0.84), new THREE.Vector2(rr * 0.97, -w * 0.8), new THREE.Vector2(rr * 0.93, -w * 0.5),
    new THREE.Vector2(rr * 0.93, w * 0.55), new THREE.Vector2(rr * 0.97, w * 0.7), new THREE.Vector2(rr * 1.02, w * 0.78), new THREE.Vector2(rr * 1.0, w * 0.86),
    new THREE.Vector2(rr * 0.95, w * 0.84)];
  const bed = new THREE.LatheGeometry(bedProf, 40).rotateZ(-Math.PI / 2);
  bed.deleteAttribute('uv');

  // Felgenstern: Scheibe mit Aussparungen, extrudiert und zur Mitte hin gewölbt
  const face = new THREE.Shape();
  face.absarc(0, 0, rr * 0.94, 0, Math.PI * 2, false);
  const hub = rr * 0.24;
  const holes = (count: number, r1: number, r2: number, frac: number, round = false) => {
    for (let i = 0; i < count; i++) {
      const a0 = (i / count) * Math.PI * 2;
      const half = (Math.PI / count) * frac;
      const h = new THREE.Path();
      if (round) {
        const rm = (r1 + r2) / 2, rad = (r2 - r1) / 2;
        h.absarc(Math.cos(a0) * rm, Math.sin(a0) * rm, rad, 0, Math.PI * 2, true);
      } else {
        // Trapez zwischen zwei Speichen mit gerundeten Enden
        const inner = half * (r2 / r1) * 0.55;
        h.moveTo(Math.cos(a0 - inner) * r1, Math.sin(a0 - inner) * r1);
        h.absarc(0, 0, r1, a0 - inner, a0 + inner, false);
        h.lineTo(Math.cos(a0 + half) * r2, Math.sin(a0 + half) * r2);
        h.absarc(0, 0, r2, a0 + half, a0 - half, true);
        h.lineTo(Math.cos(a0 - inner) * r1, Math.sin(a0 - inner) * r1);
      }
      face.holes.push(h);
    }
  };
  if (style === 'sport') holes(10, hub * 1.45, rr * 0.86, 0.62);
  else if (style === 'five') holes(5, hub * 1.4, rr * 0.86, 0.72);
  else if (style === 'six') holes(6, hub * 1.4, rr * 0.86, 0.66);
  else if (style === 'mesh') holes(14, hub * 1.7, rr * 0.86, 0.55);
  else holes(8, rr * 0.5, rr * 0.74, 1, true);
  const depth = style === 'steel' ? 0.012 : 0.022;
  const star = new THREE.ExtrudeGeometry(face, { depth, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2, curveSegments: 10 });
  star.deleteAttribute('uv');
  // Extrusion läuft entlang +z → auf die x-Achse drehen, dann zur Mitte hin nach außen wölben
  star.rotateY(Math.PI / 2);
  {
    const p = star.attributes.position;
    const dish = style === 'steel' ? 0.012 : 0.034;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getY(i), p.getZ(i)) / rr;
      p.setX(i, p.getX(i) + w * 0.62 + dish * (1 - r * r) - 0.01);
    }
  }
  const starSoft = cleanNormals(toCreasedNormals(star, THREE.MathUtils.degToRad(35)));
  star.dispose();

  // Nabe mit Radmuttern (gehört zum Felgenbett-Material)
  const parts: THREE.BufferGeometry[] = [bed];
  const cap = new THREE.CylinderGeometry(hub * 0.62, hub * 0.75, 0.03, 16).rotateZ(-Math.PI / 2).translate(w * 0.62 + 0.042, 0, 0);
  parts.push(cap);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    parts.push(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 6).rotateZ(-Math.PI / 2).translate(w * 0.62 + 0.04, Math.cos(a) * hub * 1.02, Math.sin(a) * hub * 1.02));
  }
  for (const q of parts) q.deleteAttribute('uv');
  const barrel = mergeGeometries(parts.map((q) => (q.index ? q.toNonIndexed() : q)))!;

  // Bremsscheibe (dreht sich mit) und Bremssattel (fest am Radträger, oben hinten)
  const dR = rr * 0.82;
  const disc = new THREE.CylinderGeometry(dR, dR, 0.022, 32, 1, false).rotateZ(-Math.PI / 2).translate(w * 0.2, 0, 0);
  disc.deleteAttribute('uv');
  // Sattel greift oben hinten über den Scheibenrand
  const caliper = roundedBox(0.075, dR * 0.3, dR * 0.7).translate(w * 0.24, dR * 0.78, -dR * 0.36);
  caliper.rotateX(0);
  {
    // leicht auf den Scheibenrand biegen
    const p = caliper.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i) + dR * 0.36;
      p.setY(i, p.getY(i) - z * z * 0.9);
    }
    caliper.computeVertexNormals();
  }

  g = { tire, rim: starSoft, barrel, disc, caliper };
  wheelCache.set(key, g);
  return g;
}

const lowCache = new Map<string, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry }>();
/** Einfaches Rad für weit entfernte Autos (wenige Dreiecke) */
export function wheelLowGeometry(R: number, width: number) {
  const key = `${R.toFixed(3)}|${width.toFixed(3)}`;
  let g = lowCache.get(key);
  if (g) return g;
  const w = width / 2, rr = R * 0.68;
  const prof = [new THREE.Vector2(rr, -w * 0.85), new THREE.Vector2(R * 0.96, -w * 0.9), new THREE.Vector2(R, -w * 0.6),
    new THREE.Vector2(R, w * 0.6), new THREE.Vector2(R * 0.96, w * 0.9), new THREE.Vector2(rr, w * 0.85)];
  const tire = new THREE.LatheGeometry(prof, 16).rotateZ(-Math.PI / 2);
  tire.deleteAttribute('uv');
  const rim = new THREE.CylinderGeometry(rr, rr, w * 1.6, 14).rotateZ(-Math.PI / 2);
  rim.deleteAttribute('uv');
  g = { tire, rim };
  lowCache.set(key, g);
  return g;
}

// ---------------------------------------------------------------- Innenraum

export interface CabinBox {
  /** Fenster-Bereich in Fahrzeugkoordinaten */
  min: THREE.Vector3;
  max: THREE.Vector3;
}

/** Sitzplätze im Fahrzeugraum: Becken-Höhe, Dach, Querabstand, vordere/hintere Reihe */
export interface SeatLayout { sx: number; hipY: number; roofY: number; fz: number; rz: number }

type Interior = { seats: THREE.BufferGeometry; inserts: THREE.BufferGeometry; dash: THREE.BufferGeometry; screens: THREE.BufferGeometry; driver: THREE.BufferGeometry; layout: SeatLayout };
const interiorCache = new Map<string, Interior>();

const noUv = (q: THREE.BufferGeometry) => { const n = q.index ? q.toNonIndexed() : q; n.deleteAttribute('uv'); return n; };
const withUv = (q: THREE.BufferGeometry) => (q.index ? q.toNonIndexed() : q);

/** Sitz mit Seitenwangen und Kopfstütze; Mittelbahnen (abgesteppt) getrennt zurück */
function sculptedSeat(x: number, z: number, wide: number, floor: number, head: boolean) {
  const shell: THREE.BufferGeometry[] = [], insert: THREE.BufferGeometry[] = [];
  const cw = wide * 0.58, bw = wide * 0.22;
  // Sitzfläche: Mittelbahn etwas tiefer, Wangen seitlich hochgezogen
  insert.push(roundedBox(cw, 0.1, 0.44).translate(x, floor + 0.2, z + 0.01));
  for (const s of [1, -1]) shell.push(roundedBox(bw, 0.15, 0.46).rotateZ(-s * 0.18).translate(x + s * (cw / 2 + bw * 0.4), floor + 0.22, z));
  // Lehne: Mittelbahn + Wangen, leicht nach hinten geneigt
  const back = (g: THREE.BufferGeometry) => g.rotateX(-0.22).translate(0, floor + 0.52, z - 0.26);
  insert.push(back(roundedBox(cw, 0.54, 0.09).translate(x, 0, 0.015)));
  for (const s of [1, -1]) shell.push(back(roundedBox(bw, 0.56, 0.15).rotateY(s * 0.25).translate(x + s * (cw / 2 + bw * 0.38), 0, 0.02)));
  shell.push(back(roundedBox(wide * 0.98, 0.58, 0.06).translate(x, 0, -0.05)));
  if (head) {
    shell.push(roundedBox(0.25, 0.15, 0.09).translate(x, floor + 0.86, z - 0.34));
    for (const s of [1, -1]) shell.push(new THREE.CylinderGeometry(0.006, 0.006, 0.08, 6).translate(x + s * 0.06, floor + 0.78, z - 0.335));
  }
  return { shell, insert };
}

/** Sitze, Armaturenbrett mit Lenkrad, Instrumente, Fahrer-Silhouette (Fahrer sitzt links = +x) */
export function interiorGeometry(key: string, c: CabinBox): Interior {
  let g = interiorCache.get(key);
  if (g) return g;
  const L = c.max.z - c.min.z;
  const W = c.max.x - c.min.x;
  // in Normmaßen bauen (Boden 0, Brüstung 0.42, Kopf oben ≈0.98), danach auf die Kabinenhöhe stauchen
  const belt = 0.42;
  const floor = 0;
  const floorY = c.min.y + 0.04 - 0.42;
  const sy = Math.min(1, (c.max.y - 0.06 - floorY) / 0.98);
  const fz = c.min.z + L * 0.5;
  const rz = c.min.z + L * 0.12;
  const sx = W * 0.22;
  const shell: THREE.BufferGeometry[] = [], insert: THREE.BufferGeometry[] = [];
  for (const [x, z, w, h] of [[sx, fz, 0.48, true], [-sx, fz, 0.48, true], [W * 0.2, rz, 0.42, true], [-W * 0.2, rz, 0.42, true], [0, rz, 0.3, false]] as [number, number, number, boolean][]) {
    const st = sculptedSeat(x, z, w, floor, h);
    shell.push(...st.shell); insert.push(...st.insert);
  }
  // Boden/Teppich bis zum Armaturenbrett
  shell.push(new THREE.BoxGeometry(W * 0.9, 0.02, L * 0.95).translate(0, floor + 0.1, c.min.z + L * 0.45));
  const seats = mergeGeometries(shell.map(noUv))!;
  const inserts = mergeGeometries(insert.map(noUv))!;

  const dz = c.min.z + L * 0.84;
  // Lenkrad: Kranz, drei Speichen, Prallplatte; Säule
  const tilt = (q: THREE.BufferGeometry) => q.rotateX(0.35).translate(sx, belt + 0.1, dz - 0.18);
  const wheelParts = [
    new THREE.TorusGeometry(0.17, 0.019, 10, 40),
    new THREE.CylinderGeometry(0.055, 0.06, 0.04, 20).rotateX(Math.PI / 2),
    new THREE.BoxGeometry(0.13, 0.03, 0.018).translate(0.08, 0, 0),
    new THREE.BoxGeometry(0.13, 0.03, 0.018).translate(-0.08, 0, 0),
    new THREE.BoxGeometry(0.03, 0.12, 0.018).translate(0, -0.08, 0),
  ].map((q) => tilt(q));
  const vents: THREE.BufferGeometry[] = [];
  for (const vx of [-W * 0.36, -0.07, 0.07, W * 0.36]) {
    vents.push(roundedBox(0.1, 0.05, 0.02).translate(vx, belt + 0.02, dz - 0.175));
    for (let k = 0; k < 3; k++) vents.push(new THREE.BoxGeometry(0.09, 0.004, 0.012).translate(vx, belt + 0.005 + k * 0.015, dz - 0.188));
  }
  const dash = mergeGeometries([
    roundedBox(W * 0.92, 0.2, 0.34).translate(0, belt - 0.02, dz),
    // Abdeckung unter der Frontscheibe: schließt den Innenraum, damit man nicht
    // durch die (einseitige) Karosserie hindurch die Scheinwerfer/Rücklichter sieht
    new THREE.BoxGeometry(W * 0.96, 0.05, 1.0).translate(0, belt - 0.1, dz + 0.5),
    new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8).rotateX(Math.PI / 2 - 0.35).translate(sx, belt + 0.04, dz - 0.08),
    ...wheelParts,
    // Hutze über den Instrumenten
    roundedBox(0.36, 0.06, 0.14).translate(sx, belt + 0.12, dz - 0.1),
    // Mittelkonsole mit Schalthebel
    roundedBox(0.2, 0.22, L * 0.42).translate(0, floor + 0.2, fz + 0.05),
    new THREE.CylinderGeometry(0.008, 0.01, 0.1, 8).rotateX(-0.25).translate(0, floor + 0.36, fz + 0.18),
    new THREE.SphereGeometry(0.025, 12, 8).scale(1, 1.15, 1).translate(0, floor + 0.415, fz + 0.165),
    ...vents,
    // Innenspiegel mit Fuß
    roundedBox(0.24, 0.065, 0.025).translate(0, 0.98 - 0.13, dz - 0.02),
    new THREE.CylinderGeometry(0.008, 0.008, 0.06, 6).translate(0, 0.98 - 0.08, dz),
  ].map(noUv))!;
  // Kombiinstrument (zwei Rundinstrumente + Anzeige) und Mittelbildschirm – leuchten selbst
  const cluster = new THREE.PlaneGeometry(0.3, 0.1);
  cluster.rotateX(-0.12).rotateY(Math.PI).translate(sx, belt + 0.085, dz - 0.155);
  const screen = new THREE.PlaneGeometry(0.2, 0.12);
  // UVs: Instrumente oben, Bildschirm unten in der Textur
  const remap = (q: THREE.BufferGeometry, v0: number, v1: number) => {
    const uv = q.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * (v1 - v0));
    return q;
  };
  remap(cluster, 0.5, 1);
  remap(screen, 0, 0.5);
  screen.rotateX(-0.35).rotateY(Math.PI).translate(0, belt + 0.06, dz - 0.18);
  const screens = mergeGeometries([withUv(cluster), withUv(screen)])!;
  // Fahrer: Kopf, Schultern, Arme Richtung Lenkrad (nur Silhouette hinter Glas)
  const head = new THREE.SphereGeometry(0.1, 10, 8).scale(0.9, 1.1, 1).translate(sx, floor + 0.86, fz - 0.16);
  const torso = roundedBox(0.38, 0.5, 0.22).translate(sx, floor + 0.58, fz - 0.15);
  const armL = roundedBox(0.08, 0.08, 0.42).rotateX(0.5).translate(sx + 0.15, floor + 0.6, fz + 0.08);
  const armR = roundedBox(0.08, 0.08, 0.42).rotateX(0.5).translate(sx - 0.15, floor + 0.6, fz + 0.08);
  const driver = mergeGeometries([head, torso, armL, armR].map(noUv))!;
  for (const q of [seats, inserts, dash, screens, driver]) q.scale(1, sy, 1).translate(0, floorY, 0);
  // Becken knapp über dem Sitzpolster (Polster oben bei 0.26 in Normmaßen), etwas vor der Lehne
  const layout: SeatLayout = { sx, hipY: floorY + 0.34 * sy, roofY: c.max.y - 0.04, fz: fz - 0.06, rz: rz + 0.1 };
  g = { seats, inserts, dash, screens, driver, layout };
  interiorCache.set(key, g);
  return g;
}

let dashTex: THREE.CanvasTexture | null = null;
/** Leuchtende Anzeigen: oben Kombiinstrument (Drehzahl, Tacho, Mitte digital), unten Navi-Bildschirm */
export function dashTexture(): THREE.CanvasTexture {
  if (dashTex) return dashTex;
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 340;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, 512, 340);
  // Kombiinstrument (obere Hälfte: 512 x 170 ≙ 0.3 x 0.1 m)
  const dial = (cx: number, max: number, red: number) => {
    const cy = 92, r = 68;
    g.strokeStyle = '#2a8cff'; g.lineWidth = 3;
    g.beginPath(); g.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25); g.stroke();
    for (let i = 0; i <= max; i++) {
      const a = Math.PI * 0.75 + (i / max) * Math.PI * 1.5;
      g.strokeStyle = i >= red ? '#ff3b30' : '#e8f1ff'; g.lineWidth = i % 2 ? 1.5 : 3;
      g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 4), cy + Math.sin(a) * (r - 4)); g.lineTo(cx + Math.cos(a) * (r - (i % 2 ? 10 : 16)), cy + Math.sin(a) * (r - (i % 2 ? 10 : 16))); g.stroke();
    }
    const a = Math.PI * 0.9;
    g.strokeStyle = '#ff5a1f'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * (r - 12), cy + Math.sin(a) * (r - 12)); g.stroke();
    g.fillStyle = '#1b2430'; g.beginPath(); g.arc(cx, cy, 9, 0, Math.PI * 2); g.fill();
  };
  dial(96, 16, 13);
  dial(416, 26, 99);
  g.fillStyle = '#e8f1ff'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center';
  g.fillText('0', 256, 92);
  g.font = '15px sans-serif'; g.fillStyle = '#7fb6ff';
  g.fillText('km/h', 256, 114);
  g.fillText('D   21°C', 256, 150);
  // Bildschirm (untere Hälfte): Karte mit Straßen und Route
  g.fillStyle = '#0d1a24'; g.fillRect(0, 170, 512, 170);
  g.strokeStyle = '#2b4456'; g.lineWidth = 6;
  for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(i * 80 - 20, 170); g.lineTo(i * 80 + 40, 340); g.stroke(); }
  for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0, 190 + i * 45); g.lineTo(512, 205 + i * 40); g.stroke(); }
  g.strokeStyle = '#2fd6ff'; g.lineWidth = 7;
  g.beginPath(); g.moveTo(80, 330); g.lineTo(150, 255); g.lineTo(330, 270); g.lineTo(420, 190); g.stroke();
  g.fillStyle = '#ff3d8b'; g.beginPath(); g.arc(420, 190, 9, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(5,8,12,0.75)'; g.fillRect(0, 170, 512, 30);
  g.fillStyle = '#e8f1ff'; g.font = 'bold 18px sans-serif'; g.textAlign = 'left';
  g.fillText('Ocean Drive  ·  1,2 km', 14, 192);
  dashTex = new THREE.CanvasTexture(cv);
  dashTex.colorSpace = THREE.SRGBColorSpace;
  dashTex.anisotropy = 4;
  return dashTex;
}

function roundedBox(x: number, y: number, z: number): THREE.BufferGeometry {
  // leicht gerundeter Quader über eine Kugel-Verformung (wenige Dreiecke)
  const g = new THREE.BoxGeometry(x, y, z, 2, 2, 2);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const r = Math.min(x, y, z) * 0.3;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const cx = Math.max(-x / 2 + r, Math.min(x / 2 - r, v.x));
    const cy = Math.max(-y / 2 + r, Math.min(y / 2 - r, v.y));
    const cz = Math.max(-z / 2 + r, Math.min(z / 2 - r, v.z));
    const d = new THREE.Vector3(v.x - cx, v.y - cy, v.z - cz);
    if (d.lengthSq() > 1e-9) d.setLength(r);
    p.setXYZ(i, cx + d.x, cy + d.y, cz + d.z);
  }
  g.deleteAttribute('uv');
  const out = g.toNonIndexed();
  out.computeVertexNormals();
  g.dispose();
  return out;
}

// ---------------------------------------------------------------- Bodenschatten

let shadowTex: THREE.CanvasTexture | null = null;
/** Weicher, rechteckiger Kontaktschatten (wirkt auch ohne Schattenberechnung „aufgesetzt“) */
export function contactShadowTexture(): THREE.CanvasTexture {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = 64; c.height = 128;
  const x = c.getContext('2d')!;
  const img = x.createImageData(64, 128);
  for (let j = 0; j < 128; j++) {
    for (let i = 0; i < 64; i++) {
      const u = Math.abs(i / 63 - 0.5) * 2, v = Math.abs(j / 127 - 0.5) * 2;
      // Superellipse mit weichem Rand
      const d = Math.pow(Math.pow(u, 4) + Math.pow(v, 6), 1 / 4);
      const a = Math.max(0, Math.min(1, (1 - d) / 0.45));
      img.data[(j * 64 + i) * 4 + 3] = Math.round(a * a * 255);
    }
  }
  x.putImageData(img, 0, 0);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}
