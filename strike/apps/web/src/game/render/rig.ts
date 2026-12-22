import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { assetUrl, track } from './assets';
import { loadGltfJson } from './weaponModels';

/**
 * Geriggte, animierte Spielfiguren: Quaternius „Universal Base Characters“ + „Universal Animation Library“
 * (CC0, siehe CREDITS.md; aufbereitet von tools/assets/prepare_characters.py).
 *
 * - Kleidung ist auf die Textur gemalt (je Team ein Look), Ausrüstung (Weste, Helm, Taschen, Knieschoner …)
 *   wird hier prozedural erzeugt und als EIN zusätzliches Skinned-Mesh an dieselben Knochen gebunden
 *   → je Figur 4 Draw Calls (Körper, Augen, Brauen, Ausrüstung) plus Waffe.
 * - Animation: Unterkörper (Laufen/Ducken/Springen) und Oberkörper (Anschlag) getrennt gemischt;
 *   Arme greifen die Waffe per Zwei-Knochen-IK, der Oberkörper folgt Blick und Neigung.
 */

export type BodyType = 'male' | 'female';
export type Look = 'raven' | 'aegis' | 'survivor' | 'zombie';

interface Anatomy {
  eye: THREE.Vector3;
  headC: THREE.Vector3;
  headR: number;
  chestY: number;
  chestFront: number;
  chestBack: number;
  chestHalfW: number;
  waistY: number;
  waistFront: number;
  waistBack: number;
  waistHalfW: number;
  shoulderY: number;
  kneeY: number;
  kneeX: number;
  kneeFront: number;
  thighY: number;
  thighX: number;
  thighHalfW: number;
  /** linker Fuß (+X im Modellraum; Modell schaut nach +Z, seine rechte Seite liegt bei −X) */
  foot: { minX: number; maxX: number; minZ: number; maxZ: number; maxY: number };
}

interface BodyAsset {
  scene: THREE.Object3D;
  anatomy: Anatomy;
  clips: Map<string, THREE.AnimationClip>;
}

const LOWER = new Set(['root', 'pelvis', 'spine_01', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r']);

let bodies: Partial<Record<BodyType, BodyAsset>> = {};
let rawClips: THREE.AnimationClip[] = [];
let restPelvisZ = 0.9167;
export let animSpeeds: Record<string, number> = { walk: 0.975, run: 5.357, crouchWalk: 0.75, zWalk: 1.05 };
let ready = false;
let loading: Promise<void> | null = null;
const readyCbs: (() => void)[] = [];

export function rigReady() {
  return ready;
}
export function onRigReady(cb: () => void) {
  if (ready) cb();
  else readyCbs.push(cb);
}

/** Lädt Körper, Animationen und Texturen (vom Ladebildschirm mitgezählt). */
export function preloadCharacters(): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  const get = (p: string) => track(loadGltfJson(loader, assetUrl(`characters/${p}`)), `characters/${p}`);
  loading = Promise.all([get('anims.gltf.json'), get('body_male.gltf.json'), get('body_female.gltf.json')])
    .then(([anims, male, female]) => {
      rawClips = anims.animations;
      const ex = (anims.parser.json as { extras?: { speeds?: Record<string, number>; restPelvis?: number[] } }).extras;
      if (ex?.speeds) animSpeeds = { ...animSpeeds, ...ex.speeds };
      if (ex?.restPelvis) restPelvisZ = ex.restPelvis[2];
      bodies = { male: prepareBody(male.scene), female: prepareBody(female.scene) };
      // Texturen vorladen (zählen für den Ladebildschirm)
      for (const b of ['male', 'female'] as BodyType[]) {
        bodyTex(`${b}_normal.jpg`, false);
        for (const l of ['raven', 'aegis', 'survivor', 'zombie'] as Look[]) bodyTex(`${b}_${l}.jpg`, true);
      }
      bodyTex('eye.jpg', true);
      ready = true;
      for (const cb of readyCbs.splice(0)) cb();
    })
    .catch((e: unknown) => {
      console.warn('Figuren konnten nicht geladen werden – nutze Ersatzfiguren', e);
    });
  return loading;
}

const texCache = new Map<string, THREE.Texture>();
const texLoader = new THREE.TextureLoader();
function bodyTex(file: string, srgb: boolean): THREE.Texture {
  let t = texCache.get(file);
  if (t) return t;
  let resolve!: () => void, reject!: (e: unknown) => void;
  void track(new Promise<void>((res, rej) => ((resolve = res), (reject = rej))), `characters/${file}`).catch(() => undefined);
  t = texLoader.load(assetUrl(`characters/${file}`), () => resolve(), undefined, (e) => reject(e));
  t.flipY = false; // glTF-UV-Konvention
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  texCache.set(file, t);
  return t;
}

function prepareBody(scene: THREE.Object3D): BodyAsset {
  scene.updateMatrixWorld(true);
  const body = scene.getObjectByName('Body') as THREE.SkinnedMesh;
  const eyes = scene.getObjectByName('Eyes') as THREE.Mesh | undefined;
  const pos = body.geometry.getAttribute('position');
  const P: THREE.Vector3[] = [];
  for (let i = 0; i < pos.count; i++) P.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(body.matrixWorld));
  const eye = new THREE.Vector3(0, 1.66, 0.07);
  if (eyes) {
    eyes.geometry.computeBoundingBox();
    eyes.geometry.boundingBox!.getCenter(eye).applyMatrix4(eyes.matrixWorld);
  }
  const slice = (y: number, band: number, xmin: number, xmax: number) => {
    let minZ = 9,
      maxZ = -9,
      minX = 9,
      maxX = -9;
    for (const p of P)
      if (Math.abs(p.y - y) < band && p.x >= xmin && p.x <= xmax) {
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
      }
    return { minZ, maxZ, minX, maxX };
  };
  const chestY = eye.y - 0.42;
  const waistY = eye.y - 0.64;
  const hs = slice(eye.y + 0.03, 0.02, -0.15, 0.15);
  const ch = slice(chestY, 0.025, -0.26, 0.26);
  const wa = slice(waistY, 0.025, -0.26, 0.26);
  const kneeY = eye.y * 0.29;
  const kn = slice(kneeY, 0.025, 0.02, 0.25);
  const thighY = eye.y * 0.45;
  const th = slice(thighY, 0.02, 0.02, 0.3);
  const foot = { minX: 9, maxX: -9, minZ: 9, maxZ: -9, maxY: 0 };
  for (const p of P)
    if (p.y < 0.13 && p.x > 0) {
      foot.minX = Math.min(foot.minX, p.x);
      foot.maxX = Math.max(foot.maxX, p.x);
      foot.minZ = Math.min(foot.minZ, p.z);
      foot.maxZ = Math.max(foot.maxZ, p.z);
      foot.maxY = Math.max(foot.maxY, p.y);
    }
  const anatomy: Anatomy = {
    eye,
    headC: new THREE.Vector3(0, eye.y + 0.035, (hs.minZ + hs.maxZ) / 2),
    headR: Math.max(hs.maxX, (hs.maxZ - hs.minZ) / 2),
    chestY,
    chestFront: ch.maxZ,
    chestBack: ch.minZ,
    chestHalfW: Math.max(-ch.minX, ch.maxX),
    waistY,
    waistFront: wa.maxZ,
    waistBack: wa.minZ,
    waistHalfW: Math.max(-wa.minX, wa.maxX),
    shoulderY: eye.y - 0.2,
    kneeY,
    kneeX: (kn.minX + kn.maxX) / 2,
    kneeFront: kn.maxZ,
    thighY,
    thighX: (th.minX + th.maxX) / 2,
    thighHalfW: (th.maxX - th.minX) / 2,
    foot,
  };
  // Clips für diesen Körper: Becken-Translation auf seine Beinlänge skalieren, in Unter-/Oberkörper teilen
  const pelvis = scene.getObjectByName('pelvis')!;
  const k = pelvis.position.z / restPelvisZ;
  const clips = new Map<string, THREE.AnimationClip>();
  for (const c of rawClips) {
    const tracks = c.tracks.map((t) => {
      if (t.name === 'pelvis.position') {
        const n = t.clone();
        for (let i = 0; i < n.values.length; i++) n.values[i] *= k;
        return n;
      }
      return t;
    });
    const bone = (t: THREE.KeyframeTrack) => t.name.slice(0, t.name.lastIndexOf('.'));
    clips.set(c.name, new THREE.AnimationClip(c.name, c.duration, tracks));
    clips.set(`${c.name}:lo`, new THREE.AnimationClip(`${c.name}:lo`, c.duration, tracks.filter((t) => LOWER.has(bone(t)))));
    clips.set(`${c.name}:up`, new THREE.AnimationClip(`${c.name}:up`, c.duration, tracks.filter((t) => !LOWER.has(bone(t)))));
    // Nur die Finger der Anschlagpose: Griffhaltung zu beliebigen Oberkörper-Animationen
    if (c.name === 'aim') clips.set('grip', new THREE.AnimationClip('grip', c.duration, tracks.filter((t) => /^(index|middle|pinky|ring|thumb)_/.test(bone(t)))));
  }
  return { scene, anatomy, clips };
}

