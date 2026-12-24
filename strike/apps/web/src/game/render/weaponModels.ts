import * as THREE from 'three';
import { moving } from './blending';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPONS, type WeaponDef } from '@strike/shared';
import { assetUrl, track } from './assets';
import { applySkin } from './skins';
import { setFpData, type FpMeta } from './fpanim';
import { packModel } from './texPack';

/**
 * Waffenmodelle.
 * - Schusswaffen und Messer: texturierte Modelle von DJMaesen (CC BY 4.0, siehe CREDITS.md) samt Bewegungen der
 *   Ego-Ansicht, konvertiert von tools/assets/convert_fp.py (Länge 1, Lauf nach -Z, Ursprung am Griff, Knoten „muzzle“).
 * - Granaten: convert_guns_textured.mjs, Haltung und Wurf ebenfalls aus convert_fp.py.
 * - Klauen und Rückfall (falls ein Modell nicht lädt): prozedural aus Grundkörpern.
 * Koordinaten: Lauf zeigt nach -Z, Ursprung am Griff; ein Objekt „muzzle“ markiert die Mündung.
 */

/** Granaten: Höhe des Modells im Verhältnis zur eingestellten Länge; Schusswaffen haben ihre wirkliche Größe */
const MODEL_SCALE: Record<string, number> = { frag: 0.95, flash: 1.3, smoke: 1.36, fire: 1.36 };

const glbCache = new Map<string, THREE.Group>();
let preload: Promise<void> | null = null;

/** Lädt alle Waffenmodelle (einmalig; der Ladebildschirm wartet darauf). */
export function preloadWeaponModels(): Promise<void> {
  if (preload) return preload;
  const loader = new GLTFLoader();
  const ids = WEAPONS.filter((w) => w.id !== 'claws').map((w) => w.id);
  preload = Promise.all(
    ids.map((id) =>
      track(loadGltfJson(loader, assetUrl(`weapons/${id}.gltf.json`)), `weapons/${id}.gltf.json`)
        .then(async (gltf) => {
          const root = gltf.scene;
          const extras = (gltf.parser.json as { asset?: { extras?: { tone?: number; fp?: FpMeta & { view: number } } } }).asset?.extras;
          // Bewegungen der Ego-Ansicht liegen in derselben Datei
          if (extras?.fp) setFpData(id, extras.fp, (await gltf.parser.getDependency('bufferView', extras.fp.view)) as ArrayBuffer);
          if (extras?.tone) root.traverse((o) => (o as THREE.Mesh).isMesh && (((o as THREE.Mesh).material as THREE.Material).userData.tone = extras.tone));
          glbCache.set(id, root);
          packModel(root);
          if (!fine) await resizeMaps(id, root);
          for (const cb of waiting.get(id) ?? []) cb(root);
          waiting.delete(id);
        })
        .catch(() => undefined),
    ),
  ).then(() => undefined);
  return preload;
}

/** Größte Kantenlänge der Waffentexturen im Profil „Wettkampf“ (sonst volle 2048, je Waffe rund 50 MB Grafikspeicher) */
const COARSE = 1024;
let fine = true;
/** Volle oder halbierte Texturauflösung; wirkt auch auf bereits geladene Waffen */
export function setWeaponDetail(full: boolean) {
  if (full === fine) return;
  fine = full;
  for (const [id, root] of glbCache) void resizeMaps(id, root);
}
async function resizeMaps(id: string, root: THREE.Group) {
  if (typeof createImageBitmap === 'undefined') return;
  const maps = new Map<THREE.Texture, number>();
  root.traverse((o) => {
    const mt = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    [mt?.map, mt?.normalMap, mt?.roughnessMap].forEach((t, i) => t && maps.set(t, i));
  });
  const opts: ImageBitmapOptions = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
  await Promise.all(
    [...maps].map(async ([t, i]) => {
      const now = t.image as ImageBitmap, want = fine;
      if (want ? !t.userData.coarse : now.width <= COARSE) return;
      const from = want ? await (await fetch(assetUrl(`weapons/${id}_${i}.jpg`))).blob() : now;
      const next = await createImageBitmap(from, want ? opts : { ...opts, resizeWidth: COARSE, resizeHeight: COARSE, resizeQuality: 'high' });
      if (want !== fine) return next.close();
      // Neue Größe braucht einen neuen Speicherplatz auf der Grafikkarte
      t.dispose();
      t.image = next;
      t.userData.coarse = !want;
      t.needsUpdate = true;
      now.close();
    }),
  ).catch((e: unknown) => console.warn('Waffentexturen konnten nicht angepasst werden', id, e));
}

