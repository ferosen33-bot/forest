/**
 * Konvertiert texturierte Waffenmodelle (CC-BY, aus Objaverse/Sketchfab – Autoren siehe CREDITS.md) in das
 * Spielformat: Lauf nach -Z, Länge 1, Ursprung am Griff, Knoten „muzzle“ an der Mündung.
 *
 * - Spec/Gloss-Materialien werden nach Metal/Rough umgerechnet (three.js liest Spec/Gloss nicht mehr).
 * - Knoten-Transformationen werden in die Geometrie gebacken, Primitive je Material zusammengeführt.
 * - Materialien werden zu einem Atlas-Material zusammengefasst (siehe atlas()), Texturen als JPEG-Dateien neben dem
 *   glTF-JSON abgelegt (weapons/<id>_<n>.jpg); der Geometriepuffer ist eingebettet (Base64).
 *
 * Werkzeuge (nicht Teil der Projekt-Abhängigkeiten) werden aus dem aktuellen Verzeichnis geladen:
 *   mkdir /tmp/gt && cd /tmp/gt && npm i @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions sharp meshoptimizer
 *   node <repo>/strike/tools/assets/convert_guns_textured.mjs <Ordner mit <id>.glb>
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { makeAtlas } from './lib_atlas.mjs';

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { metalRough, dedup, prune, flatten, join, weld, textureCompress, transformMesh, unpartition, quantize, simplify, joinPrimitives } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const sharp = require('sharp');

/**
 * muzzle: Richtung der Mündung im Quellmodell; grip: [Anteil der Länge von hinten, Anteil der Höhe von unten]
 * Quelle: Sketchfab (über Objaverse bzw. direkt über die Sketchfab-Download-API), Autor und Lizenz stehen in CREDITS.md.
 */
const GUNS = {
  vector45: { muzzle: '+X', grip: [0.2, 0.42] },
  // Colt Python (HYQQM): liegt im Original leicht verdreht; Wappen auf Rahmen und Griffmedaillon geglättet
  // parts: bewegliche Teile bleiben eigene Knoten (Nachladen in der Ego-Ansicht, siehe render/revolver.ts)
  magnum: {
    muzzle: '-Z',
    grip: [0.14, 0.45],
    roll: 19.2,
    detail: true,
    erase: { M_WP_Revolver: [[294, 281, 36, 34], [380, 262, 58, 62]] },
    parts: { cylinder: /^wheel_low/, ejector: /^(handle|wheel_pan)_low/, crane: /^wheel_rot/, hammer: /^hammer/i, trigger: /^trigger/ },
  },
  mako: { muzzle: '-X', grip: [0.48, 0.42], opaque: true, detail: true }, // MP5 (so_O)
  falcon: { muzzle: '+Z', grip: [0.44, 0.38], detail: true, simplify: 0.6 }, // FAMAS (Frostoise)
  awm: { muzzle: '+X', grip: [0.27, 0.45] },
  // M4 Super 90 (haoliu95): Schriftzüge auf Gehäuse, Lauf und Patronen entfernt
  tempest: {
    muzzle: '-Z',
    grip: [0.3, 0.42],
    detail: true,
    erase: {
      TTI_Benelli_M4: [[755, 37, 44, 66], [773, 92, 18, 86], [786, 204, 17, 64], [374, 691, 44, 66], [392, 600, 18, 88], [407, 493, 17, 64], [257, 852, 11, 74],
        [500, 5, 24, 137], [645, 333, 23, 150], [394, 470, 12, 105], [773, 184, 10, 18], [773, 276, 10, 30]],
      '12gauge': [[445, 176, 224, 160, 180, 176]],
    },
  },
  // Granaten stehen aufrecht (Höhe 1, Ursprung in der Mitte); die Quellen enthalten mehrere Exemplare → nur eins davon
  frag: { upright: true, nodes: /^(?!.*\.001)/, detail: true }, // M67 (FJH)
  flash: { upright: true, nodes: /low\.001/, detail: true }, // M84 (vanillatography)
  smoke: { upright: true, nodes: /PainterExport_Smoke/, detail: true, erase: { SmokeGrenade: [[130, 217, 157, 60, 130, 285]] } }, // M18 (vanillatography), Aufdruck „RED“ entfernt
  fire: { upright: true, detail: true }, // Incendiary Grenade (R.Linden)
  marksman: { muzzle: '-Z', grip: [0.36, 0.45] },
  // Untexturierte Modelle bekommen PBR-Farben (Name des Quellmaterials → [Farbe sRGB, Rauheit, Metall])
  p9: { muzzle: '+Z', grip: [0.21, 0.5], opaque: true, detail: true }, // H&K USP (Urpo)
  wasp: { muzzle: '+X', grip: [0.32, 0.54], simplify: 0.25, brightness: 0.5 }, // Originaltextur fast weiß (Chrom)
  breacher: { muzzle: '+X', grip: [0.26, 0.4], simplify: 0.3 },
  ak: { muzzle: '+X', grip: [0.33, 0.4], detail: true }, // AK-47 (billyjackman3d)
  m4: { muzzle: '-X', grip: [0.33, 0.42], detail: true }, // M4A1 (TORI106)
  // Kar98k ohne Zielfernrohr – das Fernrohr ergänzt weaponModels.ts (scope: [Höhe, hinten, vorne] in Längeneinheiten)
  scout: { muzzle: '+X', grip: [0.28, 0.45], simplify: 0.5, scope: [0.114, 0.02, -0.3] },
};

