import * as THREE from 'three';
import { vi } from 'vitest';
import { activeWeapon, newGunState, stepWeapon, switchTo, TICK_DT, WEAPONS, WEAPON_BY_ID, type GunState, type UserCmd, type WeaponSlot } from '@strike/shared';
import { loadWeapon, readModel } from './weaponFile';

/** Ego-Ansicht ohne Grafikkarte: echte Waffenlogik mit 64 Ticks/s, Bilder mit beliebiger Rate, Wege je Bild in Metern */
const models = new Map<string, THREE.Group>();
vi.mock('../src/game/render/flash', () => ({ flashAtlas: () => new THREE.Texture(), shuffleFlash: () => undefined }));
vi.mock('../src/game/render/weaponModels', async (real) => ({
  ...(await real<object>()),
  buildWeaponModel: (def: { id: string }) => {
    const src = models.get(def.id)!, g = src.clone(true);
    g.userData = { ...src.userData };
    return g;
  },
}));

export async function loadAll() {
  await Promise.all(WEAPONS.filter((w) => w.id !== 'claws').map(async (w) => models.set(w.id, await loadWeapon(w.id))));
  const { initFpHands } = await import('../src/game/render/fphands');
  initFpHands((await readModel('characters/fphands')).scene);
}

export const POINTS = ['gun', 'muzzle', 'R_wrist', 'L_wrist', 'R_point3', 'L_point3', 'L_thumb3', 'mag'] as const;
export interface Sample {
  t: number;
  key: string;
  p: Record<string, THREE.Vector3>;
}

export async function rig(fps = 144, jitter = 0) {
  const { Viewmodel } = await import('../src/game/render/viewmodel');
  const { ARM_JOINTS } = await import('../src/game/render/fpanim');
  // Texturen der Arme werden hier nicht gebraucht
  const load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation(() => new THREE.Texture());
  const vm = new Viewmodel(68, null, 'raven');
  load.mockRestore();
  const gun: GunState = newGunState();
  const cmd = { buttons: 0, yaw: 0, pitch: 0, seq: 0 } as unknown as UserCmd;
  const X = vm as unknown as { hands: { object: THREE.Object3D; bones: THREE.Object3D[] }; weapon: THREE.Group; player: { key: string }; rig: THREE.Group };
  const world = { vm, gun, cmd, t: 0, acc: 0, out: [] as Sample[], record: true };
  let n = 0;
  const frame = () => {
    // Bilder kommen nie exakt gleichmäßig (Zeitstempel des Browsers)
    const dt = (1 / fps) * (1 + jitter * Math.sin(n++ * 2.399));
    world.t += dt;
    world.acc += dt;
    while (world.acc >= TICK_DT) {
      world.acc -= TICK_DT;
      cmd.seq++;
      const r = stepWeapon(gun, cmd, TICK_DT, { speed: 0, maxSpeed: 5, onGround: true, duck: 0 }, 1);
      for (const s of r.shots) vm.onShot(s.weapon);
      if (r.melee) vm.onMelee(r.melee.heavy);
      if (r.throwGrenade) vm.onThrow();
      cmd.sw = 0 as never;
    }
    vm.update(dt, world.t, gun, { speed: 0, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: false, ahead: world.acc } as never);
    if (!world.record || !X.weapon) return;
    vm.camera.updateMatrixWorld(true);
    const inv = vm.camera.matrixWorldInverse, p: Sample['p'] = {};
    for (const k of POINTS) {
      const o = k === 'gun' ? X.weapon : k === 'muzzle' || k === 'mag' ? X.weapon.getObjectByName(k) : X.hands.bones[ARM_JOINTS.indexOf(k)];
      if (!o) continue;
      const v = new THREE.Vector3();
      if (k === 'mag') v.set(0, -0.15, -0.15); // Punkt im Magazin statt Ursprung der Waffe
      p[k] = v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
    }
    world.out.push({ t: world.t, key: X.player?.key ?? '', p });
  };
  return {
    ...world,
    vm,
    gun,
    cmd,
    out: world.out,
    X,
    run(seconds: number) {
      const end = world.t + seconds;
      while (world.t < end) frame();
    },
    give(id: string, mag?: number) {
      const def = WEAPON_BY_ID[id];
      if (def.category === 'grenade') gun.grenades.push(def.grenade!);
      else gun.slots[def.slot as 1] = { id, mag: mag ?? def.magSize, reserve: def.reserve };
      return def.slot as WeaponSlot;
    },
    press(slot: WeaponSlot) {
      if (gun.active === slot) switchTo(gun, slot === 3 ? 1 : 3);
      (cmd as { sw?: number }).sw = slot;
    },
    get def() {
      return activeWeapon(gun);
    },
  };
}