// ------------------------------------------------------------------ Materialien

const matCache = new Map<string, THREE.Material>();
function cached<T extends THREE.Material>(key: string, make: () => T): T {
  let m = matCache.get(key) as T | undefined;
  if (!m) matCache.set(key, (m = make()));
  return m;
}

export interface LookOptions {
  look: Look;
  tint?: number;
  glowEyes?: number;
}

function bodyMaterial(b: BodyType, o: LookOptions) {
  return cached(`body:${b}:${o.look}:${o.tint ?? 0}`, () => {
    const m = new THREE.MeshStandardMaterial({
      map: bodyTex(`${b}_${o.look}.jpg`, true),
      normalMap: bodyTex(`${b}_normal.jpg`, false),
      roughness: o.look === 'zombie' ? 0.75 : 0.86,
      metalness: 0,
    });
    if (o.tint !== undefined) m.color.setHex(o.tint);
    return m;
  });
}
function eyeMaterial(glow?: number) {
  return cached(`eye:${glow ?? 0}`, () =>
    glow !== undefined
      ? new THREE.MeshStandardMaterial({ color: 0x111111, emissive: glow, emissiveIntensity: 2.6, roughness: 0.3 })
      : new THREE.MeshStandardMaterial({ map: bodyTex('eye.jpg', true), roughness: 0.15 }),
  );
}
const browMat = () => cached('brow', () => new THREE.MeshStandardMaterial({ color: 0x2a1d15, roughness: 0.95 }));
const gearMat = () => cached('gear', () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.08 }));

// ------------------------------------------------------------------ Ausrüstung

type Piece = { geo: THREE.BufferGeometry; color: number; bone: string };
/** +X = linke Körperseite im Modellraum */
const side = (s: number, bone: string) => `${bone}_${s > 0 ? 'l' : 'r'}`;

function rbox(w: number, h: number, d: number, r = 0.01) {
  return new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3));
}

const gearCache = new Map<string, THREE.BufferGeometry>();

