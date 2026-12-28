import * as THREE from 'three';

let hedgeMat: THREE.MeshStandardMaterial | null = null;
/** Buchs-Hecke: prozedurale Blatttextur (viele kleine Blätter in Grüntönen) mit passender Bump-Map */
export function hedgeMaterial(): THREE.MeshStandardMaterial {
  if (hedgeMat) return hedgeMat;
  const S = 256;
  const col = document.createElement('canvas');
  const bmp = document.createElement('canvas');
  col.width = col.height = bmp.width = bmp.height = S;
  const c = col.getContext('2d')!;
  const b = bmp.getContext('2d')!;
  c.fillStyle = '#1d3317';
  c.fillRect(0, 0, S, S);
  b.fillStyle = '#202020';
  b.fillRect(0, 0, S, S);
  let seed = 1234567;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < 5200; i++) {
    const x = rnd() * S,
      y = rnd() * S,
      r = 2 + rnd() * 3.2,
      a = rnd() * Math.PI;
    const l = rnd();
    const g = Math.round(58 + l * 70),
      rr = Math.round(34 + l * 42 + rnd() * 18),
      bb = Math.round(22 + l * 26);
    for (const [ox, oy] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
      c.fillStyle = `rgb(${rr},${g},${bb})`;
      c.beginPath();
      c.ellipse(x + ox, y + oy, r, r * 0.55, a, 0, Math.PI * 2);
      c.fill();
      const v = Math.round(90 + l * 165);
      b.fillStyle = `rgb(${v},${v},${v})`;
      b.beginPath();
      b.ellipse(x + ox, y + oy, r, r * 0.55, a, 0, Math.PI * 2);
      b.fill();
    }
  }
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 1);
  const bump = new THREE.CanvasTexture(bmp);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(2, 1);
  hedgeMat = new THREE.MeshStandardMaterial({ name: 'hedge', map, bumpMap: bump, bumpScale: 3, roughness: 0.85 });
  return hedgeMat;
}

/** Anteil des dunklen Kerns an der Hecke: Blätter decken den Rest */
const CORE = 0.09;

/**
 * Geschnittene Hecke aus einzelnen Blättern (echte Maße in Metern, Boden bei y = 0): dunkler Kern und darum herum rund
 * 900 kleine Blätter je Quadratmeter, je Blatt zwei geknickte Dreiecke. Ein glatter Quader mit Blattfoto sah aus wie ein
 * Bauklotz. Nichts steht mehr als 2 cm über die Maße hinaus, damit Laub keine Spieler verdeckt.
 */
export function hedgeGeometry(w: number, h: number, l: number): { core: THREE.BufferGeometry; leaves: THREE.BufferGeometry } {
  const core = new THREE.BoxGeometry(w - CORE, h - CORE / 2, l - CORE).translate(0, (h - CORE / 2) / 2, 0);
  let seed = 7;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296);
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  const n = new THREE.Vector3(),
    p = new THREE.Vector3(),
    dir = new THREE.Vector3(),
    side = new THREE.Vector3(),
    tip = new THREE.Vector3(),
    c = new THREE.Color();
  /** Fläche: Mitte, Achsen u/v (halbe Länge) und Normale */
  const face = (nx: number, ny: number, nz: number, area: number) => {
    const count = Math.round(area * 900);
    for (let i = 0; i < count; i++) {
      const u = rnd() * 2 - 1,
        v = rnd() * 2 - 1,
        deep = rnd() * 0.05;
      n.set(nx, ny, nz);
      if (ny) p.set((u * w) / 2, h - deep, (v * l) / 2);
      else if (nx) p.set(nx * (w / 2 - deep), ((v + 1) / 2) * h, (u * l) / 2);
      else p.set((u * w) / 2, ((v + 1) / 2) * h, nz * (l / 2 - deep));
      // Kanten rund schneiden
      const ex = Math.max(0, Math.abs(p.x) - w / 2 + 0.05),
        ey = Math.max(0, p.y - h + 0.05),
        ez = Math.max(0, Math.abs(p.z) - l / 2 + 0.05);
      const over = Math.hypot(ex, ey, ez) - 0.05;
      if (over > 0) {
        const k = over / (over + 0.05);
        p.x -= Math.sign(p.x) * ex * k;
        p.y -= ey * k;
        p.z -= Math.sign(p.z) * ez * k;
        n.set(n.x + (Math.sign(p.x) * ex) / 0.05, n.y + ey / 0.05, n.z + (Math.sign(p.z) * ez) / 0.05);
      }
      n.x += (rnd() - 0.5) * 1.1;
      n.y += (rnd() - 0.35) * 1.1;
      n.z += (rnd() - 0.5) * 1.1;
      n.normalize();
      dir.set(rnd() - 0.5, rnd() - 0.2, rnd() - 0.5).cross(n).normalize();
      side.crossVectors(n, dir);
      const len = 0.022 + rnd() * 0.02,
        wide = len * (0.3 + rnd() * 0.12);
      tip.copy(p).addScaledVector(dir, len).addScaledVector(n, -len * 0.25);
      const back = p.clone().addScaledVector(dir, -len);
      const mid = p.clone().addScaledVector(dir, len * 0.1);
      const a = mid.clone().addScaledVector(side, wide).addScaledVector(n, wide * 0.35),
        b = mid.clone().addScaledVector(side, -wide).addScaledVector(n, wide * 0.35);
      // tief sitzende Blätter dunkler, frische Triebe oben heller
      const t = rnd(),
        light = (1 - deep * 11) * (0.75 + 0.5 * rnd()) * (0.8 + 0.2 * (p.y / h));
      c.setRGB((0.045 + 0.075 * t) * light, (0.115 + 0.115 * t) * light, (0.018 + 0.02 * t) * light);
      const nl = n.clone().addScaledVector(side, -0.35).normalize(),
        nr = n.clone().addScaledVector(side, 0.35).normalize();
      for (const [q, m, k] of [[back, nl, 0.75], [a, nl, 1], [tip, nl, 1.2], [back, nr, 0.75], [tip, nr, 1.2], [b, nr, 1]] as const) {
        pos.push(q.x, q.y, q.z);
        nor.push(m.x, m.y, m.z);
        col.push(c.r * k, c.g * k, c.b * k);
      }
    }
  };
  face(0, 1, 0, w * l);
  for (const s of [-1, 1]) {
    face(s, 0, 0, l * h);
    face(0, 0, s, w * h);
  }
  const leaves = new THREE.BufferGeometry();
  leaves.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  leaves.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  leaves.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return { core, leaves };
}

let leafMat: THREE.MeshStandardMaterial | null = null;
/** Blätter: Farbe je Ecke, wachsig glänzend, von beiden Seiten sichtbar */
export function leafMaterial(): THREE.MeshStandardMaterial {
  if (leafMat) return leafMat;
  leafMat = new THREE.MeshStandardMaterial({ name: 'leaf', vertexColors: true, roughness: 0.55, side: THREE.DoubleSide });
  leafMat.userData.smooth = true; // zu klein für ein Oberflächenbild
  return leafMat;
}
