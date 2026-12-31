/**
 * Entwicklerwerkzeug (nicht Teil des Builds): Modelle aus public/assets/props einzeln ansehen, mit dem Laub-Shader des Spiels.
 *   http://localhost:5199/dev/props.html?ids=jacaranda,fern_wild/a,boulder_a&yaw=0.6&pitch=0.18&zoom=1&w=480&cols=3
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildTrees } from '../src/game/render/trees';

const Q = new URLSearchParams(location.search),
  num = (k: string, d: number) => Number(Q.get(k) ?? d);
const ids = (Q.get('ids') ?? 'jacaranda').split(','),
  w = num('w', 480),
  cols = num('cols', 3),
  rows = Math.ceil(ids.length / cols);
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setSize(w * cols, w * rows);
r.toneMapping = THREE.ACESFilmicToneMapping;
r.shadowMap.enabled = true;
r.shadowMap.type = THREE.PCFSoftShadowMap;
r.setClearColor(0x9db4c6);
r.setScissorTest(true);
document.body.append(r.domElement);
const env = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
const built = await Promise.all(ids.map((id) => buildTrees([{ id, x: 0, y: 0, z: 0, yaw: num('turn', 0), scale: 1 }])));
// Texturen in eigenen Dateien kommen nach dem Modell an
const ready = () =>
  built.every((b) => {
    let ok = true;
    b.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      for (const t of m ? [m.map, m.normalMap, m.alphaMap] : []) if (t && !((t.image as { width?: number } | null)?.width! > 4)) ok = false;
    });
    return ok;
  });
for (let i = 0; i < 100 && !ready(); i++) await new Promise((ok) => setTimeout(ok, 200));
ids.forEach((_, i) => {
  const scene = new THREE.Scene(),
    g = built[i].group;
  scene.environment = env;
  scene.environmentIntensity = 0.7;
  const box = new THREE.Box3().setFromObject(g),
    c = box.getCenter(new THREE.Vector3()),
    R = box.getSize(new THREE.Vector3()).length() / 2;
  const sun = new THREE.DirectionalLight(0xfff1dd, 3);
  sun.position.set(c.x - R * 1.4, c.y + R * 2.2, c.z + R * 1.2);
  sun.target.position.copy(c);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.01, far: R * 6 });
  sun.shadow.normalBias = R * 0.004;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R * 8, R * 8).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8c8674 }));
  floor.position.y = Math.max(box.min.y, -0.02);
  floor.receiveShadow = true;
  scene.add(g, sun, sun.target, floor);
  const cam = new THREE.PerspectiveCamera(32, 1, R * 0.02, R * 30),
    yaw = num('yaw', 0.6),
    p = num('pitch', 0.2),
    d = (R / Math.sin((16 * Math.PI) / 180)) / num('zoom', 1);
  cam.position.set(c.x + Math.sin(yaw) * Math.cos(p) * d, c.y + Math.sin(p) * d, c.z + Math.cos(yaw) * Math.cos(p) * d);
  cam.lookAt(c);
  const x = (i % cols) * w,
    y = (rows - 1 - Math.floor(i / cols)) * w;
  r.setViewport(x, y, w, w);
  r.setScissor(x, y, w, w);
  r.render(scene, cam);
});
document.title = 'fertig';
