import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { assetTexture, track } from './assets';
import { isCoverProp, PLACE_KINDS, type MapDef } from '@strike/shared';
import { FURNITURE_PARTS, isInterior } from './furniture';
import { loadModel } from './packs';
import { packModel } from './texPack';
import { fineDetail, texelDensity, type DetailKind } from './surfaceDetail';

/**
 * Deko-Modelle der Maps (Kisten, Fässer, Klimageräte, Müllcontainer), konvertiert von tools/assets/convert_props.mjs:
 * Ursprung unten mittig, Kisten auf 1 × 1 × 1 normiert, sonst Originalmaße in Metern. Quellen: Poly Haven (CC0) und
 * Sketchfab-Autoren (CC BY 4.0) – siehe CREDITS.md.
 *
 * Die Modelle werden nur dort eingesetzt, wo ihre Form die Kollisionsbox ausfüllt (Kisten, Fass-Gruppen) oder
 * außerhalb der Reichweite der Spieler hängt (Klimageräte). Lädt ein Modell nicht, zeichnet der Map-Renderer die
 * Kollisionsbox wie bisher – es entstehen nie unsichtbare Hindernisse.
 */
export const PROP_IDS = [
  'crate_wood',
  'crate_metal',
  'crate_plain',
  'barrel_blue',
  'barrel_red',
  'aircon',
  'dumpster',
  'hydrant',
  'trashcan',
  'utility_box',
  'planter',
  'barrier',
  'car_sedan',
  'van',
  // ab hier nur geladen, wenn die Map sie verwendet (propsFor)
  'covered_car',
  'ambulance',
  'snowmobile',
  'railtank',
  'wagon',
  'coach',
  'tent',
  'tank',
  'tankpair',
  'generator',
  'boxtruck',
  'forklift',
  'palletjack',
  'pallet',
  'tyre',
  'trashbag',
  'table_round',
  'stool',
  'bench',
  'daybed',
  'cabinet',
  'pot',
  'basket',
  'winebarrel',
  'desk',
  'armchair',
  'sofa',
  'toolchest',
  'milcrate',
  'coffeetable',
  'locker',
  'rack',
  'worktable',
  'carton',
  'tote',
  'toolbox',
  'vice',
  // unverwechselbare Orte
  'torii',
  'marketgate',
  'toro',
  'shrine',
  'komainu',
  'maneki',
  'claw',
  'turnstile',
  'scooter',
  'tuktuk',
  'barcounter',
  'backbar',
  'fountain',
  'fuelpump',
  'ruins',
  'pharaoh',
  'jars',
  'foodcart',
  'cafeset',
  'sideboard',
  'roundtable',
  'loungechair',
  'chalkboard',
  'hookah',
  'fisher',
  'press',
  'lathe',
  'anchor',
  'cranehook',
  'bunk',
  'mammoth',
  'submarine',
  'oldgen',
  'microscope',
  'tram',
  'metrocar',
  'carousel',
  'steamloco',
  'watertower',
  'wreck',
  'wreckwing',
  // Insel
  'seamark',
] as const;
export type PropId = (typeof PROP_IDS)[number];

export interface PropAsset {
  /**
   * Teilnetze (je Material eines) mit ihrer Knotenmatrix. Die Matrix wird nicht in die Geometrie gebacken: die
   * Positionen sind quantisiert (int16, normiert auf ±1), Werte außerhalb würden abgeschnitten.
   */
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material; matrix: THREE.Matrix4 }[];
  size: THREE.Vector3;
}

const cache = new Map<PropId, PropAsset>();
const loading = new Map<PropId, Promise<boolean>>();

/** prozedural gezeichnete Gegenstände (market.ts, places.ts), ohne Modelldatei */
export const PROCEDURAL = new Set<string>(['stall', 'arcade', 'vending', ...PLACE_KINDS]);

/** Einzelmodelle, aus denen zusammengesetzte Deckungen bestehen */
export const PART_OF: Partial<Record<string, PropId>> = { tyres: 'tyre', trashbags: 'trashbag', pallets: 'pallet', pallet_load: 'pallet' };

/** Modelle, die eine Map braucht: der gemeinsame Grundstock und die großen Deckungen, die auf ihr stehen. */
export function propsFor(map: MapDef): PropId[] {
  const ids = new Set<PropId>(PROP_IDS.slice(0, PROP_IDS.indexOf('car_sedan')));
  for (const d of map.decor) if (isCoverProp(d.kind) && !PROCEDURAL.has(d.kind)) ids.add(PART_OF[d.kind] ?? (d.kind as PropId));
  if (map.decor.some((d) => d.kind === 'pallet_load')) ids.add('carton');
  for (const d of map.decor) if (isInterior(d.kind)) for (const id of FURNITURE_PARTS[d.kind]) ids.add(id);
  return [...ids];
}

