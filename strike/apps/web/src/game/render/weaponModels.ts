import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPONS, type WeaponDef } from '@strike/shared';
import { assetUrl, track } from './assets';
import { applySkin } from './skins';

/**
 * Waffenmodelle.
 * - Schusswaffen: texturierte Modelle von Sketchfab-Autoren (CC BY 4.0, siehe CREDITS.md), konvertiert von
 *   tools/assets/convert_guns_textured.mjs (Länge 1, Lauf nach -Z, Ursprung am Griff, Knoten „muzzle“, ein
 *   Atlas-Material je Waffe) – sie behalten ihre PBR-Materialien.
 * - Messer: Quaternius „Ultimate Gun Pack“ (CC0), konvertiert von tools/assets/convert_guns.mjs; Materialien werden
 *   hier nach Bauteil-Namen durch PBR-Materialien ersetzt.
 * - Granaten, Klauen und Rückfall (falls ein Modell nicht lädt): prozedural aus Grundkörpern.
 * Koordinaten: Lauf zeigt nach -Z, Ursprung am Griff; ein Objekt „muzzle“ markiert die Mündung.
 */

/** PBR-Werte je Bauteil-Material der Quaternius-Modelle */
const PART: Record<string, { color?: number; rough: number; metal: number; clear?: boolean }> = {
  // brünierter Stahl / Parkerisierung: dunkel, eher matt (sonst spiegelt der Himmel wie Chrom)
  Metal: { color: 0x2e3033, rough: 0.48, metal: 0.75 },
  DarkMetal: { color: 0x1f2022, rough: 0.55, metal: 0.65 },
  LightMetal: { color: 0x585c61, rough: 0.46, metal: 0.8 },
  Grey: { color: 0x3c3e41, rough: 0.6, metal: 0.35 },
  Black: { color: 0x18191b, rough: 0.68, metal: 0.05 },
  Black2: { color: 0x1e1f21, rough: 0.72, metal: 0.05 },
  Wood: { rough: 0.62, metal: 0 },
  DarkWood: { rough: 0.6, metal: 0 },
  LightMetal2: { color: 0x7d8186, rough: 0.3, metal: 0.9 },
  Main: { rough: 0.62, metal: 0.05 },
  MainDark: { rough: 0.62, metal: 0.05 },
  MainLight: { rough: 0.6, metal: 0.05 },
  Green: { rough: 0.7, metal: 0.02 },
  Glass: { color: 0x0b1626, rough: 0.08, metal: 0.6 },
};

const partMats = new Map<string, THREE.MeshStandardMaterial>();
/** Material je Bauteil; „Main*“-Teile (Gehäuse/Schaft) bekommen die Farben der Waffe, damit jede Waffe erkennbar ist. */
function partMaterial(src: THREE.MeshStandardMaterial, def: WeaponDef): THREE.MeshStandardMaterial {
  const name = src.name || 'Default';
  const main = name.startsWith('Main');
  const key = main ? `${name}:${def.id}` : name;
  let m = partMats.get(key);
  if (m) return m;
  const p = PART[name] ?? { rough: 0.6, metal: 0.2 };
  let col: THREE.Color;
  if (p.color !== undefined) col = new THREE.Color(p.color);
  else if (name === 'MainLight') col = new THREE.Color(def.visual.accent);
  else if (main) col = new THREE.Color(def.visual.color).multiplyScalar(name === 'MainDark' ? 0.6 : 1);
  else {
    // Die MTL-Farben der Quaternius-Modelle sind bereits linear, wurden beim Import aber nochmals als sRGB
    // linearisiert (viel zu dunkel) – das hier macht die doppelte Umrechnung rückgängig.
    col = src.color.clone().convertLinearToSRGB();
    if (name.includes('Wood')) col.multiplyScalar(1.35);
    else if (name !== 'Green') {
      const hsl = { h: 0, s: 0, l: 0 };
      col.getHSL(hsl);
      col.setHSL(hsl.h, hsl.s * 0.4, hsl.l);
    }
  }
  m = new THREE.MeshStandardMaterial({ name, color: col, roughness: p.rough, metalness: p.metal, envMapIntensity: 0.7 });
  partMats.set(key, m);
  return m;
}