function gearGeometry(b: BodyType, look: Look, accent: number, skeleton: THREE.Skeleton, A: Anatomy, variant: number): THREE.BufferGeometry | null {
  const key = `${b}:${look}:${variant}`;
  const hit = gearCache.get(key);
  if (hit) return hit;
  if (look === 'zombie') return null;
  const parts: Piece[] = [];
  const add = (geo: THREE.BufferGeometry, color: number, bone: string, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
    parts.push({ geo: geo.applyMatrix4(m), color, bone });
  };
  const depth = A.chestFront - A.chestBack;
  const midZ = (A.chestFront + A.chestBack) / 2;
  const cw = A.chestHalfW;
  const tac = look === 'aegis';
  const carrier = tac ? 0x1d2631 : look === 'raven' ? 0x4b4231 : 0x3e3a2c;
  const pouch = tac ? 0x252f3b : look === 'raven' ? 0x5c5039 : 0x4a4434;
  const strap = 0x17181a;
  const isSurv = look === 'survivor';

  if (!isSurv) {
    // Plattenträger: Front-/Rückenplatte, Kummerbund, Schulterriemen
    const pw = cw * 1.62;
    add(rbox(pw, 0.32, 0.05, 0.014), carrier, 'spine_03', 0, A.chestY - 0.01, A.chestFront + 0.012);
    add(rbox(pw, 0.34, 0.05, 0.014), carrier, 'spine_03', 0, A.chestY - 0.005, A.chestBack - 0.012);
    for (const s of [-1, 1]) {
      add(rbox(0.05, 0.17, depth * 0.78, 0.01), carrier, 'spine_02', s * (cw + 0.012), A.chestY - 0.09, midZ);
      add(rbox(0.065, 0.025, depth + 0.07, 0.008), carrier, 'spine_03', s * cw * 0.5, A.shoulderY - 0.012, midZ, 0, 0, s * -0.12);
    }
    // Magazintaschen
    const nP = tac ? 3 : 3;
    for (let i = 0; i < nP; i++) {
      const x = (i - (nP - 1) / 2) * 0.085;
      add(rbox(0.074, 0.12, 0.05, 0.008), pouch, 'spine_03', x, A.chestY - 0.1, A.chestFront + 0.055);
      add(rbox(0.076, 0.03, 0.055, 0.006), 0x111214, 'spine_03', x, A.chestY - 0.035, A.chestFront + 0.056); // Klappe
    }
    // Funkgerät-Tasche + Antenne
    add(rbox(0.07, 0.12, 0.045, 0.008), pouch, 'spine_03', -cw * 0.55, A.chestY + 0.06, A.chestBack - 0.045);
    add(new THREE.CylinderGeometry(0.004, 0.006, 0.22, 5), strap, 'spine_03', -cw * 0.55, A.chestY + 0.22, A.chestBack - 0.05);
    // Abzeichen in Teamfarbe (Schulter + Brust)
    add(rbox(0.07, 0.03, 0.012, 0.004), accent, 'spine_03', cw * 0.48, A.chestY + 0.1, A.chestFront + 0.04);
    add(rbox(0.05, 0.05, 0.01, 0.004), accent, 'upperarm_l', cw + 0.07, A.shoulderY - 0.035, 0, 0, 0, Math.PI / 2);
    add(rbox(0.05, 0.05, 0.01, 0.004), accent, 'upperarm_r', -cw - 0.07, A.shoulderY - 0.035, 0, 0, 0, Math.PI / 2);
    // Knieschoner
    for (const s of [-1, 1]) add(rbox(0.1, 0.11, 0.035, 0.012), 0x1a1b1d, side(s, 'calf'), s * A.kneeX, A.kneeY + 0.02, A.kneeFront + 0.008, -0.15);
    // Holster am rechten Oberschenkel (−X)
    add(rbox(0.05, 0.17, 0.09, 0.008), 0x151618, 'thigh_r', -(A.thighX + A.thighHalfW + 0.02), A.thighY + 0.02, 0.0);
  }
  // Beintaschen (Cargo)
  for (const s of [-1, 1]) if (!(s < 0 && !isSurv)) add(rbox(0.035, 0.13, 0.11, 0.01), isSurv ? 0x2e3a4e : look === 'raven' ? 0x6b5e45 : 0x27303b, side(s, 'thigh'), s * (A.thighX + A.thighHalfW + 0.008), A.thighY - 0.07, 0.01);
  // Stiefel (verdecken die Zehen des Grundmodells)
  {
    const F = A.foot;
    const fl = F.maxZ - F.minZ + 0.012,
      fw = F.maxX - F.minX + 0.012;
    const bootC = look === 'aegis' ? 0x15171a : look === 'raven' ? 0x3b2e22 : 0x4a3424;
    for (const s of [-1, 1]) {
      const cx = s * (F.minX + F.maxX) / 2;
      add(rbox(fw, 0.1, fl, 0.03), bootC, side(s, 'foot'), cx, 0.055, (F.minZ + F.maxZ) / 2 + 0.005);
      add(rbox(fw + 0.006, 0.025, fl + 0.01, 0.008), 0x0f0f10, side(s, 'foot'), cx, 0.0125, (F.minZ + F.maxZ) / 2 + 0.005);
      add(new THREE.CylinderGeometry(0.052, 0.056, 0.16, 12), bootC, side(s, 'calf'), cx, 0.15, F.minZ + 0.065);
    }
  }
  // Gürtel mit Taschen
  {
    const rx = A.waistHalfW + 0.012,
      rz = (A.waistFront - A.waistBack) / 2 + 0.012;
    const belt = new THREE.CylinderGeometry(1, 1, 0.045, 28, 1, true);
    add(belt, 0x1b1a18, 'pelvis', 0, A.waistY - 0.035, (A.waistFront + A.waistBack) / 2, 0, 0, 0, rx, 1, rz);
    add(rbox(0.06, 0.08, 0.04, 0.006), pouch, 'pelvis', -rx * 0.75, A.waistY - 0.06, A.waistBack - 0.01);
    add(rbox(0.06, 0.08, 0.04, 0.006), pouch, 'pelvis', rx * 0.75, A.waistY - 0.06, A.waistBack - 0.01);
  }
  // Kopf
  const hc = A.headC;
  if (tac) {
    // Helm mit Rand, NVG-Halterung und Gehörschutz; Schutzbrille
    const helm = new THREE.SphereGeometry(A.headR + 0.028, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
    add(helm, 0x26303b, 'Head', 0, hc.y + 0.005, hc.z - 0.008, -0.12, 0, 0, 1, 0.92, 1.1);
    add(rbox(0.05, 0.04, 0.03, 0.008), 0x111214, 'Head', 0, hc.y + 0.075, hc.z + A.headR + 0.03, -0.3);
    for (const s of [-1, 1]) {
      add(new THREE.CylinderGeometry(0.042, 0.042, 0.035, 14), 0x17191c, 'Head', s * (A.headR + 0.02), A.eye.y - 0.02, hc.z - 0.01, 0, 0, Math.PI / 2);
      add(rbox(0.02, 0.06, 0.035, 0.006), 0x2f3a46, 'Head', s * (A.headR + 0.026), hc.y + 0.05, hc.z, 0, 0, s * 0.3); // Schienen
    }
    add(rbox(0.15, 0.038, 0.022, 0.012), 0x0e1012, 'Head', 0, A.eye.y + 0.002, A.eye.z + 0.03);
  } else if (look === 'raven') {
    // Gehörschutz-Headset über der Sturmhaube, je nach Variante Mütze
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.042, 0.042, 0.035, 14), 0x2a2620, 'Head', s * (A.headR + 0.012), A.eye.y - 0.02, hc.z - 0.01, 0, 0, Math.PI / 2);
    if (variant % 2 === 0) {
      add(new THREE.SphereGeometry(A.headR + 0.016, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), 0x3a352a, 'Head', 0, hc.y + 0.01, hc.z - 0.01, -0.1, 0, 0, 1, 0.9, 1.06);
    } else {
      const band = new THREE.TorusGeometry(A.headR + 0.02, 0.008, 6, 20, Math.PI);
      add(band, 0x2a2620, 'Head', 0, A.eye.y - 0.005, hc.z - 0.01, 0, Math.PI / 2, 0);
    }
  } else {
    // Überlebende: Kappe
    add(new THREE.SphereGeometry(A.headR + 0.012, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.48), 0x5b4a33, 'Head', 0, hc.y + 0.02, hc.z - 0.01, -0.12, 0, 0, 1, 0.85, 1.05);
    add(new THREE.CylinderGeometry(0.09, 0.09, 0.008, 16, 1, false, -Math.PI / 2, Math.PI), 0x4a3c29, 'Head', 0, hc.y + 0.035, hc.z + A.headR * 0.55, -0.12, 0, 0, 1, 1, 0.9);
  }
  // Rucksack
  if (look === 'raven' || isSurv) {
    add(rbox(0.3, 0.38, 0.15, 0.03), isSurv ? 0x4d4a3a : 0x3d3628, 'spine_03', 0, A.chestY - 0.03, A.chestBack - (isSurv ? 0.08 : 0.115));
    add(rbox(0.22, 0.12, 0.06, 0.02), isSurv ? 0x3c3a2e : 0x302a20, 'spine_03', 0, A.chestY - 0.16, A.chestBack - (isSurv ? 0.17 : 0.2));
    if (isSurv) for (const s of [-1, 1]) add(rbox(0.045, 0.02, depth + 0.05, 0.006), strap, 'spine_03', s * cw * 0.5, A.shoulderY - 0.015, midZ);
  }

  // Zu einer Skinned-Geometrie mit Vertex-Farben verschmelzen
  const geos: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  for (const p of parts) {
    const bi = Math.max(0, skeleton.bones.findIndex((bn) => bn.name === p.bone));
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    col.setHex(p.color, THREE.SRGBColorSpace);
    for (let i = 0; i < n; i++) {
      c[i * 3] = col.r;
      c[i * 3 + 1] = col.g;
      c[i * 3 + 2] = col.b;
      si[i * 4] = bi;
      sw[i * 4] = 1;
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  if (merged) gearCache.set(key, merged);
  return merged;
}

// ------------------------------------------------------------------ IK

const _v1 = new THREE.Vector3(),
  _v2 = new THREE.Vector3(),
  _v3 = new THREE.Vector3(),
  _v4 = new THREE.Vector3(),
  _v5 = new THREE.Vector3(),
  _q1 = new THREE.Quaternion(),
  _q2 = new THREE.Quaternion(),
  _q3 = new THREE.Quaternion();

/** Dreht einen Knochen (Welt-Delta von → nach) */
function rotateBoneWorld(bone: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
  _q1.setFromUnitVectors(from.normalize(), to.normalize());
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

/** Dreht einen Knochen um eine Weltachse */
function rotateBoneAxis(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  if (Math.abs(angle) < 1e-5) return;
  _q1.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

/** Analytische Zwei-Knochen-IK (Oberarm–Unterarm–Hand) mit Pol-Punkt für die Ellbogenrichtung. */
function solveArm(upper: THREE.Bone, lower: THREE.Bone, end: THREE.Bone, target: THREE.Vector3, pole: THREE.Vector3) {
  const A = upper.getWorldPosition(_v1);
  const B = lower.getWorldPosition(_v2);
  const C = end.getWorldPosition(_v3);
  const la = A.distanceTo(B),
    lb = B.distanceTo(C);
  const dir = _v4.subVectors(target, A);
  const d = Math.min(Math.max(dir.length(), 1e-3), (la + lb) * 0.999);
  dir.normalize();
  const cosA = Math.min(1, Math.max(-1, (la * la + d * d - lb * lb) / (2 * la * d)));
  const sinA = Math.sqrt(1 - cosA * cosA);
  const pv = _v5.subVectors(pole, A);
  pv.addScaledVector(dir, -pv.dot(dir));
  if (pv.lengthSq() < 1e-8) pv.set(0, -1, 0);
  pv.normalize();
  const Bn = pv.multiplyScalar(la * sinA).addScaledVector(dir, la * cosA).add(A);
  const from = new THREE.Vector3().subVectors(B, A);
  const to = new THREE.Vector3().subVectors(Bn, A);
  rotateBoneWorld(upper, from, to);
  const B2 = lower.getWorldPosition(new THREE.Vector3());
  const C2 = end.getWorldPosition(new THREE.Vector3());
  const T = new THREE.Vector3().copy(A).addScaledVector(dir, d);
  rotateBoneWorld(lower, C2.sub(B2), T.sub(B2));
}

// ------------------------------------------------------------------ Instanz

export interface RigInput {
  yaw: number;
  pitch: number;
  duck: number;
  alive: boolean;
  onGround: boolean;
  fwd: number;
  side: number;
  speed: number;
  armed: 'gun' | 'pistol' | 'melee' | 'none';
  firing: boolean;
  reloading: boolean;
  planting: boolean;
  attack: number;
  zombie: boolean;
}

const UP = new THREE.Vector3(0, 1, 0);

const _attachM = new THREE.Matrix4();
const _attachQ = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);

export class RigCharacter {
  readonly object: THREE.Object3D;
  readonly skeleton: THREE.Skeleton;
  private mixer: THREE.AnimationMixer;
  private act = new Map<string, THREE.AnimationAction>();
  private w = new Map<string, number>();
  private bones: Record<string, THREE.Bone> = {};
  private legYaw = 0;
  private deadT = -1;
  private recoil = 0;
  private wasFiring = false;
  private reloadT = 0;
  /** Treffer-Zucken: Rückneigung (+ = nach hinten), Drehung um die Hochachse, Kopf */
  private fl = { back: 0, twist: 0, head: 0 };
  /** Waffenhalter im Körper-Raum (vorne = -Z); wird von update() platziert */
  readonly weaponHolder = new THREE.Group();
  muzzleLocal = new THREE.Vector3(0, 0.05, -0.7);
  readonly anatomy: Anatomy;
  private bindMatrix = new THREE.Matrix4();

  constructor(
    readonly bodyType: BodyType,
    look: LookOptions,
    accent: number,
    variant: number,
  ) {
    const asset = bodies[bodyType]!;
    this.object = cloneSkinned(asset.scene);
    this.object.rotation.y = Math.PI; // Modell schaut nach +Z, Spiel nach -Z
    let body: THREE.SkinnedMesh | null = null;
    this.object.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      if (m.name === 'Body') {
        body = m;
        m.material = bodyMaterial(bodyType, look);
      } else if (m.name === 'Eyes') {
        m.material = eyeMaterial(look.glowEyes);
        m.castShadow = false;
      } else {
        m.material = browMat();
        m.castShadow = false;
      }
    });
    const b = body as unknown as THREE.SkinnedMesh;
    this.skeleton = b.skeleton;
    this.anatomy = asset.anatomy;
    this.bindMatrix.copy(b.bindMatrix);
    const gg = gearGeometry(bodyType, look.look, accent, b.skeleton, asset.anatomy, variant);
    if (gg) {
      const gear = new THREE.SkinnedMesh(gg, gearMat());
      gear.name = 'Gear';
      gear.castShadow = gear.receiveShadow = true;
      b.parent!.add(gear);
      gear.bind(b.skeleton, b.bindMatrix);
    }
    this.mixer = new THREE.AnimationMixer(this.object);
    for (const [name, clip] of asset.clips) {
      const a = this.mixer.clipAction(clip);
      a.enabled = true;
      a.setEffectiveWeight(0);
      if (/^(death|death2|throw|melee|zAttack)/.test(name)) {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = true;
      }
      a.play();
      this.act.set(name, a);
      this.w.set(name, 0);
    }
  }

  /** Gewichte weich nachführen */
  private blend(targets: Record<string, number>, dt: number, rate = 12) {
    const k = 1 - Math.exp(-rate * dt);
    for (const [name, a] of this.act) {
      const tgt = targets[name] ?? 0;
      const cur = this.w.get(name)!;
      const nw = dt <= 0 ? tgt : cur + (tgt - cur) * k;
      this.w.set(name, nw < 1e-3 && tgt === 0 ? 0 : nw);
      a.setEffectiveWeight(this.w.get(name)!);
    }
  }

  update(s: RigInput, dt: number) {
    const T: Record<string, number> = {};
    if (!s.alive) {
      if (this.deadT < 0) {
        this.deadT = 0;
        const name = Math.random() < 0.6 ? 'death' : 'death2';
        const a = this.act.get(name)!;
        a.reset().play();
        this.deathClip = name;
        // Tod sofort überblenden
        for (const [n, x] of this.act) if (n !== name) (x.setEffectiveWeight(0), this.w.set(n, 0));
      }
      this.deadT += dt;
      T[this.deathClip] = 1;
      this.blend(T, dt, 30);
      this.weaponHolder.visible = false;
      this.object.rotation.y = Math.PI;
      this.mixer.update(dt);
      return;
    }
    if (this.deadT >= 0) {
      this.deadT = -1;
      for (const n of ['death', 'death2']) (this.act.get(n)!.setEffectiveWeight(0), this.w.set(n, 0));
    }
    // ---------------- Unterkörper
    const moving = s.speed > 0.35 && s.onGround;
    let ang = Math.atan2(s.side, Math.max(1e-3, Math.abs(s.fwd))) * (s.fwd < -0.1 ? -1 : 1);
    if (!moving) ang = 0;
    const backwards = moving && s.fwd < -0.1;
    ang = Math.max(-1.2, Math.min(1.2, ang));
    this.legYaw += (ang - this.legYaw) * (1 - Math.exp(-10 * dt));
    if (dt <= 0) this.legYaw = ang;
    const dir = backwards ? -1 : 1;
    const crouch = Math.min(1, s.duck);
    if (s.zombie) {
      const fast = s.speed > 3.2;
      const lo = moving ? (fast ? 'run:lo' : 'zWalk:lo') : 'zIdle:lo';
      T[lo] = 1;
      T[moving ? 'zWalk:up' : 'zIdle:up'] = 1;
      this.act.get('zWalk:lo')!.timeScale = this.act.get('zWalk:up')!.timeScale = Math.min(3, Math.max(0.6, s.speed / animSpeeds.zWalk));
      this.act.get('run:lo')!.timeScale = Math.min(1.5, Math.max(0.6, s.speed / animSpeeds.run));
      if (s.attack > 0) {
        T['zAttack:up'] = Math.min(1, s.attack * 3);
        T[moving ? 'zWalk:up' : 'zIdle:up'] = 1 - T['zAttack:up'];
        const a = this.act.get('zAttack:up')!;
        a.paused = true;
        a.time = (1 - s.attack) * a.getClip().duration;
      }
    } else if (s.planting) {
      T['plant'] = 1;
    } else if (!s.onGround) {
      T['jump:lo'] = 1;
    } else {
      const run = moving ? smooth(1.4, 2.8, s.speed) : 0;
      const walk = moving ? 1 - run : 0;
      const idle = moving ? 0 : 1;
      T['idle:lo'] = idle * (1 - crouch);
      T['walk:lo'] = walk * (1 - crouch);
      T['run:lo'] = run * (1 - crouch);
      T['crouch:lo'] = (moving ? 0 : 1) * crouch;
      T['crouchWalk:lo'] = (moving ? 1 : 0) * crouch;
      this.act.get('walk:lo')!.timeScale = this.act.get('walk:up')!.timeScale = dir * Math.min(2.2, Math.max(0.6, s.speed / animSpeeds.walk));
      this.act.get('run:lo')!.timeScale = this.act.get('run:up')!.timeScale = dir * Math.min(1.5, Math.max(0.55, s.speed / animSpeeds.run));
      this.act.get('walk:up')!.time = this.act.get('walk:lo')!.time;
      this.act.get('run:up')!.time = this.act.get('run:lo')!.time;
      this.act.get('crouchWalk:lo')!.timeScale = dir * Math.min(2.4, Math.max(0.6, s.speed / animSpeeds.crouchWalk));
    }
    // ---------------- Oberkörper
    if (!s.zombie && !s.planting) {
      // Oberkörper aus der Laufanimation (Atmen/Wippen); Arme greift danach die IK an die Waffe
      T[!s.onGround ? 'jump:up' : moving ? (s.speed > 2.2 ? 'run:up' : 'walk:up') : 'idle:up'] = 1;
      if (s.armed !== 'none') T['grip'] = 1;
    }
    this.blend(T, dt);
    this.mixer.update(dt);

    // ---------------- Nachbearbeitung: Beine in Laufrichtung, Oberkörper zum Ziel
    const legs = s.zombie || s.planting ? 0 : this.legYaw;
    this.object.rotation.y = Math.PI - legs;
    this.object.updateMatrixWorld(true);
    const B = this.bones;
    if (legs !== 0) for (const n of ['spine_01', 'spine_02', 'spine_03']) rotateBoneAxis(B[n], UP, legs / 3);
    // Treffer-Zucken klingt schnell ab (additiv auf die Blickneigung)
    const F = this.fl;
    const k = Math.exp(-dt * 9);
    F.back *= k;
    F.twist *= k;
    F.head *= k;
    const root = this.object.parent!;
    const right = _v1.set(1, 0, 0).transformDirection(root.matrixWorld).clone();
    if (s.zombie || s.planting) {
      this.weaponHolder.visible = false;
      if (s.alive) {
        rotateBoneAxis(B.spine_03, right, F.back * 0.8);
        rotateBoneAxis(B.Head, right, F.head);
        if (F.twist) rotateBoneAxis(B.spine_03, UP, -F.twist);
      }
      return;
    }
    // Blickneigung: Brust/Hals/Kopf nach rechts-Achse des Körpers drehen
    const p = s.pitch;
    rotateBoneAxis(B.spine_02, right, p * 0.22 + F.back * 0.5);
    rotateBoneAxis(B.spine_03, right, p * 0.25 + F.back * 0.6);
    rotateBoneAxis(B.neck_01, right, p * 0.18);
    rotateBoneAxis(B.Head, right, p * 0.2 + F.head);
    if (F.twist) rotateBoneAxis(B.spine_03, UP, -F.twist);
    if (s.armed === 'none') {
      this.weaponHolder.visible = false;
      return;
    }
    this.weaponHolder.visible = true;
    // Rückstoß / Nachladen
    if (s.firing && !this.wasFiring) this.recoil = 1;
    this.wasFiring = s.firing;
    this.recoil = Math.max(0, this.recoil - dt * 9);
    this.reloadT = s.reloading ? this.reloadT + dt : 0;
    // Waffe relativ zur Brust in Körperkoordinaten
    const chest = B.spine_03.getWorldPosition(new THREE.Vector3());
    root.worldToLocal(chest);
    const pistol = s.armed === 'pistol';
    const melee = s.armed === 'melee';
    const off = pistol ? new THREE.Vector3(0.05, 0.1, -0.46) : melee ? new THREE.Vector3(0.2, -0.08, -0.3) : new THREE.Vector3(0.1, 0.13, -0.24);
    off.z += this.recoil * 0.035;
    const aimQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(p - (s.reloading ? 0.5 : 0) + this.recoil * 0.06, 0, s.reloading ? 0.35 : 0));
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(_v2.set(1, 0, 0), p);
    off.applyQuaternion(pitchQ);
    this.weaponHolder.position.copy(chest).add(off);
    this.weaponHolder.quaternion.copy(aimQ);
    this.weaponHolder.updateMatrixWorld(true);
    // Hände an die Waffe (IK); Ellbogen nach unten/außen
    const wp = (x: number, y: number, z: number) => this.weaponHolder.localToWorld(new THREE.Vector3(x, y, z));
    const bodyPt = (x: number, y: number, z: number) => root.localToWorld(new THREE.Vector3(x, y, z));
    const rTarget = wp(0.01, -0.06, 0.07);
    solveArm(B.upperarm_r, B.lowerarm_r, B.hand_r, rTarget, bodyPt(chest.x + 0.6, chest.y - 1.2, chest.z + 0.4));
    if (melee) return;
    let lTarget: THREE.Vector3;
    if (pistol) lTarget = wp(-0.035, -0.07, 0.05);
    else {
      const fg = this.muzzleLocal.clone().multiplyScalar(0.48);
      lTarget = wp(fg.x - 0.025, fg.y - 0.075, fg.z + 0.04);
    }
    if (s.reloading) {
      // Hand zum Magazin und zurück
      const ph = (Math.sin(this.reloadT * 5.5) + 1) / 2;
      lTarget.lerp(wp(-0.02, -0.16, pistol ? 0.04 : -0.08), ph);
    }
    solveArm(B.upperarm_l, B.lowerarm_l, B.hand_l, lTarget, bodyPt(chest.x - 0.6, chest.y - 1.2, chest.z + 0.3));
  }

  private deathClip = 'death';

  /** Treffer: back = Anteil von vorne (+1) bis hinten (−1), side = von rechts (+1) / links (−1) */
  /**
   * Objekt an einen Knochen hängen. pos/rot sind im Modellraum der Bind-Pose angegeben
   * (wie die Ausrüstung in gearGeometry), das Objekt folgt danach jeder Animation.
   */
  attach(obj: THREE.Object3D, boneName: string, pos: THREE.Vector3, rot = new THREE.Euler()): boolean {
    const bone = this.bones[boneName];
    const i = bone ? this.skeleton.bones.indexOf(bone) : -1;
    if (!bone || i < 0) return false;
    _attachM.compose(pos, _attachQ.setFromEuler(rot), _one);
    obj.matrixAutoUpdate = false;
    obj.matrix.copy(this.skeleton.boneInverses[i]!).multiply(this.bindMatrix).multiply(_attachM);
    bone.add(obj);
    return true;
  }

  flinch(back: number, side: number, head: boolean, strength: number) {
    const a = Math.min(1, strength);
    this.fl.back = Math.max(-0.5, Math.min(0.5, this.fl.back + back * 0.35 * a));
    this.fl.twist = Math.max(-0.5, Math.min(0.5, this.fl.twist + side * 0.3 * a));
    if (head) this.fl.head = Math.max(-0.7, Math.min(0.7, this.fl.head + (back >= 0 ? 0.55 : -0.45) * a));
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
  }
}

