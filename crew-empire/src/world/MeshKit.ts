// Kleine Helfer zum Zusammenbauen von Straßenmöbeln aus Grundkörpern:
// Teile einfärben (Vertex-Farben), zu einer Geometrie verschmelzen, instanziert ausgeben.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Geometrie ohne Index/UV, mit einheitlicher Vertex-Farbe (sRGB-Hex → linear) */
export function tint(g: THREE.BufferGeometry, color: string | THREE.Color): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
  const c = color instanceof THREE.Color ? color : new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Eingefärbte Teile zu einer Geometrie verschmelzen */
export function mergeTinted(parts: [THREE.BufferGeometry, string | THREE.Color][]): THREE.BufferGeometry {
  return mergeGeometries(parts.map(([g, c]) => tint(g, c)))!;
}

/** Teile ohne Farbe verschmelzen (UV wird entfernt, damit alle Attribute passen) */
export function mergePlain(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map((g) => {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo.getAttribute('uv')) geo.deleteAttribute('uv');
    return geo;
  }))!;
}

export function instanced(group: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, mats: THREE.Matrix4[], cast: boolean, receive: boolean, name = ''): THREE.InstancedMesh {
  const im = new THREE.InstancedMesh(g, m, Math.max(1, mats.length));
  im.count = mats.length;
  mats.forEach((mt, i) => im.setMatrixAt(i, mt));
  im.castShadow = cast;
  im.receiveShadow = receive;
  im.name = name;
  im.computeBoundingSphere();
  group.add(im);
  return im;
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpQ = new THREE.Quaternion();

/** Matrix: Position, Drehung um die Hochachse, optionale Skalierung */
export function placeYaw(x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), tmpQ.setFromAxisAngle(UP, yaw), new THREE.Vector3(sx, sy, sz));
}

/** Matrix für ein Teil entlang der lokalen y-Achse (Länge 1, Mitte bei 0,5), gestreckt von a nach b */
export function between(a: THREE.Vector3, b: THREE.Vector3): THREE.Matrix4 {
  const d = b.clone().sub(a);
  const len = d.length();
  return new THREE.Matrix4().compose(a, new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(len)), new THREE.Vector3(1, len, 1));
}

/** Canvas-Textur anlegen und zeichnen */
export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
