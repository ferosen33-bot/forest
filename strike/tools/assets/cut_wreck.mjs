/**
 * Macht aus dem Flugzeugmodell (il14.glb, Sketchfab CC BY 4.0, siehe CREDITS.md) das Wrack für Whiteout:
 *   wreck.glb      Rumpf mit einem Flügelstumpf samt Motor, das Heck abgebrochen und verdreht dahinter, ohne Fahrwerk
 *   wreckwing.glb  der andere Flügel mit Motor, flach auf dem Boden
 * Kennzeichen auf Rumpf und Flügel werden übermalt (eigene Beschriftung zeichnet placesZombie.ts).
 *
 *   node <repo>/strike/tools/assets/cut_wreck.mjs <Quellordner>
 */
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { prune, metalRough } = require('@gltf-transform/functions');
const sharp = require('sharp');

const dir = process.argv[2];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const M = 21.31 / 1.68; // Modelleinheiten → Meter (Länge der Vorlage 21,31 m)

/** Modell: Nase +x, oben +z, rechter Flügel −y. Dreiecke auswählen und Punkte verschieben */
async function make(out, keep, move) {
  const doc = await io.read(path.join(dir, 'il14.glb'));
  const root = doc.getRoot();
  await doc.transform(metalRough());
  for (const node of root.listNodes()) node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  for (const mesh of root.listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial().getName();
      const pos = prim.getAttribute('POSITION'),
        nor = prim.getAttribute('NORMAL'),
        uv = prim.getAttribute('TEXCOORD_0'),
        idx = prim.getIndices().getArray();
      const P = [],
        N = [],
        U = [];
      const a = [0, 0, 0],
        n = [0, 0, 0],
        t = [0, 0];
      for (let i = 0; i < idx.length; i += 3) {
        const c = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          pos.getElement(idx[i + k], a);
          for (let q = 0; q < 3; q++) c[q] += (a[q] * M) / 3;
        }
        const part = keep(name, c);
        if (!part) continue;
        for (let k = 0; k < 3; k++) {
          pos.getElement(idx[i + k], a);
          nor.getElement(idx[i + k], n);
          uv.getElement(idx[i + k], t);
          const [p, m] = move(part, a.map((x) => x * M), [...n]);
          P.push(...p);
          N.push(...m);
          U.push(...t);
        }
      }
      if (!P.length) {
        prim.dispose();
        continue;
      }
      const buf = root.listBuffers()[0];
      const acc = (arr, type) => doc.createAccessor().setType(type).setArray(new Float32Array(arr)).setBuffer(buf);
      prim.setIndices(null);
      prim.setAttribute('POSITION', acc(P, 'VEC3')).setAttribute('NORMAL', acc(N, 'VEC3')).setAttribute('TEXCOORD_0', acc(U, 'VEC2'));
      console.log(out, name, P.length / 9);
    }
  for (const m of root.listMaterials()) {
    m.setMetallicFactor(0).setRoughnessFactor(0.5).setDoubleSided(true);
    if (/glass/.test(m.getName())) m.setAlphaMode('OPAQUE').setBaseColorTexture(null).setBaseColorFactor([0.03, 0.038, 0.045, 1]).setRoughnessFactor(0.12);
    // Kennzeichen übermalen: Rechtecke (Anteile der Bildgröße) mit der weichgezeichneten Umgebung füllen
    const tex = m.getBaseColorTexture();
    const boxes = /fuselage/.test(m.getName())
      ? [[0.195, 0.79, 0.125, 0.04], [0.74, 0.79, 0.07, 0.03], [0.195, 0.893, 0.125, 0.035], [0.74, 0.905, 0.07, 0.03]]
      : /wings/.test(m.getName())
        ? [[0.12, 0.41, 0.13, 0.09], [0.76, 0.41, 0.13, 0.09], [0.12, 0.89, 0.13, 0.085], [0.76, 0.89, 0.13, 0.085]]
        : [];
    if (tex && boxes.length && !tex.getExtras().done) {
      const src = sharp(tex.getImage());
      const { width: w, height: h } = await src.metadata();
      const layers = [];
      for (const [x, y, bw, bh] of boxes) {
        const r = { left: Math.round(x * w), top: Math.round(y * h), width: Math.round(bw * w), height: Math.round(bh * h) };
        // Farbe der Umgebung: schmale Streifen über und unter dem Kennzeichen, dazwischen ineinander geblendet
        const strip = (top) => sharp(tex.getImage()).extract({ left: r.left, top, width: r.width, height: 3 }).resize(r.width, r.height, { fit: 'fill' }).removeAlpha().raw().toBuffer();
        const [a, b] = await Promise.all([strip(r.top - 4), strip(r.top + r.height + 1)]);
        const o = Buffer.alloc(a.length);
        for (let yy = 0; yy < r.height; yy++) for (let i = 0; i < r.width * 3; i++) o[yy * r.width * 3 + i] = Math.round(a[yy * r.width * 3 + i] * (1 - yy / r.height) + b[yy * r.width * 3 + i] * (yy / r.height));
        layers.push({ input: await sharp(o, { raw: { width: r.width, height: r.height, channels: 3 } }).png().toBuffer(), left: r.left, top: r.top });
      }
      tex.setImage(await sharp(tex.getImage()).composite(layers).jpeg({ quality: 92 }).toBuffer()).setMimeType('image/jpeg').setExtras({ done: true });
    }
  }
  await doc.transform(prune());
  await io.write(path.join(dir, out), doc);
}