function smooth(a: number, b: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ------------------------------------------------------------------ Erste-Person-Arme

/** Pose einer Hand in Weltkoordinaten: Handgelenk, Richtung der Mittelhand (zu den Knöcheln) und Daumenseite */
export interface HandPose {
  pos: THREE.Vector3;
  fingers: THREE.Vector3;
  thumb: THREE.Vector3;
}

export interface ArmOptions {
  scale: number;
  rShoulder: number[];
  lShoulder: number[];
  rPole: number[];
  lPole: number[];
}

const SLEEVE_BONE = /^(upperarm|lowerarm)_/;
const HAND_BONE = /^(hand|index|middle|pinky|ring|thumb)_/;
const armGeos = new Map<BodyType, THREE.BufferGeometry>();

/**
 * Nur die Arm-Dreiecke des Körpers (nach dominantem Knochen). Attribut `gloveT`: Abstand jedes Vertex hinter dem
 * Handgelenk entlang des Unterarms (Bind-Pose, Meter); der Shader zieht daran eine glatte Bündchen-Kante, statt
 * Handschuh und Ärmel dreiecksweise (gezackt) zu trennen.
 */
function armGeometry(bodyType: BodyType, body: THREE.SkinnedMesh): THREE.BufferGeometry {
  const hit = armGeos.get(bodyType);
  if (hit) return hit;
  const g = body.geometry;
  const si = g.getAttribute('skinIndex');
  const sw = g.getAttribute('skinWeight');
  const pos = g.getAttribute('position');
  const sk = body.skeleton;
  const bones = sk.bones;
  // Gelenkpositionen in der Bind-Pose (Raum nach bindMatrix)
  const joint = (name: string) => {
    const i = bones.findIndex((b) => b.name === name);
    return new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert());
  };
  const axes = (['l', 'r'] as const).map((sd) => {
    const wrist = joint(`hand_${sd}`);
    const elbow = joint(`lowerarm_${sd}`);
    const dir = wrist.clone().sub(elbow).normalize();
    // Bezugsrichtung „oben“ quer zum Unterarm (Bind-Pose: Handrücken oben) für Winkel um den Arm
    const ref = new THREE.Vector3(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
    const side = new THREE.Vector3().crossVectors(dir, ref);
    // Fingergrundgelenke (Knöchel) und Handrichtung
    const hand = joint(`hand_${sd}`);
    const knuckles = ['index', 'middle', 'ring', 'pinky'].map((f) => joint(`${f}_01_${sd}`));
    const fdir = knuckles[1].clone().sub(hand).normalize();
    // Handrücken zeigt in der Bind-Pose dieses Modells nach unten (per Maskenbild geprüft)
    const hup = new THREE.Vector3(0, -1, 0).addScaledVector(fdir, fdir.y).normalize();
    return { wrist, dir, ref, side, knuckles, hup };
  });
  const cls = new Int8Array(si.count);
  const gloveT = new Float32Array(si.count);
  /** Winkel um die Unterarmachse (für Stofffalten), Knöchelpolster 0..1, Handinnenfläche 0..1 */
  const armA = new Float32Array(si.count);
  const knuck = new Float32Array(si.count);
  const palm = new Float32Array(si.count);
  const nor = g.getAttribute('normal');
  const nm = new THREE.Matrix3().getNormalMatrix(body.bindMatrix);
  const nv = new THREE.Vector3();
  const r = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < si.count; i++) {
    let best = 0,
      bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(i, k);
      if (w > bw) (bw = w), (best = si.getComponent(i, k));
    }
    const n = bones[best]?.name ?? '';
    cls[i] = HAND_BONE.test(n) ? 2 : SLEEVE_BONE.test(n) ? 1 : 0;
    if (!cls[i]) continue;
    v.fromBufferAttribute(pos, i).applyMatrix4(body.bindMatrix);
    const ax = n.endsWith('_l') ? axes[0] : axes[1];
    r.copy(v).sub(ax.wrist);
    gloveT[i] = r.dot(ax.dir);
    r.addScaledVector(ax.dir, -gloveT[i]);
    armA[i] = Math.atan2(r.dot(ax.side), r.dot(ax.ref));
    if (cls[i] === 2 && nor) {
      nv.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
      const up = nv.dot(ax.hup);
      let dk = Infinity;
      for (const k of ax.knuckles) dk = Math.min(dk, v.distanceTo(k));
      const ss = (a: number, b: number, x: number) => {
        const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return t * t * (3 - 2 * t);
      };
      knuck[i] = ss(0.034, 0.014, dk) * ss(0.15, 0.55, up);
      palm[i] = /^hand_/.test(n) ? ss(-0.15, -0.55, up) : 0;
    }
  }
  const idx = g.index;
  const tri = idx ? idx.count : si.count;
  const keep: number[] = [];
  for (let t = 0; t < tri; t += 3) {
    const a = idx ? idx.getX(t) : t,
      b = idx ? idx.getX(t + 1) : t + 1,
      c = idx ? idx.getX(t + 2) : t + 2;
    if (cls[a] && cls[b] && cls[c]) keep.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) out.setAttribute(k, a);
  out.setAttribute('gloveT', new THREE.BufferAttribute(gloveT, 1));
  out.setAttribute('armA', new THREE.BufferAttribute(armA, 1));
  out.setAttribute('knuck', new THREE.BufferAttribute(knuck, 1));
  out.setAttribute('palm', new THREE.BufferAttribute(palm, 1));
  out.setIndex(keep);
  armGeos.set(bodyType, out);
  return out;
}

