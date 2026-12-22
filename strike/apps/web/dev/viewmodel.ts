/**
 * Entwicklerwerkzeug (nicht Teil des Builds): alle Waffen in der Ego-Ansicht auf einem Blatt.
 *   http://localhost:5199/dev/viewmodel.html?ids=ak,m4&team=aegis&reload=0.4&w=640&cols=3&fov=68
 */
import * as THREE from 'three';
import { WEAPONS, type GunState } from '@strike/shared';
import { preloadWeaponModels } from '../src/game/render/weaponModels';
import { preloadFpArms } from '../src/game/render/fparms';
import { preloadCharacters } from '../src/game/render/rig';
import { Viewmodel, viewmodelEnvironment } from '../src/game/render/viewmodel';

const Q = new URLSearchParams(location.search);
const ids = (Q.get('ids') ?? 'p9,vector45,magnum,wasp,mako,breacher,tempest,ak,m4,falcon,marksman,awm,scout,knife,frag,flash').split(',');
const reload = (Q.get('reload') ?? '-1').split(',').map(Number);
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
await Promise.all([preloadWeaponModels(), team === ('zombie' as string) ? preloadCharacters() : preloadFpArms()]);
await new Promise((f) => setTimeout(f, 3000));
const vm = new Viewmodel(+(Q.get('fov') ?? 68), null, team);
vm.scene.environment = viewmodelEnvironment(r);
// ?crop: nur der untere rechte Bildteil, doppelt so groß
if (crop) vm.camera.setViewOffset(w * 2, h * 2, w * 0.72, h, w, h);
cells.forEach(([id, rel], i) => {
  const def = WEAPONS.find((x) => x.id === id)!;
  const gun = { slots: [{ id, ammo: 1, reserve: 9 }], active: 0, time: 100, drawEnd: 0, reloadEnd: rel >= 0 ? 100 + (1 - rel) * def.reloadTime : 0 } as unknown as GunState;
  for (let k = 0; k < 90; k++) vm.update(1 / 60, 0, gun, { speed: 0, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: true });
  const x = (i % cols) * w, y = (rows - 1 - Math.floor(i / cols)) * h;
  r.setViewport(x, y, w, h);
  r.setScissor(x, y, w, h);
  r.render(vm.scene, vm.camera);
});
(window as unknown as { ok: number }).ok = 1;