const atlas = makeAtlas(sharp);

/**
 * Entfernt Aufdrucke/Gravuren in allen Texturen eines Materials. Rechteck in Pixeln bei 1024er Textur:
 * [x, y, b, h] füllt zeilenweise zwischen linkem und rechtem Rand, [x, y, b, h, qx, qy] kopiert die Stelle ab (qx, qy).
 */
async function erase(mat, rects) {
  for (const tex of new Set([mat.getBaseColorTexture(), mat.getMetallicRoughnessTexture(), mat.getNormalTexture(), mat.getOcclusionTexture()])) {
    if (!tex) continue;
    const { data, info } = await sharp(tex.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const { width: w, channels: c } = info;
    const k = w / 1024;
    const orig = Buffer.from(data);
    for (const rect of rects) {
      const [x, y, b, h, qx, qy] = rect.map((v) => v !== undefined && Math.round(v * k));
      // Randfarbe: Mittel aus 3×5 Pixeln, damit einzelne Kratzer keine Streifen ziehen
      const edge = (ex, ey, ch) => {
        let sum = 0,
          n = 0;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const yy = Math.min(info.height - 1, Math.max(0, ey + dy));
            (sum += orig[(yy * w + Math.min(w - 1, Math.max(0, ex + dx))) * c + ch]), n++;
          }
        return sum / n;
      };
      for (let j = 0; j < h; j++)
        for (let i = 0; i < b; i++)
          for (let ch = 0; ch < c; ch++) {
            const t = (i + 0.5) / b;
            const v = qx !== undefined ? orig[((qy + j) * w + qx + i) * c + ch] : edge(x - 2, y + j, ch) * (1 - t) + edge(x + b + 1, y + j, ch) * t;
            data[((y + j) * w + x + i) * c + ch] = Math.round(v);
          }
    }
    tex.setImage(await sharp(data, { raw: info }).png().toBuffer()).setMimeType('image/png');
  }
}

const src = process.argv[2];
if (!src) {
  console.error('Ordner mit den GLB-Dateien angeben');
  process.exit(1);
}
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../apps/web/public/assets/weapons');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ sharp });

