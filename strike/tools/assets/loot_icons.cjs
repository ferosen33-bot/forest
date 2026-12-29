/**
 * Bilder der Fundstücke (SPERRSTUNDE): rendert die Modelle von Poly Haven (CC0) auf durchsichtigem Grund und legt sie in ein
 * Bild. Reihenfolge = `TREASURE` in packages/shared/src/sim/loot.ts, 5 Spalten. Das Nachtauge entsteht hier aus Grundformen.
 *
 * Aufruf: NODE_PATH=node_modules node tools/assets/loot_icons.cjs <ordner mit <id>/model.gltf> <ziel.png> [kantenlänge]
 * Danach nach WebP wandeln (Qualität 84).
 */
const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path');
const { chromium } = require('playwright');

const [, , SRC, OUT, SIZE = '192'] = process.argv;
const THREE_DIR = path.dirname(path.dirname(require.resolve('three')));
/** [Ordner, Drehung um y in Grad, Neigung der Kamera, Rollen, Größe, Aufhellung, Zusatz: nur diese Teile, Teile daneben stellen, Ausschnitt [x, y, Größe]] */
const ITEMS = [
  ['rubber_duck_toy', 35, 14, 0, 0.98, 1],
  ['alarm_clock_01', 24, 12, 0, 0.98, 1.1],
  ['round_spectacles', 28, 20, -8, 1.02, 1.5],
  ['cassette_player', 25, 20, -10, 1, 1.2],
  ['gamepad', 20, 48, -8, 1.02, 1.4, { crop: [0.68, 0.8, 0.44] }],
  ['vintage_lighter', 32, 16, 8, 0.98, 1.1],
  ['digital_wrist_watch', 30, 24, 10, 1, 1.5],
  ['tea_set_01', 25, 26, 0, 1.04, 0.95, { keep: 'teapot|cup_small_01|saucer_circular_03', beside: ['tea_set_01_teapot_01', 'cup_small_01|saucer_circular_03', [0.17, 0, 0.09]] }],
  ['Ukulele_01', 20, 10, 38, 1.12, 1.1],
  ['brass_candleholders', 25, 12, 0, 1.02, 1.1, { keep: 'holder_03' }],
  ['vintage_radio_transceiver', 28, 14, 0, 0.98, 1.3],
  ['Camera_01', 28, 16, 0, 1, 1.5],
  ['circuit_board', 25, 50, -12, 1.05, 1.2],
  ['classic_laptop', 28, 20, 0, 1.04, 1.2],
  ['chess_set', 32, 34, 0, 1.08, 1.1],
  ['carved_wooden_elephant', 55, 12, 0, 1, 1.1],
  ['vintage_pocket_watch', 15, 38, 12, 1.04, 1.1],
  ['mantel_clock_01', 24, 10, 0, 1, 1.2],
  ['antique_ceramic_vase_01', 20, 10, 0, 1, 1],
  ['dutch_ship_medium', 55, 8, 0, 1.08, 1.2],
  ['horse_statue_01', 60, 8, 0, 1, 1.3],
  ['marble_bust_01', 25, 6, 0, 1, 0.95],
  ['antique_katana_01', 0, 8, 40, 1.14, 1.3],
  ['treasure_chest', 30, 20, 0, 1.02, 1.2],
  ['', 0, 12, 0, 1, 0.55],
];

