import * as THREE from 'three';
import { CONTROLS, type GateDef, type Vec3 } from '@strike/shared';
import { rnd } from './placeInk';

/**
 * Schwerer Vorhang aus zwei Bahnen (Dustfront). Zusammengeschoben hängen sie in engen, tiefen Falten an der Laibung,
 * zugezogen strecken sich die Falten. Wer hindurchgeht, lässt den Stoff schwingen.
 */
const U = 56,
  V = 7,
  FOLDS = 9;

let cloth: THREE.Texture | null = null;
/** Gewebter Stoff: Streifen in Rot, Ocker und Blauschwarz mit Zickzack-Borte, sichtbare Fäden */
function clothTex(): THREE.Texture {
  if (cloth) return cloth;
  const S = 512,
    cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d')!;
  const bands: [string, number][] = [['#6e2320', 74], ['#c08a3c', 10], ['#2a2a35', 26], ['#c08a3c', 6], ['#7d2a24', 90], ['#d9c39a', 8], ['#2f3a45', 40], ['#d9c39a', 8], ['#6e2320', 70], ['#c08a3c', 14], ['#4a1c1c', 60], ['#b0722c', 12], ['#2a2a35', 94]];
  let x = 0;
  for (const [col, w] of bands) {
    c.fillStyle = col;
    c.fillRect(x, 0, w, S);
    x += w;
  }
  // Zickzack im breiten Streifen und unten eine Borte
  c.strokeStyle = '#d2a45c';
  c.lineWidth = 5;
  for (const [cx, amp] of [[161, 20], [320, 12]] as const) {
    c.beginPath();
    for (let i = 0; i <= 32; i++) c.lineTo(cx + (i % 2 ? amp : -amp), i * 16);
    c.stroke();
  }
  c.fillStyle = '#2a2a35';
  c.fillRect(0, S - 46, S, 46);
  c.fillStyle = '#c9964a';
  for (let i = 0; i < 32; i++) {
    c.beginPath();
    c.moveTo(i * 16, S - 10);
    c.lineTo(i * 16 + 8, S - 36);
    c.lineTo(i * 16 + 16, S - 10);
    c.fill();
  }
  // Fäden
  const img = c.getImageData(0, 0, S, S);
  for (let i = 0; i < S * S; i++) {
    const px = i % S,
      py = (i / S) | 0;
    const k = 0.86 + 0.1 * ((px + (py >> 1)) & 1) + 0.12 * (rnd(px >> 1, py >> 3, 7) - 0.5) + 0.12 * (rnd(px >> 4, py >> 1, 9) - 0.5);
    for (let j = 0; j < 3; j++) img.data[i * 4 + j] *= k;
  }
  c.putImageData(img, 0, 0);
  cloth = new THREE.CanvasTexture(cv);
  cloth.wrapS = THREE.RepeatWrapping;
  cloth.colorSpace = THREE.SRGBColorSpace;
  cloth.anisotropy = 8;
  return cloth;
}

export class Veil {
  readonly group = new THREE.Group();
  /** 0 aufgezogen … 1 zu */
  width = 0;
  private drawn = -1;
  private stir = 0;
  private readonly geo: THREE.BufferGeometry[] = [];
  private readonly mat: THREE.MeshStandardMaterial;

  constructor(private readonly def: GateDef) {
    this.group.name = 'veil';
    this.mat = new THREE.MeshStandardMaterial({ map: clothTex(), roughness: 0.96, side: THREE.DoubleSide });
    for (let side = 0; side < 2; side++) {
      const g = new THREE.PlaneGeometry(1, 1, U, V);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 1.6 + side * 0.37);
      this.geo.push(g);
      const m = new THREE.Mesh(g, this.mat);
      m.castShadow = m.receiveShadow = true;
      m.userData.dynamic = true;
      this.group.add(m);
    }
    const mid = { x: 0, y: def.y0, z: 0 };
    if (def.axis === 'x') this.group.position.set((def.a0 + def.a1) / 2, mid.y, def.c);
    else this.group.position.set(def.c, mid.y, (def.a0 + def.a1) / 2), (this.group.rotation.y = -Math.PI / 2);
    this.shape(0);
  }

  update(t: number, dt: number, bodies: Iterable<Vec3>) {
    const { axis, c, a0, a1, y0 } = this.def;
    this.stir = Math.max(0, this.stir - dt * 0.9);
    for (const b of bodies) {
      const [s, q] = axis === 'x' ? [b.x, b.z] : [b.z, b.x];
      if (Math.abs(q - c) < 0.55 && s > a0 && s < a1 && Math.abs(b.y - y0) < 1.5 && (s < a0 + (this.width * (a1 - a0)) / 2 + 0.3 || s > a1 - (this.width * (a1 - a0)) / 2 - 0.3)) this.stir = 1;
    }
    if (this.width === this.drawn && this.stir <= 0) return;
    this.shape(t);
  }

  private shape(t: number) {
    this.drawn = this.width;
    const { a0, a1, y0, y1 } = this.def,
      half = (a1 - a0) / 2,
      h = y1 - y0 - 0.14;
    // gerafft bleibt ein Bündel an der Laibung; die Stufen der Simulation bestimmen, ab wann die Sicht zu ist
    const w = Math.max(0.26, this.width * half + (this.width > 1 - 0.5 / CONTROLS.steps ? 0.03 : 0)),
      depth = Math.min(0.13, 0.2 / (0.6 + w)),
      sway = 0.11 * this.stir * this.stir;
    this.geo.forEach((g, side) => {
      const p = g.getAttribute('position') as THREE.BufferAttribute,
        n = g.getAttribute('normal') as THREE.BufferAttribute;
      for (let j = 0, i = 0; j <= V; j++) {
        const v = j / V, // 0 oben … 1 unten
          y = h * (1 - v) + 0.03;
        for (let k = 0; k <= U; k++, i++) {
          const u = k / U,
            ph = u * FOLDS * 6.283 + 0.7 * Math.sin(v * 2.4 + side * 1.7);
          const a = depth * (0.55 + 0.45 * v);
          const z = a * Math.sin(ph) + sway * v * Math.sin(t * 6.2 + u * 3.1 + side) + 0.02 * v * Math.sin(ph * 0.31);
          p.setXYZ(i, side ? half - 0.03 - (1 - u) * w : -half + 0.03 + u * w, y, z + side * 0.012);
          const dz = (a * Math.cos(ph) * FOLDS * 6.283) / w,
            l = Math.hypot(dz, 1);
          n.setXYZ(i, -dz / l, 0, 1 / l);
        }
      }
      p.needsUpdate = n.needsUpdate = true;
      g.computeBoundingSphere();
    });
  }

  dispose() {
    for (const g of this.geo) g.dispose();
    this.mat.dispose();
  }
}
