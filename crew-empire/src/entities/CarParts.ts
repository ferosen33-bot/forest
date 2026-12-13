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
    for (let i = 0; i < p.count; i++) tsw[i] = (Math.hypot(p.getY(i), p.getZ(i)) - r0) / (r1 - r0);
    tire.setAttribute('tsw', new THREE.BufferAttribute(tsw, 1));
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

const interiorCache = new Map<string, { seats: THREE.BufferGeometry; dash: THREE.BufferGeometry; driver: THREE.BufferGeometry; layout: SeatLayout }>();

/** Sitze, Armaturenbrett mit Lenkrad, Fahrer-Silhouette (Fahrer sitzt links = +x) */
export function interiorGeometry(key: string, c: CabinBox) {
  let g = interiorCache.get(key);
  if (g) return g;
  const L = c.max.z - c.min.z;
  const W = c.max.x - c.min.x;
  // in Normmaßen bauen (Boden 0, Brüstung 0.42, Kopf oben ≈0.98), danach auf die Kabinenhöhe stauchen
  const belt = 0.42;
  const floor = 0;
  const floorY = c.min.y + 0.04 - 0.42;
  const sy = Math.min(1, (c.max.y - 0.06 - floorY) / 0.98);
  const seat = (x: number, z: number, wide: number) => {
    const base = roundedBox(wide, 0.12, 0.46).translate(x, floor + 0.2, z);
    const back = roundedBox(wide * 0.94, 0.56, 0.12).rotateX(-0.22).translate(x, floor + 0.5, z - 0.26);
    return [base, back];
  };
  const fz = c.min.z + L * 0.5;
  const rz = c.min.z + L * 0.12;
  const sx = W * 0.22;
  const seats = mergeGeometries([
    ...seat(sx, fz, 0.46), ...seat(-sx, fz, 0.46),
    ...seat(0, rz, Math.min(1.2, W * 0.8)),
    // Kopfstützen
    roundedBox(0.24, 0.14, 0.08).translate(sx, floor + 0.84, fz - 0.33),
    roundedBox(0.24, 0.14, 0.08).translate(-sx, floor + 0.84, fz - 0.33),
    // Boden/Teppich bis zum Armaturenbrett
    new THREE.BoxGeometry(W * 0.9, 0.02, L * 0.95).translate(0, floor + 0.1, c.min.z + L * 0.45).toNonIndexed(),
  ].map((q) => { q.deleteAttribute('uv'); return q; }))!;
  const dz = c.min.z + L * 0.84;
  const wheel = new THREE.TorusGeometry(0.16, 0.018, 6, 20).rotateX(0.35).translate(sx, belt + 0.1, dz - 0.18).toNonIndexed();
  wheel.deleteAttribute('uv');
  const dash = mergeGeometries([
    roundedBox(W * 0.92, 0.2, 0.34).translate(0, belt - 0.02, dz),
    // Abdeckung unter der Frontscheibe: schließt den Innenraum, damit man nicht
    // durch die (einseitige) Karosserie hindurch die Scheinwerfer/Rücklichter sieht
    new THREE.BoxGeometry(W * 0.96, 0.05, 1.0).translate(0, belt - 0.1, dz + 0.5).toNonIndexed(),

    new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6).rotateX(Math.PI / 2 - 0.35).translate(sx, belt + 0.04, dz - 0.08).toNonIndexed(),
    wheel,
    // Mittelkonsole
    roundedBox(0.2, 0.22, L * 0.42).translate(0, floor + 0.2, fz + 0.05),
  ].map((q) => { q.deleteAttribute('uv'); return q; }))!;
  // Fahrer: Kopf, Schultern, Arme Richtung Lenkrad (nur Silhouette hinter Glas)
  const head = new THREE.SphereGeometry(0.1, 10, 8).scale(0.9, 1.1, 1).translate(sx, floor + 0.86, fz - 0.16).toNonIndexed();
  const torso = roundedBox(0.38, 0.5, 0.22).translate(sx, floor + 0.58, fz - 0.15);
  const armL = roundedBox(0.08, 0.08, 0.42).rotateX(0.5).translate(sx + 0.15, floor + 0.6, fz + 0.08);
  const armR = roundedBox(0.08, 0.08, 0.42).rotateX(0.5).translate(sx - 0.15, floor + 0.6, fz + 0.08);
  const driver = mergeGeometries([head, torso, armL, armR].map((q) => { q.deleteAttribute('uv'); return q; }))!;
  for (const q of [seats, dash, driver]) q.scale(1, sy, 1).translate(0, floorY, 0);
  // Becken knapp über dem Sitzpolster (Polster oben bei 0.26 in Normmaßen), etwas vor der Lehne
  const layout: SeatLayout = { sx, hipY: floorY + 0.34 * sy, roofY: c.max.y - 0.04, fz: fz - 0.06, rz: rz + 0.1 };
  g = { seats, dash, driver, layout };
  interiorCache.set(key, g);
  return g;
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