const PAGE = `<!doctype html><body style="margin:0;background:transparent"><canvas id="c"></canvas>
<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
const ITEMS = ${JSON.stringify(ITEMS)}, N = ${+SIZE}, SS = 2, COLS = 5;
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), alpha: true, antialias: true, preserveDrawingBuffer: true });
r.setSize(N * SS, N * SS, false); r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.15; r.setClearColor(0, 0);
const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.03).texture;
const sheet = document.createElement('canvas'); sheet.width = N * COLS; sheet.height = N * Math.ceil(ITEMS.length / COLS);
const c2 = sheet.getContext('2d'); c2.imageSmoothingQuality = 'high';
function nightEye() {
  const g = new THREE.Group();
  // geschliffener Stein: Tafel, Krone, Rundiste, Pavillon mit 16 Facetten
  const rings = [[0.0, 0.3], [0.42, 0.3], [0.78, 0.1], [0.84, 0.02], [0.8, -0.05], [0.36, -0.52], [0.0, -0.78]];
  const pos = [], F = 16, at = (k, i) => { const [q, y] = rings[k], a = ((i + (k % 2) * 0.5) / F) * Math.PI * 2; return [Math.cos(a) * q, y, Math.sin(a) * q]; };
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < F; i++) { const a = at(k, i), b = at(k, i + 1), c = at(k + 1, i), d = at(k + 1, i + 1); k % 2 ? pos.push(...a, ...b, ...c, ...b, ...d, ...c) : pos.push(...a, ...d, ...c, ...a, ...b, ...d); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
  const stone = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: 0x2a0b3a, metalness: 0.55, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.02, iridescence: 1, iridescenceIOR: 1.9, emissive: 0xd0104a, emissiveIntensity: 0.3, side: THREE.DoubleSide, flatShading: true }));
  g.add(stone);
  const slit = new THREE.Mesh(new THREE.SphereGeometry(0.3, 32, 16).scale(0.24, 0.12, 1), new THREE.MeshBasicMaterial({ color: 0xffd9a0 })); slit.position.y = 0.3; g.add(slit);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.02, 8, 48).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff5a78 })); halo.position.y = 0.305; g.add(halo);
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.22 });
  g.add(new THREE.Mesh(new THREE.TorusGeometry(0.9, 0.055, 12, 64).rotateX(Math.PI / 2), gold));
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, m = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.34, 10), gold); m.position.set(Math.cos(a) * 0.98, 0, Math.sin(a) * 0.98); m.rotation.set(Math.sin(a) * 1.57, 0, -Math.cos(a) * 1.57); g.add(m); }
  g.rotation.x = 0.95;
  const o = new THREE.Group(); o.add(g); return o;
}
const loader = new GLTFLoader();
for (let k = 0; k < ITEMS.length; k++) {
  const [id, yaw, tilt, roll, size, light, more = {}] = ITEMS[k];
  const obj = id ? (await loader.loadAsync('/src/' + id + '/model.gltf')).scene : nightEye();
  if (id) {
    const top = obj.children.length === 1 && !obj.children[0].isMesh && obj.children[0].children.length > 1 ? obj.children[0] : obj;
    if (more.keep) for (const c of [...top.children]) if (!new RegExp(more.keep).test(c.name)) top.remove(c);
    if (more.beside) { const a = top.getObjectByName(more.beside[0]).position, d = more.beside[2]; for (const c of top.children) if (new RegExp(more.beside[1]).test(c.name)) c.position.set(a.x + d[0], c.position.y, a.z + d[2]); }
    // Glas: der Renderer kennt die Dicke nicht, ein Hauch genügt
    obj.traverse((m) => { if (m.isMesh && /glass/i.test(m.material.name) && !/spectacles/.test(id)) Object.assign(m.material, { transparent: true, opacity: 0.12, depthWrite: false, roughness: 0.05, transmission: 0 }); });
  }
  const scene = new THREE.Scene(); scene.environment = env; scene.environmentIntensity = 0.75 * light;
  const key = new THREE.DirectionalLight(0xfff2dd, 2.6 * light); key.position.set(-2, 3, 3); scene.add(key);
  const rim = new THREE.DirectionalLight(0x9fd0ff, 2.4); rim.position.set(2.5, 1.5, -3); scene.add(rim);
  const pivot = new THREE.Group(); obj.rotation.y = (yaw * Math.PI) / 180; pivot.add(obj); scene.add(pivot);
  pivot.updateMatrixWorld(true);
  // Kamera auf die Umrisse einpassen (Punkte statt Kasten, sonst wird Schmales zu klein)
  const pts = []; const v = new THREE.Vector3();
  obj.traverse((m) => { if (!m.isMesh) return; const p = m.geometry.getAttribute('position'), step = Math.max(1, Math.floor(p.count / 4000)); for (let i = 0; i < p.count; i += step) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).clone()); });
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 1000), t = (tilt * Math.PI) / 180;
  const box = new THREE.Box3().setFromPoints(pts), mid = box.getCenter(new THREE.Vector3()), R = box.getSize(new THREE.Vector3()).length();
  cam.position.set(mid.x, mid.y + Math.sin(t) * R * 2, mid.z + Math.cos(t) * R * 2); cam.up.set(Math.sin((roll * Math.PI) / 180), Math.cos((roll * Math.PI) / 180), 0); cam.lookAt(mid); cam.updateMatrixWorld();
  let a = [1e9, 1e9, -1e9, -1e9]; for (const p of pts) { v.copy(p).applyMatrix4(cam.matrixWorldInverse); a = [Math.min(a[0], v.x), Math.min(a[1], v.y), Math.max(a[2], v.x), Math.max(a[3], v.y)]; }
  let h = (Math.max(a[2] - a[0], a[3] - a[1]) / 2) * 1.09 / size, cx = (a[0] + a[2]) / 2, cy = (a[1] + a[3]) / 2;
  if (more.crop) (cx += (more.crop[0] - 0.5) * 2 * h), (cy -= (more.crop[1] - 0.5) * 2 * h), (h *= more.crop[2]);
  Object.assign(cam, { left: cx - h, right: cx + h, bottom: cy - h, top: cy + h, near: 0.01, far: R * 6 }); cam.updateProjectionMatrix();
  for (let i = 0; i < 2; i++) r.render(scene, cam);
  c2.drawImage(r.domElement, (k % COLS) * N, Math.floor(k / COLS) * N, N, N);
}
window.png = sheet.toDataURL('image/png'); window.done = true;
</script>`;

const types = { '.js': 'text/javascript', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.jpg': 'image/jpeg', '.png': 'image/png' };
const srv = http.createServer((q, s) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/') return s.setHeader('content-type', 'text/html'), s.end(PAGE);
  const [root, rel] = u.startsWith('/three/') ? [THREE_DIR, u.slice(7)] : [path.resolve(SRC), u.slice(5)];
  const f = path.resolve(root, rel);
  if (!f.startsWith(root + path.sep) || !fs.existsSync(f)) return (s.statusCode = 404), s.end();
  s.setHeader('content-type', types[path.extname(f)] ?? 'application/octet-stream');
  fs.createReadStream(f).pipe(s);
});
srv.listen(0, '127.0.0.1', async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage();
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.text().slice(0, 200)));
  p.on('pageerror', (e) => console.log('Fehler', e.message));
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await p.waitForFunction('window.done', null, { timeout: 280000 });
  fs.writeFileSync(OUT, Buffer.from((await p.evaluate('window.png')).split(',')[1], 'base64'));
  await b.close();
  srv.close();
  console.log('geschrieben', OUT);
});
