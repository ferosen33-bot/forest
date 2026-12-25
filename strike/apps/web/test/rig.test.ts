import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WEAPON_BY_ID, type ActionInfo } from '@strike/shared';
import { loadWeapon } from './weaponFile';

const files: Record<string, THREE.Group> = {};
vi.mock('../src/game/render/weaponModels', async (orig) => ({
  ...(await orig<object>()),
  buildWeaponModel: (def: { id: string }) => {
    const g = files[def.id].clone(true);
    g.userData.glb = true;
    return g;
  },
}));
import { preloadCharacters } from '../src/game/render/rig';
import { CharacterModel, type CharState } from '../src/game/render/characters';

/** Echte Figur mit echtem Skelett und echten Animationen (nur Texturen fehlen) */
beforeAll(async () => {
  vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_u, done) => {
    const t = new THREE.Texture() as THREE.Texture<HTMLImageElement>;
    queueMicrotask(() => done?.(t));
    return t;
  });
  vi.stubGlobal('fetch', async (url: string) => new Response(fs.readFileSync(path.resolve(__dirname, '../public/assets', String(url).replace(/^.*assets\//, '')))));
  await Promise.all([preloadCharacters(['aegis']), ...['frag', 'knife', 'ak'].map(async (id) => (files[id] = await loadWeapon(id)))]);
}, 30000);

const NONE: ActionInfo = { pin: 0, thrown: 0, melee: 0 };
function figure(weapon: string, pitch = 0) {
  const c = new CharacterModel('aegis', 1, 0);
  const s: CharState = { x: 0, y: 0, z: 0, yaw: 0, pitch, duck: 0, alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: WEAPON_BY_ID[weapon], action: NONE };
  const bone = (n: string) => c.root.getObjectByName(n)!;
  /** Drehung des Knochens zum Blick des Spielers */
  const yaw = (n: string) => {
    const e = bone(n).matrixWorld.elements;
    return Math.atan2(e[8], e[10]);
  };
  const run = (sec: number, a: Partial<ActionInfo> = {}, each?: () => void) => {
    s.action = { ...NONE, ...a };
    for (let i = 0; i < Math.round(sec * 60); i++) {
      c.update(s, 1 / 60, 0);
      c.root.updateMatrixWorld(true);
      each?.();
    }
  };
  run(1);
  return { c, s, run, bone, yaw, at: (n: string) => bone(n).getWorldPosition(new THREE.Vector3()) };
}

describe('Bewegungen an der echten Figur', () => {
  it('langes Ausholen dreht den Oberkörper nicht immer weiter, danach steht die Figur wieder gerade', () => {
    const f = figure('frag');
    const rest = f.yaw('spine_01');
    f.run(0.6, { pin: 1 });
    const wound = f.yaw('spine_01');
    expect(Math.abs(wound - rest)).toBeGreaterThan(0.3);
    f.run(4, { pin: 1 });
    expect(Math.abs(f.yaw('spine_01') - wound)).toBeLessThan(0.05);
    f.run(0.45, { thrown: 1 });
    f.run(1);
    expect(Math.abs(f.yaw('spine_01') - rest)).toBeLessThan(0.05);
  });

  it('der Kopf bleibt in seiner Trefferzone, die Hand macht einen weiten Weg', () => {
    for (const [weapon, seq] of [
      ['frag', [[0.5, { pin: 1 }], [0.45, { thrown: 1 }], [0.4, {}]]],
      ['frag', [[0.5, { pin: 2 }], [0.45, { thrown: 2 }], [0.4, {}]]],
      ['knife', [[0.18, { melee: 1 }], [0.3, {}], [0.18, { melee: 1 }], [0.3, {}]]],
      ['knife', [[0.18, { melee: 2 }], [0.7, {}]]],
    ] as [string, [number, Partial<ActionInfo>][]][])
      for (const pitch of [-0.7, 0, 0.7]) {
        const f = figure(weapon, pitch);
        const head = f.at('Head'), hand = f.at('hand_r');
        let dh = 0, dr = 0;
        for (const [t, a] of seq)
          f.run(t, a, () => {
            dh = Math.max(dh, f.at('Head').distanceTo(head));
            dr = Math.max(dr, f.at('hand_r').distanceTo(hand));
          });
        expect(dh, `${weapon} ${pitch}`).toBeLessThan(0.06);
        expect(dr, `${weapon} ${pitch}`).toBeGreaterThan(0.2);
      }
  });

  it('nach dem Loslassen ist die Hand leer, auch wenn der Server schon die nächste Waffe meldet', () => {
    const f = figure('frag');
    const shown = () => (f.c as unknown as { rig: { weaponHolder: THREE.Group }; weaponId: string });
    f.run(0.4, { pin: 1 });
    expect(shown().rig.weaponHolder.visible).toBe(true);
    f.s.weapon = WEAPON_BY_ID.knife;
    f.run(0.4, { thrown: 1 });
    expect([shown().rig.weaponHolder.visible, shown().weaponId]).toEqual([false, 'frag:']);
    f.s.weapon = WEAPON_BY_ID.ak;
    f.run(0.1);
    expect([shown().rig.weaponHolder.visible, shown().weaponId]).toEqual([true, 'ak:']);
  });
});
