import * as THREE from 'three';
import { vi } from 'vitest';
import { activeWeapon, newGunState, stepWeapon, switchTo, TICK_DT, VIEW_RECOIL, WEAPONS, WEAPON_BY_ID, type GunState, type UserCmd, type WeaponSlot } from '@strike/shared';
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

/** Liegt das Magazin mit jedem seiner Punkte unter dem unteren Bildrand? (`m`: Magazin → Kamera, `f`: halbe Bildhöhe in 1 m Abstand) */
function below(o: THREE.Object3D, m: THREE.Matrix4, f: number) {
  const g = (o as THREE.Mesh).geometry ?? (o.children.find((c) => (c as THREE.Mesh).geometry) as THREE.Mesh).geometry, v = new THREE.Vector3();
  // (alle Teile einer Waffe teilen sich einen Punktvorrat, deshalb über die Dreiecke)
  for (let i = 0; i < g.index!.count; i++) {
    v.fromBufferAttribute(g.attributes.position, g.index!.getX(i)).applyMatrix4(m);
    if (v.y > v.z * f) return false;
  }
  return true;
}

export const POINTS = ['gun', 'muzzle', 'R_wrist', 'L_wrist', 'R_point3', 'L_point3', 'L_thumb3', 'mag'] as const;
export interface Sample {
  t: number;
  key: string;
  p: Record<string, THREE.Vector3>;
  /** Magazinwechsel außerhalb des Bildes: kein Weg, den jemand sieht */
  swap?: boolean;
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
  const move = { speed: 0, side: 0, fwd: 0, vy: 0, onGround: true, duck: 0, bob: false };
  const world = { vm, gun, cmd, move, t: 0, acc: 0, out: [] as Sample[], record: true };
  let n = 0, magWas: THREE.Matrix4 | undefined;
  const frame = () => {
    // Bilder kommen nie exakt gleichmäßig (Zeitstempel des Browsers)
    const dt = (1 / fps) * (1 + jitter * Math.sin(n++ * 2.399));
    world.t += dt;
    world.acc += dt;
    while (world.acc >= TICK_DT) {
      world.acc -= TICK_DT;
      cmd.seq++;
      const r = stepWeapon(gun, cmd, TICK_DT, { speed: 0, maxSpeed: 5, onGround: true, duck: 0 }, 1);
      for (const s of r.shots) vm.onShot(s.weapon, Math.max(0, Math.floor(gun.shotsFired) - 1));
      if (r.melee) vm.onMelee(r.melee.heavy);
      if (r.throwGrenade) vm.onThrow();
      cmd.sw = 0 as never;
    }
    // Kamera folgt einem Teil des Rückstoßes wie im Spiel, den Rest zeigt der Lauf
    const hidden = 1 - VIEW_RECOIL;
    vm.update(dt, world.t, gun, { yaw: 0, pitch: 0, scoped: false, hiddenYaw: gun.recoilYaw * hidden, hiddenPitch: gun.recoilPitch * hidden, ...move, ahead: world.acc } as never);
    if (!world.record || !X.weapon) return;
    vm.camera.updateMatrixWorld(true);
    const inv = vm.camera.matrixWorldInverse, p: Sample['p'] = {}, f = Math.tan((vm.camera.fov * Math.PI) / 360);
    for (const k of POINTS) {
      const o = k === 'gun' ? X.weapon : k === 'muzzle' || k === 'mag' ? X.weapon.getObjectByName(k) : X.hands.bones[ARM_JOINTS.indexOf(k)];
      if (!o) continue;
      const v = new THREE.Vector3();
      if (k === 'mag') v.set(0, -0.15, -0.15); // Punkt im Magazin statt Ursprung der Waffe
      p[k] = v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
    }
    // Altes Magazin gegen neues getauscht: vorher und nachher ganz außerhalb des Bildes?
    const o = X.weapon.getObjectByName('mag'), now = o && inv.clone().multiply(o.matrixWorld), was = world.out.at(-1)?.p.mag;
    const swap = !!o && !!was && !!magWas && p.mag.distanceTo(was) > 0.1 && below(o, magWas, f) && below(o, now!, f);
    magWas = now;
    world.out.push({ t: world.t, key: X.player?.key ?? '', p, swap });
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

/** Anteil der Bilder, in denen ein Punkt stehen bleibt, obwohl er davor und danach unterwegs ist; größter Tempowechsel (m/s) */
export function judge(s: Sample[], points = ['gun', 'L_wrist', 'R_wrist', 'mag']) {
  let still = 0, jerk = 0, at = '';
  for (const k of points) {
    const v: THREE.Vector3[] = [];
    for (let i = 1; i < s.length; i++) if (s[i].p[k] && s[i - 1].p[k] && !(k === 'mag' && s[i].swap)) v.push(s[i].p[k].clone().sub(s[i - 1].p[k]).divideScalar(s[i].t - s[i - 1].t));
    const l = v.map((x) => x.length());
    let moving = 0, stuck = 0;
    for (let i = 2; i < v.length - 2; i++) {
      const near = (l[i - 2] + l[i - 1] + l[i + 1] + l[i + 2]) / 4;
      if (near > 0.05) {
        moving++;
        // (Umkehrpunkte zählen nicht: davor und danach geht es in dieselbe Richtung)
        if (l[i] < near * 0.15 && v[i - 1].dot(v[i + 1]) > 0) stuck++;
      }
    }
    for (let i = 1; i < v.length; i++) {
      const j = v[i].distanceTo(v[i - 1]);
      if (j > jerk) (jerk = j), (at = `${k} ${s[i].key} ${(s[i].t - s[0].t).toFixed(2)} s`);
    }
    if (moving > 20) still = Math.max(still, stuck / moving);
  }
  return { still, jerk, at };
}
