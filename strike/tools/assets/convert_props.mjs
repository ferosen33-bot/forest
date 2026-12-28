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
 * Quellordner enthält die unten unter `src` genannten Dateien oder je Modell einen Ordner `<id>` mit scene.gltf – das
 * `gltf`-Paket von Sketchfab: Nur dort stecken die Bilder in Originalgröße, in der `.glb` sind sie auf 1024 verkleinert.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { makeAtlas } from './lib_atlas.mjs';

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO, getBounds } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { metalRough, dedup, prune, flatten, join, weld, textureCompress, transformMesh, unpartition, quantize, simplify, unweld, normals } = require('@gltf-transform/functions');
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
  // Fahrzeuge als Deckung (Sketchfab, CC BY 4.0 – Autoren in CREDITS.md). align: Längsachse auf Z drehen,
  // length: Länge in Metern; profile: Höhe und halbe Breite je Abschnitt entlang Z (für die Kollisionsboxen in packages/shared)
  car_sedan: { src: 'sedan.glb', fit: 'meters', align: true, length: 4.9, profile: true, simplify: 0.4 },
  van: { src: 'van.glb', fit: 'meters', align: true, length: 5.3, profile: true },
  // Zombie-Maps: Züge, Militärposten, Polarstation (Sketchfab CC BY 4.0 bzw. Poly Haven CC0, siehe CREDITS.md).
  // drop: Teile weglassen (Netzname), tex: Kantenlänge der Farbtextur, atlas: false = Materialien getrennt lassen
  // (wiederholende UVs), glass: Scheiben dunkel und undurchsichtig, doors: offene Schiebetüren des Güterwagens schließen,
  // opaque: Glas undurchsichtig (Alpha-Texturen lassen sich nicht als JPEG speichern)
  railtank: { src: 'railtank.glb', fit: 'meters', atlas: false, length: 12, profile: true, simplify: 0.22, error: 0.004, tex: 1536, drop: /Alpha/ },
  wagon: { src: 'wagon.glb', fit: 'meters', atlas: false, length: 7.6, profile: true, simplify: 0.35, error: 0.004, doors: true },
  coach: { src: 'coach.glb', fit: 'meters', atlas: false, length: 14.6, profile: true, simplify: 0.55, error: 0.004, tex: 1536, drop: /Bricks|Stairs|Marks/, glass: true },
  ambulance: { src: 'ambulance.glb', fit: 'meters', opaque: true, align: true, length: 5.3, profile: true },
  tent: { src: 'tent.glb', fit: 'meters', atlas: false, length: 7.2, profile: true, simplify: 0.3, error: 0.006, glass: true },
  tank: { src: 'tank.glb', fit: 'meters', height: 5.2, simplify: 0.6 },
  tankpair: { src: 'tankpair.glb', fit: 'meters', height: 4.6, simplify: 0.6 },
  snowmobile: { src: 'snowmobile.glb', fit: 'meters', length: 3.1, profile: true, simplify: 0.25, error: 0.006, drop: /Glass|mirror_/ },
  generator: { src: 'portable_generator/portable_generator.gltf', fit: 'meters', opaque: true, height: 0.95, simplify: 0.12, error: 0.006, node: /^portable_generator/ },
  covered_car: { src: 'covered_car/covered_car.gltf', fit: 'meters', length: 4.6, profile: true, simplify: 0.5 },
  tyre: { src: 'old_tyre/old_tyre.gltf', fit: 'meters', simplify: 0.35 },
  trashbag: { src: 'trashbag/trashbag.gltf', fit: 'meters', simplify: 0.25 },
  // Einrichtung der Obergeschosse und Hallen (Poly Haven, CC0).
  table_round: { src: 'round_wooden_table_02/round_wooden_table_02.gltf', fit: 'meters', tex: 512 },
  stool: { src: 'WoodenTable_02/WoodenTable_02.gltf', fit: 'meters', tex: 512 },
  bench: { src: 'painted_wooden_sofa/painted_wooden_sofa.gltf', fit: 'meters', tex: 512, simplify: 0.5 },
  daybed: { src: 'vintage_day_bed/vintage_day_bed.gltf', fit: 'meters', tex: 512 },
  cabinet: { src: 'painted_wooden_cabinet/painted_wooden_cabinet.gltf', fit: 'meters', tex: 512 },
  pot: { src: 'planter_pot_clay/planter_pot_clay.gltf', fit: 'meters', tex: 512, height: 0.42 },
  basket: { src: 'wicker_basket_02/wicker_basket_02.gltf', fit: 'meters', tex: 512, simplify: 0.3 },
  winebarrel: { src: 'wine_barrel_01/wine_barrel_01.gltf', fit: 'meters', tex: 512, simplify: 0.4 },
  desk: { src: 'metal_office_desk/metal_office_desk.gltf', fit: 'meters', tex: 512, simplify: 0.5 },
  armchair: { src: 'modern_arm_chair_01/modern_arm_chair_01.gltf', fit: 'meters', tex: 512, simplify: 0.5 },
  sofa: { src: 'sofa_02/sofa_02.gltf', fit: 'meters', tex: 512 },
  toolchest: { src: 'metal_tool_chest/metal_tool_chest.gltf', fit: 'meters', tex: 512, simplify: 0.4 },
  milcrate: { src: 'old_military_crate/old_military_crate.gltf', fit: 'meters', tex: 512, simplify: 0.5 },
  coffeetable: { src: 'modern_coffee_table_01/modern_coffee_table_01.gltf', fit: 'meters', tex: 512, simplify: 0.6 },
  // Regale, Spinde und Werkbänke an den Innenwänden (furniture.ts) samt Inhalt
  locker: { src: 'locker.glb', fit: 'meters', tex: 1024 },
  rack: { src: 'worn_metal_rack/worn_metal_rack.gltf', fit: 'meters', tex: 512, simplify: 0.055, error: 0.012, flat: true },
  worktable: { src: 'WoodenTable_03/WoodenTable_03.gltf', fit: 'meters', tex: 1024, simplify: 0.35, error: 0.01, flat: true },
  carton: { src: 'cardboard_box_01/cardboard_box_01.gltf', fit: 'meters', tex: 512, simplify: 0.022, error: 0.03 },
  tote: { src: 'industrial_pastic_container/industrial_pastic_container.gltf', fit: 'meters', tex: 512, simplify: 0.035, error: 0.03, flat: true },
  toolbox: { src: 'metal_toolbox/metal_toolbox.gltf', fit: 'meters', tex: 512, simplify: 0.035, error: 0.03, flat: true },
  // Industriegelände (Sketchfab, CC BY 4.0). embed: Texturen in der glTF-Datei statt daneben (weniger Dateien),
  // dark: Netze, die einfarbig dunkel werden (Scheiben), white: Farbfaktor der Karosserie
  boxtruck: { src: 'lct.glb', fit: 'meters', opaque: true, align: true, length: 6.0, profile: true, embed: true, drop: /Interior|Steering|Numberplate|Badges|lights_Glass/, dark: /Windshield|Glass_/, white: { mat: /Bodymat/, k: 0.6 } },
  forklift: { src: 'fork.glb', fit: 'meters', align: true, height: 2.15, profile: true, embed: true, simplify: 0.8 },
  palletjack: { src: 'jack.glb', fit: 'meters', align: true, height: 1.2, profile: true, embed: true, simplify: 0.6, tex: 512 },
  pallet: { src: 'pallet.glb', fit: 'meters', align: true, length: 1.2, embed: true, tex: 512 },
  vice: { src: 'bench_vice_01/bench_vice_01.gltf', fit: 'meters', tex: 256, simplify: 0.2, error: 0.03 },
  // Unverwechselbare Orte auf Neon und Dustfront (Sketchfab CC BY 4.0, Poly Haven und Stuffin3D CC0, siehe CREDITS.md).
  // yaw: Drehung in Grad, danach zeigt die Vorderseite nach +Z; region: nur Netze, deren Mitte in diesem Bereich liegt (x, z);
  // dropMat: Teile mit diesem Material weglassen; glow: Leuchtflächen als eigene Textur behalten; clear: klares Glas;
  // rough: feste Rauheit (Vorlagen ohne Lichtdaten), twoSided: Rückseiten zeichnen, alphaCut: Alpha als Graustufenbild daneben
  torii: { src: 'torii.glb', fit: 'meters', height: 5, embed: true, simplify: 0.7 },
  marketgate: { src: 'gate.glb', fit: 'meters', height: 6.5, embed: true, glow: true, alphaCut: true },
  toro: { src: 'toro.glb', fit: 'meters', height: 1.9, embed: true, glow: true },
  shrine: { src: 'shrine.glb', fit: 'meters', height: 3.3, yaw: -90, embed: true, drop: /^Rope/, dropMat: /^lambert3$/, simplify: 0.4, error: 0.004 },
  komainu: { src: 'komainu.glb', fit: 'meters', height: 1.15, yaw: 90, embed: true, simplify: 0.2, error: 0.01 },
  maneki: { src: 'maneki.glb', fit: 'meters', height: 2.7, embed: true, simplify: 0.4, error: 0.003 },
  claw: { src: 'claw.glb', fit: 'meters', height: 2.1, embed: true, glow: true },
  turnstile: { src: 'station.glb', fit: 'meters', height: 1.05, embed: true, glow: true, region: { x: [-328, -174], z: [-702, -499] }, tex: 512 },
  scooter: { src: 'scooter.glb', fit: 'meters', length: 1.8, embed: true, opaque: true, drop: /^Object_3$/ },
  tuktuk: { src: 'tuktuk.glb', fit: 'meters', height: 1.75, embed: true, opaque: true, twoSided: true, profile: true },
  barcounter: { src: 'barcounter.glb', fit: 'meters', height: 1.1, embed: true },
  backbar: { src: 'backbar.glb', fit: 'meters', height: 2.4, embed: true, simplify: 0.3, error: 0.004 },
  fountain: { src: 'fountain.glb', fit: 'meters', height: 1.95, embed: true, simplify: 0.35, error: 0.004 },
  fuelpump: { src: 'pump.glb', fit: 'meters', height: 1.9, embed: true, simplify: 0.4, error: 0.004, clear: /Glass/ },
  ruins: { src: 'ruins.glb', fit: 'meters', height: 5.4, embed: true, atlas: false, simplify: 0.35, error: 0.004 },
  pharaoh: { src: 'pharaoh.glb', fit: 'meters', height: 2.8, embed: true, rough: 0.42, simplify: 0.16, error: 0.004, tex: 2048 },
  jars: { src: 'pots.glb', fit: 'meters', height: 0.92, embed: true, simplify: 0.7 },
  hookah: { src: 'hookah.glb', fit: 'meters', height: 0.75, embed: true, opaque: true, tex: 512 },
  foodcart: { src: 'foodcart.glb', fit: 'meters', height: 2.35, embed: true, glow: true, opaque: true, simplify: 0.35, error: 0.004 },
  cafeset: { src: 'outdoor_table_chair_set_01/outdoor_table_chair_set_01.gltf', fit: 'meters', tex: 512, embed: true, simplify: 0.6 },
  chalkboard: { src: 'standing_chalkboard_01/standing_chalkboard_01.gltf', fit: 'meters', tex: 512, embed: true, simplify: 0.5 },
  // Moderne Möbel im Terrarium (Poly Haven, CC0)
  sideboard: { src: 'modern_wooden_cabinet/modern_wooden_cabinet.gltf', fit: 'meters', tex: 1024, embed: true, simplify: 0.22, error: 0.004 },
  roundtable: { src: 'coffee_table_round_01/coffee_table_round_01.gltf', fit: 'meters', tex: 512, embed: true, simplify: 0.6 },
  loungechair: { src: 'mid_century_lounge_chair/mid_century_lounge_chair.gltf', fit: 'meters', tex: 1024, embed: true, simplify: 0.7 },
  // Unverwechselbare Orte auf Ironworks und Frostline. lift: Modell um so viele Meter anheben (steht auf einem Podest oder
  // Gestell, das places.ts zeichnet), tint: Farbfaktor für Vorlagen ohne Textur bzw. zu dunkle Texturen
  fisher: { src: 'fisher.glb', fit: 'meters', length: 7.6, lift: 0.5, embed: true, opaque: true, glass: true, simplify: 0.8 },
  press: { src: 'press.glb', fit: 'meters', height: 4.2, embed: true, tint: [2.6, 2.6, 2.6], tex: 1024 },
  lathe: { src: 'lathe.glb', fit: 'meters', height: 0.92, lift: 0.48, embed: true },
  anchor: { src: 'anchor.glb', fit: 'meters', height: 2.6, embed: true, node: /^HallAnchor_rust_/, simplify: 0.7, error: 0.004, tex: 512 },
  cranehook: { src: 'hook.glb', fit: 'meters', height: 1.5, embed: true, simplify: 0.16, error: 0.006, tex: 1024 },
  mammoth: { src: 'mammoth.glb', fit: 'meters', height: 3.1, lift: 1.05, embed: true, tint: [0.62, 0.5, 0.36], rough: 0.62, simplify: 0.17, error: 0.004 },
  bunk: { src: 'bunk.glb', fit: 'meters', height: 1.85, embed: true, tex: 512 },
  submarine: { src: 'submarine.glb', fit: 'meters', length: 6.4, lift: 0.55, embed: true, opaque: true, drop: /^Object_(4|14)$/, dark: /^Object_12$/, glow: true, simplify: 0.4, error: 0.003 },
  oldgen: { src: 'oldgen.glb', fit: 'meters', height: 2.3, embed: true, simplify: 0.3, error: 0.004 },
  microscope: { src: 'microscope.glb', fit: 'meters', height: 0.42, embed: true, opaque: true, simplify: 0.6, tex: 256 },
  // Unverwechselbare Orte auf den Zombie-Karten. lift negativ: Sockel des Karussells steckt im Boden;
  // wreck und wreckwing entstehen vorher mit cut_wreck.mjs aus dem Flugzeugmodell
  tram: { src: 'tram.glb', fit: 'meters', length: 10.4, yaw: 90, embed: true, simplify: 0.75, profile: true, tex: 2048 },
  metrocar: { src: 'metro.glb', fit: 'meters', length: 12, yaw: 90, embed: true, rough: 0.42, tint: [1.5, 1.5, 1.5], profile: true, tex: 2048 },
  carousel: { src: 'carousel.glb', fit: 'meters', height: 9.6, lift: -1.75, embed: true, rough: 0.5, simplify: 0.5, error: 0.003, tex: 2048 },
  steamloco: { src: 'br52.glb', fit: 'meters', length: 22, embed: true, opaque: true, drop: /^track_|^Object_(25|40|49|100|115|124)$/, detail: true, simplify: 0.6, error: 0.003, profile: true, tex: 2048 },
  watertower: { src: 'watertower.glb', fit: 'meters', height: 9.2, embed: true },
  wreck: { src: 'wreck.glb', fit: 'meters', origin: true, lift: -0.45, embed: true, detail: true, simplify: 0.7, error: 0.003, profile: true, tex: 2048 },
  wreckwing: { src: 'wreckwing.glb', fit: 'meters', lift: -0.1, embed: true, simplify: 0.6, error: 0.003, tex: 1024 },
};

