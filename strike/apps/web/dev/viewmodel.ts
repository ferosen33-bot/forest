/**
 * Entwicklerwerkzeug (nicht Teil des Builds): alle Waffen in der Ego-Ansicht auf einem Blatt.
 *   http://localhost:5199/dev/viewmodel.html?ids=ak,m4&team=aegis&reload=0.4&w=640&cols=3&fov=68
 *   Zombie-Klauen: ?ids=claws&team=zombie&slash=-1,0.2,0.4,0.55 (Zeitpunkt im Schlag)
 *   Einzelbilder einer Bewegung: ?ids=ak&clip=reload&n=12 (gleichmäßig verteilt)
 *   Lage im Bild probieren: ?ids=ak&at=8.6,15.2,15,0,1.5 (cm und Grad)
 *   Echter Ablauf mit der Waffenlogik des Spiels (Bilder zwischen zwei Zeitpunkten in s):
 *     ?ids=ak&play=switch|reload|empty|shot|shotreload|throw|melee|stab&from=0&to=0.5&n=12
 *   Laufen: ?ids=ak,p9&go=5.4&n=8 (m/s; ein ganzer Laufzyklus)
 *   Bewegung in Abschnitten: ?ids=ak&seq=0.4:5:0,0.5:0:0,0.3:0:-5:j&n=16 (Sekunden : vor : rechts : j = springen, d = ducken)
 *   Waffe ansehen: ?ids=ak&look=0.1,0.3,0.6 (Anteil der Zeit), dichter: ?ids=ak&look=all&n=24
 *   Nach dem Schuss (Schlitten, Repetieren): ?ids=awm,breacher&mag=4&shot=0.02,0.4,0.6 (Sekunden)
 */
import * as THREE from 'three';
import { BTN, SKIN_BY_ID, TICK_DT, VIEW_RECOIL, WEAPONS, newGunState, reloadSeconds, stepWeapon, type GunState, type UserCmd } from '@strike/shared';
import { preloadWeaponModels } from '../src/game/render/weaponModels';
import { preloadZombieArms } from '../src/game/render/zombieArms';
import { preloadFpHands } from '../src/game/render/fphands';
import { STRIDE } from '../src/game/render/stride';
import { fpData } from '../src/game/render/fpanim';
import { loadPaint } from '../src/game/render/paints';
import { carryOf, lookOf } from '../src/game/render/acting';
import { PLACE, Viewmodel, viewmodelEnvironment } from '../src/game/render/viewmodel';