/** Ärmelfarbe je Team (Stoff; die Körpertextur liefert nur noch das Muster) */
const SLEEVE: Record<Look, number> = { raven: 0x7a6a4c, aegis: 0x34435a, survivor: 0x5a4a36, zombie: 0x56664f };

/**
 * Körpermaterial für die Ego-Arme. Entlang `gloveT` (Meter vor/hinter dem Handgelenk):
 * - Ärmel: Teamfarbe mit dem Muster der Körpertextur, Stofffalten (Ringe, um den Arm verdreht), Bündchen etwas
 *   dicker (Vertex wird entlang der Normalen versetzt) mit Naht;
 * - Handschuh-Stulpe über dem Handgelenk mit Klettriemen (dicker als der Arm);
 * - Handschuh: Knöchelpolster (erhaben, dunkler, glatter), Innenfläche als hellere Griffzone.
 */
function gloveMaterial(bodyType: BodyType, look: LookOptions): THREE.Material {
  const base = bodyMaterial(bodyType, look);
  if (look.look === 'zombie') return base;
  return cached(`armglove2:${bodyType}:${look.look}:${look.tint ?? 0}`, () => {
    const m = (base as THREE.MeshStandardMaterial).clone();
    const color = new THREE.Color(look.look === 'survivor' ? 0x33261b : 0x111214);
    const sleeve = new THREE.Color(SLEEVE[look.look]);
    const palmC = new THREE.Color(look.look === 'survivor' ? 0x5a4630 : 0x3d3a33);
    m.userData.gloveColor = color;
    m.onBeforeCompile = (sh) => {
      sh.uniforms.gloveColor = { value: color };
      sh.uniforms.sleeveColor = { value: sleeve };
      sh.uniforms.palmColor = { value: palmC };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float gloveT;\nattribute float armA;\nattribute float knuck;\nattribute float palm;\nvarying float vGlove;\nvarying float vArmA;\nvarying float vKnuck;\nvarying float vPalm;\nvarying vec3 vBP;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vGlove = gloveT; vArmA = armA; vKnuck = knuck; vPalm = palm; vBP = position;
          // Dicke: Ärmelbündchen 5 mm, Handschuh-Stulpe 4 mm, Knöchelpolster 3 mm
          float cuffB = smoothstep(-0.112, -0.1, gloveT) * (1.0 - smoothstep(-0.05, -0.04, gloveT));
          float gauntlet = smoothstep(-0.042, -0.034, gloveT) * (1.0 - smoothstep(0.012, 0.024, gloveT));
          transformed += objectNormal * (cuffB * 0.005 + gauntlet * 0.004 + knuck * 0.003);`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 gloveColor;\nuniform vec3 sleeveColor;\nuniform vec3 palmColor;\nvarying float vGlove;\nvarying float vArmA;\nvarying float vKnuck;\nvarying float vPalm;\nvarying vec3 vBP;\nfloat armHash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\nfloat armNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(armHash(i), armHash(i + vec3(1,0,0)), f.x), mix(armHash(i + vec3(0,1,0)), armHash(i + vec3(1,1,0)), f.x), f.y), mix(mix(armHash(i + vec3(0,0,1)), armHash(i + vec3(1,0,1)), f.x), mix(armHash(i + vec3(0,1,1)), armHash(i + vec3(1,1,1)), f.x), f.y), f.z); }')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float gk = smoothstep(-0.042, -0.034, vGlove);
          // Ärmel: Teamfarbe × Muster der Textur, Falten und Bündchen
          float lum = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
          vec3 cloth = sleeveColor * (0.55 + 0.9 * lum);
          float fold = sin(vGlove * 55.0 + sin(vArmA * 2.0 + vGlove * 13.0) * 2.6 + vArmA * 0.9);
          float fold2 = sin(vGlove * 31.0 - vArmA * 1.7 + 1.3);
          float crease = pow(max(fold, 0.0), 5.0) * (0.6 + 0.4 * fold2) * smoothstep(-0.11, -0.16, vGlove);
          cloth *= 1.0 - 0.35 * crease + 0.05 * max(-fold, 0.0);
          float cuffB = smoothstep(-0.112, -0.1, vGlove) * (1.0 - smoothstep(-0.05, -0.04, vGlove));
          float seam = 1.0 - smoothstep(0.0, 0.0035, abs(vGlove + 0.104)) * 0.45 - smoothstep(0.0, 0.003, abs(vGlove + 0.046)) * 0.35;
          cloth *= mix(1.0, 0.82, cuffB) * seam;
          // Handschuh: Stulpe mit Klettriemen, Knöchelpolster, Griffzone innen
          // Leder-/Stoffmaserung (Bind-Pose-Koordinaten, wandert nicht mit der Bewegung)
          float grain = armNoise(vBP * 900.0) * 0.6 + armNoise(vBP * 260.0) * 0.4;
          vec3 gl = gloveColor * (0.8 + 0.4 * grain);
          float strap = smoothstep(-0.03, -0.026, vGlove) * (1.0 - smoothstep(-0.008, -0.004, vGlove));
          gl = mix(gl, vec3(0.05, 0.052, 0.056), strap * 0.8);
          // Knöchelplatte aus grauem Gummi, Innenfläche aus hellerem Wildleder
          float kn = smoothstep(0.25, 0.6, vKnuck);
          gl = mix(gl, vec3(0.085, 0.09, 0.095) * (0.9 + 0.2 * grain), kn);
          gl = mix(gl, palmColor * (0.75 + 0.5 * grain), smoothstep(0.3, 0.7, vPalm) * (1.0 - kn));
          cloth *= 0.92 + 0.16 * armNoise(vBP * 420.0);
          diffuseColor.rgb = mix(cloth, gl, gk);`,
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.92, mix(mix(0.62, 0.42, smoothstep(0.25, 0.6, vKnuck)), 0.9, vPalm), gk);');
    };
    m.customProgramCacheKey = () => 'armGlove2';
    return m;
  });
}

