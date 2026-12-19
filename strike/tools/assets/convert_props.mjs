/**
 * Konvertiert Deko-Modelle (Props) für die Maps ins Spielformat: Ursprung unten mittig, Y oben, ein Material
 * (Atlas), Texturen als JPEG neben dem glTF-JSON (props/<id>_<n>.jpg), Geometriepuffer eingebettet.
 *
 * fit: 'unit'   → auf 1 × 1 × 1 normiert (der Map-Renderer skaliert auf die Kollisionsbox, z. B. Kisten)
 *      'meters' → Originalmaße in Metern bleiben erhalten
 *
 * Quellen und Lizenzen (CC0 Poly Haven, CC BY Sketchfab) stehen in CREDITS.md.
 *
 * Werkzeuge wie bei convert_guns_textured.mjs aus dem aktuellen Verzeichnis:
 *   node <repo>/strike/tools/assets/convert_props.mjs <Quellordner> [ids…]
 * Quellordner enthält die unten unter `src` genannten Dateien.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { makeAtlas } from './lib_atlas.mjs';

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { metalRough, dedup, prune, flatten, join, weld, textureCompress, transformMesh, unpartition, quantize, simplify } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const sharp = require('sharp');
const atlas = makeAtlas(sharp);

const PROPS = {
  crate_wood: { src: 'crate35_21b3bf90.glb', fit: 'unit' },
  crate_metal: { src: 'crate33_22d789c6.glb', fit: 'unit' },
  crate_plain: { src: 'crate14_a995a9ed.glb', fit: 'unit' },
  barrel_blue: { src: 'barrel_03/barrel_03.gltf', fit: 'meters' },
  barrel_red: { src: 'Barrel_01/Barrel_01.gltf', fit: 'meters' },
  // Das Poly-Haven-Modell enthält zwei Geräte nebeneinander; verwendet wird das verwitterte
  aircon: { src: 'exterior_aircon_unit/exterior_aircon_unit.gltf', fit: 'meters', node: 'exterior_aircon_unit_rusted', simplify: 0.35 },
  dumpster: { src: 'dump27_f80a2a0a.glb', fit: 'meters' },
  // Straßenmobiliar (Poly Haven, CC0); `node` als RegExp wählt eine Variante, wenn die Datei mehrere enthält
  street_lamp: { src: 'street_lamp_01/street_lamp_01.gltf', fit: 'meters', simplify: 0.5 },
  barrier: { src: 'concrete_road_barrier/concrete_road_barrier.gltf', fit: 'meters', simplify: 0.08 },
  hydrant: { src: 'fire_hydrant/fire_hydrant.gltf', fit: 'meters', node: /^fire_hydrant(_cap_0\d|_chain)?_aged$/, simplify: 0.15 },
  trashcan: { src: 'metal_trash_can/metal_trash_can.gltf', fit: 'meters', node: /^metal_trash_can_rust(_handle_left|_handle_right)?$/ },
  planter: { src: 'planter_box_01/planter_box_01.gltf', fit: 'meters' },
  utility_box: { src: 'utility_box_01/utility_box_01.gltf', fit: 'meters' },
  // Begrünung (Poly Haven, CC0): Einzelvarianten aus den Sammeldateien
};

const srcDir = process.argv[2];
if (!srcDir) {
  console.error('Quellordner angeben');
  process.exit(1);
}
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../apps/web/public/assets/props');
fs.mkdirSync(out, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ sharp });
const only = process.argv.slice(3);

for (const [id, cfg] of Object.entries(PROPS)) {
  if (only.length && !only.includes(id)) continue;
  const doc = await io.read(path.join(srcDir, cfg.src));
  const root = doc.getRoot();
  for (const s of root.listSkins()) s.dispose();
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(metalRough());
  for (const ext of root.listExtensionsUsed()) if (ext.extensionName === 'KHR_materials_specular' || ext.extensionName === 'KHR_materials_ior') ext.dispose();
  if (cfg.node) {
    for (const node of root.listNodes()) if (node.getMesh() && !(cfg.node instanceof RegExp ? cfg.node.test(node.getName()) : node.getName() === cfg.node)) node.setMesh(null);
  }
  await doc.transform(dedup(), prune());
  await doc.transform(flatten());
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    transformMesh(mesh, node.getWorldMatrix());
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  // Atlas nur bei mehreren Materialien (einzelne Materialien behalten ihre wiederholenden UVs)
  if (root.listMaterials().length > 1) await atlas(doc, id);
  await doc.transform(prune());
  await doc.transform(join({ keepNamed: false }), weld(), dedup(), prune(), unpartition());
  if (cfg.simplify) {
    await MeshoptSimplifier.ready;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.simplify, error: 0.002 }), prune());
  }
  // Bounding-Box → Ursprung unten mittig, ggf. auf Einheitswürfel
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  const v = [0, 0, 0];
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const p = prim.getAttribute('POSITION');
      for (let i = 0; i < p.getCount(); i++) {
        p.getElement(i, v);
        for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k], v[k])), (max[k] = Math.max(max[k], v[k]));
      }
    }
  const size = [0, 1, 2].map((k) => max[k] - min[k]);
  const s = cfg.fit === 'unit' ? size.map((x) => 1 / x) : [1, 1, 1];
  const o = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const p = prim.getAttribute('POSITION');
      const n = prim.getAttribute('NORMAL');
      for (let i = 0; i < p.getCount(); i++) {
        p.getElement(i, v);
        p.setElement(i, [0, 1, 2].map((k) => (v[k] - o[k]) * s[k]));
        if (n) {
          // Normalen bei ungleichmäßiger Skalierung: durch die Skalierung teilen, neu normieren
          n.getElement(i, v);
          const w = [0, 1, 2].map((k) => v[k] / s[k]);
          const l = Math.hypot(...w) || 1;
          n.setElement(i, w.map((x) => x / l));
        }
      }
      prim.setAttribute('TANGENT', null);
    }
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [1024, 1024], slots: /^baseColor/, quality: 85 }),
    textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [512, 512], slots: /^(?!baseColor)/, quality: 85 }),
  );
  // Okklusionskarten werden nicht verwendet (ein Kanal weniger zu laden)
  for (const m of root.listMaterials()) m.setOcclusionTexture(null);
  await doc.transform(prune());
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }));
  const finalSize = cfg.fit === 'unit' ? [1, 1, 1] : size.map((x) => +x.toFixed(3));
  root.getAsset().extras = cfg.alpha ? { size: finalSize, alpha: `${id}_alpha.jpg` } : { size: finalSize };
  if (cfg.alpha) await sharp(path.join(srcDir, cfg.alpha)).resize(1024, 1024).greyscale().jpeg({ quality: 85 }).toFile(path.join(out, `${id}_alpha.jpg`));
  let n = 0;
  for (const t of root.listTextures()) t.setURI(`${id}_${n++}.jpg`);
  const { json, resources } = await io.writeJSON(doc, { basename: id });
  for (const f of fs.readdirSync(out)) if (new RegExp(`^${id}_\\d+\\.jpg$`).test(f)) fs.unlinkSync(path.join(out, f));
  let bytes = 0;
  for (const [uri, data] of Object.entries(resources)) {
    if (uri.endsWith('.bin')) continue;
    fs.writeFileSync(path.join(out, uri), data);
    bytes += data.byteLength;
  }
  const binUri = json.buffers[0].uri;
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + Buffer.from(resources[binUri]).toString('base64');
  for (const b of json.buffers.slice(1)) delete b.uri;
  const txt = JSON.stringify(json);
  fs.writeFileSync(path.join(out, `${id}.gltf.json`), txt);
  let tris = 0;
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) tris += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
  console.log(id, `${Math.round(tris)} Dreiecke`, `${(txt.length / 1024).toFixed(0)} KB + Texturen ${(bytes / 1024).toFixed(0)} KB (${n})`, 'Maße', size.map((x) => x.toFixed(2)).join('×'), '→', finalSize.join('×'));
}
