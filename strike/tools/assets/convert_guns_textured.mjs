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

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { metalRough, dedup, prune, flatten, join, weld, textureCompress, transformMesh, unpartition, quantize, simplify } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const sharp = require('sharp');

/**
 * muzzle: Richtung der Mündung im Quellmodell; grip: [Anteil der Länge von hinten, Anteil der Höhe von unten]
 * Quelle: Objaverse-UID (Sketchfab-Modell), Autor und Lizenz stehen in CREDITS.md.
 */
const GUNS = {
  vector45: { muzzle: '+X', grip: [0.2, 0.42] },
  magnum: { muzzle: '+Z', grip: [0.12, 0.45] },
  mako: { muzzle: '+X', grip: [0.4, 0.42] },
  falcon: { muzzle: '+X', grip: [0.47, 0.38] },
  awm: { muzzle: '+X', grip: [0.27, 0.45] },
  tempest: { muzzle: '+X', grip: [0.22, 0.45], saturation: 0.15 }, // Originaltextur hat violette Flächen
  marksman: { muzzle: '-Z', grip: [0.36, 0.45] },
  // Untexturierte Modelle bekommen PBR-Farben (Name des Quellmaterials → [Farbe sRGB, Rauheit, Metall])
  p9: { muzzle: '-X', grip: [0.19, 0.55], paint: { default: [0x1c1d1f, 0.62, 0.05], Slider: [0x2a2c2f, 0.42, 0.7], Pipe: [0x3a3c40, 0.35, 0.85] } },
  wasp: { muzzle: '+X', grip: [0.32, 0.54], simplify: 0.25, brightness: 0.5 }, // Originaltextur fast weiß (Chrom)
  breacher: { muzzle: '+X', grip: [0.26, 0.4], simplify: 0.3 },
  ak: { muzzle: '-X', grip: [0.31, 0.4], paint: { default: [0x6f5f45, 0.6, 0.15] } },
  m4: { muzzle: '-Z', grip: [0.26, 0.43], paint: { default: [0x26272a, 0.5, 0.45] } },
  // Kar98k ohne Zielfernrohr – das Fernrohr ergänzt weaponModels.ts (scope: [Höhe, hinten, vorne] in Längeneinheiten)
  scout: { muzzle: '+X', grip: [0.28, 0.45], simplify: 0.5, scope: [0.05, 0.02, -0.3] },
};

/**
 * Fasst alle Materialien eines Modells zu einem zusammen: Texturen je Kanal (Grundfarbe, Normalen,
 * Rauheit/Metall) werden in ein Raster-Atlas gepackt, UVs entsprechend umgerechnet, Faktoren eingebacken.
 * Ergebnis: höchstens 3 Bilddateien und ein Draw Call je Waffe. Unsichtbare (Alpha 0) Teile entfallen.
 */
