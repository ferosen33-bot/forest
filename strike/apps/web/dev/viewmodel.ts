/**
 * Entwicklerwerkzeug (nicht Teil des Builds): alle Waffen in der Ego-Ansicht auf einem Blatt.
 *   http://localhost:5199/dev/viewmodel.html?ids=ak,m4&team=aegis&reload=0.4&w=640&cols=3&fov=68
 *   Zombie-Klauen: ?ids=claws&team=zombie&slash=-1,0.2,0.4,0.55 (Zeitpunkt im Schlag)
 *   Einzelbilder einer Bewegung: ?ids=ak&clip=reload&n=12 (gleichmäßig verteilt)
 *   Lage im Bild probieren: ?ids=ak&at=8.6,15.2,15,0,1.5 (cm und Grad)
 *   Echter Ablauf mit der Waffenlogik des Spiels (Bilder zwischen zwei Zeitpunkten in s):
 *     ?ids=ak&play=switch|reload|empty|shot|shotreload|throw|melee|stab&from=0&to=0.5&n=12
 *   Laufen: ?ids=ak,p9&go=5.4&n=8 (m/s; ein ganzer Laufzyklus)
 *   Nach dem Schuss (Schlitten, Repetieren): ?ids=awm,breacher&mag=4&shot=0.02,0.4,0.6 (Sekunden)
 */
import * as THREE from 'three';
import { BTN, TICK_DT, WEAPONS, newGunState, reloadSeconds, stepWeapon, type GunState, type UserCmd } from '@strike/shared';
import { preloadWeaponModels } from '../src/game/render/weaponModels';
import { preloadZombieArms } from '../src/game/render/zombieArms';
import { preloadFpHands } from '../src/game/render/fphands';
import { STRIDE } from '../src/game/render/stride';
import { fpData } from '../src/game/render/fpanim';
import { PLACE, Viewmodel, viewmodelEnvironment } from '../src/game/render/viewmodel';

