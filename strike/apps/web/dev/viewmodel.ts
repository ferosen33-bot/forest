/**
 * Entwicklerwerkzeug (nicht Teil des Builds): alle Waffen in der Ego-Ansicht auf einem Blatt.
 *   http://localhost:5199/dev/viewmodel.html?ids=ak,m4&team=aegis&reload=0.4&w=640&cols=3&fov=68
 *   Zombie-Klauen: ?ids=claws&team=zombie&slash=-1,0.2,0.4,0.55 (Zeitpunkt im Schlag)
 *   Nach dem Schuss (Schlitten, Repetieren): ?ids=awm,breacher&mag=4&shot=0.02,0.4,0.6 (Sekunden)
 */
import * as THREE from 'three';
import { WEAPONS, type GunState } from '@strike/shared';
import { preloadWeaponModels } from '../src/game/render/weaponModels';
import { armModel, preloadFpArms } from '../src/game/render/fparms';
import { Viewmodel, viewmodelEnvironment } from '../src/game/render/viewmodel';

const Q = new URLSearchParams(location.search);
const ids = (Q.get('ids') ?? 'p9,vector45,magnum,wasp,mako,breacher,tempest,ak,m4,falcon,marksman,awm,scout,knife,frag,flash').split(',');
const slashes = Q.get('slash')?.split(',').map(Number);
const shots = Q.get('shot')?.split(',').map(Number);
const reload = slashes ?? shots ?? (Q.get('reload') ?? '-1').split(',').map(Number);
const team = (Q.get('team') ?? 'raven') as 'raven';
const cols = +(Q.get('cols') ?? 4), w = +(Q.get('w') ?? 480), crop = Q.has('crop'), h = Math.round((w * 9) / 16);
const cells = ids.flatMap((id) => reload.map((r) => [id, r] as const));
const rows = Math.ceil(cells.length / cols);
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(w * cols, h * rows);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.setClearColor(0x8d9299);
r.setScissorTest(true);
document.body.append(r.domElement);
await Promise.all([preloadWeaponModels(), preloadFpArms(armModel(team))]);
await new Promise((f) => setTimeout(f, 3000));
const vm = new Viewmodel(+(Q.get('fov') ?? 68), null, team);
vm.scene.environment = viewmodelEnvironment(r);
// ?crop: nur der untere rechte Bildteil, doppelt so groß (?crop=0.4: linker Rand)
if (crop) vm.camera.setViewOffset(w * 2, h * 2, w * (+Q.get('crop')! || 0.72), h, w, h);
cells.forEach(([id, rel], i) => {
  const def = WEAPONS.find((x) => x.id === id)!;
  const gun = { slots: [{ id, mag: +(Q.get('mag') ?? 0), reserve: 90 }], active: 0, time: 100, drawEnd: 0, reloadEnd: 0 } as unknown as GunState;
  const step = (dt: number) => vm.update(dt, 0, gun, { speed: 0, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: true });
  for (let k = 0; k < 90; k++) step(1 / 60);
  if (shots) {
    vm.onShot(def);
    for (let k = 0; k < 30; k++) step(rel / 30);
  } else if (rel >= 0 && !slashes) {
    // Nachladen von Anfang an durchspielen (fallende Hülsen)
    gun.reloadEnd = 100 + def.reloadTime;
    const n = Math.max(1, Math.round((rel * def.reloadTime) / (1 / 60)));
    for (let k = 1; k <= n; k++) {
      gun.time = 100 + (rel * def.reloadTime * k) / n;
      step((rel * def.reloadTime) / n);
    }
  }
  if (slashes && rel >= 0) {
    vm.onMelee();
    for (let k = 0; k < 20; k++) step(rel / 2.2 / 20);
  }
  const x = (i % cols) * w, y = (rows - 1 - Math.floor(i / cols)) * h;
  r.setViewport(x, y, w, h);
  r.setScissor(x, y, w, h);
  r.render(vm.scene, vm.camera);
});
(window as unknown as { ok: number }).ok = 1;