const _m1 = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
/** Dreht einen Knochen so, dass seine aktuelle Basis (f0, s0) auf die Zielbasis (f1, s1) fällt (Weltkoordinaten) */
function orientBone(bone: THREE.Object3D, f0: THREE.Vector3, s0: THREE.Vector3, f1: THREE.Vector3, s1: THREE.Vector3) {
  const basis = (m: THREE.Matrix4, f: THREE.Vector3, s: THREE.Vector3) => {
    const x = f.clone().normalize();
    const y = s.clone().addScaledVector(x, -s.dot(x)).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    return m.makeBasis(x, y, z);
  };
  basis(_m1, f0, s0);
  basis(_m2, f1, s1);
  _m2.multiply(_m1.transpose());
  _q1.setFromRotationMatrix(_m2);
  bone.getWorldQuaternion(_q2);
  _q2.premultiply(_q1);
  bone.parent!.getWorldQuaternion(_q3);
  bone.quaternion.copy(_q3.invert().multiply(_q2));
  bone.updateMatrixWorld(true);
}

/**
 * Arme für die Ego-Ansicht: derselbe Körper (Skelett, Team-Textur) wie die Spielfiguren, aber nur die
 * Arm-Dreiecke; Hände als Handschuhe. Hände werden per IK an Griff/Vorderschaft gesetzt und ausgerichtet,
 * die Finger nehmen die Greif-Pose aus der Animationsbibliothek an.
 */