/**
 * Lädt ein glTF-JSON mit eingebettetem Base64-Puffer (so schreiben es alle Umwandler in tools/assets) und setzt daraus
 * im Speicher wieder einen GLB-Container zusammen – so wird keine data:-URL nachgeladen (CSP-sicher).
 */
export async function loadGltfJson(loader: GLTFLoader, url: string) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const json = (await r.json()) as { buffers?: { uri?: string; byteLength: number }[] };
  const b0 = json.buffers?.[0];
  const m = b0?.uri?.match(/^data:[^;]*;base64,(.*)$/);
  if (!b0 || !m) throw new Error('glTF ohne eingebetteten Puffer');
  const raw = atob(m[1]);
  delete b0.uri;
  const enc = new TextEncoder();
  let js = enc.encode(JSON.stringify(json));
  const pad = (n: number) => (4 - (n % 4)) % 4;
  if (pad(js.length)) js = enc.encode(JSON.stringify(json) + ' '.repeat(pad(js.length)));
  const binLen = raw.length + pad(raw.length);
  const total = 12 + 8 + js.length + 8 + binLen;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, js.length, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  u8.set(js, 20);
  const bs = 20 + js.length;
  dv.setUint32(bs, binLen, true);
  dv.setUint32(bs + 4, 0x004e4942, true); // 'BIN'
  for (let i = 0; i < raw.length; i++) u8[bs + 8 + i] = raw.charCodeAt(i);
  // Basis-Pfad für externe Texturdateien (weapons/<id>_<n>.jpg)
  return loader.parseAsync(out, url.slice(0, url.lastIndexOf('/') + 1));
}

const waiting = new Map<string, ((root: THREE.Group) => void)[]>();

/**
 * Mindest-Rauheit für fremde Modelle: spiegelglatte Metallflächen (Rauheit ≈ 0) erzeugen Glanzpunkte jenseits des
 * Half-Float-Bereichs (Inf), die der Bloom-Pass zu NaN über den ganzen Bildschirm verschmiert (schwarzes Bild).
 */
function clampRoughness(mt: THREE.MeshStandardMaterial) {
  if (mt.userData.roughClamp) return;
  mt.userData.roughClamp = true;
  moving(mt);
  mt.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = max(roughnessFactor, 0.22);');
  };
  mt.customProgramCacheKey = () => 'roughClamp';
}

/**
 * Bewegliche Teile teilen sich die Punktlisten mit dem Waffenkörper: für Figuren und Vorschau, wo sich
 * nichts bewegt, wieder zu einem Mesh zusammenfassen (ein Draw Call statt drei).
 */
const joined = new WeakMap<THREE.BufferAttribute | THREE.InterleavedBufferAttribute, THREE.BufferGeometry>();
export function joinParts(inst: THREE.Object3D) {
  const meshes: THREE.Mesh[] = [];
  inst.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh));
  for (const body of meshes) {
    const P = body.geometry.getAttribute('position');
    const parts = meshes.filter((m) => m.geometry.getAttribute('position') === P && m.material === body.material);
    if (parts[0] !== body || parts.length < 2) continue;
    let g = joined.get(P);
    if (!g) {
      g = body.geometry.clone();
      for (const [k, a] of Object.entries(body.geometry.attributes)) g.setAttribute(k, a);
      g.setIndex(parts.flatMap((m) => Array.from(m.geometry.index!.array)));
      joined.set(P, g);
    }
    body.geometry = g;
    for (const m of parts.slice(1)) m.removeFromParent();
  }
}

/** Fügt das geladene Modell (skaliert auf die Waffenlänge) in die Gruppe ein. */
function attachGlb(g: THREE.Group, def: WeaponDef, root: THREE.Group, firstPerson: boolean, parts = firstPerson) {
  g.clear();
  const inst = root.clone(true);
  if (!parts) joinParts(inst);
  inst.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mt = mesh.material as THREE.MeshStandardMaterial;
    mt.envMapIntensity = 0.85;
    if (mt.map) mt.map.anisotropy = 8;
    clampRoughness(mt);
  });
  const L = def.visual.length * (MODEL_SCALE[def.id] ?? 1);
  g.userData.length = L;
  inst.scale.setScalar(L);
  // Muzzle-Knoten in die äußere Gruppe übernehmen (Viewmodel/Charaktere suchen ihn dort)
  const mz = inst.getObjectByName('muzzle');
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  if (mz) muzzle.position.copy(mz.position).multiplyScalar(L);
  mz?.removeFromParent();
  inst.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = o.receiveShadow = true;
    }
  });
  applySkin(inst, g.userData.skin as string | undefined);
  g.add(inst, muzzle);
  g.userData.glb = true;
}

