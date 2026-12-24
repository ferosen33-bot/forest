/**
 * Bäume für die Maps (Sketchfab, CC BY 4.0 – Autoren in CREDITS.md): Ursprung unten in der Stammmitte, Y oben, Meter.
 * Laub behält seine Transparenz: Farbe als JPEG, Alpha-Maske als eigenes Graustufen-JPEG (`<id>_<n>_a.jpg`).
 *
 *   node <repo>/strike/tools/assets/convert_trees.mjs <Quellordner>   (Module aus dem aktuellen Verzeichnis)
 * Weitere Argumente: nur diese Bäume umwandeln.
 * Quellordner: palm.glb („Date Palm“, evolveduk), pine.glb („Snow Pine Tree and Bush Pack LOWPOLY“, evan4129),
 *   sakura.glb („Sakura Tree 01 - Low Poly Model“, Jogoss), acacia.glb („Acacia tree“, evolveduk), birch.glb („Birch tree“, evolveduk)
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { prune, dedup, flatten, join, weld, transformMesh, quantize, unpartition } = require('@gltf-transform/functions');
const sharp = require('sharp');

const TREES = {
  // Stamm im Spiel so dick wie seine Kollisionsbox (0,5 m); das Modell ist schlanker
  palm: { src: 'palm.glb', keep: /^Tree_/, thick: { test: /^Tree_[02]_/, k: 1.55 } },
  // Äste beginnen erst über Kopfhöhe, damit niemand im Laub unsichtbar steht (der Server sieht hindurch)
  pine_a: { src: 'pine.glb', keep: /^SnowTree1_/, lift: 1.5, thick: { test: /Trunk/, k: 1.6 } },
  pine_b: { src: 'pine.glb', keep: /^SnowTree2_/, lift: 1.5, thick: { test: /Trunk/, k: 1.25 }, sameTextures: 'pine_a' },
  // height: auf diese Höhe skalieren; embed: Bilder (auch die Alpha-Maske) in der .gltf.json statt daneben
  sakura: { src: 'sakura.glb', keep: /./, height: 6.6, lift: 0.35, thick: { test: /Bark/, k: 1.0 }, embed: true, leafTex: 512, blossom: true },
  acacia: { src: 'acacia.glb', keep: /./, height: 6.4, thick: { test: /bark/, k: 1.5 }, embed: true },
  birch: { src: 'birch.glb', keep: /./, height: 9, lift: 0.8, thick: { test: /bark/, k: 1.6 }, embed: true },
};
const only = process.argv.slice(3);
/** GLB in JSON und Puffer zerlegen: So liegen die Bilder im Puffer der .gltf.json */
function glbParts(glb) {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
  const len = dv.getUint32(12, true);
  return { json: JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + len))), resources: { 'embed.bin': glb.slice(28 + len, 28 + len + dv.getUint32(20 + len, true)) } };
}

const srcDir = process.argv[2];
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../apps/web/public/assets/props');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

