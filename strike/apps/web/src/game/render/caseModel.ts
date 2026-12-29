import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CASES, type CaseId } from '@strike/shared';
import { loadPaint, paintGun } from './paints';

/**
 * Kiste mit Ringschloss: Wanne, Deckel, Beschläge, Leuchtleiste. Eigene Formen, die Flächen tragen Lacke aus
 * tools/skins/paint.py. Ursprung = Boden der Kiste, Vorderseite nach +Z, Breite 1,16 m.
 */
export interface CaseModel {
  root: THREE.Group;
  /** Dreht sich um die hintere Kante: 0 = zu, −1,9 = offen */
  lid: THREE.Group;
  /** Drei Ringe des Schlosses, drehen sich um Z */
  rings: THREE.Mesh[];
  latches: THREE.Mesh[];
  /** Farbe und Stärke der Leuchtleiste */
  light(color: THREE.ColorRepresentation, k: number): void;
  dispose(): void;
}

const LOOK: Record<CaseId, { shell: string | null; color: number; rough: number; metal: number; inlay: string; trim: number; trimRough: number }> = {
  harbor: { shell: 'walnut', color: 0x8a8a8a, rough: 0.5, metal: 0, inlay: 'seigaiha', trim: 0xb98a45, trimRough: 0.3 },
  night: { shell: 'twill', color: 0x8a8a8a, rough: 0.4, metal: 0.2, inlay: 'graffiti', trim: 0x9a9fb4, trimRough: 0.3 },
  gallery: { shell: 'dragon', color: 0x8a8a8a, rough: 0.3, metal: 0.4, inlay: 'wave', trim: 0xd9ab4a, trimRough: 0.22 },
  storm: { shell: 'forged', color: 0x8a8a8a, rough: 0.3, metal: 0.4, inlay: 'lightning', trim: 0x8fb4c8, trimRough: 0.2 },
  quarantine: { shell: null, color: 0x3d4a3c, rough: 0.62, metal: 0.1, inlay: 'hazard', trim: 0x9aa3a0, trimRough: 0.38 },
};

const W = 1.16,
  D = 0.62,
  BASE = 0.27,
  LID = 0.17;

const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.012) => new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)).translate(x, y, z);
const tube = (r: number, l: number, x: number, y: number, z: number, along: 'x' | 'y' | 'z', seg = 20) => {
  const g = new THREE.CylinderGeometry(r, r, l, seg);
  if (along === 'x') g.rotateZ(Math.PI / 2);
  if (along === 'z') g.rotateX(Math.PI / 2);
  return g.translate(x, y, z);
};
const join = (...g: THREE.BufferGeometry[]) => mergeGeometries(g.map((x) => (x.index ? x.toNonIndexed() : x)))!;

/** Gezahnter Ring, Achse Z */
function cog(r0: number, r1: number, teeth: number, depth: number, cut: number) {
  const s = new THREE.Shape();
  const n = teeth * 4;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2 + (i % 4 < 2 ? 0.02 : -0.02),
      r = i % 4 < 2 ? r1 : r1 - cut;
    if (i) s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const h = new THREE.Path();
  h.absarc(0, 0, r0, 0, Math.PI * 2, true);
  s.holes.push(h);
  return new THREE.ExtrudeGeometry(s, { depth, curveSegments: 48, bevelEnabled: true, bevelSize: 0.0025, bevelThickness: 0.0025, bevelSegments: 2 });
}

