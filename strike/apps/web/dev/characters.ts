/**
 * Entwicklerwerkzeug (nicht Teil des Builds): Figuren beim Nachladen von außen.
 *   http://localhost:5199/dev/characters.html?ids=ak,p9&reload=-1,0.2,0.4,0.55,0.8&w=320&yaw=-0.7&mag=0
 *   Repetieren nach dem Schuss: ?ids=awm,breacher&shot=0.3,0.5 (Sekunden); mag=5: vor dem Nachladen sind noch 5 Schuss drin
 *   Laufen in Einzelbildern: ?ids=ak,p9,knife&go=5,0&n=8&yaw=-0.7 (m/s vorwärts, seitwärts; ein ganzer Laufzyklus; duck=1, kind=raven)
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CollisionWorld, WEAPONS, reloadSeconds, type ActionInfo } from '@strike/shared';
import { preloadWeaponModels } from '../src/game/render/weaponModels';
import { FIST, RELAXED, preloadCharacters } from '../src/game/render/rig';
import { CharacterModel, type CharKind, type CharState } from '../src/game/render/characters';
import { LooseParts } from '../src/game/render/looseParts';

const Q = new URLSearchParams(location.search);
// Zweite Ansicht: ?kinds=aegis,raven,…&poses=idle@0.4,run@1.5,… (Zeilen = Figuren, Spalten = Haltung@Blickwinkel)
const kinds = Q.get('kinds')?.split(',') as CharKind[] | undefined;
const poses = (Q.get('poses') ?? 'idle@0.4,idle@3,run@1.5,crouch@0.8,dead@1').split(',');
const die0 = Q.get('die')?.split(',');
const ids = kinds ? kinds.map(() => 'm4') : die0 ? die0.map((_, i) => (Q.get('ids') ?? 'ak').split(',')[i % (Q.get('ids') ?? 'ak').split(',').length]) : (Q.get('ids') ?? 'ak,p9').split(',');
// Dritte Ansicht: ?ids=frag,knife&act=throw,slash&at=0.05,0.1,… (cook, cooklob, throw, lob, slash, slash2, stab; Sekunden; next=ak: Waffe danach)
const act = Q.get('act')?.split(',');
// Vierte Ansicht: ?die=head:0,chest:1.57,legs:3.14,blast:0:1.5&at=0.1,0.3,… (Trefferstelle : Schuss kommt aus Winkel zur Blickrichtung : Wucht); run=5: im Laufen; wall=1: Wand dahinter
const die = Q.get('die')?.split(',');
const at = (Q.get('at') ?? '0,0.05,0.1,0.15,0.2,0.3,0.4,0.5,0.6').split(',').map(Number);
const shots = Q.get('shot')?.split(',').map(Number);
const go = Q.get('go')?.split(',').map(Number);
// seq = Bewegungsablauf „Dauer:vor:seite:Extras“ (j = springen, d = ducken, a = schlagen), at = Zeitpunkte der Bilder
const seq = Q.get('seq')?.split(',').map((x) => x.split(':'));
const times = seq ? at : go ? Array.from({ length: +(Q.get('n') ?? 8) }, () => -1) : kinds ? poses.map(() => -1) : act || die ? at.map(() => -1) : shots ?? (Q.get('reload') ?? '-1,0.2,0.33,0.45,0.55,0.8').split(',').map(Number);
const w = +(Q.get('w') ?? 320), h = Math.round(w * +(Q.get('ar') ?? 1.1)), mag = +(Q.get('mag') ?? 0);
const YAW = +(Q.get('yaw') ?? -0.75), dist = +(Q.get('dist') ?? 1.9), look = +(Q.get('y') ?? 1.25), pitch = +(Q.get('pitch') ?? 0);
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(w * times.length, h * ids.length);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.setClearColor(0x8d9299);
r.setScissorTest(true);
document.body.append(r.domElement);
await Promise.all([preloadWeaponModels(), preloadCharacters(kinds && !kinds.some((k) => /zombie|mother|boss/.test(k)) ? kinds.map((k, i) => (k + (+(Q.get("looks")?.split(",")[i] ?? 0) ? +Q.get("looks")!.split(",")[i] + 1 : "")) as never) : undefined)]);
await new Promise((f) => setTimeout(f, 2500));
// hands=1: jede Zeile eine eigene Fingerhaltung (17 Werte je Zeile, durch ; getrennt), zum Einstellen
const hands = Q.get('hands')?.split(';').map((x) => x.split(',').map(Number));
const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
const cam = new THREE.PerspectiveCamera(35, w / h, 0.05, 50);
ids.forEach((id, row) =>
  times.forEach((t, col) => {
    const def = WEAPONS.find((x) => x.id === id)!;
    hands?.[row]?.forEach((v, i) => (RELAXED[i] = FIST[i] = v));
    const scene = new THREE.Scene();
    scene.environment = env;
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-2, 4, -3);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x777b80, roughness: 1 }));
    scene.add(sun, floor);
    const c = new CharacterModel(kinds?.[row] ?? ((Q.get('team') ?? 'aegis') as CharKind), 1, +(Q.get('seed') ?? 0), +(Q.get('looks')?.split(',')[row] ?? Q.get('look') ?? 0));
    const loose = new LooseParts();
    c.onDrop = (part, vel, life) => loose.add(part, vel, 0, life);
    scene.add(c.root);
    const s: CharState = { x: 0, y: 0, z: 0, yaw: 0, pitch, duck: +(Q.get('duck') ?? 0), alive: true, onGround: true, vx: 0, vz: 0, firing: false, reload: null, planting: false, weapon: def ?? null };
    const step = (dt: number) => (c.update(s, dt, 0), c.root.updateMatrixWorld(true), loose.update(dt));
    const [pose, view] = kinds && !seq ? poses[col].split('@') : ['', ''];
    if (/^z|mother/.test(kinds?.[row] ?? '')) s.weapon = WEAPONS.find((x) => x.id === 'claws') ?? null;
    if (pose === 'run' || pose === 'walk') s.vz = pose === 'run' ? -5 : -1.2;
    if (pose === 'step') s.vz = -2.8;
    if (pose === 'side') s.vx = 4;
    if (pose === 'crouch') s.duck = 1;
    if (pose === 'jump') s.onGround = false;
    if (pose === 'up' || pose === 'down') s.pitch = pose === 'up' ? 0.9 : -0.9;
    if (pose === 'plant') s.planting = true;
    if (pose === 'attack') s.attackAnim = 0.5;
    if (pose === 'bomb') s.bomb = true;
    if (pose === 'far') c.setLod(30, true);
    const hurt = pose.startsWith('hurt');
    for (let k = 0; k < 40 + (Q.get('phase') ? col * +Q.get('phase')! : 0); k++) step(1 / 30);
    // hurt = Treffer von vorn an Bauch, Brust und Kopf, hurtdead = danach gefallen
    if (hurt) {
      const dir = new THREE.Vector3(0.12, -0.05, 1).normalize();
      for (const [x, y, str] of [[0.05, 1.25, 0.6], [-0.1, 1.05, 0.5], [0.02, 1.66, 1.6], [0.12, 0.7, 0.4]]) c.wound(new THREE.Vector3(x, y, -0.2), dir, 'bullet', str);
      for (let k = 0; k < 60; k++) step(1 / 30);
    }
    if (pose === 'dead' || pose === 'hurtdead') {
      s.alive = false;
      for (let k = 0; k < 90; k++) step(1 / 30);
    }
    const yaw = view ? +view : YAW;
    if (die) {
      const [part, from, power] = die[row].split(':');
      const run = +(Q.get('run') ?? 0);
      if (Q.get('wall')) {
        const box = { min: { x: -3, y: 0, z: 0.9 }, max: { x: 3, y: 2.5, z: 1.3 }, mat: 'concrete' as const };
        c.world = new CollisionWorld({ bounds: { min: { x: -9, y: -2, z: -9 }, max: { x: 9, y: 5, z: 9 } }, brushes: [box, { min: { x: -9, y: -1, z: -9 }, max: { x: 9, y: 0, z: 9 }, mat: 'concrete' }], ramps: [], dynamics: [] });
        const m = new THREE.Mesh(new THREE.BoxGeometry(6, 2.5, 0.4).translate(0, 1.25, 1.1), new THREE.MeshStandardMaterial({ color: 0x9a8f7c }));
        scene.add(m);
      }
      s.vz = -run;
      for (let k = 0; k < 40; k++) step(1 / 60);
      const g = +from;
      if (part !== 'none') c.blowOf = () => ({ part: part as 'head', dir: new THREE.Vector3(Math.sin(g), part === 'blast' ? 0.35 : -0.02, Math.cos(g)).normalize(), power: +(power ?? 1) });
      s.alive = false;
      for (let k = 0; k < Math.round(at[col] * 60); k++) step(1 / 60);
    }
    if (seq) {
      let vy = 0,
        left = at[col];
      for (let k = 0; k < 60; k++) step(1 / 60);
      for (const [len, vz, vx, x = ''] of seq) {
        if (x.includes('j')) ((vy = 6.35), (s.onGround = false));
        for (let k = 0; k < +len * 120 && left > 0; k++, left -= 1 / 120) {
          const a = 1 - Math.exp(-1 / 120 / 0.06);
          s.vz += (-vz - s.vz) * a;
          s.vx += (+vx - s.vx) * a;
          if (Math.hypot(s.vx, s.vz) < 0.05) s.vx = s.vz = 0;
          s.duck += Math.max(-1 / 14, Math.min(1 / 14, (x.includes('d') ? 1 : 0) - s.duck));
          s.attackAnim = x.includes('a') ? Math.max(0, 1 - k / 120 / 0.45) : 0;
          s.x += s.vx / 120;
          s.z += s.vz / 120;
          if (!s.onGround) {
            vy -= 20 / 120;
            s.y += vy / 120;
            if (s.y <= 0) ((s.y = 0), (s.onGround = true));
          }
          step(1 / 120);
        }
      }
    } else if (go) {
      s.vz = -go[0];
      s.vx = go[1] ?? 0;
      const sp = Math.hypot(s.vx, s.vz), len = 1.5 + ((col / times.length) * 2) / (1.7 + 0.21 * sp);
      for (let k = 0; k < Math.round(len * 120); k++) step(1 / 120);
    } else if (shots) {
      s.firing = true;
      const n = Math.max(1, Math.round(t * 30));
      for (let k = 0; k < n; k++) step(t / n);
    } else if (act) {
      const name = act[row % act.length], now = at[col], next = WEAPONS.find((x) => x.id === (Q.get('next') ?? 'ak'))!;
      const set = (a: Partial<ActionInfo>) => (s.action = { pin: 0, thrown: 0, melee: 0, ...a });
      const run = (sec: number, f: (e: number) => void) => {
        for (let k = 1; k <= Math.round(sec * 60); k++) (f(k / 60), step(1 / 60));
      };
      const lob = /lob/.test(name);
      if (name === 'slash2') run(0.45, (e) => set({ melee: e < 0.18 ? 1 : 0 }));
      if (name === 'throw' || name === 'lob') run(0.5, () => set({ pin: lob ? 2 : 1 }));
      run(now, (e) => {
        if (/^cook/.test(name)) set({ pin: lob ? 2 : 1 });
        else if (/slash|stab/.test(name)) set({ melee: e < 0.18 ? (name === 'stab' ? 2 : 1) : 0 });
        else {
          set({ thrown: e < 0.45 ? (lob ? 2 : 1) : 0 });
          s.weapon = next;
        }
      });
    } else if (t >= 0) {
      const len = reloadSeconds(def, mag === 0, def.magSize - mag), n = Math.max(2, Math.round(t * len * 30));
      for (let k = 0; k <= n; k++) {
        s.reload = { r: (t * k) / n, empty: mag === 0, n: def.magSize - mag };
        step((t * len) / n);
      }
    }
    cam.position.set(s.x + Math.sin(yaw) * dist, look + +(Q.get('h') ?? 0.15), s.z - Math.cos(yaw) * dist);
    cam.lookAt(s.x, look, s.z - 0.15);
    r.setViewport(col * w, (ids.length - 1 - row) * h, w, h);
    r.setScissor(col * w, (ids.length - 1 - row) * h, w, h);
    r.render(scene, cam);
  }),
);
(window as unknown as { ok: number }).ok = 1;