for (const [id, cfg] of Object.entries(TREES)) {
  if (only.length && !only.includes(id)) continue;
  const doc = await io.read(path.join(srcDir, cfg.src));
  const root = doc.getRoot();
  for (const n of root.listNodes()) if (n.getMesh() && !cfg.keep.test(n.getName())) n.setMesh(null);
  await doc.transform(prune(), dedup(), flatten());
  let base = [0, 0, 0],
    y0 = Infinity,
    cnt = 0;
  const v = [0, 0, 0];
  const thick = new Set();
  for (const n of root.listNodes()) {
    const mesh = n.getMesh();
    if (!mesh) continue;
    if (cfg.thick.test.test(n.getName())) thick.add(mesh);
    transformMesh(mesh, n.getWorldMatrix());
    n.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  const each = (fn, only) => {
    for (const mesh of root.listMeshes())
      for (const p of mesh.listPrimitives()) {
        if (only && !only.has(mesh)) continue;
        const a = p.getAttribute('POSITION');
        for (let i = 0; i < a.getCount(); i++) (a.getElement(i, v), fn(v, mesh) !== false && a.setElement(i, v));
      }
  };
  if (cfg.height) {
    let lo = Infinity,
      hi = -Infinity;
    each((p) => ((lo = Math.min(lo, p[1])), (hi = Math.max(hi, p[1])), false));
    const k = cfg.height / (hi - lo);
    each((p) => void ((p[0] *= k), (p[1] *= k), (p[2] *= k)));
  }
  each((p) => ((y0 = Math.min(y0, p[1])), false), thick);
  each((p) => (p[1] < y0 + 0.35 && ((base[0] += p[0]), (base[2] += p[2]), cnt++), false), thick);
  base = [base[0] / cnt, y0, base[2] / cnt];
  each((p, m) => {
    for (let k = 0; k < 3; k++) p[k] -= base[k];
    if (thick.has(m)) {
      // nur der Stamm selbst wird dicker, Äste (weiter außen) wandern unverzerrt mit
      const r = Math.hypot(p[0], p[2]) || 1,
        f = r < 0.35 ? cfg.thick.k : 1 + ((cfg.thick.k - 1) * 0.35) / r;
      p[0] *= f;
      p[2] *= f;
    }
    if (cfg.lift && p[1] > 0.12) p[1] += cfg.lift;
  });
  const alphas = [],
    masks = [];
  let n = 0;
  for (const m of root.listMaterials()) {
    m.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setMetallicFactor(0).setRoughnessFactor(0.85);
    for (const e of m.listExtensions()) e.dispose();
    const leaf = m.getAlphaMode() !== 'OPAQUE';
    const map = m.getBaseColorTexture();
    if (map) {
      const img = sharp(map.getImage());
      const max = leaf ? (cfg.leafTex ?? 1024) : 512;
      if (leaf) {
        const mask = await img.clone().ensureAlpha().extractChannel(3).resize(max, max, { fit: 'fill' }).jpeg({ quality: 88 }).toBuffer();
        if (cfg.embed) masks.push(mask);
        else fs.writeFileSync(path.join(out, `${id}_${n}_a.jpg`), mask);
        m.setExtras(cfg.embed ? { alphaImage: masks.length - 1 } : { alpha: `${id}_${n}_a.jpg` });
        alphas.push(n);
      }
      // Farbe unter durchsichtigen Stellen auffüllen, sonst gibt es dunkle Ränder am Laub
      let buf = img.clone().removeAlpha();
      if (leaf) {
        const { data, info } = await img.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        const s = [0, 0, 0];
        let c = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) (c++, (s[0] += data[i]), (s[1] += data[i + 1]), (s[2] += data[i + 2]));
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] < 60) for (let k = 0; k < 3; k++) data[i + k] = s[k] / c;
        buf = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).removeAlpha();
      }
      const { width, height } = await sharp(map.getImage()).metadata();
      const jpg = await sharp(await buf.png().toBuffer()).resize(Math.min(width, max), Math.min(height, max), { fit: 'fill' }).jpeg({ quality: 86 }).toBuffer();
      map.setImage(new Uint8Array(jpg)).setMimeType('image/jpeg').setURI(`${id}_${n}.jpg`);
      n++;
    }
    const nm = m.getNormalTexture();
    if (nm) {
      if (leaf || nm === map) m.setNormalTexture(null);
      else nm.setImage(new Uint8Array(await sharp(nm.getImage()).resize(512, 512, { fit: 'inside', withoutEnlargement: true }).removeAlpha().jpeg({ quality: 86 }).toBuffer())).setMimeType('image/jpeg').setURI(`${id}_${n++}.jpg`);
    }
    m.setAlphaMode('OPAQUE').setDoubleSided(leaf);
  }
  await doc.transform(prune(), join({ keepNamed: false }), weld(), dedup(), prune(), unpartition());
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) for (const s of ['TANGENT', 'COLOR_0', 'TEXCOORD_1', 'TEXCOORD_2']) p.setAttribute(s, null);
  let hi = [-9, -9, -9],
    lo = [9, 9, 9];
  each((p) => (p.forEach((x, k) => ((hi[k] = Math.max(hi[k], x)), (lo[k] = Math.min(lo[k], x)))), false));
  await doc.transform(prune(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 14 }));
  root.getAsset().extras = { size: hi.map((x, k) => +(x - (k === 1 ? 0 : lo[k])).toFixed(3)) };
  const { json, resources } = cfg.embed ? glbParts(await io.writeBinary(doc)) : await io.writeJSON(doc, { basename: id });
  if (cfg.embed) {
    // Alpha-Masken hinten an den Puffer; extras.alphaView nennt den bufferView
    let bin = Buffer.from(resources['embed.bin']);
    const views = masks.map((mask) => {
      bin = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
      json.bufferViews.push({ buffer: 0, byteOffset: bin.length, byteLength: mask.length });
      bin = Buffer.concat([bin, mask]);
      return json.bufferViews.length - 1;
    });
    for (const m of json.materials)
      if (m.extras?.alphaImage !== undefined) m.extras = { alphaView: views[m.extras.alphaImage] };
    json.buffers[0] = { byteLength: bin.length, uri: 'embed.bin' };
    resources['embed.bin'] = bin;
  }
  let bytes = 0;
  for (const [uri, data] of Object.entries(resources)) if (!uri.endsWith('.bin')) (fs.writeFileSync(path.join(out, uri), data), (bytes += data.byteLength));
  if (cfg.sameTextures) {
    // gleiche Bilder nur einmal ausliefern
    for (const i of json.images) i.uri = i.uri.replace(id, cfg.sameTextures);
    for (const m of json.materials) if (m.extras?.alpha) m.extras.alpha = m.extras.alpha.replace(id, cfg.sameTextures);
    for (const f of fs.readdirSync(out)) if (f.startsWith(id + '_') && f.endsWith('.jpg')) fs.unlinkSync(path.join(out, f));
  }
  json.buffers = [{ byteLength: json.buffers[0].byteLength, uri: 'data:application/octet-stream;base64,' + Buffer.from(resources[json.buffers[0].uri]).toString('base64') }];
  fs.writeFileSync(path.join(out, `${id}.gltf.json`), JSON.stringify(json));
  let tris = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
  console.log(id, tris, 'Dreiecke', (JSON.stringify(json).length / 1024).toFixed(0), 'KB +', (bytes / 1024).toFixed(0), 'KB', lo.map((x) => x.toFixed(2)), hi.map((x) => x.toFixed(2)), Object.keys(resources).join(' '));
}