export class FirstPersonArms {
  readonly object: THREE.Object3D;
  private bones: Record<string, THREE.Bone> = {};
  private mixer: THREE.AnimationMixer;
  private eye: THREE.Vector3;
  /** letzte IK-Ziele (für Tests/Fehlersuche) */
  readonly lastTarget: Record<'r' | 'l', THREE.Vector3 | null> = { r: null, l: null };

  constructor(bodyType: BodyType, look: LookOptions) {
    const asset = bodies[bodyType]!;
    this.object = cloneSkinned(asset.scene);
    this.object.rotation.y = Math.PI;
    let body: THREE.SkinnedMesh | null = null;
    const drop: THREE.Object3D[] = [];
    this.object.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
      if ((o as THREE.Mesh).isMesh) {
        if (o.name === 'Body') body = o as THREE.SkinnedMesh;
        drop.push(o);
      }
    });
    const b = body as unknown as THREE.SkinnedMesh;
    const arms = new THREE.SkinnedMesh(armGeometry(bodyType, b), gloveMaterial(bodyType, look));
    arms.name = 'Arms';
    arms.frustumCulled = false;
    b.parent!.add(arms);
    arms.bind(b.skeleton, b.bindMatrix);
    for (const o of drop) o.removeFromParent();
    this.mixer = new THREE.AnimationMixer(this.object);
    const grip = asset.clips.get('grip');
    if (grip) this.mixer.clipAction(grip).play();
    this.eye = asset.anatomy.eye.clone();
  }

  /**
   * Hände ohne Pose werden aus dem Bild nach unten genommen. Alle Angaben in Koordinaten des Elternobjekts
   * (Kamera): Schultern werden auf `shoulder` versetzt (Anschlag-Haltung: linke Schulter vorne), `pole` gibt
   * die Ellbogenrichtung an.
   */
  update(dt: number, right: HandPose | null, left: HandPose | null, o: ArmOptions) {
    this.mixer.update(dt);
    const sc = o.scale;
    // Modell gedreht (π um Y): Modellpunkt (x,y,z) → (−x, y, −z); Augen grob an den Ursprung
    this.object.scale.setScalar(sc);
    this.object.position.set(this.eye.x * sc, -this.eye.y * sc, this.eye.z * sc + 0.05);
    this.object.updateMatrixWorld(true);
    const B = this.bones;
    const par = this.object.parent!;
    for (const [side, pose] of [
      ['r', right],
      ['l', left],
    ] as const) {
      const sp = side === 'r' ? o.rShoulder : o.lShoulder;
      const pl = side === 'r' ? o.rPole : o.lPole;
      // Schlüsselbein so verschieben, dass das Schultergelenk an der Wunschposition liegt
      const cl = B[`clavicle_${side}`];
      const up = B[`upperarm_${side}`];
      const want = par.localToWorld(new THREE.Vector3(sp[0], sp[1], sp[2]));
      const delta = want.sub(up.getWorldPosition(new THREE.Vector3()));
      const cw = cl.getWorldPosition(new THREE.Vector3()).add(delta);
      cl.position.copy(cl.parent!.worldToLocal(cw));
      cl.updateMatrixWorld(true);
      const target = pose?.pos ?? par.localToWorld(new THREE.Vector3(sp[0], sp[1] - 0.6, sp[2] + 0.1));
      const pole = par.localToWorld(new THREE.Vector3(sp[0] + pl[0], sp[1] + pl[1], sp[2] + pl[2]));
      solveArm(up, B[`lowerarm_${side}`], B[`hand_${side}`], target, pole);
      this.lastTarget[side] = target;
      if (!pose) continue;
      const h = B[`hand_${side}`];
      const hp = h.getWorldPosition(new THREE.Vector3());
      const f0 = B[`middle_01_${side}`].getWorldPosition(new THREE.Vector3()).sub(hp);
      const s0 = B[`index_01_${side}`].getWorldPosition(new THREE.Vector3()).sub(B[`pinky_01_${side}`].getWorldPosition(new THREE.Vector3()));
      orientBone(h, f0, s0, pose.fingers, pose.thumb);
    }
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.object);
  }
}
