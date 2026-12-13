// Modellierte Sonnenbrille: zwei gewölbte Gläser mit spiegelnder, leicht schillernder Beschichtung,
// glänzender Kunststoffrahmen mit abgerundeten Kanten, Nasensteg, Scharniere und Bügel bis zu den Ohren.
// Alles im Figurenraum (+z vorne, y oben) aus Kopfbox und Augenposition berechnet.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface GlassesGeometry {
  frame: THREE.BufferGeometry;
  lens: THREE.BufferGeometry;
}

const cache = new Map<string, GlassesGeometry>();

/** Umriss eines Glases (Wayfarer-artig: oben breiter, unten weich gerundet), Mitte im Ursprung */
function lensOutline(w: number, h: number, scale = 1, outer = false): THREE.Shape {
  const W = (w / 2) * scale, H = (h / 2) * scale;
  const s = new THREE.Shape();
  const r = H * 0.55;
  // oben gerade Kante, außen leicht hochgezogen; unten zur Nase hin schmaler
  s.moveTo(-W + r * 0.4, H);
  s.lineTo(W - r * 0.5, H * 1.04);
  s.quadraticCurveTo(W, H * 1.04, W * 1.01, H * 0.4);
  s.quadraticCurveTo(W * 0.98, -H * 0.9, W * 0.55, -H);
  s.lineTo(-W * 0.45, -H * 0.94);
  s.quadraticCurveTo(-W * 0.98, -H * 0.88, -W, H * 0.1);
  s.quadraticCurveTo(-W * 1.0, H * 0.96, -W + r * 0.4, H);
  if (outer) s.closePath();
  return s;
}

/** Gläser-Front um den Kopf wölben (Zylinder um die y-Achse) */
function bend(g: THREE.BufferGeometry, zFront: number, radius: number): void {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    const a = x / radius;
    p.setXYZ(i, Math.sin(a) * (radius + z), p.getY(i), zFront - radius + Math.cos(a) * (radius + z));
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
}

function flip(g: THREE.BufferGeometry): THREE.BufferGeometry {
  // an x spiegeln und Dreiecke umdrehen, damit die Normalen nach außen zeigen
  g.scale(-1, 1, 1);
  const idx = g.index;
  if (idx) for (let i = 0; i < idx.count; i += 3) { const a = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, a); }
  else {
    const p = g.attributes.position;
    for (const name of Object.keys(g.attributes)) {
      const at = g.attributes[name];
      for (let i = 0; i < p.count; i += 3) for (let c = 0; c < at.itemSize; c++) {
        const t = at.getComponent(i + 1, c); at.setComponent(i + 1, c, at.getComponent(i + 2, c)); at.setComponent(i + 2, c, t);
      }
    }
  }
  g.computeVertexNormals();
  return g;
}

const plain = (g: THREE.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
  if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2));
  return n;
};

/**
 * @param key   Cache-Schlüssel (pro Körpertyp)
 * @param head  Kopfbox im Figurenraum
 * @param eyes  Mitte der Augäpfel
 */
export function sunglassesGeometry(key: string, head: THREE.Box3, eyes: THREE.Vector3): GlassesGeometry {
  const hit = cache.get(key);
  if (hit) return hit;
  const hs = head.getSize(new THREE.Vector3());
  const hc = head.getCenter(new THREE.Vector3());
  const lw = hs.x * 0.36, lh = hs.y * 0.17;
  const sep = hs.x * 0.215; // Abstand Glasmitte – Nasenmitte
  const zf = eyes.z + 0.03;
  const radius = hs.x * 0.62;
  const y = eyes.y + lh * 0.08;
  const frames: THREE.BufferGeometry[] = [];
  const lenses: THREE.BufferGeometry[] = [];

  for (const side of [1, -1]) {
    // Glas: leicht dick, an den Kanten weich
    const lens = new THREE.ExtrudeGeometry(lensOutline(lw, lh), { depth: 0.0016, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0006, bevelSegments: 2, curveSegments: 10 });
    lens.translate(sep, y, -0.0008);
    // Rahmen: Außenkontur minus Glas, mit gerundeter Fase
    const outer = lensOutline(lw, lh, 1.14, true);
    outer.holes.push(new THREE.Path(lensOutline(lw, lh, 0.97).getPoints(24)));
    const frame = new THREE.ExtrudeGeometry(outer, { depth: 0.0035, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.001, bevelSegments: 3, curveSegments: 12 });
    frame.translate(sep, y, -0.0022);
    for (const g of [lens, frame]) {
      if (side < 0) flip(g);
      bend(g, zf, radius);
    }
    lenses.push(lens);
    frames.push(frame);

    // Scharnier + Bügel: von der Außenkante nach hinten bis über die Ohren, leicht abfallend
    const ox = (sep + lw * 0.57) * side;
    const a = ox / radius;
    const hx = Math.sin(a) * radius, hz = zf - radius + Math.cos(a) * radius;
    const hingeY = y + lh * 0.32;
    const sideX = Math.max(Math.abs(hx), hs.x * 0.53) * side;
    const pts = [
      new THREE.Vector3(hx, hingeY, hz - 0.002),
      new THREE.Vector3(sideX, hingeY - 0.002, hz - 0.03),
      new THREE.Vector3(sideX * 1.01, hingeY - 0.006, hc.z - hs.z * 0.12),
      new THREE.Vector3(sideX * 0.96, hingeY - 0.03, hc.z - hs.z * 0.26),
    ];
    const curve = new THREE.CatmullRomCurve3(pts);
    frames.push(new THREE.TubeGeometry(curve, 20, 0.0028, 6, false));
    const hinge = new THREE.BoxGeometry(0.006, 0.009, 0.01).translate(hx * 1.01, hingeY, hz - 0.004);
    frames.push(hinge);
  }
  // Nasensteg (Bogen zwischen den Gläsern) und Nasenpads
  const bx = sep - lw * 0.5;
  const bridge = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(-bx, y + lh * 0.28, zf), new THREE.Vector3(0, y + lh * 0.48, zf + 0.004), new THREE.Vector3(bx, y + lh * 0.28, zf),
  ), 10, 0.0022, 6, false);
  frames.push(bridge);
  for (const s of [1, -1]) frames.push(new THREE.SphereGeometry(0.0035, 8, 6).scale(0.6, 1.2, 1).translate(s * bx * 0.75, y - lh * 0.05, zf - 0.008));

  const g: GlassesGeometry = {
    frame: mergeGeometries(frames.map(plain))!,
    lens: mergeGeometries(lenses.map(plain))!,
  };
  g.frame.computeVertexNormals();
  g.lens.computeVertexNormals();
  cache.set(key, g);
  return g;
}

let mats: { frame: THREE.MeshPhysicalMaterial; lens: THREE.MeshPhysicalMaterial } | null = null;
/** Glänzender schwarzer Kunststoff und verspiegelte, leicht schillernde Gläser */
export function sunglassesMaterials(): { frame: THREE.MeshPhysicalMaterial; lens: THREE.MeshPhysicalMaterial } {
  if (!mats) {
    mats = {
      frame: new THREE.MeshPhysicalMaterial({ color: '#0b0b0d', roughness: 0.28, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 }),
      lens: new THREE.MeshPhysicalMaterial({
        color: '#14100c', roughness: 0.05, metalness: 0.35, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.2,
        iridescence: 0.55, iridescenceIOR: 1.7, iridescenceThicknessRange: [180, 520],
      }),
    };
  }
  return mats;
}