const Q = new URLSearchParams(location.search);
const ids = (Q.get('ids') ?? 'p9,vector45,magnum,wasp,mako,breacher,tempest,ak,m4,falcon,marksman,awm,scout,knife,frag,flash').split(',');
const slashes = Q.get('slash')?.split(',').map(Number);
const shots = Q.get('shot')?.split(',').map(Number);
const look = Q.get('look')?.split(',').map(Number);
const reload = slashes ?? shots ?? look ?? (Q.get('reload') ?? '-1').split(',').map(Number);
const team = (Q.get('team') ?? 'raven') as 'raven';
const cols = +(Q.get('cols') ?? 4), w = +(Q.get('w') ?? 480), crop = Q.has('crop'), h = Math.round((w * 9) / 16);
const clip = Q.get('clip'), count = +(Q.get('n') ?? 12);
const act = Q.get('play'), from = +(Q.get('from') ?? 0), to = +(Q.get('to') ?? 1);
const go = Q.get('go');
if (clip || act || go) reload.splice(0, reload.length, ...Array.from({ length: count }, (_, i) => i / (count - 1)));
const cells = ids.flatMap((id) => reload.map((r) => [id, r] as const));
const rows = Math.ceil(cells.length / cols);
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(w * cols, h * rows);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.setClearColor(0x8d9299);
r.setScissorTest(true);
document.body.append(r.domElement);
await Promise.all([preloadWeaponModels(), team === ('zombie' as string) ? preloadZombieArms() : preloadFpHands()]);
await new Promise((f) => setTimeout(f, 3000));
// ?at=8,15,15,0,1.5: Lage im Bild ausprobieren (gilt für alle gezeigten Waffen)
if (Q.has('at')) for (const id of ids) PLACE[id] = Q.get('at')!.split(',').map(Number) as (typeof PLACE)[string];
const vm = new Viewmodel(+(Q.get('fov') ?? 68), null, team);
if (Q.has('skin')) vm.skinOf = () => Q.get('skin')!;
vm.scene.environment = viewmodelEnvironment(r);
// ?crop: nur der untere rechte Bildteil, doppelt so groß (?crop=0.4: linker Rand)
if (crop) vm.camera.setViewOffset(w * 2, h * 2, w * (+Q.get('crop')! || 0.72), h, w, h);
/** Ablauf ab dem Tastendruck mit 64 Ticks und 144 Bildern je Sekunde, angehalten bei `end` */
function film(def: (typeof WEAPONS)[number], end: number) {
  const g = newGunState(), cmd = { buttons: 0, yaw: 0, pitch: 0, seq: 0, sw: 0 } as unknown as UserCmd & { buttons: number; sw: number };
  const other = def.slot === 2 ? 1 : 2, mag = act === 'empty' ? 0 : act === 'shot' ? Math.min(def.magSize, 5) : Math.max(1, Math.floor(def.magSize / 2));
  if (def.category === 'grenade') g.grenades.push(def.grenade!, def.grenade!);
  else g.slots[def.slot as 1] = { id: def.id, mag, reserve: 90 };
  g.slots[other as 1] = { id: other === 1 ? 'ak' : 'p9', mag: 10, reserve: 90 };
  g.active = (act === 'switch' ? other : def.slot) as 1;
  let acc = 0;
  const dt = 1 / 144;
  const frame = () => {
    acc += dt;
    while (acc >= TICK_DT) {
      acc -= TICK_DT;
      cmd.seq++;
      const x = stepWeapon(g, cmd, TICK_DT, { speed: 0, maxSpeed: 5, onGround: true, duck: 0 }, 1);
      for (const s of x.shots) vm.onShot(s.weapon);
      if (x.melee) vm.onMelee(x.melee.heavy);
      if (x.throwGrenade) vm.onThrow();
      cmd.sw = 0;
    }
    vm.update(dt, 0, g, { speed: 0, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: true, ahead: acc });
  };
  for (let k = 0; k < 100; k++) frame();
  if (act === 'switch') cmd.sw = def.slot;
  for (let t = 0; t < end; t += dt) {
    cmd.buttons = act === 'reload' || act === 'empty' ? (t < 0.05 ? BTN.RELOAD : 0) : act === 'shotreload' ? (t < 0.02 ? BTN.ATTACK : t > 0.1 && t < 0.15 ? BTN.RELOAD : 0) : act === 'throw' ? (t < 0.4 ? BTN.ATTACK : 0) : act === 'shot' || act === 'melee' ? (t < 0.02 ? BTN.ATTACK : 0) : act === 'stab' ? (t < 0.02 ? BTN.ATTACK2 : 0) : 0;
    frame();
  }
}
cells.forEach(([id, rel], i) => {
  const def = WEAPONS.find((x) => x.id === id)!;
  const gun = { slots: [{ id, mag: +(Q.get('mag') ?? 0), reserve: 90 }], active: 0, time: 100, drawEnd: 0, reloadEnd: 0, loads: 1, loadEmpty: false } as unknown as GunState;
  const step = (dt: number) => vm.update(dt, 0, gun, { speed: 0, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: true });
  for (let k = 0; k < 90; k++) step(1 / 60);
  if (clip) {
    const [a, b] = fpData(id)!.meta.clips[clip as 'idle']!;
    (vm as unknown as { pick: () => object }).pick = () => ({ key: `${clip}${rel}`, frame: a + (b - a) * rel, fade: 0, range: [a, b], rate: 0 });
    step(0.001);
    step(0.001);
  }
  // ?look=0.3,0.7: Waffe ansehen (Anteil der Zeit)
  if (go) for (let k = 0; k < Math.round((1.5 + (rel * 2 * STRIDE) / +go) * 144); k++) vm.update(1 / 144, k / 144, gun, { speed: +go, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: true });
  else if (act) film(def, from + (to - from) * rel);
  else if (clip) void 0;
  else if (look) {
    (vm as unknown as { inspectT: number }).inspectT = 99;
    vm.inspect();
    for (let k = 0; k < 60; k++) step((rel * 3.4) / 60);
  } else if (shots) {
    vm.onShot(def);
    for (let k = 0; k < 30; k++) step(rel / 30);
  } else if (rel >= 0 && !slashes) {
    // Nachladen von Anfang an durchspielen (fallende Hülsen)
    const mag = gun.slots[0 as 1]!.mag;
    gun.loads = Math.max(1, def.magSize - mag);
    gun.loadEmpty = !mag;
    const len = reloadSeconds(def, gun.loadEmpty, gun.loads);
    gun.reloadEnd = 100 + len;
    const n = Math.max(1, Math.round((rel * len) / (1 / 60)));
    for (let k = 1; k <= n; k++) {
      gun.time = 100 + (rel * len * k) / n;
      step((rel * len) / n);
    }
  }
  if (slashes && !clip && rel >= 0) {
    vm.onMelee();
    for (let k = 0; k < 20; k++) step(rel / 2.2 / 20);
  }
  const x = (i % cols) * w, y = (rows - 1 - Math.floor(i / cols)) * h;
  r.setViewport(x, y, w, h);
  r.setScissor(x, y, w, h);
  r.render(vm.scene, vm.camera);
  delete (vm as unknown as { pick?: unknown }).pick;
});
(window as unknown as { ok: number }).ok = 1;
