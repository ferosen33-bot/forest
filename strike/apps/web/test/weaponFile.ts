import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPON_BY_ID } from '@strike/shared';
import { setFpData } from '../src/game/render/fpanim';

/** Modell unter public/assets ohne Texturen laden (Node hat keinen Bild-Lader); `bin` = eingebetteter Puffer */
export async function readModel(name: string) {
  const json = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/assets/${name}.gltf.json`), 'utf8'));
  const bin = Buffer.from(json.buffers[0].uri.split(',')[1], 'base64');
  const j = structuredClone(json);
  delete j.buffers[0].uri;
  for (const k of ['images', 'textures', 'samplers', 'materials']) delete j[k];
  for (const m of j.meshes) for (const p of m.primitives) delete p.material;
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const b = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const u32 = (...v: number[]) => Buffer.from(new Uint32Array(v).buffer);
  const glb = Buffer.concat([u32(0x46546c67, 2, 28 + js.length + b.length, js.length, 0x4e4f534a), js, u32(b.length, 0x004e4942), b]);
  const g = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length) as ArrayBuffer, '');
  return { json, bin, scene: g.scene as THREE.Object3D };
}

/** Waffe samt Bewegungen der Ego-Ansicht */
export async function loadWeapon(id: string): Promise<THREE.Group> {
  const { json, bin, scene } = await readModel(`weapons/${id}`);
  const fp = json.asset.extras.fp, view = json.bufferViews[fp.view];
  setFpData(id, fp, new Uint8Array(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength)));
  const w = new THREE.Group();
  scene.scale.setScalar(WEAPON_BY_ID[id].visual.length);
  w.add(scene);
  w.userData.glb = true;
  w.userData.length = WEAPON_BY_ID[id].visual.length;
  return w;
}
