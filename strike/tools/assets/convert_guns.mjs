/**
 * Konvertiert ausgewählte Modelle aus Quaternius' „Ultimate Gun Pack“ (CC0) in kompakte GLB-Dateien.
 *
 * Normierung je Waffe: Lauf zeigt nach -Z, Länge (entlang des Laufs) = 1, Ursprung am Griff (Hand),
 * leerer Knoten „muzzle“ an der Mündung. Geometrie je Material zusammengeführt (wenige Draw Calls).
 * Materialien behalten ihren Namen (Metal, Black, Wood …); PBR-Werte setzt der Client (weaponModels.ts).
 *
 * Aufruf (aus strike/):  node tools/assets/convert_guns.mjs <Pfad zu „Ultimate Gun Pack - July 2019/OBJ“>
 * Quelle: https://opengameart.org/content/low-poly-guns-pack (ultimate_gun_pack_by_quaternius.zip)
 */
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// GLTFExporter (binär) nutzt FileReader – in Node nachbilden
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((b) => {
      this.result = b;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob) {
    blob.arrayBuffer().then((b) => {
      this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`;
      this.onloadend?.();
    });
  }
};

/** Waffen-ID → Quelldatei, Griffposition als Anteil [x entlang Lauf von hinten, y von unten] der Bounding-Box */
const GUNS = {
  p9: { file: 'Pistol_2', grip: [0.22, 0.58] },
  vector45: { file: 'Pistol_4', grip: [0.24, 0.6] },
  magnum: { file: 'Revolver_2', grip: [0.16, 0.56] },
  wasp: { file: 'SubmachineGun_4', grip: [0.35, 0.56] },
  mako: { file: 'SubmachineGun_2', grip: [0.45, 0.56] },
  breacher: { file: 'Shotgun_1', grip: [0.3, 0.5] },
  tempest: { file: 'Shotgun_ShortStock', grip: [0.18, 0.5] },
  ak: { file: 'AssaultRifle_2', grip: [0.37, 0.56] },
  m4: { file: 'AssaultRifle2_1', grip: [0.38, 0.52] },
  falcon: { file: 'AssaultRifle2_4', grip: [0.38, 0.52] },
  marksman: { file: 'SniperRifle_4', grip: [0.25, 0.45] },
  awm: { file: 'SniperRifle_3', grip: [0.22, 0.45] },
  scout: { file: 'SniperRifle_1', grip: [0.25, 0.45] },
  knife: { file: 'Accessories/Bayonet', grip: [0.15, 0.5] },
};

const src = process.argv[2];
if (!src) {
  console.error('Pfad zum OBJ-Ordner angeben');
  process.exit(1);
}
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../apps/web/public/assets/weapons');
fs.mkdirSync(out, { recursive: true });

for (const [id, cfg] of Object.entries(GUNS)) {
  const base = path.join(src, cfg.file);
  const mtl = new MTLLoader().parse(fs.readFileSync(base + '.mtl', 'utf8'), '');
  mtl.preload();
  const obj = new OBJLoader().setMaterials(mtl).parse(fs.readFileSync(base + '.obj', 'utf8'));
  obj.updateMatrixWorld(true);
  // Geometrie nach Materialname sammeln
  const byMat = new Map();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.getAttribute('position').count, materialIndex: 0 }];
    for (const gr of groups) {
      const m = mats[gr.materialIndex ?? 0];
      const part = new THREE.BufferGeometry();
      for (const name of ['position', 'normal']) {
        const a = g.getAttribute(name);
        if (!a) continue;
        const arr = new Float32Array(gr.count * 3);
        for (let i = 0; i < gr.count; i++) for (let k = 0; k < 3; k++) arr[i * 3 + k] = a.array[(gr.start + i) * 3 + k];
        part.setAttribute(name, new THREE.BufferAttribute(arr, 3));
      }
      const key = m?.name || 'Default';
      if (!byMat.has(key)) byMat.set(key, { color: m?.color?.clone() ?? new THREE.Color(0.5, 0.5, 0.5), parts: [] });
      byMat.get(key).parts.push(part);
    }
  });
  // Bounding-Box (Lauf entlang +X in den Quelldateien)
  const box = new THREE.Box3();
  for (const { parts } of byMat.values()) for (const p of parts) { p.computeBoundingBox(); box.union(p.boundingBox); }
  const len = box.max.x - box.min.x;
  const gx = box.min.x + len * cfg.grip[0];
  const gy = box.min.y + (box.max.y - box.min.y) * cfg.grip[1];
  // Transformation: Ursprung an den Griff, +X → -Z, Länge 1
  const m = new THREE.Matrix4().makeScale(1 / len, 1 / len, 1 / len).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)).multiply(new THREE.Matrix4().makeTranslation(-gx, -gy, -(box.min.z + box.max.z) / 2));
  // Mündung: vorderstes Ende, Höhe = Mittel der vordersten Vertices
  let my = 0, mn = 0;
  for (const { parts } of byMat.values())
    for (const p of parts) {
      const a = p.getAttribute('position');
      for (let i = 0; i < a.count; i++) if (a.getX(i) > box.max.x - len * 0.015) { my += a.getY(i); mn++; }
    }
  const muzzleSrc = new THREE.Vector3(box.max.x, mn ? my / mn : gy, (box.min.z + box.max.z) / 2).applyMatrix4(m);
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = id;
  scene.add(root);
  let tris = 0;
  for (const [name, { color, parts }] of byMat) {
    let g = mergeGeometries(parts.map((p) => p.applyMatrix4(m)), false);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    // Original-Normalen behalten (harte Low-Poly-Kanten); identische Vertices zusammenführen spart Speicher
    g = mergeVertices(g, 1e-6);
    tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ name, color }));
    mesh.name = name;
    root.add(mesh);
  }
  const mz = new THREE.Object3D();
  mz.name = 'muzzle';
  mz.position.copy(muzzleSrc);
  root.add(mz);
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
  // Als glTF-JSON mit eingebettetem Puffer speichern (.json lässt sich überall ausliefern, .glb nicht)
  fs.writeFileSync(path.join(out, `${id}.gltf.json`), glbToGltfJson(Buffer.from(glb)));
  console.log(id, cfg.file, `${Math.round(tris)} Dreiecke`, `${(glb.byteLength / 1024).toFixed(0)} KB`, 'Mündung', muzzleSrc.toArray().map((v) => v.toFixed(3)).join(','));
}

/** GLB-Container → glTF-JSON mit Base64-Datenpuffer (inhaltlich identisch) */
function glbToGltfJson(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binStart);
  const bin = buf.subarray(binStart + 8, binStart + 8 + binLen);
  json.buffers[0].uri = 'data:application/octet-stream;base64,' + bin.toString('base64');
  return JSON.stringify(json);
}

