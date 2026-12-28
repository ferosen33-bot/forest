import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { FINGERS } from '../src/game/render/fpanim';
import { ZOMBIE, ZombieArms, gripToWorld, initZombieArms, type Side } from '../src/game/render/zombieArms';
import { readModel } from './weaponFile';

const dir = path.resolve(__dirname, '../public/assets/characters');

describe('Zombie-Klauen', () => {
  beforeAll(async () => initZombieArms((await readModel('characters/zombiearms')).scene));

  it('Skelett vollständig, Texturen vorhanden, eingebetteter Puffer', async () => {
    const { json } = await readModel('characters/zombiearms');
    const names = new Set(json.nodes.map((n: { name: string }) => n.name));
    for (const s of ['l', 'r']) {
      for (const b of ['upperarm', 'lowerarm', 'twist', 'hand']) expect(names.has(`${b}_${s}`), `${b}_${s}`).toBe(true);
      for (const f of FINGERS) for (const k of [1, 2, 3]) expect(names.has(`${f}_0${k}_${s}`)).toBe(true);
    }
    for (const t of ['col', 'normal', 'orm']) expect(fs.existsSync(path.join(dir, `zombiearms_${t}.${t === 'col' ? 'webp' : 'jpg'}`)), t).toBe(true);
  });

  it('beide Hände erreichen Ruhehaltung, Ausholen und Schlag; Finger lassen sich beugen', () => {
    const cam = new THREE.Group();
    const arms = new ZombieArms(new THREE.MeshBasicMaterial());
    cam.add(arms.object);
    cam.updateMatrixWorld(true);
    const at = (n: string) => arms.bones[n].getWorldPosition(new THREE.Vector3());
    const pose = (h: (typeof ZOMBIE)['idle' | 'raise' | 'strike'], s: Side, curl: number) => {
      const m = s === 'r' ? 1 : -1;
      const c = Array.from({ length: 17 }, (_, i) => (i < 15 ? curl : 0));
      return gripToWorld({ p: [h.p[0] * m, h.p[1], h.p[2]], f: [h.f[0] * m, h.f[1], h.f[2]], t: [h.t[0] * m, h.t[1], h.t[2]], c }, s, cam.matrixWorld);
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
