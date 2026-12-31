/**
 * Entwicklerwerkzeug (nicht Teil des Builds): die Bauten auf LOWTIDE ohne den Rest der Insel, in Sekunden statt Minuten.
 *   http://localhost:5199/dev/lowtide.html?v=-143,14,12,-146,12.5,2|-89,0.6,58,-95,-0.5,67&w=640&cols=2&night=0&t=12
 */
import * as THREE from 'three';
import { getMap, Terrain } from '@strike/shared';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import '@fontsource/covered-by-your-grace/latin-400.css';
import '@fontsource/londrina-solid/latin-400.css';
import '@fontsource/chakra-petch/latin-700.css';
import { AMBIENT_TIME } from '../src/game/render/ambient';
import { landGeometry } from '../src/game/render/island/land';
import { LowtideScene } from '../src/game/render/island/lowtideScene';
import { planNature } from '../src/game/render/island/nature';
import { PlaceKit } from '../src/game/render/placeKit';
import { buildTrees } from '../src/game/render/trees';

const Q = new URLSearchParams(location.search),
  num = (k: string, d: number) => Number(Q.get(k) ?? d);
const views = (Q.get('v') ?? '-143,14,12,-146,12.5,2').split('|').map((v) => v.split(',').map(Number)),
  w = num('w', 640),
  h = num('h', Math.round(w * 0.62)),
  cols = num('cols', 2),
  rows = Math.ceil(views.length / cols),
  night = num('night', 0),
  sea = -2.4;
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(w * cols, h * rows);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.shadowMap.enabled = true;
r.shadowMap.type = THREE.PCFSoftShadowMap;
r.setClearColor(night ? 0x0a1420 : 0x9db4c6);
r.setScissorTest(true);
document.body.append(r.domElement);
const map = getMap('hub'),
  scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = night ? 0.06 : 0.75;
const low = new LowtideScene(map, new PlaceKit('desert', 'high', 1), sea);
low.setLamps(night);
low.setDaylight(new THREE.Color(3, 2.8, 2.5), new THREE.Color(0.5, 0.6, 0.7), night ? 0.05 : 0.8);
scene.add(low.group);
const land = new THREE.Mesh(landGeometry(map.terrain!, sea), new THREE.MeshStandardMaterial({ color: 0x8b8a5c, roughness: 1 }));
land.receiveShadow = land.castShadow = true;
scene.add(land);
// Bohlen zeichnet im Spiel die Karte selbst
for (const b of map.brushes)
  if (b.mat === 'larch' && b.min.x < -60) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z).translate((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2), new THREE.MeshStandardMaterial({ color: 0x8a7a66, roughness: 0.9 }));
    m.receiveShadow = m.castShadow = true;
    scene.add(m);
  }
const water = new THREE.Mesh(new THREE.PlaneGeometry(600, 600).rotateX(-Math.PI / 2).translate(-120, sea, 40), new THREE.MeshStandardMaterial({ color: 0x2b6470, roughness: 0.2 }));
scene.add(water);
// nur Gescanntes, das zu den Bauten gehört
const own = planNature({ ...map, decor: [] }, sea, 0).filter((s) => /handlamp|firepit|uke|fieldradio|boulder|cliff/.test(s.id));
const extra = await buildTrees(own);
scene.add(extra.group);
for (const l of map.lights) {
  if (l.pos.x > -60 || !night) continue;
  const p = new THREE.PointLight(l.color, l.intensity * 2.2, l.distance, 1.6);
  p.position.set(l.pos.x, l.pos.y, l.pos.z);
  scene.add(p);
}
const sun = new THREE.DirectionalLight(night ? 0x8fb0e0 : 0xfff1dd, night ? 0.25 : 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 120 });
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
await new Promise((ok) => setTimeout(ok, num("wait", 5000)));
AMBIENT_TIME.value = num('t', 12);
low.animate(num('t', 12));
const T = new Terrain(map.terrain!);
views.forEach((v, i) => {
  const cam = new THREE.PerspectiveCamera(num('fov', 60), w / h, 0.05, 400);
  cam.position.set(v[0], v[1], v[2]);
  if (Q.has('up')) cam.position.y += Math.max(sea, T.height(v[0], v[2]));
  cam.lookAt(v[3], v[4] + (Q.has('up') ? Math.max(sea, T.height(v[3], v[5])) : 0), v[5]);
  sun.target.position.set(v[3], v[4], v[5]);
  sun.position.set(v[3] + 20, v[4] + 45, v[5] + 32);
  const x = (i % cols) * w,
    y = (rows - 1 - Math.floor(i / cols)) * h;
  r.setViewport(x, y, w, h);
  r.setScissor(x, y, w, h);
  r.render(scene, cam);
});
document.title = 'fertig';
