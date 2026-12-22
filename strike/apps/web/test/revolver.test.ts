import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPON_BY_ID } from '@strike/shared';
import { CHAMBERS, REVOLVER_RELOAD as E, RevolverRig, chamberState, revolverPose } from '../src/game/render/revolver';
import { GRIPS } from '../src/game/render/grips.gen';

const file = path.resolve(__dirname, '../public/assets/weapons/magnum.gltf.json');

/** Modell ohne Texturen (Node hat keinen Bild-Lader) */
async function load(): Promise<THREE.Group> {
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  const bin = Buffer.from(j.buffers[0].uri.split(',')[1], 'base64');
  delete j.buffers[0].uri;
  for (const k of ['images', 'textures', 'samplers', 'materials']) delete j[k];
  for (const m of j.meshes) for (const p of m.primitives) delete p.material;
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const b = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const u32 = (...v: number[]) => Buffer.from(new Uint32Array(v).buffer);
  const glb = Buffer.concat([u32(0x46546c67, 2, 28 + js.length + b.length, js.length, 0x4e4f534a), js, u32(b.length, 0x004e4942), b]);
  const g = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length) as ArrayBuffer, '');
  const w = new THREE.Group();
  g.scene.scale.setScalar(0.2835);
  w.add(g.scene);
  w.userData.glb = true;
  return w;
}

describe('Revolver (Basilisk)', () => {
  let weapon: THREE.Group;
  let rig: RevolverRig;
  const box = (n: string) => {
    weapon.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(weapon.getObjectByName(n)!, true);
  };
  beforeAll(async () => {
    weapon = await load();
    rig = RevolverRig.of(weapon)!;
  });

  it('Magazin = Kammern der Trommel, Reserve = volle Lader', () => {
    const w = WEAPON_BY_ID.magnum;
    expect(w.magSize).toBe(CHAMBERS);
    expect(w.reserve % CHAMBERS).toBe(0);
    expect(GRIPS.magnum.e && GRIPS.magnum.s).toBeTruthy();
  });

  it('Modell enthält alle beweglichen Teile; Ersatzmodell bekommt keine Mechanik', () => {
    for (const n of ['cylinder', 'ejector', 'crane', 'hammer', 'trigger']) expect(weapon.getObjectByName(n), n).toBeTruthy();
    expect(RevolverRig.of(new THREE.Group())).toBeNull();
  });

  it('Zeitablauf: geschlossen → auf → ausstoßen → laden → zu', () => {
    for (const r of [-1, 0, 1]) expect(revolverPose(r)).toMatchObject({ swing: 0, push: 0, loader: null, up: 0, down: 0, roll: 0 });
    expect(revolverPose(E.eject)).toMatchObject({ swing: 1, push: 1 });
    expect(revolverPose(E.insert).swing).toBe(1);
    expect(revolverPose(E.insert).loader!.length()).toBeCloseTo(0, 5);
    expect(revolverPose(E.close).swing).toBe(0);
  });

  it('Kammern: nur abgefeuerte Hülsen werden ersetzt, höchstens so viele wie Reserve da ist', () => {
    const all = (mag: number, reserve: number, r: number) => Array.from({ length: CHAMBERS }, (_, i) => chamberState(i, mag, reserve, r));
    const n = (a: string[], s: string) => a.filter((x) => x === s).length;
    expect(n(all(6, 30, -1), 'live')).toBe(6);
    expect(n(all(4, 30, 0.1), 'spent')).toBe(2);
    expect(n(all(4, 30, 0.35), 'empty')).toBe(2);
    expect(n(all(4, 30, 0.5), 'loader')).toBe(2);
    expect(n(all(4, 30, 0.7), 'live')).toBe(6);
    expect(n(all(0, 2, 0.7), 'live')).toBe(2);
    expect(n(all(0, 2, 0.7), 'empty')).toBe(4);
  });

  it('Trommel schwenkt nach links aus dem Rahmen und kommt genau zurück; die Hand geht mit', () => {
    rig.update(9, 6, 30, -1);
    const closed = box('cylinder').getCenter(new THREE.Vector3());
    rig.update(9, 0, 30, 0.4);
    const b = box('cylinder');
    const open = b.getCenter(new THREE.Vector3());
    expect(open.x).toBeLessThan(closed.x - rig.R);
    // liegt frei neben dem Rahmen (halbe Rahmenbreite rund 9 mm)
    expect(b.max.x).toBeLessThan(-0.008);
    expect(open.clone().sub(closed).distanceTo(rig.shift(1))).toBeLessThan(0.0005);
    rig.update(9, 6, 30, -1);
    expect(box('cylinder').getCenter(new THREE.Vector3()).distanceTo(closed)).toBeLessThan(1e-6);
  });

  it('Schuss: Trommel dreht eine Kammer weiter, abgefeuerte Hülse liegt unter dem Hahn', () => {
    for (let mag = 5; mag >= 0; mag--) {
      rig.onShot();
      rig.update(0.2, mag, 30, -1);
      weapon.updateMatrixWorld(true);
      const spent = rig.spentRounds();
      expect(spent.length).toBe(6 - mag);
      const top = spent.map((m) => m.getWorldPosition(new THREE.Vector3())).reduce((a, b) => (b.y > a.y ? b : a));
      expect(top.x).toBeCloseTo(rig.center.x, 4);
      expect(top.y).toBeCloseTo(rig.center.y + 0.658 * rig.R, 4);
    }
  });
});