const cache = new Map<string, THREE.MeshStandardMaterial>();
function m(color: number, rough: number, metal: number) {
  const k = `${color}:${rough}:${metal}`;
  let x = cache.get(k);
  if (!x) cache.set(k, (x = moving(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }))));
  return x;
}

function b(g: THREE.Group, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, rx = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  mesh.rotation.x = rx;
  g.add(mesh);
  return mesh;
}
function cyl(g: THREE.Group, r: number, len: number, mat: THREE.Material, x: number, y: number, z: number, seg = 12) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

/**
 * `skin`: optionaler Waffen-Skin (siehe @strike/shared SKINS), wird auch auf das spät geladene Modell gelegt.
 * `parts`: Magazin, Verschluss usw. als einzelne bewegliche Teile (Figuren brauchen sie nur beim Nachladen).
 */
export function buildWeaponModel(def: WeaponDef, firstPerson: boolean, skin?: string, parts = firstPerson): THREE.Group {
  const g = new THREE.Group();
  g.name = `weapon:${def.id}`;
  g.userData.skin = skin;
  if (def.id !== 'claws') {
    const hit = glbCache.get(def.id);
    if (hit) {
      attachGlb(g, def, hit, firstPerson, parts);
      return g;
    }
    // noch nicht geladen: Ersatzmodell anzeigen und austauschen, sobald das Modell da ist
    const list = waiting.get(def.id) ?? [];
    list.push((root) => attachGlb(g, def, root, firstPerson, parts));
    waiting.set(def.id, list);
  }
  buildProcedural(g, def, firstPerson);
  applySkin(g, skin, 1 / def.visual.length);
  return g;
}