/** Größenkorrektur einzelner Modelle (kompakte/hohe Modelle wirken bei gleicher Länge zu wuchtig) */
const MODEL_SCALE: Record<string, number> = { wasp: 0.72, mako: 0.9, tempest: 1.12, magnum: 1.05, frag: 0.95, flash: 1.3, smoke: 1.36, fire: 1.36 };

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
        .then((gltf) => {
          const root = gltf.scene;
          // Texturierte Modelle (convert_guns_textured.mjs) behalten ihre eigenen PBR-Materialien
          const extras = (gltf.parser.json as { asset?: { extras?: { textured?: boolean; scope?: number[] } } }).asset?.extras;
          root.userData.textured = !!extras?.textured;
          root.userData.scope = extras?.scope;
          glbCache.set(id, root);
          for (const cb of waiting.get(id) ?? []) cb(root);
          waiting.delete(id);
        })
        .catch(() => undefined),
    ),
  ).then(() => undefined);
  return preload;
}
/**
 * Lädt ein glTF-JSON mit eingebettetem Base64-Puffer (siehe tools/assets/convert_guns.mjs) und setzt daraus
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
  mt.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n\troughnessFactor = max(roughnessFactor, 0.22);');
  };
  mt.customProgramCacheKey = () => 'roughClamp';
}

/**
 * Bewegliche Teile (split_parts.py) teilen sich die Punktlisten mit dem Waffenkörper: für Figuren und Vorschau, wo sich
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
    if (root.userData.textured) {
      mt.envMapIntensity = 0.85;
      if (mt.map) mt.map.anisotropy = 8;
      clampRoughness(mt);
    } else mesh.material = partMaterial(mt, def);
  });
  const L = def.visual.length * (MODEL_SCALE[def.id] ?? 1);
  inst.scale.setScalar(L);
  // Muzzle-Knoten in die äußere Gruppe übernehmen (Viewmodel/Charaktere suchen ihn dort)
  const mz = inst.getObjectByName('muzzle');
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  if (mz) muzzle.position.copy(mz.position).multiplyScalar(L);
  mz?.removeFromParent();
  inst.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = !firstPerson;
      o.receiveShadow = !firstPerson;
    }
  });
  applySkin(inst, g.userData.skin as string | undefined);
  g.add(inst, muzzle);
  // Modelle ohne Zielfernrohr (z. B. Kar98k als Scout): Fernrohr aus Grundkörpern ergänzen
  const sc = root.userData.scope as number[] | undefined;
  if (sc) g.add(buildScope(sc[0] * L, sc[1] * L, sc[2] * L, firstPerson));
  g.userData.glb = true;
}

/** Zielfernrohr (Tubus, Objektiv- und Okularglocke, Türme, Montageringe) zwischen z0 (hinten) und z1 (vorne) */
function buildScope(y: number, z0: number, z1: number, firstPerson: boolean): THREE.Group {
  const s = new THREE.Group();
  const seg = firstPerson ? 24 : 10;
  const body = m(0x1b1c1e, 0.42, 0.55);
  const glass = m(0x0d1a2a, 0.05, 0.9);
  const len = z0 - z1;
  const lathe = (pts: [number, number][], z: number) => {
    const geo = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, body);
    mesh.position.set(0, y, z);
    s.add(mesh);
  };
  const r = 0.015;
  // Profil entlang der Achse (h von hinten nach vorne)
  lathe(
    [
      // Okular und Objektiv: Rand mit zurückgesetzter Linse
      [0.0, 0.005],
      [0.0168, 0.005],
      [0.0172, 0.0046],
      [0.0172, 0.0005],
      [0.0177, 0],
      [0.0195, 0],
      [0.02, 0.0005],
      [0.02, len * 0.16],
      [r, len * 0.24],
      [r, len * 0.7],
      [0.025, len * 0.84],
      [0.025, len - 0.0005],
      [0.0245, len],
      [0.0227, len],
      [0.0222, len - 0.0005],
      [0.0222, len - 0.0046],
      [0.0218, len - 0.005],
      [0.0, len - 0.005],
    ],
    z0,
  );
  for (const [z, gl] of [
    [z0 - 0.0045, 0.0171],
    [z1 + 0.0045, 0.0221],
  ]) {
    const lens = new THREE.Mesh(new THREE.CircleGeometry(gl, seg), glass);
    lens.position.set(0, y, z);
    if (z < z0 - len / 2) lens.rotation.y = Math.PI; // Objektiv schaut nach vorn
    s.add(lens);
  }
  // Türme
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.012, seg), body);
  turret.position.set(0, y + r + 0.005, z0 - len * 0.47);
  const turret2 = turret.clone();
  turret2.rotation.z = Math.PI / 2;
  turret2.position.set(r + 0.005, y, z0 - len * 0.47);
  // Montageringe
  for (const f of [0.3, 0.64]) {
    const ring = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.024, 0.014), body);
    ring.position.set(0, y - r - 0.01, z0 - len * f);
    s.add(ring);
  }
  s.add(turret, turret2);
  s.traverse((o) => {
    o.castShadow = !firstPerson;
  });
  return s;
}

const cache = new Map<string, THREE.MeshStandardMaterial>();
function m(color: number, rough: number, metal: number) {
  const k = `${color}:${rough}:${metal}`;
  let x = cache.get(k);
  if (!x) cache.set(k, (x = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })));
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
