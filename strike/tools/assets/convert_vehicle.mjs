/**
 * Konvertiert den Rettungshubschrauber (ZE Outbreak, Evakuierung) ins Spielformat.
 *
 * Quelle: „Rescue Helicopter (low poly)“ von blueskinrulez (Sketchfab), CC BY 4.0, als glTF auf OpenGameArt
 * (https://opengameart.org/node/82169) – siehe CREDITS.md.
 *
 * Ergebnis: apps/web/public/assets/props/heli.gltf.json (Puffer eingebettet, keine Texturen)
 *   - Knoten „body“ (Rumpf, je Farbe ein Teilnetz) und „rotor“ (Hauptrotor, Ursprung = Rotorachse)
 *   - Maßstab 0,9, Ursprung = Mitte der Kabine am Boden, Bug zeigt nach −Z
 *   - asset.extras: Maße von Kabine, Heckausleger und Leitwerk, aus denen packages/shared die Kollision ableitet
 *     (test/vehicle.test.ts prüft, dass beides zusammenpasst)
 *
 * Werkzeuge (gltf-transform) aus dem aktuellen Verzeichnis:
 *   node <repo>/strike/tools/assets/convert_vehicle.mjs <Ordner mit scene.gltf + scene.bin>
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(path.join(process.cwd(), 'x.js'));
const { NodeIO } = require('@gltf-transform/core');
const { ALL_EXTENSIONS } = require('@gltf-transform/extensions');
const { metalRough, dedup, prune, transformMesh, join, weld, quantize, unpartition } = require('@gltf-transform/functions');

const SCALE = 0.9;
const ROTOR = /^(Cube\.00[3-6]|Cylinder\.004)$/; // vier Blätter + Nabe
/** Kabine endet hinten bei z = 2,0 (Originalmaß); dahinter nur noch Heckausleger oberhalb von Kopfhöhe */
const CABIN_END = 2.0;
/** Ab hier (Originalmaß) wird das Heck durch das Leitwerk breiter */
const FIN_START = 5.0;

const srcDir = process.argv[2];
if (!srcDir) {
  console.error('Ordner angeben');
  process.exit(1);
}
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../apps/web/public/assets/props');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(path.join(srcDir, 'scene.gltf'));
const root = doc.getRoot();
await doc.transform(metalRough());
for (const ext of root.listExtensionsUsed()) if (/specular|ior|pbrSpecularGlossiness/.test(ext.extensionName)) ext.dispose();

// Weltmatrizen einbacken, Original-Hierarchie auflösen
const meshNodes = root.listNodes().filter((n) => n.getMesh());
const parts = meshNodes.map((n) => ({ name: n.getName().replace(/_\d+$/, ''), mesh: n.getMesh(), world: n.getWorldMatrix() }));
for (const p of parts) transformMesh(p.mesh, p.world);

// Maße messen (Rotor ausgenommen)
const v = [0, 0, 0];
const ext = (filter, zMin = -Infinity, zMax = Infinity) => {
  const mn = [Infinity, Infinity, Infinity],
    mx = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    if (!filter(p)) continue;
    for (const prim of p.mesh.listPrimitives()) {
      const a = prim.getAttribute('POSITION');
      for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, v);
        if (v[2] < zMin || v[2] > zMax) continue;
        for (let k = 0; k < 3; k++) (mn[k] = Math.min(mn[k], v[k])), (mx[k] = Math.max(mx[k], v[k]));
      }
    }
  }
  return { mn, mx };
};
const isBody = (p) => !ROTOR.test(p.name);
const all = ext(isBody);
const cabin = ext(isBody, -Infinity, CABIN_END);
const boom = ext(isBody, CABIN_END, FIN_START);
const fin = ext(isBody, FIN_START, Infinity);
const rotor = ext((p) => ROTOR.test(p.name));
// Ursprung: Kabinenmitte (x, z) am Boden
const o = [(cabin.mn[0] + cabin.mx[0]) / 2, all.mn[1], (cabin.mn[2] + cabin.mx[2]) / 2];
const rc = [(rotor.mn[0] + rotor.mx[0]) / 2, rotor.mn[1], (rotor.mn[2] + rotor.mx[2]) / 2];
const S = (p, k) => +((p - o[k]) * SCALE).toFixed(3);
const extras = {
  size: [0, 1, 2].map((k) => +((all.mx[k] - all.mn[k]) * SCALE).toFixed(3)),
  cabin: { hx: Math.max(-S(cabin.mn[0], 0), S(cabin.mx[0], 0)), h: S(cabin.mx[1], 1), z0: S(cabin.mn[2], 2), z1: S(cabin.mx[2], 2) },
  boom: { hx: Math.max(-S(boom.mn[0], 0), S(boom.mx[0], 0)), y0: S(boom.mn[1], 1), y1: S(boom.mx[1], 1), z0: S(CABIN_END, 2), z1: S(FIN_START, 2) },
  fin: { hx: Math.max(-S(fin.mn[0], 0), S(fin.mx[0], 0)), y0: S(fin.mn[1], 1), y1: S(fin.mx[1], 1), z0: S(FIN_START, 2), z1: S(fin.mx[2], 2) },
  rotor: { x: S(rc[0], 0), y: S(rc[1], 1), z: S(rc[2], 2), radius: +((Math.hypot(rotor.mx[0] - rc[0], rotor.mx[2] - rc[2]) * SCALE).toFixed(3)) },
};

// Neue Szene: body + rotor
const scene = root.listScenes()[0];
for (const n of root.listNodes()) n.dispose();
const shift = (mesh, c) => {
  for (const prim of mesh.listPrimitives()) {
    const a = prim.getAttribute('POSITION');
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, v);
      a.setElement(i, [(v[0] - c[0]) * SCALE, (v[1] - c[1]) * SCALE, (v[2] - c[2]) * SCALE]);
    }
    prim.setAttribute('TANGENT', null);
  }
};
const bodyNode = doc.createNode('body');
const rotorNode = doc.createNode('rotor').setTranslation([extras.rotor.x, extras.rotor.y, extras.rotor.z]);
scene.addChild(bodyNode);
scene.addChild(rotorNode);
const bodyGroup = [],
  rotorGroup = [];
for (const p of parts) {
  const isRotor = ROTOR.test(p.name);
  shift(p.mesh, isRotor ? rc : o);
  (isRotor ? rotorGroup : bodyGroup).push(p.mesh);
}
// Teilnetze je Knoten in einem Mesh sammeln (join fasst gleiche Materialien zusammen)
const collect = (node, meshes) => {
  const m = doc.createMesh(node.getName());
  for (const mesh of meshes) for (const prim of mesh.listPrimitives()) m.addPrimitive(prim);
  node.setMesh(m);
};
collect(bodyNode, bodyGroup);
collect(rotorNode, rotorGroup);
await doc.transform(prune(), dedup(), join({ keepNamed: true }), weld(), prune(), unpartition());
await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10 }));
root.getAsset().extras = extras;
const { json, resources } = await io.writeJSON(doc, { basename: 'heli' });
const binUri = json.buffers[0].uri;
json.buffers[0].uri = 'data:application/octet-stream;base64,' + Buffer.from(resources[binUri]).toString('base64');
for (const b of json.buffers.slice(1)) delete b.uri;
const txt = JSON.stringify(json);
fs.writeFileSync(path.join(out, 'heli.gltf.json'), txt);
let tris = 0;
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) tris += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
console.log('heli', `${Math.round(tris)} Dreiecke`, `${(txt.length / 1024).toFixed(0)} KB`, JSON.stringify(extras));