function buildProcedural(g: THREE.Group, def: WeaponDef, firstPerson: boolean): THREE.Group {
  const body = m(def.visual.color, 0.45, 0.6);
  const acc = m(def.visual.accent, 0.5, 0.3);
  const dark = m(0x15171a, 0.35, 0.8);
  const grip = m(0x1e1f22, 0.8, 0.1);
  const L = def.visual.length;
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  const seg = firstPerson ? 16 : 8;
  switch (def.visual.body) {
    case 'pistol': {
      b(g, 0.035, 0.035, L * 0.9, body, 0, 0.06, -L * 0.35); // Schlitten
      b(g, 0.032, 0.025, L * 0.75, dark, 0, 0.03, -L * 0.3);
      b(g, 0.03, 0.1, 0.045, grip, 0, -0.02, 0.02, 0.25); // Griff
      b(g, 0.008, 0.03, 0.04, dark, 0, 0.0, -0.05); // Abzugbügel
      b(g, 0.01, 0.012, 0.01, acc, 0, 0.083, -L * 0.75); // Korn
      if (def.id === 'magnum') cyl(g, 0.012, L * 0.25, dark, 0, 0.06, -L * 0.85, seg);
      muzzle.position.set(0, 0.06, -L * 0.82);
      break;
    }
    case 'smg': {
      b(g, 0.045, 0.06, L * 0.55, body, 0, 0.05, -L * 0.3);
      cyl(g, 0.012, L * 0.35, dark, 0, 0.055, -L * 0.72, seg);
      b(g, 0.03, 0.09, 0.04, grip, 0, -0.03, 0.0, 0.2);
      b(g, 0.025, 0.13, 0.035, dark, 0, -0.04, -0.17, -0.1); // Magazin
      b(g, 0.03, 0.03, 0.18, acc, 0, 0.06, 0.13); // Schulterstütze
      b(g, 0.012, 0.03, 0.02, dark, 0, 0.095, -0.1); // Visier
      muzzle.position.set(0, 0.055, -L * 0.9);
      break;
    }
    case 'rifle':
    case 'dmr': {
      b(g, 0.05, 0.07, L * 0.45, body, 0, 0.05, -L * 0.22); // Gehäuse
      b(g, 0.055, 0.06, L * 0.25, acc, 0, 0.045, -L * 0.55); // Handschutz
      cyl(g, 0.012, L * 0.3, dark, 0, 0.055, -L * 0.8, seg);
      b(g, 0.03, 0.1, 0.04, grip, 0, -0.03, 0.02, 0.25);
      const curved = def.id === 'ak';
      const mag = b(g, 0.028, 0.16, 0.05, curved ? acc : dark, 0, -0.06, -0.12, curved ? -0.35 : -0.1);
      mag.position.z = curved ? -0.13 : -0.12;
      b(g, 0.04, 0.07, 0.22, curved ? acc : body, 0, 0.035, 0.15); // Schaft
      b(g, 0.014, 0.025, 0.24, dark, 0, 0.1, -0.2); // Schiene
      if (def.visual.body === 'dmr' || def.zoom) {
        cyl(g, 0.022, 0.2, dark, 0, 0.13, -0.18, seg);
        cyl(g, 0.026, 0.03, dark, 0, 0.13, -0.29, seg);
      } else {
        b(g, 0.03, 0.035, 0.05, dark, 0, 0.125, -0.1); // Visier
      }
      muzzle.position.set(0, 0.055, -L * 0.95);
      break;
    }
    case 'shotgun': {
      b(g, 0.05, 0.07, L * 0.35, body, 0, 0.05, -L * 0.15);
      cyl(g, 0.017, L * 0.6, dark, 0, 0.065, -L * 0.62, seg);
      cyl(g, 0.016, L * 0.45, dark, 0, 0.032, -L * 0.55, seg); // Röhrenmagazin
      b(g, 0.05, 0.05, 0.16, acc, 0, 0.035, -L * 0.5); // Pumpe
      b(g, 0.03, 0.1, 0.04, grip, 0, -0.03, 0.02, 0.25);
      b(g, 0.045, 0.08, 0.24, acc, 0, 0.03, 0.16);
      muzzle.position.set(0, 0.065, -L * 0.93);
      break;
    }
    case 'sniper': {
      b(g, 0.05, 0.07, L * 0.4, body, 0, 0.05, -L * 0.2);
      cyl(g, 0.014, L * 0.48, dark, 0, 0.058, -L * 0.68, seg);
      cyl(g, 0.022, 0.06, dark, 0, 0.058, -L * 0.95, seg); // Mündungsbremse
      b(g, 0.03, 0.1, 0.04, grip, 0, -0.03, 0.02, 0.25);
      b(g, 0.03, 0.08, 0.06, dark, 0, -0.035, -0.12);
      b(g, 0.05, 0.09, 0.28, acc, 0, 0.03, 0.17); // Schaft
      cyl(g, 0.028, 0.32, dark, 0, 0.14, -0.14, seg); // Zielfernrohr
      cyl(g, 0.034, 0.05, dark, 0, 0.14, -0.33, seg);
      cyl(g, 0.032, 0.05, dark, 0, 0.14, 0.03, seg);
      b(g, 0.012, 0.03, 0.06, dark, 0, 0.1, -0.12);
      muzzle.position.set(0, 0.058, -L * 0.99);
      break;
    }
    case 'knife': {
      b(g, 0.025, 0.035, 0.11, grip, 0, 0, 0.0);
      b(g, 0.04, 0.012, 0.018, dark, 0, 0, -0.06); // Parierstange
      const blade = b(g, 0.006, 0.032, 0.17, m(0xc8ccd0, 0.18, 0.95), 0, 0.004, -0.15);
      blade.scale.y = 1;
      b(g, 0.004, 0.012, 0.12, acc, 0, 0.022, -0.13); // Rücken
      muzzle.position.set(0, 0, -0.24);
      break;
    }
    case 'grenade': {
      const col = def.grenade === 'frag' ? 0x3c4a2e : def.grenade === 'flash' ? 0x9aa4ae : def.grenade === 'fire' ? 0x9c2f22 : 0x5a5e64;
      const can = def.grenade === 'frag' ? new THREE.Mesh(new THREE.SphereGeometry(0.04, seg, seg / 2), m(col, 0.6, 0.3)) : new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.11, seg), m(col, 0.5, 0.5));
      g.add(can);
      b(g, 0.02, 0.025, 0.02, dark, 0, 0.065, 0);
      b(g, 0.008, 0.06, 0.016, m(0xa0a4a8, 0.3, 0.9), 0.022, 0.04, 0); // Bügel
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.003, 6, 12), m(0xd0d0d0, 0.3, 0.9));
      ring.position.set(-0.02, 0.08, 0);
      g.add(ring);
      if (def.grenade !== 'frag') b(g, 0.065, 0.012, 0.065, acc, 0, 0.0, 0);
      muzzle.position.set(0, 0.05, 0);
      break;
    }
  }
  g.add(muzzle);
  return g;
}