/** Aufschrift als durchsichtige Schablone */
function stencil(name: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.font = '700 104px "Chakra Petch", sans-serif';
  g.textBaseline = 'middle';
  g.fillText(name.toUpperCase(), 118, 78);
  g.font = '700 34px "Chakra Petch", sans-serif';
  g.fillText('SIGNAL BAY  //  NUR DURCH SPIELEN', 120, 160);
  // Zeichen der Marke: zwei Balken
  for (const x of [10, 52]) {
    g.beginPath();
    g.moveTo(x, 168);
    g.lineTo(x + 34, 24);
    g.lineTo(x + 60, 24);
    g.lineTo(x + 26, 168);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Lacke einer Kiste vorab laden, damit sie nicht nackt erscheint */
export const loadCase = (id: CaseId, full = true) => Promise.all([LOOK[id].shell, LOOK[id].inlay].map((p) => p && loadPaint(p, full)));

export function buildCase(id: CaseId, full = true): CaseModel {
  const look = LOOK[id];
  const def = CASES.find((c) => c.id === id)!;
  const trash: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);
  const mat = (o: THREE.MeshStandardMaterialParameters, paint?: string | null, unit = 0.75) => {
    const m = own(new THREE.MeshStandardMaterial(o));
    if (paint) paintGun(m, paint, unit, 0.18, full);
    return m;
  };
  const shell = mat({ color: look.color, roughness: look.rough, metalness: look.metal }, look.shell);
  const inlay = mat({ color: 0x8a8a8a, roughness: 0.4 }, look.inlay, 0.85);
  const trim = mat({ color: look.trim, roughness: look.trimRough, metalness: 1 });
  const dark = mat({ color: 0x15171b, roughness: 0.55, metalness: 0.5 });
  const steel = mat({ color: 0xaeb4bc, roughness: 0.24, metalness: 1 });
  const lamp = own(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const glowIn = own(new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false }));

  const root = new THREE.Group();
  const lid = new THREE.Group();
  lid.position.set(0, BASE + 0.02, -D / 2);
  root.add(lid);
  const put = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(own(g), m);
    mesh.position.set(0, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  };

  // Wanne: vier Wände und Boden, damit sie offen wirklich hohl ist
  const t = 0.035;
  put(root, join(box(W, BASE, t, 0, BASE / 2 + 0.02, D / 2 - t / 2, 0.016), box(W, BASE, t, 0, BASE / 2 + 0.02, -D / 2 + t / 2, 0.016), box(t, BASE, D, W / 2 - t / 2, BASE / 2 + 0.02, 0, 0.016), box(t, BASE, D, -W / 2 + t / 2, BASE / 2 + 0.02, 0, 0.016)), shell);
  put(root, box(W - 0.04, 0.03, D - 0.04, 0, 0.05, 0), dark);
  put(root, new THREE.PlaneGeometry(W - 0.09, D - 0.09).rotateX(-Math.PI / 2).translate(0, 0.075, 0), glowIn).castShadow = false;
  // Deckel mit gewölbter Oberseite und eingelassenem Feld
  put(lid, join(box(W, LID, D, 0, LID / 2 + 0.012, D / 2, 0.03), box(W - 0.14, 0.03, D - 0.14, 0, LID + 0.018, D / 2, 0.012)), shell);
  put(lid, box(W - 0.44, 0.012, D - 0.2, 0, LID + 0.034, D / 2, 0.005), inlay);
  put(lid, box(W - 0.06, 0.01, D - 0.06, 0, 0.008, D / 2), dark);

  // Beschläge
  const corner = (x: number, y: number, z: number, h: number) => box(0.085, h, 0.085, x * (W / 2 - 0.034), y, z, 0.014);
  const strap = (x: number, top: boolean) => (top ? join(box(0.07, LID + 0.004, 0.016, x, LID / 2 + 0.012, D + 0.004), box(0.07, 0.016, D + 0.02, x, LID + 0.034, D / 2, 0.006)) : join(box(0.07, BASE + 0.004, 0.016, x, BASE / 2 + 0.02, D / 2 + 0.004), box(0.07, BASE + 0.004, 0.016, x, BASE / 2 + 0.02, -D / 2 - 0.004)));
  const S = W / 2 - 0.2;
  put(root, join(...[-1, 1].flatMap((x) => [corner(x, 0.07, D / 2 - 0.034, 0.12), corner(x, 0.07, -D / 2 + 0.034, 0.12)]), strap(-S, false), strap(S, false), box(W + 0.012, 0.018, 0.014, 0, BASE + 0.012, D / 2 + 0.002, 0.004)), trim);
  put(lid, join(...[-1, 1].flatMap((x) => [corner(x, LID - 0.03, D - 0.034, 0.12), corner(x, LID - 0.03, 0.034, 0.12)]), strap(-S, true), strap(S, true)), trim);
  // Nieten und Scharniere
  const rivets: THREE.BufferGeometry[] = [];
  for (const x of [-S, S]) for (const y of [0.05, 0.13, 0.21]) rivets.push(new THREE.SphereGeometry(0.0075, 10, 6).scale(1, 1, 0.55).translate(x - 0.022, y + 0.01, D / 2 + 0.013), new THREE.SphereGeometry(0.0075, 10, 6).scale(1, 1, 0.55).translate(x + 0.022, y + 0.01, D / 2 + 0.013));
  for (const x of [-S, 0, S]) rivets.push(tube(0.016, 0.13, x, BASE + 0.025, -D / 2 - 0.012, 'x'));
  put(root, join(...rivets), steel);
  // Griffe an den Seiten, Füße
  const grip = new THREE.TorusGeometry(0.075, 0.011, 12, 28, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2);
  put(root, join(...[-1, 1].flatMap((s) => [grip.clone().translate(s * (W / 2 + 0.014), 0.2, 0), box(0.02, 0.035, 0.05, s * (W / 2 + 0.008), 0.2, 0.075, 0.006), box(0.02, 0.035, 0.05, s * (W / 2 + 0.008), 0.2, -0.075, 0.006)]), ...[-1, 1].flatMap((x) => [-1, 1].map((z) => box(0.1, 0.024, 0.08, x * (W / 2 - 0.1), 0.012, z * (D / 2 - 0.08), 0.008)))), dark);
  // Leuchtleiste rundum in der Fuge
  put(root, join(box(W - 0.02, 0.008, 0.01, 0, BASE + 0.0265, D / 2 - 0.001, 0.003), box(0.01, 0.008, D - 0.04, W / 2 - 0.001, BASE + 0.0265, 0, 0.003), box(0.01, 0.008, D - 0.04, -W / 2 + 0.001, BASE + 0.0265, 0, 0.003)), lamp).castShadow = false;

  // Ringschloss vorn: Platte, drei gezahnte Ringe, Kern
  const LY = BASE - 0.02,
    LZ = D / 2 + 0.006;
  put(root, new THREE.CylinderGeometry(0.128, 0.132, 0.022, 48).rotateX(Math.PI / 2), dark, LY, LZ);
  const rings = [cog(0.098, 0.118, 24, 0.014, 0.006), cog(0.07, 0.094, 12, 0.02, 0.007), cog(0.041, 0.066, 8, 0.026, 0.008)].map((g, i) => put(root, g, i === 1 ? trim : steel, LY, LZ + 0.01));
  // Kerben, an denen man die Stellung sieht
  rings.forEach((r, i) => {
    const m = new THREE.Mesh(own(new THREE.BoxGeometry(0.007, 0.013, 0.003).translate(0, [0.108, 0.082, 0.0535][i], [0.0175, 0.0235, 0.0295][i])), lamp);
    r.add(m);
  });
  put(root, new THREE.CylinderGeometry(0.036, 0.036, 0.034, 6).rotateX(Math.PI / 2), dark, LY, LZ + 0.012);
  put(root, new THREE.CircleGeometry(0.02, 6).translate(0, 0, 0.0295), lamp, LY, LZ).castShadow = false;
  // Spannverschlüsse links und rechts
  const latches = [-0.27, 0.27].map((x) => {
    const m = put(root, join(box(0.075, 0.1, 0.018, 0, -0.03, 0.009, 0.006), tube(0.011, 0.085, 0, 0.022, 0.012, 'x')), trim, BASE + 0.03, D / 2 + 0.008);
    m.position.x = x;
    return m;
  });
  // Aufschrift auf dem Deckel
  const tex = own(stencil(def.name, '#f4f1e8'));
  const sign = put(lid, new THREE.PlaneGeometry(0.56, 0.105).rotateX(-Math.PI / 2).translate(0, LID + 0.0415, D / 2 + 0.08), own(new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 })));
  sign.castShadow = false;
  const plate = put(lid, new THREE.PlaneGeometry(0.62, 0.13).rotateX(-Math.PI / 2).translate(0, LID + 0.0408, D / 2 + 0.08), own(new THREE.MeshStandardMaterial({ color: 0x0c0e12, transparent: true, opacity: 0.82, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -1 })));
  plate.castShadow = false;
  sign.renderOrder = 1;

  const c = new THREE.Color();
  const light = (color: THREE.ColorRepresentation, k: number) => {
    lamp.color.copy(c.set(color)).multiplyScalar(0.35 + 1.6 * k);
    glowIn.color.copy(c).multiplyScalar(1.4 * k * k);
  };
  light(def.color, 0.5);
  return { root, lid, rings, latches, light, dispose: () => trash.forEach((x) => x.dispose()) };
}