const Q = new URLSearchParams(location.search);
const ids = (Q.get('ids') ?? 'p9,merlin,vector45,harrier,wasp,mako,hornet,breacher,tempest,bastion,falcon,ak,m4,scout,awm,knife,frag,flash').split(',');
const slashes = Q.get('slash')?.split(',').map(Number);
const shots = Q.get('shot')?.split(',').map(Number);
const look = Q.get('look') === 'all' ? Array.from({ length: +(Q.get('n') ?? 24) }, (_, i, n = +(Q.get('n') ?? 24)) => (i + 0.5) / n) : Q.get('look')?.split(',').map(Number);
const seq = Q.get('seq')?.split(',').map((x) => x.split(':'));
const reload = slashes ?? shots ?? look ?? (Q.get('reload') ?? '-1').split(',').map(Number);
const team = (Q.get('team') ?? 'raven') as 'raven';
const cols = +(Q.get('cols') ?? 4), w = +(Q.get('w') ?? 480), crop = Q.has('crop'), h = Math.round((w * 9) / 16);
const clip = Q.get('clip'), count = +(Q.get('n') ?? 12);
const act = Q.get('play'), from = +(Q.get('from') ?? 0), to = +(Q.get('to') ?? 1);
const go = Q.get('go');
if (clip || act || go || seq) reload.splice(0, reload.length, ...Array.from({ length: count }, (_, i) => i / (count - 1)));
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
if (Q.has('skin')) {
  vm.skinOf = () => Q.get('skin')!;
  const paint = SKIN_BY_ID[Q.get('skin')!]?.paint;
  if (paint) await loadPaint(paint, true);
}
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
  // ?turn=2 (rad/s): umsehen, ?wall=0.4 (m): Wand davor
  const turnRate = +(Q.get('turn') ?? 0), wall = +(Q.get('wall') ?? 9);
  let acc = 0, turn = 0;
  const dt = 1 / 144;
  const frame = () => {
    acc += dt;
    while (acc >= TICK_DT) {
      acc -= TICK_DT;
      cmd.seq++;
      const x = stepWeapon(g, cmd, TICK_DT, { speed: 0, maxSpeed: 5, onGround: true, duck: 0 }, 1);
      for (const s of x.shots) vm.onShot(s.weapon, Math.max(0, Math.floor(g.shotsFired) - 1));
      if (x.melee) vm.onMelee(x.melee.heavy);
      if (x.throwGrenade) vm.onThrow();
      cmd.sw = 0;
    }
    turn += turnRate * dt;
    vm.update(dt, 0, g, { speed: 0, onGround: true, yaw: turn, pitch: 0, duck: 0, scoped: false, bob: true, ahead: acc, hiddenYaw: g.recoilYaw * (1 - VIEW_RECOIL), hiddenPitch: g.recoilPitch * (1 - VIEW_RECOIL), wall });
  };
  for (let k = 0; k < 100; k++) frame();
  if (act === 'switch') cmd.sw = def.slot;
  for (let t = 0; t < end; t += dt) {
    cmd.buttons = act === 'reload' || act === 'empty' ? (t < 0.05 ? BTN.RELOAD : 0) : act === 'shotreload' ? (t < 0.02 ? BTN.ATTACK : t > 0.1 && t < 0.15 ? BTN.RELOAD : 0) : act === 'throw' ? (t < 0.4 ? BTN.ATTACK : 0) : act === 'burst' ? (t < 1 ? BTN.ATTACK : 0) : act === 'shot' || act === 'melee' ? (t < 0.02 ? BTN.ATTACK : 0) : act === 'stab' ? (t < 0.02 ? BTN.ATTACK2 : 0) : 0;
    frame();
  }
}
// ?poses=a,b,c,d,e,f;… : Tragehaltung beim Rennen je Zeile ausprobieren (mit go)
const poses = Q.get('poses')?.split(';').map((x) => x.split(',').map(Number));
cells.forEach(([id, rel], i) => {
  const def = WEAPONS.find((x) => x.id === id)!;
  poses?.[Math.floor(i / reload.length)]?.forEach((v, k) => (carryOf(def).pose[k] = v));
  // ?hold=a,b,c,d,e,f;… mit look: feste Haltung je Zeile beim Ansehen
  const hold = Q.get('hold')?.split(';')[Math.floor(i / reload.length)]?.split(',').map(Number);
  if (hold) Object.assign(lookOf(fpData(id), def, +(Q.get('variant') ?? 0)), { view: [[0, hold], [9, hold]], steps: [], toss: [] });
  const gun = { slots: [{ id, mag: +(Q.get('mag') ?? 0), reserve: 90 }], active: 0, time: 100, drawEnd: 0, reloadEnd: 0, loads: 1, loadEmpty: false } as unknown as GunState;
  const step = (dt: number) => vm.update(dt, 0, gun, { speed: 0, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: true });
  for (let k = 0; k < 90; k++) step(1 / 60);
  if (clip) {
    const [a, b] = fpData(id)!.meta.clips[clip as 'idle']!;
    (vm as unknown as { pick: () => object }).pick = () => ({ key: `${clip}${rel}`, frame: a + (b - a) * rel, fade: 0, range: [a, b], rate: 0 });
    step(0.001);
    step(0.001);
  }
  if (seq) {
    // Tempo wie im Spiel mit begrenzter Beschleunigung, Sprung mit Schwerkraft
    const v = { f: 0, s: 0, y: 0, h: 0, d: 0 }, dt = 1 / 144, all = seq.reduce((a, x) => a + +x[0], 0);
    let hop = -1;
    for (let k = -144; k < rel * all * 144; k++) {
      let t = Math.max(0, k * dt), j = 0;
      while (j < seq.length - 1 && t >= +seq[j][0]) t -= +seq[j++][0];
      const [, f, s, x = ''] = k < 0 ? ['', '0', '0'] : seq[j], ease = (a: number, b: number) => a + Math.max(-45 * dt, Math.min(45 * dt, b - a));
      v.f = ease(v.f, +f);
      v.s = ease(v.s, +s);
      v.d += ((x.includes('d') ? 1 : 0) - v.d) * Math.min(1, dt * 14);
      if (x.includes('j') && hop !== j) {
        v.y = 7.6;
        hop = j;
      }
      if (v.y || v.h) {
        v.h += v.y * dt;
        v.y -= 20 * dt;
        if (v.h <= 0) v.h = v.y = 0;
      }
      vm.update(dt, k * dt, gun, { speed: Math.hypot(v.f, v.s), side: v.s, fwd: v.f, vy: v.y, onGround: !v.h, yaw: 0, pitch: 0, duck: v.d, scoped: false, bob: true });
    }
  }
  // ?look=0.3,0.7: Waffe ansehen (Anteil der Zeit)
  if (go) for (let k = 0; k < Math.round((1.5 + (rel * 2 * STRIDE) / +go) * 144); k++) vm.update(1 / 144, k / 144, gun, { speed: +go, onGround: true, yaw: 0, pitch: 0, duck: 0, scoped: false, bob: true });
  else if (act) film(def, from + (to - from) * rel);
  else if (clip || seq) void 0;
  else if (look) {
    (vm as unknown as { inspectT: number }).inspectT = 99;
    (vm as unknown as { inspectN: number }).inspectN = +(Q.get('variant') ?? 0) + 1;
    vm.inspect();
    const n = Math.max(1, Math.round(rel * lookOf(fpData(id), def, +(Q.get('variant') ?? 0)).len * 60));
    for (let k = 0; k < n; k++) step(1 / 60);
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
