import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPONS } from '@strike/shared';
import { FINGERS, FpArms, gripToWorld, initFpArms, type ArmModel, type Side } from '../src/game/render/fparms';
import { GRIPS } from '../src/game/render/grips.gen';
import { ARM, ZOMBIE } from '../src/game/render/grips';

const dir = path.resolve(__dirname, '../public/assets/characters');
const read = (m: ArmModel) => JSON.parse(fs.readFileSync(path.join(dir, `${m}.gltf.json`), 'utf8'));

async function load(model: ArmModel) {
  const json = read(model);
  // Node kennt keine data:-URLs für fetch in GLTFLoader-Reihenfolge – der Puffer wird als GLB zusammengesetzt
  const bin = Buffer.from(json.buffers[0].uri.split(',')[1], 'base64');
  const j = structuredClone(json);
  delete j.buffers[0].uri;
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const b = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const u32 = (...v: number[]) => Buffer.from(new Uint32Array(v).buffer);
  const glb = Buffer.concat([u32(0x46546c67, 2, 28 + js.length + b.length, js.length, 0x4e4f534a), js, u32(b.length, 0x004e4942), b]);
  const g = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length) as ArrayBuffer, '');
  initFpArms(g.scene, model);
}

describe('Ego-Arme', () => {
  it.each([
    ['fparms', ['fparms_raven', 'fparms_aegis', 'fparms_survivor', 'fparms_normal', 'fparms_orm']],
    ['zombiearms', ['zombiearms_col', 'zombiearms_normal', 'zombiearms_orm']],
  ] as [ArmModel, string[]][])('%s: Skelett vollständig, Texturen vorhanden, eingebetteter Puffer', (model, tex) => {
    const json = read(model);
    const names = new Set(json.nodes.map((n: { name: string }) => n.name));
    for (const s of ['l', 'r']) {
      for (const b of ['upperarm', 'lowerarm', 'twist', 'hand']) expect(names.has(`${b}_${s}`), `${b}_${s}`).toBe(true);
      for (const f of FINGERS) for (const k of [1, 2, 3]) expect(names.has(`${f}_0${k}_${s}`)).toBe(true);
    }
    for (const t of tex) expect(fs.existsSync(path.join(dir, `${t}.jpg`)), t).toBe(true);
    expect(json.buffers[0].uri.startsWith('data:')).toBe(true);
  });

  it('jede Waffe hat eine Griffhaltung; Schusswaffen auch für die linke Hand und das Magazin', () => {
    for (const w of WEAPONS) {
      if (w.id === 'claws') continue;
      const g = GRIPS[w.id];
      expect(g, w.id).toBeTruthy();
      if (w.category !== 'knife' && w.category !== 'grenade') {
        expect(g.l, `${w.id} links`).toBeTruthy();
        expect(g.m, `${w.id} Magazin`).toBeTruthy();
      }
      for (const h of Object.values(g)) {
        expect(h.c.length).toBe(17);
        for (const v of [...h.p, ...h.f, ...h.t, ...h.c]) expect(Number.isFinite(v)).toBe(true);
      }
    }
  });

  it('IK: Hände sitzen exakt am Griff, richtig herum, und der Unterarm knickt nicht unnatürlich ab', async () => {
    await load('fparms');
    const cam = new THREE.Group();
    const arms = new FpArms('raven', new THREE.MeshBasicMaterial());
    cam.add(arms.object);
    // Halter wie im Viewmodel (Grundstellung), Kamera beliebig gedreht
    cam.rotation.set(0.3, 1.1, 0);
    cam.updateMatrixWorld(true);
    const at = (n: string) => arms.bones[n].getWorldPosition(new THREE.Vector3());
    for (const [id, g] of Object.entries(GRIPS)) {
      const M = new THREE.Matrix4().compose(new THREE.Vector3(0.19, -0.175, -0.33), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.05, 0)), new THREE.Vector3().setScalar(ARM.holder)).premultiply(cam.matrixWorld);
      const r = gripToWorld(g.r, 'r', M);
      const l = g.l ? gripToWorld(g.l, 'l', M) : null;
      arms.update(r, l, WEAPONS.find((w) => w.id === id)!.category === 'pistol' ? ARM.pistol : ARM.rifle);
      for (const [s, t, grip] of [['r', r, g.r], ['l', l, g.l]] as const) {
        if (!t || !grip) continue;
        const sd = s as Side;
        expect(at(`hand_${sd}`).distanceTo(t.pos), `${id} ${s} Handgelenk`).toBeLessThan(0.001);
        // Zeigefingerseite zeigt wie vorgegeben
        const side = at(`index_01_${sd}`).sub(at(`pinky_01_${sd}`)).normalize();
        expect(side.dot(new THREE.Vector3(...grip.t).transformDirection(M)), `${id} ${s} Daumenseite`).toBeGreaterThan(0.9);
        // Winkel Unterarm ↔ Mittelhand
        const fore = at(`hand_${sd}`).sub(at(`lowerarm_${sd}`)).normalize();
        const palm = at(`middle_01_${sd}`).sub(at(`hand_${sd}`)).normalize();
        expect((Math.acos(fore.dot(palm)) * 180) / Math.PI, `${id} ${s} Handgelenk-Knick`).toBeLessThan(75);
      }
    }
  });

  it('Zombie-Klauen: beide Hände erreichen Ruhehaltung, Ausholen und Schlag; Finger lassen sich beugen', async () => {
    await load('zombiearms');
    const cam = new THREE.Group();
    const arms = new FpArms('zombie', new THREE.MeshBasicMaterial());
    cam.add(arms.object);
    cam.updateMatrixWorld(true);
    const at = (n: string) => arms.bones[n].getWorldPosition(new THREE.Vector3());
    const pose = (h: (typeof ZOMBIE)['idle' | 'raise' | 'strike'], s: Side, curl: number) => {
      const m = s === 'r' ? 1 : -1;
      const c = Array.from({ length: 17 }, (_, i) => (i < 15 ? curl : 0));
      return gripToWorld({ p: [h.p[0] * m, h.p[1], h.p[2]], f: [h.f[0] * m, h.f[1], h.f[2]], t: [h.t[0] * m, h.t[1], h.t[2]], c }, s, cam.matrixWorld, undefined, 'zombiearms');
    };
    for (const k of ['idle', 'raise', 'strike'] as const) {
      const [r, l] = [pose(ZOMBIE[k], 'r', 0), pose(ZOMBIE[k], 'l', 0)];
      arms.update(r, l, ZOMBIE.arm);
      expect(at('hand_r').distanceTo(r.pos), `${k} r`).toBeLessThan(0.001);
      expect(at('hand_l').distanceTo(l.pos), `${k} l`).toBeLessThan(0.001);
      // gespiegelt
      expect(at('hand_r').x).toBeCloseTo(-at('hand_l').x, 3);
    }
    const reach = () => at('middle_03_r').distanceTo(at('hand_r'));
    arms.update(pose(ZOMBIE.idle, 'r', 0), null, ZOMBIE.arm);
    const open = reach();
    arms.update(pose(ZOMBIE.idle, 'r', 40), null, ZOMBIE.arm);
    expect(reach()).toBeLessThan(open - 0.005);
  });
});
