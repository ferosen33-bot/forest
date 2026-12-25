/**
 * Pflanzen für Terrarium (Sketchfab, CC BY 4.0 – Autoren in CREDITS.md): mehrere Pflanzen in einer Datei, je ein
 * benannter Knoten. Ursprung unten in der Mitte, Y oben, Meter. Bilder und Alpha-Masken liegen im Puffer der Datei.
 *
 *   node <repo>/strike/tools/assets/convert_garden.mjs <Quellordner>   (Module aus dem aktuellen Verzeichnis)
 * Quellordner: tree.glb („Tree GN“, TechArtBGN), pack.glb („Tropical Plants Pack M02P“, MozzarellaARC),
 *   ivy.glb („Ivy“, Daniel Gryningstjerna), taro.glb („Taro“, The_Structure_World), elephant.glb („Elephant Ear Plant“,
 *   BANDANNA), brom.glb („BROMELIADS PLANTS“, wasis007), lettuce.glb („Lettuce“, SirWyrm)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO, Document } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { prune, dedup, weld, quantize, unpartition, metalRough, simplifyPrimitive } = require('@gltf-transform/functions');
const { MeshoptSimplifier } = require('meshoptimizer');
const sharp = require('sharp');
await MeshoptSimplifier.ready;

/**
 * keep: Netze der Pflanze; height: auf diese Höhe skalieren (sonst Maßstab der Quelle); hang: Ursprung oben (hängt herab);
 * leaf: Bildgröße des Laubs; clear: Teile unter dieser Höhe entfernen (Lianen auf Kopfhöhe); tris: auf so viele Dreiecke vereinfachen
 */
const FILES = {
  jungletree: { '': { src: 'tree', keep: /Cluster|Vines|Bark|Cortex/, height: 12.6, leaf: 1024, clear: { test: /Vines/, y: 2.6 }, trunk: /Bark/, opaque: /Bark/ } },
  flora: {
    ...Object.fromEntries([1, 2, 3].map((n) => [`palm_${n}`, { src: 'pack', keep: new RegExp(`Palm_B08${n}`), trunk: /B08b/, leaf: 1024 }])),
    ...Object.fromEntries([1, 2].map((n) => [`banana_${n}`, { src: 'pack', keep: new RegExp(`Banana_B09${n}`), trunk: /B09b/, leaf: 1024 }])),
    ...Object.fromEntries([1, 2, 3, 4].map((n) => [`monstera_${n}`, { src: 'pack', keep: new RegExp(`Monstera_B07${n}_`), trunk: /B07b/, leaf: 1024 }])),
    ...Object.fromEntries([1, 2, 3].map((n) => [`fern_${n}`, { src: 'pack', keep: new RegExp(`Fern_B05${n}2`), leaf: 512 }])),
    taro: { src: 'taro', keep: /./, height: 1.15, leaf: 512, cutout: true },
    alocasia: { src: 'elephant', keep: /./, height: 1.35, leaf: 512 },
    bromeliad: { src: 'brom', keep: /./, height: 0.42, leaf: 512, tris: 2600, solid: true },
    lettuce: { src: 'lettuce', keep: /./, height: 0.2, leaf: 256 },
    ivy: { src: 'ivy', keep: /./, height: 2.4, leaf: 1024, hang: true },
  },
};

const srcDir = process.argv[2];
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../apps/web/public/assets/props');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const sources = new Map();
const source = async (id) => {
  if (!sources.has(id)) {
    const d = await io.read(path.join(srcDir, `${id}.glb`));
    await d.transform(metalRough());
    sources.set(id, d);
  }
  return sources.get(id);
};