const only = process.argv.slice(3);
for (const [id, cfg] of Object.entries(GUNS)) {
  if (only.length && !only.includes(id)) continue;
  const doc = await io.read(path.join(src, `${id}.glb`));
  const root = doc.getRoot();
  for (const s of root.listSkins()) s.dispose();
  for (const a of root.listAnimations()) a.dispose();
  if (cfg.nodes) for (const n of root.listNodes()) if (n.getMesh() && !cfg.nodes.test(n.getName())) n.setMesh(null);
  for (const mat of root.listMaterials()) if (cfg.erase?.[mat.getName()]) await erase(mat, cfg.erase[mat.getName()]);
  await doc.transform(metalRough());
  // Spiegelungs-Erweiterungen (aus der Spec/Gloss-Umrechnung) nicht nötig – entfernen
  for (const ext of root.listExtensionsUsed()) if (ext.extensionName === 'KHR_materials_specular' || ext.extensionName === 'KHR_materials_ior') ext.dispose();
  await doc.transform(dedup(), prune());
  // Weltmatrizen in die Geometrie backen
  await doc.transform(flatten());
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    transformMesh(mesh, node.getWorldMatrix());
    if (cfg.roll) {
      const [cr, sr] = [Math.cos((cfg.roll * Math.PI) / 180), Math.sin((cfg.roll * Math.PI) / 180)];
      transformMesh(mesh, [cr, sr, 0, 0, -sr, cr, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    }
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  // Untexturierte Modelle einfärben (vor join, damit die Teile ihre Farben behalten)
  if (cfg.paint) {
    for (const mat of root.listMaterials()) {
      const [hex, rough, metal] = cfg.paint[mat.getName()] ?? cfg.paint.default;
      const lin = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => Math.pow(c / 255, 2.2));
      mat.setBaseColorFactor([...lin, 1]).setRoughnessFactor(rough).setMetallicFactor(metal).setBaseColorTexture(null).setMetallicRoughnessTexture(null);
    }
    await doc.transform(dedup(), prune());
  }
  // Undurchsichtig erzwingen (manche Quellen markieren alles als BLEND → Sortierfehler in der Ego-Ansicht)
  if (cfg.opaque) for (const m of root.listMaterials()) m.setAlphaMode('OPAQUE');
  await atlas(doc, id, { detail: !!cfg.detail });
  await doc.transform(prune());
  if (cfg.parts) {
    const nodes = root.listNodes().filter((n) => n.getMesh());
    for (const n of nodes) {
      const part = Object.keys(cfg.parts).find((k) => cfg.parts[k].test(n.getName()));
      n.setExtras({ part }).setName('');
      n.getMesh().setName('');
    }
    for (const part of Object.keys(cfg.parts)) {
      const own = nodes.filter((n) => n.getExtras().part === part);
      if (!own.length) throw new Error(`${id}: Teil „${part}“ fehlt`);
      const prims = own.flatMap((n) => n.getMesh().listPrimitives());
      const mesh = doc.createMesh('').addPrimitive(prims.length > 1 ? joinPrimitives(prims) : prims[0]);
      const node = doc.createNode(part).setMesh(mesh);
      (root.getDefaultScene() ?? root.listScenes()[0]).addChild(node);
      for (const n of own) n.dispose();
    }
    for (const n of nodes) if (!n.isDisposed()) n.setExtras({});
    await doc.transform(prune());
  }
  await doc.transform(join({ keepNamed: !!cfg.parts }), weld(), dedup(), prune(), unpartition());
  if (cfg.simplify) {
    await MeshoptSimplifier.ready;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: cfg.simplify, error: 0.0008 }), prune());
  }

  // Bounding-Box
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const p = prim.getAttribute('POSITION');
      const v = [0, 0, 0];
      for (let i = 0; i < p.getCount(); i++) {
        p.getElement(i, v);
        for (let k = 0; k < 3; k++) (min[k] = Math.min(min[k], v[k])), (max[k] = Math.max(max[k], v[k]));
      }
    }
  // Achse: Mündungsrichtung → -Z
  // Granaten: keine Drehung, Höhe 1, Ursprung in der Mitte
  if (cfg.upright) cfg.grip = [0.5, 0.5];
  const ax = cfg.muzzle?.[1] === 'X' ? 0 : 2;
  const sgn = cfg.muzzle?.[0] === '+' ? 1 : -1;
  const len = cfg.upright ? max[1] - min[1] : max[ax] - min[ax];
  const rear = sgn > 0 ? min[ax] : max[ax];
  const gA = cfg.upright ? (min[ax] + max[ax]) / 2 : rear + sgn * len * cfg.grip[0];
  const gY = min[1] + (max[1] - min[1]) * cfg.grip[1];
  const other = ax === 0 ? 2 : 0;
  const mid = (min[other] + max[other]) / 2;
  // neue Koordinaten: z' = -(a - gA)·sgn / len ; x' = seitlich ; y' = (y - gY)/len
  const toNew = (v) => {
    const a = v[ax],
      o = v[other];
    // reine Drehung um Y (keine Spiegelung)
    const z = (-(a - gA) * sgn) / len;
    const x = ((ax === 0 ? o - mid : -(o - mid)) * sgn) / len;
    return [x, (v[1] - gY) / len, z];
  };
  let mzY = 0,
    mzN = 0;
  const front = sgn > 0 ? max[ax] : min[ax];
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const p = prim.getAttribute('POSITION');
      const n = prim.getAttribute('NORMAL');
      const v = [0, 0, 0];
      for (let i = 0; i < p.getCount(); i++) {
        p.getElement(i, v);
        if (Math.abs(v[ax] - front) < len * 0.015) (mzY += v[1]), mzN++;
        p.setElement(i, toNew(v));
        if (n) {
          n.getElement(i, v);
          const a = v[ax],
            o = v[other];
          const nn = [ax === 0 ? o * sgn : -o * sgn, v[1], -a * sgn];
          n.setElement(i, nn);
        }
      }
      const t = prim.getAttribute('TANGENT');
      if (t) {
        const v4 = [0, 0, 0, 0];
        for (let i = 0; i < t.getCount(); i++) {
          t.getElement(i, v4);
          const a = v4[ax],
            o = v4[other];
          t.setElement(i, [ax === 0 ? o * sgn : -o * sgn, v4[1], -a * sgn, v4[3]]);
        }
      }
    }
  const muzzle = cfg.upright ? [0, 0.5, 0] : [0, mzN ? (mzY / mzN - gY) / len : 0.05, -(1 - cfg.grip[0])];
  const scene = root.listScenes()[0] ?? root.getDefaultScene();
  const mzNode = doc.createNode('muzzle').setTranslation(muzzle);
  scene.addChild(mzNode);
  // Texturen verkleinern (Atlanten dürfen größer sein)
  const big = root.listMaterials().some((m) => m.getName() === 'atlas');
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: big ? [2048, 2048] : [1024, 1024], slots: /^baseColor/, quality: 85 }),
    textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: big ? [1024, 1024] : [512, 512], slots: /^(?!baseColor)/, quality: 85 }),
  );
  // Optional entsättigen/abdunkeln (Grundfarbe), z. B. wenn die Originaltextur unpassend eingefärbt ist
  if (cfg.saturation !== undefined || cfg.brightness !== undefined) {
    for (const mat of root.listMaterials()) {
      const tex = mat.getBaseColorTexture();
      if (!tex || tex.getExtras().desat) continue;
      tex.setImage(await sharp(tex.getImage()).modulate({ saturation: cfg.saturation ?? 1, brightness: cfg.brightness ?? 1 }).jpeg({ quality: 85 }).toBuffer());
      tex.setExtras({ desat: true });
    }
  }
  // Tangenten verwerfen: nach Vereinfachen/Verschweißen können sie parallel zur Normale liegen (Bitangente 0 → NaN);
  // three.js berechnet den Tangentenraum dann per Ableitung im Shader
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setAttribute('TANGENT', null);
  // keepLeaves: sonst entfernt prune den leeren Knoten „muzzle“
  await doc.transform(prune({ keepLeaves: true }));
  // Vertex-Daten quantisieren (KHR_mesh_quantization, halbiert die Größe)
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14, quantizationVolume: cfg.parts ? 'scene' : 'mesh' }));
  root.getAsset().extras = cfg.scope ? { textured: true, scope: cfg.scope } : { textured: true };
  // Bilder als Dateien, Puffer eingebettet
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
  console.log(id, `${Math.round(tris)} Dreiecke`, `${(txt.length / 1024).toFixed(0)} KB + Texturen ${(bytes / 1024).toFixed(0)} KB (${n})`, 'Mündung', muzzle.map((v) => v.toFixed(3)).join(','));
}