/**
 * Große Modelle, die mit 1024er-Bildern aus der Nähe verwaschen waren (24–130 Bildpunkte je Meter): Kantenlänge des
 * Farbbilds, die übrigen Bilder bekommen die Hälfte. Bei mehreren Materialien gilt sie für den ganzen Atlas.
 */
const BIG = {
  ambulance: 2048, backbar: 2048, barcounter: 2048, boxtruck: 2048, car_sedan: 2048, carousel: 2048, coach: 2048, dumpster: 2048,
  fisher: 3072, foodcart: 2048, forklift: 2048, fountain: 2048, maneki: 2048, metrocar: 2048, oldgen: 3072,
  press: 2048, railtank: 2048, shrine: 3072, snowmobile: 2048, steamloco: 3072, submarine: 3072, tank: 2048, tankpair: 2048,
  tent: 2048, torii: 2048, tram: 3072, van: 2048, wagon: 1536, watertower: 2048,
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

/** GLB in JSON und Puffer zerlegen: So liegen die Bilder im Puffer der .gltf.json */
function glbParts(glb) {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const len = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)));
  return { json, resources: { 'embed.bin': glb.slice(28 + len, 28 + len + dv.getUint32(20 + len, true)) } };
}

for (const [id, cfg] of Object.entries(PROPS)) {
  if (only.length && !only.includes(id)) continue;
  const full = path.join(srcDir, id, 'scene.gltf');
  const doc = await io.read(fs.existsSync(full) ? full : path.join(srcDir, cfg.src));
  cfg.tex = BIG[id] ?? cfg.tex;
  const root = doc.getRoot();
  for (const s of root.listSkins()) s.dispose();
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(metalRough());
  if (cfg.rough !== undefined)
    for (const m of root.listMaterials()) {
      m.setExtension('KHR_materials_unlit', null);
      m.setRoughnessFactor(cfg.rough).setMetallicFactor(0);
    }
  if (cfg.tint) for (const m of root.listMaterials()) m.setBaseColorFactor([...cfg.tint, 1]);
  if (cfg.twoSided) for (const m of root.listMaterials()) m.setDoubleSided(true);
  if (cfg.clear) for (const m of root.listMaterials()) if (cfg.clear.test(m.getName())) m.setAlphaMode('BLEND').setBaseColorTexture(null).setBaseColorFactor([0.75, 0.8, 0.82, 0.16]).setRoughnessFactor(0.06).setMetallicFactor(0).setNormalTexture(null).setMetallicRoughnessTexture(null);
  if (cfg.alphaCut) {
    const m = root.listMaterials()[0];
    cfg.alphaImage = await sharp(m.getBaseColorTexture().getImage()).ensureAlpha().extractChannel(3).resize(1024, 1024).jpeg({ quality: 85 }).toBuffer();
    m.setAlphaMode('OPAQUE');
  }
  if (cfg.region)
    for (const node of root.listNodes()) {
      if (!node.getMesh()) continue;
      const b = getBounds(node);
      const cx = (b.min[0] + b.max[0]) / 2,
        cz = (b.min[2] + b.max[2]) / 2;
      const { x, z } = cfg.region;
      if (cx < x[0] || cx > x[1] || cz < z[0] || cz > z[1]) node.setMesh(null);
    }
  if (cfg.dropMat) for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) if (cfg.dropMat.test(p.getMaterial()?.getName() ?? '')) p.dispose();
  if (cfg.opaque) for (const m of root.listMaterials()) m.setAlphaMode('OPAQUE');
  for (const ext of root.listExtensionsUsed()) if (ext.extensionName === 'KHR_materials_specular' || ext.extensionName === 'KHR_materials_ior') ext.dispose();
  if (cfg.node) {
    for (const node of root.listNodes()) if (node.getMesh() && !(cfg.node instanceof RegExp ? cfg.node.test(node.getName()) : node.getName() === cfg.node)) node.setMesh(null);
  }
  if (cfg.glass)
    for (const m of root.listMaterials())
      if (/glass/i.test(m.getName())) m.setAlphaMode('OPAQUE').setBaseColorTexture(null).setBaseColorFactor([0.03, 0.038, 0.045, 1]).setMetallicRoughnessTexture(null).setNormalTexture(null).setRoughnessFactor(0.12).setMetallicFactor(0.1);
  if (cfg.dark)
    for (const node of root.listNodes())
      if (node.getMesh() && cfg.dark.test(node.getName()))
        for (const p of node.getMesh().listPrimitives()) p.setMaterial(doc.createMaterial('dunkel').setBaseColorFactor([0.03, 0.038, 0.045, 1]).setRoughnessFactor(0.12).setMetallicFactor(0.1));
  if (cfg.white) for (const m of root.listMaterials()) if (cfg.white.mat.test(m.getName())) m.setBaseColorFactor([cfg.white.k, cfg.white.k, cfg.white.k * 0.97, 1]).setMetallicRoughnessTexture(null).setRoughnessFactor(0.45).setMetallicFactor(0);
  if (cfg.drop) for (const node of root.listNodes()) if (node.getMesh() && cfg.drop.test(node.getName())) node.setMesh(null);
  await doc.transform(dedup(), prune());
  await doc.transform(flatten());
  // Mehrfach verwendete Netze (Räder, Kufen) je Knoten kopieren – sonst würden alle Knotenmatrizen auf dasselbe Netz wirken
  const seen = new Set();
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    if (seen.has(mesh)) {
      const copy = mesh.clone();
      for (const prim of mesh.listPrimitives()) copy.removePrimitive(prim).addPrimitive(prim.clone());
      node.setMesh(copy);
    } else seen.add(mesh);
  }
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    transformMesh(mesh, node.getWorldMatrix());
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  if (cfg.align || cfg.length || cfg.height || cfg.yaw) {
    // Längsachse (Hauptachse der Grundfläche) auf Z drehen und auf die Ziellänge skalieren
    const pts = [];
    const v3 = [0, 0, 0];
    for (const mesh of root.listMeshes())
      for (const prim of mesh.listPrimitives()) {
        const a = prim.getAttribute('POSITION');
        for (let i = 0; i < a.getCount(); i++) pts.push((a.getElement(i, v3), [v3[0], v3[2]]));
      }
    let phi = ((cfg.yaw ?? 0) * Math.PI) / 180;
    if (cfg.align) {
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length,
        mz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      let sxx = 0,
        szz = 0,
        sxz = 0;
      for (const [x, z] of pts) (sxx += (x - mx) ** 2), (szz += (z - mz) ** 2), (sxz += (x - mx) * (z - mz));
      const theta = 0.5 * Math.atan2(2 * sxz, sxx - szz);
      phi = theta - Math.PI / 2;
    }
    const c = Math.cos(phi),
      sn = Math.sin(phi);
    let k = 1;
    if (cfg.length) {
      let z0 = Infinity,
        z1 = -Infinity;
      for (const [x, z] of pts) {
        const zz = -x * sn + z * c;
        z0 = Math.min(z0, zz);
        z1 = Math.max(z1, zz);
      }
      k = cfg.length / (z1 - z0);
    }
    if (cfg.height) {
      let y0 = Infinity,
        y1 = -Infinity;
      for (const mesh of root.listMeshes())
        for (const prim of mesh.listPrimitives()) {
          const a = prim.getAttribute('POSITION');
          for (let i = 0; i < a.getCount(); i++) (a.getElement(i, v3), (y0 = Math.min(y0, v3[1])), (y1 = Math.max(y1, v3[1])));
        }
      k = cfg.height / (y1 - y0);
    }
    // Spaltenweise 4×4: Drehung um Y (x' = x·cos + z·sin, z' = −x·sin + z·cos), dann Skalierung
    const M = [c * k, 0, -sn * k, 0, 0, k, 0, 0, sn * k, 0, c * k, 0, 0, 0, 0, 1];
    for (const mesh of root.listMeshes()) transformMesh(mesh, M);
  }
  // Atlas nur bei mehreren Materialien (einzelne Materialien behalten ihre wiederholenden UVs)
  if (root.listMaterials().length > 1 && cfg.atlas !== false) await atlas(doc, id, { glow: cfg.glow, detail: cfg.detail, px: BIG[id] });
  await doc.transform(prune());
  await doc.transform(join({ keepNamed: false }), weld(), dedup(), prune(), unpartition());
  if (cfg.simplify) {
    await MeshoptSimplifier.ready;
    // `flat`: kantige Teile aus Blech und Kunststoff. Ihre harten Kanten trennen die Punkte und blockieren das Zusammenfassen;
    // also Normalen weglassen, vereinfachen und danach je Fläche neu berechnen (die Normal-Map liefert die Feinheiten).
    if (cfg.flat) {
      for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setAttribute('NORMAL', null).setAttribute('TANGENT', null);
      await doc.transform(weld());
    }
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.simplify, error: cfg.error ?? 0.002 }), prune());
    if (cfg.flat) await doc.transform(unweld(), normals({ overwrite: true }), weld());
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
  // origin: Ursprung der Vorlage behalten (z. B. Rumpfmitte), nur die Höhe anpassen
  const o = cfg.origin ? [0, min[1] - (cfg.lift ?? 0), 0] : [(min[0] + max[0]) / 2, min[1] - (cfg.lift ?? 0), (min[2] + max[2]) / 2];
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
  if (cfg.doors) {
    // Brettertafel in beide Türöffnungen (z −0,30..1,49, y 1,0..3,05) mit den UVs der Bretterwand daneben
    const prim = root.listMeshes().flatMap((m) => m.listPrimitives()).find((p) => p.getMaterial()?.getName() === 'DESK');
    const pos = [...prim.getAttribute('POSITION').getArray()],
      nor = [...prim.getAttribute('NORMAL').getArray()],
      uv = [...prim.getAttribute('TEXCOORD_0').getArray()],
      idx = [...prim.getIndices().getArray()];
    for (const side of [1, -1]) {
      const b = pos.length / 3;
      for (const [z, y] of [[1.49, 1], [-0.3, 1], [-0.3, 3.05], [1.49, 3.05]]) {
        pos.push(side * 1.305, y, z);
        nor.push(side, 0, 0);
        uv.push(0.82 - 0.768 * (z + 1.97), -0.41 + 0.7686 * (y - 1.04));
      }
      idx.push(...(side > 0 ? [b, b + 1, b + 2, b, b + 2, b + 3] : [b, b + 2, b + 1, b, b + 3, b + 2]));
    }
    prim.getAttribute('POSITION').setArray(new Float32Array(pos));
    prim.getAttribute('NORMAL').setArray(new Float32Array(nor));
    prim.getAttribute('TEXCOORD_0').setArray(new Float32Array(uv));
    prim.getIndices().setArray(new Uint32Array(idx));
  }
  // Dasselbe Bild als Farbe und z. B. als Leuchtbild: trennen, sonst würde auch die Farbe mit der halben Größe gespeichert
  for (const m of root.listMaterials()) {
    const t = m.getBaseColorTexture();
    if (t && root.listMaterials().some((o) => [o.getMetallicRoughnessTexture(), o.getNormalTexture(), o.getEmissiveTexture()].includes(t))) m.setBaseColorTexture(t.clone());
  }
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: BIG[id] ? 'webp' : 'jpeg', resize: [cfg.tex ?? 1024, cfg.tex ?? 1024], slots: /^baseColor/, quality: BIG[id] ? 80 : 85 }),
    textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [(cfg.tex ?? 1024) / 2, (cfg.tex ?? 1024) / 2], slots: /^(?!baseColor)/, quality: BIG[id] ? 82 : 85 }),
  );
  // Okklusionskarten werden nicht verwendet (ein Kanal weniger zu laden)
  for (const m of root.listMaterials()) m.setOcclusionTexture(null);
  await doc.transform(prune());
  let profile = null;
  if (cfg.profile) {
    // Höhenprofil: höchster Punkt und halbe Breite je 1/24 der Länge (nach dem Zentrieren). Die Dreiecke werden
    // flächig abgetastet, nicht nur ihre Ecken – große Scheiben-Dreiecke hätten sonst Lücken im Profil.
    const N = 24;
    const top = new Array(N).fill(0),
      half = new Array(N).fill(0);
    const A = [0, 0, 0],
      B = [0, 0, 0],
      C = [0, 0, 0];
    for (const mesh of root.listMeshes())
      for (const prim of mesh.listPrimitives()) {
        const a = prim.getAttribute('POSITION');
        const idx = prim.getIndices();
        const n = idx ? idx.getCount() : a.getCount();
        for (let t = 0; t < n; t += 3) {
          a.getElement(idx ? idx.getScalar(t) : t, A);
          a.getElement(idx ? idx.getScalar(t + 1) : t + 1, B);
          a.getElement(idx ? idx.getScalar(t + 2) : t + 2, C);
          for (let u = 0; u <= 6; u++)
            for (let w = 0; w <= 6 - u; w++) {
              const p = [0, 1, 2].map((k) => A[k] + ((B[k] - A[k]) * u) / 6 + ((C[k] - A[k]) * w) / 6);
              const bin = Math.min(N - 1, Math.max(0, Math.floor(((p[2] + size[2] / 2) / size[2]) * N)));
              top[bin] = Math.max(top[bin], p[1]);
              half[bin] = Math.max(half[bin], Math.abs(p[0]));
            }
        }
      }
    profile = { top: top.map((x) => +x.toFixed(3)), half: half.map((x) => +x.toFixed(3)) };
    console.log(id, 'Profil Höhe', top.map((x) => x.toFixed(2)).join(' '), '| halbe Breite', half.map((x) => x.toFixed(2)).join(' '));
  }
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }));
  const finalSize = cfg.fit === 'unit' ? [1, 1, 1] : size.map((x) => +x.toFixed(3));
  root.getAsset().extras = cfg.alpha ? { size: finalSize, alpha: `${id}_alpha.jpg` } : { size: finalSize };
  if (profile) root.getAsset().extras.profile = profile;
  if (cfg.alphaImage) {
    root.getAsset().extras.alpha = `${id}_alpha.jpg`;
    fs.writeFileSync(path.join(out, `${id}_alpha.jpg`), cfg.alphaImage);
  }
  if (cfg.alpha) await sharp(path.join(srcDir, cfg.alpha)).resize(1024, 1024).greyscale().jpeg({ quality: 85 }).toFile(path.join(out, `${id}_alpha.jpg`));
  let n = 0;
  for (const t of root.listTextures()) t.setURI(`${id}_${n++}.${t.getMimeType() === 'image/webp' ? 'webp' : 'jpg'}`);
  const { json, resources } = cfg.embed ? glbParts(await io.writeBinary(doc)) : await io.writeJSON(doc, { basename: id });
  // WebP kann jeder Browser, der WebGL 2 kann: als normales Bild eintragen, ohne die Erweiterung
  for (const t of json.textures ?? []) if (t.extensions?.EXT_texture_webp) ((t.source = t.extensions.EXT_texture_webp.source), delete t.extensions);
  for (const k of ['extensionsUsed', 'extensionsRequired']) if (json[k]) ((json[k] = json[k].filter((e) => e !== 'EXT_texture_webp')), json[k].length || delete json[k]);
  for (const f of fs.readdirSync(out)) if (new RegExp(`^${id}_\\d+\\.(jpg|webp)$`).test(f)) fs.unlinkSync(path.join(out, f));
  let bytes = 0;
  for (const [uri, data] of Object.entries(resources)) {
    if (uri.endsWith('.bin')) continue;
    fs.writeFileSync(path.join(out, uri), data);
    bytes += data.byteLength;
  }
  const binUri = cfg.embed ? 'embed.bin' : json.buffers[0].uri;
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + Buffer.from(resources[binUri]).toString('base64');
  for (const b of json.buffers.slice(1)) delete b.uri;
  const txt = JSON.stringify(json);
  fs.writeFileSync(path.join(out, `${id}.gltf.json`), txt);
  let tris = 0;
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) tris += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
  console.log(id, `${Math.round(tris)} Dreiecke`, `${(txt.length / 1024).toFixed(0)} KB + Texturen ${(bytes / 1024).toFixed(0)} KB (${n})`, 'Maße', size.map((x) => x.toFixed(2)).join('×'), '→', finalSize.join('×'));
}