/** Bilder im Puffer der Datei über <img> laden: `fetch` auf blob:-Adressen ist in eingebetteten Seiten gesperrt */
export function embedImages(loader: GLTFLoader) {
  loader.register((parser) => {
    parser.textureLoader = new THREE.TextureLoader(parser.options.manager);
    return { name: 'STRIKE_images' };
  });
}

/** Lädt die Props einer Map (jedes Modell nur einmal); true, wenn alle verfügbar sind. Der Ladebildschirm wartet darauf (track). */
export function preloadProps(ids: readonly PropId[]): Promise<boolean> {
  const loader = new GLTFLoader();
  embedImages(loader);
  const load = (id: PropId) => {
    let p = loading.get(id);
    if (!p) loading.set(id, (p = loadProp(loader, id)));
    return p;
  };
  return Promise.all(ids.map(load)).then((ok) => ok.every(Boolean));
}

/** Woraus die Modelle sind, deren Bild für ihre Größe zu grob ist (sonst lackiertes Blech) */
const MADE_OF: Partial<Record<PropId, DetailKind>> = {
  armchair: 'stoff', bench: 'holz', cabinet: 'holz', carousel: 'holz', chalkboard: 'holz', daybed: 'holz', desk: 'metall', foodcart: 'holz',
  fountain: 'putz', maneki: 'putz', pharaoh: 'putz', press: 'metall', shrine: 'holz', tent: 'stoff', torii: 'holz', wagon: 'holz', winebarrel: 'holz',
};
const SHARP = 420;

function sharpen(id: PropId, parts: PropAsset['parts']) {
  for (const p of parts) {
    const m = p.material as THREE.MeshStandardMaterial;
    if (!m.isMeshStandardMaterial || !m.map || m.transparent || m.alphaTest > 0) continue;
    const d = texelDensity(p.geometry, m, p.matrix);
    if (d > 0 && d < SHARP * 0.75) fineDetail(m, MADE_OF[id] ?? 'lack', Math.min(1, (SHARP - d) / 300));
  }
}

function loadProp(loader: GLTFLoader, id: PropId): Promise<boolean> {
  return (
      track(loadModel(loader, `props/${id}.gltf.json`), `props/${id}.gltf.json`)
        .then((gltf) => {
          const parts: PropAsset['parts'] = [];
          gltf.scene.updateMatrixWorld(true);
          gltf.scene.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            parts.push({ geometry: m.geometry, material: m.material as THREE.MeshStandardMaterial, matrix: m.matrixWorld.clone() });
          });
          const extras = (gltf.parser.json as { asset?: { extras?: { size?: number[]; alpha?: string } } }).asset?.extras;
          const ex = extras?.size ?? [1, 1, 1];
          // Laub: Alpha-Maske als eigenes Graustufen-JPEG (siehe convert_props.mjs)
          if (extras?.alpha) {
            const tex = assetTexture(`props/${extras.alpha}`, { srgb: false, pack: null, flipY: false, repeat: false, anisotropy: 1, tone: [0, 0, 0] });
            for (const p of parts) {
              const mat = p.material as THREE.MeshStandardMaterial;
              mat.alphaMap = tex;
              mat.alphaTest = 0.5;
              mat.transparent = false;
              mat.side = THREE.DoubleSide;
              mat.needsUpdate = true;
            }
          }
          sharpen(id, parts);
          packModel(gltf.scene, true);
          cache.set(id, { parts, size: new THREE.Vector3(ex[0], ex[1], ex[2]) });
          return true;
        })
        .catch(() => (loading.delete(id), false)) // auf der nächsten Map noch einmal versuchen
  );
}

export function getProp(id: PropId): PropAsset | undefined {
  return cache.get(id);
}

/** Ein InstancedMesh je Teilnetz (ein Draw Call je Prop-Typ und Material, unabhängig von der Anzahl). */
export function instanceProp(id: PropId, matrices: THREE.Matrix4[]): THREE.Object3D | null {
  const a = cache.get(id);
  if (!a || !matrices.length) return null;
  const g = new THREE.Group();
  g.name = `props:${id}`;
  for (const p of a.parts) {
    const im = new THREE.InstancedMesh(p.geometry, p.material, matrices.length);
    const tmp = new THREE.Matrix4();
    matrices.forEach((m, i) => im.setMatrixAt(i, tmp.multiplyMatrices(m, p.matrix)));
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = true;
    im.receiveShadow = true;
    im.name = `props:${id}`;
    g.add(im);
  }
  return g;
}