async function atlas(doc, id) {
  const root = doc.getRoot();
  const prims = [];
  for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prims.push(prim);
  for (const prim of prims) {
    const m = prim.getMaterial();
    if (m && m.getAlphaMode() === 'BLEND' && m.getBaseColorFactor()[3] < 0.05) prim.dispose();
  }
  const live = prims.filter((p) => !p.isDisposed());
  const mats = [...new Set(live.map((p) => p.getMaterial()).filter(Boolean))].filter((m) => m.getAlphaMode() !== 'BLEND');
  if (mats.length < 2 && !mats.some((m) => m.getOcclusionTexture())) return;
  const g = Math.ceil(Math.sqrt(mats.length));
  const S = g <= 2 ? 1024 : g === 3 ? 1536 : 2048;
  const hasN = mats.some((m) => m.getNormalTexture());
  const lin2s = (c) => Math.round(255 * Math.pow(Math.min(1, Math.max(0, c)), 1 / 2.2));
  async function build(size, cellImg, bg = { r: 128, g: 128, b: 128 }) {
    const c = Math.floor(size / g);
    const pad = Math.max(2, Math.round(c * 0.012));
    const parts = [];
    for (let i = 0; i < mats.length; i++) {
      const inner = c - 2 * pad;
      const img = await cellImg(mats[i], inner);
      const buf = await img.resize(inner, inner, { fit: 'fill' }).extend({ top: pad, bottom: pad, left: pad, right: pad, extendWith: 'copy' }).removeAlpha().png().toBuffer();
      parts.push({ input: buf, left: (i % g) * c, top: Math.floor(i / g) * c });
    }
    return sharp({ create: { width: size, height: size, channels: 3, background: bg } }).composite(parts).jpeg({ quality: 88 }).toBuffer();
  }
  // Bild als 3-kanaliges RGB (auch Graustufen-Quellen), damit linear() je Kanal wirkt
  async function rgb(img, n) {
    const { data, info } = await sharp(img).resize(n, n, { fit: 'fill' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let d = data;
    if (info.channels === 1) {
      d = Buffer.alloc(n * n * 3);
      for (let i = 0; i < n * n; i++) d[i * 3] = d[i * 3 + 1] = d[i * 3 + 2] = data[i];
    }
    return sharp(d, { raw: { width: n, height: n, channels: 3 } });
  }
  const solid = (r, gg, b) => sharp({ create: { width: 8, height: 8, channels: 3, background: { r, g: gg, b } } });
  const base = await build(S, async (m, n) => {
    const f = m.getBaseColorFactor();
    const t = m.getBaseColorTexture();
    if (!t) return solid(lin2s(f[0]), lin2s(f[1]), lin2s(f[2]));
    const k = [0, 1, 2].map((i) => Math.pow(f[i], 1 / 2.2));
    return sharp(await (await rgb(t.getImage(), n)).linear(k, [0, 0, 0]).png().toBuffer());
  });
  const mr = await build(S / 2, async (m, n) => {
    const t = m.getMetallicRoughnessTexture();
    const r = m.getRoughnessFactor(), me = m.getMetallicFactor();
    if (!t) return solid(255, Math.round(255 * r), Math.round(255 * me));
    return sharp(await (await rgb(t.getImage(), n)).linear([1, r, me], [0, 0, 0]).png().toBuffer());
  });
  const nrm = hasN
    ? await build(S / 2, async (m, n) => {
        const t = m.getNormalTexture();
        return t ? sharp(await (await rgb(t.getImage(), n)).png().toBuffer()) : solid(128, 128, 255);
      }, { r: 128, g: 128, b: 255 }) // leere Zellen: flache Normale (Grau wäre der Nullvektor → NaN im Shader)
    : null;
  // UVs in die Zellen umrechnen
  const c = 1 / g;
  const padF = Math.max(2, Math.round((S / g) * 0.012)) / S;
  let clamped = 0;
  for (const prim of live) {
    const i = mats.indexOf(prim.getMaterial());
    if (i < 0) continue;
    const pos = prim.getAttribute('POSITION');
    const src = prim.getAttribute('TEXCOORD_0');
    const out = new Float32Array(pos.getCount() * 2);
    const cx = (i % g) * c + padF, cy = Math.floor(i / g) * c + padF, w = c - 2 * padF;
    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity;
    const uv = [0.5, 0.5];
    if (src) for (let k = 0; k < src.getCount(); k++) { src.getElement(k, uv); uMin = Math.min(uMin, uv[0]); uMax = Math.max(uMax, uv[0]); vMin = Math.min(vMin, uv[1]); vMax = Math.max(vMax, uv[1]); }
    const offU = src && Math.floor(uMin) === Math.floor(uMax - 1e-6) ? Math.floor(uMin) : 0;
    const offV = src && Math.floor(vMin) === Math.floor(vMax - 1e-6) ? Math.floor(vMin) : 0;
    for (let k = 0; k < pos.getCount(); k++) {
      if (src) src.getElement(k, uv);
      let u = uv[0] - offU, v = uv[1] - offV;
      if (u < -0.001 || u > 1.001 || v < -0.001 || v > 1.001) clamped++;
      u = Math.min(1, Math.max(0, u)); v = Math.min(1, Math.max(0, v));
      out[k * 2] = cx + u * w;
      out[k * 2 + 1] = cy + v * w;
    }
    prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(out).setBuffer(root.listBuffers()[0]));
  }
  const tex = (buf, name) => doc.createTexture(name).setImage(buf).setMimeType('image/jpeg');
  const mat = doc.createMaterial('atlas').setBaseColorTexture(tex(base, 'base')).setMetallicRoughnessTexture(tex(mr, 'mr')).setRoughnessFactor(1).setMetallicFactor(1).setDoubleSided(mats.some((m) => m.getDoubleSided()));
  if (nrm) mat.setNormalTexture(tex(nrm, 'normal'));
  for (const ti of [mat.getBaseColorTextureInfo(), mat.getMetallicRoughnessTextureInfo(), mat.getNormalTextureInfo()]) ti?.setWrapS(33071).setWrapT(33071);
  for (const prim of live) if (mats.includes(prim.getMaterial())) prim.setMaterial(mat);
  for (const m of mats) m.dispose();
  console.log(id, `Atlas ${mats.length} Materialien → ${S}px (${g}×${g})`, clamped ? `${clamped} UVs geklemmt` : '');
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
  await atlas(doc, id);
  await doc.transform(prune());
  await doc.transform(join({ keepNamed: false }), weld(), dedup(), prune(), unpartition());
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
  const ax = cfg.muzzle[1] === 'X' ? 0 : 2;
  const sgn = cfg.muzzle[0] === '+' ? 1 : -1;
  const len = max[ax] - min[ax];
  const rear = sgn > 0 ? min[ax] : max[ax];
  const gA = rear + sgn * len * cfg.grip[0];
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
  const muzzle = [0, mzN ? (mzY / mzN - gY) / len : 0.05, -(1 - cfg.grip[0])];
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
  await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }));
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