for (const [file, plants] of Object.entries(FILES)) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene();
  const masks = [];
  const mats = new Map();

  /** Material übernehmen: Farbe als JPEG (unter durchsichtigen Stellen aufgefüllt), Alpha als eigene Graustufen-Maske */
  const material = async (key, m, cfg) => {
    if (mats.has(key)) return mats.get(key);
    const img = sharp(m.getBaseColorTexture().getImage());
    const { data, info } = await img.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let holes = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] < 128) holes++;
    const leaf = !cfg.solid && !(cfg.opaque && cfg.opaque.test(m.getName())) && holes > data.length / 4 / 200;
    const size = leaf ? cfg.leaf : 512;
    const o = doc.createMaterial(m.getName()).setMetallicFactor(0).setRoughnessFactor(leaf ? 0.6 : 0.88).setDoubleSided(leaf || !!cfg.solid);
    if (leaf) {
      const s = [0, 0, 0];
      let c = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) (c++, (s[0] += data[i]), (s[1] += data[i + 1]), (s[2] += data[i + 2]));
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] < 60) for (let k = 0; k < 3; k++) data[i + k] = s[k] / c;
      masks.push(await img.clone().ensureAlpha().extractChannel(3).resize(size, size, { fit: 'fill' }).jpeg({ quality: 86 }).toBuffer());
      o.setExtras({ alphaImage: masks.length - 1 });
    }
    const jpg = await sharp(await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).removeAlpha().png().toBuffer())
      .resize(Math.min(info.width, size), Math.min(info.height, size), { fit: 'fill' }).jpeg({ quality: 84 }).toBuffer();
    o.setBaseColorTexture(doc.createTexture(key).setImage(new Uint8Array(jpg)).setMimeType('image/jpeg'));
    const nm = m.getNormalTexture();
    if (nm && !leaf) o.setNormalTexture(doc.createTexture(`${key}_n`).setImage(new Uint8Array(await sharp(nm.getImage()).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).removeAlpha().jpeg({ quality: 84 }).toBuffer())).setMimeType('image/jpeg'));
    console.log(`  ${file}:${key} ${leaf ? 'Laub' : 'fest'} ${info.width}→${size}`);
    mats.set(key, o);
    return o;
  };

  for (const [name, cfg] of Object.entries(plants)) {
    const src = await source(cfg.src);
    // Dreiecke je Material in Weltkoordinaten sammeln
    const parts = new Map();
    for (const n of src.getRoot().listNodes()) {
      const mesh = n.getMesh();
      if (!mesh || !cfg.keep.test(n.getName())) continue;
      const M = n.getWorldMatrix();
      for (const p of mesh.listPrimitives()) {
        const pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL'), uv = p.getAttribute('TEXCOORD_0'), idx = p.getIndices();
        const mat = p.getMaterial();
        if (!mat?.getBaseColorTexture()) continue;
        const id = mat.getName() || cfg.src;
        const part = parts.get(id) ?? { mat, trunk: !cfg.trunk || cfg.trunk.test(id), vines: !!cfg.clear?.test.test(id), P: [], N: [], U: [], I: [] };
        parts.set(id, part);
        const base = part.P.length / 3, v = [0, 0, 0], q = [0, 0];
        for (let i = 0; i < pos.getCount(); i++) {
          pos.getElement(i, v);
          part.P.push(M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]);
          nor.getElement(i, v);
          const a = M[0] * v[0] + M[4] * v[1] + M[8] * v[2], b = M[1] * v[0] + M[5] * v[1] + M[9] * v[2], c = M[2] * v[0] + M[6] * v[1] + M[10] * v[2], l = Math.hypot(a, b, c) || 1;
          part.N.push(a / l, b / l, c / l);
          uv.getElement(i, q);
          part.U.push(q[0], q[1]);
        }
        const count = idx ? idx.getCount() : pos.getCount();
        for (let i = 0; i < count; i++) part.I.push(base + (idx ? idx.getScalar(i) : i));
      }
    }
    if (!parts.size) throw new Error(`${name}: keine Netze`);
    const all = [...parts.values()];
    const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9];
    for (const p of all) for (let i = 0; i < p.P.length; i++) (lo[i % 3] = Math.min(lo[i % 3], p.P[i])), (hi[i % 3] = Math.max(hi[i % 3], p.P[i]));
    const k = cfg.height ? cfg.height / (hi[1] - lo[1]) : 1;
    // Fußpunkt: Mitte des Stamms knapp über dem Boden, sonst Mitte der Pflanze
    let bx = (lo[0] + hi[0]) / 2, bz = (lo[2] + hi[2]) / 2;
    const y0 = cfg.hang ? hi[1] : Math.min(...all.filter((p) => p.trunk).map((p) => p.P.reduce((m, v, i) => (i % 3 === 1 ? Math.min(m, v) : m), 9e9)));
    if (cfg.trunk) {
      let sx = 0, sz = 0, n = 0;
      for (const p of all) if (p.trunk) for (let i = 0; i < p.P.length; i += 3) if (p.P[i + 1] < y0 + 0.25 / k) (sx += p.P[i]), (sz += p.P[i + 2]), n++;
      (bx = sx / n), (bz = sz / n);
    }
    const node = doc.createNode(name || file);
    scene.addChild(node);
    const mesh = doc.createMesh(name || file);
    node.setMesh(mesh);
    let tris = 0;
    for (const [id, p] of parts) {
      for (let i = 0; i < p.P.length; i += 3) (p.P[i] = (p.P[i] - bx) * k), (p.P[i + 1] = (p.P[i + 1] - y0) * k), (p.P[i + 2] = (p.P[i + 2] - bz) * k);
      if (p.vines) {
        const I = [];
        for (let t = 0; t < p.I.length; t += 3) if (Math.min(p.P[p.I[t] * 3 + 1], p.P[p.I[t + 1] * 3 + 1], p.P[p.I[t + 2] * 3 + 1]) > cfg.clear.y) I.push(p.I[t], p.I[t + 1], p.I[t + 2]);
        p.I = I;
      }
      const prim = doc.createPrimitive()
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p.P)).setBuffer(buf))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(p.N)).setBuffer(buf))
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(p.U)).setBuffer(buf))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(p.I)).setBuffer(buf))
        .setMaterial(await material(`${cfg.src}_${id}`.replace(/[^\w]/g, '_'), p.mat, cfg));
      mesh.addPrimitive(prim);
      if (cfg.tris) {
        await doc.transform(weld());
        simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: cfg.tris / (p.I.length / 3), error: 0.02 });
      }
      tris += prim.getIndices().getCount() / 3;
      if (cfg.trunk && p.trunk) {
        // Halbmesser des Stamms je Höhe (Abgleich mit der Kollision)
        const r = [0.1, 0.4, 0.8, 1.2, 1.8, 2.4].map((h) => { let m = 0; for (let i = 0; i < p.P.length; i += 3) if (Math.abs(p.P[i + 1] - h) < 0.15) m = Math.max(m, Math.hypot(p.P[i], p.P[i + 2])); return `${h}:${m.toFixed(2)}`; });
        console.log('   Stamm', r.join(' '));
      }
    }
    console.log(`${name || file}: ${tris} Dreiecke, ${((hi[0] - lo[0]) * k).toFixed(2)} × ${((hi[1] - lo[1]) * k).toFixed(2)} × ${((hi[2] - lo[2]) * k).toFixed(2)} m`);
  }
  await doc.transform(weld(), dedup(), prune({ keepExtras: true }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }), unpartition());
  const glb = await io.writeBinary(doc);
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength), len = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len)));
  let bin = Buffer.from(glb.slice(28 + len, 28 + len + dv.getUint32(20 + len, true)));
  const views = masks.map((mask) => {
    bin = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
    json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: mask.length });
    bin = Buffer.concat([bin, mask]);
    return json.bufferViews.length - 1;
  });
  for (const m of json.materials) if (m.extras?.alphaImage !== undefined) m.extras = { alphaView: views[m.extras.alphaImage] };
  json.buffers = [{ byteLength: bin.length, uri: 'data:application/octet-stream;base64,' + bin.toString('base64') }];
  const text = JSON.stringify(json);
  fs.writeFileSync(path.join(out, `${file}.gltf.json`), text);
  console.log(file, (text.length / 1e6).toFixed(2), 'MB');
}