const rot = (v, i, j, a) => {
  const c = Math.cos(a),
    s = Math.sin(a),
    r = [...v];
  r[i] = v[i] * c - v[j] * s;
  r[j] = v[i] * s + v[j] * c;
  return r;
};
/** Modellachsen → glTF: Nase nach +z, oben +y */
const up = (v) => [v[1], v[2], v[0]];
const noise = (x, y) => Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;

const BREAK = -2.6; // Bruchstelle hinter dem Flügel
await make(
  'wreck.glb',
  (name, [x, y, z]) => {
    if (/gears|mat_4/.test(name)) return null;
    if (/glass/.test(name) && Math.abs(y) > 2) return null;
    if (/engines/.test(name) && y > 0) return null;
    if (/wings/.test(name) && (y > 1.9 + 0.5 * noise(x, z) || y < -5.2 + 0.9 * noise(Math.round(x * 3), 1))) return null;
    if (/engines/.test(name) && z < -2.2) return null; // herabhängende Propellerblätter
    return x < BREAK + 0.5 * noise(Math.round(y * 4), Math.round(z * 4)) && !/wings|engines/.test(name) ? 'tail' : 'front';
  },
  (part, p, n) => {
    if (part === 'tail') {
      const q = [p[0] - BREAK, p[1], p[2]];
      const f = (v) => rot(rot(rot(v, 0, 2, 0.07), 0, 1, 0.24), 1, 2, -0.16);
      const r = f(q);
      return [up([r[0] + BREAK - 1.5, r[1] - 0.5, r[2] - 0.75]), up(f(n))];
    }
    const f = (v) => rot(rot(v, 1, 2, 0.05), 0, 2, 0.02);
    return [up(f(p)), up(f(n))];
  },
);
await make(
  'wreckwing.glb',
  (name, [x, y, z]) => {
    if (/gears|fuselage|glass/.test(name)) return null;
    if (y < 2.2 + 0.7 * noise(Math.round(x * 3), 2)) return null;
    if (/engines/.test(name) && z < -2.0) return null;
    return 'wing';
  },
  (_part, p, n) => {
    const f = (v) => rot(rot(v, 1, 2, -0.09), 0, 2, -0.1);
    return [up(f(p)), up(f(n))];
  },
);
